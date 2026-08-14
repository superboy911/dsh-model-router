/**
 * Red-light tests for the V1→V2 migration (Task 2). The migration must be a
 * pure function: no settings writes, no input mutation, no credential values
 * or baseUrl query parameters in warnings, idempotent for already-V2 input.
 */
import { describe, expect, it } from 'vitest'
import { migrateConfig, toPersistedV2 } from '../src/migration.ts'

const BAILIAN_V1 = {
  id: 'bailian',
  name: '阿里云百炼（视觉/生图）',
  tags: ['vision', 'image_gen'],
  adapter: 'openai-chat',
  baseUrl: 'https://example-workspace.example.com/compatible-mode/v1',
  credential: 'IMAGE_PROVIDER_API_KEY',
  models: ['qwen-vl-max', 'qwen-image-3.0'],
  priceTier: '按量',
}

const AGENT_V1 = {
  id: 'agent-only',
  name: 'Legacy agent channel',
  tags: ['agent_text', 'agent_coding'],
  adapter: 'openai-chat',
  baseUrl: 'https://example-agent.example.com/v1',
  credential: 'SOME_AGENT_KEY',
  models: ['some-model'],
}

describe('migrateConfig (red)', () => {
  it('turns a vision+image_gen channel into an image_gen media provider only', () => {
    const { value, warnings, sourceVersion } = migrateConfig({
      providers: [BAILIAN_V1],
      rules: [],
    })
    expect(sourceVersion).toBe(1)
    expect(value.mediaProviders).toEqual([{
      id: 'bailian',
      name: '阿里云百炼（视觉/生图）',
      capabilities: ['image_gen'],
      adapter: 'openai-images',
      baseUrl: 'https://example-workspace.example.com/compatible-mode/v1',
      credential: 'IMAGE_PROVIDER_API_KEY',
      models: ['qwen-vl-max', 'qwen-image-3.0'],
      priceTier: '按量',
    }])
    expect(value.rules).toEqual([])
    expect(warnings.some(warning => warning.code === 'CHANNEL_VISION_NOT_MIGRATED' && warning.path === 'providers[0].bailian')).toBe(true)
  })

  it('keeps id/name/baseUrl/credential/models/priceTier unchanged for migrated media channels', () => {
    const input = { providers: [{ ...BAILIAN_V1, tags: ['image_gen'] }] }
    const { value } = migrateConfig(input)
    const media = value.mediaProviders?.[0]
    expect(media).toMatchObject({
      id: 'bailian',
      name: '阿里云百炼（视觉/生图）',
      baseUrl: 'https://example-workspace.example.com/compatible-mode/v1',
      credential: 'IMAGE_PROVIDER_API_KEY',
      models: ['qwen-vl-max', 'qwen-image-3.0'],
      priceTier: '按量',
    })
  })

  it('does not migrate agent-only or vision-only channels into mediaProviders', () => {
    const { value, warnings } = migrateConfig({
      providers: [AGENT_V1, { ...BAILIAN_V1, tags: ['vision'] }],
      rules: [],
    })
    expect(value.mediaProviders).toEqual([])
    expect(warnings.filter(warning => warning.code === 'CHANNEL_AGENT_NOT_MIGRATED').length).toBe(2)
    expect(warnings.some(warning => warning.path.includes('agent-only'))).toBe(true)
    expect(warnings.some(warning => warning.path.includes('bailian'))).toBe(true)
  })

  it('converts a legacy rule then-block into an id/enabled/keywords/target rule', () => {
    const { value } = migrateConfig({
      providers: [],
      rules: [{ when: { keywords: ['汇总', ' summary '] }, then: { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'high' } }],
    })
    expect(value.rules).toEqual([{
      id: 'rule-0',
      enabled: true,
      keywords: ['汇总', ' summary '],
      target: { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'high' },
    }])
  })

  it('marks legacy channel targets as requiring manual mapping', () => {
    const { value, warnings } = migrateConfig({
      providers: [BAILIAN_V1],
      rules: [{ when: { keywords: ['汇总'] }, then: { provider: 'bailian', model: 'qwen-vl-max' } }],
    })
    expect(value.rules?.[0]?.target.provider).toBe('bailian') // kept verbatim, not guessed
    expect(warnings.some(warning =>
      warning.code === 'ROUTE_MIGRATION_REQUIRED' && warning.path === 'rules[0].target.provider',
    )).toBe(true)
  })

  it('drops the legacy fallback from the runtime value and warns only', () => {
    const { value, warnings } = migrateConfig({
      providers: [],
      rules: [],
      fallback: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' },
    })
    expect(value).not.toHaveProperty('fallback')
    expect(warnings.some(warning => warning.code === 'FALLBACK_DEPRECATED')).toBe(true)
  })

  it('is idempotent for an already-V2 section', () => {
    const v2 = {
      schemaVersion: 2,
      enabled: true,
      matchCase: false,
      rules: [{ id: 'r1', enabled: true, keywords: ['汇总'], target: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } }],
      agentSwitch: { enabled: false, allow: [] },
      mediaProviders: [{ id: 'm1', name: 'M', capabilities: ['image_gen'], adapter: 'openai-images', baseUrl: 'https://x/v1', credential: 'IMAGE_PROVIDER_API_KEY', models: ['m'] }],
    }
    const first = migrateConfig(v2)
    expect(first.sourceVersion).toBe(2)
    expect(first.warnings).toEqual([])
    expect(first.value).toEqual(v2)
  })

  it('does not mutate the input object', () => {
    const input = {
      providers: [BAILIAN_V1],
      rules: [{ when: { keywords: ['汇总'] }, then: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } }],
      fallback: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
    }
    const frozen = structuredClone(input)
    migrateConfig(input)
    expect(input).toEqual(frozen)
  })

  it('never leaks credential values or baseUrl query parameters into warnings', () => {
    const { warnings } = migrateConfig({
      providers: [{ ...BAILIAN_V1, baseUrl: 'https://example.com/v1?token=SECRETQUERY&x=1', credential: 'IMAGE_PROVIDER_API_KEY' }],
      rules: [{ when: { keywords: ['汇总'] }, then: { provider: 'bailian', model: 'm' } }],
      fallback: { provider: 'deepseek-official', model: 'm' },
    })
    const rendered = JSON.stringify(warnings)
    expect(rendered).not.toContain('SECRETQUERY')
    expect(rendered).not.toContain('token=')
  })

  it('is pure: it performs no settings writes (no replace/persist surface is touched)', () => {
    // The function has no context; purity is structural. This test pins the
    // API shape so a future rewrite cannot smuggle side effects in.
    const result = migrateConfig({ providers: [] })
    expect(Object.keys(result).sort()).toEqual(['sourceVersion', 'value', 'warnings'])
  })
})

describe('toPersistedV2 (red)', () => {
  it('emits only V2 fields and never writes legacy providers/fallback back', () => {
    const value = {
      schemaVersion: 2 as const,
      enabled: true,
      matchCase: false,
      rules: [{ id: 'r1', enabled: true, keywords: ['汇总'], target: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } }],
      agentSwitch: { enabled: false, allow: [] },
      mediaProviders: [{ id: 'm1', name: 'M', capabilities: ['image_gen'] as const, adapter: 'openai-images' as const, baseUrl: 'https://x/v1', credential: 'IMAGE_PROVIDER_API_KEY', models: ['m'] }],
      // legacy fields present on the in-memory view must NOT be persisted
      providers: [{ id: 'bailian' }],
      fallback: { provider: 'deepseek-official', model: 'deepseek-v4-pro' },
    }
    const persisted = toPersistedV2(value)
    expect(persisted).toEqual({
      schemaVersion: 2,
      enabled: true,
      matchCase: false,
      rules: value.rules,
      agentSwitch: { enabled: false, allow: [] },
      mediaProviders: value.mediaProviders,
    })
    expect(persisted).not.toHaveProperty('providers')
    expect(persisted).not.toHaveProperty('fallback')
    expect(persisted).not.toHaveProperty('tags')
  })
})
