# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| 0.2.x | Yes |
| 0.1.x | No |

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability. After the
repository is published, use
[GitHub Security Advisories](https://github.com/superboy911/dsh-model-router/security/advisories/new)
to send a private report. Include the affected version, reproduction steps,
impact, and the smallest sanitized example needed to understand the problem.

请不要在公开 Issue 中披露疑似漏洞。仓库发布后，请通过上面的 GitHub Security
Advisories 私下报告，并提供受影响版本、复现步骤、影响范围和最小脱敏样例。

## Sensitive information

Never attach or paste any of the following into an issue, pull request, log,
or screenshot:

- API keys, bearer tokens, or credential-store exports;
- DSH settings or credential files;
- signed image-result URLs;
- private provider endpoints, internal model names, or generated artifacts;
- local files that may contain customer or employer data.

If a credential is accidentally disclosed, revoke or rotate it at the
provider immediately. Removing it from the latest commit is not sufficient;
assume it has already been copied.

## Security boundaries

This plugin validates route targets before changing a session, keeps
`model_route` disabled unless an explicit allowlist is configured, and
restricts generated-image downloads by scheme, host, DNS result, redirect
count, size, and magic bytes. These controls do not replace review of provider
accounts, DSH configuration, or third-party plugin code.
