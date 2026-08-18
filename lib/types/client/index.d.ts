/**
 * DSH Model Router browser plugin (V2): the thin "模型中枢" policy page.
 *
 * Provider directories come from the OFFICIAL client RPCs
 * (`ctx.connection.api.llm.providers/models`) and refresh on
 * `llm/adapters-updated` / `settings/document-updated` / `connection/reset`.
 * The plugin page owns only policy: routing rules, the default-off
 * agentSwitch allowlist, and the isolated media channels (image_gen Beta;
 * video/audio/3D stay "not implemented"). Model providers themselves are
 * configured exclusively on the DSH 模型 page.
 *
 * UI: "console" style redesign — status hero, section cards with icons,
 * CSS toggle switches, keyword→target flow rule cards, sticky save bar.
 */
import type { ClientContext, ToolCallBlock } from '@deepseek-ai/dsh-client-runtime/client';
declare const en: {
    readonly nav: "Model Hub";
    readonly settingsTitle: "Model Hub (thin router)";
    readonly settingsIntro: "Model providers are configured on the DSH Models page. This page owns routing policy only: keyword rules, the controlled manual-switch allowlist, and isolated media channels.";
    readonly providersNote: "模型提供方请到 DSH 模型页配置";
    readonly providersNoteDetail: "提供方 / 凭据 / 模型目录 / 模态能力 / 重试策略的唯一入口是 DSH 的\"模型\"设置页。本页只读取官方目录，用于规则目标与状态展示。";
    readonly defaultModel: "DSH default model (read-only)";
    readonly defaultModelHint: "The harness default model. There is no second default-model writer on this page.";
    readonly goModels: "Go to the DSH Models page";
    readonly masterSwitch: "Enable model router";
    readonly masterHint: "Disabled = no rule engine, no model_route tool, no session writes.";
    readonly matchCase: "Case-sensitive keyword matching";
    readonly rules: "Routing rules";
    readonly rulesHint: "Ordered, first match wins; disabled rules are skipped; no match changes nothing. Dormant targets can be saved but never execute.";
    readonly keywords: "Keywords";
    readonly keywordsHint: "Comma-separated; any hit selects this rule.";
    readonly keywordsPlaceholder: "e.g. 汇总, summary";
    readonly enabled: "Enabled";
    readonly targetProvider: "Target provider";
    readonly targetModel: "Target model";
    readonly targetEffort: "Reasoning effort";
    readonly targetEffortHint: "Only the efforts the adapter reports for this model; leave empty for the adapter default.";
    readonly fallbackProvider: "Fallback provider";
    readonly fallbackModel: "Fallback model";
    readonly fallbackEffort: "Fallback effort";
    readonly fallbackHint: "Optional: when a request under this rule fails (quota / auth), the session is diverted to this route for the next request. Leave empty for no fallback.";
    readonly activeGroup: "Active";
    readonly dormantGroup: "Dormant (not activated)";
    readonly dormantHint: "Dormant targets can be saved; execution returns a stable error until the provider is activated on the Models page.";
    readonly catalogFailure: "Catalog failure for this provider; saved rules are kept.";
    readonly addRule: "Add rule";
    readonly remove: "Remove";
    readonly applyToSession: "Apply to this session";
    readonly agentSwitch: "Manual switch tool (model_route)";
    readonly agentSwitchHint: "Default OFF. When enabled, the agent may switch the session model ONLY within the allowlist below; every execution is still validated against the live DSH registry.";
    readonly allowlist: "Allowlist";
    readonly allowlistHint: "Exact provider/model/effort entries. An enabled switch with an empty allowlist registers no tool.";
    readonly allowEmpty: "Allowlist is empty — an enabled switch with an empty allowlist registers no tool.";
    readonly addAllow: "Add allowed route";
    readonly media: "Media channels";
    readonly mediaHint: "Isolated from the text-model registry. image_gen is Beta; video/audio/3D are not implemented yet.";
    readonly mediaEmpty: "No media channels yet. Add one to expose an image_gen tool to the agent.";
    readonly beta: "Beta";
    readonly mediaName: "Display name";
    readonly mediaId: "Channel id";
    readonly baseUrl: "Base URL";
    readonly credential: "Credential reference";
    readonly credentialHint: "Empty = no authentication. Choose a reference you stored in DSH Credentials; the value itself never reaches this page.";
    readonly models: "Models";
    readonly modelsHint: "One model id per line; the first is the default.";
    readonly defaultSize: "Default image size";
    readonly defaultSizeHint: "Optional WxH value, for example 1920x1920.";
    readonly allowedHosts: "Allowed result hosts";
    readonly allowedHostsHint: "Comma-separated hostnames allowed for generated-image downloads (besides the endpoint host).";
    readonly testConnection: "Test connection";
    readonly testing: "Checking…";
    readonly testOk: "Connected";
    readonly testFailed: "Failed";
    readonly addMedia: "Add media channel";
    readonly notImplemented: "Future extensions / 未来扩展";
    readonly notImplementedHint: "video_gen / audio / model_3d are reserved; they cannot be saved as usable channels yet.";
    readonly migration: "V1 migration";
    readonly migrationHint: "Your stored V1 section is migrated in memory only. Review the warnings, map legacy route targets to native providers, then confirm — saving persists schemaVersion 2 and removes the legacy fields.";
    readonly confirmSave: "Confirm & save (V2)";
    readonly save: "Save";
    readonly saving: "Saving…";
    readonly reload: "Reload";
    readonly saved: "Settings saved and applied live.";
    readonly applied: "Applied to the current session.";
    readonly readOnly: "The active Settings provider is read-only.";
    readonly configured: "Configured";
    readonly missing: "Missing";
    readonly source: "Source";
    readonly error: "Error";
    readonly invalid: "Invalid";
    readonly pluginVersion: "Plugin";
    readonly effective: "Current session selection";
    readonly defaultSource: "harness default";
    readonly sessionSource: "session header";
    readonly noSession: "No current session; the harness default governs.";
    readonly imagePrompt: "Prompt";
    readonly artifact: "Artifact";
    readonly openFile: "Open file";
    readonly modelRoute: "Model route";
    readonly switchNote: "The next assistant message runs on the applied route.";
    readonly previewUnavailable: "HTTP preview is unavailable in this host; use Open file.";
    readonly statusRouter: "Router engine";
    readonly on: "On";
    readonly off: "Off";
    readonly featureModelRoute: "model_route tool";
    readonly featureImageGen: "image_gen channel";
    readonly rulesEmpty: "No rules yet. No match changes nothing.";
};
type LocaleKey = keyof typeof en;
declare module '@deepseek-ai/dsh-client-ui-slots' {
    interface SlotMap {
        /** Keyed atomic Tool call view, dispatched by wire Tool name. */
        'tool.call.toolview': {
            kind: 'keyed';
            scope: 'session';
            owner: ToolCallOwnerProps;
        };
    }
    interface LocaleNamespaceMap {
        /** DSH Model Router Tool cards and Settings copy. */
        'model-router': LocaleKey;
    }
}
declare module '@deepseek-ai/cordis' {
    interface Events {
        'settings/changed'(namespace: string): void;
        'credentials/changed'(ref: string): void;
    }
}
interface ToolCallOwnerProps {
    callId: string;
    toolName: string;
    block: ToolCallBlock;
    cwd?: string | undefined;
    openFile: (path: string) => void;
    inspect?: (() => void) | undefined;
}
interface SnapshotSettingsRule {
    id: string;
    enabled: boolean;
    keywords: string[];
    target: SnapshotTarget;
    fallback?: SnapshotTarget;
}
interface SnapshotTarget {
    provider: string;
    model: string;
    reasoningEffort?: string;
}
interface SnapshotSettings {
    schemaVersion?: number;
    enabled?: boolean;
    matchCase?: boolean;
    rules?: SnapshotSettingsRule[];
    agentSwitch?: {
        enabled?: boolean;
        allow?: SnapshotTarget[];
    };
    mediaProviders?: Array<{
        id?: string;
        name?: string;
        capabilities?: string[];
        adapter?: string;
        baseUrl?: string;
        credential?: string;
        models?: string[];
        allowedResultHosts?: string[];
        defaultSize?: string;
    }>;
}
interface RuleDraft {
    id: string;
    enabled: boolean;
    keywords: string;
    provider: string;
    model: string;
    reasoningEffort: string;
    fallbackProvider: string;
    fallbackModel: string;
    fallbackEffort: string;
}
interface AllowDraft {
    provider: string;
    model: string;
    reasoningEffort: string;
}
interface MediaDraft {
    id: string;
    name: string;
    baseUrl: string;
    credential: string;
    models: string;
    allowedHosts: string;
    defaultSize: string;
}
interface Draft {
    enabled: boolean;
    matchCase: boolean;
    rules: RuleDraft[];
    agentEnabled: boolean;
    allow: AllowDraft[];
    media: MediaDraft[];
}
export declare function draftOf(value: SnapshotSettings): Draft;
export declare function valueOf(draft: Draft): SnapshotSettings;
/** Required client services. */
export declare const inject: string[];
/** Register dedicated Tool views and the thin Model Hub Settings section. */
export declare function apply(ctx: ClientContext): void;
export {};
//# sourceMappingURL=index.d.ts.map