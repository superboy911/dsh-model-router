/**
 * Thin policy router (Task 4): pure keyword matching over V2 rules and the
 * validated session write. Only DSH-native provider selections are ever
 * written; a failed exact validation writes nothing.
 */
import type { Agent } from '@deepseek-ai/dsh-agent'
import { canonicalHeader } from '@deepseek-ai/dsh-session'
import { ReasoningEffortId, type LlmCallConfig } from '@deepseek-ai/dsh-llm'
import type { ResolvedRouteRule, RouteTarget } from './config.ts'
import type { ResolvedTarget } from './catalog.ts'

export type { RouteTarget }

/**
 * First-match-wins keyword scan over enabled rules. Disabled rules are
 * skipped; there is no fallback — a miss returns `undefined` and callers
 * must not modify the session.
 */
export function matchRule(
  rules: readonly ResolvedRouteRule[],
  text: string,
  options: { caseSensitive: boolean },
): ResolvedRouteRule | undefined {
  if (text.length === 0) return undefined
  const haystack = options.caseSensitive ? text : text.toLowerCase()
  for (const rule of rules) {
    if (!rule.enabled) continue
    for (const keyword of rule.keywords) {
      const needle = options.caseSensitive ? keyword : keyword.toLowerCase()
      if (haystack.includes(needle)) return rule
    }
  }
  return undefined
}

/**
 * Gate + pure match: a disabled router never matches anything.
 */
export function evaluateRules(
  rules: readonly ResolvedRouteRule[],
  text: string,
  options: { caseSensitive: boolean },
  enabled: boolean,
): ResolvedRouteRule | undefined {
  if (!enabled) return undefined
  return matchRule(rules, text, options)
}

/** Whether two targets name the same route (no-op guard for header writes). */
export function selectionEquals(a: RouteTarget, b: RouteTarget): boolean {
  return a.provider === b.provider
    && a.model === b.model
    && (a.reasoningEffort ?? '') === (b.reasoningEffort ?? '')
}

/**
 * Failure codes that warrant diverting the session to a fallback route rather
 * than retrying in place. These are stable, provider-side verdicts: the
 * current route's outcome will not improve by hammering it again. Transient
 * codes (rate limit, context overflow, timeout) and user aborts are excluded —
 * they belong to the in-place retry policy.
 */
const FALLBACK_FAILURE_CODES = new Set([
  'QUOTA',
  'INVALID_CREDENTIAL',
  'MISSING_CREDENTIAL',
  'AUTH',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'REJECTED',
])

/**
 * Whether a failure is severe enough to trigger a rule fallback. Status-based
 * 401/403 supplement the stable code list (some adapters surface auth verdicts
 * only as HTTP status); everything else — rate limits, 5xx, aborts, timeouts —
 * stays on the in-place retry path.
 */
export function isFallbackWorthyFailure(failure: { code: string; status?: number }): boolean {
  if (FALLBACK_FAILURE_CODES.has(failure.code)) return true
  return failure.status === 401 || failure.status === 403
}

/**
 * Decide the fallback for a failed request, if any.
 *
 * Given the ordered rules and the selection the session currently runs (the
 * `request/header` the failing request rode), returns the first enabled rule
 * whose `target` matches the current selection AND declares a `fallback`.
 * Callers use the returned rule's id to look up the exact-validated fallback
 * selection (see index.ts). `undefined` = stay put (no matching rule, no
 * fallback, or a failure not worth diverting).
 */
export function fallbackRuleFor(
  rules: readonly ResolvedRouteRule[],
  current: RouteTarget | undefined,
  failure: { code: string; status?: number },
): ResolvedRouteRule | undefined {
  if (current === undefined) return undefined
  if (!isFallbackWorthyFailure(failure)) return undefined
  for (const rule of rules) {
    if (!rule.enabled || rule.fallback === undefined) continue
    if (selectionEquals(rule.target, current)) return rule
  }
  return undefined
}

function headerConfigOf(target: RouteTarget): LlmCallConfig {
  return {
    provider: target.provider,
    model: target.model,
    ...(target.reasoningEffort === undefined ? {} : { reasoningEffort: ReasoningEffortId(target.reasoningEffort) }),
  }
}

/**
 * Write a selection to the durable session `request/header` channel with
 * reason `change`. Skipped when the session already runs the same selection.
 * Only NATIVE provider ids ever reach this function (no `mr:` mapping).
 */
export function applySelection(agent: Agent, target: RouteTarget): void {
  const current = agent.session.requestHeader()?.config
  if (current !== undefined && selectionEquals({
    provider: current.provider,
    model: current.model,
    ...(current.reasoningEffort === undefined ? {} : { reasoningEffort: String(current.reasoningEffort) }),
  }, target)) return
  agent.session.append('request/header', {
    header: canonicalHeader({ config: headerConfigOf(target) }),
    reason: 'change',
  })
}

/** Injected exact-validation dependency of {@link applyValidatedTarget}. */
export interface ApplyValidatedDeps {
  resolveTarget(target: RouteTarget, signal?: AbortSignal): Promise<ResolvedTarget>
}

/**
 * Exact-validate a rule/tool target against the live DSH registry and only
 * then write the session header. A validation failure propagates its stable
 * error code and guarantees ZERO session writes; only the caller-configured
 * fields (never adapter defaults) reach the session.
 */
export async function applyValidatedTarget(
  agent: Agent,
  target: RouteTarget,
  deps: ApplyValidatedDeps,
  signal?: AbortSignal,
): Promise<ResolvedTarget> {
  const resolved = await deps.resolveTarget(target, signal)
  applySelection(agent, resolved.selection)
  return resolved
}
