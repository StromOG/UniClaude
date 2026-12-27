# Security Policy

## Reporting a Vulnerability

Please **do not** open public GitHub issues for suspected security bugs, credential leaks, or proxy bypasses.

Report vulnerabilities privately through GitHub Security Advisories:

- **Private Advisory**: <https://github.com/StromOG/UniClaude/security/advisories/new>

Include a clear reproduction, affected version (`uc-doctor` output with secrets redacted), and impact assessment.

## Security Model & Guarantees

Uni-Claude runs primarily as a local gateway and adheres to the following defaults:

- **Credential Redaction**: API keys are masked (`abcd••••wxyz` or `********`) across terminal commands (`/uni-keys`), server logs (`redact_sensitive_error_text`), config exports (unless `include_secrets=True` is requested explicitly), and DOM snapshots.
- **No Unintended Remote Exposure**: Admin routes (`/admin/*`), command execution (`/admin/api/commands/execute`), and the local MCP JSON-RPC endpoint (`POST /mcp`) enforce loopback client checks when Proxy Authentication is disabled.
- **Optional Bearer Auth**: Enable **Proxy Authentication** in Admin UI to protect `/v1/*` API endpoints with a bearer token.
- **Atomic Persistence & Cross-Process Locks**: `~/.uni-claude/.env`, `ecosystem.json`, and `quota_usage.json` use atomic temp-file writes, `InterprocessFileLock`, and `.bak` recovery to prevent partial writes or config corruption.
- **No Shell Injection in Command Routing**: Slash commands are parsed through `shlex.split` and dispatched to typed handlers (`CommandBackendPort`) rather than invoked in a shell.
- **Strict Quota & Fallback Boundaries**: Remaining provider balances are never invented, and `/uni-model` / alias resolution never silently switches to an unconfigured fallback model without explicit user intent or configured failover rules.
