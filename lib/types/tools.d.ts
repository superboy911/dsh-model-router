/**
 * The plugin's tools:
 * - `model_route` (V2): default-OFF manual switch gated by an explicit
 *   allowlist; every execution still passes the DSH exact validation.
 * - `image_gen`: single synchronous generation against an image_gen media
 *   channel (hardened paths arrive in Task 6).
 * @module dsh-model-router/tools
 */
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { ToolDefinition } from '@deepseek-ai/dsh-tools';
import type { RouteTarget } from './config.ts';
import type { ResolvedTarget } from './catalog.ts';
import { type HopTransport } from './media/download.ts';
import type { MediaChannel } from './media/types.ts';
/** The fallback artifact directory when a session has no workspace cwd. */
export declare function defaultArtifactRoot(): string;
/** The per-session artifact directory derived from the agent workspace. */
export declare function artifactRootFor(agent: Agent | undefined): string;
/** Entry-layer registration decision for the model_route tool. */
export interface ModelRouteRegistrationDecision {
    register: boolean;
    warning?: {
        code: string;
        message: string;
    };
}
/**
 * Decide whether the entry layer registers `model_route`. Disabled or an
 * empty allowlist registers nothing; an enabled switch with an empty
 * allowlist additionally produces a configuration warning.
 */
export declare function modelRouteRegistration(agentSwitch: {
    enabled: boolean;
    allow: readonly RouteTarget[];
}): ModelRouteRegistrationDecision;
export interface ModelRouteToolDeps {
    /** The allowlist the tool exposes; read live at execution time. */
    allowlist: () => readonly RouteTarget[] | Promise<readonly RouteTarget[]>;
    /** Exact DSH validation (resolveTarget); failures carry stable codes. */
    resolveTarget(target: RouteTarget, signal?: AbortSignal): Promise<ResolvedTarget>;
    /** Durable session write (post-validation). */
    apply(agent: Agent, selection: RouteTarget): void | Promise<void>;
}
/**
 * Build the allowlist-gated `model_route` tool. The tool only ever exposes
 * the allowlist (never the whole host provider directory); the parameter
 * schema carries NO fixed reasoning-effort enum — effort stays an opaque
 * adapter-owned string.
 */
export declare function createModelRouteTool(deps: ModelRouteToolDeps): ToolDefinition;
export interface ImageGenToolDeps {
    /** `image_gen`-capable media channels (isolated from the text registry). */
    channels: () => MediaChannel[] | Promise<MediaChannel[]>;
    resolveApiKey: (credential: string) => Promise<string>;
    /** Root directory override; defaults to the agent workspace artifact dir. */
    artifactRoot?: () => Promise<string>;
    /** Download transport override (tests); defaults to the hardened https transport. */
    downloadTransport?: HopTransport;
    /** Result-download policy overrides (hosts derive from the channel). */
    maxDownloadBytes?: number;
    requestTimeoutMs?: number;
    downloadTimeoutMs?: number;
}
/**
 * Build the `image_gen` tool (Beta): one synchronous images/generations call
 * against an image_gen media channel. Result downloads run through the
 * restricted download policy (https / allowed hosts / redirect revalidation /
 * private-address rejection / size cap) and only magic-confirmed images are
 * persisted.
 */
export declare function createImageGenTool(deps: ImageGenToolDeps): ToolDefinition;
//# sourceMappingURL=tools.d.ts.map