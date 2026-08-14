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
import type { LookupFunction } from 'node:net';
/** Default maximum downloaded image bytes (20 MiB). */
export declare const DEFAULT_MAX_IMAGE_BYTES: number;
export interface ImageDownloadPolicy {
    /** Bare hostnames allowed for result URLs (endpoint host + configured hosts). */
    allowedHosts: ReadonlySet<string>;
    maxBytes?: number;
    requestTimeoutMs?: number;
    downloadTimeoutMs?: number;
    maxRedirects?: number;
}
/** One transport hop response (the real transport wraps node:https). */
export interface HopResponse {
    status: number;
    headers: {
        location?: string;
        contentType?: string;
    };
    readBody(signal: AbortSignal): AsyncIterable<Uint8Array>;
    destroy(): void;
}
/** Inject-able hop transport; the real one pins validated DNS addresses. */
export interface HopTransport {
    request(url: URL, signal: AbortSignal): Promise<HopResponse>;
}
/**
 * Whether an IP literal is loopback, link-local, RFC1918, CGNAT, IPv6 local/
 * private/multicast, reserved, or an IPv4-mapped private address. Hostnames
 * are not classified here — the real transport classifies their resolved
 * addresses instead.
 */
export declare function isPrivateAddress(address: string): boolean;
/**
 * Pure URL policy: https only, no userinfo, no custom port, host must be
 * explicitly allowed, and a private literal IP host is rejected outright.
 */
export declare function validateResultUrl(raw: string, policy: Pick<ImageDownloadPolicy, 'allowedHosts'>): URL;
/**
 * Build a DNS callback that only returns addresses already validated above.
 * Node 20+ may request `all: true` for automatic family selection; honoring
 * that callback shape also lets Node fail over between the validated results.
 */
export declare function createPinnedLookup(addresses: ReadonlyArray<{
    address: string;
    family: number;
}>): LookupFunction;
/**
 * The real hop transport: DNS-validated, address-pinned https requests via
 * node:https (SNI against the hostname, connection to the validated address).
 */
export declare function createHttpsTransport(): HopTransport;
/**
 * Download a generated image under the full policy: URL validation per hop,
 * bounded redirects, streamed size cap, and idle/request timeouts. The
 * external signal cancels immediately; internal timeouts surface as
 * MEDIA_DOWNLOAD_BLOCKED, the cap as MEDIA_TOO_LARGE.
 */
export declare function downloadImageBytes(rawUrl: string, policy: ImageDownloadPolicy, transport: HopTransport, signal?: AbortSignal): Promise<{
    bytes: Buffer;
    contentType?: string;
}>;
//# sourceMappingURL=download.d.ts.map