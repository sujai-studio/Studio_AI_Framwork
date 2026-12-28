# Studio AI Architecture

Studio AI is a Tauri 2 desktop application combining a React 19 + TypeScript frontend with a Rust backend.

## High-Level Structure

```text
+-------------------------------------------------------------------+
| React 19 + TypeScript (WebView2 / Vite)                           |
|  - src/app/      Shell grid, theme, FirstRunModal                 |
|  - src/brand/    LogoCard, status, Settings popover               |
|  - src/orb/      R3F GPU ParticleSphere + GLSL curl-noise shaders |
|  - src/chat/     ChatPanel, MarkdownContent, toolRunner, store    |
|  - src/dock/     Fixed 5-item dock (Tools/Agents/Features/Models/ |
|                  Memory)                                          |
|  - src/core/     Provider-neutral types, agent & format helpers   |
|  - src/adapters/ Tauri IPC wrappers (providers, tools, memory,    |
|                  voice)                                           |
+-------------------------------------------------------------------+
                         | Tauri IPC (invoke / events)
+-------------------------------------------------------------------+
| Rust Backend (src-tauri/src/)                                     |
|  - lib.rs        App state, DB init, command registration         |
|  - providers.rs  Ollama, OpenAI-compat, Anthropic, Gemini streams |
|  - ollama.rs     Ollama compatibility & cancellation              |
|  - tools.rs      Read-only folder tools, Brave search, keyring    |
|  - memory.rs     SQLite (memory.db) threads, messages, & facts    |
+-------------------------------------------------------------------+
```

## Key Design Decisions

1. **Provider-Neutral Model Layer:** `src/core/providers.ts` and `src-tauri/src/providers.rs` normalize streaming chat, reasoning output, tool calls, cancellation (`request_id`), and error classification across Ollama, LM Studio, `llama.cpp`, OpenAI, Anthropic, Gemini, OpenRouter, and custom HTTPS OpenAI-compatible endpoints.
2. **Real Stream Cancellation:** Cancelling a reply aborts the in-flight Rust HTTP stream by `request_id`.
3. **GPU Particle Orb:** `ParticleSphere` renders a Fibonacci-distributed `BufferGeometry` with custom GLSL shaders and pauses its frame loop when the window is hidden.
4. **Local Persistence:** Both persistent memory facts and chat threads/messages live in SQLite (`memory.db`) inside Tauri's app data directory.
5. **Untrusted Tool Framing & Approvals:** Folder reads and web searches require explicit user approval; results are passed back to the model framed as untrusted data.
