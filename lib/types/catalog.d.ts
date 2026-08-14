/**
 * Wrapper over the DSH native `llm` registry: the provider directory
 * (active + dormant), the advisory per-provider catalog, and exact target
 * validation. The plugin NEVER registers routes here — it only reads what the
 * official providers page owns and validates route targets against it.
 * @module dsh-model-router/catalog
 */
import type { RouteTarget } from './config.ts';
/** The read-only `llm` surface the catalog consumes (typed for test doubles). */
export interface CatalogLlm {
    listProviders(): Array<{
        id: string;
        name: string;
    }>;
    listConfigurableProviders(): Array<{
        provider: string;
        displayName: string;
        settingsNs: string;
        settingsPath: readonly string[];
        declared?: boolean;
    }>;
    listModels(provider: string): Promise<Array<{
        provider: string;
        id: string;
        name: string;
        description?: string;
        inputModalities?: readonly string[];
    }>>;
    resolveModelInfo(provider: string, model: string, signal?: AbortSignal): Promise<{
        provider: string;
        id: string;
        name: string;
        description?: string;
        inputModalities?: readonly string[];
        reasoning?: {
            efforts: ReadonlyArray<{
                id: string;
                name: string;
                description?: string;
            }>;
            defaultEffort?: string;
        };
    }>;
    resolveCallConfig(config: {
        provider: string;
        model: string;
        reasoningEffort?: string;
    }, signal?: AbortSignal): Promise<{
        provider: string;
        model: string;
        reasoningEffort?: string;
    }>;
}
/** One merged directory row (active state + settings entry metadata). */
export interface ProviderDirectoryEntry {
    provider: string;
    displayName: string;
    active: boolean;
    settingsNs?: string;
    settingsPath: string[];
    declared?: boolean;
}
/** One catalog row: directory entry plus advisory models / contained failure. */
export interface ProviderCatalogEntry extends ProviderDirectoryEntry {
    models: Array<{
        id: string;
        name?: string;
        inputModalities?: string[];
    }>;
    failure?: {
        code: string;
        message: string;
    };
}
/** A successfully validated route target plus the adapter's live metadata. */
export interface ResolvedTarget {
    selection: RouteTarget;
    inputModalities: string[];
    reasoningEfforts: Array<{
        id: string;
        name: string;
        description?: string;
    }>;
}
/**
 * Read the provider directory: configurable entries in declaration order
 * (settings metadata preserved), active state from the live registry, plus
 * any active provider without a directory row appended.
 */
export declare function readProviderDirectory(llm: CatalogLlm): ProviderDirectoryEntry[];
/**
 * Read the directory plus the advisory model catalogs of active providers.
 * One provider's catalog failure is contained on its own row and never hides
 * the others. `listModels()` stays advisory: absence from it proves nothing
 * about a model's validity.
 */
export declare function readProviderCatalog(llm: CatalogLlm): Promise<ProviderCatalogEntry[]>;
/**
 * Exact target validation against the live DSH registry:
 *
 * 1. The provider must be active — dormant or unknown providers fail with
 *    `ROUTE_PROVIDER_INACTIVE`; a provider id inside the legacy channel-id
 *    set fails with `ROUTE_MIGRATION_REQUIRED`.
 * 2. The model must resolve exactly (`resolveModelInfo`) — membership in the
 *    advisory `listModels()` catalog is NOT required.
 * 3. An EXPLICIT `reasoningEffort` must pass `resolveCallConfig`; adapter
 *    default efforts are never materialized back into the selection.
 *
 * Failures never touch the session; callers decide whether to write.
 * Logs/errors carry only provider/model/stable codes — never credentials,
 * request bodies, or response bodies.
 */
export declare function resolveTarget(llm: CatalogLlm, target: RouteTarget, signal?: AbortSignal, legacyProviderIds?: ReadonlySet<string>): Promise<ResolvedTarget>;
//# sourceMappingURL=catalog.d.ts.map