/**
 * The plugin's tools:
 * - `model_route` (V2): default-OFF manual switch gated by an explicit
 *   allowlist; every execution still passes the DSH exact validation.
 * - `image_gen`: single synchronous generation against an image_gen media
 *   channel (hardened paths arrive in Task 6).
 * @module dsh-model-router/tools
 */

import type { Agent } from '@deepseek-ai/dsh-agent'
import { attributionHeaders } from '@deepseek-ai/dsh-llm'
import type { JsonSchemaNode, ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-session'
import { join } from 'node:path'
import { ArtifactStore, type ArtifactDescriptor } from './artifacts.ts'
import type { RouteTarget } from './config.ts'
import { ModelRouterError } from './errors.ts'
import type { ResolvedTarget } from './catalog.ts'
import {
  DEFAULT_MAX_IMAGE_BYTES,
  createHttpsTransport,
  downloadImageBytes,
  type HopTransport,
  type ImageDownloadPolicy,
} from './media/download.ts'
import type { MediaChannel } from './media/types.ts'

/** The fallback artifact directory when a session has no workspace cwd. */
export function defaultArtifactRoot(): string {
  return join(process.cwd(), '.dsh-model-router', 'artifacts')
}

/** The per-session artifact directory derived from the agent workspace. */
export function artifactRootFor(agent: Agent | undefined): string {
  const cwd = agent?.session.header.cwd
  return cwd === undefined ? defaultArtifactRoot() : join(cwd, '.dsh-model-router', 'artifacts')
}

/* ------------------------------------------------------------------ */
/* model_route: default-off, allowlist-gated (V2)                       */
/* ------------------------------------------------------------------ */

/** Entry-layer registration decision for the model_route tool. */
export interface ModelRouteRegistrationDecision {
  register: boolean
  warning?: { code: string; message: string }
}

/**
 * Decide whether the entry layer registers `model_route`. Disabled or an
 * empty allowlist registers nothing; an enabled switch with an empty
 * allowlist additionally produces a configuration warning.
 */
export function modelRouteRegistration(agentSwitch: { enabled: boolean; allow: readonly RouteTarget[] }): ModelRouteRegistrationDecision {
  if (!agentSwitch.enabled) return { register: false }
  if (agentSwitch.allow.length === 0) {
    return {
      register: false,
      warning: { code: 'AGENT_SWITCH_EMPTY_ALLOWLIST', message: 'model_route 已开启但 allowlist 为空，工具不会注册。' },
    }
  }
  return { register: true }
}

export interface ModelRouteToolDeps {
  /** The allowlist the tool exposes; read live at execution time. */
  allowlist: () => readonly RouteTarget[] | Promise<readonly RouteTarget[]>
  /** Exact DSH validation (resolveTarget); failures carry stable codes. */
  resolveTarget(target: RouteTarget, signal?: AbortSignal): Promise<ResolvedTarget>
  /** Durable session write (post-validation). */
  apply(agent: Agent, selection: RouteTarget): void | Promise<void>
}

const MODEL_ROUTE_OUTPUT_SCHEMA: JsonSchemaNode = {
  type: 'object',
  required: ['applied', 'note'],
  properties: {
    applied: {
      type: 'object',
      required: ['provider', 'model'],
      properties: {
        provider: { type: 'string' },
        model: { type: 'string' },
        reasoningEffort: { type: 'string' },
      },
    },
    note: { type: 'string' },
  },
}

/**
 * Build the allowlist-gated `model_route` tool. The tool only ever exposes
 * the allowlist (never the whole host provider directory); the parameter
 * schema carries NO fixed reasoning-effort enum — effort stays an opaque
 * adapter-owned string.
 */
export function createModelRouteTool(deps: ModelRouteToolDeps): ToolDefinition {
  return {
    name: 'model_route',
    description: 'Manually switch this session to one of the allowed model routes. provider/model (and reasoningEffort when the allowed entry pins one) must match an allowed entry exactly; the switch takes effect on the NEXT assistant message, whose provenance records the new route.',
    parameters: {
      type: 'object',
      required: ['provider', 'model'],
      properties: {
        provider: { type: 'string', description: 'Exact provider id from the allowed routes.' },
        model: { type: 'string', description: 'Exact model id from the allowed routes.' },
        reasoningEffort: { type: 'string', description: 'Optional reasoning effort; must match the allowed entry when it pins one.' },
      },
    },
    output: {
      schema: MODEL_ROUTE_OUTPUT_SCHEMA,
      render: (args: unknown, value: JsonValue): Array<{ type: 'text'; text: string }> => {
        const applied = (value as { applied?: RouteTarget }).applied
        const requested = args as { provider?: string; model?: string }
        return [{
          type: 'text',
          text: applied === undefined
            ? `Session model route requested: ${String(requested.provider ?? '')}/${String(requested.model ?? '')}.`
            : `Session model route applied: ${applied.provider}/${applied.model}${applied.reasoningEffort === undefined ? '' : ` (${applied.reasoningEffort})`}. The next assistant message runs on this route.`,
        }]
      },
      presentationMeta: (_args: unknown, value: JsonValue): JsonValue => value,
    },
    execute: async (args: unknown, exec: ToolRunContext): Promise<unknown> => {
      const agent = exec.agent
      if (agent === undefined) throw new ModelRouterError('NO_AGENT', 'model_route can only run inside an agent session')
      const input = args as { provider?: string; model?: string; reasoningEffort?: string }
      const provider = input.provider?.trim() ?? ''
      const model = input.model?.trim() ?? ''
      const effort = input.reasoningEffort?.trim()
      if (provider.length === 0 || model.length === 0) throw new ModelRouterError('INVALID_TARGET', 'model_route needs a non-empty provider and model')
      const allowlist = await deps.allowlist()
      const allowed = allowlist.find(target =>
        target.provider === provider
        && target.model === model
        && (target.reasoningEffort ?? '') === (effort ?? ''))
      if (allowed === undefined) {
        const entries = allowlist.map(target => `${target.provider}/${target.model}${target.reasoningEffort === undefined ? '' : `(${target.reasoningEffort})`}`).join(', ') || '(none)'
        throw new ModelRouterError('ROUTE_NOT_ALLOWED', `model_route target is outside the allowlist; allowed: ${entries}`)
      }
      const resolved = await deps.resolveTarget(allowed, exec.signal)
      await deps.apply(agent, resolved.selection)
      return {
        applied: {
          provider: resolved.selection.provider,
          model: resolved.selection.model,
          ...(resolved.selection.reasoningEffort === undefined ? {} : { reasoningEffort: resolved.selection.reasoningEffort }),
        },
        note: '切换已生效；下一条 assistant 消息将使用新路由（以 provenance 为准）。',
      }
    },
  }
}

/* ------------------------------------------------------------------ */
/* image_gen (Beta): isolated media channels + hardened downloads       */
/* ------------------------------------------------------------------ */

export interface ImageGenToolDeps {
  /** `image_gen`-capable media channels (isolated from the text registry). */
  channels: () => MediaChannel[] | Promise<MediaChannel[]>
  resolveApiKey: (credential: string) => Promise<string>
  /** Root directory override; defaults to the agent workspace artifact dir. */
  artifactRoot?: () => Promise<string>
  /** Download transport override (tests); defaults to the hardened https transport. */
  downloadTransport?: HopTransport
  /** Result-download policy overrides (hosts derive from the channel). */
  maxDownloadBytes?: number
  requestTimeoutMs?: number
  downloadTimeoutMs?: number
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function scalarText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim().length > 0 ? value.trim() : undefined
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

/** Normalize known provider error fields without serializing arbitrary payloads. */
function providerErrorMessage(status: number, payload: unknown): string {
  const root = recordOf(payload)
  const error = recordOf(root?.error) ?? root
  const nestedMessage = recordOf(error?.message)
  const code = scalarText(error?.code) ?? scalarText(nestedMessage?.code) ?? scalarText(root?.code)
  const message = scalarText(error?.message) ?? scalarText(nestedMessage?.message) ?? scalarText(root?.message)
  const requestId = scalarText(error?.request_id) ?? scalarText(error?.requestId)
    ?? scalarText(root?.request_id) ?? scalarText(root?.requestId)
  const details = [
    code === undefined ? undefined : `code ${code}`,
    message === undefined ? undefined : `message ${message}`,
    requestId === undefined ? undefined : `request ${requestId}`,
  ].filter((part): part is string => part !== undefined)
  return details.length === 0
    ? `image generation failed (HTTP ${status})`
    : `image generation failed (HTTP ${status}; ${details.join('; ')})`
}

/**
 * Build the `image_gen` tool (Beta): one synchronous images/generations call
 * against an image_gen media channel. Result downloads run through the
 * restricted download policy (https / allowed hosts / redirect revalidation /
 * private-address rejection / size cap) and only magic-confirmed images are
 * persisted.
 */
export function createImageGenTool(deps: ImageGenToolDeps): ToolDefinition {
  return {
    name: 'image_gen',
    description: 'Generate one image on a configured image_gen media channel (Beta) and deliver it as an Artifact. Single synchronous call; no polling.',
    parameters: {
      type: 'object',
      required: ['prompt'],
      properties: {
        prompt: { type: 'string', description: 'Image prompt text.' },
        provider: { type: 'string', description: 'Optional media channel id; defaults to the first configured one.' },
        model: { type: 'string', description: 'Optional model id; must be one of the channel models; defaults to the channel default.' },
        size: { type: 'string', description: 'Optional output size the platform accepts (e.g. 1328x1328).' },
      },
    },
    output: {
      schema: {
        type: 'object',
        required: ['artifact', 'provider', 'model'],
        properties: {
          artifact: {
            type: 'object',
            required: ['path', 'filename', 'mimeType', 'kind', 'bytes'],
            properties: {
              path: { type: 'string' },
              filename: { type: 'string' },
              mimeType: { type: 'string' },
              kind: { type: 'string' },
              description: { type: 'string' },
              sourceTool: { type: 'string' },
              previewIntent: { type: 'string' },
              bytes: { type: 'number' },
            },
          },
          provider: { type: 'string' },
          model: { type: 'string' },
        },
      },
      render: (args: unknown, value: JsonValue): Array<{ type: 'text'; text: string }> => {
        const result = value as { artifact?: ArtifactDescriptor; provider?: string; model?: string }
        return [{
          type: 'text',
          text: result.artifact === undefined
            ? `image_gen: no artifact was produced (prompt: ${String((args as { prompt?: string }).prompt ?? '').slice(0, 120)}).`
            : `Generated image "${result.artifact.filename}" via ${result.provider ?? '?'}/${result.model ?? '?'} (${result.artifact.mimeType}, ${result.artifact.bytes} bytes) at ${result.artifact.path}.`,
        }]
      },
      presentationMeta: (_args: unknown, value: JsonValue): JsonValue => value,
    },
    execute: async (args: unknown, exec: ToolRunContext): Promise<unknown> => {
      const input = args as { prompt?: string; provider?: string; model?: string; size?: string }
      const prompt = input.prompt?.trim() ?? ''
      if (prompt.length === 0) throw new ModelRouterError('MEDIA_PROVIDER_UNKNOWN', 'image_gen needs a non-empty prompt')
      const channels = (await deps.channels()).filter(channel => channel.capabilities.includes('image_gen'))
      const providerArg = input.provider?.trim()
      const channel = providerArg !== undefined && providerArg.length > 0
        ? channels.find(entry => entry.id === providerArg)
        : channels[0]
      if (channel === undefined) {
        throw new ModelRouterError('MEDIA_PROVIDER_UNKNOWN', providerArg !== undefined && providerArg.length > 0
          ? `no image_gen media channel "${providerArg}" is configured`
          : 'no image_gen media channel is configured')
      }
      const requestedModel = input.model?.trim()
      if (requestedModel !== undefined && requestedModel.length > 0 && !channel.models.includes(requestedModel)) {
        throw new ModelRouterError('MEDIA_MODEL_NOT_ALLOWED', `model "${requestedModel}" is not in media channel "${channel.id}" models`)
      }
      const model = requestedModel ?? channel.models[0]
      if (model === undefined || model.length === 0) throw new ModelRouterError('MEDIA_PROVIDER_UNKNOWN', `media channel "${channel.id}" declares no model`)
      const apiKey = channel.credential.length === 0
        ? undefined
        : await deps.resolveApiKey(channel.credential)
      const size = (input.size !== undefined && input.size.length > 0) ? input.size : channel.defaultSize
      const body = {
        model,
        prompt,
        n: 1,
        ...(size === undefined || size.length === 0 ? {} : { size }),
      }
      let response: Response
      try {
        response = await fetch(`${channel.baseUrl}/images/generations`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(apiKey === undefined ? {} : { authorization: `Bearer ${apiKey}` }),
            ...attributionHeaders(),
          },
          body: JSON.stringify(body),
          signal: exec.signal,
        })
      } catch (error) {
        if (exec.signal.aborted) throw error
        throw new ModelRouterError('MEDIA_PROVIDER_UNKNOWN', `image generation request to channel "${channel.id}" failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
      }
      if (!response.ok) {
        let payload: unknown
        try {
          payload = await response.json()
        } catch {
          payload = undefined
        }
        throw new ModelRouterError('MEDIA_PROVIDER_UNKNOWN', providerErrorMessage(response.status, payload))
      }
      const payload = await response.json() as { data?: Array<{ url?: string; b64_json?: string }> }
      const item = payload.data?.[0]
      const maxBytes = deps.maxDownloadBytes ?? DEFAULT_MAX_IMAGE_BYTES
      let bytes: Uint8Array
      let contentType: string | undefined
      if (item?.b64_json !== undefined) {
        // Pre-decode size estimate from the base64 length, then decode.
        if (Math.ceil((item.b64_json.length * 3) / 4) > maxBytes) {
          throw new ModelRouterError('MEDIA_TOO_LARGE', `generated image exceeds the ${maxBytes} byte cap`)
        }
        bytes = Buffer.from(item.b64_json, 'base64')
        if (bytes.length > maxBytes) throw new ModelRouterError('MEDIA_TOO_LARGE', `generated image exceeds the ${maxBytes} byte cap`)
      } else if (item?.url !== undefined) {
        const allowedHosts = new Set<string>([hostOf(channel.baseUrl), ...channel.allowedResultHosts])
        const policy: ImageDownloadPolicy = {
          allowedHosts,
          maxBytes,
          ...(deps.requestTimeoutMs === undefined ? {} : { requestTimeoutMs: deps.requestTimeoutMs }),
          ...(deps.downloadTimeoutMs === undefined ? {} : { downloadTimeoutMs: deps.downloadTimeoutMs }),
        }
        const downloaded = await downloadImageBytes(item.url, policy, deps.downloadTransport ?? createHttpsTransport(), exec.signal)
        bytes = downloaded.bytes
        contentType = downloaded.contentType
      } else {
        throw new ModelRouterError('MEDIA_PROVIDER_UNKNOWN', 'the endpoint returned no image data')
      }
      const root = await deps.artifactRoot?.() ?? artifactRootFor(exec.agent)
      const store = new ArtifactStore(root)
      const artifact = await store.saveImage(bytes, {
        description: `Generated by image_gen via ${channel.id}/${model}`,
        ...(contentType === undefined ? {} : { contentType }),
      })
      return { artifact, provider: channel.id, model }
    },
  }
}

function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname.toLowerCase()
  } catch {
    return ''
  }
}
