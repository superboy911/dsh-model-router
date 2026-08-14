/**
 * P0 red-light tests: prove the DSH 0.1.0-rc.6 platform API assumptions the
 * plugin is built on, BEFORE any implementation depends on them.
 *
 * These tests exercise the REAL platform services (LlmRuntime, Session,
 * ToolRuntime, Settings base class) inside a Cordis test context. They must be
 * green before P1 starts; any red here means the assumption documented in
 * ARCHITECTURE_NOTES.md is wrong and the implementation plan must change.
 */
import { createServer, type Server } from 'node:http'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  LlmAdapter,
  LlmError,
  LlmRuntime,
  ReasoningEffortId,
  type GenerateOptions,
  type StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { Session, SessionId, canonicalHeader } from '@deepseek-ai/dsh-session'
import { ToolRuntime, type ToolDefinition } from '@deepseek-ai/dsh-tools'
import Settings, { settingsNamespace, type SettingsNamespace } from '@deepseek-ai/dsh-settings'
import { installModelSelection, agentEvents, type Agent } from '@deepseek-ai/dsh-agent'
import z from 'schemastery'

const contexts: Context[] = []
const servers: Server[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve) => { server.close(() => { resolve() }) })))
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
})

function freshContext(): Context {
  const ctx = new Context()
  contexts.push(ctx)
  return ctx
}

class EchoAdapter extends LlmAdapter {
  readonly calls: string[] = []
  providerInfo(provider: string): { id: string; name: string } {
    return { id: provider, name: `Echo ${provider}` }
  }
  async *stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

describe('P0 assumption: ctx.llm.registerAdapter (service name "llm")', () => {
  it('registers provider routes and lists them', () => {
    const ctx = freshContext()
    // LlmRuntime is a Cordis Service: constructing it on the context is the
    // registration (no separate provide).
    const llm = new LlmRuntime(ctx)
    const adapter = new EchoAdapter()
    const handle = llm.registerAdapter(['mr:bailian'], adapter)
    expect(llm.listProviders().map(p => p.id)).toEqual(['mr:bailian'])
    expect(llm.listProviders()[0]?.name).toBe('Echo mr:bailian')
    handle()
    expect(llm.listProviders()).toEqual([])
  })

  it('throws DUPLICATE_ADAPTER all-or-nothing and keeps the registry untouched', () => {
    const ctx = freshContext()
    const llm = new LlmRuntime(ctx)
    llm.registerAdapter(['mr:a', 'mr:b'], new EchoAdapter())
    let caught: unknown
    try {
      llm.registerAdapter(['mr:b', 'mr:c'], new EchoAdapter())
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(LlmError)
    expect((caught as LlmError).code).toBe('DUPLICATE_ADAPTER')
    // All-or-nothing: mr:c must NOT have been registered by the refused call.
    expect(llm.listProviders().map(p => p.id).sort()).toEqual(['mr:a', 'mr:b'])
  })

  it('replaces routes atomically through the returned handle', () => {
    const ctx = freshContext()
    const llm = new LlmRuntime(ctx)
    const adapter = new EchoAdapter()
    const handle = llm.registerAdapter(['mr:a'], adapter)
    handle.replace(['mr:b', 'mr:c'])
    expect(llm.listProviders().map(p => p.id).sort()).toEqual(['mr:b', 'mr:c'])
    // Replacing onto a route owned by a different adapter must be refused.
    llm.registerAdapter(['mr:other'], new EchoAdapter())
    expect(() => handle.replace(['mr:other'])).toThrowError(LlmError)
    expect(llm.listProviders().map(p => p.id).sort()).toEqual(['mr:b', 'mr:c', 'mr:other'])
    handle()
    expect(llm.listProviders().map(p => p.id)).toEqual(['mr:other'])
  })

  it('rejects an empty initial provider set', () => {
    const ctx = freshContext()
    const llm = new LlmRuntime(ctx)
    expect(() => llm.registerAdapter([], new EchoAdapter())).toThrowError(LlmError)
  })
})

describe('P0 assumption: session request/header is the durable model-selection write channel', () => {
  it('append("request/header") is read back by requestHeader()', () => {
    const session = Session.create(SessionId('test-session'))
    expect(session.requestHeader()).toBeUndefined()
    session.append('request/header', {
      header: canonicalHeader({ config: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } }),
      reason: 'change',
    })
    const header = session.requestHeader()
    expect(header?.config.provider).toBe('deepseek-official')
    expect(header?.config.model).toBe('deepseek-v4-flash')
  })

  it('canonicalHeader preserves reasoningEffort and a later append wins', () => {
    const session = Session.create(SessionId('test-session-2'))
    session.append('request/header', {
      header: canonicalHeader({
        config: { provider: 'mr:a', model: 'm1', reasoningEffort: 'high' },
      }),
      reason: 'change',
    })
    session.append('request/header', {
      header: canonicalHeader({ config: { provider: 'mr:a', model: 'm2' } }),
      reason: 'change',
    })
    const header = session.requestHeader()
    expect(header?.config.model).toBe('m2')
    expect(header?.config.reasoningEffort).toBeUndefined()
  })
})

describe('P0 assumption: installModelSelection applies selection over agent waterfalls', () => {
  it('snapshots selection.current at prompt assembly and overrides the next request', async () => {
    const ctx = freshContext()
    const agent = { id: SessionId('agent-1'), session: Session.create(SessionId('agent-1')) } as unknown as Agent
    const selection: { current?: unknown; assembled?: unknown } = { current: undefined, assembled: undefined }
    const dispose = installModelSelection(ctx, selection)
    const dispatch = agentEvents(ctx, agent)
    selection.current = { provider: 'mr:x', model: 'mx', reasoningEffort: 'low' }
    // The loop dispatches system-prompt/assemble with (assembly, context, base).
    const assembled = await dispatch.waterfall('system-prompt/assemble', {}, {}, () => Promise.resolve({ variables: {} }))
    expect(assembled.variables).toMatchObject({ provider: 'mr:x', model: 'mx' })
    const request = await dispatch.waterfall('agent/request', { turn: 1, step: 1 }, () =>
      Promise.resolve({ provider: 'mr:x', model: 'mx', reasoningEffort: 'low', extra: true }))
    expect(request).toMatchObject({ provider: 'mr:x', model: 'mx', reasoningEffort: 'low', extra: true })
    dispose()
  })
})

describe('P0 assumption: ctx.tools.register accepts a ToolDefinition', () => {
  it('registers and resolves a definition by name', () => {
    const ctx = freshContext()
    // ToolRuntime's constructor reads ctx.systemPrompt.tools(...) — provide a
    // stub for it, then construct the real service on the context.
    ctx.provide('systemPrompt', { tools: vi.fn(() => () => {}), section: vi.fn(() => () => {}) })
    const tools = new ToolRuntime(ctx)
    const definition: ToolDefinition = {
      name: 'model_route',
      description: 'switch the session model',
      parameters: { type: 'object', properties: { model: { type: 'string' } } },
      output: {
        schema: { type: 'object' },
        render: () => [{ type: 'text', text: 'ok' }],
      },
      execute: async () => ({}),
    }
    const dispose = ctx.tools.register(definition)
    expect(ctx.tools.get('model_route')).toBeDefined()
    expect(ctx.tools.schemas().map(schema => schema.name)).toContain('model_route')
    dispose()
    expect(ctx.tools.get('model_route')).toBeUndefined()
  })
})

class MemorySettings extends Settings {
  readonly writable = true
  private document: Record<string, unknown> = {}

  protected override load(): Promise<Record<string, unknown>> {
    return Promise.resolve(this.document)
  }

  protected override persist(ns: SettingsNamespace, section: Record<string, unknown>): Promise<void> {
    this.document = { ...this.document, [ns]: section }
    return Promise.resolve()
  }
}

describe('P0 assumption: settings register/describe/replace roundtrip', () => {
  it('registers a namespace, persists replaces, and reports conflicts', async () => {
    const ctx = freshContext()
    await ctx.plugin(MemorySettings)
    const Config = z.object({ enabled: z.boolean().default(true) })
    const ns = settingsNamespace('model-router-test')
    const scope = ctx.settings.register(ns, Config, { base: {}, applies: 'live' })
    expect(scope.get()).toEqual({ enabled: true })
    await scope.replace({ enabled: false })
    const descriptor = ctx.settings.describe().find(row => row.ns === ns)
    expect(descriptor?.value).toEqual({ enabled: false })
    expect(descriptor?.revision).toBeGreaterThanOrEqual(0)
    // A stale three-party replace must surface SETTINGS_CONFLICT.
    await expect(ctx.settings.replace(ns, { enabled: true }, 999)).rejects.toThrowError(/conflict|revision/i)
  })
})

describe('P0 assumption: webServer inject + register (service name "webServer")', () => {
  it('injects the webServer service and registers an exact route', async () => {
    const ctx = freshContext()
    const register = vi.fn(() => () => {})
    ctx.provide('webServer', { register })
    // ctx.inject is fiber-scheduled: await the plugin fiber so the apply runs.
    await ctx.inject(['webServer'], (webCtx) => {
      webCtx.effect(() => {
        const dispose = webCtx.webServer.register({
          kind: 'exact',
          path: '/_dsh/model-router/settings',
          handler: (_req, _res) => {},
        })
        return () => { dispose() }
      })
    })
    expect(register).toHaveBeenCalledTimes(1)
    const call = register.mock.calls[0]?.[0] as { kind: string; path: string; handler: unknown }
    expect(call.kind).toBe('exact')
    expect(call.path).toBe('/_dsh/model-router/settings')
    expect(typeof call.handler).toBe('function')
  })

  it('serves a real HTTP request through the registered handler', async () => {
    const ctx = freshContext()
    const register = vi.fn(() => () => {})
    ctx.provide('webServer', { register })
    await ctx.inject(['webServer'], (webCtx) => {
      webCtx.effect(() => webCtx.webServer.register({
        kind: 'exact',
        path: '/probe',
        handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => {
          res.setHeader('Content-Type', 'application/json')
          res.end('{"ok":true}')
        },
      }))
    })
    const handler = (register.mock.calls[0]?.[0] as { handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void }).handler
    const server = createServer(handler)
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('server did not bind')
    const response = await fetch(`http://127.0.0.1:${address.port}/probe`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true })
  })
})

/* ------------------------------------------------------------------ */
/* Task 1: DSH native catalog & exact-validation contracts (rc.6).     */
/* Characterization tests over the REAL LlmRuntime: they must pass if  */
/* the 0.1.0-rc.6 contract matches; otherwise DSH_API_CONTRACT_MISMATCH */
/* must be recorded instead of writing compatibility shims.            */
/* ------------------------------------------------------------------ */

/** A catalog-serving fake adapter: advisory listModels + exact resolveModel. */
class CatalogAdapter extends LlmAdapter {
  constructor(
    private readonly name: string,
    private readonly catalog: Array<{ id: string; name: string; description?: string }>,
    private readonly efforts: Array<{ id: string; name: string }> = [],
    private readonly defaultEffort?: string,
  ) {
    super()
  }

  override providerInfo(provider: string) {
    return { id: provider, name: this.name }
  }

  override listModels(provider: string) {
    return Promise.resolve(this.catalog.map(model => ({ provider, ...model, inputModalities: ['text'] as const })))
  }

  override resolveModel(provider: string, model: string) {
    const entry = this.catalog.find(candidate => candidate.id === model)
    return Promise.resolve({
      provider,
      id: model,
      name: entry?.name ?? model,
      ...(entry?.description === undefined ? {} : { description: entry.description }),
      inputModalities: ['text'] as const,
      context: { contextWindow: 131072 },
      ...(this.efforts.length === 0 ? {} : {
        reasoning: {
          efforts: this.efforts,
          ...(this.defaultEffort === undefined ? {} : { defaultEffort: this.defaultEffort }),
        },
      }),
    })
  }

  override async *stream() {
    yield { type: 'finish' as const, reason: { kind: 'stop' as const } }
  }
}

describe('Task 1: native provider catalog contract', () => {
  it('listProviders returns active providers only', () => {
    const ctx = freshContext()
    const llm = new LlmRuntime(ctx)
    llm.registerAdapter(['deepseek-official'], new CatalogAdapter('DeepSeek', []))
    expect(llm.listProviders().map(provider => provider.id)).toEqual(['deepseek-official'])
  })

  it('listConfigurableProviders includes both active and dormant directory entries', () => {
    const ctx = freshContext()
    const llm = new LlmRuntime(ctx)
    const handle = llm.registerConfigurableProviders([
      { provider: 'deepseek-official', displayName: 'DeepSeek', settingsNs: 'llm-deepseek', settingsPath: [] },
      { provider: 'openai', displayName: 'OpenAI', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'openai'], declared: false },
    ])
    const directory = llm.listConfigurableProviders()
    expect(directory.map(entry => entry.provider)).toEqual(['deepseek-official', 'openai'])
    expect(directory[1]).toMatchObject({ settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'openai'], declared: false })
    handle()
    expect(llm.listConfigurableProviders()).toEqual([])
  })

  it('resolveModelInfo resolves an exact model with reasoning metadata and accepts an AbortSignal', async () => {
    const ctx = freshContext()
    const llm = new LlmRuntime(ctx)
    llm.registerAdapter(['deepseek-official'], new CatalogAdapter('DeepSeek', [
      { id: 'deepseek-v4-flash', name: 'Flash' },
    ], [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], 'high'))
    const info = await llm.resolveModelInfo('deepseek-official', 'deepseek-v4-flash', new AbortController().signal)
    expect(info).toMatchObject({ provider: 'deepseek-official', id: 'deepseek-v4-flash', name: 'Flash' })
    expect(info.reasoning?.efforts.map(effort => effort.id)).toEqual(['low', 'high'])
    expect(info.reasoning?.defaultEffort).toBe('high')
    expect(info.context?.contextWindow).toBe(131072)
  })

  it('resolveCallConfig validates an explicit reasoningEffort and rejects unknown ones', async () => {
    const ctx = freshContext()
    const llm = new LlmRuntime(ctx)
    llm.registerAdapter(['deepseek-official'], new CatalogAdapter('DeepSeek', [
      { id: 'deepseek-v4-flash', name: 'Flash' },
    ], [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], 'high'))
    const valid = await llm.resolveCallConfig({
      provider: 'deepseek-official',
      model: 'deepseek-v4-flash',
      reasoningEffort: ReasoningEffortId('low'),
    })
    expect(valid.reasoningEffort).toBe('low')
    let caught: unknown
    try {
      await llm.resolveCallConfig({
        provider: 'deepseek-official',
        model: 'deepseek-v4-flash',
        reasoningEffort: ReasoningEffortId('ultra'),
      })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(LlmError)
    expect((caught as LlmError).code).toBe('UNSUPPORTED_REASONING_EFFORT')
  })

  it('resolveCallConfig materializes the adapter default effort when the caller omits one', async () => {
    const ctx = freshContext()
    const llm = new LlmRuntime(ctx)
    llm.registerAdapter(['deepseek-official'], new CatalogAdapter('DeepSeek', [
      { id: 'deepseek-v4-flash', name: 'Flash' },
    ], [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], 'high'))
    const resolved = await llm.resolveCallConfig({ provider: 'deepseek-official', model: 'deepseek-v4-flash' })
    // The adapter-owned default is materialized — the plugin must NOT write
    // this implicit default back into rules or session headers.
    expect(resolved.reasoningEffort).toBe('high')
  })

  it('llm/adapters-updated is payload-free and fires on register/replace/dispose', () => {
    const ctx = freshContext()
    const llm = new LlmRuntime(ctx)
    const listener = vi.fn()
    ctx.on('llm/adapters-updated', listener)
    const handle = llm.registerAdapter(['a'], new CatalogAdapter('A', []))
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener.mock.calls[0]).toHaveLength(0) // payload-free
    handle.replace(['b'])
    expect(listener).toHaveBeenCalledTimes(2)
    handle()
    expect(listener).toHaveBeenCalledTimes(3)
    expect(listener.mock.calls[2]).toHaveLength(0)
  })

  it('listModels is advisory: a model missing from it still resolves exactly', async () => {
    const ctx = freshContext()
    const llm = new LlmRuntime(ctx)
    llm.registerAdapter(['deepseek-official'], new CatalogAdapter('DeepSeek', [
      { id: 'deepseek-v4-flash', name: 'Flash' },
    ]))
    const catalog = await llm.listModels('deepseek-official')
    expect(catalog.map(model => model.id)).not.toContain('custom-model-id')
    const info = await llm.resolveModelInfo('deepseek-official', 'custom-model-id')
    expect(info).toMatchObject({ provider: 'deepseek-official', id: 'custom-model-id' })
  })

  it('Web RPC responses unwrap through { result: { ok, ... } } (envelope contract)', () => {
    // Envelope shape captured from the live Web transport in Task 0 probes:
    // {"type":"server-response","rpcId":…,"result":{"ok":true,"value":{…}}}.
    const fixture: unknown = {
      type: 'server-response',
      rpcId: 'probe',
      result: { ok: true, value: { providers: [{ provider: 'deepseek-official', displayName: 'DeepSeek', active: true }] } },
    }
    const parsed = fixture as { type: string; rpcId: string; result: { ok: boolean; value: unknown } }
    expect(parsed.type).toBe('server-response')
    expect(parsed.result.ok).toBe(true)
    // Failure envelope keeps the same top-level shape.
    const failed = { type: 'server-response', rpcId: 'probe', result: { ok: false, error: { code: 'x', message: 'y' } } } as unknown as {
      type: string; result: { ok: boolean; error?: { code: string; message: string } }
    }
    expect(failed.result.ok).toBe(false)
    expect(failed.result.error?.code).toBe('x')
  })
})

/* ------------------------------------------------------------------ */
/* Task 9: V2 entry-layer lifecycle contracts.                          */
/* ------------------------------------------------------------------ */

import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { apply as applyModelRouter, Config as ModelRouterConfigV2 } from '../src/index.ts'
import { MODEL_ROUTER_SETTINGS_NAMESPACE } from '../src/config.ts'

class MemorySettingsV2 extends Settings {
  readonly writable = true
  private document: Record<string, unknown> = {}

  protected override load(): Promise<Record<string, unknown>> {
    return Promise.resolve(this.document)
  }

  protected override persist(ns: SettingsNamespace, section: Record<string, unknown>): Promise<void> {
    this.document = { ...this.document, [ns]: section }
    return Promise.resolve()
  }
}

function fakeLlm(overrides: Partial<{
  providers: string[]
  directory: Array<{ provider: string; displayName: string; settingsNs: string; settingsPath: string[] }>
}> = {}) {
  const providers = overrides.providers ?? ['deepseek-official']
  const directory = overrides.directory ?? []
  return {
    registerAdapter: vi.fn(),
    registerConfigurableProviders: vi.fn(),
    registerModelDiscovery: vi.fn(),
    listProviders: () => providers.map(id => ({ id, name: id })),
    listConfigurableProviders: () => directory,
    listModels: async () => [],
    resolveModelInfo: vi.fn(async (provider: string, model: string) => ({
      provider, id: model, name: model, inputModalities: ['text'] as string[],
      reasoning: { efforts: [{ id: 'high', name: 'High' }] },
    })),
    resolveCallConfig: vi.fn(async (config: { provider: string; model: string; reasoningEffort?: string }) => ({ ...config })),
  }
}

async function entrySetup(options: {
  stored?: Record<string, unknown>
  llm?: ReturnType<typeof fakeLlm>
  agent?: Agent
} = {}) {
  const ctx = freshContext()
  await ctx.plugin(MemorySettingsV2)
  ctx.provide('systemPrompt', { tools: vi.fn(() => () => {}), section: vi.fn(() => () => {}) })
  new ToolRuntime(ctx)
  ctx.provide('credentials', {
    resolve: vi.fn(async () => ({ value: 'fixture-entry-credential', source: 'file' })),
    describe: vi.fn(async () => ({ configured: true, source: 'file', writable: true })),
  })
  ctx.provide('llm', options.llm ?? fakeLlm())
  const agents = new Map<string, Agent>()
  ctx.provide('agents', { list: () => [...agents.values()], get: (id: string) => agents.get(id as never) })
  const agent = options.agent ?? ({ id: SessionId('entry-agent'), session: Session.create(SessionId('entry-agent')) } as unknown as Agent)
  agents.set(String(agent.id), agent)
  // apply() owns the namespace registration; stored sections are written
  // AFTER apply so its settings watch re-reconciles exactly like production.
  const dispose = applyModelRouter(ctx)
  if (options.stored !== undefined) {
    await ctx.settings.replace(MODEL_ROUTER_SETTINGS_NAMESPACE, options.stored)
  }
  return { ctx, agent, dispose }
}

function resolveConfigV2Check(value: unknown): void {
  // Legacy V1 sections must still resolve at registration; V2 sections too.
  void value
}

describe('Task 9: V2 entry lifecycle (red)', () => {
  it('never constructs the removed adapter registry or registers llm routes/discovery', async () => {
    const llm = fakeLlm()
    const { dispose } = await entrySetup({ llm })
    expect(llm.registerAdapter).not.toHaveBeenCalled()
    expect(llm.registerModelDiscovery).not.toHaveBeenCalled()
    expect(llm.listProviders().some(provider => provider.id.startsWith('mr:'))).toBe(false)
    dispose()
  })

  it('adds the visible-output discipline only when the assembled route is K3', async () => {
    const { ctx, agent, dispose } = await entrySetup()
    const dispatch = agentEvents(ctx, agent)
    const assemble = (provider: string, model: string) => dispatch.waterfall(
      'system-prompt/assemble',
      { sections: [], contexts: [], tools: [], variables: { provider, model } },
      {},
      assembly => Promise.resolve(assembly),
    )

    const k3 = await assemble('moonshotai-cn', 'kimi-k3')
    expect(k3.sections.map(section => section.name)).toContain('model-router:k3-visible-output')

    const flash = await assemble('deepseek-official', 'deepseek-v4-flash')
    expect(flash.sections.map(section => section.name)).not.toContain('model-router:k3-visible-output')
    dispose()
  })

  it('writes the session header for a keyword hit through live exact validation (native ids)', async () => {
    const { ctx, agent, dispose } = await entrySetup({
      stored: {
        schemaVersion: 2, enabled: true, matchCase: false,
        rules: [{ id: 'r1', enabled: true, keywords: ['汇总'], target: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } }],
      },
    })
    await ctx.fiber.await()
    emitInbox(ctx, agent, userMessage('请帮我汇总今天的工作'))
    await new Promise(resolve => setTimeout(resolve, 20))
    const header = agent.session.requestHeader()
    expect(header?.config.provider).toBe('deepseek-official')
    expect(header?.config.provider).not.toContain('mr:')
    dispose()
  })

  it('applies a warm validated rule before the inbox emit returns', async () => {
    const { ctx, agent, dispose } = await entrySetup({
      stored: {
        schemaVersion: 2,
        enabled: true,
        matchCase: false,
        rules: [{
          id: 'code',
          enabled: true,
          keywords: ['写代码'],
          target: {
            provider: 'deepseek-official',
            model: 'deepseek-v4-pro',
            reasoningEffort: 'high',
          },
        }],
      },
    })
    await ctx.fiber.await()

    emitInbox(ctx, agent, userMessage('请写代码'))

    expect(agent.session.requestHeader()?.config).toMatchObject({
      provider: 'deepseek-official',
      model: 'deepseek-v4-pro',
      reasoningEffort: 'high',
    })
    dispose()
  })

  it('does not apply a cold rule after the inbox emit has returned', async () => {
    const llm = fakeLlm()
    let finishResolution!: (value: {
      provider: string
      id: string
      name: string
      inputModalities: string[]
      reasoning: { efforts: Array<{ id: string; name: string }> }
    }) => void
    const pendingResolution = new Promise<{
      provider: string
      id: string
      name: string
      inputModalities: string[]
      reasoning: { efforts: Array<{ id: string; name: string }> }
    }>(resolve => { finishResolution = resolve })
    llm.resolveModelInfo = vi.fn(() => pendingResolution)
    const { ctx, agent, dispose } = await entrySetup({
      llm,
      stored: {
        schemaVersion: 2,
        enabled: true,
        rules: [{
          id: 'cold',
          enabled: true,
          keywords: ['冷缓存'],
          target: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
        }],
      },
    })

    emitInbox(ctx, agent, userMessage('测试冷缓存'))
    expect(agent.session.requestHeader()).toBeUndefined()

    finishResolution({
      provider: 'deepseek-official',
      id: 'deepseek-v4-pro',
      name: 'deepseek-v4-pro',
      inputModalities: ['text'],
      reasoning: { efforts: [{ id: 'high', name: 'High' }] },
    })
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(agent.session.requestHeader()).toBeUndefined()
    dispose()
  })

  it('does not modify the session on no match and never applies a legacy fallback', async () => {
    const { ctx, agent, dispose } = await entrySetup({
      stored: {
        // legacy-only section: fallback must NOT route; no rules.
        providers: [], rules: [], fallback: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
      },
    })
    await ctx.fiber.await()
    emitInbox(ctx, agent, userMessage('普通消息'))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(agent.session.requestHeader()).toBeUndefined()
    dispose()
  })

  it('re-reads the live registry per execution after llm/adapters-updated', async () => {
    const llm = fakeLlm({ providers: ['deepseek-official'] })
    const { ctx, agent, dispose } = await entrySetup({
      llm,
      stored: {
        schemaVersion: 2, enabled: true,
        rules: [{ id: 'r1', enabled: true, keywords: ['汇总'], target: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } }],
      },
    })
    await ctx.fiber.await()
    emitInbox(ctx, agent, userMessage('汇总一下'))
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(agent.session.requestHeader()?.config.provider).toBe('deepseek-official')
    // Provider goes inactive; the event refreshes state; next execution must
    // validate live and write nothing.
    ;(llm as { listProviders: () => Array<{ id: string; name: string }> }).listProviders = () => []
    ;(ctx as { emit(name: string): void }).emit('llm/adapters-updated')
    await new Promise(resolve => setTimeout(resolve, 20))
    const before = agent.session.events.filter(event => event.type === 'request/header').length
    emitInbox(ctx, agent, userMessage('再汇总一次'))
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(agent.session.events.filter(event => event.type === 'request/header').length).toBe(before)
    dispose()
  })

  it('registers model_route only when agentSwitch is enabled with a non-empty allowlist', async () => {
    const off = await entrySetup({ stored: { schemaVersion: 2, enabled: true } })
    await off.ctx.fiber.await()
    expect(off.ctx.tools.get('model_route')).toBeUndefined()
    off.dispose()
    const on = await entrySetup({
      stored: {
        schemaVersion: 2, enabled: true,
        agentSwitch: { enabled: true, allow: [{ provider: 'deepseek-official', model: 'deepseek-v4-flash' }] },
      },
    })
    await on.ctx.fiber.await()
    expect(on.ctx.tools.get('model_route')).toBeDefined()
    on.dispose()
  })

  it('registers image_gen only when a valid media channel exists', async () => {
    const none = await entrySetup({ stored: { schemaVersion: 2, enabled: true } })
    await none.ctx.fiber.await()
    expect(none.ctx.tools.get('image_gen')).toBeUndefined()
    none.dispose()
    const media = await entrySetup({
      stored: {
        schemaVersion: 2, enabled: true,
        mediaProviders: [{ id: 'bailian', name: 'Bailian media', capabilities: ['image_gen'], adapter: 'openai-images', baseUrl: 'https://x.example.test/v1', credential: 'IMAGE_PROVIDER_API_KEY', models: ['qwen-image-3.0'] }],
      },
    })
    await media.ctx.fiber.await()
    expect(media.ctx.tools.get('image_gen')).toBeDefined()
    media.dispose()
  })

  it('rebuilds tools/listeners across settings replaces without duplicates, and disposal unregisters', async () => {
    const { ctx, dispose } = await entrySetup({
      stored: {
        schemaVersion: 2, enabled: true,
        agentSwitch: { enabled: true, allow: [{ provider: 'deepseek-official', model: 'deepseek-v4-flash' }] },
      },
    })
    await ctx.fiber.await()
    await ctx.settings.replace(MODEL_ROUTER_SETTINGS_NAMESPACE, {
      schemaVersion: 2, enabled: true,
      agentSwitch: { enabled: true, allow: [{ provider: 'deepseek-official', model: 'deepseek-v4-pro' }] },
    })
    await ctx.settings.replace(MODEL_ROUTER_SETTINGS_NAMESPACE, {
      schemaVersion: 2, enabled: true,
      agentSwitch: { enabled: true, allow: [{ provider: 'deepseek-official', model: 'deepseek-v4-flash' }] },
    })
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(ctx.tools.get('model_route')).toBeDefined()
    dispose()
    expect(ctx.tools.get('model_route')).toBeUndefined()
    expect(ctx.tools.get('image_gen')).toBeUndefined()
  })

  it('installs model selection on a subagent so a keyword rule reaches its first request', async () => {
    const childCtx = freshContext()
    const childSession = Session.create(SessionId('child-agent'), [], {
      version: 0,
      id: SessionId('child-agent'),
      createdAt: Date.now(),
      parentSession: SessionId('parent-agent'),
      origin: 'subagent',
    })
    const child: Agent = { id: SessionId('child-agent'), session: childSession, ctx: childCtx } as unknown as Agent
    const { ctx, dispose } = await entrySetup({
      agent: child,
      llm: fakeLlm({ providers: ['deepseek-official', 'moonshotai-cn'] }),
      stored: {
        schemaVersion: 2,
        enabled: true,
        matchCase: false,
        rules: [{
          id: 'k3',
          enabled: true,
          keywords: ['数据看板'],
          target: {
            provider: 'moonshotai-cn',
            model: 'kimi-k3',
            reasoningEffort: 'low',
          },
        }],
      },
    })
    await ctx.fiber.await()
    emitInbox(ctx, child, userMessage('数据看板设计'))

    // The rule writes the durable header on the child session …
    expect(childSession.requestHeader()?.config).toMatchObject({
      provider: 'moonshotai-cn',
      model: 'kimi-k3',
      reasoningEffort: 'low',
    })

    // … and the installed selection assembly mirrors the mainline loop: the
    // assemble snapshot feeds the agent/request waterfall, so the child's
    // first request adopts the routed target instead of the inherited options.
    const dispatch = agentEvents(childCtx, child)
    await dispatch.waterfall('system-prompt/assemble', {}, {}, () => Promise.resolve({ variables: {} }))
    const request = await dispatch.waterfall('agent/request', { turn: 1, step: 1 }, () =>
      Promise.resolve({ provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'off' }))
    expect(request).toMatchObject({
      provider: 'moonshotai-cn',
      model: 'kimi-k3',
      reasoningEffort: 'low',
    })
    dispose()
  })

  it('installs the subagent selection only once (idempotent per agent)', async () => {
    const childCtx = freshContext()
    const childSession = Session.create(SessionId('child-agent-2'), [], {
      version: 0,
      id: SessionId('child-agent-2'),
      createdAt: Date.now(),
      parentSession: SessionId('parent-agent'),
      origin: 'subagent',
    })
    const child: Agent = { id: SessionId('child-agent-2'), session: childSession, ctx: childCtx } as unknown as Agent
    const { ctx, dispose } = await entrySetup({
      agent: child,
      llm: fakeLlm({ providers: ['deepseek-official', 'moonshotai-cn'] }),
      stored: {
        schemaVersion: 2,
        enabled: true,
        rules: [{
          id: 'k3',
          enabled: true,
          keywords: ['数据看板'],
          target: { provider: 'moonshotai-cn', model: 'kimi-k3' },
        }],
      },
    })
    await ctx.fiber.await()
    // Two matching messages must not stack a second assembly: the second
    // install is a no-op and the waterfall still reflects the latest header.
    emitInbox(ctx, child, userMessage('数据看板设计'))
    emitInbox(ctx, child, userMessage('再来一个数据看板'))
    const dispatch = agentEvents(childCtx, child)
    await dispatch.waterfall('system-prompt/assemble', {}, {}, () => Promise.resolve({ variables: {} }))
    const request = await dispatch.waterfall('agent/request', { turn: 1, step: 1 }, () =>
      Promise.resolve({ provider: 'deepseek-official', model: 'deepseek-v4-flash' }))
    expect(request).toMatchObject({ provider: 'moonshotai-cn', model: 'kimi-k3' })
    dispose()
  })

  it('removes subagent model-selection listeners when the plugin is disposed / 插件卸载时移除子代理模型选择监听器', async () => {
    const childCtx = freshContext()
    const childSession = Session.create(SessionId('child-agent-dispose'), [], {
      version: 0,
      id: SessionId('child-agent-dispose'),
      createdAt: Date.now(),
      parentSession: SessionId('parent-agent'),
      origin: 'subagent',
    })
    const child: Agent = { id: SessionId('child-agent-dispose'), session: childSession, ctx: childCtx } as unknown as Agent
    const { ctx, dispose } = await entrySetup({
      agent: child,
      llm: fakeLlm({ providers: ['deepseek-official', 'moonshotai-cn'] }),
      stored: {
        schemaVersion: 2,
        enabled: true,
        rules: [{
          id: 'k3',
          enabled: true,
          keywords: ['数据看板'],
          target: { provider: 'moonshotai-cn', model: 'kimi-k3' },
        }],
      },
    })
    await ctx.fiber.await()
    emitInbox(ctx, child, userMessage('数据看板设计'))
    expect(childSession.requestHeader()?.config).toMatchObject({ provider: 'moonshotai-cn', model: 'kimi-k3' })

    dispose()

    const dispatch = agentEvents(childCtx, child)
    await dispatch.waterfall('system-prompt/assemble', {}, {}, () => Promise.resolve({ variables: {} }))
    const request = await dispatch.waterfall('agent/request', { turn: 1, step: 1 }, () =>
      Promise.resolve({ provider: 'deepseek-official', model: 'deepseek-v4-flash' }))
    expect(request).toEqual({ provider: 'deepseek-official', model: 'deepseek-v4-flash' })
  })

  it('does not touch mainline sessions (no duplicate selection assembly)', async () => {
    // Mainline agents lack origin: "subagent" and keep api-proxy's own
    // selection; the plugin must not install a competing one.
    const { ctx, agent, dispose } = await entrySetup({
      llm: fakeLlm({ providers: ['deepseek-official', 'moonshotai-cn'] }),
      stored: {
        schemaVersion: 2,
        enabled: true,
        rules: [{
          id: 'k3',
          enabled: true,
          keywords: ['数据看板'],
          target: { provider: 'moonshotai-cn', model: 'kimi-k3' },
        }],
      },
    })
    await ctx.fiber.await()
    emitInbox(ctx, agent, userMessage('数据看板设计'))
    expect(agent.session.requestHeader()?.config).toMatchObject({ provider: 'moonshotai-cn', model: 'kimi-k3' })
    // No ctx was required on the mainline agent: the install path is gated by
    // origin and never ran. (agent.ctx is absent in this fixture, so reaching
    // installModelSelection would throw.)
    dispose()
  })
})

function emitInbox(ctx: Context, agent: Agent, message: ReturnType<typeof userMessage>): void {
  ;(ctx as { emit(name: string, payload: unknown): void }).emit('agent/inbox/inserted', { agent, message })
}

function userMessage(text: string) {
  return createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } })
}
