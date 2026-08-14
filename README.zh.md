# dsh-model-router

[English](./README.md)

[![CI](https://github.com/superboy911/dsh-model-router/actions/workflows/ci.yml/badge.svg)](https://github.com/superboy911/dsh-model-router/actions/workflows/ci.yml)
[![版本](https://img.shields.io/badge/version-0.2.0-blue)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Node](https://img.shields.io/badge/node-%5E22.19.0%20%7C%7C%20%3E%3D24.0.0-brightgreen)](#运行要求)

`dsh-model-router` 是 DeepSeek Harness（DSH）的薄路由策略插件。模型提供方、
API 凭据、模型目录、模态能力和重试策略仍然只在 DSH 官方**模型**页面配置，
这是唯一入口。本插件在其上增加有序关键词路由、默认关闭且受白名单控制的
`model_route` 工具，以及与文字模型隔离的 `image_gen` 媒体通道。

> 当前版本：v0.2.0，已在 DSH 0.1.0-rc.6 验证。`image_gen` 仍是 Beta。
> 视频、音频和 3D 生成功能尚未实现。

## 能做什么

| 能力 | 实际行为 |
|---|---|
| 原生模型目录 | 读取 DSH 官方模型注册表中的启用及休眠提供方，不重复注册文字模型适配器 |
| 关键词规则 | 按顺序匹配、命中即停、禁用规则跳过；**未命中不改动会话** |
| 子代理路由（方案 X） | 仅为子代理补装 DSH 官方模型选择流水线，使命中的路由从子代理第一次请求起生效，同时不重复干预主会话 |
| 精确校验 | 写入会话模型头之前校验提供方、模型和可选推理强度 |
| `model_route` | 默认关闭，只向智能体暴露明确加入白名单的目标模型 |
| `image_gen` Beta | 调用隔离的兼容生图接口；校验结果域名，下载上限 20 MiB，只接受通过文件魔数确认的图片 |
| Kimi K3 输出约束 | 在路由确定后仅向 K3 加入提示约束，使草稿思考尽量留在提供方推理通道；插件不会靠猜测隐藏或重标响应块 |
| V1 配置迁移 | 只在内存中迁移，用户在设置页确认保存后才持久化 V2 |

插件不会再调用一个模型去“猜”该选谁，而是执行你在**设置 → 模型中枢**配置的
确定性规则。文字模型提供方和 API 凭据仍然留在 DSH 官方**模型**页面。

## 运行要求

- DeepSeek Harness 0.1.0-rc.6
- Node.js `^22.19.0` 或 `>=24.0.0`
- pnpm 11（仅开发或重新构建时需要）

## 从 GitHub 安装

```bash
git clone https://github.com/superboy911/dsh-model-router.git
cd dsh-model-router

# 如果要复现仓库中已经提交的构建产物，再执行这三行。
corepack enable
pnpm install --frozen-lockfile
pnpm build

# 将当前目录安装到 DSH web profile。
npm exec @deepseek-ai/dsh -- plugin --profile web add --force "$PWD"
```

安装后重启 DSH Web。手动运行 DSH 的用户可以执行：

```bash
npm exec @deepseek-ai/dsh -- web
```

如果你在 macOS 上已经通过自己的 LaunchAgent 管理 DSH，也可以重启自己的服务。
LaunchAgent 名称属于个人环境，本仓库不会创建或假定固定名称。

随后打开**设置 → 模型中枢**配置路由规则。文字模型提供方及其凭据只在 DSH
官方**模型**页面配置。

## 已验证的 Seedream 图片通道

文字模型负责理解请求并发起工具调用，Seedream 才负责实际生图。会话头里出现
DeepSeek 或 Qwen，只能说明是谁在调度，不能说明是谁生成了图片。成功的工具结果
会记录实际媒体提供方和图片模型。

请把真实密钥保存到 DSH Credentials，并命名为 `VOLCENGINE_ARK_API_KEY`。
不要把密钥值写进配置示例，更不要提交到 GitHub。

```yaml
model-router:
  mediaProviders:
    - id: volcengine-seedream
      name: 豆包 Seedream 5.0 Lite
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

火山方舟接口返回的签名图片地址位于上述 TOS 域名，因此需要加入结果域名白名单；
签名地址本身不能公开。

## 路由示例

```yaml
model-router:
  schemaVersion: 2
  enabled: true
  matchCase: false
  rules:
    - id: architecture-review
      enabled: true
      keywords: [架构, 重构]
      target:
        provider: deepseek-official
        model: deepseek-v4-pro
        reasoningEffort: high
  agentSwitch:
    enabled: false
    allow: []
```

未命中不改动会话：继续使用当前手动选择的模型，或由 DSH 默认模型接管。

## 开发与验证

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm pack:dry
```

`accept:models` 会真实调用外部模型，可能产生 API 费用，因此不会在 CI 中自动运行。

## 文档

- [配置参考](./docs/configuration.md)
- [架构说明](./docs/architecture.md)
- [脱敏 V2 示例](./examples/providers.example.json)
- [参与贡献](./CONTRIBUTING.md)
- [安全策略](./SECURITY.md)

## 安全边界

- 不得提交 API Key、DSH settings 文件、签名图片地址或生成产物。
- 生图结果只允许 HTTPS 和明确放行的域名；每次重定向都重新校验，并拒绝私网、
  保留地址和超限文件。
- 只有同时开启开关并配置非空白名单时，`model_route` 才能注册。

## 许可证

MIT © 2026 wenshan。详见 [LICENSE](./LICENSE)。
