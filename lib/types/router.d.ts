/**
 * Thin policy router (Task 4): pure keyword matching over V2 rules and the
 * validated session write. Only DSH-native provider selections are ever
 * written; a failed exact validation writes nothing.
 */
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { ResolvedRouteRule, RouteTarget } from './config.ts';
import type { ResolvedTarget } from './catalog.ts';
export type { RouteTarget };
/**
 * First-match-wins keyword scan over enabled rules. Disabled rules are
 * skipped; there is no fallback — a miss returns `undefined` and callers
 * must not modify the session.
 */
export declare function matchRule(rules: readonly ResolvedRouteRule[], text: string, options: {
    caseSensitive: boolean;
}): ResolvedRouteRule | undefined;
/**
 * Gate + pure match: a disabled router never matches anything.
 */
export declare function evaluateRules(rules: readonly ResolvedRouteRule[], text: string, options: {
    caseSensitive: boolean;
}, enabled: boolean): ResolvedRouteRule | undefined;
/** Whether two targets name the same route (no-op guard for header writes). */
export declare function selectionEquals(a: RouteTarget, b: RouteTarget): boolean;
/**
 * Whether a failure is severe enough to trigger a rule fallback. Status-based
 * 401/403 supplement the stable code list (some adapters surface auth verdicts
 * only as HTTP status); everything else — rate limits, 5xx, aborts, timeouts —
 * stays on the in-place retry path.
 */
export declare function isFallbackWorthyFailure(failure: {
    code: string;
    status?: number;
}): boolean;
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
export declare function fallbackRuleFor(rules: readonly ResolvedRouteRule[], current: RouteTarget | undefined, failure: {
    code: string;
    status?: number;
}): ResolvedRouteRule | undefined;
/**
 * Write a selection to the durable session `request/header` channel with
 * reason `change`. Skipped when the session already runs the same selection.
 * Only NATIVE provider ids ever reach this function (no `mr:` mapping).
 */
export declare function applySelection(agent: Agent, target: RouteTarget): void;
/** Injected exact-validation dependency of {@link applyValidatedTarget}. */
export interface ApplyValidatedDeps {
    resolveTarget(target: RouteTarget, signal?: AbortSignal): Promise<ResolvedTarget>;
}
/**
 * Exact-validate a rule/tool target against the live DSH registry and only
 * then write the session header. A validation failure propagates its stable
 * error code and guarantees ZERO session writes; only the caller-configured
 * fields (never adapter defaults) reach the session.
 */
export declare function applyValidatedTarget(agent: Agent, target: RouteTarget, deps: ApplyValidatedDeps, signal?: AbortSignal): Promise<ResolvedTarget>;
//# sourceMappingURL=router.d.ts.map