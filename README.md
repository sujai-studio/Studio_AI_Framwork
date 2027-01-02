# Studio AI

**Studio AI** (3.0.0) is a desktop AI workspace by **Studio**, built with Tauri 2, React 19, TypeScript, and Rust. It pairs a calm, Apple-inspired monochrome interface and a reactive Fibonacci **DotSphere** orb with local SQLite memory and thread history, safe file attachments, a privacy-safe event log (**History** & **Security** pages), Windows-only voice synthesis synced to the orb, optional offline `whisper.cpp` dictation, OS keychain secret storage, approval-gated tools (including writing and deleting files in your connected folder with approval), and support for both local and cloud AI models.

---

## Features

- **Universal Model Support**
  - **Local:** Ollama, LM Studio, `llama.cpp`, or any local OpenAI-compatible server.
  - **Cloud:** OpenAI, Anthropic, Google Gemini, OpenRouter, or custom HTTPS OpenAI-compatible endpoints.
  - **Active model** hero panel, guided **Add provider** flow, explicit **Local / Cloud** indicator, and one-time consent prompt before sending data to a cloud provider.
- **Monochrome DotSphere Orb**
  - Lightweight 210-dot Fibonacci sphere SVG (`128px` Home, `160px` Inspector, `256px` Stage Mode) reacting to `idle`, `listening`, `thinking`, `acting`, `speaking`, `error`, and reduced-motion states.
- **Calm Workspace (3.0.0)**
  - Borderless 44px custom title bar, collapsible left sidebar (`New chat`, grouped threads, **Agents**, **Tools**, **Models**, **Memory**, **History**, **Security**, **Settings**), and **Dark / Light** themes with accessible semantic status colours (`--status-success`, `--status-error`).
  - Self-hosted typography (`Bricolage Grotesque`, `Inter`, `JetBrains Mono`) plus an optional **Easy-reading font** (`Atkinson Hyperlegible`).
- **Safe File Attachments & Vision**
  - Attach text, code, PDF (including Tamil PDFs; scanned PDFs rejected clearly), DOCX (zip-bomb safe), and images (magic-byte validated and resized `≤ 1536px`) via `+` or drag-and-drop.
  - Every-send cloud warning listing files and provider before any attachment leaves your device.
- **Voice (Windows-Only TTS + Optional Offline STT)**
  - Read-aloud uses installed **Windows OneCore / SAPI** voices only (zero GPL-3.0 dependencies) and drives real `low`/`mid`/`high` audio bands on the orb.
  - Optional on-demand multilingual `whisper.cpp` models (`base` / `small` recommended for Tamil) with SHA-256 verification, cancel, delete, and barge-in interruption.
- **Agents, Custom Tools & Browser Control**
  - **Agents:** Card gallery with starter templates (`Writer`, `Research`, `Coder`), plain-English capability summary, and per-agent model/tool controls.
  - **Tools:** Connected folder access (read, write, and delete with Rust-enforced single-use approval tokens), Brave Web Search, Google Chrome launcher (`open_in_chrome`), isolated **Browser Agent (CDP)** for Chrome/Edge with per-step approval, and **Create custom tool** (`HTTP GET`, `HTTP POST`, `Open URL in Chrome`) executed safely in Rust with live testing.
  - **Memory, History & Security:** Local SQLite fact storage, privacy-safe event log (`90d` / `10,000` events, formula-safe CSV/JSON export), data sent/received summaries, and isolated app browser cookie metadata (no values).
- **Local Persistence & Security**
  - Chat threads, persistent facts, and the local event log (`audit_events`) are stored locally in SQLite (`memory.db`).
  - Provider and Brave Search API keys stored in the OS keychain (`com.studioai.app`), never returned to the frontend.
  - Optional greeting name stays on the device and is never sent to any AI provider.
  - Connected folder access (**read, write, and delete** — with Rust-enforced single-use approval tokens for write and delete), web search, browser control, and custom tools require explicit per-action user approval; tool outputs and attached file text are framed as untrusted data.

---

## Screenshots

> Add updated 3.0.0 screenshots to `assets/screenshots/` before publishing the release.

| Dark Workspace                                                       | Light Workspace                                                        |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| ![Dark Workspace Placeholder](assets/screenshots/workspace-dark.png) | ![Light Workspace Placeholder](assets/screenshots/workspace-light.png) |

| Models & Providers                                               | Tool Approval                                                      |
| ---------------------------------------------------------------- | ------------------------------------------------------------------ |
| ![Models Panel Placeholder](assets/screenshots/models-panel.png) | ![Tool Approval Placeholder](assets/screenshots/tool-approval.png) |

---

## Requirements

- **OS:** Windows 10/11 (64-bit) with WebView2 Runtime (macOS/Linux builds supported via Tauri 2 toolchain)
- **Development Toolchain:**
  - [Node.js](https://nodejs.org/) 20+ and npm
  - [Rust](https://www.rust-lang.org/tools/install) (stable toolchain via `rustup`)
  - [Tauri 2 system prerequisites](https://v2.tauri.app/start/prerequisites/) (Visual Studio C++ Build Tools & WebView2 on Windows)
- **Optional Local Model Runner:** [Ollama](https://ollama.com/), [LM Studio](https://lmstudio.ai/), or `llama.cpp`
- **Optional Browser Integration:** Google Chrome or Microsoft Edge (for `open_in_chrome` and Browser Agent CDP)
- **Optional Voice / STT:** Windows OneCore/SAPI voices for read-aloud (built into Windows; Tamil voice installed separately in Windows Settings if desired). Optional user-supplied MIT-licensed `whisper-cli` binary + on-demand multilingual GGML models for offline dictation.

---

## Install & Run

### End Users (Windows Installer)

1. Download the latest `Studio AI` installer (`.msi` or `-setup.exe`) from the [GitHub Releases](../../releases) page.
2. Run the installer. Existing settings, SQLite history (`memory.db`, automatically backed up to `memory.db.bak-v2` on upgrade from `2.0.x`), and OS keychain keys (`com.studioai.app`) are preserved across upgrades.

### Developers (From Source)

```bash
git clone https://github.com/sujai-studio/Studio_AI_Framwork.git
cd Studio_AI_Framwork
npm ci
npm run tauri dev
```

---

## Build & Verification

```bash
# Frontend checks
npm run lint
npm run format:check
npm test
npm run build

# Rust checks
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml

# Production desktop installer
npm run tauri build
```

---

## Supported Providers

| Provider                 | Type          | Default Endpoint                            | Key Storage   |
| ------------------------ | ------------- | ------------------------------------------- | ------------- |
| Ollama                   | Local         | `http://localhost:11434`                    | None required |
| LM Studio                | Local         | `http://localhost:1234/v1`                  | Optional      |
| `llama.cpp`              | Local         | `http://localhost:8080/v1`                  | Optional      |
| OpenAI                   | Cloud         | `https://api.openai.com/v1`                 | OS Keychain   |
| Anthropic                | Cloud         | `https://api.anthropic.com`                 | OS Keychain   |
| Google Gemini            | Cloud         | `https://generativelanguage.googleapis.com` | OS Keychain   |
| OpenRouter               | Cloud         | `https://openrouter.ai/api/v1`              | OS Keychain   |
| Custom OpenAI-Compatible | Local / Cloud | User-configured (`https://` for remote)     | OS Keychain   |

---

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Privacy Policy](docs/PRIVACY.md)
- [Security Policy](SECURITY.md)
- [Contributing](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)
- [Third-Party Licenses](THIRD_PARTY_LICENSES.md)
