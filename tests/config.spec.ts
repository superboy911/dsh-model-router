/**
 * Red-light tests for the V2 configuration schema and normalization (Task 2).
 * The V2 config is a thin policy layer: rules with stable ids, a default-off
 * agentSwitch allowlist, and isolated media providers. No fixed reasoning
 * effort enum, no default credential reference.
 */
import { describe, expect, it } from 'vitest'
import { Config, resolveConfig } from '../src/config.ts'

describe('V2 config (red)', () => {
  it('applies documented V2 defaults', () => {
    const config = resolveConfig({})
    expect(config).toMatchObject({
      schemaVersion: 2,
      enabled: true,
      matchCase: false,
      rules: [],
      agentSwitch: { enabled: false, allow: [] },
      mediaProviders: [],
    })
  })

  it('normalizes keywords (trims, drops empties) and preserves rule order', () => {
    const config = resolveConfig({
      rules: [
        { id: 'r1', keywords: [' 汇总 ', '', 'summary'], target: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } },
      ],
    })
    expect(config.rules[0]).toMatchObject({
      id: 'r1',
      enabled: true,
      keywords: ['汇总', 'summary'],
      target: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
    })
  })

  it('accepts disabled rules and keeps them in order', () => {
    const config = resolveConfig({
      rules: [
        { id: 'a', enabled: false, keywords: ['x'], target: { provider: 'p', model: 'm' } },
        { id: 'b', enabled: true, keywords: ['y'], target: { provider: 'p', model: 'm' } },
      ],
    })
    expect(config.rules.map(rule => rule.enabled)).toEqual([false, true])
  })

  it('rejects rules without a stable id', () => {
    expect(() => resolveConfig({
      rules: [{ keywords: ['x'], target: { provider: 'p', model: 'm' } }] as never,
    })).toThrowError(/id/)
  })

  it('rejects duplicate rule ids', () => {
    expect(() => resolveConfig({
      rules: [
        { id: 'same', keywords: ['x'], target: { provider: 'p', model: 'm' } },
        { id: 'same', keywords: ['y'], target: { provider: 'p', model: 'm' } },
      ],
    })).toThrowError(/duplicate|unique|id/i)
  })

  it('rejects empty keywords and empty provider/model targets', () => {
    expect(() => resolveConfig({
      rules: [{ id: 'r1', keywords: ['   '], target: { provider: 'p', model: 'm' } }],
    })).toThrowError(/keyword/i)
    expect(() => resolveConfig({
      rules: [{ id: 'r1', keywords: ['x'], target: { provider: '', model: 'm' } }],
    })).toThrowError(/provider/i)
    expect(() => resolveConfig({
      rules: [{ id: 'r1', keywords: ['x'], target: { provider: 'p', model: ' ' } }],
    })).toThrowError(/model/i)
  })

  it('treats reasoningEffort as an opaque adapter-owned string', () => {
    // No fixed enum: any non-empty string passes the config boundary; only
    // the live adapter can judge it (resolveCallConfig).
    const config = resolveConfig({
      rules: [{ id: 'r1', keywords: ['x'], target: { provider: 'p', model: 'm', reasoningEffort: 'ultra-custom-effort' } }],
    })
    expect(config.rules[0]?.target.reasoningEffort).toBe('ultra-custom-effort')
  })

  it('carries an optional per-rule fallback target through resolution', () => {
    const config = resolveConfig({
      rules: [{
        id: 'r1',
        keywords: ['x'],
        target: { provider: 'p', model: 'm' },
        fallback: { provider: 'cheap', model: 'economy', reasoningEffort: 'low' },
      }],
    })
    expect(config.rules[0]?.fallback).toEqual({
      provider: 'cheap',
      model: 'economy',
      reasoningEffort: 'low',
    })
  })

  it('omits fallback when absent or empty (schema-parsed {} is tolerated)', () => {
    const withoutFallback = resolveConfig({
      rules: [{ id: 'r1', keywords: ['x'], target: { provider: 'p', model: 'm' } }],
    })
    expect(withoutFallback.rules[0]?.fallback).toBeUndefined()

    // The registered schema parses a missing optional object key as `{}`; the
    // resolver must treat that exactly like "no fallback".
    const emptyFallback = resolveConfig({
      rules: [{ id: 'r2', keywords: ['y'], target: { provider: 'p', model: 'm' }, fallback: {} }],
    })
    expect(emptyFallback.rules[0]?.fallback).toBeUndefined()
  })

  it('rejects a fallback with empty provider or model', () => {
    expect(() => resolveConfig({
      rules: [{ id: 'r1', keywords: ['x'], target: { provider: 'p', model: 'm' }, fallback: { provider: '', model: 'e' } }],
    })).toThrowError(/fallback.*provider/i)
    expect(() => resolveConfig({
      rules: [{ id: 'r1', keywords: ['x'], target: { provider: 'p', model: 'm' }, fallback: { provider: 'cheap', model: '  ' } }],
    })).toThrowError(/fallback.*model/i)
  })

  it('validates media provider ids and dedupes/trims models', () => {
    const config = resolveConfig({
      mediaProviders: [{
        id: 'bailian',
        name: 'Bailian media',
        capabilities: ['image_gen'],
        adapter: 'openai-images',
        baseUrl: 'https://example.com/v1',
        credential: 'IMAGE_PROVIDER_API_KEY',
        models: [' qwen-image-3.0 ', 'qwen-image-3.0', 'wan2.7-image-pro'],
      }],
    })
    expect(config.mediaProviders[0]).toMatchObject({
      id: 'bailian',
      models: ['qwen-image-3.0', 'wan2.7-image-pro'],
      adapter: 'openai-images',
      capabilities: ['image_gen'],
    })
  })

  it('rejects unknown media capabilities and adapters', () => {
    expect(() => resolveConfig({
      mediaProviders: [{ id: 'm', name: 'M', capabilities: ['video_gen'] as never, baseUrl: 'https://x/v1', models: ['m'] }],
    })).toThrowError(/capabilit/i)
    expect(() => resolveConfig({
      mediaProviders: [{ id: 'm', name: 'M', adapter: 'openai-chat' as never, baseUrl: 'https://x/v1', models: ['m'] }],
    })).toThrowError(/adapter/i)
  })

  it('defaults media credential to EMPTY (no VISION_API_KEY default) and requires the user to choose', () => {
    const config = resolveConfig({
      mediaProviders: [{ id: 'm', name: 'M', baseUrl: 'https://x/v1', models: ['m'] }],
    })
    expect(config.mediaProviders[0]?.credential).toBe('')
  })

  it('rejects an invalid credential reference when one is provided', () => {
    expect(() => resolveConfig({
      mediaProviders: [{ id: 'm', name: 'M', baseUrl: 'https://x/v1', credential: 'not a ref!', models: ['m'] }],
    })).toThrowError(/credential/i)
  })

  it('rejects invalid media baseUrl and empty model lists', () => {
    expect(() => resolveConfig({
      mediaProviders: [{ id: 'm', name: 'M', baseUrl: 'ftp://x', models: ['m'] }],
    })).toThrowError(/baseUrl/)
    expect(() => resolveConfig({
      mediaProviders: [{ id: 'm', name: 'M', baseUrl: 'https://x/v1', models: [] }],
    })).toThrowError(/models/)
  })

  it('allows HTTPS or loopback HTTP and rejects credential-exposing endpoint URLs / 仅允许 HTTPS 或本机 HTTP，并拒绝可能泄露凭据的端点', () => {
    for (const baseUrl of [
      'https://example.com/v1',
      'http://localhost:8080/v1',
      'http://127.0.0.1:8080/v1',
      'http://[::1]:8080/v1',
    ]) {
      expect(() => resolveConfig({
        mediaProviders: [{ id: 'm', name: 'M', baseUrl, models: ['m'] }],
      })).not.toThrow()
    }

    for (const baseUrl of [
      'http://media.example.com/v1',
      'http://127.evil.example/v1',
      'https://user:password@media.example.com/v1',
      'https://media.example.com/v1?token=value',
      'https://media.example.com/v1#fragment',
    ]) {
      expect(() => resolveConfig({
        mediaProviders: [{ id: 'm', name: 'M', baseUrl, models: ['m'] }],
      }), baseUrl).toThrowError(/baseUrl|HTTPS|loopback|credential|query|fragment/i)
    }
  })

  it('validates an optional media defaultSize as WxH', () => {
    const config = resolveConfig({
      mediaProviders: [{ id: 'm', name: 'M', baseUrl: 'https://x/v1', models: ['m'], defaultSize: '1920x1920' }],
    })
    expect(config.mediaProviders[0]?.defaultSize).toBe('1920x1920')
    expect(() => resolveConfig({
      mediaProviders: [{ id: 'm', name: 'M', baseUrl: 'https://x/v1', models: ['m'], defaultSize: 'not-a-size' }],
    })).toThrowError(/defaultSize/)
  })

  it('rejects duplicate media provider ids', () => {
    expect(() => resolveConfig({
      mediaProviders: [
        { id: 'same', name: 'A', baseUrl: 'https://a/v1', models: ['m'] },
        { id: 'same', name: 'B', baseUrl: 'https://b/v1', models: ['m'] },
      ],
    })).toThrowError(/duplicate|unique|id/i)
  })

  it('resolves without any live provider list parameter', () => {
    // Signature contract: the plugin no longer needs a provider list to
    // normalize config; dormant/unresolvable targets save fine.
    const config = resolveConfig({
      rules: [{ id: 'r1', keywords: ['x'], target: { provider: 'dormant-provider', model: 'm' } }],
    })
    expect(config.rules[0]?.target.provider).toBe('dormant-provider')
  })

  it('exposes the V2 settings schema without legacy default exports', () => {
    expect(Config).toBeDefined()
  })
})
