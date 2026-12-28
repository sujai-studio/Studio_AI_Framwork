# Studio AI

**Studio AI** is a desktop AI workspace by **Studio**, built with Tauri 2, React 19, TypeScript, and Rust. It pairs a GPU-accelerated particle orb with a calm, distraction-free chat interface, local SQLite memory and thread history, OS keychain secret storage, and support for both local and cloud AI models.

---

## Features

- **Universal Model Support**
  - **Local:** Ollama, LM Studio, `llama.cpp`, or any local OpenAI-compatible server.
  - **Cloud:** OpenAI, Anthropic, Google Gemini, OpenRouter, or custom HTTPS OpenAI-compatible endpoints.
  - Explicit **Local / Cloud** indicator and one-time consent prompt before sending data to a cloud provider.
- **Interactive GPU Particle Orb**
  - Real-time Three.js / React Three Fiber particle sphere with custom GLSL curl-noise shaders.
  - Reactive states (`idle`, `listening`, `thinking`, `acting`, `speaking`, `error`) driven by cursor movement, audio bands, and task progress.
- **Calm Workspace & Fixed Dock**
  - Apple-inspired dark and light themes with responsive narrow-window layout.
  - Fixed bottom dock for **Tools**, **Agents**, **Features**, **Models**, and **Memory**.
- **Local Persistence & Security**
  - Chat threads and persistent facts stored locally in SQLite (`memory.db`).
  - Provider and Brave Search API keys stored in the OS keychain (`com.studioai.app`), never returned to the frontend.
  - Read-only folder access and web search require explicit per-action user approval; tool outputs are framed as untrusted data.

---

## Screenshots

> Add captured screenshots to `assets/screenshots/` before publishing.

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

---

## Install & Run

### End Users (Windows Installer)

1. Download the latest `Studio AI` installer (`.msi` or `-setup.exe`) from the [GitHub Releases](../../releases) page.
2. Run the installer. Existing settings, SQLite history (`memory.db`), and OS keychain keys (`com.studioai.app`) are preserved across updates.

### Developers (From Source)

```bash
git clone https://github.com/<your-org>/Studio_AI.git
cd Studio_AI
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
