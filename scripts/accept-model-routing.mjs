#!/usr/bin/env node

import { randomUUID } from 'node:crypto'

const DIRECT_CASES = {
  flash: {
    expected: { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'high' },
    prompt: '请只回复：连接正常。',
  },
  pro: {
    expected: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
    prompt: '请只回复：连接正常。',
  },
  k3: {
    expected: { provider: 'moonshotai-cn', model: 'kimi-k3', reasoningEffort: 'low' },
    prompt: '请只回复：连接正常。',
  },
  qwen: {
    expected: { provider: 'bailian-agent', model: 'qwen3.7-plus' },
    prompt: '请只回复：连接正常。',
  },
}

const ROUTING_CASES = {
  pro: {
    expected: DIRECT_CASES.pro.expected,
    prompt: '架构审查。不要读取文件，不要调用工具，不要分析，只回复：连接正常。',
  },
  k3: {
    expected: DIRECT_CASES.k3.expected,
    prompt: '数据看板设计。不要读取文件，不要调用工具，不要设计，只回复：连接正常。',
  },
  qwen: {
    expected: DIRECT_CASES.qwen.expected,
    prompt: '写代码。不要读取文件，不要调用工具，不要写代码，只回复：连接正常。',
  },
  default: {
    expected: DIRECT_CASES.flash.expected,
    prompt: '请只回复：连接正常。',
  },
}

const DEFAULT_MODELS = {
  direct: ['flash', 'pro', 'k3', 'qwen'],
  routing: ['pro', 'k3', 'qwen'],
}

function parseArgs(argv) {
  if (argv[0] === '--') argv = argv.slice(1)
  const options = {
    baseUrl: 'http://127.0.0.1:3080',
    mode: 'direct',
    models: undefined,
    timeoutMs: 120000,
  }
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index]
    const value = argv[index + 1]
    if (value === undefined) throw new Error(`missing value for ${flag}`)
    if (flag === '--base-url') options.baseUrl = value.replace(/\/$/, '')
    else if (flag === '--mode') options.mode = value
    else if (flag === '--models') options.models = value.split(',').map(item => item.trim()).filter(Boolean)
    else if (flag === '--timeout-ms') options.timeoutMs = Number(value)
    else throw new Error(`unknown argument ${flag}`)
  }
  if (options.mode !== 'direct' && options.mode !== 'routing') throw new Error('--mode must be direct or routing')
  if (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1000) throw new Error('--timeout-ms must be an integer of at least 1000')
  options.models ??= DEFAULT_MODELS[options.mode]
  return options
}

async function rpc(baseUrl, method, payload, deadline) {
  const remaining = deadline - Date.now()
  if (remaining <= 0) throw new Error(`${method} exceeded the case deadline`)
  const rpcId = randomUUID()
  const response = await fetch(`${baseUrl}/api/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId, method, payload }),
    signal: AbortSignal.timeout(Math.min(remaining, 30000)),
  })
  if (!response.ok) throw new Error(`${method} failed with HTTP ${response.status}`)
  const envelope = await response.json()
  if (envelope?.result?.ok !== true) {
    const error = envelope?.result?.error
    throw new Error(`${method} rejected: ${error?.code ?? 'unknown'} ${error?.message ?? ''}`.trim())
  }
  return envelope.result.value
}

function historyEvidence(entries) {
  let header
  let assistantSource
  let assistantBlocks = []
  let turnEnd
  for (const entry of entries) {
    const event = entry?.event ?? entry
    if (event?.type === 'request/header') header = event.data?.header?.config
    if (event?.type === 'assistant/message') {
      const message = event.data?.message
      const source = message?.source
      if (source?.kind === 'model') assistantSource = { provider: source.provider, model: source.model }
      if (Array.isArray(message?.content)) {
        assistantBlocks = message.content.map(block => {
          const kind = typeof block?.kind === 'string'
            ? block.kind
            : typeof block?.type === 'string'
              ? block.type
              : 'unknown'
          const value = typeof block?.text === 'string'
            ? block.text
            : typeof block?.thinking === 'string'
              ? block.thinking
              : ''
          return { kind, length: value.length }
        })
      }
    }
    if (event?.type === 'turn/end') turnEnd = event.data?.reason
  }
  return { header, assistantSource, assistantBlocks, turnEnd }
}

function selectionMatches(actual, expected, includeEffort) {
  if (actual?.provider !== expected.provider || actual?.model !== expected.model) return false
  return !includeEffort || expected.reasoningEffort === undefined || actual?.reasoningEffort === expected.reasoningEffort
}

function selectionExactlyMatches(actual, expected) {
  return actual?.provider === expected?.provider
    && actual?.model === expected?.model
    && actual?.reasoningEffort === expected?.reasoningEffort
}

async function captureDefault(options) {
  const deadline = Date.now() + options.timeoutMs
  const created = await rpc(options.baseUrl, 'session.create', { cwd: process.cwd() }, deadline)
  const directory = await rpc(options.baseUrl, 'session.models', { sessionId: created.sessionId }, deadline)
  const current = directory?.current
  if (typeof current?.provider !== 'string' || typeof current?.model !== 'string') {
    throw new Error('session.models did not return a deployment default selection')
  }
  return {
    sessionId: created.sessionId,
    selection: {
      provider: current.provider,
      model: current.model,
      ...(typeof current.reasoningEffort === 'string' ? { reasoningEffort: current.reasoningEffort } : {}),
    },
  }
}

async function restoreDefault(options, snapshot) {
  const deadline = Date.now() + options.timeoutMs
  await rpc(options.baseUrl, 'session.selectModel', {
    sessionId: snapshot.sessionId,
    ...snapshot.selection,
  }, deadline)
  const verifySession = await rpc(options.baseUrl, 'session.create', { cwd: process.cwd() }, deadline)
  const directory = await rpc(options.baseUrl, 'session.models', { sessionId: verifySession.sessionId }, deadline)
  const actual = directory?.current
  return {
    case: 'direct-default-restore',
    expected: snapshot.selection,
    actual,
    passed: selectionExactlyMatches(actual, snapshot.selection),
  }
}

async function waitForTurn(baseUrl, sessionId, deadline) {
  while (Date.now() < deadline) {
    const history = await rpc(baseUrl, 'session.history', { sessionId, maxMessages: 200 }, deadline)
    const evidence = historyEvidence(history.events ?? [])
    if (evidence.turnEnd !== undefined) return evidence
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error('turn did not finish before the case deadline')
}

async function runCase(options, key, definition) {
  const deadline = Date.now() + options.timeoutMs
  let sessionId
  try {
    const created = await rpc(options.baseUrl, 'session.create', { cwd: process.cwd() }, deadline)
    sessionId = created.sessionId
    if (options.mode === 'direct') {
      await rpc(options.baseUrl, 'session.selectModel', { sessionId, ...definition.expected }, deadline)
    }
    await rpc(options.baseUrl, 'session.prompt', {
      sessionId,
      mode: 'queue',
      content: [{ type: 'text', text: definition.prompt }],
    }, deadline)
    const evidence = await waitForTurn(options.baseUrl, sessionId, deadline)
    const sourcePassed = selectionMatches(evidence.assistantSource, definition.expected, false)
    const headerPassed = options.mode === 'direct' || selectionMatches(evidence.header, definition.expected, true)
    const completed = evidence.turnEnd?.kind === 'completed'
    return {
      case: `${options.mode}-${key}`,
      sessionId,
      expected: definition.expected,
      header: evidence.header,
      assistantSource: evidence.assistantSource,
      assistantBlocks: evidence.assistantBlocks,
      turnEnd: evidence.turnEnd,
      passed: sourcePassed && headerPassed && completed,
    }
  } catch (error) {
    if (sessionId !== undefined) {
      await rpc(options.baseUrl, 'session.cancel', { sessionId }, Date.now() + 5000).catch(() => undefined)
    }
    throw error
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const definitions = options.mode === 'direct' ? DIRECT_CASES : ROUTING_CASES
  let failed = false
  let defaultSnapshot
  if (options.mode === 'direct') {
    try {
      defaultSnapshot = await captureDefault(options)
    } catch (error) {
      console.log(JSON.stringify({
        case: 'direct-default-snapshot',
        passed: false,
        error: error instanceof Error ? error.message : String(error),
      }))
      process.exitCode = 1
      return
    }
  }
  try {
    for (const key of options.models) {
      const definition = definitions[key]
      if (definition === undefined) {
        console.log(JSON.stringify({ case: `${options.mode}-${key}`, passed: false, error: `unknown case ${key}` }))
        failed = true
        continue
      }
      try {
        const report = await runCase(options, key, definition)
        console.log(JSON.stringify(report))
        failed ||= !report.passed
      } catch (error) {
        console.log(JSON.stringify({
          case: `${options.mode}-${key}`,
          passed: false,
          error: error instanceof Error ? error.message : String(error),
        }))
        failed = true
      }
    }
  } finally {
    if (defaultSnapshot !== undefined) {
      try {
        const report = await restoreDefault(options, defaultSnapshot)
        console.log(JSON.stringify(report))
        failed ||= !report.passed
      } catch (error) {
        console.log(JSON.stringify({
          case: 'direct-default-restore',
          expected: defaultSnapshot.selection,
          passed: false,
          error: error instanceof Error ? error.message : String(error),
        }))
        failed = true
      }
    }
  }
  if (failed) process.exitCode = 1
}

await main()
