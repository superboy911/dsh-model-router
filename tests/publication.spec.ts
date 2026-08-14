import { readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = dirname(fileURLToPath(new URL('../package.json', import.meta.url)))
const PACKAGE = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8')) as {
  repository?: { type?: string; url?: string }
  bugs?: { url?: string }
  homepage?: string
  files?: string[]
}

async function exists(relativePath: string): Promise<boolean> {
  try {
    await stat(join(ROOT, relativePath))
    return true
  } catch {
    return false
  }
}

const PUBLIC_TEXT_FILES = [
  'README.md',
  'README.zh.md',
  'LICENSE',
  'CHANGELOG.md',
  'package.json',
  'docs/architecture.md',
  'docs/configuration.md',
  'examples/providers.example.json',
] as const

describe('public GitHub release contract', () => {
  it('uses the final superboy911 repository URLs', () => {
    expect(PACKAGE.repository).toEqual({
      type: 'git',
      url: 'git+https://github.com/superboy911/dsh-model-router.git',
    })
    expect(PACKAGE.bugs?.url).toBe('https://github.com/superboy911/dsh-model-router/issues')
    expect(PACKAGE.homepage).toBe('https://github.com/superboy911/dsh-model-router#readme')
  })

  it('contains no publication placeholders or local absolute paths', async () => {
    for (const relativePath of PUBLIC_TEXT_FILES) {
      const content = await readFile(join(ROOT, relativePath), 'utf8')
      expect(content, `${relativePath} contains a TODO placeholder`).not.toMatch(/TODO(?:_|\b)/)
      expect(content, `${relativePath} contains a local macOS path`).not.toMatch(/\/Users\//)
    }
  })

  it('does not expose internal solution labels as public product names', async () => {
    for (const relativePath of [...PUBLIC_TEXT_FILES, 'src/index.ts']) {
      const content = await readFile(join(ROOT, relativePath), 'utf8')
      expect(content, `${relativePath} exposes an internal solution label`).not.toMatch(/方案\s*X/i)
    }
  })

  it('excludes internal development records from publishable sources', async () => {
    expect(PACKAGE.files ?? []).not.toContain('.git')
    expect(await exists(join('docs', 'superpowers'))).toBe(false)
    expect(await exists(['ARCHITECTURE', 'NOTES.md'].join('_'))).toBe(false)
    expect(await exists('.dsh-model-router')).toBe(false)
  })

  it('documents the verified Seedream media channel unambiguously', async () => {
    const readme = await readFile(join(ROOT, 'README.md'), 'utf8')
    const chinese = await readFile(join(ROOT, 'README.zh.md'), 'utf8')
    for (const content of [readme, chinese]) {
      expect(content).toContain('volcengine-seedream')
      expect(content).toContain('doubao-seedream-5-0-lite-260128')
      expect(content).toContain('VOLCENGINE_ARK_API_KEY')
      expect(content).toContain('ark-acg-cn-beijing.tos-cn-beijing.volces.com')
    }
  })

  it('ships public security, contribution, and CI governance files', async () => {
    expect(await exists('SECURITY.md')).toBe(true)
    expect(await exists('CONTRIBUTING.md')).toBe(true)
    expect(await exists('.github/workflows/ci.yml')).toBe(true)
  })

  it('keeps CI offline from paid model acceptance and repository secrets', async () => {
    const workflow = await readFile(join(ROOT, '.github/workflows/ci.yml'), 'utf8')
    expect(workflow).toContain('22.19.0')
    expect(workflow).toContain('24.x')
    expect(workflow).not.toContain('accept:models')
    expect(workflow).not.toMatch(/secrets\s*\./i)
    expect(workflow).not.toMatch(/(?:DEEPSEEK|MOONSHOT|DASHSCOPE|VOLCENGINE).*API_KEY/)
  })
})
