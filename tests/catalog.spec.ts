/**
 * Red-light tests for the DSH native provider catalog wrapper (Task 3).
 * The plugin must read the official directory (active + dormant), merge
 * duplicates without losing settings entries, tolerate per-provider catalog
 * failures, and resolve exact targets through resolveModelInfo /
 * resolveCallConfig with the stable error codes from the task book.
 */
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  LlmAdapter,
  LlmError,
  LlmRuntime,
  type GenerateOptions,
  type StreamChunk,
} from '@deepseek-ai/dsh-llm'
import { readProviderCatalog, readProviderDirectory, resolveTarget } from '../src/catalog.ts'
import type { RouteTarget } from '../src/config.ts'

const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
})

function freshLlm(): LlmRuntime {
  const ctx = new Context()
  contexts.push(ctx)
  return new LlmRuntime(ctx)
}

interface FakeModel { id: string; name: string; inputModalities?: string[] }

class FakeAdapter extends LlmAdapter {
  readonly resolveModel = vi.fn(async (provider: string, model: string, signal?: AbortSignal) => ({
    provider,
    id: model,
    name: model,
    inputModalities: ['text'] as string[],
    context: { contextWindow: 1000 },
    reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }], defaultEffort: 'high' },
    signal,
  }))

  constructor(
    private readonly name: string,
    private readonly catalog: FakeModel[] = [],
  ) {
    super()
  }

  override providerInfo(provider: string) {
    return { id: provider, name: this.name }
  }

  override listModels(provider: string) {
    return Promise.resolve(this.catalog.map(model => ({ provider, ...model })))
  }

  override async *stream(_options: GenerateOptions): AsyncIterable<StreamChunk> {
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
}

class FailingCatalogAdapter extends FakeAdapter {
  override listModels(provider: string) {
    return Promise.reject(new LlmError('catalog down', 'SERVER'))
  }
}

function setupRegistry() {
  const llm = freshLlm()
  llm.registerConfigurableProviders([
    { provider: 'deepseek-official', displayName: 'DeepSeek', settingsNs: 'llm-deepseek', settingsPath: [] },
    { provider: 'openai', displayName: 'OpenAI', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'openai'], declared: false },
    { provider: 'moonshotai', displayName: 'Moonshot', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'moonshotai-cn'], declared: false },
  ])
  const adapter = new FakeAdapter('DeepSeek', [{ id: 'deepseek-v4-flash', name: 'Flash' }, { id: 'deepseek-v4-pro', name: 'Pro' }])
  llm.registerAdapter(['deepseek-official'], adapter)
  llm.registerAdapter(['breaking'], new FailingCatalogAdapter('Breaking', []))
  return { llm, adapter }
}

describe('readProviderDirectory (red)', () => {
  it('merges active providers and dormant directory entries in a stable order', () => {
    const { llm } = setupRegistry()
    const directory = readProviderDirectory(llm)
    expect(directory.map(entry => entry.provider)).toEqual(['deepseek-official', 'openai', 'moonshotai', 'breaking'])
    expect(directory[0]).toMatchObject({ provider: 'deepseek-official', displayName: 'DeepSeek', active: true, settingsNs: 'llm-deepseek', settingsPath: [] })
    expect(directory[1]).toMatchObject({ provider: 'openai', displayName: 'OpenAI', active: false, settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'openai'], declared: false })
    expect(directory[2]).toMatchObject({ active: false, declared: false })
    // Active provider without a directory row is appended with active=true.
    expect(directory[3]).toMatchObject({ provider: 'breaking', active: true, settingsPath: [] })
  })

  it('keeps directory metadata when the same provider is active', () => {
    const { llm } = setupRegistry()
    const entry = readProviderDirectory(llm).find(candidate => candidate.provider === 'deepseek-official')
    expect(entry?.settingsNs).toBe('llm-deepseek')
    expect(entry?.settingsPath).toEqual([])
    expect(entry?.active).toBe(true)
  })
})

describe('readProviderCatalog (red)', () => {
  it('attaches models to active providers and tolerates one failing catalog', async () => {
    const { llm } = setupRegistry()
    const catalog = await readProviderCatalog(llm)
    const deepseek = catalog.find(entry => entry.provider === 'deepseek-official')
    expect(deepseek?.models.map(model => model.id)).toEqual(['deepseek-v4-flash', 'deepseek-v4-pro'])
    expect(deepseek?.failure).toBeUndefined()
    const breaking = catalog.find(entry => entry.provider === 'breaking')
    expect(breaking?.failure).toMatchObject({ code: 'SERVER' })
    // A failure on one provider does not hide the others.
    expect(catalog.find(entry => entry.provider === 'openai')).toBeDefined()
    // Dormant providers carry no models (no registered adapter to ask).
    expect(catalog.find(entry => entry.provider === 'openai')?.models).toEqual([])
  })
})

describe('resolveTarget (red)', () => {
  it('resolves an active provider/model exactly and reports adapter metadata', async () => {
    const { llm } = setupRegistry()
    const target: RouteTarget = { provider: 'deepseek-official', model: 'deepseek-v4-flash' }
    const resolved = await resolveTarget(llm, target)
    expect(resolved.selection).toEqual(target)
    expect(resolved.inputModalities).toEqual(['text'])
    expect(resolved.reasoningEfforts.map(effort => effort.id)).toEqual(['low', 'high'])
  })

  it('accepts a model missing from the advisory listModels catalog', async () => {
    const { llm } = setupRegistry()
    const resolved = await resolveTarget(llm, { provider: 'deepseek-official', model: 'not-in-catalog' })
    expect(resolved.selection.model).toBe('not-in-catalog')
  })

  it('rejects a dormant provider with ROUTE_PROVIDER_INACTIVE', async () => {
    const { llm } = setupRegistry()
    await expect(resolveTarget(llm, { provider: 'openai', model: 'gpt-x' }))
      .rejects.toMatchObject({ code: 'ROUTE_PROVIDER_INACTIVE' })
  })

  it('rejects an unknown provider with ROUTE_PROVIDER_INACTIVE', async () => {
    const { llm } = setupRegistry()
    await expect(resolveTarget(llm, { provider: 'nope', model: 'm' }))
      .rejects.toMatchObject({ code: 'ROUTE_PROVIDER_INACTIVE' })
  })

  it('rejects a legacy channel id with ROUTE_MIGRATION_REQUIRED when the legacy set names it', async () => {
    const { llm } = setupRegistry()
    await expect(resolveTarget(llm, { provider: 'bailian', model: 'qwen-vl-max' }, undefined, new Set(['bailian'])))
      .rejects.toMatchObject({ code: 'ROUTE_MIGRATION_REQUIRED' })
  })

  it('maps resolveModelInfo failures to ROUTE_MODEL_UNRESOLVED', async () => {
    const { llm } = setupRegistry()
    const failing = new FakeAdapter('Failing', [])
    failing.resolveModel.mockRejectedValue(new LlmError('boom', 'SERVER'))
    llm.registerAdapter(['failing-active'], failing)
    await expect(resolveTarget(llm, { provider: 'failing-active', model: 'm' }))
      .rejects.toMatchObject({ code: 'ROUTE_MODEL_UNRESOLVED' })
  })

  it('validates an explicit reasoningEffort through resolveCallConfig and maps failures', async () => {
    const { llm, adapter } = setupRegistry()
    const signal = new AbortController().signal
    const ok = await resolveTarget(llm, { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'low' }, signal)
    expect(ok.selection.reasoningEffort).toBe('low')
    // resolveModelInfo once + resolveCallConfig once => adapter.resolveModel twice.
    expect(adapter.resolveModel).toHaveBeenCalledTimes(2)
    expect(adapter.resolveModel.mock.calls[1][2]).toBe(signal)

    // Now an effort the adapter rejects.
    adapter.resolveModel.mockResolvedValueOnce({
      provider: 'deepseek-official',
      id: 'deepseek-v4-flash',
      name: 'deepseek-v4-flash',
      inputModalities: ['text'],
      reasoning: { efforts: [{ id: 'low', name: 'Low' }], defaultEffort: 'low' },
    }).mockResolvedValueOnce({
      provider: 'deepseek-official',
      id: 'deepseek-v4-flash',
      name: 'deepseek-v4-flash',
      inputModalities: ['text'],
      reasoning: { efforts: [{ id: 'low', name: 'Low' }], defaultEffort: 'low' },
    })
    await expect(resolveTarget(llm, { provider: 'deepseek-official', model: 'deepseek-v4-flash', reasoningEffort: 'ultra' }))
      .rejects.toMatchObject({ code: 'ROUTE_REASONING_INVALID' })
  })

  it('does not call resolveCallConfig when no explicit effort is configured', async () => {
    const { llm, adapter } = setupRegistry()
    await resolveTarget(llm, { provider: 'deepseek-official', model: 'deepseek-v4-pro' })
    expect(adapter.resolveModel).toHaveBeenCalledTimes(1)
  })

  it('never writes adapter-default effort back into the selection', async () => {
    const { llm } = setupRegistry()
    const target: RouteTarget = { provider: 'deepseek-official', model: 'deepseek-v4-pro' }
    const resolved = await resolveTarget(llm, target)
    expect(resolved.selection).toEqual(target) // no implicit defaultEffort
  })
})
