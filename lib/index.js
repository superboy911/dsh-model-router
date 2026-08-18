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
import { installModelSelection } from '@deepseek-ai/dsh-agent';
import { ReasoningEffortId } from '@deepseek-ai/dsh-llm';
import { credentialRef } from '@deepseek-ai/dsh-credentials';
import { resolveTarget } from "./catalog.js";
import { Config, MODEL_ROUTER_SETTINGS_NAMESPACE, resolveConfig, } from "./config.js";
import { migrateConfig } from "./migration.js";
import { ModelRouterError } from "./errors.js";
import { applySelection, evaluateRules, fallbackRuleFor } from "./router.js";
import { artifactRootFor, createImageGenTool, createModelRouteTool, defaultArtifactRoot, modelRouteRegistration } from "./tools.js";
import { ARTIFACTS_ROUTE, installModelRouterWeb, ModelRouterWebBackend, SETTINGS_ROUTE } from "./web.js";
import { PLUGIN_VERSION } from "./version.js";
import { withK3VisibleOutputPolicy } from "./k3-policy.js";
export const name = '@dsh-external/dsh-model-router';
export { Config };
export const inject = ['tools', 'credentials', 'settings', 'llm', 'agents', 'systemPrompt'];
/** Read the raw stored user section for this namespace (migration input). */
function rawSection(ctx) {
    const descriptor = ctx.settings.describe().find(row => row.ns === MODEL_ROUTER_SETTINGS_NAMESPACE);
    return (descriptor?.user ?? {});
}
/** Plugin entry: mount Settings, the policy listeners/tools, and Web routes. */
export function apply(ctx, config = {}) {
    const settings = ctx.settings.register(MODEL_ROUTER_SETTINGS_NAMESPACE, Config, {
        base: config,
        applies: 'live',
        validate: (value) => { resolveConfig(migrateConfig(value).value); },
    });
    const resolveApiKey = async (ref) => {
        const hit = await ctx.credentials.resolve(credentialRef(ref));
        if (hit === undefined)
            throw new ModelRouterError('CREDENTIAL_MISSING', `no credential value for "${ref}"`);
        return hit.value;
    };
    let disposeModelRoute;
    let disposeImageGen;
    let disposeRuleListener;
    let disposeFallbackListener;
    /**
     * Rule id → exact-validated selection. The inbox hot path must not await:
     * the agent loop snapshots the request model immediately after the event.
     */
    const validatedTargets = new Map();
    /**
     * Rule id → exact-validated fallback selection (present only when the rule
     * declares a fallback AND that fallback validates against the live catalog).
     */
    const validatedFallbacks = new Map();
    let validationEpoch = 0;
    /**
     * Agents whose session has already been diverted by a fallback this run.
     * Fallback is intentionally one-shot per agent: after the header is
     * rewritten, the failing rule no longer matches, and we never chain a
     * fallback-of-a-fallback even if the fallback itself later fails.
     */
    const fallbackedAgents = new WeakSet();
    /**
     * Subagent model-selection assembly. Subagents are created through
     * `parent.ctx.agents.create()` and do NOT pass through the api-proxy's
     * `installSelection`, so the agent loop's `agent/request` waterfall has no
     * selection to apply: a rule-validated `request/header` is written to the
     * child session but the actual request falls back to the inherited agent
     * `options` (typically the parent's creation-time default).
     *
     * Installing the official selection here makes the child behave exactly
     * like a mainline session: `system-prompt/assemble` snapshots
     * `selection.current` (which falls back to the session `request/header`)
     * and `agent/request` overrides the seed config with it — so a keyword
     * rule takes effect on the subagent's FIRST request.
     */
    const subagentSelections = new WeakMap();
    const subagentSelectionDisposers = new Set();
    const installSubagentSelection = (agent) => {
        if (subagentSelections.has(agent))
            return;
        // Mainline sessions already carry api-proxy's installSelection; a second
        // assembly would fight it. Only subagent children need the repair.
        if (agent.session.header.origin !== 'subagent')
            return;
        const selection = {
            get current() {
                const logged = agent.session.requestHeader()?.config;
                if (logged === undefined)
                    return undefined;
                return {
                    provider: logged.provider,
                    model: logged.model,
                    ...(logged.reasoningEffort === undefined ? {} : { reasoningEffort: ReasoningEffortId(logged.reasoningEffort) }),
                };
            },
            assembled: undefined,
        };
        const disposeInstalled = installModelSelection(agent.ctx, selection);
        const dispose = () => {
            disposeInstalled();
            subagentSelectionDisposers.delete(dispose);
        };
        subagentSelections.set(agent, dispose);
        subagentSelectionDisposers.add(dispose);
    };
    /** Latest in-memory-migrated, validated config; re-read on every use. */
    const current = () => {
        try {
            return resolveConfig(migrateConfig(rawSection(ctx)).value);
        }
        catch (error) {
            ctx.logger.warn('dsh-model-router: keeping the last good configuration after an invalid settings section');
            ctx.logger.warn(error instanceof Error ? error.message : String(error));
            return undefined;
        }
    };
    /** Replace the complete routing cache only when this validation is current. */
    const validateRuleTargets = async (cfg) => {
        const epoch = ++validationEpoch;
        const next = new Map();
        const nextFallbacks = new Map();
        for (const rule of cfg.rules) {
            if (!rule.enabled)
                continue;
            try {
                const resolved = await resolveTarget(ctx.llm, { ...rule.target }, undefined, cfg.mediaIds);
                next.set(rule.id, resolved.selection);
            }
            catch (error) {
                const code = error instanceof ModelRouterError ? error.code : 'UNKNOWN';
                ctx.logger.warn('dsh-model-router: rule "%s" will not route until its target validates (%s)', rule.id, code);
            }
            if (rule.fallback !== undefined) {
                try {
                    const resolved = await resolveTarget(ctx.llm, { ...rule.fallback }, undefined, cfg.mediaIds);
                    nextFallbacks.set(rule.id, resolved.selection);
                }
                catch (error) {
                    const code = error instanceof ModelRouterError ? error.code : 'UNKNOWN';
                    ctx.logger.warn('dsh-model-router: rule "%s" fallback will not engage until it validates (%s)', rule.id, code);
                }
            }
        }
        if (epoch !== validationEpoch)
            return;
        validatedTargets.clear();
        for (const [id, target] of next)
            validatedTargets.set(id, target);
        validatedFallbacks.clear();
        for (const [id, target] of nextFallbacks)
            validatedFallbacks.set(id, target);
    };
    const reconcile = () => {
        disposeModelRoute?.();
        disposeModelRoute = undefined;
        disposeImageGen?.();
        disposeImageGen = undefined;
        disposeRuleListener?.();
        disposeRuleListener = undefined;
        disposeFallbackListener?.();
        disposeFallbackListener = undefined;
        const cfg = current();
        if (cfg === undefined)
            return;
        if (cfg.enabled && cfg.rules.length > 0) {
            void validateRuleTargets(cfg);
            disposeRuleListener = ctx.on('agent/inbox/inserted', (payload) => {
                const { agent, message } = payload;
                if (message.source.kind !== 'user')
                    return;
                const text = message.content.filter(block => block.type === 'text').map(block => block.text).join(' ').trim();
                if (text.length === 0)
                    return;
                // Subagents bypass api-proxy's installSelection, so their
                // agent/request waterfall never applies the rule-validated header.
                // Install the official selection assembly lazily (idempotent) so the
                // child's first request honors the header like a mainline session.
                const hit = evaluateRules(cfg.rules, text, { caseSensitive: cfg.matchCase }, cfg.enabled);
                if (hit === undefined)
                    return; // no-match: never touch the session
                const target = validatedTargets.get(hit.id);
                if (target === undefined) {
                    ctx.logger.warn('dsh-model-router: rule "%s" is not validated for session %s; session unchanged', hit.id, String(agent.id));
                    return;
                }
                installSubagentSelection(agent);
                applySelection(agent, target);
                ctx.logger.info('dsh-model-router: keyword rule "%s" routed session %s to %s/%s%s', hit.id, String(agent.id), target.provider, target.model, target.reasoningEffort === undefined ? '' : ` (${target.reasoningEffort})`);
            });
            // Fallback: when a request riding one of our rule targets fails with a
            // stable verdict (quota / auth / credentials), rewrite the session
            // header to the rule's fallback so the NEXT request rides the fallback
            // route instead of the same wall. One-shot per agent; never chains.
            disposeFallbackListener = ctx.on('agent/request-error', (payload, next) => {
                const engage = () => {
                    const currentSel = payload.agent.session.requestHeader()?.config;
                    if (currentSel === undefined)
                        return Promise.resolve(undefined);
                    const current = {
                        provider: currentSel.provider,
                        model: currentSel.model,
                        ...(currentSel.reasoningEffort === undefined ? {} : { reasoningEffort: String(currentSel.reasoningEffort) }),
                    };
                    if (fallbackedAgents.has(payload.agent))
                        return Promise.resolve(undefined);
                    const hit = fallbackRuleFor(cfg.rules, current, {
                        code: payload.failure.code,
                        ...(payload.failure.status === undefined ? {} : { status: payload.failure.status }),
                    });
                    if (hit === undefined || hit.fallback === undefined)
                        return Promise.resolve(undefined);
                    const validated = validatedFallbacks.get(hit.id);
                    if (validated === undefined) {
                        ctx.logger.warn('dsh-model-router: fallback of rule "%s" is not validated; session %s unchanged', hit.id, String(payload.agent.id));
                        return Promise.resolve(undefined);
                    }
                    fallbackedAgents.add(payload.agent);
                    applySelection(payload.agent, validated);
                    ctx.logger.warn('dsh-model-router: request-error on %s/%s (%s); session %s diverted to fallback %s/%s%s', current.provider, current.model, payload.failure.code, String(payload.agent.id), validated.provider, validated.model, validated.reasoningEffort === undefined ? '' : ` (${validated.reasoningEffort})`);
                    return Promise.resolve(undefined);
                };
                return engage().then(() => next());
            });
        }
        if (cfg.enabled) {
            const decision = modelRouteRegistration({ enabled: cfg.agentSwitch.enabled, allow: cfg.agentSwitch.allow });
            if (decision.register) {
                disposeModelRoute = ctx.tools.register(createModelRouteTool({
                    allowlist: () => cfg.agentSwitch.allow,
                    resolveTarget: (target, signal) => resolveTarget(ctx.llm, target, signal, cfg.mediaIds),
                    apply: (agent, selection) => { applySelection(agent, selection); },
                }));
            }
            else if (decision.warning !== undefined) {
                ctx.logger.warn('dsh-model-router: %s', decision.warning.message);
            }
        }
        if (cfg.mediaProviders.length > 0) {
            disposeImageGen = ctx.tools.register(createImageGenTool({
                channels: () => cfg.mediaProviders.map(provider => ({
                    id: provider.id,
                    name: provider.name,
                    capabilities: [...provider.capabilities],
                    adapter: provider.adapter,
                    baseUrl: provider.baseUrl,
                    credential: provider.credential,
                    models: provider.models,
                    allowedResultHosts: provider.allowedResultHosts,
                    ...(provider.defaultSize === undefined ? {} : { defaultSize: provider.defaultSize }),
                })),
                resolveApiKey,
            }));
        }
    };
    try {
        reconcile();
    }
    catch (error) {
        ctx.logger.warn('dsh-model-router: initial reconcile failed: %s', error instanceof Error ? error.message : String(error));
    }
    const disposeWatch = settings.watch(() => {
        try {
            reconcile();
        }
        catch (error) {
            ctx.logger.warn('dsh-model-router: settings reconcile failed: %s', error instanceof Error ? error.message : String(error));
        }
    });
    // Provider topology changes re-read the live registry on the next
    // execution (and refresh the UI through the remote event fan-out).
    const disposeAdaptersUpdated = ctx.on('llm/adapters-updated', () => {
        try {
            reconcile();
        }
        catch (error) {
            ctx.logger.warn('dsh-model-router: adapter-topology reconcile failed: %s', error instanceof Error ? error.message : String(error));
        }
    });
    // K3 sometimes copies agent scratch work into ordinary assistant text even
    // though its API also supports reasoning_content. Add model-specific prompt
    // guidance at the official assembly boundary; never hide or relabel output.
    const disposeK3VisibleOutputPolicy = ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
        return withK3VisibleOutputPolicy(await next());
    });
    const backend = new ModelRouterWebBackend(ctx, {
        agents: () => new Map(ctx.agents.list().map(agent => [String(agent.id), agent])),
        resolveTarget: (target, signal) => resolveTarget(ctx.llm, target, signal, current()?.mediaIds),
        legacyProviderIds: () => new Set(current()?.mediaIds ?? []),
        features: () => ({ modelRouteRegistered: disposeModelRoute !== undefined, imageGenRegistered: disposeImageGen !== undefined }),
        artifactRoots: () => [
            ...new Set([
                ...ctx.agents.list().map(agent => artifactRootFor(agent)),
                defaultArtifactRoot(),
            ]),
        ],
    });
    installModelRouterWeb(ctx, backend);
    ctx.logger.info('dsh-model-router %s ready: thin router (settings %s, artifacts %s)', PLUGIN_VERSION, SETTINGS_ROUTE, ARTIFACTS_ROUTE);
    return () => {
        disposeWatch();
        disposeAdaptersUpdated();
        disposeK3VisibleOutputPolicy();
        disposeModelRoute?.();
        disposeImageGen?.();
        disposeRuleListener?.();
        disposeFallbackListener?.();
        for (const dispose of [...subagentSelectionDisposers])
            dispose();
    };
}
//# sourceMappingURL=index.js.map