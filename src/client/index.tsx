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

import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Button, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ClientContext, ToolCallBlock } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'

/* Wire shapes of llm.providers / llm.models (official rc.6 contract, mirrored
 * locally because the published type packages do not re-export them cleanly). */
interface ConfigurableProviderView {
  provider: string
  displayName: string
  settingsNs: string
  settingsPath: string[]
  active: boolean
  declared?: boolean
}
interface ModelCatalogModel {
  id: string
  name: string
  description?: string
  reasoning?: { efforts: Array<{ id: string; name: string; description?: string }>; defaultEffort?: string }
}
interface ModelProviderGroup { id: string; name: string; models: ModelCatalogModel[] }
interface ModelCatalogFailure { id: string; name: string; message: string }

const NS = 'model-router'
const SETTINGS_ROUTE = '/_dsh/model-router/settings'
const ARTIFACTS_ROUTE = '/_dsh/model-router/artifacts'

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
} as const

type LocaleKey = keyof typeof en
type Translate = (key: LocaleKey) => string

const zh: Record<LocaleKey, string> = {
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
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    /** Keyed atomic Tool call view, dispatched by wire Tool name. */
    'tool.call.toolview': { kind: 'keyed'; scope: 'session'; owner: ToolCallOwnerProps }
  }

  interface LocaleNamespaceMap {
    /** DSH Model Router Tool cards and Settings copy. */
    'model-router': LocaleKey
  }
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    'settings/changed'(namespace: string): void
    'credentials/changed'(ref: string): void
  }
}

interface ToolCallOwnerProps {
  callId: string
  toolName: string
  block: ToolCallBlock
  cwd?: string | undefined
  openFile: (path: string) => void
  inspect?: (() => void) | undefined
}

type ToolCallViewProps = PropsRuntime<'tool.call.toolview'>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function textOfContent(block: ToolCallBlock): string {
  if (!('kind' in block)) return ''
  return block.content
    .filter((entry): entry is Extract<typeof entry, { type: 'text' }> => entry.type === 'text')
    .map(entry => entry.text)
    .join('\n')
}

/** Decode canonical presentation metadata with a JSON-text fallback. */
function decodeResult(block: ToolCallBlock): Record<string, unknown> | undefined {
  if (!('kind' in block) || block.isError) return undefined
  if (isRecord(block.meta)) return block.meta
  const text = textOfContent(block).trim()
  if (text.length === 0) return undefined
  try {
    const parsed = JSON.parse(text) as unknown
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

interface ArtifactDescriptor {
  path: string
  filename: string
  mimeType: string
  kind: 'image'
  description: string
  sourceTool: string
  previewIntent: 'image'
  bytes: number
}

function artifactFrom(value: unknown): ArtifactDescriptor | undefined {
  if (!isRecord(value)) return undefined
  if (
    typeof value.path !== 'string'
    || typeof value.filename !== 'string'
    || typeof value.mimeType !== 'string'
    || value.kind !== 'image'
    || typeof value.description !== 'string'
    || typeof value.sourceTool !== 'string'
    || value.previewIntent !== 'image'
    || typeof value.bytes !== 'number'
  ) return undefined
  return value as unknown as ArtifactDescriptor
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/* ------------------------------------------------------------------ API */

interface ApiSuccess<T> { ok: true; value: T }
interface ApiFailure { ok: false; error: { code: string; message: string } }

async function apiRequest<T>(init?: RequestInit): Promise<T> {
  const response = await fetch(SETTINGS_ROUTE, { credentials: 'same-origin', ...init })
  const body = await response.json() as ApiSuccess<T> | ApiFailure
  if (!response.ok || !body.ok) {
    const failure = body as ApiFailure
    throw new Error(failure.error?.message ?? `Model Router request failed with HTTP ${response.status}`)
  }
  return body.value
}

/* ------------------------------------------------------------ snapshots */

interface SnapshotSettingsRule { id: string; enabled: boolean; keywords: string[]; target: SnapshotTarget; fallback?: SnapshotTarget }
interface SnapshotTarget { provider: string; model: string; reasoningEffort?: string }

interface SnapshotSettings {
  schemaVersion?: number
  enabled?: boolean
  matchCase?: boolean
  rules?: SnapshotSettingsRule[]
  agentSwitch?: { enabled?: boolean; allow?: SnapshotTarget[] }
  mediaProviders?: Array<{
    id?: string
    name?: string
    capabilities?: string[]
    adapter?: string
    baseUrl?: string
    credential?: string
    models?: string[]
    allowedResultHosts?: string[]
    defaultSize?: string
  }>
}

interface Snapshot {
  schemaVersion: 2
  writable: boolean
  settings: { value: SnapshotSettings; revision: number; applies: 'live' }
  migrationWarnings: Array<{ code: string; path: string; message: string }>
  media: {
    providers: Array<{
      id: string
      name: string
      capabilities: string[]
      adapter: string
      baseUrl: string
      credential: string
      models: string[]
      allowedResultHosts: string[]
      defaultSize?: string
    }>
    credentialStatus: Record<string, { configured: boolean; source?: string; writable: boolean }>
  }
  effective?: { sessionId: string; source: 'session' | 'default'; selection?: SnapshotTarget }
  defaultModel?: { selection?: { provider: string; model: string; reasoningEffort?: string } }
  features: { modelRouteRegistered: boolean; imageGenRegistered: boolean }
  release: { pluginVersion: string }
}

interface TestResult { ok: boolean; latencyMs: number; count: number; models: string[] }

interface CatalogState {
  providers: ConfigurableProviderView[]
  groups: ModelProviderGroup[]
  failures: ModelCatalogFailure[]
}

interface SettingsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  snapshot?: Snapshot | undefined
  catalog?: CatalogState | undefined
  catalogError?: string | undefined
  action?: 'save' | 'test' | 'apply' | undefined
  message?: string | undefined
  error?: string | undefined
  testResult?: { key: string; result: TestResult } | undefined
  testError?: { key: string; message: string } | undefined
}

/** Small external store shared by the Settings route and pushed invalidations. */
class SettingsController {
  private state: SettingsState = { status: 'idle' }
  private listeners = new Set<() => void>()
  private generation = 0
  private readonly sessionId: () => string | undefined
  private readonly catalogLoader: () => Promise<CatalogState>

  constructor(sessionId: () => string | undefined, catalogLoader: () => Promise<CatalogState>) {
    this.sessionId = sessionId
    this.catalogLoader = catalogLoader
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  snapshot = (): SettingsState => this.state

  private set(next: SettingsState): void {
    this.state = next
    for (const listener of this.listeners) listener()
  }

  async load(): Promise<void> {
    const generation = ++this.generation
    this.set({ ...this.state, status: 'loading', error: undefined, message: undefined })
    let snapshot: Snapshot | undefined
    try {
      snapshot = await apiRequest<Snapshot>()
    } catch (error) {
      if (generation !== this.generation) return
      this.set({ ...this.state, status: 'error', error: error instanceof Error ? error.message : String(error) })
      return
    }
    let catalog: CatalogState | undefined
    let catalogError: string | undefined
    try {
      catalog = await this.catalogLoader()
    } catch (error) {
      catalogError = error instanceof Error ? error.message : String(error)
    }
    if (generation !== this.generation) return
    this.set({ status: 'ready', snapshot, catalog, catalogError, testResult: this.state.testResult, testError: this.state.testError })
  }

  refreshIfLoaded(): void {
    if (this.state.status === 'idle' || this.state.action === 'save') return
    void this.load()
  }

  async save(value: SnapshotSettings, expectedRevision: number): Promise<void> {
    this.set({ ...this.state, action: 'save', error: undefined, message: undefined })
    try {
      const snapshot = await apiRequest<Snapshot>({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'save', expectedRevision, value }),
      })
      this.set({ status: 'ready', snapshot, catalog: this.state.catalog, catalogError: this.state.catalogError, message: 'saved' })
    } catch (error) {
      this.set({ ...this.state, action: undefined, error: error instanceof Error ? error.message : String(error) })
    }
  }

  async testMedia(key: string, draft: { baseUrl: string; credential: string; adapter: string }): Promise<void> {
    this.set({ ...this.state, action: 'test', error: undefined, message: undefined, testResult: undefined, testError: undefined })
    try {
      const result = await apiRequest<TestResult>({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test', draft }),
      })
      this.set({ ...this.state, action: undefined, testResult: { key, result } })
    } catch (error) {
      this.set({ ...this.state, action: undefined, testError: { key, message: error instanceof Error ? error.message : String(error) } })
    }
  }

  async applyToSession(target: SnapshotTarget): Promise<void> {
    const sessionId = this.sessionId()
    if (sessionId === undefined) {
      this.set({ ...this.state, error: 'no current session to apply the selection to' })
      return
    }
    this.set({ ...this.state, action: 'apply', error: undefined, message: undefined })
    try {
      await apiRequest<{ applied: SnapshotTarget }>({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'apply', sessionId: String(sessionId), selection: target }),
      })
      this.set({ ...this.state, action: undefined, message: 'applied' })
      void this.load()
    } catch (error) {
      this.set({ ...this.state, action: undefined, error: error instanceof Error ? error.message : String(error) })
    }
  }
}

/* ---------------------------------------------------------------- drafts */

interface RuleDraft {
  id: string
  enabled: boolean
  keywords: string
  provider: string
  model: string
  reasoningEffort: string
  fallbackProvider: string
  fallbackModel: string
  fallbackEffort: string
}

interface AllowDraft {
  provider: string
  model: string
  reasoningEffort: string
}

interface MediaDraft {
  id: string
  name: string
  baseUrl: string
  credential: string
  models: string
  allowedHosts: string
  defaultSize: string
}

interface Draft {
  enabled: boolean
  matchCase: boolean
  rules: RuleDraft[]
  agentEnabled: boolean
  allow: AllowDraft[]
  media: MediaDraft[]
}

function emptyRule(index: number): RuleDraft {
  return { id: `rule-${Date.now()}-${index}`, enabled: true, keywords: '', provider: '', model: '', reasoningEffort: '', fallbackProvider: '', fallbackModel: '', fallbackEffort: '' }
}

function emptyMedia(): MediaDraft {
  return { id: '', name: '', baseUrl: '', credential: '', models: '', allowedHosts: '', defaultSize: '' }
}

export function draftOf(value: SnapshotSettings): Draft {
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
  }
}

export function valueOf(draft: Draft): SnapshotSettings {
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
  }
}

/* ------------------------------------------------------- small components */

interface FieldProps { label: string; children: ReactNode; hint?: string | undefined }

function Field({ label, children, hint }: FieldProps) {
  return <label className="dmr-field"><span>{label}</span>{children}{hint === undefined ? null : <small>{hint}</small>}</label>
}

function Alert({ kind, children }: { kind: 'notice' | 'warning' | 'error' | 'success'; children: ReactNode }) {
  return <div className={`dmr-alert ${kind}`} role={kind === 'error' ? 'alert' : undefined}>{children}</div>
}

function Toggle({ checked, onChange, label, hint, disabled }: {
  checked: boolean
  onChange: (next: boolean) => void
  label?: ReactNode | undefined
  hint?: string | undefined
  disabled?: boolean | undefined
}) {
  return (
    <label className="dmr-toggle" data-disabled={disabled === true || undefined}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={event => { onChange(event.target.checked) }} />
      <span className="dmr-toggle-track" aria-hidden="true"><span className="dmr-toggle-thumb" /></span>
      {label === undefined ? null : (
        <span className="dmr-toggle-label">{label}{hint === undefined ? null : <small>{hint}</small>}</span>
      )}
    </label>
  )
}

function SectionCard({ icon, title, hint, action, children }: {
  icon: ReactNode
  title: string
  hint?: string | undefined
  action?: ReactNode | undefined
  children: ReactNode
}) {
  return (
    <section className="dmr-card">
      <div className="dmr-card-head">
        <span className="dmr-card-icon">{icon}</span>
        <div className="dmr-card-headtext">
          <h3>{title}</h3>
          {hint === undefined ? null : <p>{hint}</p>}
        </div>
        {action === undefined ? null : <div className="dmr-card-action">{action}</div>}
      </div>
      <div className="dmr-card-body">{children}</div>
    </section>
  )
}

function modelIdsOf(group: ModelProviderGroup | undefined): string[] {
  return group === undefined ? [] : group.models.map(model => model.id)
}

function effortsOf(group: ModelProviderGroup | undefined, model: string): string[] {
  const entry = group?.models.find(candidate => candidate.id === model)
  return entry?.reasoning?.efforts.map(effort => effort.id) ?? []
}

/* ----------------------------------------------------------------- icons */

function RouteIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="4" cy="4" r="2.2" /><circle cx="12" cy="12" r="2.2" />
      <path d="M4 6.5V9a2.5 2.5 0 0 0 2.5 2.5H12" />
    </svg>
  )
}

function ImageIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="3" width="12" height="10" rx="1.5" /><circle cx="6" cy="7" r="1.3" /><path d="m3.5 11.5 3.2-3 2.3 2.1 1.6-1.4 1.9 1.7" />
    </svg>
  )
}

function ChipIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3.5" y="3.5" width="9" height="9" rx="1.6" />
      <rect x="6.2" y="6.2" width="3.6" height="3.6" rx="0.8" />
      <path d="M6 3.5V2M10 3.5V2M6 14v-1.5M10 14v-1.5M3.5 6H2M3.5 10H2M14 6h-1.5M14 10h-1.5" />
    </svg>
  )
}

function SlidersIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 4.5h12M2 11.5h12" />
      <circle cx="6" cy="4.5" r="1.8" /><circle cx="10.5" cy="11.5" r="1.8" />
    </svg>
  )
}

function FlowIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 4.5h7M2 8h4M2 11.5h8" />
      <circle cx="11.5" cy="4.5" r="1.7" /><circle cx="9" cy="8" r="1.7" /><circle cx="13" cy="11.5" r="1.7" />
    </svg>
  )
}

function SwitchIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.5 5h9.2M11.7 3.2 13.5 5l-1.8 1.8" />
      <path d="M13.5 11H4.3M4.3 9.2 2.5 11l1.8 1.8" />
    </svg>
  )
}

function GaugeIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 11.5a5 5 0 0 1 10 0" />
      <path d="M8 11.5 10.3 8" />
    </svg>
  )
}

function ArrowIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 8h11M9.5 4.5 13 8l-3.5 3.5" />
    </svg>
  )
}

function WarningIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8 2.2 14.5 13H1.5Z" />
      <path d="M8 6.4v3.2M8 11.4v.2" />
    </svg>
  )
}

/* ------------------------------------------------------------ tool cards */

function ToolShell({
  block, title, summary, icon, children, t,
}: {
  block: ToolCallBlock
  title: string
  summary?: string | undefined
  icon: ReactNode
  children?: ReactNode | undefined
  t: Translate
}) {
  const [open, setOpen] = useState(true)
  const failed = 'kind' in block && block.isError
  const expandable = children !== undefined && children !== null
  return (
    <section className="dmr-tool" data-state={!('kind' in block) ? 'running' : failed ? 'error' : 'success'}>
      <button type="button" className="dmr-tool-head" onClick={() => { if (expandable) setOpen(value => !value) }} aria-expanded={expandable ? open : undefined}>
        <span className="dmr-tool-icon">{icon}</span>
        <span className="dmr-tool-title">{title}</span>
        {summary !== undefined && summary.length > 0 ? <span className="dmr-tool-sep" aria-hidden="true">·</span> : null}
        {summary !== undefined ? <span className="dmr-tool-summary">{summary}</span> : null}
        {failed ? <span className="dmr-tool-status">{textOfContent(block).split('\n')[0] || t('error')}</span> : null}
        {expandable ? <span className="dmr-chevron" data-open={open || undefined}>⌄</span> : null}
      </button>
      {expandable && open ? <div className="dmr-tool-body">{children}</div> : null}
    </section>
  )
}

function ModelRouteView({ block, t = key => en[key] }: ToolCallViewProps & { t?: Translate }) {
  const value = decodeResult(block)
  const applied = isRecord(value?.applied) ? value.applied : undefined
  const target = applied === undefined ? '' : `${String(applied.provider)}/${String(applied.model)}${applied.reasoningEffort === undefined ? '' : ` (${String(applied.reasoningEffort)})`}`
  return (
    <ToolShell block={block} title={t('modelRoute')} summary={target} icon={<RouteIcon />} t={t}>
      {applied !== undefined ? <p className="dmr-muted">{t('switchNote')}</p> : null}
    </ToolShell>
  )
}

function ImageGenView({ block, openFile, t = key => en[key] }: ToolCallViewProps & { t?: Translate }) {
  const value = decodeResult(block)
  const artifact = artifactFrom(value?.artifact)
  const prompt = typeof value?.prompt === 'string' ? value.prompt : undefined
  const provider = typeof value?.provider === 'string' ? value.provider : undefined
  const model = typeof value?.model === 'string' ? value.model : undefined
  const summary = artifact === undefined ? undefined : `${artifact.filename} · ${provider ?? ''}/${model ?? ''}`
  const previewUrl = artifact === undefined ? undefined : `${ARTIFACTS_ROUTE}?path=${encodeURIComponent(artifact.path)}`
  return (
    <ToolShell block={block} title="Image Gen" summary={summary} icon={<ImageIcon />} t={t}>
      <div className="dmr-stack">
        {artifact !== undefined
          ? <article className="dmr-artifact">
              <img className="dmr-preview" src={previewUrl} alt={artifact.description} loading="lazy" />
              <div className="dmr-artifact-meta">
                <div>
                  <strong>{artifact.filename}</strong>
                  <span>{artifact.description}</span>
                  <small>{artifact.mimeType} · {formatBytes(artifact.bytes)}</small>
                </div>
                <div className="dmr-actions">
                  <Button size="sm" variant="outline" onClick={() => { openFile(artifact.path) }}>{t('openFile')}</Button>
                </div>
              </div>
            </article>
          : null}
        {prompt !== undefined ? <p className="dmr-muted">{t('imagePrompt')}: {prompt}</p> : null}
      </div>
    </ToolShell>
  )
}

/* ----------------------------------------------------------- settings UI */

interface SettingsInjected {
  controller: SettingsController
  t: Translate
}

type SettingsProps = PropsRuntime<'settings.section'> & Partial<SettingsInjected>

function ProviderSelect({ value, providers, onChange }: {
  value: string
  providers: ConfigurableProviderView[]
  onChange: (value: string) => void
}) {
  const active = providers.filter(provider => provider.active)
  const dormant = providers.filter(provider => !provider.active)
  return (
    <select value={value} onChange={event => { onChange(event.target.value) }}>
      <option value="">—</option>
      <optgroup label="active">{active.map(provider => <option key={provider.provider} value={provider.provider}>{provider.provider}</option>)}</optgroup>
      {dormant.length > 0 ? <optgroup label="dormant">{dormant.map(provider => <option key={provider.provider} value={provider.provider}>{provider.provider}</option>)}</optgroup> : null}
    </select>
  )
}

function EffortSelect({ value, efforts, onChange }: { value: string; efforts: string[]; onChange: (value: string) => void }) {
  return (
    <select value={value} onChange={event => { onChange(event.target.value) }}>
      <option value="">—</option>
      {efforts.map(effort => <option key={effort} value={effort}>{effort}</option>)}
    </select>
  )
}

function SettingsSection({ controller, t }: SettingsProps) {
  if (controller === undefined || t === undefined) return null
  return <LoadedSettings controller={controller} t={t} />
}

function LoadedSettings({ controller, t }: SettingsInjected) {
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot, controller.snapshot)
  const snapshot = state.snapshot
  const [draft, setDraft] = useState<Draft | undefined>(undefined)
  const [draftError, setDraftError] = useState<string | undefined>(undefined)

  useEffect(() => { if (state.status === 'idle') void controller.load() }, [controller, state.status])
  useEffect(() => {
    if (snapshot !== undefined) setDraft(draftOf(snapshot.settings.value))
  }, [snapshot])

  const providers = state.catalog?.providers ?? []
  const groups = state.catalog?.groups ?? []
  const failures = useMemo(() => new Map((state.catalog?.failures ?? []).map(failure => [failure.id, failure])), [state.catalog])
  const groupOf = (provider: string): ModelProviderGroup | undefined => groups.find(group => group.id === provider)

  if (state.status === 'idle' || (state.status === 'loading' && snapshot === undefined)) {
    return <div className="dmr-settings"><div className="dmr-loading">{t('testing')}</div></div>
  }
  if (snapshot === undefined || draft === undefined) {
    return <div className="dmr-settings"><Alert kind="error">{state.error ?? t('invalid')}</Alert><Button variant="outline" onClick={() => { void controller.load() }}>{t('reload')}</Button></div>
  }

  const update = <K extends keyof Draft>(key: K, value: Draft[K]): void => setDraft(current => current === undefined ? current : { ...current, [key]: value })
  const updateRule = (index: number, patch: Partial<RuleDraft>): void => {
    setDraft(current => current === undefined ? current : {
      ...current,
      rules: current.rules.map((rule, i) => i === index ? { ...rule, ...patch } : rule),
    })
  }
  const updateAllow = (index: number, patch: Partial<AllowDraft>): void => {
    setDraft(current => current === undefined ? current : {
      ...current,
      allow: current.allow.map((entry, i) => i === index ? { ...entry, ...patch } : entry),
    })
  }
  const updateMedia = (index: number, patch: Partial<MediaDraft>): void => {
    setDraft(current => current === undefined ? current : {
      ...current,
      media: current.media.map((entry, i) => i === index ? { ...entry, ...patch } : entry),
    })
  }
  const save = (): void => {
    try {
      setDraftError(undefined)
      void controller.save(valueOf(draft), snapshot.settings.revision)
    } catch (error) {
      setDraftError(error instanceof Error ? error.message : String(error))
    }
  }
  const busy = state.action !== undefined
  const effective = snapshot.effective
  const effectiveText = effective?.selection === undefined
    ? effective === undefined ? t('noSession') : t('defaultSource')
    : `${effective.selection.provider}/${effective.selection.model}${effective.selection.reasoningEffort === undefined ? '' : ` (${effective.selection.reasoningEffort})`} · ${effective.source === 'session' ? t('sessionSource') : t('defaultSource')}`
  const defaultText = snapshot.defaultModel?.selection === undefined
    ? t('defaultSource')
    : `${snapshot.defaultModel.selection.provider}/${snapshot.defaultModel.selection.model}${snapshot.defaultModel.selection.reasoningEffort === undefined ? '' : ` (${snapshot.defaultModel.selection.reasoningEffort})`}`

  return (
    <div className="dmr-settings">
      <header className="dmr-hero">
        <div className="dmr-hero-main">
          <span className="dmr-kicker">DSH native plugin · thin router</span>
          <h2>{t('settingsTitle')}</h2>
          <p>{t('settingsIntro')}</p>
        </div>
        <div className="dmr-release">
          <span className="dmr-release-item">{t('pluginVersion')} <strong>{snapshot.release.pluginVersion}</strong></span>
          <span className="dmr-release-item">{t('featureModelRoute')} <strong data-state={snapshot.features.modelRouteRegistered ? 'on' : 'off'}>{snapshot.features.modelRouteRegistered ? t('on') : t('off')}</strong></span>
          <span className="dmr-release-item">{t('featureImageGen')} <strong data-state={snapshot.features.imageGenRegistered ? 'on' : 'off'}>{snapshot.features.imageGenRegistered ? t('on') : t('off')}</strong></span>
        </div>
        <div className="dmr-hero-stats">
          <div className="dmr-stat" data-state={draft.enabled ? 'on' : 'off'}>
            <span className="dmr-stat-label">{t('statusRouter')}</span>
            <span className="dmr-stat-value">{draft.enabled ? t('on') : t('off')}</span>
          </div>
          <div className="dmr-stat">
            <span className="dmr-stat-label">{t('rules')}</span>
            <span className="dmr-stat-value">{draft.rules.length}</span>
          </div>
          <div className="dmr-stat">
            <span className="dmr-stat-label">{t('allowlist')}</span>
            <span className="dmr-stat-value">{draft.allow.length}</span>
          </div>
          <div className="dmr-stat">
            <span className="dmr-stat-label">{t('media')}</span>
            <span className="dmr-stat-value">{draft.media.length}</span>
          </div>
        </div>
        <div className="dmr-hero-route">
          <GaugeIcon />
          <span className="dmr-hero-route-label">{t('effective')}</span>
          <code>{effectiveText}</code>
        </div>
      </header>

      <Alert kind="notice"><strong>{t('providersNote')}</strong><span>{t('providersNoteDetail')}</span></Alert>

      {!snapshot.writable ? <Alert kind="warning">{t('readOnly')}</Alert> : null}
      {draftError === undefined ? null : <Alert kind="error">{draftError}</Alert>}
      {state.error === undefined ? null : <Alert kind="error">{state.error}</Alert>}
      {state.message === 'saved' ? <Alert kind="success">{t('saved')}</Alert> : null}
      {state.message === 'applied' ? <Alert kind="success">{t('applied')}</Alert> : null}

      <SectionCard icon={<ChipIcon />} title={t('defaultModel')} hint={t('defaultModelHint')}>
        <div className="dmr-effective"><code>{defaultText}</code><span className="dmr-muted">→ {t('goModels')}</span></div>
      </SectionCard>

      <SectionCard icon={<SlidersIcon />} title={t('masterSwitch')} hint={t('masterHint')}>
        <div className="dmr-card-row">
          <Toggle checked={draft.enabled} onChange={next => { update('enabled', next) }} label={t('enabled')} />
        </div>
        <div className="dmr-card-row">
          <Toggle checked={draft.matchCase} onChange={next => { update('matchCase', next) }} label={t('matchCase')} />
        </div>
      </SectionCard>

      <SectionCard icon={<FlowIcon />} title={t('rules')} hint={t('rulesHint')}
        action={<Button size="sm" variant="outline" onClick={() => { update('rules', [...draft.rules, emptyRule(draft.rules.length)]) }}>{t('addRule')}</Button>}>
        {draft.rules.map((rule, index) => {
          const providerRow = providers.find(provider => provider.provider === rule.provider)
          const dormant = providerRow !== undefined && !providerRow.active
          const failure = rule.provider.length > 0 ? failures.get(rule.provider) : undefined
          const efforts = effortsOf(groupOf(rule.provider), rule.model)
          return (
            <article className="dmr-rule" key={rule.id} data-state={rule.enabled ? 'on' : 'off'}>
              <div className="dmr-rule-top">
                <span className="dmr-rule-index">{index + 1}</span>
                <Toggle checked={rule.enabled} onChange={next => { updateRule(index, { enabled: next }) }} />
                {dormant ? <span className="dmr-badge error">{t('dormantGroup')}</span> : null}
                {failure !== undefined ? <span className="dmr-badge error">{t('catalogFailure')}</span> : null}
                <span className="dmr-rule-spacer" />
                <Button size="sm" variant="ghost" disabled={busy || rule.provider.trim().length === 0 || rule.model.trim().length === 0} onClick={() => {
                  void controller.applyToSession({
                    provider: rule.provider.trim(),
                    model: rule.model.trim(),
                    ...(rule.reasoningEffort.length === 0 ? {} : { reasoningEffort: rule.reasoningEffort }),
                  })
                }}>{t('applyToSession')}</Button>
                <Button size="sm" variant="ghost" className="dmr-btn-danger" onClick={() => { update('rules', draft.rules.filter((_, i) => i !== index)) }}>{t('remove')}</Button>
              </div>
              <div className="dmr-rule-flow">
                <div className="dmr-rule-kw">
                  <Field label={t('keywords')} hint={t('keywordsHint')}><Input value={rule.keywords} placeholder={t('keywordsPlaceholder')} onChange={event => { updateRule(index, { keywords: event.target.value }) }} /></Field>
                </div>
                <div className="dmr-rule-arrow" aria-hidden="true"><ArrowIcon /></div>
                <div className="dmr-rule-targets">
                  <Field label={t('targetProvider')}><ProviderSelect value={rule.provider} providers={providers} onChange={provider => { updateRule(index, { provider, model: '', reasoningEffort: '' }) }} /></Field>
                  <Field label={t('targetModel')}>
                    <Input value={rule.model} list={`dmr-models-${rule.id}`} onChange={event => { updateRule(index, { model: event.target.value, reasoningEffort: '' }) }} />
                    <datalist id={`dmr-models-${rule.id}`}>{modelIdsOf(groupOf(rule.provider)).map(model => <option key={model} value={model} />)}</datalist>
                  </Field>
                  <Field label={t('targetEffort')} hint={t('targetEffortHint')}><EffortSelect value={rule.reasoningEffort} efforts={efforts} onChange={effort => { updateRule(index, { reasoningEffort: effort }) }} /></Field>
                </div>
                <div className="dmr-rule-arrow" aria-hidden="true"><ArrowIcon /></div>
                <div className="dmr-rule-targets">
                  <Field label={t('fallbackProvider')} hint={t('fallbackHint')}><ProviderSelect value={rule.fallbackProvider} providers={providers} onChange={provider => { updateRule(index, { fallbackProvider: provider, fallbackModel: '', fallbackEffort: '' }) }} /></Field>
                  <Field label={t('fallbackModel')}>
                    <Input value={rule.fallbackModel} list={`dmr-fallback-models-${rule.id}`} onChange={event => { updateRule(index, { fallbackModel: event.target.value, fallbackEffort: '' }) }} />
                    <datalist id={`dmr-fallback-models-${rule.id}`}>{modelIdsOf(groupOf(rule.fallbackProvider)).map(model => <option key={model} value={model} />)}</datalist>
                  </Field>
                  <Field label={t('fallbackEffort')}><EffortSelect value={rule.fallbackEffort} efforts={effortsOf(groupOf(rule.fallbackProvider), rule.fallbackModel)} onChange={effort => { updateRule(index, { fallbackEffort: effort }) }} /></Field>
                </div>
              </div>
            </article>
          )
        })}
        {draft.rules.length === 0 ? <div className="dmr-empty">{t('rulesEmpty')}</div> : null}
      </SectionCard>

      <SectionCard icon={<SwitchIcon />} title={t('agentSwitch')} hint={t('agentSwitchHint')}>
        <div className="dmr-card-row">
          <Toggle checked={draft.agentEnabled} onChange={next => { update('agentEnabled', next) }} label={t('enabled')} />
        </div>
        <div className="dmr-subhead">
          <div className="dmr-subhead-text"><h4>{t('allowlist')}</h4><p>{t('allowlistHint')}</p></div>
          <Button size="sm" variant="outline" onClick={() => { update('allow', [...draft.allow, { provider: '', model: '', reasoningEffort: '' }]) }}>{t('addAllow')}</Button>
        </div>
        {draft.allow.map((entry, index) => (
          <article className="dmr-allow" key={`allow-${index}`}>
            <div className="dmr-rule-top">
              <span className="dmr-rule-index">{index + 1}</span>
              <span className="dmr-rule-spacer" />
              <Button size="sm" variant="ghost" className="dmr-btn-danger" onClick={() => { update('allow', draft.allow.filter((_, i) => i !== index)) }}>{t('remove')}</Button>
            </div>
            <div className="dmr-form-grid-3">
              <Field label={t('targetProvider')}><ProviderSelect value={entry.provider} providers={providers} onChange={provider => { updateAllow(index, { provider, model: '', reasoningEffort: '' }) }} /></Field>
              <Field label={t('targetModel')}>
                <Input value={entry.model} list={`dmr-allow-${index}`} onChange={event => { updateAllow(index, { model: event.target.value, reasoningEffort: '' }) }} />
                <datalist id={`dmr-allow-${index}`}>{modelIdsOf(groupOf(entry.provider)).map(model => <option key={model} value={model} />)}</datalist>
              </Field>
              <Field label={t('targetEffort')}><EffortSelect value={entry.reasoningEffort} efforts={effortsOf(groupOf(entry.provider), entry.model)} onChange={effort => { updateAllow(index, { reasoningEffort: effort }) }} /></Field>
            </div>
          </article>
        ))}
        {draft.allow.length === 0 ? <div className="dmr-empty">{t('allowEmpty')}</div> : null}
      </SectionCard>

      <SectionCard icon={<ImageIcon />} title={t('media')} hint={t('mediaHint')}
        action={<Button size="sm" variant="outline" onClick={() => { update('media', [...draft.media, emptyMedia()]) }}>{t('addMedia')}</Button>}>
        {draft.media.map((entry, index) => {
          const stored = snapshot.media.providers.find(provider => provider.id === entry.id)
          const status = entry.credential.trim().length === 0 ? undefined : snapshot.media.credentialStatus[entry.credential.trim()]
          const testKey = `media-${index}`
          const testResult = state.testResult?.key === testKey ? state.testResult.result : undefined
          const testError = state.testError?.key === testKey ? state.testError.message : undefined
          return (
            <article className="dmr-channel" key={`media-${index}`}>
              <div className="dmr-channel-top">
                <span className="dmr-channel-name">{entry.name.length > 0 ? entry.name : `#${index + 1}`}</span>
                <span className="dmr-badge ok">{t('beta')} · image_gen</span>
                <span className="dmr-rule-spacer" />
                <Button size="sm" variant="ghost" className="dmr-btn-danger" onClick={() => { update('media', draft.media.filter((_, i) => i !== index)) }}>{t('remove')}</Button>
              </div>
              <div className="dmr-form-grid">
                <Field label={t('mediaName')}><Input value={entry.name} onChange={event => { updateMedia(index, { name: event.target.value }) }} /></Field>
                <Field label={t('mediaId')}><Input value={entry.id} disabled={stored !== undefined} onChange={event => { updateMedia(index, { id: event.target.value }) }} /></Field>
                <Field label={t('baseUrl')}><Input value={entry.baseUrl} onChange={event => { updateMedia(index, { baseUrl: event.target.value }) }} /></Field>
                <Field label={t('credential')} hint={`${t('credentialHint')}${status === undefined ? '' : ` · ${status.configured ? t('configured') : t('missing')}${status.source === undefined ? '' : ` (${t('source')}: ${status.source})`}`}`}>
                  <Input value={entry.credential} placeholder="IMAGE_PROVIDER_API_KEY" onChange={event => { updateMedia(index, { credential: event.target.value }) }} />
                </Field>
                <Field label={t('models')} hint={t('modelsHint')}><textarea rows={3} value={entry.models} onChange={event => { updateMedia(index, { models: event.target.value }) }} /></Field>
                <Field label={t('defaultSize')} hint={t('defaultSizeHint')}><Input value={entry.defaultSize} placeholder="1920x1920" onChange={event => { updateMedia(index, { defaultSize: event.target.value }) }} /></Field>
                <Field label={t('allowedHosts')} hint={t('allowedHostsHint')}><Input value={entry.allowedHosts} onChange={event => { updateMedia(index, { allowedHosts: event.target.value }) }} /></Field>
              </div>
              <div className="dmr-actions">
                <Button size="sm" variant="primary" disabled={busy || entry.baseUrl.trim().length === 0} onClick={() => {
                  void controller.testMedia(testKey, { baseUrl: entry.baseUrl.trim(), credential: entry.credential.trim(), adapter: 'openai-images' })
                }}>{state.action === 'test' ? t('testing') : t('testConnection')}</Button>
                {testResult !== undefined ? <span className="dmr-badge ok">{t('testOk')} · {testResult.count} · {testResult.latencyMs}ms</span> : null}
                {testError !== undefined ? <span className="dmr-badge error">{t('testFailed')}: {testError}</span> : null}
              </div>
            </article>
          )
        })}
        {draft.media.length === 0 ? <div className="dmr-empty">{t('mediaEmpty')}</div> : null}
        <div className="dmr-muted dmr-note"><strong>{t('notImplemented')}</strong> — {t('notImplementedHint')}</div>
      </SectionCard>

      {snapshot.migrationWarnings.length > 0 ? (
        <SectionCard icon={<WarningIcon />} title={t('migration')} hint={t('migrationHint')}>
          <div className="dmr-stack">
            {snapshot.migrationWarnings.map((warning, index) => (
              <div className="dmr-alert warning" key={`w-${index}`}><code>{warning.code}</code><span>{warning.path}: {warning.message}</span></div>
            ))}
          </div>
        </SectionCard>
      ) : null}

      <div className="dmr-savebar">
        <Button variant="primary" disabled={!snapshot.writable || busy} onClick={save}>{state.action === 'save' ? t('saving') : snapshot.migrationWarnings.length > 0 ? t('confirmSave') : t('save')}</Button>
        <Button variant="outline" disabled={busy} onClick={() => { void controller.load() }}>{t('reload')}</Button>
      </div>
    </div>
  )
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
`

function installStyles(): () => void {
  const id = '@dsh-external/dsh-model-router/client'
  const existing = document.querySelector<HTMLStyleElement>(`style[data-plugin-css="${id}"]`)
  if (existing !== null) return () => {}
  const style = document.createElement('style')
  style.dataset.plugin = '@dsh-external/dsh-model-router'
  style.dataset.pluginCss = id
  style.textContent = CSS
  document.head.appendChild(style)
  return () => { style.remove() }
}

/** Required client services. */
export const inject = ['slots', 'locale', 'connection', 'remote', 'sessions']

/** Register dedicated Tool views and the thin Model Hub Settings section. */
export function apply(ctx: ClientContext): void {
  ctx.effect(installStyles, 'dsh-model-router: styles')
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dsh-model-router: locale')
  const t = ctx.locale.bind(NS)
  const injected = () => ({ t })
  ctx.slots.inject('tool.call.toolview', function* () {
    yield ctx.slots.register({ name: 'tool.call.toolview', key: 'image_gen', inject: injected }, ImageGenView)
    yield ctx.slots.register({ name: 'tool.call.toolview', key: 'model_route', inject: injected }, ModelRouteView)
  })

  // The official Models page resolves the wire handle the same way:
  // ctx.get('connection') — the connection service is not declared on
  // Context, so the handle is cast to the exported ConnectionHandle type.
  const connection = ctx.get('connection') as ConnectionHandle
  /** Host-forwarded events this page listens on (official allowlist keys). */
  interface RemoteHandle {
    $on(event: 'llm/adapters-updated' | 'settings/document-updated', callback: () => void): () => void
  }
  const remote = ctx.remote as unknown as RemoteHandle

  const catalogLoader = async (): Promise<CatalogState> => {
    const api = connection.api
    const providersResult = (await api.llm.providers({})).result
    if (!providersResult.ok) throw new Error(providersResult.error?.message ?? 'llm.providers failed')
    const modelsResult = (await api.llm.models({})).result
    if (!modelsResult.ok) throw new Error(modelsResult.error?.message ?? 'llm.models failed')
    return {
      providers: providersResult.value.providers,
      groups: modelsResult.value.groups,
      failures: modelsResult.value.failures,
    }
  }

  const controller = new SettingsController(() => {
    try {
      return ctx.sessions.list.getSnapshot().current === undefined ? undefined : String(ctx.sessions.list.getSnapshot().current)
    } catch {
      return undefined
    }
  }, catalogLoader)

  ctx.effect(() => {
    const disposers = [
      remote.$on('llm/adapters-updated', () => { controller.refreshIfLoaded() }),
      remote.$on('settings/document-updated', () => { controller.refreshIfLoaded() }),
      ctx.on('connection/reset', () => { controller.refreshIfLoaded() }),
    ]
    return () => { for (const dispose of disposers) dispose() }
  }, 'dsh-model-router: Settings invalidations')

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'model-router',
    order: 40,
    label: () => t('nav'),
    inject: () => ({ controller, t }),
  }, SettingsSection))
}
