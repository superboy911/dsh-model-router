import { createServer, type Server } from 'node:http'
import { spawn } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'

const servers: Server[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => { resolve() }))))
})

function runAcceptance(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/accept-model-routing.mjs', ...args], {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', chunk => { stdout += chunk.toString('utf8') })
    child.stderr.on('data', chunk => { stderr += chunk.toString('utf8') })
    child.once('error', reject)
    child.once('close', code => { resolve({ code, stdout, stderr }) })
  })
}

function reportsOf(stdout: string): Array<Record<string, unknown>> {
  return stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as Record<string, unknown>)
}

describe('bounded DSH acceptance script', () => {
  it('uses queue admission and verifies assistant provenance in direct mode', async () => {
    const rpcIds = new Set<string>()
    const promptPayloads: Array<Record<string, unknown>> = []
    const selections: Array<Record<string, unknown>> = []
    let created = 0
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', chunk => { raw += chunk.toString('utf8') })
      req.on('end', () => {
        const body = JSON.parse(raw) as { rpcId: string; method: string; payload: Record<string, unknown> }
        rpcIds.add(body.rpcId)
        if (body.method === 'session.prompt') promptPayloads.push(body.payload)
        if (body.method === 'session.selectModel') selections.push(body.payload)
        const value = body.method === 'session.create'
          ? { sessionId: ['session-default-snapshot', 'session-direct-flash', 'session-default-verify'][created++] }
          : body.method === 'session.models'
            ? { current: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' }, routable: true, groups: [], failures: [] }
          : body.method === 'session.selectModel'
            ? { selected: body.payload }
            : body.method === 'session.prompt'
              ? { accepted: true }
              : {
                  events: [
                    { event: { seq: 0, type: 'request/header', data: { header: { config: { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'high' } }, reason: 'change' } } },
                    { event: { seq: 1, type: 'assistant/message', data: { message: { source: { kind: 'model', provider: 'deepseek-official', model: 'deepseek-v4-flash' }, role: 'assistant', content: [] } } } },
                    { event: { seq: 2, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } } },
                  ],
                  hasMore: false,
                }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          type: 'server-response',
          rpcId: body.rpcId,
          result: { ok: true, value },
        }))
      })
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')

    const result = await runAcceptance([
      '--',
      '--base-url', `http://127.0.0.1:${address.port}`,
      '--mode', 'direct',
      '--models', 'flash',
      '--timeout-ms', '5000',
    ])

    expect(result).toMatchObject({ code: 0, stderr: '' })
    const reports = reportsOf(result.stdout)
    expect(reports[0]).toMatchObject({
      case: 'direct-flash',
      sessionId: 'session-direct-flash',
      expected: { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'high' },
      assistantSource: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
      assistantBlocks: [],
      passed: true,
    })
    expect(reports[1]).toMatchObject({
      case: 'direct-default-restore',
      expected: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' },
      actual: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' },
      passed: true,
    })
    expect(promptPayloads).toEqual([{
      sessionId: 'session-direct-flash',
      mode: 'queue',
      content: [{ type: 'text', text: '请只回复：连接正常。' }],
    }])
    expect(selections).toEqual([
      { sessionId: 'session-direct-flash', provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'high' },
      { sessionId: 'session-default-snapshot', provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' },
    ])
    expect(rpcIds.size).toBe(9)
  })

  it('uses only keyword-routed cases by default in routing mode', async () => {
    const expected = [
      { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
      { provider: 'moonshotai-cn', model: 'kimi-k3', reasoningEffort: 'low' },
      { provider: 'bailian-agent', model: 'qwen3.7-plus' },
    ]
    let created = 0
    const sessions = new Map<string, typeof expected[number]>()
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', chunk => { raw += chunk.toString('utf8') })
      req.on('end', () => {
        const body = JSON.parse(raw) as { rpcId: string; method: string; payload: Record<string, unknown> }
        let value: unknown
        if (body.method === 'session.create') {
          const sessionId = `session-routing-${created}`
          sessions.set(sessionId, expected[created]!)
          created += 1
          value = { sessionId }
        } else if (body.method === 'session.prompt') {
          value = { accepted: true }
        } else {
          const selection = sessions.get(String(body.payload.sessionId))!
          value = {
            events: [
              { event: { seq: 0, type: 'request/header', data: { header: { config: selection }, reason: 'change' } } },
              { event: { seq: 1, type: 'assistant/message', data: { message: { source: { kind: 'model', provider: selection.provider, model: selection.model }, role: 'assistant', content: [] } } } },
              { event: { seq: 2, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } } },
            ],
            hasMore: false,
          }
        }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ type: 'server-response', rpcId: body.rpcId, result: { ok: true, value } }))
      })
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')

    const result = await runAcceptance([
      '--base-url', `http://127.0.0.1:${address.port}`,
      '--mode', 'routing',
      '--timeout-ms', '5000',
    ])

    expect(result).toMatchObject({ code: 0, stderr: '' })
    expect(reportsOf(result.stdout).map(report => report.case)).toEqual(['routing-pro', 'routing-k3', 'routing-qwen'])
  })

  it('keeps Flash as an explicit default-route assertion rather than a keyword case', async () => {
    const unknown = await runAcceptance([
      '--base-url', 'http://127.0.0.1:9',
      '--mode', 'routing',
      '--models', 'flash',
      '--timeout-ms', '1000',
    ])
    expect(unknown.code).toBe(1)
    expect(reportsOf(unknown.stdout)).toEqual([{ case: 'routing-flash', passed: false, error: 'unknown case flash' }])

    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', chunk => { raw += chunk.toString('utf8') })
      req.on('end', () => {
        const body = JSON.parse(raw) as { rpcId: string; method: string }
        const selection = { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'high' }
        const value = body.method === 'session.create'
          ? { sessionId: 'session-routing-default' }
          : body.method === 'session.prompt'
            ? { accepted: true }
            : {
                events: [
                  { event: { seq: 0, type: 'request/header', data: { header: { config: selection }, reason: 'default' } } },
                  { event: { seq: 1, type: 'assistant/message', data: { message: { source: { kind: 'model', provider: selection.provider, model: selection.model }, role: 'assistant', content: [] } } } },
                  { event: { seq: 2, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } } },
                ],
                hasMore: false,
              }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ type: 'server-response', rpcId: body.rpcId, result: { ok: true, value } }))
      })
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')

    const fallback = await runAcceptance([
      '--base-url', `http://127.0.0.1:${address.port}`,
      '--mode', 'routing',
      '--models', 'default',
      '--timeout-ms', '5000',
    ])
    expect(fallback.code).toBe(0)
    expect(reportsOf(fallback.stdout)[0]).toMatchObject({ case: 'routing-default', expected: { reasoningEffort: 'high' }, passed: true })
  })

  it('restores the original deployment default after a direct-mode timeout', async () => {
    const selections: Array<Record<string, unknown>> = []
    let created = 0
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', chunk => { raw += chunk.toString('utf8') })
      req.on('end', () => {
        const body = JSON.parse(raw) as { rpcId: string; method: string; payload: Record<string, unknown> }
        if (body.method === 'session.selectModel') selections.push(body.payload)
        const value = body.method === 'session.create'
          ? { sessionId: ['session-snapshot', 'session-timeout-direct', 'session-verify'][created++] }
          : body.method === 'session.models'
            ? { current: { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'high' }, routable: true, groups: [], failures: [] }
            : body.method === 'session.history'
              ? { events: [], hasMore: false }
              : body.method === 'session.cancel'
                ? { cancelled: true }
                : body.method === 'session.selectModel'
                  ? { selected: body.payload }
                  : { accepted: true }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ type: 'server-response', rpcId: body.rpcId, result: { ok: true, value } }))
      })
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')

    const result = await runAcceptance([
      '--base-url', `http://127.0.0.1:${address.port}`,
      '--mode', 'direct',
      '--models', 'pro',
      '--timeout-ms', '1000',
    ])

    expect(result.code).toBe(1)
    expect(selections.at(-1)).toEqual({
      sessionId: 'session-snapshot',
      provider: 'deepseek-official',
      model: 'deepseek-v4-flash',
      reasoningEffort: 'high',
    })
    expect(reportsOf(result.stdout).at(-1)).toMatchObject({ case: 'direct-default-restore', passed: true })
  })

  it('cancels a session whose turn exceeds the case deadline', async () => {
    const methods: string[] = []
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', chunk => { raw += chunk.toString('utf8') })
      req.on('end', () => {
        const body = JSON.parse(raw) as { rpcId: string; method: string }
        methods.push(body.method)
        const value = body.method === 'session.create'
          ? { sessionId: 'session-timeout' }
          : body.method === 'session.history'
            ? { events: [], hasMore: false }
            : body.method === 'session.cancel'
              ? { cancelled: true }
              : { accepted: true }
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          type: 'server-response',
          rpcId: body.rpcId,
          result: { ok: true, value },
        }))
      })
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')

    const result = await runAcceptance([
      '--base-url', `http://127.0.0.1:${address.port}`,
      '--mode', 'routing',
      '--models', 'pro',
      '--timeout-ms', '1000',
    ])

    expect(result.code).toBe(1)
    expect(methods).toContain('session.cancel')
    expect(JSON.parse(result.stdout.trim())).toMatchObject({ case: 'routing-pro', passed: false })
  })
})
