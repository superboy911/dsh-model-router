#!/usr/bin/env node

import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const run = promisify(execFile)
const defaultRoot = dirname(fileURLToPath(new URL('../package.json', import.meta.url)))
const args = process.argv.slice(2)
const rootIndex = args.indexOf('--root')
const root = resolve(rootIndex >= 0 ? (args[rootIndex + 1] ?? '') : defaultRoot)
const includeHistory = !args.includes('--no-history')

const SAFE_LITERALS = new Set([
  // Public test sentinel that already exists in the first two Git commits.
  // 前两个 Git 提交中已经存在的公开测试哨兵，并非真实密钥。
  'sk-entry-secret',
])

const RULES = [
  { id: 'private-key / 私钥', pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
  { id: 'OpenAI-style token / OpenAI 风格令牌', pattern: /\bsk-[A-Za-z0-9_-]{12,}\b/g },
  { id: 'GitHub token / GitHub 令牌', pattern: /\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g },
  { id: 'Google API key / Google API 密钥', pattern: /\bAIza[0-9A-Za-z_-]{20,}\b/g },
  { id: 'AWS access key / AWS 访问密钥', pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { id: 'Volcengine access key / 火山引擎访问密钥', pattern: /\bAKLT[A-Za-z0-9]{16,}\b/g },
  { id: 'local macOS path / macOS 本机路径', pattern: /\/Users\/[A-Za-z0-9._-]+\//g },
  { id: 'local Linux home path / Linux 本机路径', pattern: /\/home\/[A-Za-z0-9._-]+\//g },
  { id: 'local file URL / 本机文件 URL', pattern: /file:\/\/\/(?:Users|home)\//g },
]

function scanText(text, source, findings) {
  for (const rule of RULES) {
    for (const match of text.matchAll(rule.pattern)) {
      const value = match[0]
      if (SAFE_LITERALS.has(value)) continue
      const line = text.slice(0, match.index ?? 0).split('\n').length
      findings.push(`${source}:${line} ${rule.id}`)
    }
  }
}

async function walk(directory, files) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.worktrees') continue
    const path = join(directory, entry.name)
    if (entry.isDirectory()) await walk(path, files)
    else if (entry.isFile()) files.push(path)
  }
}

async function trackedFiles() {
  try {
    const { stdout } = await run('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'buffer' })
    return stdout.toString('utf8').split('\0').filter(Boolean).map(path => join(root, path))
  } catch {
    const files = []
    await walk(root, files)
    return files
  }
}

const findings = []
for (const path of await trackedFiles()) {
  const bytes = await readFile(path)
  if (bytes.includes(0)) continue
  scanText(bytes.toString('utf8'), relative(root, path), findings)
}

if (includeHistory) {
  try {
    const { stdout } = await run('git', ['log', '--all', '--format=', '--no-ext-diff', '-p', '--', '.'], {
      cwd: root,
      maxBuffer: 64 * 1024 * 1024,
    })
    scanText(stdout, 'git-history / Git 历史', findings)
  } catch (error) {
    console.error(`ERROR: unable to scan Git history / 无法扫描 Git 历史：${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 2
  }
}

if (findings.length > 0) {
  console.error('FAIL: possible sensitive information found / 发现疑似敏感信息：')
  for (const finding of findings) console.error(`- ${finding}`)
  process.exitCode = 1
} else if (process.exitCode === undefined) {
  console.log('PASS: no high-confidence secrets or local absolute paths found / 未发现高可信密钥或本机绝对路径')
}
