# Contributing

Thank you for helping improve `dsh-model-router`.

## Development setup

Requirements:

- Node.js `^22.19.0` or `>=24.0.0`;
- pnpm 11.21.0 through Corepack;
- DeepSeek Harness 0.1.0-rc.6 peer packages from the lockfile.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

Keep changes focused. Routing policy, DSH provider registration, and media
generation are separate responsibilities; do not reintroduce a duplicate
text-model adapter stack into this plugin.

## Tests and generated files

- Add or update a test for every behavior change and verify that it fails for
  the intended reason before implementing the change.
- Run `pnpm test` and `pnpm build` before opening a pull request.
- `lib/` is committed for direct plugin installation. Commit the matching
  generated `lib/` changes whenever `src/` changes.
- Do not run `pnpm accept:models` in automated CI. It makes real provider calls
  and may consume paid quota.

## Credentials and examples

Never commit API keys, DSH settings files, credential exports, signed result
URLs, generated media, or private endpoints. Examples may contain credential
**reference names** such as `VOLCENGINE_ARK_API_KEY`, never values.

If a secret enters a commit, revoke it first, then clean the Git history before
publishing or asking for review.

## Pull requests

Describe:

1. the problem and intended behavior;
2. the affected DSH and Node versions;
3. the tests and build commands you ran;
4. any compatibility, security, or migration impact.

中文贡献说明：请保持改动范围清楚，行为变更先写失败测试；提交前运行完整测试和
构建。不得上传 API Key、DSH 配置、签名地址、生成图片或内部资料。
