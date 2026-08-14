/**
 * Plugin-owned error taxonomy. Codes are stable and machine-routable; tool
 * failures surface them through the dsh-tools failure info, and the Web
 * backend maps them into `{ok:false, error:{code,message}}` responses.
 * @module dsh-model-router/errors
 */
/** Base error carrying a stable code beside the human-readable message. */
export class ModelRouterError extends Error {
    code;
    constructor(code, message, options) {
        super(message, options);
        this.name = 'ModelRouterError';
        this.code = code;
    }
}
//# sourceMappingURL=errors.js.map