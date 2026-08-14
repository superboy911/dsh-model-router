/**
 * Restricted result-URL downloads for media generation. Default policy:
 * https only, same host as the media API endpoint (plus explicitly allowed
 * result hosts), userinfo/ports rejected, every redirect hop re-validated
 * (max 3), private/reserved resolved addresses rejected, and a bounded
 * streaming body with idle/request timeouts. The real transport resolves DNS
 * first, rejects any private address, and pins the validated address in the
 * connection lookup so a rebind between check and connect cannot redirect the
 * request.
 * @module dsh-model-router/media/download
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { ModelRouterError } from "../errors.js";
/** Default maximum downloaded image bytes (20 MiB). */
export const DEFAULT_MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/**
 * Whether an IP literal is loopback, link-local, RFC1918, CGNAT, IPv6 local/
 * private/multicast, reserved, or an IPv4-mapped private address. Hostnames
 * are not classified here — the real transport classifies their resolved
 * addresses instead.
 */
export function isPrivateAddress(address) {
    const trimmed = address.trim().replace(/^\[|\]$/g, '').toLowerCase();
    if (trimmed.length === 0)
        return true;
    if (trimmed.includes(':')) {
        if (trimmed.startsWith('::ffff:'))
            return isPrivateAddress(trimmed.slice(7));
        if (trimmed === '::1' || trimmed === '::')
            return true;
        if (trimmed.startsWith('fc') || trimmed.startsWith('fd'))
            return true; // fc00::/7
        if (trimmed.startsWith('fe8') || trimmed.startsWith('fe9') || trimmed.startsWith('fea') || trimmed.startsWith('feb'))
            return true; // fe80::/10
        if (trimmed.startsWith('ff'))
            return true; // multicast
        return false;
    }
    const octets = trimmed.split('.').map(Number);
    if (octets.length !== 4 || octets.some(octet => !Number.isInteger(octet) || octet < 0 || octet > 255))
        return false; // hostname, not a literal — DNS path decides
    const [a, b, c] = octets;
    if (a === 0 || a === 10 || a === 127)
        return true;
    if (a === 100 && b >= 64 && b <= 127)
        return true; // 100.64/10 CGNAT
    if (a === 169 && b === 254)
        return true;
    if (a === 172 && b >= 16 && b <= 31)
        return true;
    if (a === 192 && b === 168)
        return true;
    if (a === 192 && b === 0 && c === 0)
        return true; // 192.0.0.0/24
    if (a === 198 && (b === 18 || b === 19))
        return true; // 198.18/15
    if (a >= 224)
        return true; // multicast + reserved
    return false;
}
function blocked(message) {
    return new ModelRouterError('MEDIA_DOWNLOAD_BLOCKED', message);
}
/**
 * Pure URL policy: https only, no userinfo, no custom port, host must be
 * explicitly allowed, and a private literal IP host is rejected outright.
 */
export function validateResultUrl(raw, policy) {
    let url;
    try {
        url = new URL(raw);
    }
    catch (error) {
        throw blocked(`result URL is not parseable: ${raw.slice(0, 80)}`);
    }
    if (url.protocol !== 'https:')
        throw blocked('result download requires an https URL');
    if (url.username.length > 0 || url.password.length > 0)
        throw blocked('result URLs must not carry credentials');
    if (url.port !== '')
        throw blocked('result URLs must use the default port');
    const host = url.hostname.toLowerCase();
    if (host.length === 0)
        throw blocked('result URL has no host');
    if (!policy.allowedHosts.has(host))
        throw blocked(`result host "${host}" is not allowed`);
    if (isPrivateAddress(host))
        throw blocked(`result host "${host}" is a private address`);
    return url;
}
/** Resolve every address of a hostname; any private address rejects. */
async function resolvePublicAddresses(host) {
    let results;
    try {
        results = await dnsLookup(host, { all: true });
    }
    catch (error) {
        throw blocked(`result host "${host}" could not be resolved`);
    }
    if (results.length === 0)
        throw blocked(`result host "${host}" resolved to no addresses`);
    for (const entry of results) {
        if (isPrivateAddress(entry.address))
            throw blocked(`result host "${host}" resolves to a private address`);
    }
    return results;
}
/**
 * Build a DNS callback that only returns addresses already validated above.
 * Node 20+ may request `all: true` for automatic family selection; honoring
 * that callback shape also lets Node fail over between the validated results.
 */
export function createPinnedLookup(addresses) {
    if (addresses.length === 0)
        throw new TypeError('at least one pinned address is required');
    const pinned = addresses.map(entry => ({ address: entry.address, family: entry.family }));
    return (_hostname, options, callback) => {
        if (options.all === true) {
            callback(null, pinned);
            return;
        }
        const first = pinned[0];
        callback(null, first.address, first.family);
    };
}
/**
 * The real hop transport: DNS-validated, address-pinned https requests via
 * node:https (SNI against the hostname, connection to the validated address).
 */
export function createHttpsTransport() {
    return {
        request: async (url, signal) => {
            const host = url.hostname;
            let pinned;
            if (!isPrivateAddress(host) && !host.includes(':')) {
                // hostname: resolve ALL addresses and reject any private one
                pinned = await resolvePublicAddresses(host);
            }
            else if (!isPrivateAddress(host)) {
                pinned = [{ address: host, family: 6 }];
            }
            else {
                throw blocked(`result host "${host}" is a private address`);
            }
            return new Promise((resolve, reject) => {
                const request = httpsRequest({
                    hostname: host,
                    servername: host,
                    port: 443,
                    method: 'GET',
                    path: `${url.pathname}${url.search}`,
                    headers: { accept: 'image/*' },
                    // Pin the validated address: a DNS rebind between check and connect
                    // cannot redirect this connection.
                    lookup: createPinnedLookup(pinned),
                }, (response) => {
                    const status = response.statusCode ?? 0;
                    const location = response.headers.location;
                    const contentType = response.headers['content-type'];
                    resolve({
                        status,
                        headers: {
                            ...(typeof location === 'string' && location.length > 0 ? { location } : {}),
                            ...(typeof contentType === 'string' && contentType.length > 0 ? { contentType } : {}),
                        },
                        readBody: (bodySignal) => {
                            const onAbort = () => { response.destroy(bodySignal.reason instanceof Error ? bodySignal.reason : new Error('aborted')); };
                            bodySignal.addEventListener('abort', onAbort, { once: true });
                            return (async function* () {
                                try {
                                    for await (const chunk of response) {
                                        yield typeof chunk === 'string' ? Buffer.from(chunk) : new Uint8Array(chunk);
                                    }
                                }
                                finally {
                                    bodySignal.removeEventListener('abort', onAbort);
                                }
                            })();
                        },
                        destroy: () => { response.destroy(); },
                    });
                });
                request.once('error', reject);
                const onAbort = () => { request.destroy(signal.reason instanceof Error ? signal.reason : new Error('aborted')); };
                signal.addEventListener('abort', onAbort, { once: true });
                request.end();
            });
        },
    };
}
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
/**
 * Download a generated image under the full policy: URL validation per hop,
 * bounded redirects, streamed size cap, and idle/request timeouts. The
 * external signal cancels immediately; internal timeouts surface as
 * MEDIA_DOWNLOAD_BLOCKED, the cap as MEDIA_TOO_LARGE.
 */
export async function downloadImageBytes(rawUrl, policy, transport, signal) {
    const maxBytes = policy.maxBytes ?? DEFAULT_MAX_IMAGE_BYTES;
    const maxRedirects = policy.maxRedirects ?? 3;
    const requestTimeoutMs = policy.requestTimeoutMs ?? 30000;
    const downloadTimeoutMs = policy.downloadTimeoutMs ?? 30000;
    let current = validateResultUrl(rawUrl, policy);
    for (let hop = 0; hop <= maxRedirects; hop++) {
        const hopController = new AbortController();
        const fused = signal === undefined ? hopController.signal : AbortSignal.any([signal, hopController.signal]);
        const requestTimer = setTimeout(() => { hopController.abort(new Error('request timeout')); }, requestTimeoutMs);
        let response;
        try {
            response = await transport.request(current, fused);
        }
        catch (error) {
            clearTimeout(requestTimer);
            if (signal?.aborted)
                throw error;
            if (fused.aborted)
                throw blocked('download request timed out');
            throw blocked(`download request failed for host "${current.hostname}"`);
        }
        finally {
            clearTimeout(requestTimer);
        }
        if (REDIRECT_STATUSES.has(response.status) && response.headers.location !== undefined) {
            response.destroy();
            if (hop === maxRedirects)
                throw blocked('too many redirects');
            current = validateResultUrl(new URL(response.headers.location, current).toString(), policy);
            continue;
        }
        if (response.status !== 200) {
            response.destroy();
            throw blocked(`download failed (HTTP ${response.status})`);
        }
        const chunks = [];
        let total = 0;
        let idleTimer = setTimeout(() => { hopController.abort(new Error('download idle timeout')); }, downloadTimeoutMs);
        try {
            for await (const chunk of response.readBody(fused)) {
                clearTimeout(idleTimer);
                idleTimer = setTimeout(() => { hopController.abort(new Error('download idle timeout')); }, downloadTimeoutMs);
                total += chunk.length;
                if (total > maxBytes) {
                    hopController.abort();
                    throw new ModelRouterError('MEDIA_TOO_LARGE', `downloaded image exceeds the ${maxBytes} byte cap`);
                }
                chunks.push(Buffer.from(chunk));
            }
        }
        catch (error) {
            if (signal?.aborted)
                throw error;
            if (error instanceof ModelRouterError)
                throw error;
            if (fused.aborted)
                throw blocked('download timed out');
            throw blocked('download stream failed');
        }
        finally {
            clearTimeout(idleTimer);
            response.destroy();
            hopController.abort();
        }
        return {
            bytes: Buffer.concat(chunks),
            ...(response.headers.contentType === undefined ? {} : { contentType: response.headers.contentType }),
        };
    }
    throw blocked('download ended without a response');
}
//# sourceMappingURL=download.js.map