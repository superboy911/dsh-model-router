/**
 * Plugin-owned error taxonomy. Codes are stable and machine-routable; tool
 * failures surface them through the dsh-tools failure info, and the Web
 * backend maps them into `{ok:false, error:{code,message}}` responses.
 * @module dsh-model-router/errors
 */

/** Stable error codes owned by this plugin. */
export type ModelRouterErrorCode =
  | 'CONFIG'
  | 'ROUTER_DISABLED'
  | 'NO_AGENT'
  | 'INVALID_TARGET'
  | 'UNKNOWN_MODEL'
  | 'NO_IMAGE_CHANNEL'
  | 'IMAGE_GEN_FAILED'
  | 'CREDENTIAL_MISSING'
  | 'SESSION_NOT_FOUND'
  // V2 native-routing codes (task book §3.4)
  | 'ROUTE_PROVIDER_INACTIVE'
  | 'ROUTE_MODEL_UNRESOLVED'
  | 'ROUTE_REASONING_INVALID'
  | 'ROUTE_NOT_ALLOWED'
  | 'ROUTE_MIGRATION_REQUIRED'
  // V2 media codes (task book §3.4)
  | 'MEDIA_PROVIDER_UNKNOWN'
  | 'MEDIA_MODEL_NOT_ALLOWED'
  | 'MEDIA_DOWNLOAD_BLOCKED'
  | 'MEDIA_TOO_LARGE'
  | 'MEDIA_NOT_IMAGE'
  | 'ARTIFACT_PATH_BLOCKED'

/** Base error carrying a stable code beside the human-readable message. */
export class ModelRouterError extends Error {
  readonly code: ModelRouterErrorCode

  constructor(code: ModelRouterErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'ModelRouterError'
    this.code = code
  }
}
