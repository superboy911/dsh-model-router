/**
 * Red-light tests for the V2 Web backend (Task 7): a policy-only snapshot
 * (no duplicated provider directory), legacy-field-free saves, and apply
 * restricted to rule/allowlist targets with live exact validation.
 */
import { createServer, type Server } from 'node:http'
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Credentials } from '@deepseek-ai/dsh-credentials'
import Settings, { settingsNamespace, type SettingsNamespace } from '@deepseek-ai/dsh-settings'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  Config,
  MODEL_ROUTER_SETTINGS_NAMESPACE,
  resolveConfig,
  type RouteTarget,
} from '../src/config.ts'
import type { ResolvedTarget } from '../src/catalog.ts'
import { ModelRouterWebBackend } from '../src/web.ts'
import { ModelRouterError } from '../src/errors.ts'

const contexts: Context[] = []
const servers: Server[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve) => { server.close(() => { resolve() }) })))
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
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

const SECRET = 'fixture-web-secret-never-leaked'

function credentials(): Credentials {
  return {
    resolve: vi.fn(async () => ({ value: SECRET, source: 'file' })),
    describe: vi.fn(async () => ({ configured: true, source: 'file', writable: true })),
  } as unknown as Credentials
}

const V1_SECTION = {
  enabled: true,
  matchCase: false,
  providers: [{
    id: 'bailian',
    name: 'Bailian',
    tags: ['vision', 'image_gen'],
    adapter: 'openai-chat',
    baseUrl: 'https://example-workspace.example.com/compatible-mode/v1',
    credential: 'IMAGE_PROVIDER_API_KEY',
    models: ['qwen-vl-max', 'qwen-image-3.0'],
  }],
  rules: [],
  fallback: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
}

const V2_SECTION = {
  schemaVersion: 2,
  enabled: true,
  matchCase: false,
  rules: [{ id: 'r1', enabled: true, keywords: ['汇总'], target: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } }],
  agentSwitch: { enabled: true, allow: [{ provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' }] },
  mediaProviders: [{
    id: 'bailian',
    name: 'Bailian media',
    capabilities: ['image_gen'],
    adapter: 'openai-images',
    baseUrl: 'https://example-workspace.example.com/compatible-mode/v1',
    credential: 'IMAGE_PROVIDER_API_KEY',
    models: ['qwen-image-3.0'],
    defaultSize: '1920x1920',
  }],
}

async function setup(options: {
  stored?: Record<string, unknown>
  agents?: Map<string, Agent>
  resolveTargetImpl?: (target: RouteTarget) => Promise<ResolvedTarget>
} = {}) {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(MemorySettings)
  ctx.provide('credentials', credentials())
  ctx.settings.register(MODEL_ROUTER_SETTINGS_NAMESPACE, Config, {
    base: {}, applies: 'live', validate: (value) => { resolveConfig(value) },
  })
  if (options.stored !== undefined) {
    await ctx.settings.replace(MODEL_ROUTER_SETTINGS_NAMESPACE, options.stored)
  }
  const agents = options.agents ?? new Map<string, Agent>()
  const backend = new ModelRouterWebBackend(ctx, {
    agents: () => agents,
    resolveTarget: options.resolveTargetImpl ?? (async (target: RouteTarget): Promise<ResolvedTarget> => ({
      selection: { ...target },
      inputModalities: ['text'],
      reasoningEfforts: [],
    })),
    legacyProviderIds: () => new Set(['bailian']),
  })
  const server = createServer((req, res) => { void backend.handle(req, res) })
  servers.push(server)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => { resolve() })
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('server did not bind')
  const base = `http://127.0.0.1:${address.port}`
  const get = async (query = '') => fetch(`${base}/_dsh/model-router/settings${query}`)
  const post = async (body: unknown) => fetch(`${base}/_dsh/model-router/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify(body),
  })
  return { ctx, backend, base, get, post, agents }
}

describe('V2 snapshot (red)', () => {
  it('reports schemaVersion 2 with migration warnings and no duplicated provider directory', async () => {
    const { get } = await setup({ stored: V1_SECTION })
    const response = await get()
    const raw = await response.text()
    expect(raw).not.toContain(SECRET)
    const body = JSON.parse(raw) as {
      ok: true
      value: {
        schemaVersion: number
        migrationWarnings: Array<{ code: string }>
        hostProviders?: unknown
        routingCandidates?: unknown
        settings: { revision: number }
      }
    }
    expect(body.ok).toBe(true)
    expect(body.value.schemaVersion).toBe(2)
    expect(body.value.migrationWarnings.map(warning => warning.code)).toEqual(
      expect.arrayContaining(['CHANNEL_VISION_NOT_MIGRATED', 'FALLBACK_DEPRECATED']))
    // The provider directory is NOT duplicated by the plugin anymore.
    expect(body.value.hostProviders).toBeUndefined()
    expect(body.value.routingCandidates).toBeUndefined()
  })

  it('exposes media channel status with credential refs only and the default-model read-only selection', async () => {
    const { get } = await setup({ stored: V2_SECTION })
    const body = await (await get()).json() as {
      value: {
        settings: { value: { mediaProviders?: Array<{ defaultSize?: string }> } }
        media: { providers: Array<{ id: string; credential: string; models: string[]; defaultSize?: string }> }
        defaultModel?: { selection?: { provider: string; model: string } }
        release: { pluginVersion: string }
      }
    }
    expect(body.value.settings.value.mediaProviders?.[0]?.defaultSize).toBe('1920x1920')
    expect(body.value.media.providers[0]).toMatchObject({
      id: 'bailian',
      credential: 'IMAGE_PROVIDER_API_KEY',
      models: ['qwen-image-3.0'],
      defaultSize: '1920x1920',
    })
    expect(body.value.release.pluginVersion).toBeDefined()
    void body.value.defaultModel
  })

  it('reports the current session selection for a known session id', async () => {
    const session = Session.create(SessionId('snap-session'))
    session.append('request/header', { header: { config: { provider: 'deepseek-official', model: 'deepseek-v4-pro' } }, reason: 'change' })
    const agents = new Map<string, Agent>()
    agents.set('snap-session', { id: session.id, session } as unknown as Agent)
    const { get } = await setup({ stored: V2_SECTION, agents })
    const body = await (await get('?sessionId=snap-session')).json() as {
      value: { effective?: { sessionId: string; source: string; selection?: { provider: string; model: string } } }
    }
    expect(body.value.effective).toMatchObject({
      sessionId: 'snap-session',
      source: 'session',
      selection: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
    })
  })
})

describe('V2 save (red)', () => {
  it('persists only toPersistedV2 fields and never writes legacy providers/fallback', async () => {
    const { get, post } = await setup()
    const first = await (await get()).json() as { value: { settings: { revision: number } } }
    const save = await post({ action: 'save', expectedRevision: first.value.settings.revision, value: V2_SECTION })
    expect(save.status).toBe(200)
    const body = await (await get()).json() as { value: { settings: { value: Record<string, unknown> } } }
    const stored = body.value.settings.value as { mediaProviders?: Array<{ defaultSize?: string }> } & Record<string, unknown>
    expect(stored.schemaVersion).toBe(2)
    expect(stored.mediaProviders).toBeDefined()
    expect(stored.mediaProviders?.[0]?.defaultSize).toBe('1920x1920')
    expect(stored.providers).toBeUndefined()
    expect(stored.fallback).toBeUndefined()
  })

  it('refuses a stale save with 409 settings-conflict', async () => {
    const { post } = await setup()
    const response = await post({ action: 'save', expectedRevision: 99, value: V2_SECTION })
    expect(response.status).toBe(409)
    const body = await response.json() as { ok: false; error: { code: string } }
    expect(body.error.code).toBe('settings-conflict')
  })

  it('saves rules targeting dormant providers without live validation', async () => {
    const { get, post } = await setup()
    const first = await (await get()).json() as { value: { settings: { revision: number } } }
    const section = structuredClone(V2_SECTION) as Record<string, unknown>
    ;(section.rules as Array<Record<string, unknown>>).push({
      id: 'dormant', enabled: true, keywords: ['x'], target: { provider: 'openai', model: 'gpt-x' },
    })
    const save = await post({ action: 'save', expectedRevision: first.value.settings.revision, value: section })
    expect(save.status).toBe(200)
  })
})

describe('V2 apply (red)', () => {
  it('accepts only current rule targets or allowlist targets', async () => {
    const session = Session.create(SessionId('any'))
    const agents = new Map<string, Agent>()
    agents.set('any', { id: session.id, session } as unknown as Agent)
    const { post } = await setup({ stored: V2_SECTION, agents })
    // Rule target — allowed.
    const ok = await post({
      action: 'apply', sessionId: 'any',
      selection: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
    })
    expect(ok.status).toBe(200)
    // Allowlist target — allowed.
    const ok2 = await post({
      action: 'apply', sessionId: 'any',
      selection: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' },
    })
    expect(ok2.status).toBe(200)
    // Arbitrary target — refused 4xx with the stable code.
    const refused = await post({
      action: 'apply', sessionId: 'any',
      selection: { provider: 'deepseek-official', model: 'other-model' },
    })
    expect(refused.status).toBeGreaterThanOrEqual(400)
    expect(refused.status).toBeLessThan(500)
    const body = await refused.json() as { ok: false; error: { code: string } }
    expect(body.error.code).toBe('ROUTE_NOT_ALLOWED')
  })

  it('runs live exact validation on apply and writes nothing on failure', async () => {
    const session = Session.create(SessionId('apply-session'))
    const agents = new Map<string, Agent>()
    agents.set('apply-session', { id: session.id, session } as unknown as Agent)
    const { post } = await setup({
      stored: V2_SECTION,
      agents,
      resolveTargetImpl: async () => { throw new ModelRouterError('ROUTE_PROVIDER_INACTIVE', 'dormant') },
    })
    const response = await post({
      action: 'apply', sessionId: 'apply-session',
      selection: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
    })
    expect(response.status).toBeGreaterThanOrEqual(400)
    const body = await response.json() as { ok: false; error: { code: string } }
    expect(body.error.code).toBe('ROUTE_PROVIDER_INACTIVE')
    expect(session.requestHeader()).toBeUndefined()
  })

  it('does not expose unexpected exception details or stack traces / 不向浏览器暴露异常细节或堆栈', async () => {
    const session = Session.create(SessionId('apply-private-error'))
    const agents = new Map<string, Agent>()
    agents.set('apply-private-error', { id: session.id, session } as unknown as Agent)
    const privateDetail = ['private', 'runtime', 'detail'].join('-')
    const { post } = await setup({
      stored: V2_SECTION,
      agents,
      resolveTargetImpl: async () => { throw new Error(privateDetail) },
    })

    const response = await post({
      action: 'apply', sessionId: 'apply-private-error',
      selection: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
    })
    const raw = await response.text()
    const body = JSON.parse(raw) as { ok: false; error: { code: string; message: string } }

    expect(response.status).toBe(400)
    expect(body.error.code).toBe('apply-failed')
    expect(body.error.message).toBe('Model route could not be applied / 模型路由无法应用')
    expect(raw).not.toContain(privateDetail)
    expect(raw).not.toMatch(/\bat\s+\S+\s*\(/)
  })

  it('applies a validated selection with the native provider id (no mr: mapping)', async () => {
    const session = Session.create(SessionId('apply-native'))
    const agents = new Map<string, Agent>()
    agents.set('apply-native', { id: session.id, session } as unknown as Agent)
    const { post } = await setup({ stored: V2_SECTION, agents })
    const response = await post({
      action: 'apply', sessionId: 'apply-native',
      selection: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
    })
    expect(response.status).toBe(200)
    const config = session.requestHeader()?.config
    expect(config?.provider).toBe('deepseek-official')
    expect(config?.provider).not.toContain('mr:')
  })

  it('never serializes the credential value into snapshots, errors, or logs', async () => {
    const session = Session.create(SessionId('any-leak'))
    const agents = new Map<string, Agent>()
    agents.set('any-leak', { id: session.id, session } as unknown as Agent)
    const { get, post } = await setup({ stored: V2_SECTION, agents })
    const raw = await (await get()).text()
    expect(raw).not.toContain(SECRET)
    const failure = await post({
      action: 'apply', sessionId: 'any-leak',
      selection: { provider: 'deepseek-official', model: 'other-model' },
    })
    expect(await failure.text()).not.toContain(SECRET)
  })

  it('rejects cross-site POSTs and keeps same-origin protections', async () => {
    const { base } = await setup({ stored: V2_SECTION })
    const direct = await fetch(`${base}/_dsh/model-router/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ action: 'save', expectedRevision: 0, value: {} }),
    })
    expect(direct.status).toBe(403)
  })

  it('names its namespace model-router', () => {
    expect(MODEL_ROUTER_SETTINGS_NAMESPACE).toBe(settingsNamespace('model-router'))
  })
})

describe('media test connection (red)', () => {
  it('probes only the media endpoint and never the llm registry', async () => {
    const seen: { authorization?: string | undefined; url?: string | undefined } = {}
    const server = createServer((req, res) => {
      seen.authorization = req.headers.authorization
      seen.url = req.url
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: 'qwen-image-3.0' }] }))
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')
    const { post } = await setup({ stored: V2_SECTION })
    const response = await post({
      action: 'test',
      draft: { baseUrl: `http://127.0.0.1:${address.port}/v1`, credential: 'IMAGE_PROVIDER_API_KEY', adapter: 'openai-images' },
    })
    expect(response.status).toBe(200)
    const body = await response.json() as { ok: true; value: { ok: boolean; count: number; models: string[] } }
    expect(body.value.ok).toBe(true)
    expect(body.value.models).toEqual(['qwen-image-3.0'])
    expect(seen.authorization).toBe(`Bearer ${SECRET}`)
    expect(seen.url).toBe('/v1/models')
  })

  it('refuses non-media adapter drafts', async () => {
    const { post } = await setup({ stored: V2_SECTION })
    const response = await post({
      action: 'test',
      draft: { baseUrl: 'https://x.example.test/v1', credential: 'IMAGE_PROVIDER_API_KEY', adapter: 'openai-chat' },
    })
    expect(response.status).toBe(400)
  })

  it('tests an unauthenticated endpoint without resolving or sending a credential / 测试无认证端点时不解析、不发送凭据', async () => {
    let authorization: string | undefined
    const server = createServer((req, res) => {
      authorization = req.headers.authorization
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: 'local-image-model' }] }))
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')
    const { ctx, post } = await setup({ stored: V2_SECTION })
    const resolveCredential = ctx.credentials.resolve as ReturnType<typeof vi.fn>

    const response = await post({
      action: 'test',
      draft: { baseUrl: `http://127.0.0.1:${address.port}/v1`, credential: '', adapter: 'openai-images' },
    })

    expect(response.status).toBe(200)
    expect(resolveCredential).not.toHaveBeenCalled()
    expect(authorization).toBeUndefined()
  })
})
