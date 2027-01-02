# Studio AI Architecture

Studio AI is a Tauri 2 desktop application combining a React 19 + TypeScript frontend with a Rust backend.

## High-Level Structure

```text
+-------------------------------------------------------------------+
| React 19 + TypeScript (WebView2 / Vite)                           |
|  - src/app/      Shell, custom TitleBar, theme, FirstRunModal     |
|  - src/home/     Home view, greeting, composer, SearchChatsModal  |
|  - src/orb/      210-dot SVG DotSphere (+ legacy particle shaders |
|                  kept for future orb choice), StageModeOverlay    |
|  - src/chat/     ChatPanel, AttachmentChips, MarkdownContent,     |
|                  toolRunner, store                                |
|  - src/dock/     Sidebar & views (Agents/Tools/Models/Memory/     |
|                  History/Security/Settings)                       |
|  - src/registry/ Agent & custom-tool registries and manifests     |
|  - src/core/     Provider-neutral types, agent & format helpers   |
|  - src/adapters/ Tauri IPC wrappers (attachments, audit,          |
|                  providers, tools, browser, memory, chatDb, voice)|
+-------------------------------------------------------------------+
                         | Tauri IPC (invoke / events)
+-------------------------------------------------------------------+
| Rust Backend (src-tauri/src/)                                     |
|  - lib.rs        App state, DB init, command registration         |
|  - attachments.rs Safe text/code/PDF/DOCX/image extraction & GC   |
|  - audit.rs      Local event log, retention, CSV/JSON export      |
|  - providers.rs  Ollama, OpenAI-compat, Anthropic, Gemini streams |
|  - ollama.rs     Ollama compatibility & cancellation              |
|  - tools.rs      Approval-gated folder read/write/delete          |
|                  (single-use tokens), Brave search, Chrome        |
|                  launcher, custom HTTP proxy                      |
|  - browser.rs    Isolated Chrome/Edge CDP agent, cookies metadata |
|                  & SSRF guards (app.path().download_dir())        |
|  - voice.rs      Windows-only TTS (WAV) & on-demand whisper.cpp   |
|                  offline STT (SHA-256 verified)                   |
|  - memory.rs     SQLite (memory.db) migrations, threads & facts   |
+-------------------------------------------------------------------+
```

## Key Design Decisions

1. **Provider-Neutral Model Layer:** `src/core/providers.ts` and `src-tauri/src/providers.rs` normalize streaming chat, reasoning output, tool calls, cancellation (`request_id`), and error classification across Ollama, LM Studio, `llama.cpp`, OpenAI, Anthropic, Gemini, OpenRouter, and custom HTTPS OpenAI-compatible endpoints.
2. **Real Stream Cancellation:** Cancelling a reply aborts the in-flight Rust HTTP stream by `request_id`.
3. **DotSphere Orb (with legacy particle shaders retained):** The active UI renders a 210-dot Fibonacci sphere SVG (`DotSphere`) that pauses when the window is hidden. Legacy particle orb shader code (`src/orb/particleShaders.ts` and `QUALITY_TIERS`) is intentionally kept until the final orb direction is chosen.
4. **Local Persistence:** Both persistent memory facts and chat threads/messages live in SQLite (`memory.db`) inside Tauri's app data directory.
5. **Untrusted Tool Framing & Approvals:** Connected folder operations (`list_files`, `read_file`, `write_file`, `delete_file`), web searches, browser actions, and custom HTTP tools require explicit user approval per call; custom HTTP tools execute in Rust with timeouts, size limits, and private-address blocking. Results are passed back to the model framed as untrusted data.
