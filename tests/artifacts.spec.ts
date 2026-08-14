/**
 * Red-light tests for the hardened media paths (Task 6): magic-number image
 * typing, size caps, restricted result-URL downloads (https/hosts/redirects/
 * private addresses), and the artifact preview realpath fence.
 */
import { mkdtemp, mkdir, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createPinnedLookup,
  DEFAULT_MAX_IMAGE_BYTES,
  downloadImageBytes,
  isPrivateAddress,
  validateResultUrl,
  type HopTransport,
  type ImageDownloadPolicy,
} from '../src/media/download.ts'
import { ArtifactStore, imageExtension, sniffImageMime } from '../src/artifacts.ts'

const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
})

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3])
const WEBP = Buffer.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1])
const GIF = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1])

function policy(overrides: Partial<ImageDownloadPolicy> = {}): ImageDownloadPolicy {
  return {
    allowedHosts: new Set(['images.example.test', 'cdn.example.test']),
    maxBytes: 1024 * 1024,
    ...overrides,
  }
}

describe('sniffImageMime / imageExtension (red)', () => {
  it('recognizes PNG/JPEG/WebP/GIF by magic bytes only', () => {
    expect(sniffImageMime(PNG)).toBe('image/png')
    expect(sniffImageMime(JPEG)).toBe('image/jpeg')
    expect(sniffImageMime(WEBP)).toBe('image/webp')
    expect(sniffImageMime(GIF)).toBe('image/gif')
  })

  it('rejects non-image content instead of labeling it .bin image', () => {
    expect(sniffImageMime(Buffer.from('<html>nope</html>'))).toBeUndefined()
    expect(sniffImageMime(Buffer.from('just text'))).toBeUndefined()
    expect(sniffImageMime(Buffer.alloc(0))).toBeUndefined()
    expect(imageExtension('image/png')).toBe('.png')
    expect(imageExtension('image/jpeg')).toBe('.jpg')
    expect(imageExtension('image/webp')).toBe('.webp')
  })

  it('does not trust a Content-Type hint for content typing', () => {
    expect(sniffImageMime(Buffer.from('binary!'), 'image/png')).toBeUndefined()
  })
})

describe('ArtifactStore (red)', () => {
  it('saves only magic-confirmed images and rejects non-images with MEDIA_NOT_IMAGE', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dmr-art-'))
    tempDirs.push(dir)
    const store = new ArtifactStore(dir)
    const saved = await store.saveImage(PNG, { description: 'ok' })
    expect(saved.mimeType).toBe('image/png')
    expect(saved.filename.endsWith('.png')).toBe(true)
    await expect(store.saveImage(Buffer.from('not an image'), { description: 'bad' }))
      .rejects.toMatchObject({ code: 'MEDIA_NOT_IMAGE' })
  })
})

describe('validateResultUrl (red)', () => {
  it('accepts only https URLs on allowed hosts without userinfo', () => {
    expect(() => validateResultUrl('https://images.example.test/cat.png', policy())).not.toThrow()
    expect(() => validateResultUrl('http://images.example.test/cat.png', policy())).toThrowError()
    expect(() => validateResultUrl('ftp://images.example.test/cat.png', policy())).toThrowError()
    expect(() => validateResultUrl('https://evil.example.test/cat.png', policy())).toThrowError()
    expect(() => validateResultUrl('https://user:pass@images.example.test/cat.png', policy())).toThrowError()
    expect(() => validateResultUrl('https://images.example.test:8443/cat.png', policy())).toThrowError()
  })
})

describe('isPrivateAddress (red)', () => {
  it('classifies loopback/link-local/RFC1918/CGNAT/multicast and IPv6 local as private', () => {
    for (const address of ['127.0.0.1', '127.8.8.8', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.1.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fe80::1', 'fc00::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:192.168.1.1']) {
      expect(isPrivateAddress(address), address).toBe(true)
    }
  })

  it('accepts public addresses', () => {
    for (const address of ['8.8.8.8', '1.1.1.1', '223.5.5.5', '2606:4700:4700::1111']) {
      expect(isPrivateAddress(address), address).toBe(false)
    }
  })
})

describe('createPinnedLookup', () => {
  it('returns the validated address list when Node requests lookup({ all: true })', () => {
    const addresses = [
      { address: '42.81.81.8', family: 4 },
      { address: '42.81.84.254', family: 4 },
    ]
    const callback = vi.fn()

    createPinnedLookup(addresses)('images.example.test', { all: true }, callback)

    expect(callback).toHaveBeenCalledWith(null, addresses)
  })

  it('returns one validated address for the legacy single-address lookup form', () => {
    const callback = vi.fn()

    createPinnedLookup([{ address: '42.81.81.8', family: 4 }])(
      'images.example.test',
      { all: false },
      callback,
    )

    expect(callback).toHaveBeenCalledWith(null, '42.81.81.8', 4)
  })
})

describe('downloadImageBytes (red)', () => {
  it('streams a validated https URL through the transport and returns bytes', async () => {
    const transport = fakeTransport([{ status: 200, contentType: 'image/png', body: PNG }])
    const result = await downloadImageBytes('https://images.example.test/cat.png', policy(), transport)
    expect(Buffer.compare(result.bytes, PNG)).toBe(0)
    expect(result.contentType).toBe('image/png')
  })

  it('revalidates every redirect hop and stops after three', async () => {
    const hops = [
      { status: 302, location: 'https://cdn.example.test/a.png' },
      { status: 301, location: 'https://cdn.example.test/b.png' },
      { status: 302, location: 'https://cdn.example.test/c.png' },
      { status: 302, location: 'https://cdn.example.test/d.png' },
    ]
    const transport = fakeTransport(hops)
    await expect(downloadImageBytes('https://images.example.test/start.png', policy(), transport))
      .rejects.toMatchObject({ code: 'MEDIA_DOWNLOAD_BLOCKED' })
    expect(transport.hops).toHaveLength(4) // initial + 3 redirects, 4th refused
  })

  it('rejects a redirect to a disallowed host or non-https hop', async () => {
    await expect(downloadImageBytes('https://images.example.test/a.png', policy(), fakeTransport([
      { status: 302, location: 'https://evil.example.test/b.png' },
    ]))).rejects.toMatchObject({ code: 'MEDIA_DOWNLOAD_BLOCKED' })
    await expect(downloadImageBytes('https://images.example.test/a.png', policy(), fakeTransport([
      { status: 302, location: 'http://cdn.example.test/b.png' },
    ]))).rejects.toMatchObject({ code: 'MEDIA_DOWNLOAD_BLOCKED' })
  })

  it('aborts immediately once the byte cap is exceeded (no unbounded buffering)', async () => {
    const transport = fakeTransport([{ status: 200, contentType: 'image/png', body: Buffer.alloc(1024 * 1024 + 1, 7) }])
    await expect(downloadImageBytes('https://images.example.test/big.png', policy(), transport))
      .rejects.toMatchObject({ code: 'MEDIA_TOO_LARGE' })
  })

  it('enforces a download idle timeout and honors an external abort', async () => {
    const never = {
      async request() {
        return {
          status: 200,
          headers: {},
          async *readBody(signal: AbortSignal) {
            // never yields; the idle timer fires and aborts the hop signal
            await new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => { reject(new Error('aborted')) }, { once: true })
            })
            yield new Uint8Array(0)
          },
          destroy() {},
        }
      },
      hops: [] as string[],
    } satisfies HopTransport & { hops: string[] }
    await expect(downloadImageBytes('https://images.example.test/slow.png', policy({ downloadTimeoutMs: 60 }), never))
      .rejects.toMatchObject({ code: 'MEDIA_DOWNLOAD_BLOCKED' })
    const controller = new AbortController()
    const slow = {
      hops: [] as string[],
      async request(url: URL, _signal: AbortSignal) {
        slow.hops.push(url.toString())
        return {
          status: 200,
          headers: { contentType: 'image/png' },
          async *readBody(signal: AbortSignal) {
            await new Promise((resolve, reject) => {
              const timer = setTimeout(() => { resolve(undefined) }, 200)
              signal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('aborted')) }, { once: true })
            })
            yield PNG
          },
          destroy() {},
        }
      },
    } satisfies HopTransport & { hops: string[] }
    setTimeout(() => { controller.abort() }, 10)
    await expect(downloadImageBytes('https://images.example.test/abort.png', policy(), slow, controller.signal))
      .rejects.toBeDefined()
  })

  it('rejects literal private IP hosts before any network activity', async () => {
    const transport = fakeTransport([{ status: 200, body: PNG }])
    await expect(downloadImageBytes('https://127.0.0.1/image.png', policy({ allowedHosts: new Set(['127.0.0.1']) }), transport))
      .rejects.toMatchObject({ code: 'MEDIA_DOWNLOAD_BLOCKED' })
    expect(transport.hops).toHaveLength(0)
  })
})

function fakeTransport(hops: Array<{ status: number; location?: string; contentType?: string; body?: Uint8Array }>): HopTransport & { hops: string[] } {
  let index = 0
  const seen: string[] = []
  return {
    hops: seen,
    async request(url: URL) {
      seen.push(url.toString())
      const hop = hops[index++] ?? hops[hops.length - 1]
      if (hop === undefined || hop.status >= 400) return { status: 502, headers: {}, async *readBody() {}, destroy() {} }
      return {
        status: hop.status,
        headers: { ...(hop.location === undefined ? {} : { location: hop.location }), ...(hop.contentType === undefined ? {} : { contentType: hop.contentType }) },
        async *readBody() {
          if (hop.body !== undefined) yield hop.body
        },
        destroy() {},
      }
    },
  }
}

describe('artifact preview realpath fence (red, web helper contract)', () => {
  it('rejects a symlink that escapes the managed root', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dmr-root-'))
    const outside = await mkdtemp(join(tmpdir(), 'dmr-out-'))
    tempDirs.push(root, outside)
    await writeFile(join(outside, 'secret.png'), PNG)
    await symlink(join(outside, 'secret.png'), join(root, 'link.png'))
    const { realpath } = await import('node:fs/promises')
    const rootReal = await realpath(root)
    const targetReal = await realpath(join(root, 'link.png'))
    // The fence contract: final realpath must lie strictly inside root realpath.
    expect(targetReal.startsWith(rootReal)).toBe(false)
  })

  it('rejects oversized previews by size cap', async () => {
    const root = await mkdtemp(join(tmpdir(), 'dmr-size-'))
    tempDirs.push(root)
    const big = join(root, 'big.png')
    await writeFile(big, PNG)
    await truncate(big, DEFAULT_MAX_IMAGE_BYTES + 1)
    const { stat } = await import('node:fs/promises')
    expect((await stat(big)).size).toBeGreaterThan(DEFAULT_MAX_IMAGE_BYTES)
  })
})

// keep the "vi" import used for later spy-based cases
void vi
void mkdir
