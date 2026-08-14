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
