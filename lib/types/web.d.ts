/**
 * V2 Web backend: the policy-only Settings surface plus the read-only
 * Artifact preview route. The browser receives credential REFERENCES only;
 * provider directories come from the official client RPCs, never from this
 * backend. Saves persist the `toPersistedV2` projection (legacy fields never
 * written back); apply targets are restricted to current rule/allowlist
 * targets and always pass the live DSH exact validation first.
 * @module dsh-model-router/web
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import { type CredentialInfo } from '@deepseek-ai/dsh-credentials';
import { type MigrationWarning } from './migration.ts';
import { type ModelRouterConfigV2, type RouteTarget } from './config.ts';
import type { ResolvedTarget } from './catalog.ts';
/** Exact route used by the browser Settings page. */
export declare const SETTINGS_ROUTE = "/_dsh/model-router/settings";
/** Prefix route serving generated-image previews. */
export declare const ARTIFACTS_ROUTE = "/_dsh/model-router/artifacts";
/** Public V2 Settings snapshot; credential values are deliberately impossible here. */
export interface ModelRouterSnapshot {
    schemaVersion: 2;
    writable: boolean;
    settings: {
        value: ModelRouterConfigV2;
        revision: number;
        applies: 'live';
    };
    migrationWarnings: MigrationWarning[];
    /** Redacted media status: channel facts + per-ref credential state. */
    media: {
        providers: Array<{
            id: string;
            name: string;
            capabilities: string[];
            adapter: string;
            baseUrl: string;
            credential: string;
            models: string[];
            defaultSize?: string;
            priceTier?: string;
        }>;
        credentialStatus: Record<string, CredentialInfo>;
    };
    /** Current effective selection for an optional session id. */
    effective?: {
        sessionId: string;
        source: 'session' | 'default';
        selection?: RouteTarget;
    };
    /** DSH default model, read-only. */
    defaultModel?: {
        selection?: {
            provider: string;
            model: string;
            reasoningEffort?: string;
        };
    };
    /** Tool registration state (for acceptance evidence). */
    features: {
        modelRouteRegistered: boolean;
        imageGenRegistered: boolean;
    };
    release: {
        pluginVersion: string;
    };
}
/** Backend dependencies resolved by the plugin entry. */
export interface ModelRouterWebDeps {
    /** Live agent registry (sessionId → Agent). */
    agents: () => Map<string, Agent>;
    /** Live exact target validation (DSH native catalog). */
    resolveTarget(target: RouteTarget, signal?: AbortSignal): Promise<ResolvedTarget>;
    /** Legacy channel ids requiring manual mapping (ROUTE_MIGRATION_REQUIRED). */
    legacyProviderIds: () => ReadonlySet<string>;
    /** Current tool registration state (entry layer). */
    features?: () => {
        modelRouteRegistered: boolean;
        imageGenRegistered: boolean;
    };
    /** Allowed artifact root directories for the preview route. */
    artifactRoots?: () => string[];
}
/** Same-origin V2 Settings, media test, and apply handler. */
export declare class ModelRouterWebBackend {
    private readonly ctx;
    private readonly deps;
    constructor(ctx: Context, deps: ModelRouterWebDeps);
    private descriptor;
    /** The in-memory migrated view + warnings (never persisted here). */
    private migrated;
    /** Project the resolved view onto the exact V2 semantic shape (no legacy fields). */
    private projectV2;
    private mediaCredentialStatus;
    /** Build the current V2 policy snapshot without secrets. */
    snapshot(sessionId?: string): Promise<ModelRouterSnapshot>;
    private save;
    private test;
    /** Targets the page may apply: current rule targets ∪ agentSwitch allowlist. */
    private allowedApplyTargets;
    private apply;
    /** Handle the exact Settings route. */
    handle(req: IncomingMessage, res: ServerResponse): Promise<void>;
    /** Handle one GET on the Artifact preview route. */
    handleArtifact(req: IncomingMessage, res: ServerResponse): Promise<void>;
}
/**
 * Attach the Settings and Artifact routes whenever a webServer service is
 * present. @param ctx - plugin context owning route effects.
 * @param backend - Settings handler.
 */
export declare function installModelRouterWeb(ctx: Context, backend: ModelRouterWebBackend): void;
//# sourceMappingURL=web.d.ts.map