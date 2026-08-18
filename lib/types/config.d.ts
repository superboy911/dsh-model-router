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
import type Schema from 'schemastery';
/** Settings document namespace owned by this plugin. */
export declare const MODEL_ROUTER_SETTINGS_NAMESPACE: import("@deepseek-ai/dsh-settings").SettingsNamespace;
/** One exact route target (native provider/model/effort). */
export interface RouteTarget {
    provider: string;
    model: string;
    reasoningEffort?: string;
}
/** One ordered keyword routing rule. */
export interface RouteRuleConfig {
    id: string;
    enabled: boolean;
    keywords: string[];
    target: RouteTarget;
    /**
     * Optional fallback route target: when a request made under this rule's
     * `target` fails with a stable, non-retry-in-place failure (quota, auth,
     * credential…), the router rewrites the session header to this target so
     * the next request rides a cheaper/healthier route instead of dying on the
     * same wall. Exact-validated exactly like `target`; one level only (the
     * fallback itself never falls back again).
     */
    fallback?: RouteTarget;
}
/** Controlled manual-switch tool configuration (default off). */
export interface AgentSwitchConfig {
    enabled?: boolean;
    allow?: RouteTarget[];
}
/** Media capabilities implemented by the current adapter layer. */
export type MediaCapability = 'image_gen';
export type MediaAdapter = 'openai-images';
export declare const MEDIA_CAPABILITIES: readonly MediaCapability[];
export declare const MEDIA_ADAPTERS: readonly MediaAdapter[];
/** One isolated media generation channel. */
export interface MediaProviderConfig {
    id?: string;
    name?: string;
    capabilities?: MediaCapability[];
    adapter?: MediaAdapter;
    baseUrl?: string;
    credential?: string;
    models?: string[];
    priceTier?: string;
    /** Explicitly allowed result-download hosts (bare hostnames). */
    allowedResultHosts?: string[];
    /** Default output size when the tool call omits one (e.g. 1920x1920). */
    defaultSize?: string;
}
/** Legacy V1 channel (migration-only; the old tags vocabulary lives here). */
export interface LegacyProviderConfig {
    id?: string;
    name?: string;
    tags?: string[];
    adapter?: string;
    baseUrl?: string;
    credential?: string;
    models?: string[];
    defaultReasoningEffort?: string;
    priceTier?: string;
}
/** Legacy V1 fallback (migration-only; deprecated in V2). */
export interface LegacyFallbackConfig {
    provider: string;
    model: string;
    reasoningEffort?: string;
}
/** Legacy V1 rule shape (migration-only). */
export interface LegacyRuleConfig {
    when: {
        keywords: string[];
    };
    then: {
        provider: string;
        model: string;
        reasoningEffort?: string;
    };
}
/** Full V2 configuration surface. */
export interface ModelRouterConfigV2 {
    schemaVersion?: 2;
    enabled?: boolean;
    matchCase?: boolean;
    rules?: RouteRuleConfig[];
    agentSwitch?: AgentSwitchConfig;
    mediaProviders?: MediaProviderConfig[];
    providers?: LegacyProviderConfig[];
    fallback?: LegacyFallbackConfig;
}
/** Validated media channel with every default materialized. */
export interface ResolvedMediaProvider {
    id: string;
    name: string;
    capabilities: MediaCapability[];
    adapter: MediaAdapter;
    baseUrl: string;
    credential: string;
    models: string[];
    priceTier?: string;
    allowedResultHosts: string[];
    defaultSize?: string;
}
/** Validated V2 rule. */
export interface ResolvedRouteRule {
    id: string;
    enabled: boolean;
    keywords: string[];
    target: RouteTarget;
    fallback?: RouteTarget;
}
/** Fully resolved V2 configuration. */
export interface ResolvedModelRouterConfigV2 {
    schemaVersion: 2;
    enabled: boolean;
    matchCase: boolean;
    rules: ResolvedRouteRule[];
    agentSwitch: {
        enabled: boolean;
        allow: RouteTarget[];
    };
    mediaProviders: ResolvedMediaProvider[];
    /** Media channel ids (the legacy channel-id space after migration). */
    mediaIds: ReadonlySet<string>;
}
/** Media channel id shape. */
export declare const MEDIA_ID_PATTERN: RegExp;
/**
 * Normalize one media endpoint while protecting credential transport.
 * HTTPS is required except for explicit loopback development endpoints.
 */
export declare function normalizeMediaBaseUrl(raw: string, path?: string): string;
/**
 * Registered schema. Deliberately lenient (no `required()` on nested fields,
 * legacy keys declared loosely) so a stored V1 section still resolves while
 * `resolveConfig` performs the strict V2 validation for new saves.
 */
export declare const Config: Schema<ModelRouterConfigV2>;
/**
 * Validate and normalize a V2 config object. No live provider list is needed:
 * dormant or temporarily unresolvable targets save fine; exact validation
 * happens at execution time through the DSH native catalog.
 */
export declare function resolveConfig(config?: ModelRouterConfigV2): ResolvedModelRouterConfigV2;
//# sourceMappingURL=config.d.ts.map