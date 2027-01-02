# Changelog

All notable changes to **Studio AI** are documented in this file.

## [3.0.0] - 2027-01-02

### Added

- **Safe File Attachments & Vision (`attachments.rs`):**
  - Enabled the **Add (`+`)** button and drag-and-drop in both **Home** and **Chat** composers for text, code (`.env` warning), PDF (including Tamil `ToUnicode` CMap extraction; scanned/image-only PDFs rejected clearly), Word (`.docx`, zip-bomb protected; legacy `.doc` rejected), and images (magic-byte validated, bomb-capped, resized `≤ 1536px`).
  - Limits enforced in Rust: `5` files/message, `2 MB` text/code, `15 MB` PDF/DOCX, `10 MB` image, `48k` chars/file, `96k` chars/message.
  - Extracted text is framed inside `[UNTRUSTED_ATTACHMENT]` tags with closing-tag neutralization so file content cannot act as instructions.
  - Multimodal image payloads mapped for Ollama, OpenAI-compatible, Anthropic, and Gemini providers, with a non-vision model guard.
  - **Every-send cloud warning:** Lists attached files and provider every time new attachments are sent to a cloud model (no "Remember" option).
  - Local attachment storage (`<app_data_dir>/attachments/`) with automatic deletion on chat delete and orphan cleanup in **Settings**.
- **Privacy-Safe Event Log, History & Security Pages (`audit.rs`):**
  - Local SQLite event log (`audit_events` + `audit_meta`, default `90` days / max `10,000` events, adjustable `7d` / `30d` / `90d`) recording real model requests, cancellations, approvals/denials, cloud consents, file actions/blocks, web searches, custom HTTP calls, browser actions, memory events (keys only), and errors. Never stores API keys, passwords, cookie values, prompts, file contents, audio bytes, or raw transcripts.
  - **History** page grouped by chat, showing deleted chats anonymously as `"Deleted chat"`, retention prune notices, clear history, and JSON + formula-safe CSV export.
  - **Security** page showing data sent/received summaries, per-model sharing stats, permissions, revoke controls, and **isolated app browser cookies** (metadata only, no values, delete/clear controls).
  - Honesty notices explain that pre-3.0 activity was not recorded and cloud providers' internal handling is not visible.
- **Voice: Windows-Only TTS & Real Orb Sync (`voice.rs`):**
  - Synthesizes speech using installed **Windows OneCore / SAPI** voices only (no Piper TTS, no `espeak-ng`, no MMS-TTS, zero GPL-3.0 dependencies), piped via Web Audio `AnalyserNode` to drive real `low`/`mid`/`high` audio bands on the `DotSphere` orb.
  - Removed fake text-length orb bands during streaming.
  - Clear missing-Tamil warning when no Windows Tamil (`ta-IN`) voice is installed on the PC.
  - Immediate interrupt on **Stop**, `Escape`, and clicking the microphone while speaking (**barge-in**).
- **Optional Offline Speech-to-Text (whisper.cpp):**
  - On-demand downloadable multilingual models (`ggml-base.bin` ~141 MB, `ggml-small.bin` ~465 MB recommended for Tamil; no English-only `.en` models) with live progress, **Cancel**, **SHA-256 verification** before commit, and **Delete**.
  - Local recording uses `MediaRecorder` + `AnalyserNode` (16 kHz mono PCM16 WAV, `10 MB` cap, silence auto-stop) and invokes a user-supplied MIT-licensed `whisper-cli` binary without shell interpolation. Temporary WAV files are deleted immediately.
  - Friendly Windows microphone permission recovery guidance (`Settings → Privacy & security → Microphone`).
- **Database Migration Framework & 2.0.x Backup (`memory.rs`):**
  - `PRAGMA user_version` migrations with an automatic one-time `memory.db.bak-v2` backup when upgrading from `2.0.x`.

### Security

- **Rust-Enforced Single-Use File Approval Tokens:** `write_file` and `delete_file` in the connected folder require explicit user approval bound to action, normalized relative path, and byte-exact content (5-minute TTL, consumed before disk access).
- **Rust Custom HTTP Proxy (`custom_http_request`):** Moved user-defined custom HTTP tools into Rust with approval, `15s` timeout, `256 KB` request/response caps, `5`-redirect cap, and private/local IP blocking (including on redirects).
- **Cross-Platform Browser Downloads:** Replaced hardcoded `USERPROFILE\Downloads` in `browser_download` with `app.path().download_dir()`.
- **License Audit:** Confirmed zero GPL-only or AGPL crates in `Cargo.lock`.

## [2.0.2] - 2027-01-01

### Added

- **Sidebar Chat Thread Menu (2-Dot Hover Action):** Hovering or focusing a chat row in the left workspace sidebar now replaces its timestamp with a 2-dot options button that opens a floating menu to **Rename**, **Clear**, or **Delete** the chat directly from the sidebar, with inline input/confirmation dialogs, `Escape` / outside-click closing, and clean Home navigation when deleting the active or last chat.

## [2.0.1] - 2027-01-01

### Fixed

- **UI Polish (`UP-01`–`UP-13`):**
  - Narrow-window sidebar overlay auto-closes on resize (`< 960px`) and header brand click, with a visible dimmed backdrop scrim; short-window Home view scrolls cleanly without visible scrollbars.
  - `OrbDevPanel` closes on `Escape` and formats audio bands to two decimal places; tighter vertical spacing fits `Motion` without scrolling at `800px` height.
  - Chat inline delete confirmation closes on `Escape`; deleting the last chat returns to Home without creating an empty thread.
  - Provider removal skips OS keychain deletion outside Tauri while keeping full keychain error reporting in the desktop app.
  - Centered title bar search trigger and `Search chats` modal; `SelectDropdown` upward popovers now anchor `8px` above the trigger button.
  - Models page demotes hero `+ Connect provider` to outline style, removes duplicate `Test connection` button in empty models box, uses a 4-column preset grid, separates `Step 2 · Details`, and adds `Cancel`.
  - Tools page removes blank card stretch; `New tool` modal adds `Presets` / `Method` labels, rotating `Advanced` chevron, consistent field icons, and disables `Create tool` when Name/URL are empty.
  - Workspace pages center content within `1120px`; Agents summary collapses tool names behind expandable details and shows one Browser Agent warning banner.
  - Standardized `--control-height: 36px`, disabled button opacity (`0.45`), and toggle switch styling across workspace views.
  - Removed literal backticks from desktop-runtime error strings and deduplicated `Stage mode` status text with a disabled `Stop` button when idle.
- **Privacy & Build Hygiene:**
  - Replaced personal names and local paths in mockups and test fixtures with neutral examples.
  - Removed internal audit reports and reference screenshots containing personal names from Git tracking (local copies kept).
  - Remapped compiler/workspace paths in Windows release builds via `--remap-path-prefix`.

## [2.0.0] - 2026-12-31

### Added

- **V2 Monochrome Workspace Redesign:** Borderless custom 44px title bar, collapsible left workspace sidebar (`New chat`, grouped threads, `Agents`, `Tools`, `Models`, `Memory`, `Settings`), and full-page workspace views with Dark and Light themes.
- **DotSphere Orb:** Lightweight 210-dot Fibonacci sphere SVG orb (`128px` Home, `160px` Inspector, `256px` Stage Mode) reacting to `idle`, `thinking`, `writing`, `listening`, `approval`, `error`, and reduced-motion states.
- **Self-Hosted Typography & Easy-Reading Option:** Bundled `Bricolage Grotesque`, `Inter`, `JetBrains Mono`, and optional `Atkinson Hyperlegible` via `@fontsource` with zero CDN requests.
- **Reframed Workspace Pages:**
  - **Agents:** Card gallery with starter templates (`Writer`, `Research`, `Coder` — prefill only), plain-English `"This agent can..."` summary, `"Try in chat"`, and live tool setup hints.
  - **Tools:** Balanced 2-column permission cards showing `Ready` / `Needs setup` / `Off`, access and data-egress summaries, inline setup/test panel, and **Create custom tool** popup (`HTTP GET`, `HTTP POST`, `Open URL in Chrome`) with live testing and persistence.
  - **Models:** **Active model** hero panel, provider cards with connection health chips, and a guided **Add provider** preset flow.
  - **Memory:** Quick `"Remember that..."` bar, date-grouped fact cards (`Today`, `Yesterday`, `Earlier`), inline editing, and delete with 5-second Undo.
- **Browser Control & Google Chrome Support:** Added `open_in_chrome` launcher and a Rust Chrome DevTools Protocol (`browser_*`) agent controlling an isolated Chrome/Edge profile with per-step approval, SSRF/private-IP/file URL blocking, step limit (`1–50`), and cloud-model warnings.
- **Shared Feedback & Semantic Status Colours:** Added unified `StatusChip`, `StatusBanner`, `FieldError`, `EmptyState`, `SavedNotice`, and top-right `ToastViewport` components using `--status-success` (`#007542` light / `#58BB43` dark) and `--status-error` (`#B30000` light / `#F84848` dark).
- **Local-Only Display Name:** First-run and Settings prompt for an optional greeting name stored solely on the device.
- **Chat Message Actions:** Copy and inline Edit & Send (expanded full-width editor) for user messages, Reply quote chip for AI responses, and compact approval cards with risk labels (`Read`, `Interact`, `Send`).

### Changed

- Removed legacy V1 dashboard and Three.js / React Three Fiber orb dependencies (`three`, `@react-three/fiber`, `@types/three`), significantly reducing bundle size.
- Automated colour-token check (`src/theme/noHardcodedColors.test.ts`) enforces token-only colours and verifies status tokens in both theme blocks.
- Preserved `com.studioai.app` app identifier, SQLite `memory.db`, and OS keychain service name across upgrades from 1.0.x.

### Fixed

- Resolved internal audit issues across sending, Retry, cloud-consent draft preservation, tool manifest gating, provider editing, folder persistence, narrow-window sidebar auto-close, `Test connection` feedback, and `Clear all chat history`.

## [1.0.1] - 2026-12-27

### Changed

- **Chat Composer & Header Polish:** Unified UI radius, spacing, control height, and transition tokens across chat, dock panels, menus, and modals.
- **Quiet Model Pill:** Compact model selector pill with accent-blue Local/Cloud indicator dot and hover tooltip.
- **Lighter Chat Header:** Reduced header padding and switched the thread selector and header action icons to a lighter borderless resting style.
- **Release Readiness:** Added official Studio branding (`1.0.1`), documentation (`README`, `PRIVACY`, `SECURITY`, `ARCHITECTURE`, `CONTRIBUTING`), GitHub templates, CI, and Windows release workflow.

## [1.0.0] - 2026-12-27

### Added

- Initial public release of Studio AI with Tauri 2, React 19, TypeScript, GPU particle orb, multi-provider support (Ollama, LM Studio, `llama.cpp`, OpenAI, Anthropic, Google Gemini, OpenRouter, custom OpenAI-compatible), SQLite threads & memory, OS keychain key storage, and approval-gated tools.
