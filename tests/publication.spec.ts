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
  'LICENSE.zh-CN.md',
  'CHANGELOG.md',
  'CHANGELOG.zh.md',
  'CONTRIBUTING.md',
  'CONTRIBUTING.zh.md',
  'SECURITY.md',
  'SECURITY.zh.md',
  'CODE_OF_CONDUCT.md',
  'ROADMAP.md',
  'package.json',
  'docs/architecture.md',
  'docs/architecture.zh.md',
  'docs/configuration.md',
  'docs/configuration.zh.md',
  'docs/model-strategy.md',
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
    for (const required of [
      'SECURITY.md',
      'SECURITY.zh.md',
      'CONTRIBUTING.md',
      'CONTRIBUTING.zh.md',
      'CODE_OF_CONDUCT.md',
      'ROADMAP.md',
      '.github/workflows/ci.yml',
      '.github/workflows/codeql.yml',
      '.github/dependabot.yml',
      '.github/PULL_REQUEST_TEMPLATE.md',
    ]) {
      expect(await exists(required), `${required} must exist`).toBe(true)
    }
  })

  it('keeps CI offline from paid model acceptance and repository secrets', async () => {
    const workflow = await readFile(join(ROOT, '.github/workflows/ci.yml'), 'utf8')
    const codeql = await readFile(join(ROOT, '.github/workflows/codeql.yml'), 'utf8')
    const dependabot = await readFile(join(ROOT, '.github/dependabot.yml'), 'utf8')
    expect(workflow).toContain('22.19.0')
    expect(workflow).toContain('24.x')
    expect(workflow).toMatch(/fetch-depth:\s*0/)
    expect(workflow).toContain('pnpm check:secrets')
    expect(workflow).not.toContain('accept:models')
    expect(workflow).not.toMatch(/secrets\s*\./i)
    expect(workflow).not.toMatch(/(?:DEEPSEEK|MOONSHOT|DASHSCOPE|VOLCENGINE).*API_KEY/)
    expect(codeql).toContain("github.event.repository.visibility == 'public'")
    expect(dependabot).toContain('version-update:semver-major')
  })
})
