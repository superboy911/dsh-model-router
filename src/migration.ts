/**
 * V1→V2 in-memory migration. Pure functions only: nothing here reads or
 * writes settings, and warnings never carry credential values, baseUrl query
 * parameters, or request/response bodies. The V2 section is persisted only
 * when the user confirms and saves through the Settings page
 * (`toPersistedV2` at that point).
 * @module dsh-model-router/migration
 */

import type {
  LegacyProviderConfig,
  MediaProviderConfig,
  ModelRouterConfigV2,
  RouteRuleConfig,
} from './config.ts'

/** One structured migration warning (codes are stable; messages are human copy). */
export interface MigrationWarning {
  code: string
  path: string
  message: string
}

/** Result of {@link migrateConfig}. */
export interface MigrationResult {
  /** The V2-shaped runtime view (legacy fields are never carried into it). */
  value: ModelRouterConfigV2
  warnings: MigrationWarning[]
  sourceVersion: 1 | 2
}

export const WARNING_CHANNEL_VISION_NOT_MIGRATED = 'CHANNEL_VISION_NOT_MIGRATED'
export const WARNING_CHANNEL_AGENT_NOT_MIGRATED = 'CHANNEL_AGENT_NOT_MIGRATED'
export const WARNING_ROUTE_MIGRATION_REQUIRED = 'ROUTE_MIGRATION_REQUIRED'
export const WARNING_FALLBACK_DEPRECATED = 'FALLBACK_DEPRECATED'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stringOf(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function arrayOf(value: unknown): unknown[] | undefined {
  return Array.isArray(value) ? value : undefined
}

/**
 * Migrate a raw stored section into a V2 runtime view. Already-V2 sections
 * (schemaVersion 2 or a mediaProviders key) pass through untouched; V1
 * sections are converted in memory with structured warnings. The input object
 * is never mutated and no settings write happens here.
 */
export function migrateConfig(raw: unknown): MigrationResult {
  const section = isRecord(raw) ? raw : {}
  const isV2 = section.schemaVersion === 2 || section.mediaProviders !== undefined
  if (isV2) {
    return { value: structuredClone(section) as ModelRouterConfigV2, warnings: [], sourceVersion: 2 }
  }

  const warnings: MigrationWarning[] = []
  const legacyProviders = (arrayOf(section.providers) ?? []).filter(isRecord) as Array<Record<string, unknown>>
  const legacyChannelIds = new Set(legacyProviders.map(provider => stringOf(provider.id)).filter((id): id is string => id !== undefined))

  const mediaProviders: MediaProviderConfig[] = []
  legacyProviders.forEach((provider, index) => {
    const id = stringOf(provider.id) ?? ''
    const tags = arrayOf(provider.tags) ?? []
    const hasImageGen = tags.includes('image_gen')
    const hasVision = tags.includes('vision')
    if (hasImageGen) {
      const entry: MediaProviderConfig = {
        id,
        name: stringOf(provider.name) ?? id,
        capabilities: ['image_gen'],
        adapter: 'openai-images',
        models: (arrayOf(provider.models) ?? []).filter((model): model is string => typeof model === 'string'),
      }
      const baseUrl = stringOf(provider.baseUrl)
      if (baseUrl !== undefined) entry.baseUrl = baseUrl
      const credential = stringOf(provider.credential)
      if (credential !== undefined && credential.length > 0) entry.credential = credential
      const priceTier = stringOf(provider.priceTier)
      if (priceTier !== undefined && priceTier.length > 0) entry.priceTier = priceTier
      mediaProviders.push(entry)
      if (hasVision) {
        warnings.push({
          code: WARNING_CHANNEL_VISION_NOT_MIGRATED,
          path: `providers[${index}].${id}`,
          message: `视觉聊天模型请在 DSH 模型页配置（通道 "${id}" 仅迁移为 image_gen 媒体通道）。`,
        })
      }
    } else {
      warnings.push({
        code: WARNING_CHANNEL_AGENT_NOT_MIGRATED,
        path: `providers[${index}].${id}`,
        message: `旧通道 "${id}" 的 agent/vision 文本模型请在 DSH 模型页配置，本插件不再注册文本模型提供方。`,
      })
    }
  })

  const rules: RouteRuleConfig[] = (arrayOf(section.rules) ?? []).filter(isRecord).map((rule, index) => {
    const when = isRecord(rule.when) ? rule.when : {}
    const then = isRecord(rule.then) ? rule.then : {}
    const provider = stringOf(then.provider) ?? ''
    const model = stringOf(then.model) ?? ''
    const effort = stringOf(then.reasoningEffort)
    if (provider.length > 0 && legacyChannelIds.has(provider)) {
      warnings.push({
        code: WARNING_ROUTE_MIGRATION_REQUIRED,
        path: `rules[${index}].target.provider`,
        message: `规则目标 "${provider}" 是旧插件通道 id，需要人工映射到 DSH 原生 provider，不会被静默替换。`,
      })
    }
    return {
      id: `rule-${index}`,
      enabled: true,
      keywords: (arrayOf(when.keywords) ?? []).filter((keyword): keyword is string => typeof keyword === 'string'),
      target: {
        provider,
        model,
        ...(effort !== undefined && effort.length > 0 ? { reasoningEffort: effort } : {}),
      },
    }
  })

  if (section.fallback !== undefined) {
    warnings.push({
      code: WARNING_FALLBACK_DEPRECATED,
      path: 'fallback',
      message: 'V2 已停用"未命中即强制路由"的 fallback；未命中规则时不再修改当前会话。',
    })
  }

  return {
    value: {
      schemaVersion: 2,
      enabled: section.enabled === undefined ? true : section.enabled === true,
      matchCase: section.matchCase === true,
      rules,
      agentSwitch: { enabled: false, allow: [] },
      mediaProviders,
    },
    warnings,
    sourceVersion: 1,
  }
}

/**
 * Project the runtime view onto the exact persisted V2 section. Legacy
 * `providers` / `fallback` fields are never written back.
 */
export function toPersistedV2(value: ModelRouterConfigV2): Record<string, unknown> {
  return {
    schemaVersion: 2,
    enabled: value.enabled === undefined ? true : value.enabled,
    matchCase: value.matchCase === true,
    rules: value.rules ?? [],
    agentSwitch: {
      enabled: value.agentSwitch?.enabled === true,
      allow: value.agentSwitch?.allow ?? [],
    },
    mediaProviders: value.mediaProviders ?? [],
  }
}

// Re-exported for the legacy type path (migration-only, documented).
export type { LegacyProviderConfig }
