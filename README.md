# dsh-model-router

[中文说明](./README.zh.md)

[![CI](https://github.com/superboy911/dsh-model-router/actions/workflows/ci.yml/badge.svg)](https://github.com/superboy911/dsh-model-router/actions/workflows/ci.yml)
[![version](https://img.shields.io/badge/version-0.2.0-blue)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/node-%5E22.19.0%20%7C%7C%20%3E%3D24.0.0-brightgreen)](#requirements)

`dsh-model-router` is a thin routing-policy plugin for DeepSeek Harness (DSH).
The official DSH **Models** page remains the one and only provider configuration entry for credentials, catalogs, modalities, and retry policies. This plugin
adds ordered keyword routing, an allowlisted `model_route` tool that is off by
default, and an isolated `image_gen` media channel.

> Current status: v0.2.0, verified with DSH 0.1.0-rc.6. `image_gen` is Beta.
> Video, audio, and 3D generation are not implemented.

## What it does

| Capability | Behavior |
|---|---|
| Native model catalog | Reads active and dormant providers from the official DSH model registry; does not register duplicate text adapters |
| Keyword rules | Ordered, first match wins; disabled rules are skipped; **no match changes nothing** |
| Subagent routing | Installs DSH's official model-selection assembly only for subagent children, so a matched route governs the child's first request without duplicating mainline selection |
| Exact validation | Validates provider, model, and optional reasoning effort before a session header is written |
| `model_route` | Off by default; only explicitly allowlisted model targets are exposed |
| `image_gen` Beta | Calls an isolated OpenAI-compatible image endpoint, validates result hosts, downloads at most 20 MiB, and accepts magic-confirmed images only |
| Kimi K3 output discipline | Adds K3-only prompt guidance after route selection so scratch work stays in the provider reasoning channel; the plugin never hides or relabels response blocks |
| V1 migration | Migrates in memory and waits for an explicit settings-page save before persisting V2 |

The plugin does not decide model quality with another AI call. It uses
deterministic rules that you configure in **Settings → Model Hub**. Text-model
providers and API credentials stay on the official DSH **Models** page.

## Requirements

- DeepSeek Harness 0.1.0-rc.6
- Node.js `^22.19.0` or `>=24.0.0`
- pnpm 11 (for development or rebuilding)

## Install from GitHub

```bash
git clone https://github.com/superboy911/dsh-model-router.git
cd dsh-model-router

# Optional for users who want to reproduce the committed build.
corepack enable
pnpm install --frozen-lockfile
pnpm build

# Install this local checkout into the DSH web profile.
npm exec @deepseek-ai/dsh -- plugin --profile web add --force "$PWD"
```

Restart the DSH web process after installing. If you start DSH manually:

```bash
npm exec @deepseek-ai/dsh -- web
```

On macOS, users who already manage DSH with their own LaunchAgent may restart
that service instead. LaunchAgent names are user-specific and are not created
by this repository.

Open **Settings → Model Hub** to configure routing. Configure text-model
providers and their credentials only on the official DSH **Models** page.

## Verified Seedream image channel

The text model orchestrates the tool call; Seedream performs the image
generation. Seeing a text model such as DeepSeek or Qwen in the conversation
header does not mean that model generated the image. A successful tool result
records both the media provider and model.

Store the real key in DSH Credentials under the reference
`VOLCENGINE_ARK_API_KEY`. Do not paste a key into this file or commit it to
GitHub.

```yaml
model-router:
  mediaProviders:
    - id: volcengine-seedream
      name: Doubao Seedream 5.0 Lite
      capabilities: [image_gen]
      adapter: openai-images
      baseUrl: https://ark.cn-beijing.volces.com/api/v3
      credential: VOLCENGINE_ARK_API_KEY
      models:
        - doubao-seedream-5-0-lite-260128
      allowedResultHosts:
        - ark-acg-cn-beijing.tos-cn-beijing.volces.com
      defaultSize: 1920x1920
```

The TOS host is required because the Ark API returns a signed result URL on
that host. Do not publish the signed URL itself.

## Routing example

```yaml
model-router:
  schemaVersion: 2
  enabled: true
  matchCase: false
  rules:
    - id: architecture-review
      enabled: true
      keywords: [architecture, refactor]
      target:
        provider: deepseek-official
        model: deepseek-v4-pro
        reasoningEffort: high
  agentSwitch:
    enabled: false
    allow: []
```

No match changes nothing: the current manual selection or DSH default model
continues to govern the session.

## Development

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm pack:dry
```

`accept:models` performs opt-in live provider calls and is intentionally not
run by CI. It may consume paid API quota.

## Documentation

- [Configuration reference](./docs/configuration.md)
- [Architecture](./docs/architecture.md)
- [Sanitized V2 example](./examples/providers.example.json)
- [Contributing](./CONTRIBUTING.md)
- [Security policy](./SECURITY.md)

## Security boundaries

- Never commit API keys, DSH settings files, signed media URLs, or generated
  artifacts.
- Generated-image downloads are restricted to HTTPS and explicitly allowed
  hosts, reject private/reserved addresses, and validate every redirect.
- `model_route` is disabled unless both the switch and a non-empty allowlist
  are configured.

## License

MIT © 2026 wenshan. See [LICENSE](./LICENSE).
