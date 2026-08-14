/**
 * Wrapper over the DSH native `llm` registry: the provider directory
 * (active + dormant), the advisory per-provider catalog, and exact target
 * validation. The plugin NEVER registers routes here — it only reads what the
 * official providers page owns and validates route targets against it.
 * @module dsh-model-router/catalog
 */

import { LlmError, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import { ModelRouterError } from './errors.ts'
import type { RouteTarget } from './config.ts'

/** The read-only `llm` surface the catalog consumes (typed for test doubles). */
export interface CatalogLlm {
  listProviders(): Array<{ id: string; name: string }>
  listConfigurableProviders(): Array<{
    provider: string
    displayName: string
    settingsNs: string
    settingsPath: readonly string[]
    declared?: boolean
  }>
  listModels(provider: string): Promise<Array<{
    provider: string
    id: string
    name: string
    description?: string
    inputModalities?: readonly string[]
  }>>
  resolveModelInfo(provider: string, model: string, signal?: AbortSignal): Promise<{
    provider: string
    id: string
    name: string
    description?: string
    inputModalities?: readonly string[]
    reasoning?: { efforts: ReadonlyArray<{ id: string; name: string; description?: string }>; defaultEffort?: string }
  }>
  resolveCallConfig(config: { provider: string; model: string; reasoningEffort?: string }, signal?: AbortSignal): Promise<{ provider: string; model: string; reasoningEffort?: string }>
}

/** One merged directory row (active state + settings entry metadata). */
export interface ProviderDirectoryEntry {
  provider: string
  displayName: string
  active: boolean
  settingsNs?: string
  settingsPath: string[]
  declared?: boolean
}

/** One catalog row: directory entry plus advisory models / contained failure. */
export interface ProviderCatalogEntry extends ProviderDirectoryEntry {
  models: Array<{ id: string; name?: string; inputModalities?: string[] }>
  failure?: { code: string; message: string }
}

/** A successfully validated route target plus the adapter's live metadata. */
export interface ResolvedTarget {
  selection: RouteTarget
  inputModalities: string[]
  reasoningEfforts: Array<{ id: string; name: string; description?: string }>
}

/**
 * Read the provider directory: configurable entries in declaration order
 * (settings metadata preserved), active state from the live registry, plus
 * any active provider without a directory row appended.
 */
export function readProviderDirectory(llm: CatalogLlm): ProviderDirectoryEntry[] {
  const active = new Map(llm.listProviders().map(provider => [provider.id, provider.name]))
  const rows: ProviderDirectoryEntry[] = []
  const seen = new Set<string>()
  for (const entry of llm.listConfigurableProviders()) {
    const provider = entry.provider
    seen.add(provider)
    rows.push({
      provider,
      displayName: entry.displayName.length > 0 ? entry.displayName : (active.get(provider) ?? provider),
      active: active.has(provider),
      ...(entry.settingsNs === undefined ? {} : { settingsNs: entry.settingsNs }),
      settingsPath: [...entry.settingsPath],
      ...(entry.declared === undefined ? {} : { declared: entry.declared }),
    })
  }
  for (const [provider, name] of active) {
    if (seen.has(provider)) continue
    rows.push({ provider, displayName: name, active: true, settingsPath: [] })
  }
  return rows
}

/**
 * Read the directory plus the advisory model catalogs of active providers.
 * One provider's catalog failure is contained on its own row and never hides
 * the others. `listModels()` stays advisory: absence from it proves nothing
 * about a model's validity.
 */
export async function readProviderCatalog(llm: CatalogLlm): Promise<ProviderCatalogEntry[]> {
  const rows: ProviderCatalogEntry[] = []
  for (const entry of readProviderDirectory(llm)) {
    if (!entry.active) {
      rows.push({ ...entry, models: [] })
      continue
    }
    try {
      const models = await llm.listModels(entry.provider)
      rows.push({
        ...entry,
        models: models.map(model => ({
          id: model.id,
          ...(model.name === undefined ? {} : { name: model.name }),
          ...(model.inputModalities === undefined ? {} : { inputModalities: [...model.inputModalities] }),
        })),
      })
    } catch (error) {
      const failure = error instanceof LlmError
        ? { code: error.code, message: error.message }
        : { code: 'CATALOG', message: error instanceof Error ? error.message : String(error) }
      rows.push({ ...entry, models: [], failure })
    }
  }
  return rows
}

/**
 * Exact target validation against the live DSH registry:
 *
 * 1. The provider must be active — dormant or unknown providers fail with
 *    `ROUTE_PROVIDER_INACTIVE`; a provider id inside the legacy channel-id
 *    set fails with `ROUTE_MIGRATION_REQUIRED`.
 * 2. The model must resolve exactly (`resolveModelInfo`) — membership in the
 *    advisory `listModels()` catalog is NOT required.
 * 3. An EXPLICIT `reasoningEffort` must pass `resolveCallConfig`; adapter
 *    default efforts are never materialized back into the selection.
 *
 * Failures never touch the session; callers decide whether to write.
 * Logs/errors carry only provider/model/stable codes — never credentials,
 * request bodies, or response bodies.
 */
export async function resolveTarget(
  llm: CatalogLlm,
  target: RouteTarget,
  signal?: AbortSignal,
  legacyProviderIds?: ReadonlySet<string>,
): Promise<ResolvedTarget> {
  const activeIds = new Set(llm.listProviders().map(provider => provider.id))
  const directoryIds = new Set(llm.listConfigurableProviders().map(entry => entry.provider))
  if (!activeIds.has(target.provider)) {
    if (!directoryIds.has(target.provider) && legacyProviderIds?.has(target.provider)) {
      throw new ModelRouterError('ROUTE_MIGRATION_REQUIRED', `route target "${target.provider}" is a legacy plugin channel id and requires manual mapping to a DSH native provider`)
    }
    throw new ModelRouterError('ROUTE_PROVIDER_INACTIVE', `provider "${target.provider}" is not active in the DSH model registry`)
  }
  let info: Awaited<ReturnType<CatalogLlm['resolveModelInfo']>>
  try {
    info = await llm.resolveModelInfo(target.provider, target.model, signal)
  } catch (error) {
    const code = error instanceof LlmError ? error.code : 'UNKNOWN'
    throw new ModelRouterError('ROUTE_MODEL_UNRESOLVED', `model "${target.model}" of provider "${target.provider}" could not be resolved (${code})`, { cause: error })
  }
  const effort = target.reasoningEffort?.trim()
  if (effort !== undefined && effort.length > 0) {
    try {
      await llm.resolveCallConfig({
        provider: target.provider,
        model: target.model,
        reasoningEffort: ReasoningEffortId(effort),
      }, signal)
    } catch (error) {
      const code = error instanceof LlmError ? error.code : 'UNKNOWN'
      throw new ModelRouterError('ROUTE_REASONING_INVALID', `reasoning effort "${effort}" is not supported by provider "${target.provider}" model "${target.model}" (${code})`, { cause: error })
    }
  }
  return {
    // Only the caller-configured fields are returned: adapter defaults are
    // never written back into rules or session headers.
    selection: {
      provider: target.provider,
      model: target.model,
      ...(effort !== undefined && effort.length > 0 ? { reasoningEffort: effort } : {}),
    },
    inputModalities: [...(info.inputModalities ?? [])],
    reasoningEfforts: (info.reasoning?.efforts ?? []).map(entry => ({
      id: entry.id,
      name: entry.name,
      ...(entry.description === undefined ? {} : { description: entry.description }),
    })),
  }
}
