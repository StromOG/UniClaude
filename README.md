<div align="center">

<br>

<img src="assets/UniClaude.png" alt="UniClaude Logo" width="128" style="border-radius: 28px;" />

<br><br>

<img src="assets/hero-banner.svg" alt="UniClaude — Local Unified AI Gateway" width="100%" />

<br><br>

<p>
  <strong>One local gateway. Every model, every agent, zero downtime.</strong><br>
  Route <strong>Claude Code</strong>, <strong>Codex</strong>, <strong>OpenCode</strong>, <strong>Pi</strong>, <strong>Cline</strong>, <strong>Aider</strong>, <strong>Cursor</strong>, and any OpenAI or Anthropic SDK through <strong>76 providers</strong> with automatic failover, Obsidian Vault RAG, Magpie routing groups, and a sleek Carbon + Rose desktop UI.
</p>

<br>

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-f43f5e?style=for-the-badge)](LICENSE)
[![Python 3.14](https://img.shields.io/badge/Python-3.14-18181b?style=for-the-badge&logo=python&logoColor=fb7185)](https://www.python.org/downloads/)
[![React + Vite](https://img.shields.io/badge/UI-React_%2B_Vite-18181b?style=for-the-badge&logo=react&logoColor=fb7185)](frontend/)
[![Package Manager: uv](assets/package-manager-uv.svg)](https://github.com/astral-sh/uv)
[![Ruff](https://img.shields.io/badge/Lint-Ruff-18181b?style=for-the-badge&logo=ruff&logoColor=fb7185)](https://github.com/astral-sh/ruff)
[![Pyrefly](https://img.shields.io/badge/Types-Pyrefly-18181b?style=for-the-badge)](https://github.com/pyrefly-org/pyrefly)

<br>

**[Quick Start](#quick-start)** &nbsp;·&nbsp;
**[Architecture](#architecture)** &nbsp;·&nbsp;
**[Features](#features)** &nbsp;·&nbsp;
**[Launchers](#windows-native-launchers)** &nbsp;·&nbsp;
**[Routing & Groups](#4-tier-routing--magpie-groups)** &nbsp;·&nbsp;
**[Vault RAG](#obsidian-vault-knowledge-base)** &nbsp;·&nbsp;
**[Commands](#slash-commands--cli)** &nbsp;·&nbsp;
**[API](#api-endpoints)** &nbsp;·&nbsp;
**[Docs](#documentation)**

<br>

<sub>Independent open-source project under <strong>AGPL-3.0-only</strong>. Not affiliated with or endorsed by Anthropic.</sub>

</div>

<br>

<img src="assets/divider.svg" alt="" width="100%" />

<br>

## Why UniClaude?

Modern AI tools fragment your keys, models, and rate limits across dozens of config files. **UniClaude** consolidates everything behind a single, fast, zero-telemetry local gateway at `http://127.0.0.1:8082`.

<br>

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>&#x26A1; Instant Cross-Provider Failover</h3>
      <p>Hits a <code>429</code> rate limit or <code>402</code> billing wall? UniClaude marks the slot blocked and skips straight to the next healthy provider in <strong>0ms</strong> — no retry storms, no dead silences.</p>
    </td>
    <td width="50%" valign="top">
      <h3>&#x1F3AF; 4-Tier Dynamic Model Routing</h3>
      <p><code>Fable 5.2</code>, <code>Opus 5.5</code>, <code>Sonnet 5.5</code>, and <code>Haiku 5.5</code> automatically map to the smartest and fastest healthy models across your active keys, with full effort &amp; Ultracode support.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>&#x1F9E0; Obsidian Vault RAG &amp; AI Sources</h3>
      <p>Connect your local Obsidian vault for token-efficient TF-IDF context injection, an interactive link graph, and NotebookLM-style <strong>Fast</strong> / <strong>Deep Research</strong> that auto-wires bidirectional <code>[[wikilinks]]</code>.</p>
    </td>
    <td width="50%" valign="top">
      <h3>&#x1F500; Magpie Routing Groups &amp; Profiles</h3>
      <p>Filter <strong>76 providers</strong> by category (Vendors, Relays, Coding Plans, Local), snapshot full setups as one-click <strong>Profiles</strong>, and pool models into reusable <code>group/&lt;slug&gt;</code> failover chains.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>&#x1F5A5;&#xFE0F; Native Windows Launchers</h3>
      <p>Tiny compiled <code>.exe</code> binaries with a sleek Carbon + Rose splash screen, silent background mode, system tray companion, GUI setup wizard, and reliable Windows login auto-start.</p>
    </td>
    <td width="50%" valign="top">
      <h3>&#x1F6E1;&#xFE0F; Zero-Token Fast-Path &amp; Privacy</h3>
      <p>Exact-match response caching and local <code>/uni-*</code> command execution spend <strong>0 tokens</strong>. All configs, keys, notes, and logs stay strictly on your machine in <code>~/.uni-claude/</code>.</p>
    </td>
  </tr>
</table>

<br>

<img src="assets/divider.svg" alt="" width="100%" />

<br>

## Architecture

<br>

<p align="center">
  <img src="assets/how-it-works.svg" alt="UniClaude Architecture" width="100%" />
</p>

<br>

<div align="center">
  <sub>Animated flow diagram · source available at <a href="assets/how-it-works.mmd"><code>assets/how-it-works.mmd</code></a></sub>
</div>

<br>

<img src="assets/divider.svg" alt="" width="100%" />

<br>

## Quick Start

### 1. Clone & Install

```bash
git clone https://github.com/StromOG/UniClaude.git
cd UniClaude
uv sync
```

> **Windows shortcut:** double-click [`launchers/UniClaude-Setup.exe`](launchers/) to run the dark GUI setup wizard automatically.

<br>

### 2. Configure Environment (Optional)

You can add keys directly inside the UI (**Keys & Providers → Smart Add Key**), or copy the starter template:

```bash
cp .env.example ~/.uni-claude/.env
```

<br>

### 3. Launch UniClaude

```bash
# Start gateway + open admin UI
uv run uni serve

# Or launch silently on Windows (zero console window)
.\launchers\UniClaude.exe
```

Open **`http://127.0.0.1:8082/admin`** — UniClaude boots cleanly into the **Carbon + Rose** interface with live FluxLines background.

<br>

### 4. Connect Any Client

```powershell
# PowerShell — Claude Code
$env:ANTHROPIC_BASE_URL="http://127.0.0.1:8082"
$env:ANTHROPIC_AUTH_TOKEN="unicc"
claude
```

```bash
# Bash / Zsh — Claude Code
ANTHROPIC_BASE_URL="http://127.0.0.1:8082" ANTHROPIC_AUTH_TOKEN="unicc" claude
```

```bash
# Any OpenAI-compatible SDK or IDE (Cursor, Continue, Aider, OpenCode)
OPENAI_BASE_URL="http://127.0.0.1:8082/v1"
OPENAI_API_KEY="unicc"
```

<br>

<img src="assets/divider.svg" alt="" width="100%" />

<br>

## Windows Native Launchers

Prebuilt, zero-bloat native executables compiled with .NET Framework `csc.exe` live in [`launchers/`](launchers/):

<br>

| Launcher | Purpose |
| :--- | :--- |
| **`UniClaude.exe`** | Starts the daemon silently with a Carbon + Rose splash screen and opens the chromeless app window (`1280×820`). |
| **`UniClaude-Silent.exe`** | Pure silent background server — zero windows, zero console flash. Used by Windows login auto-start. |
| **`UniClaude-Tray.exe`** | System tray companion with quick popover, Free Hub, Auto-Start, Restart, and Quit controls. |
| **`UniClaude-Setup.exe`** | Guided setup & repair wizard (dependencies, API key onboarding, slash commands, login registration). |

<br>

**Useful flags:**

```powershell
.\launchers\UniClaude.exe --popover    # Compact floating quick popover (390×560)
.\launchers\UniClaude.exe --free-hub   # Open Free Hub directly
.\launchers\UniClaude.exe --restart    # Restart background daemon cleanly
.\launchers\UniClaude.exe --stop       # Stop running daemon
```

Rebuild all executables anytime with:

```powershell
.\launchers\build.ps1
```

<br>

<img src="assets/divider.svg" alt="" width="100%" />

<br>

## Features

### 4-Tier Routing & Magpie Groups

UniClaude maps Claude's tier aliases directly to your healthiest, highest-scoring live models — and protects your explicitly chosen primary model from being displaced by untested cross-provider candidates.

| Tier | Role | Example Default |
| :--- | :--- | :--- |
| **`Fable 5.2`** | Toughest architecture & deep reasoning | `nvidia_nim/nvidia/nemotron-3.5-lightning-30b-a3b` |
| **`Opus 5.5`** | Complex multi-file work & planning | `nvidia_nim/nvidia/nemotron-3.5-lightning-30b-a3b` |
| **`Sonnet 5.5`** | Fast, balanced everyday coding | `nvidia_nim/qwen/qwen4-35b-a3b` |
| **`Haiku 5.5`** | Sub-second quick replies & basic tasks | `nvidia_nim/qwen/qwen4-35b-a3b` |

Inside **Models & Routing → Groups**:
- **Profiles** — snapshot your model tiers, fallbacks, and paused providers and switch setups in one click (`~/.uni-claude/profiles.json`).
- **Routing Groups** — build `group/<slug>` pools with Magpie strategies (`smart`, `order`, `rotate`, `usage`, `pace`), reorder priority, and apply to any tier or all tiers at once.
- **Multi-Model Fusion** — query 2–5 models in parallel and synthesize the strongest answer automatically with a selectable Judge.
- **Free Hub** — visualize stacked monthly free-tier token budgets, live bandit weights, exact-match cache savings, and quota forecasts.

<br>

### 76 Supported Providers

Organized inside **Keys & Providers** with Magpie-style category pills, live counts, direct **Key ↗** links, per-provider **Enable/Pause** toggles, **KeyReveal** secret masking, and one-paste **Smart Add Key** auto-detection.

| Category | Count | Highlights |
| :--- | :---: | :--- |
| **Vendors** | `26` | Anthropic, OpenAI, Google Gemini, Groq, Mistral, DeepSeek, xAI, Cohere, Kimi, MiniMax, Qwen, StepFun, AI21, Upstage, Perplexity |
| **Relays & Gateways** | `40` | OpenRouter, NVIDIA NIM, Together, Fireworks, DeepInfra, Cerebras, SambaNova, SiliconFlow, Nebius, Novita, Hugging Face, Vercel AI, Cloudflare |
| **Coding Plans** | `6` | GitHub Copilot, Kimi Code, Cline Pass, OpenCode Go, OpenCode Zen, QwenCloud Coding |
| **Local Inference** | `4` | Ollama, LM Studio, vLLM, llama.cpp |

<br>

### Obsidian Vault Knowledge Base

Open **Vault** (`/admin/obsidian`) to turn any local Obsidian vault into a fast, live knowledge base for every connected model:

- **Enable / Disable & Connect / Disconnect** toggles wired directly to backend config.
- **Interactive Link Graph** — drag nodes, filter by folder/tag, trace links, click any note to read or edit.
- **NotebookLM-Style Sources Tab**:
  - **Fast research** (`Great for quick results`) & **Deep Research** (`In-depth report and results`)
  - **Web** & **Vault + AI** scope modes
  - **Upload files**, **Websites**, **Copied text**, and drag-and-drop dropzone
  - Automatic **bidirectional `[[wikilink]]` wiring** into `Sources/Sources Index.md` and related existing notes
- **Token-Efficient RAG** — TF-IDF scoring with compact mode, minimum relevance gating, and trivial-query skip across `/v1/messages`, `/v1/chat/completions`, and `/v1/responses`.

<br>

### Agents, Integrations & Zero-Popup Auto-Start

- **12 Targeted Agent Shims** (`claude`, `codex`, `opencode`, `cline`, `aider`, `pi`, `grok`, `dsh`, `hermes`, `muse`, `agy`, `cursor`) — auto-start UniClaude silently when launched from any terminal, with shim-recursion protection and zero console popups.
- **9 Local Desktop / Editor Integrations** — Claude Desktop, Claude Code (VS Code), VS Code Chat, JetBrains ACP, DSH Desktop, and more.
- **Windows Login Auto-Start** — registers `UniClaude-Silent.exe` or `UniClaude-Tray.exe` cleanly in `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` with a synced `launch-silent.vbs` helper and live status pills.

<br>

<img src="assets/divider.svg" alt="" width="100%" />

<br>

## Slash Commands & CLI

Run any command from the **terminal (`uni`)**, inside **Claude Code**, via **MCP**, or in **Agents & Auto-Start**. Standalone `/uni-*` commands execute locally with **zero API tokens**.

<br>

| Command | Alias | Action |
| :--- | :---: | :--- |
| `/uni-status` | `/us` | Live server health, active model, uptime & provider counts |
| `/uni-models` | `/um` | List all live available models (excluding paused providers) |
| `/uni-quota` | `/uq` | Pooled usage, rate-limit headers & verified account balances |
| `/uni-free` | `/ufree` | Stacked monthly free-tier token budget breakdown |
| `/uni-cache` | `/ucache` | Exact-match response cache hits & tokens saved |
| `/uni-routing` | `/uroute` | Active routing strategy, headroom & failover chain |
| `/uni-weights` | `/uweights` | Inspect or tune bandit routing weights |
| `/uni-forecast` | `/uforecast` | Daily quota exhaustion forecast per provider |
| `/uni-autostart` | `/uauto` | Manage login auto-start, mode & PATH shims |
| `/uni-keys` | `/uk` | View masked configured API key slots |
| `/uni-alias list` | `/ua` | Manage semantic model aliases |
| `/uni-doctor` | — | Run local diagnostics report |
| `/uni-help` | `/uh` | Full command catalog |

See [`docs/COMMANDS.md`](docs/COMMANDS.md) for the complete reference.

<br>

<img src="assets/divider.svg" alt="" width="100%" />

<br>

## API Endpoints

UniClaude serves all major LLM wire protocols simultaneously on `http://127.0.0.1:8082`:

<br>

| Protocol | Endpoint | Notes |
| :--- | :--- | :--- |
| **Anthropic Messages** | `POST /v1/messages` | Full SSE streaming, tools, thinking & effort mapping |
| **OpenAI Chat** | `POST /v1/chat/completions` | Streaming + non-streaming, tool call translation |
| **OpenAI Responses** | `POST /v1/responses` | Streaming + non-streaming (`stream=false` supported) |
| **Model Catalog** | `GET /v1/models` | Live filtered models (excludes paused/402/retired) |
| **Health** | `GET /health` | Lightweight liveness probe |
| **MCP Server** | `POST /mcp` | JSON-RPC 2.0 MCP tools (also `uni mcp serve`) |
| **Admin UI** | `GET /admin` | Loopback-only React Web / Desktop UI |

<br>

<img src="assets/divider.svg" alt="" width="100%" />

<br>

## Project Structure

```text
UniClaude/
├── assets/          # Brand logo, animated SVG banners & architecture diagram
├── docs/            # Guides, changelog, security & contributor documentation
├── frontend/        # React + TypeScript + Vite + Tailwind Admin UI (Carbon + Rose)
├── launchers/       # Compiled Windows native EXEs, BAT wrappers & build.ps1
├── scripts/         # Setup, update & helper scripts
├── src/uni_claude/  # FastAPI gateway, routing engine, Vault RAG, Magpie APIs & CLI
├── .env.example     # Safe starter config template (zero secrets)
├── pyproject.toml   # Python 3.14 package & tooling config
└── README.md
```

<br>

<img src="assets/divider.svg" alt="" width="100%" />

<br>

## Documentation

| Document | Description |
| :--- | :--- |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | System layers, protocol translation & lifecycle design |
| [`docs/COMMANDS.md`](docs/COMMANDS.md) | Complete `/uni-*` slash commands & unified CLI reference |
| [`docs/QUOTA_AND_ROUTING.md`](docs/QUOTA_AND_ROUTING.md) | Smart routing strategies, circuit breakers & quota pooling |
| [`docs/INTEGRATIONS.md`](docs/INTEGRATIONS.md) | Connecting IDEs, CLI harnesses, Desktop apps & bots |
| [`docs/CHANGELOG.md`](docs/CHANGELOG.md) | Release history & notable changes |
| [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md) | Development workflow & pull request guidelines |
| [`docs/SECURITY.md`](docs/SECURITY.md) | Local-only security model & vulnerability reporting |
| [`docs/CODE_OF_CONDUCT.md`](docs/CODE_OF_CONDUCT.md) | Community standards |
| [`docs/MAINTAINERS.md`](docs/MAINTAINERS.md) | Project maintainers |

<br>

<img src="assets/divider.svg" alt="" width="100%" />

<br>

<div align="center">

<img src="assets/UniClaude.png" alt="UniClaude" width="44" />

<br><br>

<strong>UniClaude</strong> is licensed under <strong>AGPL-3.0-only</strong>.<br>
See <a href="LICENSE"><code>LICENSE</code></a> and <a href="NOTICE"><code>NOTICE</code></a> for full licensing &amp; attribution details.

<br><br>

<sub>Built with Python 3.14 · FastAPI · React · Vite · Motion · WebGL2 FluxLines</sub>

</div>
