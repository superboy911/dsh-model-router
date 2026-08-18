window.__ModuleLoader__.load({ id: "@dsh-external/dsh-model-router", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.inject = void 0;
exports.draftOf = draftOf;
exports.valueOf = valueOf;
exports.apply = apply;
const jsx_runtime_1 = require("react/jsx-runtime");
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
const react_1 = require("react");
const dsh_client_ui_primitives_1 = require("@deepseek-ai/dsh-client-ui-primitives");
const NS = 'model-router';
const SETTINGS_ROUTE = '/_dsh/model-router/settings';
const ARTIFACTS_ROUTE = '/_dsh/model-router/artifacts';
const en = {
    nav: 'Model Hub',
    settingsTitle: 'Model Hub (thin router)',
    settingsIntro: 'Model providers are configured on the DSH Models page. This page owns routing policy only: keyword rules, the controlled manual-switch allowlist, and isolated media channels.',
    providersNote: '模型提供方请到 DSH 模型页配置',
    providersNoteDetail: '提供方 / 凭据 / 模型目录 / 模态能力 / 重试策略的唯一入口是 DSH 的"模型"设置页。本页只读取官方目录，用于规则目标与状态展示。',
    defaultModel: 'DSH default model (read-only)',
    defaultModelHint: 'The harness default model. There is no second default-model writer on this page.',
    goModels: 'Go to the DSH Models page',
    masterSwitch: 'Enable model router',
    masterHint: 'Disabled = no rule engine, no model_route tool, no session writes.',
    matchCase: 'Case-sensitive keyword matching',
    rules: 'Routing rules',
    rulesHint: 'Ordered, first match wins; disabled rules are skipped; no match changes nothing. Dormant targets can be saved but never execute.',
    keywords: 'Keywords',
    keywordsHint: 'Comma-separated; any hit selects this rule.',
    keywordsPlaceholder: 'e.g. 汇总, summary',
    enabled: 'Enabled',
    targetProvider: 'Target provider',
    targetModel: 'Target model',
    targetEffort: 'Reasoning effort',
    targetEffortHint: 'Only the efforts the adapter reports for this model; leave empty for the adapter default.',
    fallbackProvider: 'Fallback provider',
    fallbackModel: 'Fallback model',
    fallbackEffort: 'Fallback effort',
    fallbackHint: 'Optional: when a request under this rule fails (quota / auth), the session is diverted to this route for the next request. Leave empty for no fallback.',
    activeGroup: 'Active',
    dormantGroup: 'Dormant (not activated)',
    dormantHint: 'Dormant targets can be saved; execution returns a stable error until the provider is activated on the Models page.',
    catalogFailure: 'Catalog failure for this provider; saved rules are kept.',
    addRule: 'Add rule',
    remove: 'Remove',
    applyToSession: 'Apply to this session',
    agentSwitch: 'Manual switch tool (model_route)',
    agentSwitchHint: 'Default OFF. When enabled, the agent may switch the session model ONLY within the allowlist below; every execution is still validated against the live DSH registry.',
    allowlist: 'Allowlist',
    allowlistHint: 'Exact provider/model/effort entries. An enabled switch with an empty allowlist registers no tool.',
    allowEmpty: 'Allowlist is empty — an enabled switch with an empty allowlist registers no tool.',
    addAllow: 'Add allowed route',
    media: 'Media channels',
    mediaHint: 'Isolated from the text-model registry. image_gen is Beta; video/audio/3D are not implemented yet.',
    mediaEmpty: 'No media channels yet. Add one to expose an image_gen tool to the agent.',
    beta: 'Beta',
    mediaName: 'Display name',
    mediaId: 'Channel id',
    baseUrl: 'Base URL',
    credential: 'Credential reference',
    credentialHint: 'Empty = no authentication. Choose a reference you stored in DSH Credentials; the value itself never reaches this page.',
    models: 'Models',
    modelsHint: 'One model id per line; the first is the default.',
    defaultSize: 'Default image size',
    defaultSizeHint: 'Optional WxH value, for example 1920x1920.',
    allowedHosts: 'Allowed result hosts',
    allowedHostsHint: 'Comma-separated hostnames allowed for generated-image downloads (besides the endpoint host).',
    testConnection: 'Test connection',
    testing: 'Checking…',
    testOk: 'Connected',
    testFailed: 'Failed',
    addMedia: 'Add media channel',
    notImplemented: 'Future extensions / 未来扩展',
    notImplementedHint: 'video_gen / audio / model_3d are reserved; they cannot be saved as usable channels yet.',
    migration: 'V1 migration',
    migrationHint: 'Your stored V1 section is migrated in memory only. Review the warnings, map legacy route targets to native providers, then confirm — saving persists schemaVersion 2 and removes the legacy fields.',
    confirmSave: 'Confirm & save (V2)',
    save: 'Save',
    saving: 'Saving…',
    reload: 'Reload',
    saved: 'Settings saved and applied live.',
    applied: 'Applied to the current session.',
    readOnly: 'The active Settings provider is read-only.',
    configured: 'Configured',
    missing: 'Missing',
    source: 'Source',
    error: 'Error',
    invalid: 'Invalid',
    pluginVersion: 'Plugin',
    effective: 'Current session selection',
    defaultSource: 'harness default',
    sessionSource: 'session header',
    noSession: 'No current session; the harness default governs.',
    imagePrompt: 'Prompt',
    artifact: 'Artifact',
    openFile: 'Open file',
    modelRoute: 'Model route',
    switchNote: 'The next assistant message runs on the applied route.',
    previewUnavailable: 'HTTP preview is unavailable in this host; use Open file.',
    statusRouter: 'Router engine',
    on: 'On',
    off: 'Off',
    featureModelRoute: 'model_route tool',
    featureImageGen: 'image_gen channel',
    rulesEmpty: 'No rules yet. No match changes nothing.',
};
const zh = {
    nav: '模型中枢',
    settingsTitle: '模型中枢（薄路由）',
    settingsIntro: '模型提供方请在 DSH 模型页配置。本页只负责策略：关键词路由规则、受控手动切换白名单、以及独立的媒体通道。',
    providersNote: '模型提供方请到 DSH 模型页配置',
    providersNoteDetail: '提供方 / 凭据 / 模型目录 / 模态能力 / 重试策略的唯一入口是 DSH 的"模型"设置页。本页只读取官方目录，用于规则目标与状态展示。',
    defaultModel: 'DSH 默认模型（只读）',
    defaultModelHint: '宿主默认模型。本页不提供第二个默认模型写入入口。',
    goModels: '前往 DSH 模型页',
    masterSwitch: '启用模型路由',
    masterHint: '禁用 = 不监听消息、不注册 model_route、不改写任何会话选择。',
    matchCase: '关键词大小写敏感',
    rules: '路由规则',
    rulesHint: '按顺序匹配、命中即停；禁用规则跳过；未命中不改动会话。休眠目标可保存但不会被执行。',
    keywords: '关键词',
    keywordsHint: '逗号分隔；任一命中即选中该规则。',
    keywordsPlaceholder: '如：汇总, summary',
    enabled: '启用',
    targetProvider: '目标提供方',
    targetModel: '目标模型',
    targetEffort: '推理强度',
    targetEffortHint: '仅展示该模型元数据提供的值；留空 = 适配器默认。',
    fallbackProvider: '兜底提供方',
    fallbackModel: '兜底模型',
    fallbackEffort: '兜底推理强度',
    fallbackHint: '可选：该规则下请求失败（配额/鉴权）时，会话下一次请求将改走此路由。留空 = 不兜底。',
    activeGroup: '已激活',
    dormantGroup: '未激活（dormant）',
    dormantHint: '休眠目标可以保存；在模型页激活前执行会返回稳定错误且不改动会话。',
    catalogFailure: '该提供方目录读取失败；已保存的规则不受影响。',
    addRule: '新增规则',
    remove: '删除',
    applyToSession: '应用到本会话',
    agentSwitch: '手动切换工具（model_route）',
    agentSwitchHint: '默认关闭。开启后，智能体只能在下方白名单范围内切换会话模型；每次执行仍会经过 DSH 实时精确校验。',
    allowlist: '白名单',
    allowlistHint: '精确的 provider/model/effort 条目。开启但白名单为空 = 不注册工具。',
    allowEmpty: '白名单为空 —— 开启工具但白名单为空时不会注册任何可切换路由。',
    addAllow: '新增允许路由',
    media: '媒体通道',
    mediaHint: '与文本模型注册表隔离。image_gen 为 Beta；视频/音频/3D 尚未实现。',
    mediaEmpty: '暂无媒体通道。添加一个即可为智能体暴露 image_gen 工具。',
    beta: 'Beta',
    mediaName: '显示名',
    mediaId: '通道 ID',
    baseUrl: '服务地址',
    credential: 'Credential 引用',
    credentialHint: '留空 = 无认证。选择你在 DSH Credentials 中已存储的引用名；密钥值本身永远不会出现在本页。',
    models: '模型清单',
    modelsHint: '每行一个模型 ID；第一个为默认。',
    defaultSize: '默认图片尺寸',
    defaultSizeHint: '可选，使用 WxH 格式，例如 1920x1920。',
    allowedHosts: '允许的结果主机',
    allowedHostsHint: '逗号分隔的裸主机名；生成图下载除端点主机外只允许这些主机。',
    testConnection: '测试连接',
    testing: '检查中…',
    testOk: '连接成功',
    testFailed: '连接失败',
    addMedia: '新增媒体通道',
    notImplemented: '未来扩展 / Future extensions',
    notImplementedHint: 'video_gen / audio / model_3d 仅为预留方向，暂不能保存为可用通道。',
    migration: 'V1 迁移',
    migrationHint: '已保存的 V1 配置只在内存中迁移。请核对告警、把旧通道目标映射为原生 provider 后确认保存——保存才会持久化 schemaVersion 2 并移除 legacy 字段。',
    confirmSave: '确认并保存（V2）',
    save: '保存',
    saving: '保存中…',
    reload: '重新加载',
    saved: '设置已保存并实时生效。',
    applied: '已应用到当前会话。',
    readOnly: '当前 Settings 提供方为只读。',
    configured: '已配置',
    missing: '缺失',
    source: '来源',
    error: '错误',
    invalid: '无效',
    pluginVersion: '插件',
    effective: '当前会话选择',
    defaultSource: '宿主默认',
    sessionSource: '会话头',
    noSession: '当前无会话；由宿主默认模型接管。',
    imagePrompt: '提示词',
    artifact: '交付文件',
    openFile: '打开文件',
    modelRoute: '模型路由',
    switchNote: '下一条助手消息将使用已应用的路由。',
    previewUnavailable: '当前宿主不提供 HTTP 预览，请使用"打开文件"。',
    statusRouter: '路由引擎',
    on: '已启用',
    off: '已停用',
    featureModelRoute: 'model_route 工具',
    featureImageGen: 'image_gen 通道',
    rulesEmpty: '暂无路由规则。未命中时不会改动会话模型。',
};
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function textOfContent(block) {
    if (!('kind' in block))
        return '';
    return block.content
        .filter((entry) => entry.type === 'text')
        .map(entry => entry.text)
        .join('\n');
}
/** Decode canonical presentation metadata with a JSON-text fallback. */
function decodeResult(block) {
    if (!('kind' in block) || block.isError)
        return undefined;
    if (isRecord(block.meta))
        return block.meta;
    const text = textOfContent(block).trim();
    if (text.length === 0)
        return undefined;
    try {
        const parsed = JSON.parse(text);
        return isRecord(parsed) ? parsed : undefined;
    }
    catch {
        return undefined;
    }
}
function artifactFrom(value) {
    if (!isRecord(value))
        return undefined;
    if (typeof value.path !== 'string'
        || typeof value.filename !== 'string'
        || typeof value.mimeType !== 'string'
        || value.kind !== 'image'
        || typeof value.description !== 'string'
        || typeof value.sourceTool !== 'string'
        || value.previewIntent !== 'image'
        || typeof value.bytes !== 'number')
        return undefined;
    return value;
}
function formatBytes(bytes) {
    if (bytes < 1024)
        return `${bytes} B`;
    if (bytes < 1024 * 1024)
        return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
async function apiRequest(init) {
    const response = await fetch(SETTINGS_ROUTE, { credentials: 'same-origin', ...init });
    const body = await response.json();
    if (!response.ok || !body.ok) {
        const failure = body;
        throw new Error(failure.error?.message ?? `Model Router request failed with HTTP ${response.status}`);
    }
    return body.value;
}
/** Small external store shared by the Settings route and pushed invalidations. */
class SettingsController {
    state = { status: 'idle' };
    listeners = new Set();
    generation = 0;
    sessionId;
    catalogLoader;
    constructor(sessionId, catalogLoader) {
        this.sessionId = sessionId;
        this.catalogLoader = catalogLoader;
    }
    subscribe = (listener) => {
        this.listeners.add(listener);
        return () => { this.listeners.delete(listener); };
    };
    snapshot = () => this.state;
    set(next) {
        this.state = next;
        for (const listener of this.listeners)
            listener();
    }
    async load() {
        const generation = ++this.generation;
        this.set({ ...this.state, status: 'loading', error: undefined, message: undefined });
        let snapshot;
        try {
            snapshot = await apiRequest();
        }
        catch (error) {
            if (generation !== this.generation)
                return;
            this.set({ ...this.state, status: 'error', error: error instanceof Error ? error.message : String(error) });
            return;
        }
        let catalog;
        let catalogError;
        try {
            catalog = await this.catalogLoader();
        }
        catch (error) {
            catalogError = error instanceof Error ? error.message : String(error);
        }
        if (generation !== this.generation)
            return;
        this.set({ status: 'ready', snapshot, catalog, catalogError, testResult: this.state.testResult, testError: this.state.testError });
    }
    refreshIfLoaded() {
        if (this.state.status === 'idle' || this.state.action === 'save')
            return;
        void this.load();
    }
    async save(value, expectedRevision) {
        this.set({ ...this.state, action: 'save', error: undefined, message: undefined });
        try {
            const snapshot = await apiRequest({
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'save', expectedRevision, value }),
            });
            this.set({ status: 'ready', snapshot, catalog: this.state.catalog, catalogError: this.state.catalogError, message: 'saved' });
        }
        catch (error) {
            this.set({ ...this.state, action: undefined, error: error instanceof Error ? error.message : String(error) });
        }
    }
    async testMedia(key, draft) {
        this.set({ ...this.state, action: 'test', error: undefined, message: undefined, testResult: undefined, testError: undefined });
        try {
            const result = await apiRequest({
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'test', draft }),
            });
            this.set({ ...this.state, action: undefined, testResult: { key, result } });
        }
        catch (error) {
            this.set({ ...this.state, action: undefined, testError: { key, message: error instanceof Error ? error.message : String(error) } });
        }
    }
    async applyToSession(target) {
        const sessionId = this.sessionId();
        if (sessionId === undefined) {
            this.set({ ...this.state, error: 'no current session to apply the selection to' });
            return;
        }
        this.set({ ...this.state, action: 'apply', error: undefined, message: undefined });
        try {
            await apiRequest({
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'apply', sessionId: String(sessionId), selection: target }),
            });
            this.set({ ...this.state, action: undefined, message: 'applied' });
            void this.load();
        }
        catch (error) {
            this.set({ ...this.state, action: undefined, error: error instanceof Error ? error.message : String(error) });
        }
    }
}
function emptyRule(index) {
    return { id: `rule-${Date.now()}-${index}`, enabled: true, keywords: '', provider: '', model: '', reasoningEffort: '', fallbackProvider: '', fallbackModel: '', fallbackEffort: '' };
}
function emptyMedia() {
    return { id: '', name: '', baseUrl: '', credential: '', models: '', allowedHosts: '', defaultSize: '' };
}
function draftOf(value) {
    return {
        enabled: value.enabled ?? true,
        matchCase: value.matchCase ?? false,
        rules: (value.rules ?? []).map(rule => ({
            id: rule.id,
            enabled: rule.enabled !== false,
            keywords: rule.keywords.join(', '),
            provider: rule.target.provider,
            model: rule.target.model,
            reasoningEffort: rule.target.reasoningEffort ?? '',
            fallbackProvider: rule.fallback?.provider ?? '',
            fallbackModel: rule.fallback?.model ?? '',
            fallbackEffort: rule.fallback?.reasoningEffort ?? '',
        })),
        agentEnabled: value.agentSwitch?.enabled === true,
        allow: (value.agentSwitch?.allow ?? []).map(target => ({
            provider: target.provider,
            model: target.model,
            reasoningEffort: target.reasoningEffort ?? '',
        })),
        media: (value.mediaProviders ?? []).map(provider => ({
            id: provider.id ?? '',
            name: provider.name ?? '',
            baseUrl: provider.baseUrl ?? '',
            credential: provider.credential ?? '',
            models: (provider.models ?? []).join('\n'),
            allowedHosts: (provider.allowedResultHosts ?? []).join(', '),
            defaultSize: provider.defaultSize ?? '',
        })),
    };
}
function valueOf(draft) {
    return {
        schemaVersion: 2,
        enabled: draft.enabled,
        matchCase: draft.matchCase,
        rules: draft.rules.map(rule => ({
            id: rule.id,
            enabled: rule.enabled,
            keywords: rule.keywords.split(/[,，]/).map(entry => entry.trim()).filter(Boolean),
            target: {
                provider: rule.provider.trim(),
                model: rule.model.trim(),
                ...(rule.reasoningEffort.length === 0 ? {} : { reasoningEffort: rule.reasoningEffort }),
            },
            ...(rule.fallbackProvider.trim().length > 0 && rule.fallbackModel.trim().length > 0
                ? { fallback: {
                        provider: rule.fallbackProvider.trim(),
                        model: rule.fallbackModel.trim(),
                        ...(rule.fallbackEffort.length === 0 ? {} : { reasoningEffort: rule.fallbackEffort }),
                    } }
                : {}),
        })).filter(rule => rule.keywords.length > 0 && rule.target.provider.length > 0 && rule.target.model.length > 0),
        agentSwitch: {
            enabled: draft.agentEnabled,
            allow: draft.allow.map(entry => ({
                provider: entry.provider.trim(),
                model: entry.model.trim(),
                ...(entry.reasoningEffort.length === 0 ? {} : { reasoningEffort: entry.reasoningEffort }),
            })).filter(entry => entry.provider.length > 0 && entry.model.length > 0),
        },
        mediaProviders: draft.media.map(entry => ({
            id: entry.id.trim(),
            name: entry.name.trim(),
            capabilities: ['image_gen'],
            adapter: 'openai-images',
            baseUrl: entry.baseUrl.trim(),
            credential: entry.credential.trim(),
            models: entry.models.split(/\r?\n/).map(model => model.trim()).filter(Boolean),
            allowedResultHosts: entry.allowedHosts.split(/[,，]/).map(host => host.trim().toLowerCase()).filter(Boolean),
            ...(entry.defaultSize.trim().length === 0 ? {} : { defaultSize: entry.defaultSize.trim() }),
        })).filter(entry => entry.id.length > 0 && entry.name.length > 0 && entry.baseUrl.length > 0 && entry.models.length > 0),
    };
}
function Field({ label, children, hint }) {
    return (0, jsx_runtime_1.jsxs)("label", { className: "dmr-field", children: [(0, jsx_runtime_1.jsx)("span", { children: label }), children, hint === undefined ? null : (0, jsx_runtime_1.jsx)("small", { children: hint })] });
}
function Alert({ kind, children }) {
    return (0, jsx_runtime_1.jsx)("div", { className: `dmr-alert ${kind}`, role: kind === 'error' ? 'alert' : undefined, children: children });
}
function Toggle({ checked, onChange, label, hint, disabled }) {
    return ((0, jsx_runtime_1.jsxs)("label", { className: "dmr-toggle", "data-disabled": disabled === true || undefined, children: [(0, jsx_runtime_1.jsx)("input", { type: "checkbox", checked: checked, disabled: disabled, onChange: event => { onChange(event.target.checked); } }), (0, jsx_runtime_1.jsx)("span", { className: "dmr-toggle-track", "aria-hidden": "true", children: (0, jsx_runtime_1.jsx)("span", { className: "dmr-toggle-thumb" }) }), label === undefined ? null : ((0, jsx_runtime_1.jsxs)("span", { className: "dmr-toggle-label", children: [label, hint === undefined ? null : (0, jsx_runtime_1.jsx)("small", { children: hint })] }))] }));
}
function SectionCard({ icon, title, hint, action, children }) {
    return ((0, jsx_runtime_1.jsxs)("section", { className: "dmr-card", children: [(0, jsx_runtime_1.jsxs)("div", { className: "dmr-card-head", children: [(0, jsx_runtime_1.jsx)("span", { className: "dmr-card-icon", children: icon }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-card-headtext", children: [(0, jsx_runtime_1.jsx)("h3", { children: title }), hint === undefined ? null : (0, jsx_runtime_1.jsx)("p", { children: hint })] }), action === undefined ? null : (0, jsx_runtime_1.jsx)("div", { className: "dmr-card-action", children: action })] }), (0, jsx_runtime_1.jsx)("div", { className: "dmr-card-body", children: children })] }));
}
function modelIdsOf(group) {
    return group === undefined ? [] : group.models.map(model => model.id);
}
function effortsOf(group, model) {
    const entry = group?.models.find(candidate => candidate.id === model);
    return entry?.reasoning?.efforts.map(effort => effort.id) ?? [];
}
/* ----------------------------------------------------------------- icons */
function RouteIcon() {
    return ((0, jsx_runtime_1.jsxs)("svg", { viewBox: "0 0 16 16", width: "16", height: "16", "aria-hidden": "true", fill: "none", stroke: "currentColor", strokeWidth: "1.35", strokeLinecap: "round", strokeLinejoin: "round", children: [(0, jsx_runtime_1.jsx)("circle", { cx: "4", cy: "4", r: "2.2" }), (0, jsx_runtime_1.jsx)("circle", { cx: "12", cy: "12", r: "2.2" }), (0, jsx_runtime_1.jsx)("path", { d: "M4 6.5V9a2.5 2.5 0 0 0 2.5 2.5H12" })] }));
}
function ImageIcon() {
    return ((0, jsx_runtime_1.jsxs)("svg", { viewBox: "0 0 16 16", width: "16", height: "16", "aria-hidden": "true", fill: "none", stroke: "currentColor", strokeWidth: "1.35", strokeLinecap: "round", strokeLinejoin: "round", children: [(0, jsx_runtime_1.jsx)("rect", { x: "2", y: "3", width: "12", height: "10", rx: "1.5" }), (0, jsx_runtime_1.jsx)("circle", { cx: "6", cy: "7", r: "1.3" }), (0, jsx_runtime_1.jsx)("path", { d: "m3.5 11.5 3.2-3 2.3 2.1 1.6-1.4 1.9 1.7" })] }));
}
function ChipIcon() {
    return ((0, jsx_runtime_1.jsxs)("svg", { viewBox: "0 0 16 16", width: "16", height: "16", "aria-hidden": "true", fill: "none", stroke: "currentColor", strokeWidth: "1.35", strokeLinecap: "round", strokeLinejoin: "round", children: [(0, jsx_runtime_1.jsx)("rect", { x: "3.5", y: "3.5", width: "9", height: "9", rx: "1.6" }), (0, jsx_runtime_1.jsx)("rect", { x: "6.2", y: "6.2", width: "3.6", height: "3.6", rx: "0.8" }), (0, jsx_runtime_1.jsx)("path", { d: "M6 3.5V2M10 3.5V2M6 14v-1.5M10 14v-1.5M3.5 6H2M3.5 10H2M14 6h-1.5M14 10h-1.5" })] }));
}
function SlidersIcon() {
    return ((0, jsx_runtime_1.jsxs)("svg", { viewBox: "0 0 16 16", width: "16", height: "16", "aria-hidden": "true", fill: "none", stroke: "currentColor", strokeWidth: "1.35", strokeLinecap: "round", strokeLinejoin: "round", children: [(0, jsx_runtime_1.jsx)("path", { d: "M2 4.5h12M2 11.5h12" }), (0, jsx_runtime_1.jsx)("circle", { cx: "6", cy: "4.5", r: "1.8" }), (0, jsx_runtime_1.jsx)("circle", { cx: "10.5", cy: "11.5", r: "1.8" })] }));
}
function FlowIcon() {
    return ((0, jsx_runtime_1.jsxs)("svg", { viewBox: "0 0 16 16", width: "16", height: "16", "aria-hidden": "true", fill: "none", stroke: "currentColor", strokeWidth: "1.35", strokeLinecap: "round", strokeLinejoin: "round", children: [(0, jsx_runtime_1.jsx)("path", { d: "M2 4.5h7M2 8h4M2 11.5h8" }), (0, jsx_runtime_1.jsx)("circle", { cx: "11.5", cy: "4.5", r: "1.7" }), (0, jsx_runtime_1.jsx)("circle", { cx: "9", cy: "8", r: "1.7" }), (0, jsx_runtime_1.jsx)("circle", { cx: "13", cy: "11.5", r: "1.7" })] }));
}
function SwitchIcon() {
    return ((0, jsx_runtime_1.jsxs)("svg", { viewBox: "0 0 16 16", width: "16", height: "16", "aria-hidden": "true", fill: "none", stroke: "currentColor", strokeWidth: "1.35", strokeLinecap: "round", strokeLinejoin: "round", children: [(0, jsx_runtime_1.jsx)("path", { d: "M2.5 5h9.2M11.7 3.2 13.5 5l-1.8 1.8" }), (0, jsx_runtime_1.jsx)("path", { d: "M13.5 11H4.3M4.3 9.2 2.5 11l1.8 1.8" })] }));
}
function GaugeIcon() {
    return ((0, jsx_runtime_1.jsxs)("svg", { viewBox: "0 0 16 16", width: "14", height: "14", "aria-hidden": "true", fill: "none", stroke: "currentColor", strokeWidth: "1.4", strokeLinecap: "round", strokeLinejoin: "round", children: [(0, jsx_runtime_1.jsx)("path", { d: "M3 11.5a5 5 0 0 1 10 0" }), (0, jsx_runtime_1.jsx)("path", { d: "M8 11.5 10.3 8" })] }));
}
function ArrowIcon() {
    return ((0, jsx_runtime_1.jsx)("svg", { viewBox: "0 0 16 16", width: "14", height: "14", "aria-hidden": "true", fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round", children: (0, jsx_runtime_1.jsx)("path", { d: "M2 8h11M9.5 4.5 13 8l-3.5 3.5" }) }));
}
function WarningIcon() {
    return ((0, jsx_runtime_1.jsxs)("svg", { viewBox: "0 0 16 16", width: "16", height: "16", "aria-hidden": "true", fill: "none", stroke: "currentColor", strokeWidth: "1.35", strokeLinecap: "round", strokeLinejoin: "round", children: [(0, jsx_runtime_1.jsx)("path", { d: "M8 2.2 14.5 13H1.5Z" }), (0, jsx_runtime_1.jsx)("path", { d: "M8 6.4v3.2M8 11.4v.2" })] }));
}
/* ------------------------------------------------------------ tool cards */
function ToolShell({ block, title, summary, icon, children, t, }) {
    const [open, setOpen] = (0, react_1.useState)(true);
    const failed = 'kind' in block && block.isError;
    const expandable = children !== undefined && children !== null;
    return ((0, jsx_runtime_1.jsxs)("section", { className: "dmr-tool", "data-state": !('kind' in block) ? 'running' : failed ? 'error' : 'success', children: [(0, jsx_runtime_1.jsxs)("button", { type: "button", className: "dmr-tool-head", onClick: () => { if (expandable)
                    setOpen(value => !value); }, "aria-expanded": expandable ? open : undefined, children: [(0, jsx_runtime_1.jsx)("span", { className: "dmr-tool-icon", children: icon }), (0, jsx_runtime_1.jsx)("span", { className: "dmr-tool-title", children: title }), summary !== undefined && summary.length > 0 ? (0, jsx_runtime_1.jsx)("span", { className: "dmr-tool-sep", "aria-hidden": "true", children: "\u00B7" }) : null, summary !== undefined ? (0, jsx_runtime_1.jsx)("span", { className: "dmr-tool-summary", children: summary }) : null, failed ? (0, jsx_runtime_1.jsx)("span", { className: "dmr-tool-status", children: textOfContent(block).split('\n')[0] || t('error') }) : null, expandable ? (0, jsx_runtime_1.jsx)("span", { className: "dmr-chevron", "data-open": open || undefined, children: "\u2304" }) : null] }), expandable && open ? (0, jsx_runtime_1.jsx)("div", { className: "dmr-tool-body", children: children }) : null] }));
}
function ModelRouteView({ block, t = key => en[key] }) {
    const value = decodeResult(block);
    const applied = isRecord(value?.applied) ? value.applied : undefined;
    const target = applied === undefined ? '' : `${String(applied.provider)}/${String(applied.model)}${applied.reasoningEffort === undefined ? '' : ` (${String(applied.reasoningEffort)})`}`;
    return ((0, jsx_runtime_1.jsx)(ToolShell, { block: block, title: t('modelRoute'), summary: target, icon: (0, jsx_runtime_1.jsx)(RouteIcon, {}), t: t, children: applied !== undefined ? (0, jsx_runtime_1.jsx)("p", { className: "dmr-muted", children: t('switchNote') }) : null }));
}
function ImageGenView({ block, openFile, t = key => en[key] }) {
    const value = decodeResult(block);
    const artifact = artifactFrom(value?.artifact);
    const prompt = typeof value?.prompt === 'string' ? value.prompt : undefined;
    const provider = typeof value?.provider === 'string' ? value.provider : undefined;
    const model = typeof value?.model === 'string' ? value.model : undefined;
    const summary = artifact === undefined ? undefined : `${artifact.filename} · ${provider ?? ''}/${model ?? ''}`;
    const previewUrl = artifact === undefined ? undefined : `${ARTIFACTS_ROUTE}?path=${encodeURIComponent(artifact.path)}`;
    return ((0, jsx_runtime_1.jsx)(ToolShell, { block: block, title: "Image Gen", summary: summary, icon: (0, jsx_runtime_1.jsx)(ImageIcon, {}), t: t, children: (0, jsx_runtime_1.jsxs)("div", { className: "dmr-stack", children: [artifact !== undefined
                    ? (0, jsx_runtime_1.jsxs)("article", { className: "dmr-artifact", children: [(0, jsx_runtime_1.jsx)("img", { className: "dmr-preview", src: previewUrl, alt: artifact.description, loading: "lazy" }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-artifact-meta", children: [(0, jsx_runtime_1.jsxs)("div", { children: [(0, jsx_runtime_1.jsx)("strong", { children: artifact.filename }), (0, jsx_runtime_1.jsx)("span", { children: artifact.description }), (0, jsx_runtime_1.jsxs)("small", { children: [artifact.mimeType, " \u00B7 ", formatBytes(artifact.bytes)] })] }), (0, jsx_runtime_1.jsx)("div", { className: "dmr-actions", children: (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Button, { size: "sm", variant: "outline", onClick: () => { openFile(artifact.path); }, children: t('openFile') }) })] })] })
                    : null, prompt !== undefined ? (0, jsx_runtime_1.jsxs)("p", { className: "dmr-muted", children: [t('imagePrompt'), ": ", prompt] }) : null] }) }));
}
function ProviderSelect({ value, providers, onChange }) {
    const active = providers.filter(provider => provider.active);
    const dormant = providers.filter(provider => !provider.active);
    return ((0, jsx_runtime_1.jsxs)("select", { value: value, onChange: event => { onChange(event.target.value); }, children: [(0, jsx_runtime_1.jsx)("option", { value: "", children: "\u2014" }), (0, jsx_runtime_1.jsx)("optgroup", { label: "active", children: active.map(provider => (0, jsx_runtime_1.jsx)("option", { value: provider.provider, children: provider.provider }, provider.provider)) }), dormant.length > 0 ? (0, jsx_runtime_1.jsx)("optgroup", { label: "dormant", children: dormant.map(provider => (0, jsx_runtime_1.jsx)("option", { value: provider.provider, children: provider.provider }, provider.provider)) }) : null] }));
}
function EffortSelect({ value, efforts, onChange }) {
    return ((0, jsx_runtime_1.jsxs)("select", { value: value, onChange: event => { onChange(event.target.value); }, children: [(0, jsx_runtime_1.jsx)("option", { value: "", children: "\u2014" }), efforts.map(effort => (0, jsx_runtime_1.jsx)("option", { value: effort, children: effort }, effort))] }));
}
function SettingsSection({ controller, t }) {
    if (controller === undefined || t === undefined)
        return null;
    return (0, jsx_runtime_1.jsx)(LoadedSettings, { controller: controller, t: t });
}
function LoadedSettings({ controller, t }) {
    const state = (0, react_1.useSyncExternalStore)(controller.subscribe, controller.snapshot, controller.snapshot);
    const snapshot = state.snapshot;
    const [draft, setDraft] = (0, react_1.useState)(undefined);
    const [draftError, setDraftError] = (0, react_1.useState)(undefined);
    (0, react_1.useEffect)(() => { if (state.status === 'idle')
        void controller.load(); }, [controller, state.status]);
    (0, react_1.useEffect)(() => {
        if (snapshot !== undefined)
            setDraft(draftOf(snapshot.settings.value));
    }, [snapshot]);
    const providers = state.catalog?.providers ?? [];
    const groups = state.catalog?.groups ?? [];
    const failures = (0, react_1.useMemo)(() => new Map((state.catalog?.failures ?? []).map(failure => [failure.id, failure])), [state.catalog]);
    const groupOf = (provider) => groups.find(group => group.id === provider);
    if (state.status === 'idle' || (state.status === 'loading' && snapshot === undefined)) {
        return (0, jsx_runtime_1.jsx)("div", { className: "dmr-settings", children: (0, jsx_runtime_1.jsx)("div", { className: "dmr-loading", children: t('testing') }) });
    }
    if (snapshot === undefined || draft === undefined) {
        return (0, jsx_runtime_1.jsxs)("div", { className: "dmr-settings", children: [(0, jsx_runtime_1.jsx)(Alert, { kind: "error", children: state.error ?? t('invalid') }), (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Button, { variant: "outline", onClick: () => { void controller.load(); }, children: t('reload') })] });
    }
    const update = (key, value) => setDraft(current => current === undefined ? current : { ...current, [key]: value });
    const updateRule = (index, patch) => {
        setDraft(current => current === undefined ? current : {
            ...current,
            rules: current.rules.map((rule, i) => i === index ? { ...rule, ...patch } : rule),
        });
    };
    const updateAllow = (index, patch) => {
        setDraft(current => current === undefined ? current : {
            ...current,
            allow: current.allow.map((entry, i) => i === index ? { ...entry, ...patch } : entry),
        });
    };
    const updateMedia = (index, patch) => {
        setDraft(current => current === undefined ? current : {
            ...current,
            media: current.media.map((entry, i) => i === index ? { ...entry, ...patch } : entry),
        });
    };
    const save = () => {
        try {
            setDraftError(undefined);
            void controller.save(valueOf(draft), snapshot.settings.revision);
        }
        catch (error) {
            setDraftError(error instanceof Error ? error.message : String(error));
        }
    };
    const busy = state.action !== undefined;
    const effective = snapshot.effective;
    const effectiveText = effective?.selection === undefined
        ? effective === undefined ? t('noSession') : t('defaultSource')
        : `${effective.selection.provider}/${effective.selection.model}${effective.selection.reasoningEffort === undefined ? '' : ` (${effective.selection.reasoningEffort})`} · ${effective.source === 'session' ? t('sessionSource') : t('defaultSource')}`;
    const defaultText = snapshot.defaultModel?.selection === undefined
        ? t('defaultSource')
        : `${snapshot.defaultModel.selection.provider}/${snapshot.defaultModel.selection.model}${snapshot.defaultModel.selection.reasoningEffort === undefined ? '' : ` (${snapshot.defaultModel.selection.reasoningEffort})`}`;
    return ((0, jsx_runtime_1.jsxs)("div", { className: "dmr-settings", children: [(0, jsx_runtime_1.jsxs)("header", { className: "dmr-hero", children: [(0, jsx_runtime_1.jsxs)("div", { className: "dmr-hero-main", children: [(0, jsx_runtime_1.jsx)("span", { className: "dmr-kicker", children: "DSH native plugin \u00B7 thin router" }), (0, jsx_runtime_1.jsx)("h2", { children: t('settingsTitle') }), (0, jsx_runtime_1.jsx)("p", { children: t('settingsIntro') })] }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-release", children: [(0, jsx_runtime_1.jsxs)("span", { className: "dmr-release-item", children: [t('pluginVersion'), " ", (0, jsx_runtime_1.jsx)("strong", { children: snapshot.release.pluginVersion })] }), (0, jsx_runtime_1.jsxs)("span", { className: "dmr-release-item", children: [t('featureModelRoute'), " ", (0, jsx_runtime_1.jsx)("strong", { "data-state": snapshot.features.modelRouteRegistered ? 'on' : 'off', children: snapshot.features.modelRouteRegistered ? t('on') : t('off') })] }), (0, jsx_runtime_1.jsxs)("span", { className: "dmr-release-item", children: [t('featureImageGen'), " ", (0, jsx_runtime_1.jsx)("strong", { "data-state": snapshot.features.imageGenRegistered ? 'on' : 'off', children: snapshot.features.imageGenRegistered ? t('on') : t('off') })] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-hero-stats", children: [(0, jsx_runtime_1.jsxs)("div", { className: "dmr-stat", "data-state": draft.enabled ? 'on' : 'off', children: [(0, jsx_runtime_1.jsx)("span", { className: "dmr-stat-label", children: t('statusRouter') }), (0, jsx_runtime_1.jsx)("span", { className: "dmr-stat-value", children: draft.enabled ? t('on') : t('off') })] }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-stat", children: [(0, jsx_runtime_1.jsx)("span", { className: "dmr-stat-label", children: t('rules') }), (0, jsx_runtime_1.jsx)("span", { className: "dmr-stat-value", children: draft.rules.length })] }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-stat", children: [(0, jsx_runtime_1.jsx)("span", { className: "dmr-stat-label", children: t('allowlist') }), (0, jsx_runtime_1.jsx)("span", { className: "dmr-stat-value", children: draft.allow.length })] }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-stat", children: [(0, jsx_runtime_1.jsx)("span", { className: "dmr-stat-label", children: t('media') }), (0, jsx_runtime_1.jsx)("span", { className: "dmr-stat-value", children: draft.media.length })] })] }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-hero-route", children: [(0, jsx_runtime_1.jsx)(GaugeIcon, {}), (0, jsx_runtime_1.jsx)("span", { className: "dmr-hero-route-label", children: t('effective') }), (0, jsx_runtime_1.jsx)("code", { children: effectiveText })] })] }), (0, jsx_runtime_1.jsxs)(Alert, { kind: "notice", children: [(0, jsx_runtime_1.jsx)("strong", { children: t('providersNote') }), (0, jsx_runtime_1.jsx)("span", { children: t('providersNoteDetail') })] }), !snapshot.writable ? (0, jsx_runtime_1.jsx)(Alert, { kind: "warning", children: t('readOnly') }) : null, draftError === undefined ? null : (0, jsx_runtime_1.jsx)(Alert, { kind: "error", children: draftError }), state.error === undefined ? null : (0, jsx_runtime_1.jsx)(Alert, { kind: "error", children: state.error }), state.message === 'saved' ? (0, jsx_runtime_1.jsx)(Alert, { kind: "success", children: t('saved') }) : null, state.message === 'applied' ? (0, jsx_runtime_1.jsx)(Alert, { kind: "success", children: t('applied') }) : null, (0, jsx_runtime_1.jsx)(SectionCard, { icon: (0, jsx_runtime_1.jsx)(ChipIcon, {}), title: t('defaultModel'), hint: t('defaultModelHint'), children: (0, jsx_runtime_1.jsxs)("div", { className: "dmr-effective", children: [(0, jsx_runtime_1.jsx)("code", { children: defaultText }), (0, jsx_runtime_1.jsxs)("span", { className: "dmr-muted", children: ["\u2192 ", t('goModels')] })] }) }), (0, jsx_runtime_1.jsxs)(SectionCard, { icon: (0, jsx_runtime_1.jsx)(SlidersIcon, {}), title: t('masterSwitch'), hint: t('masterHint'), children: [(0, jsx_runtime_1.jsx)("div", { className: "dmr-card-row", children: (0, jsx_runtime_1.jsx)(Toggle, { checked: draft.enabled, onChange: next => { update('enabled', next); }, label: t('enabled') }) }), (0, jsx_runtime_1.jsx)("div", { className: "dmr-card-row", children: (0, jsx_runtime_1.jsx)(Toggle, { checked: draft.matchCase, onChange: next => { update('matchCase', next); }, label: t('matchCase') }) })] }), (0, jsx_runtime_1.jsxs)(SectionCard, { icon: (0, jsx_runtime_1.jsx)(FlowIcon, {}), title: t('rules'), hint: t('rulesHint'), action: (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Button, { size: "sm", variant: "outline", onClick: () => { update('rules', [...draft.rules, emptyRule(draft.rules.length)]); }, children: t('addRule') }), children: [draft.rules.map((rule, index) => {
                        const providerRow = providers.find(provider => provider.provider === rule.provider);
                        const dormant = providerRow !== undefined && !providerRow.active;
                        const failure = rule.provider.length > 0 ? failures.get(rule.provider) : undefined;
                        const efforts = effortsOf(groupOf(rule.provider), rule.model);
                        return ((0, jsx_runtime_1.jsxs)("article", { className: "dmr-rule", "data-state": rule.enabled ? 'on' : 'off', children: [(0, jsx_runtime_1.jsxs)("div", { className: "dmr-rule-top", children: [(0, jsx_runtime_1.jsx)("span", { className: "dmr-rule-index", children: index + 1 }), (0, jsx_runtime_1.jsx)(Toggle, { checked: rule.enabled, onChange: next => { updateRule(index, { enabled: next }); } }), dormant ? (0, jsx_runtime_1.jsx)("span", { className: "dmr-badge error", children: t('dormantGroup') }) : null, failure !== undefined ? (0, jsx_runtime_1.jsx)("span", { className: "dmr-badge error", children: t('catalogFailure') }) : null, (0, jsx_runtime_1.jsx)("span", { className: "dmr-rule-spacer" }), (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Button, { size: "sm", variant: "ghost", disabled: busy || rule.provider.trim().length === 0 || rule.model.trim().length === 0, onClick: () => {
                                                void controller.applyToSession({
                                                    provider: rule.provider.trim(),
                                                    model: rule.model.trim(),
                                                    ...(rule.reasoningEffort.length === 0 ? {} : { reasoningEffort: rule.reasoningEffort }),
                                                });
                                            }, children: t('applyToSession') }), (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Button, { size: "sm", variant: "ghost", className: "dmr-btn-danger", onClick: () => { update('rules', draft.rules.filter((_, i) => i !== index)); }, children: t('remove') })] }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-rule-flow", children: [(0, jsx_runtime_1.jsx)("div", { className: "dmr-rule-kw", children: (0, jsx_runtime_1.jsx)(Field, { label: t('keywords'), hint: t('keywordsHint'), children: (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Input, { value: rule.keywords, placeholder: t('keywordsPlaceholder'), onChange: event => { updateRule(index, { keywords: event.target.value }); } }) }) }), (0, jsx_runtime_1.jsx)("div", { className: "dmr-rule-arrow", "aria-hidden": "true", children: (0, jsx_runtime_1.jsx)(ArrowIcon, {}) }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-rule-targets", children: [(0, jsx_runtime_1.jsx)(Field, { label: t('targetProvider'), children: (0, jsx_runtime_1.jsx)(ProviderSelect, { value: rule.provider, providers: providers, onChange: provider => { updateRule(index, { provider, model: '', reasoningEffort: '' }); } }) }), (0, jsx_runtime_1.jsxs)(Field, { label: t('targetModel'), children: [(0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Input, { value: rule.model, list: `dmr-models-${rule.id}`, onChange: event => { updateRule(index, { model: event.target.value, reasoningEffort: '' }); } }), (0, jsx_runtime_1.jsx)("datalist", { id: `dmr-models-${rule.id}`, children: modelIdsOf(groupOf(rule.provider)).map(model => (0, jsx_runtime_1.jsx)("option", { value: model }, model)) })] }), (0, jsx_runtime_1.jsx)(Field, { label: t('targetEffort'), hint: t('targetEffortHint'), children: (0, jsx_runtime_1.jsx)(EffortSelect, { value: rule.reasoningEffort, efforts: efforts, onChange: effort => { updateRule(index, { reasoningEffort: effort }); } }) })] }), (0, jsx_runtime_1.jsx)("div", { className: "dmr-rule-arrow", "aria-hidden": "true", children: (0, jsx_runtime_1.jsx)(ArrowIcon, {}) }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-rule-targets", children: [(0, jsx_runtime_1.jsx)(Field, { label: t('fallbackProvider'), hint: t('fallbackHint'), children: (0, jsx_runtime_1.jsx)(ProviderSelect, { value: rule.fallbackProvider, providers: providers, onChange: provider => { updateRule(index, { fallbackProvider: provider, fallbackModel: '', fallbackEffort: '' }); } }) }), (0, jsx_runtime_1.jsxs)(Field, { label: t('fallbackModel'), children: [(0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Input, { value: rule.fallbackModel, list: `dmr-fallback-models-${rule.id}`, onChange: event => { updateRule(index, { fallbackModel: event.target.value, fallbackEffort: '' }); } }), (0, jsx_runtime_1.jsx)("datalist", { id: `dmr-fallback-models-${rule.id}`, children: modelIdsOf(groupOf(rule.fallbackProvider)).map(model => (0, jsx_runtime_1.jsx)("option", { value: model }, model)) })] }), (0, jsx_runtime_1.jsx)(Field, { label: t('fallbackEffort'), children: (0, jsx_runtime_1.jsx)(EffortSelect, { value: rule.fallbackEffort, efforts: effortsOf(groupOf(rule.fallbackProvider), rule.fallbackModel), onChange: effort => { updateRule(index, { fallbackEffort: effort }); } }) })] })] })] }, rule.id));
                    }), draft.rules.length === 0 ? (0, jsx_runtime_1.jsx)("div", { className: "dmr-empty", children: t('rulesEmpty') }) : null] }), (0, jsx_runtime_1.jsxs)(SectionCard, { icon: (0, jsx_runtime_1.jsx)(SwitchIcon, {}), title: t('agentSwitch'), hint: t('agentSwitchHint'), children: [(0, jsx_runtime_1.jsx)("div", { className: "dmr-card-row", children: (0, jsx_runtime_1.jsx)(Toggle, { checked: draft.agentEnabled, onChange: next => { update('agentEnabled', next); }, label: t('enabled') }) }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-subhead", children: [(0, jsx_runtime_1.jsxs)("div", { className: "dmr-subhead-text", children: [(0, jsx_runtime_1.jsx)("h4", { children: t('allowlist') }), (0, jsx_runtime_1.jsx)("p", { children: t('allowlistHint') })] }), (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Button, { size: "sm", variant: "outline", onClick: () => { update('allow', [...draft.allow, { provider: '', model: '', reasoningEffort: '' }]); }, children: t('addAllow') })] }), draft.allow.map((entry, index) => ((0, jsx_runtime_1.jsxs)("article", { className: "dmr-allow", children: [(0, jsx_runtime_1.jsxs)("div", { className: "dmr-rule-top", children: [(0, jsx_runtime_1.jsx)("span", { className: "dmr-rule-index", children: index + 1 }), (0, jsx_runtime_1.jsx)("span", { className: "dmr-rule-spacer" }), (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Button, { size: "sm", variant: "ghost", className: "dmr-btn-danger", onClick: () => { update('allow', draft.allow.filter((_, i) => i !== index)); }, children: t('remove') })] }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-form-grid-3", children: [(0, jsx_runtime_1.jsx)(Field, { label: t('targetProvider'), children: (0, jsx_runtime_1.jsx)(ProviderSelect, { value: entry.provider, providers: providers, onChange: provider => { updateAllow(index, { provider, model: '', reasoningEffort: '' }); } }) }), (0, jsx_runtime_1.jsxs)(Field, { label: t('targetModel'), children: [(0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Input, { value: entry.model, list: `dmr-allow-${index}`, onChange: event => { updateAllow(index, { model: event.target.value, reasoningEffort: '' }); } }), (0, jsx_runtime_1.jsx)("datalist", { id: `dmr-allow-${index}`, children: modelIdsOf(groupOf(entry.provider)).map(model => (0, jsx_runtime_1.jsx)("option", { value: model }, model)) })] }), (0, jsx_runtime_1.jsx)(Field, { label: t('targetEffort'), children: (0, jsx_runtime_1.jsx)(EffortSelect, { value: entry.reasoningEffort, efforts: effortsOf(groupOf(entry.provider), entry.model), onChange: effort => { updateAllow(index, { reasoningEffort: effort }); } }) })] })] }, `allow-${index}`))), draft.allow.length === 0 ? (0, jsx_runtime_1.jsx)("div", { className: "dmr-empty", children: t('allowEmpty') }) : null] }), (0, jsx_runtime_1.jsxs)(SectionCard, { icon: (0, jsx_runtime_1.jsx)(ImageIcon, {}), title: t('media'), hint: t('mediaHint'), action: (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Button, { size: "sm", variant: "outline", onClick: () => { update('media', [...draft.media, emptyMedia()]); }, children: t('addMedia') }), children: [draft.media.map((entry, index) => {
                        const stored = snapshot.media.providers.find(provider => provider.id === entry.id);
                        const status = entry.credential.trim().length === 0 ? undefined : snapshot.media.credentialStatus[entry.credential.trim()];
                        const testKey = `media-${index}`;
                        const testResult = state.testResult?.key === testKey ? state.testResult.result : undefined;
                        const testError = state.testError?.key === testKey ? state.testError.message : undefined;
                        return ((0, jsx_runtime_1.jsxs)("article", { className: "dmr-channel", children: [(0, jsx_runtime_1.jsxs)("div", { className: "dmr-channel-top", children: [(0, jsx_runtime_1.jsx)("span", { className: "dmr-channel-name", children: entry.name.length > 0 ? entry.name : `#${index + 1}` }), (0, jsx_runtime_1.jsxs)("span", { className: "dmr-badge ok", children: [t('beta'), " \u00B7 image_gen"] }), (0, jsx_runtime_1.jsx)("span", { className: "dmr-rule-spacer" }), (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Button, { size: "sm", variant: "ghost", className: "dmr-btn-danger", onClick: () => { update('media', draft.media.filter((_, i) => i !== index)); }, children: t('remove') })] }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-form-grid", children: [(0, jsx_runtime_1.jsx)(Field, { label: t('mediaName'), children: (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Input, { value: entry.name, onChange: event => { updateMedia(index, { name: event.target.value }); } }) }), (0, jsx_runtime_1.jsx)(Field, { label: t('mediaId'), children: (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Input, { value: entry.id, disabled: stored !== undefined, onChange: event => { updateMedia(index, { id: event.target.value }); } }) }), (0, jsx_runtime_1.jsx)(Field, { label: t('baseUrl'), children: (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Input, { value: entry.baseUrl, onChange: event => { updateMedia(index, { baseUrl: event.target.value }); } }) }), (0, jsx_runtime_1.jsx)(Field, { label: t('credential'), hint: `${t('credentialHint')}${status === undefined ? '' : ` · ${status.configured ? t('configured') : t('missing')}${status.source === undefined ? '' : ` (${t('source')}: ${status.source})`}`}`, children: (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Input, { value: entry.credential, placeholder: "IMAGE_PROVIDER_API_KEY", onChange: event => { updateMedia(index, { credential: event.target.value }); } }) }), (0, jsx_runtime_1.jsx)(Field, { label: t('models'), hint: t('modelsHint'), children: (0, jsx_runtime_1.jsx)("textarea", { rows: 3, value: entry.models, onChange: event => { updateMedia(index, { models: event.target.value }); } }) }), (0, jsx_runtime_1.jsx)(Field, { label: t('defaultSize'), hint: t('defaultSizeHint'), children: (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Input, { value: entry.defaultSize, placeholder: "1920x1920", onChange: event => { updateMedia(index, { defaultSize: event.target.value }); } }) }), (0, jsx_runtime_1.jsx)(Field, { label: t('allowedHosts'), hint: t('allowedHostsHint'), children: (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Input, { value: entry.allowedHosts, onChange: event => { updateMedia(index, { allowedHosts: event.target.value }); } }) })] }), (0, jsx_runtime_1.jsxs)("div", { className: "dmr-actions", children: [(0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Button, { size: "sm", variant: "primary", disabled: busy || entry.baseUrl.trim().length === 0, onClick: () => {
                                                void controller.testMedia(testKey, { baseUrl: entry.baseUrl.trim(), credential: entry.credential.trim(), adapter: 'openai-images' });
                                            }, children: state.action === 'test' ? t('testing') : t('testConnection') }), testResult !== undefined ? (0, jsx_runtime_1.jsxs)("span", { className: "dmr-badge ok", children: [t('testOk'), " \u00B7 ", testResult.count, " \u00B7 ", testResult.latencyMs, "ms"] }) : null, testError !== undefined ? (0, jsx_runtime_1.jsxs)("span", { className: "dmr-badge error", children: [t('testFailed'), ": ", testError] }) : null] })] }, `media-${index}`));
                    }), draft.media.length === 0 ? (0, jsx_runtime_1.jsx)("div", { className: "dmr-empty", children: t('mediaEmpty') }) : null, (0, jsx_runtime_1.jsxs)("div", { className: "dmr-muted dmr-note", children: [(0, jsx_runtime_1.jsx)("strong", { children: t('notImplemented') }), " \u2014 ", t('notImplementedHint')] })] }), snapshot.migrationWarnings.length > 0 ? ((0, jsx_runtime_1.jsx)(SectionCard, { icon: (0, jsx_runtime_1.jsx)(WarningIcon, {}), title: t('migration'), hint: t('migrationHint'), children: (0, jsx_runtime_1.jsx)("div", { className: "dmr-stack", children: snapshot.migrationWarnings.map((warning, index) => ((0, jsx_runtime_1.jsxs)("div", { className: "dmr-alert warning", children: [(0, jsx_runtime_1.jsx)("code", { children: warning.code }), (0, jsx_runtime_1.jsxs)("span", { children: [warning.path, ": ", warning.message] })] }, `w-${index}`))) }) })) : null, (0, jsx_runtime_1.jsxs)("div", { className: "dmr-savebar", children: [(0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Button, { variant: "primary", disabled: !snapshot.writable || busy, onClick: save, children: state.action === 'save' ? t('saving') : snapshot.migrationWarnings.length > 0 ? t('confirmSave') : t('save') }), (0, jsx_runtime_1.jsx)(dsh_client_ui_primitives_1.Button, { variant: "outline", disabled: busy, onClick: () => { void controller.load(); }, children: t('reload') })] })] }));
}
const CSS = `
/* ---------------------------------------------------------------- base */
.dmr-settings{display:grid;gap:16px;max-width:960px;padding:8px 2px 40px;color:var(--dsw-alias-fg-primary,#26231f)}
.dmr-muted{margin:0;color:var(--dsw-alias-fg-muted,#77736d);font-size:12px;line-height:1.55}
.dmr-stack{display:grid;gap:10px}
.dmr-loading{padding:26px;border-radius:14px;background:var(--dsw-alias-bg-layer-2,#f6f4f0);font-size:12px;color:var(--dsw-alias-fg-muted,#77736d)}
.dmr-empty{border:1.5px dashed var(--dsw-alias-border-subtle,#d8d4ca);border-radius:12px;padding:18px 14px;text-align:center;font-size:12px;color:var(--dsw-alias-fg-muted,#8a857c);line-height:1.5}
.dmr-note{padding:12px 14px;border-radius:12px;background:var(--dsw-alias-bg-layer-2,#f6f4f0);border:1px solid var(--dsw-alias-border-subtle,#e5e2db)}

/* ----------------------------------------------------------------- hero */
.dmr-hero{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:14px 18px;padding:22px 22px 16px;border:1px solid var(--dsw-alias-border-subtle,#e5e2db);border-radius:18px;background:
  linear-gradient(135deg,rgba(107,92,231,.08),transparent 52%),
  var(--dsw-alias-bg-layer-1,#fff);
  box-shadow:0 1px 2px rgba(20,16,8,.03)}
.dmr-hero-main h2{font-size:24px;letter-spacing:-.02em;margin:4px 0 6px;line-height:1.2}
.dmr-hero-main p{margin:0;max-width:620px;font-size:13px;line-height:1.6;color:var(--dsw-alias-fg-muted,#77736d)}
.dmr-kicker{font-size:10px;text-transform:uppercase;letter-spacing:.12em;color:#6b5ce7;font-weight:700}
.dmr-release{display:grid;gap:6px;min-width:196px;padding:12px 14px;border-radius:12px;background:var(--dsw-alias-bg-layer-2,#f6f4f0);border:1px solid var(--dsw-alias-border-subtle,#e5e2db);font-size:11px;color:var(--dsw-alias-fg-muted,#77736d)}
.dmr-release-item{display:flex;justify-content:space-between;gap:14px}
.dmr-release-item strong{color:var(--dsw-alias-fg-primary,#26231f);font-weight:650}
.dmr-release-item strong[data-state=on]{color:#267d52}
.dmr-release-item strong[data-state=off]{color:#aa3939}
.dmr-hero-stats{grid-column:1/-1;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.dmr-stat{display:grid;gap:3px;padding:11px 13px;border-radius:12px;background:var(--dsw-alias-bg-layer-2,#f6f4f0);border:1px solid var(--dsw-alias-border-subtle,#e5e2db)}
.dmr-stat-label{font-size:10.5px;letter-spacing:.03em;color:var(--dsw-alias-fg-muted,#77736d)}
.dmr-stat-value{font-size:17px;font-weight:700;letter-spacing:-.01em;color:var(--dsw-alias-fg-primary,#26231f)}
.dmr-stat[data-state=on] .dmr-stat-value{color:#267d52}
.dmr-stat[data-state=off] .dmr-stat-value{color:#aa3939}
.dmr-hero-route{grid-column:1/-1;display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding-top:2px}
.dmr-hero-route-label{font-size:11px;color:var(--dsw-alias-fg-muted,#77736d)}
.dmr-hero-route code{font-size:11.5px;color:#5b4dd6;background:rgba(107,92,231,.09);padding:3px 9px;border-radius:7px;font-weight:600}
.dmr-hero-route svg{color:#6b5ce7}

/* --------------------------------------------------------------- alerts */
.dmr-alert{display:flex;gap:10px;align-items:flex-start;padding:11px 13px;border-radius:12px;font-size:12.5px;line-height:1.55;border:1px solid transparent}
.dmr-alert.notice{background:rgba(79,107,216,.08);color:#4a5fd0;border-color:rgba(79,107,216,.22)}
.dmr-alert.warning{background:rgba(224,162,55,.11);color:#986818;border-color:rgba(224,162,55,.28)}
.dmr-alert.error{background:rgba(205,72,72,.09);color:#aa3939;border-color:rgba(205,72,72,.24)}
.dmr-alert.success{background:rgba(48,154,100,.09);color:#267d52;border-color:rgba(48,154,100,.24)}
.dmr-alert strong{font-weight:650;display:block;margin-bottom:1px}
.dmr-alert code{font-size:11px;background:rgba(0,0,0,.06);padding:1px 6px;border-radius:5px;flex:none}

/* ---------------------------------------------------------------- cards */
.dmr-card{display:grid;gap:14px;padding:18px;border:1px solid var(--dsw-alias-border-subtle,#e5e2db);border-radius:16px;background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:0 1px 2px rgba(20,16,8,.03)}
.dmr-card-head{display:flex;align-items:flex-start;gap:11px}
.dmr-card-icon{width:32px;height:32px;border-radius:10px;display:grid;place-items:center;color:#6b5ce7;background:rgba(107,92,231,.1);flex:none}
.dmr-card-headtext{min-width:0;flex:1}
.dmr-card-headtext h3{font-size:14.5px;margin:1px 0 0;letter-spacing:-.01em}
.dmr-card-headtext p{font-size:12px;line-height:1.55;color:var(--dsw-alias-fg-muted,#77736d);margin:4px 0 0;max-width:640px}
.dmr-card-action{margin-left:auto;flex:none;align-self:center}
.dmr-card-body{display:grid;gap:12px}
.dmr-card-row{display:flex;align-items:center}

/* -------------------------------------------------------------- toggle */
.dmr-toggle{display:inline-flex;align-items:center;gap:9px;cursor:pointer;user-select:none}
.dmr-toggle input{position:absolute;opacity:0;width:0;height:0}
.dmr-toggle-track{width:34px;height:20px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-fg-muted,#77736d) 30%,transparent);position:relative;transition:background .18s ease;flex:none}
.dmr-toggle-thumb{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:999px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.28);transition:transform .18s ease}
.dmr-toggle input:checked + .dmr-toggle-track{background:#6b5ce7}
.dmr-toggle input:checked + .dmr-toggle-track .dmr-toggle-thumb{transform:translateX(14px)}
.dmr-toggle input:focus-visible + .dmr-toggle-track{outline:2px solid rgba(107,92,231,.55);outline-offset:2px}
.dmr-toggle[data-disabled]{opacity:.55;cursor:not-allowed}
.dmr-toggle-label{display:grid;gap:1px;font-size:13px;line-height:1.35}
.dmr-toggle-label small{font-size:11px;color:var(--dsw-alias-fg-muted,#77736d)}

/* ---------------------------------------------------------- form fields */
.dmr-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 14px}
.dmr-form-grid-3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 14px}
.dmr-field{display:grid;gap:6px;align-content:start}
.dmr-field>span{font-size:11px;font-weight:600;letter-spacing:.01em;color:var(--dsw-alias-fg-muted,#77736d)}
.dmr-field small{font-size:11px;color:var(--dsw-alias-fg-muted,#9a958e);line-height:1.5}
.dmr-field input,.dmr-field select,.dmr-field textarea{width:100%;box-sizing:border-box;font:inherit;font-size:13px}

/* ---------------------------------------------------------- rule / allow */
.dmr-rule,.dmr-allow,.dmr-channel{border:1px solid var(--dsw-alias-border-subtle,#e8e5df);border-radius:14px;padding:14px;display:grid;gap:12px;background:var(--dsw-alias-bg-layer-2,#fbfaf8);transition:border-color .15s ease,box-shadow .15s ease}
.dmr-rule:hover,.dmr-allow:hover,.dmr-channel:hover{border-color:color-mix(in srgb,var(--dsw-alias-border-subtle,#e5e2db) 55%,#b9b0e8);box-shadow:0 4px 14px -8px rgba(40,32,120,.14)}
.dmr-rule[data-state=off]{opacity:.7}
.dmr-rule-top,.dmr-channel-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.dmr-rule-index{width:24px;height:24px;border-radius:8px;display:grid;place-items:center;background:rgba(107,92,231,.12);color:#5b4dd6;font-size:11.5px;font-weight:700;flex:none}
.dmr-rule-spacer{flex:1}
.dmr-rule-flow{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1.55fr);gap:12px;align-items:start}
.dmr-rule-arrow{align-self:center;width:28px;height:28px;border-radius:999px;display:grid;place-items:center;background:rgba(107,92,231,.1);color:#6b5ce7;flex:none}
.dmr-rule-targets{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px 14px}
.dmr-channel-name{font-size:13px;font-weight:650}
.dmr-channel-top .dmr-badge{margin-left:auto}

/* -------------------------------------------------------------- badges */
.dmr-badge{display:inline-flex;align-items:center;gap:6px;font-size:10.5px;padding:3px 9px;border-radius:999px;font-weight:650;white-space:nowrap}
.dmr-badge::before{content:"";width:6px;height:6px;border-radius:999px;background:currentColor;opacity:.75}
.dmr-badge.ok{background:rgba(48,154,100,.12);color:#267d52}
.dmr-badge.error{background:rgba(205,72,72,.1);color:#aa3939}

/* ------------------------------------------------------------ subheads */
.dmr-subhead{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding-top:12px;border-top:1px dashed var(--dsw-alias-border-subtle,#ddd9cf)}
.dmr-subhead h4{font-size:12.5px;margin:0;letter-spacing:-.005em}
.dmr-subhead p{font-size:11.5px;color:var(--dsw-alias-fg-muted,#77736d);margin:3px 0 0;max-width:560px;line-height:1.5}

/* ------------------------------------------------------------ effective */
.dmr-effective{display:flex;justify-content:space-between;gap:12px;align-items:center;padding:12px 14px;border-radius:12px;background:var(--dsw-alias-bg-layer-2,#f6f4f0);border:1px solid var(--dsw-alias-border-subtle,#e5e2db)}
.dmr-effective code{font-size:12px;color:#5b4dd6;background:rgba(107,92,231,.09);padding:3px 9px;border-radius:7px;font-weight:600}

/* -------------------------------------------------------------- actions */
.dmr-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.dmr-btn-danger{color:#b5443f !important}
.dmr-btn-danger:hover{background:rgba(205,72,72,.1) !important}

/* ------------------------------------------------------------ save bar */
.dmr-savebar{position:sticky;bottom:14px;display:flex;gap:8px;justify-content:flex-end;padding:10px 12px;border:1px solid var(--dsw-alias-border-subtle,#e5e2db);border-radius:14px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) 88%,transparent);backdrop-filter:blur(8px);box-shadow:0 8px 24px -12px rgba(20,16,8,.14);z-index:5}

/* ------------------------------------------------------------- toolcards */
.dmr-tool{margin:4px 0;border:1px solid color-mix(in srgb,var(--dsw-alias-border-subtle,#dedbd5) 86%,transparent);border-radius:12px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1,#fff) 96%,transparent);overflow:hidden;box-shadow:0 1px 0 rgba(0,0,0,.025)}
.dmr-tool-head{width:100%;min-height:38px;display:flex;align-items:center;gap:7px;padding:8px 10px;border:0;background:transparent;color:inherit;text-align:left;cursor:pointer;font:inherit}.dmr-tool-head:focus-visible{outline:2px solid rgba(107,92,231,.6);outline-offset:-2px}.dmr-tool-icon{width:20px;height:20px;display:grid;place-items:center;border-radius:6px;color:#6659c7;background:rgba(111,94,219,.1);flex:none}.dmr-tool-title{font-size:12px;font-weight:650;white-space:nowrap}.dmr-tool-sep{opacity:.35}.dmr-tool-summary{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--dsw-alias-fg-muted,#77736d)}.dmr-tool-status{margin-left:auto;font-size:11px;color:#c34f4f;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.dmr-chevron{margin-left:auto;transition:transform .16s ease;opacity:.55}.dmr-chevron[data-open=true]{transform:rotate(180deg)}.dmr-tool-body{padding:0 10px 10px}
.dmr-artifact{border:1px solid var(--dsw-alias-border-subtle,#dedbd5);border-radius:10px;overflow:hidden;background:var(--dsw-alias-bg-layer-1,#fff)}.dmr-preview{display:block;width:100%;max-height:360px;object-fit:contain;background:repeating-conic-gradient(#eee 0 25%,#fafafa 0 50%) 50%/18px 18px;border:0}.dmr-artifact-meta{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 10px}.dmr-artifact-meta>div:first-child{min-width:0;display:grid;gap:2px}.dmr-artifact-meta strong{font-size:12px;overflow:hidden;text-overflow:ellipsis}.dmr-artifact-meta span,.dmr-artifact-meta small{font-size:10px;color:var(--dsw-alias-fg-muted,#77736d)}

/* ------------------------------------------------------------ responsive */
@media(max-width:760px){
  .dmr-hero{grid-template-columns:1fr}
  .dmr-release{width:auto}
  .dmr-hero-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
  .dmr-rule-flow{grid-template-columns:1fr}
  .dmr-rule-arrow{transform:rotate(90deg);justify-self:center}
  .dmr-rule-targets,.dmr-form-grid-3{grid-template-columns:1fr}
  .dmr-form-grid{grid-template-columns:1fr}
  .dmr-savebar{position:static}
}
`;
function installStyles() {
    const id = '@dsh-external/dsh-model-router/client';
    const existing = document.querySelector(`style[data-plugin-css="${id}"]`);
    if (existing !== null)
        return () => { };
    const style = document.createElement('style');
    style.dataset.plugin = '@dsh-external/dsh-model-router';
    style.dataset.pluginCss = id;
    style.textContent = CSS;
    document.head.appendChild(style);
    return () => { style.remove(); };
}
/** Required client services. */
exports.inject = ['slots', 'locale', 'connection', 'remote', 'sessions'];
/** Register dedicated Tool views and the thin Model Hub Settings section. */
function apply(ctx) {
    ctx.effect(installStyles, 'dsh-model-router: styles');
    ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-model-router: locale');
    const t = ctx.locale.bind(NS);
    const injected = () => ({ t });
    ctx.slots.inject('tool.call.toolview', function* () {
        yield ctx.slots.register({ name: 'tool.call.toolview', key: 'image_gen', inject: injected }, ImageGenView);
        yield ctx.slots.register({ name: 'tool.call.toolview', key: 'model_route', inject: injected }, ModelRouteView);
    });
    // The official Models page resolves the wire handle the same way:
    // ctx.get('connection') — the connection service is not declared on
    // Context, so the handle is cast to the exported ConnectionHandle type.
    const connection = ctx.get('connection');
    const remote = ctx.remote;
    const catalogLoader = async () => {
        const api = connection.api;
        const providersResult = (await api.llm.providers({})).result;
        if (!providersResult.ok)
            throw new Error(providersResult.error?.message ?? 'llm.providers failed');
        const modelsResult = (await api.llm.models({})).result;
        if (!modelsResult.ok)
            throw new Error(modelsResult.error?.message ?? 'llm.models failed');
        return {
            providers: providersResult.value.providers,
            groups: modelsResult.value.groups,
            failures: modelsResult.value.failures,
        };
    };
    const controller = new SettingsController(() => {
        try {
            return ctx.sessions.list.getSnapshot().current === undefined ? undefined : String(ctx.sessions.list.getSnapshot().current);
        }
        catch {
            return undefined;
        }
    }, catalogLoader);
    ctx.effect(() => {
        const disposers = [
            remote.$on('llm/adapters-updated', () => { controller.refreshIfLoaded(); }),
            remote.$on('settings/document-updated', () => { controller.refreshIfLoaded(); }),
            ctx.on('connection/reset', () => { controller.refreshIfLoaded(); }),
        ];
        return () => { for (const dispose of disposers)
            dispose(); };
    }, 'dsh-model-router: Settings invalidations');
    ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'model-router',
        order: 40,
        label: () => t('nav'),
        inject: () => ({ controller, t }),
    }, SettingsSection));
}
return module.exports; } });
//# sourceMappingURL=client.js.map
