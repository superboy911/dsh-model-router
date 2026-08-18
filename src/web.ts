/**
 * V2 Web backend: the policy-only Settings surface plus the read-only
 * Artifact preview route. The browser receives credential REFERENCES only;
 * provider directories come from the official client RPCs, never from this
 * backend. Saves persist the `toPersistedV2` projection (legacy fields never
 * written back); apply targets are restricted to current rule/allowlist
 * targets and always pass the live DSH exact validation first.
 * @module dsh-model-router/web
 */

import type { IncomingMessage, ServerResponse } from 'node:http'
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { credentialRef, type CredentialInfo } from '@deepseek-ai/dsh-credentials'
import { SettingsConflictError, type SettingsDescriptor } from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { applySelection } from './router.ts'
import { migrateConfig, toPersistedV2, type MigrationWarning } from './migration.ts'
import {
  MEDIA_ADAPTERS,
  MODEL_ROUTER_SETTINGS_NAMESPACE,
  normalizeMediaBaseUrl,
  resolveConfig,
  type ModelRouterConfigV2,
  type RouteTarget,
} from './config.ts'
import type { ResolvedTarget } from './catalog.ts'
import { ModelRouterError } from './errors.ts'
import { PLUGIN_VERSION } from './version.ts'

/** Exact route used by the browser Settings page. */
export const SETTINGS_ROUTE = '/_dsh/model-router/settings'
/** Prefix route serving generated-image previews. */
export const ARTIFACTS_ROUTE = '/_dsh/model-router/artifacts'
/** Artifact preview size cap. */
const MAX_ARTIFACT_BYTES = 20 * 1024 * 1024

/** Public V2 Settings snapshot; credential values are deliberately impossible here. */
export interface ModelRouterSnapshot {
  schemaVersion: 2
  writable: boolean
  settings: { value: ModelRouterConfigV2; revision: number; applies: 'live' }
  migrationWarnings: MigrationWarning[]
  /** Redacted media status: channel facts + per-ref credential state. */
  media: {
    providers: Array<{
      id: string
      name: string
      capabilities: string[]
      adapter: string
      baseUrl: string
      credential: string
      models: string[]
      defaultSize?: string
      priceTier?: string
    }>
    credentialStatus: Record<string, CredentialInfo>
  }
  /** Current effective selection for an optional session id. */
  effective?: { sessionId: string; source: 'session' | 'default'; selection?: RouteTarget }
  /** DSH default model, read-only. */
  defaultModel?: { selection?: { provider: string; model: string; reasoningEffort?: string } }
  /** Tool registration state (for acceptance evidence). */
  features: { modelRouteRegistered: boolean; imageGenRegistered: boolean }
  release: { pluginVersion: string }
}

/** Backend dependencies resolved by the plugin entry. */
export interface ModelRouterWebDeps {
  /** Live agent registry (sessionId → Agent). */
  agents: () => Map<string, Agent>
  /** Live exact target validation (DSH native catalog). */
  resolveTarget(target: RouteTarget, signal?: AbortSignal): Promise<ResolvedTarget>
  /** Legacy channel ids requiring manual mapping (ROUTE_MIGRATION_REQUIRED). */
  legacyProviderIds: () => ReadonlySet<string>
  /** Current tool registration state (entry layer). */
  features?: () => { modelRouteRegistered: boolean; imageGenRegistered: boolean }
  /** Allowed artifact root directories for the preview route. */
  artifactRoots?: () => string[]
}

interface SaveRequest { action: 'save'; expectedRevision: number; value: ModelRouterConfigV2 }
interface TestRequest { action: 'test'; draft: { baseUrl: string; credential: string; adapter: string } }
interface ApplyRequest { action: 'apply'; sessionId: string; selection: RouteTarget }
type SettingsRequest = SaveRequest | TestRequest | ApplyRequest

interface JsonError { ok: false; error: { code: string; message: string } }
interface JsonSuccess<T> { ok: true; value: T }
type JsonResponse<T> = JsonSuccess<T> | JsonError

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function responseJson<T>(res: ServerResponse, status: number, body: JsonResponse<T>): void {
  const bytes = Buffer.from(JSON.stringify(body))
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Content-Length', String(bytes.length))
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
  res.writeHead(status)
  res.end(bytes)
}

function requestError(res: ServerResponse, status: number, code: string, message: string): void {
  responseJson(res, status, { ok: false, error: { code, message } })
}

/** Detailed message for local logs only; never send caught exceptions to HTTP clients. */
function logMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function sameOriginPost(req: IncomingMessage): boolean {
  const fetchSite = req.headers['sec-fetch-site']
  if (fetchSite === 'cross-site') return false
  const origin = req.headers.origin
  if (origin === undefined) return fetchSite === 'same-origin' || fetchSite === 'same-site' || fetchSite === 'none'
  const host = req.headers.host
  if (host === undefined) return false
  try {
    const parsed = new URL(origin)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.host === host
  } catch {
    return false
  }
}

async function readJson(req: IncomingMessage, maxBytes = 256 * 1024): Promise<unknown> {
  const contentType = req.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase()
  if (contentType !== 'application/json') throw new TypeError('Content-Type must be application/json')
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    bytes += part.length
    if (bytes > maxBytes) throw new RangeError(`request body exceeds ${maxBytes} bytes`)
    chunks.push(part)
  }
  if (chunks.length === 0) throw new TypeError('request body is empty')
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
}

function parseRequest(value: unknown): SettingsRequest {
  if (!isRecord(value) || typeof value.action !== 'string') throw new TypeError('request action is required')
  if (value.action === 'test') {
    if (!isRecord(value.draft)) throw new TypeError('test.draft must be an object')
    const draft = value.draft
    if (typeof draft.baseUrl !== 'string' || typeof draft.credential !== 'string' || typeof draft.adapter !== 'string') {
      throw new TypeError('test.draft needs baseUrl, credential, and adapter')
    }
    return { action: 'test', draft: { baseUrl: draft.baseUrl, credential: draft.credential, adapter: draft.adapter } }
  }
  if (value.action === 'apply') {
    if (typeof value.sessionId !== 'string' || !isRecord(value.selection)) {
      throw new TypeError('apply needs sessionId and a selection object')
    }
    const selection = value.selection
    if (typeof selection.provider !== 'string' || typeof selection.model !== 'string') {
      throw new TypeError('apply.selection needs provider and model')
    }
    return {
      action: 'apply',
      sessionId: value.sessionId,
      selection: {
        provider: selection.provider,
        model: selection.model,
        ...(typeof selection.reasoningEffort === 'string' && selection.reasoningEffort.length > 0 ? { reasoningEffort: selection.reasoningEffort } : {}),
      },
    }
  }
  if (value.action === 'save') {
    if (!Number.isSafeInteger(value.expectedRevision) || (value.expectedRevision as number) < 0) {
      throw new TypeError('save.expectedRevision must be a non-negative integer')
    }
    if (!isRecord(value.value)) throw new TypeError('save.value must be an object')
    return { action: 'save', expectedRevision: value.expectedRevision as number, value: value.value as ModelRouterConfigV2 }
  }
  throw new TypeError(`unsupported action: ${value.action}`)
}

/** Same-origin V2 Settings, media test, and apply handler. */
export class ModelRouterWebBackend {
  constructor(
    private readonly ctx: Context,
    private readonly deps: ModelRouterWebDeps,
  ) {}

  private descriptor(): SettingsDescriptor {
    const descriptor = this.ctx.settings.describe().find(row => row.ns === MODEL_ROUTER_SETTINGS_NAMESPACE)
    if (descriptor === undefined) throw new Error('model-router Settings namespace is not registered')
    return descriptor
  }

  /** The in-memory migrated view + warnings (never persisted here). */
  private migrated(): { config: ReturnType<typeof resolveConfig>; warnings: MigrationWarning[] } {
    const raw = (this.descriptor().user ?? {}) as Record<string, unknown>
    const result = migrateConfig(raw)
    return { config: resolveConfig(result.value), warnings: result.warnings }
  }

  /** Project the resolved view onto the exact V2 semantic shape (no legacy fields). */
  private projectV2(config: ReturnType<typeof resolveConfig>): ModelRouterConfigV2 {
    return {
      schemaVersion: 2,
      enabled: config.enabled,
      matchCase: config.matchCase,
      rules: config.rules.map(rule => ({
        id: rule.id,
        enabled: rule.enabled,
        keywords: [...rule.keywords],
        target: { ...rule.target },
        ...(rule.fallback === undefined ? {} : { fallback: { ...rule.fallback } }),
      })),
      agentSwitch: {
        enabled: config.agentSwitch.enabled,
        allow: config.agentSwitch.allow.map(target => ({ ...target })),
      },
      mediaProviders: config.mediaProviders.map(provider => ({
        id: provider.id,
        name: provider.name,
        capabilities: [...provider.capabilities],
        adapter: provider.adapter,
        baseUrl: provider.baseUrl,
        credential: provider.credential,
        models: [...provider.models],
        allowedResultHosts: [...provider.allowedResultHosts],
        ...(provider.defaultSize === undefined ? {} : { defaultSize: provider.defaultSize }),
        ...(provider.priceTier === undefined ? {} : { priceTier: provider.priceTier }),
      })),
    }
  }

  private async mediaCredentialStatus(config: ReturnType<typeof resolveConfig>): Promise<Record<string, CredentialInfo>> {
    const refs = new Set(config.mediaProviders.map(provider => provider.credential).filter(ref => ref.length > 0))
    const status: Record<string, CredentialInfo> = {}
    for (const ref of refs) {
      status[ref] = await this.ctx.credentials.describe(credentialRef(ref))
    }
    return status
  }

  /** Build the current V2 policy snapshot without secrets. */
  async snapshot(sessionId?: string): Promise<ModelRouterSnapshot> {
    const descriptor = this.descriptor()
    const { config, warnings } = this.migrated()
    const features = this.deps.features?.() ?? { modelRouteRegistered: false, imageGenRegistered: false }
    const snapshot: ModelRouterSnapshot = {
      schemaVersion: 2,
      writable: this.ctx.settings.writable,
      settings: {
        value: this.projectV2(config),
        revision: descriptor.revision,
        applies: 'live',
      },
      migrationWarnings: warnings,
      media: {
        providers: config.mediaProviders.map(provider => ({
          id: provider.id,
          name: provider.name,
          capabilities: [...provider.capabilities],
          adapter: provider.adapter,
          baseUrl: provider.baseUrl,
          credential: provider.credential,
          models: [...provider.models],
          ...(provider.defaultSize === undefined ? {} : { defaultSize: provider.defaultSize }),
          ...(provider.priceTier === undefined ? {} : { priceTier: provider.priceTier }),
        })),
        credentialStatus: await this.mediaCredentialStatus(config),
      },
      features,
      release: { pluginVersion: PLUGIN_VERSION },
    }
    const defaults = this.ctx.get('agentDefaultModel')
    const defaultSelection = defaults?.currentSelection()
    if (defaultSelection !== undefined) {
      snapshot.defaultModel = {
        selection: {
          provider: defaultSelection.provider,
          model: defaultSelection.model,
          ...(defaultSelection.reasoningEffort === undefined ? {} : { reasoningEffort: String(defaultSelection.reasoningEffort) }),
        },
      }
    }
    if (sessionId !== undefined && sessionId.length > 0) {
      const agent = this.deps.agents().get(sessionId)
      const header = agent?.session.requestHeader()?.config
      if (agent !== undefined && header !== undefined) {
        snapshot.effective = {
          sessionId,
          source: 'session',
          selection: {
            provider: header.provider,
            model: header.model,
            ...(header.reasoningEffort === undefined ? {} : { reasoningEffort: String(header.reasoningEffort) }),
          },
        }
      } else {
        snapshot.effective = { sessionId, source: 'default' }
      }
    }
    return snapshot
  }

  private async save(request: SaveRequest): Promise<ModelRouterSnapshot> {
    if (!this.ctx.settings.writable) throw new Error('settings provider is read-only')
    resolveConfig(request.value) // strict V2 validation; dormant targets allowed
    await this.ctx.settings.replace(MODEL_ROUTER_SETTINGS_NAMESPACE, toPersistedV2(request.value), request.expectedRevision)
    return this.snapshot()
  }

  private async test(request: TestRequest, req: IncomingMessage): Promise<{ ok: boolean; latencyMs: number; count: number; models: string[] }> {
    const baseUrl = normalizeMediaBaseUrl(request.draft.baseUrl, 'draft.baseUrl')
    if (!MEDIA_ADAPTERS.includes(request.draft.adapter as (typeof MEDIA_ADAPTERS)[number])) {
      throw new ModelRouterError('CONFIG', `media test only supports ${MEDIA_ADAPTERS.join('/')} (the plugin no longer registers text-model providers)`)
    }
    const credential = request.draft.credential.trim()
    let apiKey: string | undefined
    if (credential.length > 0) {
      const ref = credentialRef(credential)
      const hit = await this.ctx.credentials.resolve(ref)
      if (hit === undefined) throw new Error(`no credential value for "${String(ref)}" / 未找到凭据引用“${String(ref)}”对应的值`)
      apiKey = hit.value
    }
    const controller = new AbortController()
    const abort = (): void => { controller.abort() }
    req.once('aborted', abort)
    req.socket.once('close', abort)
    const started = Date.now()
    try {
      const response = await fetch(`${baseUrl}/models`, {
        headers: apiKey === undefined ? {} : { authorization: `Bearer ${apiKey}` },
        ...(controller.signal === undefined ? {} : { signal: controller.signal }),
      })
      if (!response.ok) throw new Error(`GET /models failed (HTTP ${response.status})`)
      const body = await response.json() as { data?: Array<{ id?: string }> }
      const models = (body.data ?? []).filter(entry => typeof entry.id === 'string' && entry.id.length > 0).map(entry => entry.id as string)
      return { ok: true, latencyMs: Date.now() - started, count: models.length, models }
    } finally {
      req.off('aborted', abort)
      req.socket.off('close', abort)
    }
  }

  /** Targets the page may apply: current rule targets ∪ agentSwitch allowlist. */
  private allowedApplyTargets(): RouteTarget[] {
    const { config } = this.migrated()
    return [
      ...config.rules.filter(rule => rule.enabled).map(rule => rule.target),
      ...config.agentSwitch.allow,
    ]
  }

  private async apply(request: ApplyRequest, req: IncomingMessage): Promise<{ applied: RouteTarget }> {
    const agent = this.deps.agents().get(request.sessionId)
    if (agent === undefined) throw new ModelRouterError('SESSION_NOT_FOUND', `no live session "${request.sessionId}"`)
    const targets = this.allowedApplyTargets()
    const allowed = targets.find(target =>
      target.provider === request.selection.provider
      && target.model === request.selection.model
      && (target.reasoningEffort ?? '') === (request.selection.reasoningEffort ?? ''))
    if (allowed === undefined) {
      throw new ModelRouterError('ROUTE_NOT_ALLOWED', 'apply target is outside the current rule targets and the agentSwitch allowlist')
    }
    // Live exact validation BEFORE any session write; native ids only.
    const controller = new AbortController()
    const abort = (): void => { controller.abort() }
    req.once('aborted', abort)
    req.socket.once('close', abort)
    try {
      const resolved = await this.deps.resolveTarget(allowed, controller.signal)
      applySelection(agent, resolved.selection)
      return { applied: resolved.selection }
    } finally {
      req.off('aborted', abort)
      req.socket.off('close', abort)
    }
  }

  /** Handle the exact Settings route. */
  async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === 'GET') {
      try {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const sessionId = url.searchParams.get('sessionId') ?? undefined
        responseJson(res, 200, { ok: true, value: await this.snapshot(sessionId) })
      } catch (error) {
        this.ctx.logger.warn('dsh-model-router Settings snapshot failed: %s', logMessage(error))
        requestError(res, 503, 'settings-unavailable', 'Model Router Settings are unavailable / 模型路由设置不可用')
      }
      return
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST')
      requestError(res, 405, 'method-not-allowed', 'Use GET or POST / 请使用 GET 或 POST')
      return
    }
    if (!sameOriginPost(req)) {
      requestError(res, 403, 'origin-rejected', 'The request must originate from this DSH Web application / 请求必须来自当前 DSH Web 应用')
      return
    }
    let parsed: SettingsRequest
    try {
      parsed = parseRequest(await readJson(req))
    } catch (error) {
      requestError(
        res,
        error instanceof RangeError ? 413 : 400,
        'invalid-request',
        error instanceof RangeError
          ? 'Request body is too large / 请求内容过大'
          : 'Request body is invalid / 请求内容无效',
      )
      return
    }
    try {
      if (parsed.action === 'save') {
        responseJson(res, 200, { ok: true, value: await this.save(parsed) })
      } else if (parsed.action === 'test') {
        responseJson(res, 200, { ok: true, value: await this.test(parsed, req) })
      } else {
        responseJson(res, 200, { ok: true, value: await this.apply(parsed, req) })
      }
    } catch (error) {
      const conflict = error instanceof SettingsConflictError
      const routerError = error instanceof ModelRouterError ? error.code : undefined
      const code = conflict ? 'settings-conflict' : parsed.action === 'save' ? 'settings-rejected' : parsed.action === 'test' ? (routerError ?? 'test-failed') : (routerError ?? 'apply-failed')
      const status = conflict ? 409 : parsed.action === 'save' ? 400 : parsed.action === 'test' ? (routerError !== undefined ? 400 : 503) : 400
      this.ctx.logger.warn('dsh-model-router Web action=%s failed: %s', parsed.action, logMessage(error))
      const message = conflict
        ? 'Settings changed; reload and retry / 设置已变更，请刷新后重试'
        : parsed.action === 'save'
          ? 'Settings were rejected / 设置未通过校验'
          : parsed.action === 'test'
            ? 'Media connection test failed / 媒体连接测试失败'
            : 'Model route could not be applied / 模型路由无法应用'
      requestError(res, status, code, message)
    }
  }

  /** Handle one GET on the Artifact preview route. */
  async handleArtifact(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET')
      requestError(res, 405, 'method-not-allowed', 'Artifacts are read-only / 生成文件只允许读取')
      return
    }
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const raw = url.searchParams.get('path')
      if (raw === null || raw.length === 0) throw new Error('artifact path is required')
      // Realpath fence: both the managed root and the target resolve to real
      // paths; a symlink anywhere escapes the fence and is refused.
      const targetReal = await realpath(resolve(raw))
      const roots = await Promise.all((this.deps.artifactRoots?.() ?? []).map(async root => {
        try {
          return await realpath(root)
        } catch {
          return undefined
        }
      }))
      const within = (root: string): boolean => {
        const rel = relative(root, targetReal)
        return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
      }
      const rootReal = roots.find((root): root is string => root !== undefined && within(root))
      if (rootReal === undefined) throw new Error('artifact path is outside the managed directories')
      const info = await stat(targetReal)
      if (!info.isFile()) throw new Error('artifact is not a file')
      if (info.size > MAX_ARTIFACT_BYTES) throw new Error('artifact exceeds the preview size cap')
      if (!/^image\//.test(sniff(targetReal))) throw new Error('only image artifacts can be previewed')
      res.setHeader('Content-Type', sniff(targetReal))
      res.setHeader('Content-Length', String(info.size))
      res.setHeader('Cache-Control', 'private, max-age=300')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.writeHead(200)
      createReadStream(targetReal).pipe(res)
    } catch {
      requestError(res, 404, 'artifact-unavailable', 'Artifact is unavailable / 生成文件不可用')
    }
  }
}

/** Infer a media type from the file extension (preview allowlist). */
function sniff(path: string): string {
  if (path.endsWith('.png')) return 'image/png'
  if (path.endsWith('.jpg') || path.endsWith('.jpeg')) return 'image/jpeg'
  if (path.endsWith('.webp')) return 'image/webp'
  if (path.endsWith('.gif')) return 'image/gif'
  return 'application/octet-stream'
}

/**
 * Attach the Settings and Artifact routes whenever a webServer service is
 * present. @param ctx - plugin context owning route effects.
 * @param backend - Settings handler.
 */
export function installModelRouterWeb(ctx: Context, backend: ModelRouterWebBackend): void {
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => {
      const disposeSettings = webCtx.webServer.register({
        kind: 'exact',
        path: SETTINGS_ROUTE,
        handler: (req, res) => backend.handle(req, res),
      })
      const disposeArtifacts = webCtx.webServer.register({
        kind: 'prefix',
        path: ARTIFACTS_ROUTE,
        handler: (req, res) => backend.handleArtifact(req, res),
      })
      return () => {
        disposeSettings()
        disposeArtifacts()
      }
    }, 'dsh-model-router: Web routes')
  })
}
