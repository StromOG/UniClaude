<div align="center">

<h1>
  <img src="assets/uni-claude-logo.png" alt="Uni-Claude" width="220"><br>
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="assets/uni-claude-wordmark-light.svg">
    <img src="assets/uni-claude-wordmark-dark.svg" alt="Uni-Claude" width="520">
  </picture>
</h1>

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-2e7d32.svg?style=for-the-badge)](https://github.com/StromOG/UniClaude/blob/main/LICENSE)
[![Python 3.14](https://img.shields.io/badge/python-3.14-3776ab.svg?style=for-the-badge&logo=python&logoColor=white)](https://www.python.org/downloads/)
[![Package Manager: uv](assets/package-manager-uv.svg)](https://github.com/astral-sh/uv)
[![Testing: Pytest](https://img.shields.io/badge/Testing-Pytest-ad1457.svg?style=for-the-badge)](https://github.com/pytest-dev/pytest)
[![Type Checker: Pyrefly](https://img.shields.io/badge/Type%20Checker-pyrefly-fdd835.svg?style=for-the-badge)](https://github.com/pyrefly-org/pyrefly)
[![Formatter: Ruff](https://img.shields.io/badge/Formatter-ruff-bf4b00.svg?style=for-the-badge)](https://github.com/astral-sh/ruff)
[![Logging: Loguru](https://img.shields.io/badge/logging-loguru-00695c.svg?style=for-the-badge)](https://github.com/Delgan/loguru)

[Quick Start](#quick-start) · [Commands & CLI](#slash-commands--unified-cli) · [Quota & Routing](#pooled-quota--smart-routing) · [Providers](#choose-a-provider) · [Integrations](#integrations) · [API](#use-the-api-directly) · [Docs](#documentation)

</div>

<p align="center">
  <em>Independent open-source project under <strong>AGPL-3.0-only</strong>. Not affiliated with or endorsed by Anthropic. Claude and Claude Code are trademarks of Anthropic.</em>
</p>

---

## Features

- **Unified `/uni-*` Command Ecosystem**: Switch models (`/um`), inspect pooled quotas (`/uq`), check status (`/us`), manage aliases (`/ua`), switch routing profiles, and run diagnostics from **Claude Code**, **MCP tools**, **terminal (`uni`)**, **Web Admin (`Ctrl+K`)**, and **Telegram/Discord bots** against a single shared state engine.
- **Zero-Token Proxy Inline Fast-Path**: Standalone `/uni*` commands typed in loopback `/v1/messages` sessions execute locally (`usage: 0 input / 0 output tokens`) with zero upstream API latency or token spend.
- **Pooled API Quota Visualizer & Sync**: Aggregates requests, input/output tokens, estimated costs, rate-limit headers, and official balances (**OpenRouter**, **DeepSeek**, **SiliconFlow**) across all configured API keys with shared-account deduplication and threshold cooldown alerts.
- **Smart Multi-Key Rotation & Routing Profiles**: 5 intent profiles (`fast`, `smart`, `balanced`, `economy`, `custom`), semantic model aliases (`fast`, `smart`, `coding`, `balanced`, `cheap`, `default`), circuit breakers, and preemptive multi-key + cross-provider failover so active work keeps running across rate limits and transient outages.
- **12 Supported Coding Harnesses**: [Claude Code](https://code.claude.com/docs/en/overview), [Codex](https://github.com/openai/codex), [Pi](https://github.com/earendil-works/pi), [OpenCode](https://github.com/anomalyco/opencode), [Cline](https://github.com/cline/cline), [Hermes](https://github.com/NousResearch/hermes-agent), [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), [Grok Build](https://github.com/xai-org/grok-build), [Muse Code](https://research.meta.ai/blog/introducing-muse-code-and-muse-spark-1-2/), [Aider](https://aider.chat/), [Antigravity CLI](https://antigravity.google/docs/getting-started/), and [VS Code Chat](https://code.visualstudio.com/), plus JetBrains ACP & Claude Desktop.
- **Silent Background Mode & Targeted Agent Auto-Start**: Run Uni-Claude with zero console windows (`silent` / `tray` / `terminal`), enable login auto-start, and toggle per-harness `PATH` shims (`~/.uni-claude/shims/`) that spin up the proxy automatically when you launch `claude`, `codex`, `aider`, and other CLIs.
- **Native Claude Commands & MCP Server**: Installs 43 Markdown slash commands into `~/.claude/commands/`, registers `mcpServers["uni-claude"]` in Claude Code & Claude Desktop, and serves JSON-RPC 2.0 MCP over HTTP (`POST /mcp`) and stdio (`uni mcp serve`).
- **Four Universal API Wire Protocols**: Expose any model via [Anthropic Messages](https://platform.claude.com/docs/en/api/messages) (`/v1/messages`), [OpenAI Chat Completions](https://platform.openai.com/docs/api-reference/chat/create) (`/v1/chat/completions`), [OpenAI Responses](https://platform.openai.com/docs/api-reference/responses/create) (`/v1/responses`), or [Google Gemini](https://ai.google.dev/api/generate-content) (`generateContent`).
- **76 Supported Providers**: Cloud, free-tier, OAuth subscription (ChatGPT & GitHub Copilot), coding plans, local servers (LM Studio, llama.cpp, Ollama, vLLM), and custom OpenAI/Anthropic-compatible endpoints — organized with Magpie-style category filters (`Vendors`, `Relays & Gateways`, `Coding Plans`, `Local`).
- **Magpie Profiles & Routing Groups**: Save full model/fallback/provider snapshots into one-click Profiles and build `group/<slug>` failover pools (`smart`, `order`, `rotate`, `usage`, `pace`) right inside **Models & Routing → Groups**.
- **Obsidian Vault Knowledge Base & AI Sources**: Connect your local Obsidian vault with an interactive link graph, TF-IDF RAG context injection, NotebookLM-style AI Research (**Fast research** / **Deep Research**, **Web** / **Vault + AI**), URL/file/text ingestion, and automatic bidirectional `[[wikilink]]` wiring into `Sources/Sources Index.md`.
- **Native Windows Launchers & Animated Startup**: Includes compiled zero-bloat native executables in [`launchers/`](launchers/) (`UniClaude.exe`, `UniClaude-Silent.exe`, `UniClaude-Tray.exe`, `UniClaude-Setup.exe`) with a Carbon + Rose splash screen, instant health polling, and graceful restart/close animations.
- **Revamped React Admin Web UI**: Default **Carbon + Rose** theme with FluxLines WebGL2 background, frosted/liquid glass options, live Analytics, KeyReveal API key vault, topbar active-model switcher, Integrations Hub, Code Sessions, and Live Logs.
- **Up to 90% Lower Token Usage**: Optional integration with [RTK](https://github.com/rtk-ai/rtk) and [Headroom](https://github.com/headroomlabs-ai/headroom).
- **Use From Your Phone**: Control sessions and switch models from [Discord](https://discord.com/) or [Telegram](https://telegram.org/), including voice notes transcribed via NVIDIA NIM or local [Whisper](https://github.com/openai/whisper).

> Free-tier availability and quotas are controlled by each upstream provider and may change at any time.

---

## Architecture

<p align="center">
  <img src="assets/how-it-works.svg" alt="UniClaude Architecture" width="100%">
</p>

<div align="center">
  <img src="assets/pic.png" alt="Claude Code running with Uni-Claude" width="700">
  <p><em>Claude Code running with Uni-Claude.</em></p>
</div>

<div align="center">
  <img src="assets/browser-code-session.png" alt="Native Codex browser session in Uni-Claude, showing model controls and a repository exploration" width="700">
  <p><em>A native browser Code Session in Uni-Claude.</em></p>
</div>

---

## Quick Start

<a id="install"></a>

### 1. Clone & Bootstrap

```bash
git clone https://github.com/StromOG/UniClaude.git
cd UniClaude
```

Windows PowerShell (syncs Python `3.14` environment with `uv`):

```powershell
.\scripts\setup.ps1
# One-step setup + auto-detect & configure your first API key
.\scripts\setup.ps1 -Key "<ANY_API_KEY>"
# Optional: install Playwright Chromium for E2E UI verification
.\scripts\setup.ps1 -WithPlaywright
```

macOS / Linux:

```bash
./scripts/setup.sh
# One-step setup + first API key
./scripts/setup.sh --key "<ANY_API_KEY>"
# Optional: Playwright Chromium
./scripts/setup.sh --with-playwright
```

To expose `uni`, `uni-claude`, and all `uc-*` commands globally from your editable checkout:

```powershell
# Windows PowerShell
$env:SETUPTOOLS_SCM_PRETEND_VERSION = "0.1.0"
uv tool install --editable . --force
```

```bash
# macOS / Linux
SETUPTOOLS_SCM_PRETEND_VERSION=0.1.0 uv tool install --editable . --force
```

### 2. One-Paste Smart Key Setup & Start

Uni-Claude automatically detects provider prefixes (`sk-ant-...`, `nvapi-...`, `gsk_...`, `sk-or-v1-...`, `AIza...`, `sk-proj-...`, etc.) and configures your first working model in one step — either in the Admin UI **Quick Add Key** bar or via CLI:

```bash
uni setup --key "<ANY_API_KEY>" --serve
```

Start the server anytime:

```bash
uni serve                 # Foreground server + opens Admin UI (http://127.0.0.1:8082/admin)
uni serve --no-browser    # Headless background-friendly launch
uni serve --daemon        # Detached background daemon
uc-server                 # Direct server alias
```

On Windows and macOS, `uc-desktop` launches the system tray / menu-bar controller.

### 3. Install Claude Commands, MCP & Silent Auto-Start

```bash
# Install 43 native /uni-* slash commands into ~/.claude/commands/ & register MCP
uni commands install

# Run silently with no terminal window & start at login
uni autostart mode silent
uni autostart enable

# Optional: auto-start Uni-Claude when launching specific coding CLIs (add ~/.uni-claude/shims to PATH)
uni autostart shim claude on
uni autostart shim codex on
```

### 4. Run Any Coding Agent

```bash
uc-claude       # Claude Code CLI
uc-codex        # OpenAI Codex CLI
uc-pi           # Pi Coding Agent
uc-opencode     # OpenCode
uc-cline        # Cline CLI
uc-hermes       # Hermes Agent
uc-dsh          # DeepSeek Harness Web
uc-grok         # Grok Build
uc-muse         # Muse Code
uc-aider        # Aider Pair Programmer
uc-agy          # Antigravity CLI
```

<div align="center">
  <img src="assets/admin-page.png" alt="Uni-Claude Admin UI" width="700">
</div>

---

## Slash Commands & Unified CLI

Every `/uni-*` command works across **Claude Code (`~/.claude/commands/`)**, **proxy inline fast-path (`/v1/messages`)**, **MCP (`uni_command`)**, **Web Admin (`Ctrl+K`)**, **terminal (`uni cmd` / `uni <subcommand>`)**, and **Telegram/Discord bots**:

| Primary Command | Aliases | Purpose |
| --- | --- | --- |
| `/uni-model [target]` | `/um`, `/umodel` | Switch active model (`fast`, `opus`, `coding`, `auto`, `previous`, `list`, `provider/model`) |
| `/uni-models [filter]` | — | List & search discovered models with context size & thinking badges |
| `/uni-alias [subcmd]` | `/ua` | Manage persistent aliases (`list`, `add <name> <ref>`, `remove <name>`, `set-default <name>`) |
| `/uni-quota [sync]` | `/uq` | Global pooled API quota, remaining credits, token & cost summary |
| `/uni-status` | `/us` | Active model, routing profile, providers, server uptime & endpoints |
| `/uni-help` | `/uh` | Complete command & alias directory |
| `/uni-profile <mode>` | — | Set routing profile (`fast`, `smart`, `balanced`, `economy`, `custom`) |
| `/uni-usage` | — | Requests, failed counts, input/output tokens, daily & monthly breakdown |
| `/uni-cost` | — | Estimated USD costs across providers & models |
| `/uni-limits` | `/ul` | Live rate-limit headroom, cooldowns & circuit breaker state |
| `/uni-keys` | `/uk` | Masked key inventory (`abcd••••wxyz`) and per-key health |
| `/uni-provider` | — | Inspect configured providers and active model affinity |
| `/uni-compare <a b>` | `/uc` | Side-by-side comparison of two models |
| `/uni-pin` / `/uni-favorite` / `/uni-recent` | `/up`, `/uf`, `/ur` | Pin priority models, manage favorites, view recent switches |
| `/uni-alerts` / `/uni-history` / `/uni-settings` | — | Threshold alerts with cooldowns, switch history, quick settings |
| `/uni-reset` / `/uni-sync` / `/uni-doctor` / `/uni-logs` | — | Clear cooldowns, sync live catalogs/quotas, inspect diagnostics & redacted logs |
| `/uni-version` / `/uni-about` / `/uni-shortcuts` / `/uni-quick` | `/uv` | Version, architecture info, shortcuts & contextual quick actions |

```bash
# Terminal equivalents
uni model                     # Interactive picker (TTY) or status
uni model use fast            # Switch via semantic/custom alias
uni quota sync                # Pull live balances + deduplicated pooled report
uni alias add work groq/llama-3.3-70b-versatile
uni cmd "/uc groq/llama-3.3-70b-versatile deepseek/deepseek-chat"
```

Full documentation: **[`docs/COMMANDS.md`](docs/COMMANDS.md)**

---

## Pooled Quota & Smart Routing

- **Shared-Account Deduplication**: Keys sharing the same provider account balance (`quota_scope == "account"`) are deduplicated in [`quota_tracker.py`](src/uni_claude/core/quota_tracker.py) so pooled totals never double-count limits.
- **Official vs. Estimated Data**: Queries live balance APIs for **OpenRouter**, **DeepSeek**, and **SiliconFlow**; displays response rate-limit headers and token-derived cost estimates clearly labeled as estimates for providers without balance APIs. Remaining quota is never fabricated.
- **Unified Configuration Source of Truth**: `~/.uni-claude/.env`, `~/.uni-claude/ecosystem.json`, and `~/.uni-claude/quota_usage.json` use atomic writes + `InterprocessFileLock` + `.bak` recovery so CLI, Web UI, MCP, and bots stay synchronized.

Deep dive: **[`docs/QUOTA_AND_ROUTING.md`](docs/QUOTA_AND_ROUTING.md)**

---

## Choose A Provider

1. Open a provider link below or copy any existing API key.
2. Paste into **Quick Add Key** in Admin UI (`http://127.0.0.1:8082/admin`) or run `uni setup --key "<KEY>"`.
3. For OpenAI / ChatGPT or GitHub Copilot subscriptions, use **Providers → OAuth providers → Connect**.
4. Optionally add ordered **Fallback Models** or enable multi-key pools in **Model Config** for seamless failover.

<details>
<summary><strong>Provider catalog (61 built-in + custom OpenAI/Anthropic endpoints)</strong></summary>

| Provider | Admin UI setting | Example `MODEL` |
| --- | --- | --- |
| [NVIDIA NIM](https://build.nvidia.com/settings/api-keys) | `NVIDIA_NIM_API_KEY` | `nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b` |
| [OpenRouter](https://openrouter.ai/keys) | `OPENROUTER_API_KEY` | `open_router/openrouter/free` |
| [Groq](https://console.groq.com/keys) | `GROQ_API_KEY` | `groq/llama-3.3-70b-versatile` |
| [ClinePass](https://docs.cline.bot/getting-started/clinepass) | `CLINE_API_KEY` | `cline_pass/cline-pass/kimi-k3` |
| [OpenAI / ChatGPT](https://learn.chatgpt.com/docs/auth) | Connect ChatGPT in Admin UI | `openai/<model-id>` |
| [OpenAI API](https://platform.openai.com/api-keys) | `OPENAI_API_KEY` | `openai_api/gpt-5.6-sol` |
| [GitHub Copilot](https://docs.github.com/en/copilot/how-tos/copilot-sdk/auth/authenticate) | Connect GitHub Copilot in Admin UI | `github_copilot/<model-id>` |
| [xAI (Grok)](https://console.x.ai/team/default/api-keys) | `XAI_API_KEY` | `xai/grok-4.5` |
| [Alibaba Cloud](https://www.alibabacloud.com/help/en/model-studio/get-api-key) | `ALIBABA_CLOUD_API_KEY` | `alibaba_cloud/<model-id>` |
| [QwenCloud Token Plan](https://home.qwencloud.com/api-keys) | `QWENCLOUD_API_KEY` | `qwencloud/qwen3.7-plus` |
| [QwenCloud Coding Plan](https://home.qwencloud.com/api-keys) | `QWENCLOUD_CODING_API_KEY` | `qwencloud_coding/qwen3.7-plus` |
| [Together AI](https://api.together.ai/settings/api-keys) | `TOGETHER_API_KEY` | `together/zai-org/GLM-5.2` |
| [DeepInfra](https://deepinfra.com/dash/api_keys) | `DEEPINFRA_API_KEY` | `deepinfra/deepseek-ai/DeepSeek-V4-Flash` |
| [SiliconFlow](https://cloud.siliconflow.com/account/ak) | `SILICONFLOW_API_KEY` | `siliconflow/Qwen/Qwen3-32B` |
| [Nebius Token Factory](https://tokenfactory.nebius.com/project/api-keys) | `NEBIUS_API_KEY` | `nebius/Qwen/Qwen3-30B-A3B` |
| [Chutes](https://chutes.ai/docs/getting-started/authentication) | `CHUTES_API_KEY` | `chutes/Qwen/Qwen3-32B-TEE` |
| [Featherless AI](https://featherless.ai/account/api-keys) | `FEATHERLESS_API_KEY` | `featherless/Qwen/Qwen3-32B` |
| [Agnes AI](https://agnes-ai.com/) | `AGNES_API_KEY` | `agnes/agnes-2.0-flash` |
| [ZenMux](https://zenmux.ai/platform/pay-as-you-go) | `ZENMUX_API_KEY` | `zenmux/deepseek/deepseek-v4-flash-free` |
| [W&B Inference](https://wandb.ai/settings) | `WANDB_API_KEY` | `wandb/openai/gpt-oss-20b` |
| [Anthropic](https://platform.claude.com/settings/keys) | `ANTHROPIC_API_KEY` | `anthropic/<model-id>` |
| [Azure OpenAI](https://learn.microsoft.com/azure/foundry/openai/how-to/chatgpt) | `AZURE_OPENAI_API_KEY` and `AZURE_OPENAI_BASE_URL` | `azure_openai/<deployment-name>` |
| [Google AI Studio (Gemini)](https://aistudio.google.com/apikey) | `GEMINI_API_KEY` | `gemini/models/gemini-3.1-flash-lite` |
| [Google Vertex AI](https://cloud.google.com/vertex-ai/generative-ai/docs/start/openai) | `VERTEX_PROJECT_ID` + ADC | `vertex/google/gemini-3.5-flash` |
| [DeepSeek](https://platform.deepseek.com/api_keys) | `DEEPSEEK_API_KEY` | `deepseek/deepseek-chat` |
| [Mistral La Plateforme](https://console.mistral.ai/) | `MISTRAL_API_KEY` | `mistral/devstral-small-latest` |
| [Mistral Codestral](https://console.mistral.ai/) | `CODESTRAL_API_KEY` | `mistral_codestral/codestral-latest` |
| [OpenCode Zen](https://opencode.ai/auth) | `OPENCODE_API_KEY` | `opencode_zen/gpt-5.3-codex` |
| [OpenCode Go](https://opencode.ai/auth) | `OPENCODE_API_KEY` | `opencode_go/minimax-m2.7` |
| [Vercel AI Gateway](https://vercel.com/docs/ai-gateway/models-and-providers) | `AI_GATEWAY_API_KEY` | `vercel/openai/gpt-5.5` |
| [Amazon Bedrock](https://console.aws.amazon.com/bedrock/) | `AWS_BEARER_TOKEN_BEDROCK` | `bedrock/openai.gpt-oss-120b` |
| [Hugging Face Inference Providers](https://huggingface.co/settings/tokens) | `HUGGINGFACE_API_KEY` | `huggingface/Qwen/Qwen3-Coder-480B-A35B-Instruct:fastest` |
| [Cohere](https://dashboard.cohere.com/api-keys) | `COHERE_API_KEY` | `cohere/command-a-plus-05-2026` |
| [Wafer](https://wafer.ai/) | `WAFER_API_KEY` | `wafer/DeepSeek-V4-Pro` |
| [Kimi API](https://platform.moonshot.ai/console/api-keys) | `KIMI_API_KEY` | `kimi/kimi-k2.5` |
| [Kimi Code](https://www.kimi.com/code/console) | `KIMI_CODE_API_KEY` | `kimi_code/k3` |
| [MiniMax](https://platform.minimax.io/user-center/basic-information/interface-key) | `MINIMAX_API_KEY` | `minimax/MiniMax-M3` |
| [Cerebras Inference](https://cloud.cerebras.ai/) | `CEREBRAS_API_KEY` | `cerebras/gpt-oss-120b` |
| [SambaNova](https://cloud.sambanova.ai/apis) | `SAMBANOVA_API_KEY` | `sambanova/Meta-Llama-3.3-70B-Instruct` |
| [Kilo.ai](https://kilo.ai) | `KILO_API_KEY` | `kilo/kilo-auto/free` |
| [Fireworks AI](https://fireworks.ai/account/api-keys) | `FIREWORKS_API_KEY` | `fireworks/accounts/fireworks/models/llama-v3p3-70b-instruct` |
| [Novita AI](https://novita.ai/settings/key-management) | `NOVITA_API_KEY` | `novita/deepseek/deepseek-v4-flash-0731` |
| [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/) | `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` | `cloudflare/@cf/moonshotai/kimi-k2.6` |
| [Z.ai Coding Plan](https://z.ai/manage-apikey/apikey-list) | `ZAI_API_KEY` | `zai/glm-5.2` |
| [Z.ai API (pay as you go)](https://z.ai/manage-apikey/apikey-list) | `ZAI_API_KEY` | `zai_api/glm-4.7-flash` |
| [TokenRouter](https://www.tokenrouter.com/) | `TOKENROUTER_API_KEY` | `tokenrouter/moonshotai/kimi-k3-free` |
| [NaraRoute](https://router.bynara.id/) | `NARAROUTE_API_KEY` | `nararoute/kimi-k3-free` |
| [Poolside AI](https://platform.poolside.ai/) | `POOLSIDE_API_KEY` | `poolside/poolside/laguna-s-2.1` |
| [LLM7.io](https://dash.llm7.io/) | `LLM7_API_KEY` | `llm7/default` |
| [Scaleway](https://console.scaleway.com/iam/api-keys) | `SCW_SECRET_KEY` | `scaleway/deepseek/deepseek-v4-flash` |
| [Lightning AI](https://lightning.ai/) | `LIGHTNING_API_KEY` | `lightning/lightning-ai/Qwen3.8-27B` |
| [Experiential Labs](https://platform.experientiallabs.ai/) | `EXPLABS_API_KEY` | `experiential/union-alpha` |
| [Cheaper Inference](https://cheaperinference.com/signup) | `CHEAPER_INFERENCE_API_KEY` | `cheaperinference/gpt-5.4-mini` |
| [OrcaRouter](https://www.orcarouter.ai/) | `ORCAROUTER_API_KEY` | `orcarouter/deepseek/deepseek-v4-flash-free` |
| [Atlas Cloud](https://console.atlascloud.ai/api-keys) | `ATLASCLOUD_API_KEY` | `atlascloud/deepseek-ai/deepseek-v4-flash` |
| [xKiro](https://xkiro.com/) | `XKIRO_API_KEY` | `xkiro/qwen/qwen3.7-flash:free` |
| [Opper](https://platform.opper.ai/) | `OPPER_API_KEY` | `opper/claude-sonnet-4-6` |
| [Ollama Cloud](https://ollama.com/settings/keys) | `OLLAMA_API_KEY` | `ollama_cloud/qwen3-coder:480b` |
| [LM Studio](https://lmstudio.ai/) | `LM_STUDIO_BASE_URL` | `lmstudio/<model-id>` |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | `LLAMACPP_BASE_URL` | `llamacpp/<model-id>` |
| [Ollama](https://ollama.com/) | `OLLAMA_BASE_URL` | `ollama/<model-tag>` |

</details>

<details>
<summary><strong>Local provider & reasoning settings</strong></summary>

- **LM Studio** (`lmstudio/`): `http://localhost:1234/v1`
- **llama.cpp** (`llamacpp/`): `http://localhost:8080/v1`
- **Ollama** (`ollama/`): `http://localhost:11434`
- **Reasoning Control**: Configure `Default Effort`, `MODEL_FABLE`, `MODEL_OPUS`, `MODEL_SONNET`, and `MODEL_HAIKU` (`From client`, `Off`, `Low`, `Medium`, `High`, `X-High`, `Max`, or `Inherit`) under **Model Config → Model Routing**.

</details>

---

## Integrations

Configure editors, desktop apps, slash commands, MCP, SDK snippets, and background auto-start from **Admin UI → Integrations** (three categories: **CLI Harnesses**, **SDK & IDE Snippets**, **Slash Commands & Auto-Start**):

- **Claude Code & Claude Desktop**: Native `/uni-*` command installation (`~/.claude/commands/`), MCP server registration, onboarding helper, and proxy integration.
- **Claude Web (`claude.ai`) note**: `claude.ai` runs on Anthropic's servers and cannot invoke local scripts natively without a browser extension or remote connector; use local Claude Code/Desktop, MCP (`POST /mcp`), or Uni-Claude Code Sessions (`localhost:8082/admin`) instead.
- **VS Code Chat & Codex & JetBrains ACP & DeepSeek Desktop**: One-click Connect / Disconnect cards with status detection and restart prompts.

<div align="center">
  <img src="assets/cc-model-picker.png" alt="Claude Code model picker showing Uni-Claude models" width="700">
  <p><em>Select a Uni-Claude model inside Claude Code.</em></p>
</div>

Full details & limitations matrix: **[`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md)**

---

## Use The API Directly

Set base URL to `http://127.0.0.1:8082/v1` (OpenAI SDKs) or `http://127.0.0.1:8082` (Anthropic & Gemini SDKs). Every configured model works across all four endpoints, plus MCP at `POST http://127.0.0.1:8082/mcp`:

```bash
# Anthropic Messages (/v1/messages)
curl http://127.0.0.1:8082/v1/messages \
  -H "Content-Type: application/json" \
  -d '{"model":"nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b","max_tokens":1024,"messages":[{"role":"user","content":"Hello!"}]}'

# OpenAI Chat Completions (/v1/chat/completions)
curl http://127.0.0.1:8082/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{"model":"nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b","messages":[{"role":"user","content":"Hello!"}]}'

# OpenAI Responses (/v1/responses)
curl http://127.0.0.1:8082/v1/responses \
  -H "Content-Type: application/json" \
  -d '{"model":"nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b","input":"Hello!"}'

# Google Gemini native (/v1/models/{model}:generateContent)
curl http://127.0.0.1:8082/v1/models/nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b:generateContent \
  -H "Content-Type: application/json" \
  -d '{"contents":[{"role":"user","parts":[{"text":"Hello!"}]}]}'
```

---

## Use From Your Phone

Run coding sessions, `/uni-*` slash commands, and voice notes through **Discord** or **Telegram** (**Admin UI → Messaging**):

- **Discord**: Bot token + Message Content Intent + Manage Messages + allowed channel & workspace directory.
- **Telegram**: Bot token from `@BotFather` + numeric ID from `@userinfobot` + allowed workspace directory.
- **Voice Notes**: Built-in NVIDIA NIM Whisper transcription or optional local Whisper (`--voice-local` / `-VoiceLocal`).
- **Bot Commands**: `/uni-*` & aliases (`/um`, `/uq`, `/us`, `/uh`, ...), `/stats`, `/stop`, `/clear`.

---

## Development & CI

```powershell
# Strict static checks (bans type suppressions & future annotations, ruff format/check, pyrefly 0 diagnostics)
.\scripts\ci.ps1 -Only suppressions,ruff-format,ruff-check,pyrefly

# Python tests (unit, config, contracts, CLI, API, messaging)
uv run pytest tests/ -q --tb=short

# Playwright Chromium E2E UI tests
uv run pytest e2e -n 4 -q --tb=short
```

---

## Documentation & Community

| Resource | Link |
| --- | --- |
| Technical Documentation | [`docs/`](docs/) (`COMMANDS.md`, `ARCHITECTURE.md`, `QUOTA_AND_ROUTING.md`, `INTEGRATIONS.md`) |
| Portable EXEs, `.bat` & OS Launchers | [`launchers/README.md`](launchers/README.md) (`UniClaude-Setup.exe`, `UniClaude.exe`, `.bat`, `.ps1`, `.sh`) |
| Architecture & Contracts | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| Pooled Quota & Routing Guide | [`docs/QUOTA_AND_ROUTING.md`](docs/QUOTA_AND_ROUTING.md) |
| Integrations & Auto-Start Guide | [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md) |
| Contributing Guide | [`CONTRIBUTING.md`](docs/CONTRIBUTING.md) |
| Changelog | [`CHANGELOG.md`](docs/CHANGELOG.md) |
| Security Policy | [`SECURITY.md`](docs/SECURITY.md) |
| Code of Conduct | [`CODE_OF_CONDUCT.md`](docs/CODE_OF_CONDUCT.md) |
| Maintainers | [`MAINTAINERS.md`](docs/MAINTAINERS.md) |
| Diagnostics & Issue Reports | `uc-doctor` → [GitHub Issues](https://github.com/StromOG/UniClaude/issues) |

---

## License

Licensed under the **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**.
See [`LICENSE`](LICENSE) for full license terms and [`NOTICE`](NOTICE) for copyright and upstream attribution (`Free Claude Code`, Copyright (c) 2026 Ali Khokhar).
