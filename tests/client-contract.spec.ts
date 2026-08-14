import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

const ROOT = dirname(fileURLToPath(new URL('../package.json', import.meta.url)))

interface ClientEntry {
  factory: (require: (id: string) => unknown) => {
    inject?: string[]
    draftOf?: (value: Record<string, unknown>) => { media: Array<{ defaultSize?: string }> }
    valueOf?: (draft: unknown) => { mediaProviders?: Array<{ defaultSize?: string }> }
  }
}

async function loadBuiltClient(): Promise<ReturnType<ClientEntry['factory']>> {
  const source = await readFile(join(ROOT, 'lib', 'client.js'), 'utf8')
  let entry: ClientEntry | undefined
  const window = {
    __ModuleLoader__: {
      load(value: ClientEntry): void { entry = value },
    },
  }
  vm.runInNewContext(source, { window })
  if (entry === undefined) throw new Error('client artifact did not register with the DSH module loader')
  return entry.factory(() => ({}))
}

describe('browser client service contract', () => {
  it('declares every Cordis service it reads during startup and settings use', async () => {
    const client = await loadBuiltClient()

    expect(client.inject).toEqual(expect.arrayContaining([
      'slots',
      'locale',
      'connection',
      'remote',
      'sessions',
    ]))
  })

  it('loads the package that provides the remote client service', async () => {
    const manifest = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8')) as {
      dsh?: { client?: { inject?: string[] } }
    }

    expect(manifest.dsh?.client?.inject).toContain('@deepseek-ai/dsh-api-remotes')
  })

  it('preserves media defaultSize through the browser draft round trip', async () => {
    const client = await loadBuiltClient()
    expect(client).toHaveProperty('draftOf')
    expect(client).toHaveProperty('valueOf')
    const draft = client.draftOf!({
      schemaVersion: 2,
      mediaProviders: [{
        id: 'volcengine-seedream',
        name: 'Seedream',
        capabilities: ['image_gen'],
        adapter: 'openai-images',
        baseUrl: 'https://example.test/v1',
        credential: 'SEEDREAM_API_KEY',
        models: ['seedream'],
        allowedResultHosts: [],
        defaultSize: '1920x1920',
      }],
    })

    expect(draft.media[0]?.defaultSize).toBe('1920x1920')
    expect(client.valueOf!(draft).mediaProviders?.[0]?.defaultSize).toBe('1920x1920')
  })
})
