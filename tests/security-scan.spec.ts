import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'

const run = promisify(execFile)
const ROOT = dirname(fileURLToPath(new URL('../package.json', import.meta.url)))
const SCRIPT = join(ROOT, 'scripts', 'check-secrets.mjs')
const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

async function fixture(content: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-model-router-secret-scan-'))
  tempDirs.push(root)
  await writeFile(join(root, 'fixture.txt'), content)
  return root
}

describe('repository secret scanner / 仓库敏感信息扫描器', () => {
  it('accepts documented credential references and obvious test placeholders / 接受凭据引用名和明确的测试占位符', async () => {
    const root = await fixture('VOLCENGINE_ARK_API_KEY\nfixture-web-secret-never-leaked\n')
    const result = await run(process.execPath, [SCRIPT, '--root', root, '--no-history'])
    expect(result.stdout).toContain('PASS')
  })

  it('rejects a high-confidence token and a local absolute path / 拒绝高可信令牌和本机绝对路径', async () => {
    const token = ['sk', 'live', '1234567890abcdefghijklmnop'].join('-')
    const localPath = ['', 'Users', 'alice', 'private', 'settings.yaml'].join('/')
    const root = await fixture(`${token}\n${localPath}\n`)

    await expect(run(process.execPath, [SCRIPT, '--root', root, '--no-history']))
      .rejects.toMatchObject({ code: 1 })
  })

  it('scans untracked non-ignored files before they are committed / 提交前也扫描未跟踪且未忽略的文件', async () => {
    const root = await fixture('safe reference / 安全引用\n')
    await run('git', ['init'], { cwd: root })
    await run('git', ['add', 'fixture.txt'], { cwd: root })
    const token = ['ghp', '1234567890abcdefghijklmnopqrstuv'].join('_')
    await writeFile(join(root, 'untracked.txt'), `${token}\n`)

    await expect(run(process.execPath, [SCRIPT, '--root', root, '--no-history']))
      .rejects.toMatchObject({ code: 1 })
  })
})
