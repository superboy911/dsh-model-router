/**
 * @dsh-external/dsh-model-router — DSH native thin router (V2).
 *
 * The plugin owns POLICY ONLY: the "model-router" settings namespace (rules,
 * default-off agentSwitch allowlist, isolated media channels), the keyword
 * rule engine, the allowlisted model_route tool, the image_gen tool, and the
 * Web settings/artifact routes. Model providers, credentials, catalogs,
 * modalities, and retries belong to the DSH 模型 page — the plugin never
 * registers `mr:<id>` routes and never duplicates the official adapters.
 * V1 settings migrate in memory only; a user-confirmed save persists V2.
 * @module @dsh-external/dsh-model-router
 */
import type { Context } from '@deepseek-ai/cordis';
import { Config, type ModelRouterConfigV2 } from './config.ts';
export declare const name = "@dsh-external/dsh-model-router";
export { Config };
export declare const inject: string[];
/** Plugin entry: mount Settings, the policy listeners/tools, and Web routes. */
export declare function apply(ctx: Context, config?: ModelRouterConfigV2): () => void;
//# sourceMappingURL=index.d.ts.map