/**
 * Red-light tests for the V2 tools (Task 5): the default-off allowlist-gated
 * model_route tool, and the image_gen tool (media hardening arrives in Task 6).
 */
import { createServer, type Server } from 'node:http'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { RouteTarget } from '../src/config.ts'
import type { ResolvedTarget } from '../src/catalog.ts'
import { ModelRouterError } from '../src/errors.ts'
import {
  createImageGenTool,
  createModelRouteTool,
  modelRouteRegistration,
  type ImageGenToolDeps,
  type ModelRouteToolDeps,
} from '../src/tools.ts'
import type { HopTransport } from '../src/media/download.ts'
import type { MediaChannel } from '../src/media/types.ts'

const servers: Server[] = []
const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => new Promise<void>((resolve) => { server.close(() => { resolve() }) })))
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

function fakeAgent(): Agent {
  const session = Session.create(SessionId(`t-${Math.random().toString(36).slice(2)}`))
  return { id: session.id, session } as unknown as Agent
}

async function runTool(tool: ReturnType<typeof createModelRouteTool>, args: Record<string, unknown>, agent: Agent) {
  return (tool as unknown as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute(args, {
    agent, signal: new AbortController().signal,
  })
}

const ALLOW: RouteTarget[] = [
  { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
  { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' },
]

describe('modelRouteRegistration (red)', () => {
  it('does not register when agentSwitch.enabled is not true', () => {
    expect(modelRouteRegistration({ enabled: false, allow: ALLOW })).toEqual({ register: false })
    expect(modelRouteRegistration({ enabled: false, allow: [] })).toEqual({ register: false })
  })

  it('does not register an enabled switch with an empty allowlist, with a config warning', () => {
    const decision = modelRouteRegistration({ enabled: true, allow: [] })
    expect(decision.register).toBe(false)
    expect(decision.warning?.code).toBe('AGENT_SWITCH_EMPTY_ALLOWLIST')
  })

  it('registers only when enabled and the allowlist is non-empty', () => {
    expect(modelRouteRegistration({ enabled: true, allow: ALLOW })).toEqual({ register: true })
  })
})

describe('allowlist model_route tool (red)', () => {
  function deps(overrides: Partial<ModelRouteToolDeps> = {}): ModelRouteToolDeps & { applied: Array<{ agent: Agent; selection: RouteTarget }> } {
    const applied: Array<{ agent: Agent; selection: RouteTarget }> = []
    return {
      allowlist: () => ALLOW,
      resolveTarget: vi.fn(async (target: RouteTarget): Promise<ResolvedTarget> => ({
        selection: { ...target },
        inputModalities: ['text'],
        reasoningEfforts: [],
      })),
      apply: vi.fn(async (agent: Agent, selection: RouteTarget) => { applied.push({ agent, selection }) }),
      ...overrides,
      applied,
    }
  }

  it('executes only allowlist targets and returns the native applied selection with a note', async () => {
    const d = deps()
    const tool = createModelRouteTool(d)
    const agent = fakeAgent()
    const value = await runTool(tool, { provider: 'deepseek-official', model: 'deepseek-v4-flash' }, agent) as { applied: RouteTarget; note: string }
    expect(value.applied).toEqual({ provider: 'deepseek-official', model: 'deepseek-v4-flash' })
    expect(value.note).toMatch(/next assistant|下一条/i)
    expect(d.resolveTarget).toHaveBeenCalledWith(ALLOW[0], expect.anything())
    expect(d.applied).toHaveLength(1)
    expect(d.applied[0]?.selection.provider).toBe('deepseek-official')
  })

  it('requires an exact allowlist match including the pinned effort', async () => {
    const d = deps()
    const tool = createModelRouteTool(d)
    const agent = fakeAgent()
    // Pinned effort mismatch -> ROUTE_NOT_ALLOWED.
    await expect(runTool(tool, { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'low' }, agent))
      .rejects.toMatchObject({ code: 'ROUTE_NOT_ALLOWED' })
    // Model mismatch -> ROUTE_NOT_ALLOWED.
    await expect(runTool(tool, { provider: 'deepseek-official', model: 'other-model' }, agent))
      .rejects.toMatchObject({ code: 'ROUTE_NOT_ALLOWED' })
    expect(d.apply).not.toHaveBeenCalled()
    // Exact entry with pinned effort passes.
    await runTool(tool, { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' }, agent)
    expect(d.applied).toHaveLength(1)
  })

  it('still runs the live exact validation at execution time and propagates its codes', async () => {
    const d = deps({
      resolveTarget: vi.fn(async () => { throw new ModelRouterError('ROUTE_PROVIDER_INACTIVE', 'dormant') }),
    })
    const tool = createModelRouteTool(d)
    const agent = fakeAgent()
    await expect(runTool(tool, { provider: 'deepseek-official', model: 'deepseek-v4-flash' }, agent))
      .rejects.toMatchObject({ code: 'ROUTE_PROVIDER_INACTIVE' })
    expect(d.apply).not.toHaveBeenCalled()
  })

  it('accepts a model absent from any advisory catalog when exact resolution succeeds', async () => {
    const d = deps({
      allowlist: () => [{ provider: 'deepseek-official', model: 'off-catalog-model' }],
    })
    const tool = createModelRouteTool(d)
    const agent = fakeAgent()
    const value = await runTool(tool, { provider: 'deepseek-official', model: 'off-catalog-model' }, agent) as { applied: RouteTarget }
    expect(value.applied.model).toBe('off-catalog-model')
  })

  it('declares no fixed reasoning-effort enum in the parameter schema', () => {
    const tool = createModelRouteTool(deps())
    const effort = (tool.parameters as { properties: Record<string, Record<string, unknown>> }).properties.reasoningEffort
    expect(effort.type).toBe('string')
    expect(effort.enum).toBeUndefined()
  })

  it('fails clearly without an agent context', async () => {
    const tool = createModelRouteTool(deps())
    const execute = (tool as unknown as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute
    await expect(execute({ provider: 'deepseek-official', model: 'deepseek-v4-flash' }, {
      agent: undefined, signal: new AbortController().signal,
    })).rejects.toMatchObject({ code: 'NO_AGENT' })
  })
})

describe('image_gen tool on isolated media channels (red)', () => {
  const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

  function channel(overrides: Partial<MediaChannel> = {}): MediaChannel {
    return {
      id: 'bailian',
      name: 'Bailian media',
      capabilities: ['image_gen'],
      adapter: 'openai-images',
      baseUrl: 'https://media-api.example.test/v1',
      credential: 'IMAGE_PROVIDER_API_KEY',
      models: ['qwen-image-3.0'],
      allowedResultHosts: [],
      defaultSize: undefined,
      ...overrides,
    }
  }

  function resultTransport(body: Uint8Array, hops: string[]): HopTransport {
    return {
      async request(url: URL) {
        hops.push(url.toString())
        return {
          status: 200,
          headers: { contentType: 'image/png' },
          async *readBody() { yield body },
          destroy() {},
        }
      },
    }
  }

  async function apiServer(resultPayload: unknown): Promise<string> {
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', (chunk: Buffer) => { raw += chunk.toString('utf8') })
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(resultPayload))
      })
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')
    return `http://127.0.0.1:${address.port}/v1`
  }

  const RESULT_URL = 'https://images.example.test/cat.png'

  function deps(overrides: Partial<ImageGenToolDeps> = {}): ImageGenToolDeps {
    return {
      channels: () => [channel()],
      resolveApiKey: () => Promise.resolve('TEST_ONLY_IMAGE_CREDENTIAL'),
      ...overrides,
    }
  }

  async function runImageGen(tool: ReturnType<typeof createImageGenTool>, args: Record<string, unknown>, cwd: string) {
    const sid = SessionId(`img-${Math.random().toString(36).slice(2)}`)
    const session = Session.create(sid, [], { version: 0, id: sid, createdAt: 0, cwd })
    const agent = { id: session.id, session } as unknown as Agent
    return (tool as unknown as { execute: (args: unknown, exec: unknown) => Promise<unknown> }).execute(args, {
      agent, signal: new AbortController().signal,
    })
  }

  it('submits to the channel endpoint and downloads the result through the restricted transport', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-router-test-'))
    tempDirs.push(dir)
    const baseUrl = await apiServer({ created: 1, data: [{ url: RESULT_URL }] })
    const hops: string[] = []
    const tool = createImageGenTool(deps({
      channels: () => [channel({ baseUrl, allowedResultHosts: ['images.example.test'] })],
      artifactRoot: () => Promise.resolve(dir),
      downloadTransport: resultTransport(PNG, hops),
    }))
    const value = await runImageGen(tool, { prompt: '一只猫', provider: 'bailian', model: 'qwen-image-3.0' }, dir) as {
      artifact: { path: string; mimeType: string; bytes: number }
    }
    expect(hops).toEqual([RESULT_URL])
    expect(value.artifact.mimeType).toBe('image/png')
    expect(value.artifact.path.startsWith(dir)).toBe(true)
    expect(Buffer.compare(await readFile(value.artifact.path), PNG)).toBe(0)
  })

  it('uses the channel defaultSize when the call omits one', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-router-test-'))
    tempDirs.push(dir)
    const seen: Array<{ body: { size?: string } }> = []
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', (chunk: Buffer) => { raw += chunk.toString('utf8') })
      req.on('end', () => {
        seen.push({ body: JSON.parse(raw) })
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] }))
      })
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')
    const tool = createImageGenTool(deps({
      channels: () => [channel({ baseUrl: `http://127.0.0.1:${address.port}/v1`, defaultSize: '1920x1920' })],
      artifactRoot: () => Promise.resolve(dir),
    }))
    await runImageGen(tool, { prompt: 'x', provider: 'bailian', model: 'qwen-image-3.0' }, dir)
    expect(seen[0]?.body.size).toBe('1920x1920')
  })

  it('supports an unauthenticated media channel without resolving or sending a credential / 支持无认证媒体通道且不解析、不发送凭据', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-router-test-'))
    tempDirs.push(dir)
    let authorization: string | undefined
    const server = createServer((req, res) => {
      authorization = req.headers.authorization
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] }))
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')
    const resolveApiKey = vi.fn(() => Promise.resolve('must-not-be-used'))
    const tool = createImageGenTool(deps({
      channels: () => [channel({
        baseUrl: `http://127.0.0.1:${address.port}/v1`,
        credential: '',
      })],
      artifactRoot: () => Promise.resolve(dir),
      resolveApiKey,
    }))

    await runImageGen(tool, { prompt: 'x', provider: 'bailian', model: 'qwen-image-3.0' }, dir)

    expect(resolveApiKey).not.toHaveBeenCalled()
    expect(authorization).toBeUndefined()
  })

  it('refuses an unknown media channel with MEDIA_PROVIDER_UNKNOWN', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-router-test-'))
    tempDirs.push(dir)
    const tool = createImageGenTool(deps({ artifactRoot: () => Promise.resolve(dir) }))
    await expect(runImageGen(tool, { prompt: 'x', provider: 'nope', model: 'm' }, dir))
      .rejects.toMatchObject({ code: 'MEDIA_PROVIDER_UNKNOWN' })
  })

  it('refuses a model outside the channel models with MEDIA_MODEL_NOT_ALLOWED', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-router-test-'))
    tempDirs.push(dir)
    const tool = createImageGenTool(deps({ artifactRoot: () => Promise.resolve(dir) }))
    await expect(runImageGen(tool, { prompt: 'x', provider: 'bailian', model: 'secret-other-model' }, dir))
      .rejects.toMatchObject({ code: 'MEDIA_MODEL_NOT_ALLOWED' })
  })

  it('estimates the b64 size before decoding and rejects oversized payloads', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-router-test-'))
    tempDirs.push(dir)
    const server = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ data: [{ b64_json: 'A'.repeat(1024 * 1024 * 2) }] }))
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')
    const tool = createImageGenTool(deps({
      channels: () => [channel({ baseUrl: `http://127.0.0.1:${address.port}/v1` })],
      artifactRoot: () => Promise.resolve(dir),
      maxDownloadBytes: 1024 * 1024,
    }))
    await expect(runImageGen(tool, { prompt: 'x', provider: 'bailian', model: 'qwen-image-3.0' }, dir))
      .rejects.toMatchObject({ code: 'MEDIA_TOO_LARGE' })
  })

  it('rejects non-image bytes at save time with MEDIA_NOT_IMAGE', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-router-test-'))
    tempDirs.push(dir)
    const baseUrl = await apiServer({ data: [{ url: RESULT_URL }] })
    const hops: string[] = []
    const tool = createImageGenTool(deps({
      channels: () => [channel({ baseUrl, allowedResultHosts: ['images.example.test'] })],
      artifactRoot: () => Promise.resolve(dir),
      downloadTransport: resultTransport(Buffer.from('<html>fake</html>'), hops),
    }))
    await expect(runImageGen(tool, { prompt: 'x', provider: 'bailian', model: 'qwen-image-3.0' }, dir))
      .rejects.toMatchObject({ code: 'MEDIA_NOT_IMAGE' })
  })

  it('blocks a result host outside the endpoint host and configured hosts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-router-test-'))
    tempDirs.push(dir)
    const baseUrl = await apiServer({ data: [{ url: RESULT_URL }] })
    const hops: string[] = []
    const tool = createImageGenTool(deps({
      artifactRoot: () => Promise.resolve(dir),
      downloadTransport: resultTransport(PNG, hops),
      channels: () => [channel({ baseUrl })], // images.example.test NOT allowed
    }))
    await expect(runImageGen(tool, { prompt: 'x', provider: 'bailian', model: 'qwen-image-3.0' }, dir))
      .rejects.toMatchObject({ code: 'MEDIA_DOWNLOAD_BLOCKED' })
    expect(hops).toHaveLength(0)
  })

  it('surfaces platform rejection with the stable code and no secret in the message', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-router-test-'))
    tempDirs.push(dir)
    const server = createServer((_req, res) => {
      res.writeHead(404, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'route not found' } }))
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')
    const tool = createImageGenTool(deps({
      channels: () => [channel({ baseUrl: `http://127.0.0.1:${address.port}/v1` })],
      artifactRoot: () => Promise.resolve(dir),
    }))
    let caught: unknown
    try {
      await runImageGen(tool, { prompt: 'x', provider: 'bailian', model: 'qwen-image-3.0' }, dir)
    } catch (error) {
      caught = error
    }
    expect(caught).toMatchObject({ code: 'MEDIA_PROVIDER_UNKNOWN' })
    expect(JSON.stringify(caught)).not.toContain('TEST_ONLY_IMAGE_CREDENTIAL')
  })

  it('surfaces structured provider errors without object stringification', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-model-router-test-'))
    tempDirs.push(dir)
    const server = createServer((_req, res) => {
      res.writeHead(403, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({
        error: {
          code: 'AccessDenied',
          message: { code: 'Nested', message: 'model permission denied' },
          request_id: 'req-2',
        },
      }))
    })
    servers.push(server)
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => { resolve() })
    })
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('no bind')
    const tool = createImageGenTool(deps({
      channels: () => [channel({ baseUrl: `http://127.0.0.1:${address.port}/v1` })],
      artifactRoot: () => Promise.resolve(dir),
    }))

    let caught: unknown
    try {
      await runImageGen(tool, { prompt: 'x', provider: 'bailian', model: 'qwen-image-3.0' }, dir)
    } catch (error) {
      caught = error
    }

    expect(caught).toMatchObject({
      code: 'MEDIA_PROVIDER_UNKNOWN',
      message: 'image generation failed (HTTP 403; code AccessDenied; message model permission denied; request req-2)',
    })
    expect(String((caught as Error).message)).not.toContain('[object Object]')
    expect(JSON.stringify(caught)).not.toContain('TEST_ONLY_IMAGE_CREDENTIAL')
  })
})
