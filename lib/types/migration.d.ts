/**
 * V1→V2 in-memory migration. Pure functions only: nothing here reads or
 * writes settings, and warnings never carry credential values, baseUrl query
 * parameters, or request/response bodies. The V2 section is persisted only
 * when the user confirms and saves through the Settings page
 * (`toPersistedV2` at that point).
 * @module dsh-model-router/migration
 */
import type { LegacyProviderConfig, ModelRouterConfigV2 } from './config.ts';
/** One structured migration warning (codes are stable; messages are human copy). */
export interface MigrationWarning {
    code: string;
    path: string;
    message: string;
}
/** Result of {@link migrateConfig}. */
export interface MigrationResult {
    /** The V2-shaped runtime view (legacy fields are never carried into it). */
    value: ModelRouterConfigV2;
    warnings: MigrationWarning[];
    sourceVersion: 1 | 2;
}
export declare const WARNING_CHANNEL_VISION_NOT_MIGRATED = "CHANNEL_VISION_NOT_MIGRATED";
export declare const WARNING_CHANNEL_AGENT_NOT_MIGRATED = "CHANNEL_AGENT_NOT_MIGRATED";
export declare const WARNING_ROUTE_MIGRATION_REQUIRED = "ROUTE_MIGRATION_REQUIRED";
export declare const WARNING_FALLBACK_DEPRECATED = "FALLBACK_DEPRECATED";
/**
 * Migrate a raw stored section into a V2 runtime view. Already-V2 sections
 * (schemaVersion 2 or a mediaProviders key) pass through untouched; V1
 * sections are converted in memory with structured warnings. The input object
 * is never mutated and no settings write happens here.
 */
export declare function migrateConfig(raw: unknown): MigrationResult;
/**
 * Project the runtime view onto the exact persisted V2 section. Legacy
 * `providers` / `fallback` fields are never written back.
 */
export declare function toPersistedV2(value: ModelRouterConfigV2): Record<string, unknown>;
export type { LegacyProviderConfig };
//# sourceMappingURL=migration.d.ts.map