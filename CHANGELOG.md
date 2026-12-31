# Changelog

All notable changes to **Studio AI** are documented in this file.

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

- Resolved `APP_AUDIT.md`, `BUG_HUNT.md`, and `BACKEND_AUDIT.md` issues across sending, Retry, cloud-consent draft preservation, tool manifest gating, provider editing, folder persistence, narrow-window sidebar auto-close, `Test connection` feedback, and `Clear all chat history`.

## [1.0.1] - 2026-12-27

### Changed

- **Chat Composer & Header Polish:** Unified UI radius, spacing, control height, and transition tokens across chat, dock panels, menus, and modals.
- **Quiet Model Pill:** Compact model selector pill with accent-blue Local/Cloud indicator dot and hover tooltip.
- **Lighter Chat Header:** Reduced header padding and switched the thread selector and header action icons to a lighter borderless resting style.
- **Release Readiness:** Added official Studio branding (`1.0.1`), documentation (`README`, `PRIVACY`, `SECURITY`, `ARCHITECTURE`, `CONTRIBUTING`), GitHub templates, CI, and Windows release workflow.

## [1.0.0] - 2026-12-27

### Added

- Initial public release of Studio AI with Tauri 2, React 19, TypeScript, GPU particle orb, multi-provider support (Ollama, LM Studio, `llama.cpp`, OpenAI, Anthropic, Google Gemini, OpenRouter, custom OpenAI-compatible), SQLite threads & memory, OS keychain key storage, and approval-gated tools.
