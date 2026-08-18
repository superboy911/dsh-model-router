/**
 * V2 configuration: the thin policy layer over the DSH native `llm` registry.
 *
 * - Routing rules target NATIVE provider ids (e.g. `deepseek-official`,
 *   `openai`); the plugin never registers `mr:<id>` text/vision routes.
 * - `agentSwitch` is default-off and gated by an explicit allowlist.
 * - Media generation lives in the isolated `mediaProviders` namespace and
 *   never enters the DSH text-model registry.
 * - `reasoningEffort` is an adapter-owned opaque string — no fixed enum.
 * - Legacy `providers` / `fallback` fields are read-only; the V1→V2
 *   migration (src/migration.ts) consumes them in memory and only a user
 *   save persists `schemaVersion: 2`.
 * @module dsh-model-router/config
 */

import z from 'schemastery'
import type Schema from 'schemastery'
import { isIP } from 'node:net'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import { ModelRouterError } from './errors.ts'

/** Settings document namespace owned by this plugin. */
export const MODEL_ROUTER_SETTINGS_NAMESPACE = settingsNamespace('model-router')

/** One exact route target (native provider/model/effort). */
export interface RouteTarget {
  provider: string
  model: string
  reasoningEffort?: string
}

/** One ordered keyword routing rule. */
export interface RouteRuleConfig {
  id: string
  enabled: boolean
  keywords: string[]
  target: RouteTarget
  /**
   * Optional fallback route target: when a request made under this rule's
   * `target` fails with a stable, non-retry-in-place failure (quota, auth,
   * credential…), the router rewrites the session header to this target so
   * the next request rides a cheaper/healthier route instead of dying on the
   * same wall. Exact-validated exactly like `target`; one level only (the
   * fallback itself never falls back again).
   */
  fallback?: RouteTarget
}

/** Controlled manual-switch tool configuration (default off). */
export interface AgentSwitchConfig {
  enabled?: boolean
  allow?: RouteTarget[]
}

/** Media capabilities implemented by the current adapter layer. */
export type MediaCapability = 'image_gen'
export type MediaAdapter = 'openai-images'
export const MEDIA_CAPABILITIES: readonly MediaCapability[] = ['image_gen']
export const MEDIA_ADAPTERS: readonly MediaAdapter[] = ['openai-images']

/** One isolated media generation channel. */
export interface MediaProviderConfig {
  id?: string
  name?: string
  capabilities?: MediaCapability[]
  adapter?: MediaAdapter
  baseUrl?: string
  credential?: string
  models?: string[]
  priceTier?: string
  /** Explicitly allowed result-download hosts (bare hostnames). */
  allowedResultHosts?: string[]
  /** Default output size when the tool call omits one (e.g. 1920x1920). */
  defaultSize?: string
}

/* ------------------------------------------------------------------ */
/* Legacy read-only shapes (V1 migration inputs; never persisted in V2) */
/* ------------------------------------------------------------------ */

/** Legacy V1 channel (migration-only; the old tags vocabulary lives here). */
export interface LegacyProviderConfig {
  id?: string
  name?: string
  tags?: string[]
  adapter?: string
  baseUrl?: string
  credential?: string
  models?: string[]
  defaultReasoningEffort?: string
  priceTier?: string
}

/** Legacy V1 fallback (migration-only; deprecated in V2). */
export interface LegacyFallbackConfig {
  provider: string
  model: string
  reasoningEffort?: string
}

/** Legacy V1 rule shape (migration-only). */
export interface LegacyRuleConfig {
  when: { keywords: string[] }
  then: { provider: string; model: string; reasoningEffort?: string }
}

/** Full V2 configuration surface. */
export interface ModelRouterConfigV2 {
  schemaVersion?: 2
  enabled?: boolean
  matchCase?: boolean
  rules?: RouteRuleConfig[]
  agentSwitch?: AgentSwitchConfig
  mediaProviders?: MediaProviderConfig[]

  // Read-only legacy inputs for the in-memory migration; toPersistedV2 never
  // writes them back.
  providers?: LegacyProviderConfig[]
  fallback?: LegacyFallbackConfig
}

/** Validated media channel with every default materialized. */
export interface ResolvedMediaProvider {
  id: string
  name: string
  capabilities: MediaCapability[]
  adapter: MediaAdapter
  baseUrl: string
  credential: string
  models: string[]
  priceTier?: string
  allowedResultHosts: string[]
  defaultSize?: string
}

/** Validated V2 rule. */
export interface ResolvedRouteRule {
  id: string
  enabled: boolean
  keywords: string[]
  target: RouteTarget
  fallback?: RouteTarget
}

/** Fully resolved V2 configuration. */
export interface ResolvedModelRouterConfigV2 {
  schemaVersion: 2
  enabled: boolean
  matchCase: boolean
  rules: ResolvedRouteRule[]
  agentSwitch: { enabled: boolean; allow: RouteTarget[] }
  mediaProviders: ResolvedMediaProvider[]
  /** Media channel ids (the legacy channel-id space after migration). */
  mediaIds: ReadonlySet<string>
}

/** Media channel id shape. */
export const MEDIA_ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase()
  const address = normalized.startsWith('[') && normalized.endsWith(']')
    ? normalized.slice(1, -1)
    : normalized
  return normalized === 'localhost'
    || normalized.endsWith('.localhost')
    || (isIP(address) === 4 && address.startsWith('127.'))
    || (isIP(address) === 6 && address === '::1')
}

/**
 * Normalize one media endpoint while protecting credential transport.
 * HTTPS is required except for explicit loopback development endpoints.
 */
export function normalizeMediaBaseUrl(raw: string, path = 'baseUrl'): string {
  let parsed: URL
  try {
    parsed = new URL(raw.trim())
  } catch (error) {
    throw new ModelRouterError('CONFIG', `${path} must be a valid URL / ${path} 必须是有效 URL`, { cause: error })
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ModelRouterError('CONFIG', `${path} must use HTTPS / ${path} 必须使用 HTTPS`)
  }
  if (parsed.protocol === 'http:' && !isLoopbackHost(parsed.hostname)) {
    throw new ModelRouterError('CONFIG', `${path} must use HTTPS; HTTP is allowed only for loopback addresses / ${path} 必须使用 HTTPS；仅本机回环地址允许 HTTP`)
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new ModelRouterError('CONFIG', `${path} must not contain embedded credentials / ${path} 不得包含内嵌凭据`)
  }
  if (parsed.search.length > 0) {
    throw new ModelRouterError('CONFIG', `${path} must not contain query parameters / ${path} 不得包含查询参数`)
  }
  if (parsed.hash.length > 0) {
    throw new ModelRouterError('CONFIG', `${path} must not contain a fragment / ${path} 不得包含锚点`)
  }
  return parsed.toString().replace(/\/+$/, '')
}

const targetSchema = z.object({
  provider: z.string(),
  model: z.string(),
  reasoningEffort: z.string(),
})

const ruleSchema = z.object({
  id: z.string(),
  enabled: z.boolean().default(true),
  keywords: z.array(z.string()).default([]),
  target: targetSchema,
  fallback: targetSchema,
})

const mediaProviderSchema = z.object({
  id: z.string(),
  name: z.string(),
  capabilities: z.array(z.string()).default(['image_gen']),
  adapter: z.string().default('openai-images'),
  baseUrl: z.string(),
  credential: z.string().role('credential-ref').default(''),
  models: z.array(z.string()).default([]),
  priceTier: z.string(),
  allowedResultHosts: z.array(z.string()).default([]),
  defaultSize: z.string(),
})

/**
 * Registered schema. Deliberately lenient (no `required()` on nested fields,
 * legacy keys declared loosely) so a stored V1 section still resolves while
 * `resolveConfig` performs the strict V2 validation for new saves.
 */
export const Config = z.object({
  schemaVersion: z.number().default(2),
  enabled: z.boolean().default(true),
  matchCase: z.boolean().default(false),
  rules: z.array(ruleSchema).default([]),
  agentSwitch: z.object({
    enabled: z.boolean(),
    allow: z.array(targetSchema).default([]),
  }),
  mediaProviders: z.array(mediaProviderSchema).default([]),
  providers: z.array(z.any()),
  fallback: z.any(),
}) as Schema<ModelRouterConfigV2>

function normalizeTarget(
  raw: { provider?: string; model?: string; reasoningEffort?: string },
  path: string,
): RouteTarget {
  const provider = (raw.provider ?? '').trim()
  const model = (raw.model ?? '').trim()
  if (provider.length === 0) throw new ModelRouterError('CONFIG', `${path}.provider must not be empty`)
  if (model.length === 0) throw new ModelRouterError('CONFIG', `${path}.model must not be empty`)
  const effort = raw.reasoningEffort?.trim()
  return {
    provider,
    model,
    ...(effort !== undefined && effort.length > 0 ? { reasoningEffort: effort } : {}),
  }
}

/**
 * Validate and normalize a V2 config object. No live provider list is needed:
 * dormant or temporarily unresolvable targets save fine; exact validation
 * happens at execution time through the DSH native catalog.
 */
export function resolveConfig(config: ModelRouterConfigV2 = {}): ResolvedModelRouterConfigV2 {
  const enabled = config.enabled ?? true
  const matchCase = config.matchCase ?? false
  const ids = new Set<string>()
  const rules: ResolvedRouteRule[] = (config.rules ?? []).map((rule, index) => {
    const path = `rules[${index}]`
    const id = (rule.id ?? '').trim()
    if (id.length === 0) throw new ModelRouterError('CONFIG', `${path}.id must not be empty`)
    if (ids.has(id)) throw new ModelRouterError('CONFIG', `duplicate rule id "${id}"`)
    ids.add(id)
    const keywords = (rule.keywords ?? []).map(keyword => keyword.trim()).filter(keyword => keyword.length > 0)
    if (keywords.length === 0) throw new ModelRouterError('CONFIG', `${path}.keywords must not be empty`)
    const target = normalizeTarget({ ...rule.target }, `${path}.target`)
    const rawFallback = rule.fallback
    const fallback = rawFallback === undefined || (typeof rawFallback === 'object' && rawFallback !== null && Object.keys(rawFallback).length === 0)
      ? undefined
      : normalizeTarget({ ...rawFallback }, `${path}.fallback`)
    return {
      id,
      enabled: rule.enabled !== false,
      keywords,
      target,
      ...(fallback === undefined ? {} : { fallback }),
    }
  })
  const allow: RouteTarget[] = (config.agentSwitch?.allow ?? []).map((target, index) =>
    normalizeTarget({ ...target }, `agentSwitch.allow[${index}]`))
  const mediaIds = new Set<string>()
  const mediaProviders: ResolvedMediaProvider[] = (config.mediaProviders ?? []).map((raw, index) => {
    const path = `mediaProviders[${index}]`
    const id = (raw.id ?? '').trim()
    if (id.length === 0) throw new ModelRouterError('CONFIG', `${path}.id must not be empty`)
    if (!MEDIA_ID_PATTERN.test(id)) throw new ModelRouterError('CONFIG', `${path}.id "${id}" must match ${MEDIA_ID_PATTERN}`)
    if (mediaIds.has(id)) throw new ModelRouterError('CONFIG', `duplicate media provider id "${id}"`)
    mediaIds.add(id)
    const name = (raw.name ?? '').trim()
    if (name.length === 0) throw new ModelRouterError('CONFIG', `${path}.name must not be empty`)
    const capabilities = raw.capabilities ?? (['image_gen'] as MediaCapability[])
    if (capabilities.length === 0 || capabilities.some(capability => !MEDIA_CAPABILITIES.includes(capability as MediaCapability))) {
      throw new ModelRouterError('CONFIG', `${path}.capabilities must only contain ${MEDIA_CAPABILITIES.join('/')}`)
    }
    const adapter = raw.adapter ?? 'openai-images'
    if (!MEDIA_ADAPTERS.includes(adapter as MediaAdapter)) {
      throw new ModelRouterError('CONFIG', `${path}.adapter "${String(adapter)}" is not supported; current adapter: openai-images / 当前只支持 openai-images`)
    }
    const baseUrl = normalizeMediaBaseUrl(raw.baseUrl ?? '', `${path}.baseUrl`)
    const credentialRaw = (raw.credential ?? '').trim()
    let credential = ''
    if (credentialRaw.length > 0) {
      try {
        credential = String(credentialRef(credentialRaw))
      } catch (error) {
        throw new ModelRouterError('CONFIG', `${path}.credential "${credentialRaw}" is not a valid credential reference`, { cause: error })
      }
    }
    const models = (raw.models ?? []).map(model => model.trim()).filter(model => model.length > 0)
    if (models.length === 0) throw new ModelRouterError('CONFIG', `${path}.models must not be empty`)
    const deduped = [...new Set(models)]
    const priceTier = raw.priceTier?.trim()
    const defaultSize = raw.defaultSize?.trim()
    if (defaultSize !== undefined && defaultSize.length > 0 && !/^\d{2,5}[xX*]\d{2,5}$/.test(defaultSize)) {
      throw new ModelRouterError('CONFIG', `${path}.defaultSize must be WxH (e.g. 1920x1920)`)
    }
    const allowedResultHosts = [...new Set((raw.allowedResultHosts ?? []).map(host => host.trim().toLowerCase()).filter(host => host.length > 0))]
    for (const host of allowedResultHosts) {
      if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(host) || host.includes('..')) {
        throw new ModelRouterError('CONFIG', `${path}.allowedResultHosts contains invalid host "${host}" (bare hostname required)`)
      }
    }
    return {
      id,
      name,
      capabilities: [...new Set(capabilities)] as MediaCapability[],
      adapter: adapter as MediaAdapter,
      baseUrl,
      credential,
      models: deduped,
      allowedResultHosts,
      ...(defaultSize !== undefined && defaultSize.length > 0 ? { defaultSize } : {}),
      ...(priceTier !== undefined && priceTier.length > 0 ? { priceTier } : {}),
    }
  })
  return {
    schemaVersion: 2,
    enabled,
    matchCase,
    rules,
    agentSwitch: { enabled: config.agentSwitch?.enabled === true, allow },
    mediaProviders,
    mediaIds,
  }
}
