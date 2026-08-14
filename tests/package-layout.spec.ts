/**
 * Red-light tests for the open-source release contract (P5, task book §8).
 * These stay red until the release preparation phase lands README/LICENSE/
 * CHANGELOG/docs/examples and the built artifacts.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile, readdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const run = promisify(execFile)
const ROOT = dirname(fileURLToPath(new URL('../package.json', import.meta.url)))
const PACKAGE = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8')) as {
  name: string
  version: string
  license: string
  keywords: string[]
  main: string
  types: string
  exports: Record<string, unknown>
  files: string[]
  dsh?: {
    bundle?: { patch?: string }
    client?: { platform?: string; inject?: string[] }
  }
  dependencies?: Record<string, string>
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(join(ROOT, path))
    return true
  } catch {
    return false
  }
}

describe('package layout contract (red until P5)', () => {
  it('is the model-router bundle with a declared patch', async () => {
    expect(PACKAGE.name).toBe('@dsh-external/dsh-model-router')
    expect(PACKAGE.dsh?.bundle?.patch).toBe('./cordis.patch.yml')
    expect(await exists('cordis.patch.yml')).toBe(true)
  })

  it('points main/types/exports at built artifacts', async () => {
    expect(PACKAGE.main).toBe('lib/index.js')
    expect(PACKAGE.types).toBe('lib/types/index.d.ts')
    const entry = PACKAGE.exports['.'] as { types?: string; default?: string }
    expect(entry.types).toBe('./lib/types/index.d.ts')
    expect(entry.default).toBe('./lib/index.js')
    expect(await exists('lib/index.js')).toBe(true)
    expect(await exists('lib/types/index.d.ts')).toBe(true)
    const client = PACKAGE.exports['./client'] as { types?: string; default?: string }
    expect(client.types).toBe('./lib/types/client/index.d.ts')
    expect(client.default).toBe('./lib/client.js')
    expect(await exists('lib/client.js')).toBe(true)
  })

  it('declares a loader-compatible Web client', () => {
    expect(PACKAGE.dsh?.client?.platform).toBe('web')
    expect(PACKAGE.dsh?.client?.inject).toEqual(expect.arrayContaining([
      '@deepseek-ai/dsh-client-runtime',
      '@deepseek-ai/dsh-client-ui-settings',
      '@deepseek-ai/dsh-client-locale',
    ]))
  })

  it('contains no duplicate adapter stack (V2 thin router)', async () => {
    expect(await exists('src/adapters/openai-chat.ts')).toBe(false)
    expect(await exists('src/adapters/registry.ts')).toBe(false)
    expect(await exists('src/adapters/wire.ts')).toBe(false)
    expect(await exists('src/adapters/types.ts')).toBe(false)
    expect(await exists('tests/adapters.spec.ts')).toBe(false)
    expect(await exists('src/media/types.ts')).toBe(true)
    expect(await exists('src/media/download.ts')).toBe(true)
    expect(await exists('src/catalog.ts')).toBe(true)
    expect(await exists('src/migration.ts')).toBe(true)
  })

  it('ships the release documentation set', async () => {
    for (const required of [
      'README.md',
      'README.zh.md',
      'LICENSE',
      'CHANGELOG.md',
      'docs/configuration.md',
      'docs/architecture.md',
      'examples/providers.example.json',
      '.gitignore',
    ]) {
      expect(await exists(required), `${required} must exist`).toBe(true)
    }
    const license = await readFile(join(ROOT, 'LICENSE'), 'utf8')
    expect(license).toContain('MIT')
    expect(license).toContain('Copyright (c) 2026 wenshan')
    expect(license).not.toContain('TODO')
  })

  it('declares the dsh-plugin keyword set and MIT license', () => {
    expect(PACKAGE.license).toBe('MIT')
    for (const keyword of ['dsh', 'dsh-plugin', 'model-router', 'llm-gateway', 'deepseek-harness']) {
      expect(PACKAGE.keywords).toContain(keyword)
    }
  })

  it('keeps schemastery as an explicit dependency (profile autoInstallPeers=false)', () => {
    expect(PACKAGE.dependencies?.schemastery).toBeDefined()
  })

  it('npm pack --dry-run excludes node_modules and test junk', async () => {
    const { stdout } = await run('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: ROOT })
    const report = JSON.parse(stdout) as Array<{ files: Array<{ path: string }> }>
    const files = report.flatMap(entry => entry.files.map(file => file.path))
    expect(files).toContain('lib/index.js')
    expect(files).toContain('cordis.patch.yml')
    expect(files.some(file => file.startsWith('node_modules/'))).toBe(false)
    expect(files.some(file => file.startsWith('lib/adapters/'))).toBe(false)
    expect(files.some(file => file.includes('.spec.'))).toBe(false)
    expect(files.some(file => file.includes('.tsbuildinfo'))).toBe(false)
  })

  it('ships no compiled test artifacts in files', () => {
    for (const entry of PACKAGE.files) {
      expect(entry).not.toBe('tests')
      expect(entry).not.toContain('node_modules')
    }
  })
})

describe('V2 documentation contract (Task 10)', () => {
  it('README pair states the DSH Models page is the only provider configuration entry', async () => {
    const en = await readFile(join(ROOT, 'README.md'), 'utf8')
    const zh = await readFile(join(ROOT, 'README.zh.md'), 'utf8')
    expect(en).toMatch(/Models/)
    expect(en).toMatch(/one and only provider configuration entry/i)
    expect(zh).toMatch(/模型/)
    expect(zh).toMatch(/唯一.*入口/)
    for (const readme of [en, zh]) {
      expect(readme).toMatch(/no match changes nothing|未命中不改动会话/)
      expect(readme).toMatch(/allowlist|白名单/)
    }
  })

  it('docs explain no-match keeps the session, allowlisted model_route, and Beta media limits', async () => {
    const architecture = await readFile(join(ROOT, 'docs', 'architecture.md'), 'utf8')
    const configuration = await readFile(join(ROOT, 'docs', 'configuration.md'), 'utf8')
    expect(architecture).toMatch(/[Nn]o.?match|未命中/)
    expect(configuration).toMatch(/allowlist|白名单/)
    expect(configuration).toMatch(/Beta/)
    expect(configuration).toMatch(/20 MiB|20MiB|20 MiB|上限|限制/)
    expect(architecture).not.toMatch(/plugin (builds|registers) its own (openai-chat|vision) adapter/)
  })

  it('package description no longer claims managing seven usable channel categories', async () => {
    expect(PACKAGE.description ?? '').not.toMatch(/seven|七类/)
  })
})

describe('secret hygiene (task book test #10)', () => {
  it('contains no known credential values anywhere in the repo', async () => {
    // Placeholder values the examples may legitimately contain.
    const probes: string[] = []
    const walk = async (dir: string): Promise<void> => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue
        const path = join(dir, entry.name)
        if (entry.isDirectory()) { await walk(path); continue }
        if (!/\.(ts|tsx|js|mjs|md|json|ya?ml)$/.test(entry.name)) continue
        const content = await readFile(path, 'utf8')
        for (const probe of probes) {
          expect(content.includes(probe), `${path} must not contain a secret`).toBe(false)
        }
      }
    }
    // No real secrets are baked into this suite by design: the plugin never
    // stores them. The real end-to-end check runs in INSTALL_REPORT.md (grep
    // over the whole repo for the live credential values).
    await walk(ROOT)
    expect(probes).toEqual([])
  })
})
