/**
 * Red-light tests for the V2 thin router (Task 4): pure keyword matching,
 * no-match = strict undefined (no fallback), and the validated session write
 * that touches the header ONLY after exact validation succeeds.
 */
import { describe, expect, it, vi } from 'vitest'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import {
  applySelection,
  applyValidatedTarget,
  evaluateRules,
  fallbackRuleFor,
  isFallbackWorthyFailure,
  matchRule,
  type ApplyValidatedDeps,
} from '../src/router.ts'
import type { ResolvedRouteRule, RouteTarget } from '../src/config.ts'
import type { ResolvedTarget } from '../src/catalog.ts'
import { ModelRouterError } from '../src/errors.ts'

function rule(partial: Partial<ResolvedRouteRule> & { id: string }): ResolvedRouteRule {
  const target = partial.target ?? { provider: 'deepseek-official', model: 'deepseek-v4-flash' }
  const keywords = partial.keywords ?? ['汇总']
  return {
    enabled: true,
    keywords,
    target,
    id: partial.id,
    ...(partial.enabled === false ? { enabled: false } : {}),
    ...(partial.fallback === undefined ? {} : { fallback: partial.fallback }),
  }
}

const RULES: ResolvedRouteRule[] = [
  rule({ id: 'r1', keywords: ['汇总', 'summary'], target: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } }),
  rule({ id: 'r2', keywords: ['架构'], target: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' } }),
]

function fakeAgent(): Agent {
  const session = Session.create(SessionId(`r-${Math.random().toString(36).slice(2)}`))
  return { id: session.id, session } as unknown as Agent
}

function headerCount(agent: Agent): number {
  return agent.session.events.filter(event => event.type === 'request/header').length
}

describe('matchRule / evaluateRules (red)', () => {
  it('returns undefined for a disabled router even with matching text', () => {
    expect(evaluateRules(RULES, '请汇总', { caseSensitive: false }, false)).toBeUndefined()
    expect(evaluateRules(RULES, '请汇总', { caseSensitive: false }, true)?.id).toBe('r1')
  })

  it('skips disabled rules', () => {
    const rules = [
      rule({ id: 'off', enabled: false, keywords: ['汇总'], target: { provider: 'deepseek-official', model: 'deepseek-v4-flash' } }),
      rule({ id: 'on', keywords: ['汇总'], target: { provider: 'deepseek-official', model: 'deepseek-v4-pro' } }),
    ]
    expect(matchRule(rules, '汇总', { caseSensitive: false })?.id).toBe('on')
  })

  it('first hit wins in order', () => {
    expect(matchRule(RULES, '架构和汇总', { caseSensitive: false })?.id).toBe('r1')
  })

  it('honors the case-sensitivity switch', () => {
    const rules = [rule({ id: 'c', keywords: ['SUMMARY'], target: { provider: 'p', model: 'm' } })]
    expect(matchRule(rules, 'a summary', { caseSensitive: true })).toBeUndefined()
    expect(matchRule(rules, 'SUMMARY', { caseSensitive: true })?.id).toBe('c')
    expect(matchRule(rules, 'a summary', { caseSensitive: false })?.id).toBe('c')
  })

  it('returns strictly undefined on no match and exposes no fallback surface', () => {
    expect(matchRule(RULES, '随便聊聊', { caseSensitive: false })).toBeUndefined()
    expect(matchRule([], '汇总', { caseSensitive: false })).toBeUndefined()
    // No fallback parameter exists: the pure matcher takes exactly three args.
    expect(matchRule.length).toBe(3)
  })
})

describe('fallback rule selection (new)', () => {
  const FALLBACK_RULES: ResolvedRouteRule[] = [
    rule({
      id: 'r-expensive',
      keywords: ['gpt'],
      target: { provider: 'openai-codex', model: 'gpt-5.6-sol' },
      fallback: { provider: 'opencode-go', model: 'deepseek-v4-flash' },
    }),
    rule({
      id: 'r-plain',
      keywords: ['plain'],
      target: { provider: 'p', model: 'm' },
    }),
  ]

  it('treats stable verdicts (quota / auth / credentials) as fallback-worthy', () => {
    expect(isFallbackWorthyFailure({ code: 'QUOTA' })).toBe(true)
    expect(isFallbackWorthyFailure({ code: 'INVALID_CREDENTIAL' })).toBe(true)
    expect(isFallbackWorthyFailure({ code: 'MISSING_CREDENTIAL' })).toBe(true)
    expect(isFallbackWorthyFailure({ code: 'AUTH' })).toBe(true)
    expect(isFallbackWorthyFailure({ code: 'UNKNOWN', status: 401 })).toBe(true)
    expect(isFallbackWorthyFailure({ code: 'UNKNOWN', status: 403 })).toBe(true)
  })

  it('keeps transient/abort failures on the retry path (no fallback)', () => {
    expect(isFallbackWorthyFailure({ code: 'RATE_LIMIT' })).toBe(false)
    expect(isFallbackWorthyFailure({ code: 'TIMEOUT' })).toBe(false)
    expect(isFallbackWorthyFailure({ code: 'CONTEXT_WINDOW_EXCEEDED' })).toBe(false)
    expect(isFallbackWorthyFailure({ code: 'ABORTED' })).toBe(false)
    expect(isFallbackWorthyFailure({ code: 'UNKNOWN', status: 500 })).toBe(false)
  })

  it('returns the matching rule fallback when the current selection is its target', () => {
    const hit = fallbackRuleFor(FALLBACK_RULES, { provider: 'openai-codex', model: 'gpt-5.6-sol' }, { code: 'QUOTA' })
    expect(hit?.id).toBe('r-expensive')
    expect(hit?.fallback).toEqual({ provider: 'opencode-go', model: 'deepseek-v4-flash' })
  })

  it('returns undefined when the current selection is not a rule target', () => {
    expect(fallbackRuleFor(FALLBACK_RULES, { provider: 'someone-else', model: 'x' }, { code: 'QUOTA' })).toBeUndefined()
  })

  it('returns undefined for rules without a fallback', () => {
    expect(fallbackRuleFor([FALLBACK_RULES[1]!], { provider: 'p', model: 'm' }, { code: 'QUOTA' })).toBeUndefined()
  })

  it('returns undefined for non-worthy failures even when a rule matches', () => {
    expect(fallbackRuleFor(FALLBACK_RULES, { provider: 'openai-codex', model: 'gpt-5.6-sol' }, { code: 'RATE_LIMIT' })).toBeUndefined()
  })

  it('returns undefined when the session runs no header', () => {
    expect(fallbackRuleFor(FALLBACK_RULES, undefined, { code: 'QUOTA' })).toBeUndefined()
  })
})

describe('applyValidatedTarget (red)', () => {
  const validTarget: RouteTarget = { provider: 'deepseek-official', model: 'deepseek-v4-flash' }

  function deps(overrides: Partial<ApplyValidatedDeps> = {}): ApplyValidatedDeps {
    return {
      resolveTarget: vi.fn(async (target: RouteTarget): Promise<ResolvedTarget> => ({
        selection: { ...target },
        inputModalities: ['text'],
        reasoningEfforts: [],
      })),
      ...overrides,
    }
  }

  it('writes the native selection with reason change only after exact validation succeeds', async () => {
    const agent = fakeAgent()
    const d = deps()
    const resolved = await applyValidatedTarget(agent, validTarget, d)
    expect(d.resolveTarget).toHaveBeenCalledWith(validTarget, undefined)
    expect(resolved.selection).toEqual(validTarget)
    const header = agent.session.requestHeader()
    expect(header?.config.provider).toBe('deepseek-official')
    expect(header?.config.model).toBe('deepseek-v4-flash')
    expect(header?.config.provider).not.toContain('mr:')
    const last = agent.session.events.findLast(event => event.type === 'request/header')
    expect(last?.data.reason).toBe('change')
  })

  it('keeps an explicit reasoningEffort and never writes adapter defaults', async () => {
    const agent = fakeAgent()
    const target: RouteTarget = { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' }
    await applyValidatedTarget(agent, target, deps({
      resolveTarget: vi.fn(async () => ({
        // Adapter metadata carries a different default; it must NOT leak in.
        selection: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' },
        inputModalities: [],
        reasoningEfforts: [{ id: 'max', name: 'Max' }],
      })),
    }))
    const config = agent.session.requestHeader()?.config
    expect(config?.reasoningEffort).toBe('max')
  })

  it('writes nothing when validation fails (any of provider/model/effort)', async () => {
    for (const code of ['ROUTE_PROVIDER_INACTIVE', 'ROUTE_MODEL_UNRESOLVED', 'ROUTE_REASONING_INVALID'] as const) {
      const agent = fakeAgent()
      const before = headerCount(agent)
      await expect(applyValidatedTarget(agent, validTarget, deps({
        resolveTarget: vi.fn(async () => { throw new ModelRouterError(code, 'nope') }),
      }))).rejects.toMatchObject({ code })
      expect(headerCount(agent)).toBe(before)
      expect(agent.session.requestHeader()).toBeUndefined()
    }
  })

  it('writes nothing when the session already runs the same selection', async () => {
    const agent = fakeAgent()
    await applyValidatedTarget(agent, validTarget, deps())
    const afterFirst = headerCount(agent)
    expect(afterFirst).toBe(1)
    await applyValidatedTarget(agent, validTarget, deps())
    expect(headerCount(agent)).toBe(1) // no duplicate append
  })

  it('never prefixes the provider with mr:', async () => {
    const agent = fakeAgent()
    const d = deps()
    await applyValidatedTarget(agent, { provider: 'deepseek-official', model: 'deepseek-v4-flash' }, d)
    expect(agent.session.requestHeader()?.config.provider).toBe('deepseek-official')
    expect(d.resolveTarget).toHaveBeenCalledTimes(1)
  })

  it('applySelection alone still performs the equality-guarded durable write', () => {
    const agent = fakeAgent()
    applySelection(agent, validTarget)
    expect(agent.session.requestHeader()?.config).toMatchObject(validTarget)
    applySelection(agent, validTarget)
    expect(headerCount(agent)).toBe(1)
  })
})
