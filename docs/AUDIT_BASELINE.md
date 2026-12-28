# Studio AI — Codebase & Product Audit

**Goal:** Universal AI desktop workspace supporting local (Ollama, LM Studio, llama.cpp), cloud (OpenAI, Anthropic, Google Gemini, OpenRouter), and custom OpenAI-compatible endpoints.
**Audit Scope:** Full static code review + observed CLI/test runs. No source files were modified; only `STUDIO_AI_AUDIT.md` was created.

---

## 1. Stack, Versions, Folder Structure & Architecture

### Versions

- **Desktop Runtime:** Tauri `2` (`tauri = 2`, `tauri-build = 2`, `@tauri-apps/api ^2.2.0`, `@tauri-apps/cli ^2.2.0`)
- **Frontend:** React `^19.0.0`, TypeScript `^5.7.3` (strict), Vite `^6.1.0`, Zustand `^5.0.3`, Three.js `^0.188.0`, `@react-three/fiber ^9.8.2`, `marked ^18.4.4`, `dompurify ^3.5.2`
- **Tooling:** ESLint `^9.20.0`, `typescript-eslint ^8.24.0`, Prettier `^3.5.0`, Vitest `^3.0.5` (`jsdom ^26.0.0`)
- **Rust Backend (`src-tauri/Cargo.toml`):** `reqwest 0.12` (`json`, `stream`, `rustls-tls`), `tokio 1`, `futures-util 0.3`, `rusqlite 0.32` (`bundled`), `keyring 3` (`windows-native`), `rfd 0.15`, `serde` / `serde_json`

### Folder Structure & Architecture

- `src/app/` — Responsive CSS Grid shell (`App.tsx`, `App.css`)
- `src/brand/` — Top-left `LogoCard` with active model status, theme switch, and `Settings` popover
- `src/orb/` — Full-viewport transparent R3F GPU `ParticleSphere`, GLSL curl-noise shaders, `orbStateMachine`, `useOrbStore`, `OrbDevPanel`
- `src/chat/` — `ChatPanel`, `useChatStore`, `systemPrompt`, `toolRunner`, `MarkdownContent`
- `src/dock/` — Fixed 5-blob bottom `FixedDock` + frosted registry/tools/memory popover
- `src/registry/` — `Manifest` types, `SAMPLE_MANIFESTS`, `useRegistryStore`
- `src/adapters/` — Tauri IPC wrappers: `ollama.ts`, `tools.ts`, `memory.ts`, `voice.ts`
- `src/store/` — Shell UI state (`useAppStore.ts`: `theme`, `isSheetOpen`, `developerMode`)
- `src/theme/` — CSS variables (`tokens.css`) and global/scrollbar-hiding rules (`global.css`)
- `src/core/` — Empty (`export {};`)
- `src-tauri/src/` — `lib.rs`, `main.rs`, `ollama.rs`, `tools.rs`, `memory.rs`

---

## 2. Feature Table

| Feature / Control                                     | Status         | File Path(s)                                                      | Evidence                                                                                                                           |
| ----------------------------------------------------- | -------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Responsive CSS Grid shell & dark/light themes         | **Working**    | `src/app/App.tsx`, `src/theme/tokens.css`, `src/app/App.test.tsx` | Verified by Vitest (`App.test.tsx`, 4/4 pass) and Vite build                                                                       |
| `LogoCard` status, theme toggle, Settings popover     | **Working**    | `src/brand/LogoCard.tsx`, `src/app/App.test.tsx`                  | Verified by Vitest (`developerMode` switch, theme toggle)                                                                          |
| GPU Particle Sphere (Fibonacci + curl-noise morph)    | **Partial**    | `src/orb/ParticleSphere.tsx`, `src/orb/particleShaders.ts`        | Geometry, disposal, and visibility pause tested in `jsdom` (R3F `<Canvas>` mocked); WebGL2 rendering **Not tested** live           |
| `OrbDevPanel` & FPS badge (gated by Developer Mode)   | **Working**    | `src/orb/OrbDevPanel.tsx`, `src/orb/OrbArea.tsx`                  | Tested in `ParticleSphere.test.tsx` & `App.test.tsx`                                                                               |
| `FixedDock` (5 immutable blobs, keyboard nav, Escape) | **Working**    | `src/dock/FixedDock.tsx`, `src/dock/FixedDock.test.tsx`           | Verified by Vitest (4/4 pass)                                                                                                      |
| `Models` blob (live Ollama `/api/tags` sync)          | **Partial**    | `src/registry/useRegistryStore.ts`, `src/adapters/ollama.ts`      | Unit-tested with mocked `invoke`; live `GET /api/tags` returned `qwen3:4b` in prior check; UI click in Tauri window **Not tested** |
| `ChatPanel` streaming, Markdown, copy button, Retry   | **Partial**    | `src/chat/ChatPanel.tsx`, `src/chat/MarkdownContent.tsx`          | 5/5 Vitest tests pass (mocked `chatWithOllama`); live `qwen3:4b` timed out at 60s in `curl` during `thinking`                      |
| Multi-turn tool loop & inline `Approve`/`Deny`        | **Partial**    | `src/chat/useChatStore.ts`, `src/chat/toolRunner.ts`              | Unit-tested with mocked `listFolderFiles`; live multi-turn tool execution **Not tested**                                           |
| Read-only folder picker & `read_file` / `list_files`  | **Not tested** | `src-tauri/src/tools.rs`, `src/adapters/tools.ts`                 | Compiles via `cargo check`; `rfd` dialog & FS reads not run                                                                        |
| Brave `web_search` + OS Keychain (`keyring`)          | **Not tested** | `src-tauri/src/tools.rs`, `src/dock/FixedDock.tsx`                | Compiles via `cargo check`; no live Brave key or keychain test                                                                     |
| SQLite Fact Memory CRUD & prompt injection            | **Not tested** | `src-tauri/src/memory.rs`, `src/adapters/memory.ts`               | Compiles via `cargo check`; SQLite file I/O not run live                                                                           |
| Voice: Mic `AnalyserNode` -> Orb bands                | **Not tested** | `src/adapters/voice.ts`, `src/chat/ChatPanel.tsx`                 | Compiles & passes lint; `getUserMedia` not run in WebView2                                                                         |
| Voice: Offline Speech-to-Text (STT)                   | **Missing**    | `src/chat/ChatPanel.tsx`                                          | Relies on `SpeechRecognition`, typically unavailable in WebView2                                                                   |
| Voice: TTS (`speechSynthesis`)                        | **Partial**    | `src/adapters/voice.ts`                                           | Implemented, **Not tested** in WebView2; cannot drive orb FFT                                                                      |
| `Agents` blob (`Studio Assistant`)                    | **Mocked**     | `src/registry/sampleManifests.ts`                                 | Toggle exists in UI, but `useChatStore` ignores `agent.assistant`                                                                  |
| `src/core/` orchestration layer                       | **Missing**    | `src/core/index.ts`                                               | Contains only `export {};`                                                                                                         |

---

## 3. Ollama Lock-In

1. **Rust Backend (`src-tauri/src/ollama.rs`, `lib.rs`):** Hardcoded `DEFAULT_OLLAMA_URL = "http://localhost:11434"`, `/api/tags`, `/api/chat`, Ollama NDJSON format, `think` / `keep_alive` fields, and `ollama_list_models` / `ollama_chat` commands. No generic OpenAI, Anthropic, or Gemini HTTP clients exist.
2. **TypeScript Adapter (`src/adapters/ollama.ts`):** `OllamaModel`, `OllamaChatRequest`, `ollamaModelsToManifests` (`id: "ollama.<name>"`, `permissions: ['model:local', 'ollama:chat', 'ollama:tools']`), and `explainChatError` hardcoded to `http://localhost:11434` and `ollama pull`.
3. **`qwen3` Hardcoding (`src/chat/useChatStore.ts`):** `isQwen3Model` forces `think: true` and `supportsThinkToggle` hides the Deep Thinking button specifically for `/qwen3/i`.
4. **Registry & Store (`src/registry/useRegistryStore.ts`, `sampleManifests.ts`):** `ollamaStatus`, `ollamaError`, `refreshOllamaModels`, and `tool.ollama-tools` assume Ollama is the sole model source.
5. **UI Copy (`src/brand/LogoCard.tsx`, `src/chat/ChatPanel.tsx`, `src/chat/systemPrompt.ts`, `src/dock/FixedDock.tsx`):** Hardcoded strings `"Connect Ollama"`, `"Checking local Ollama models"`, `"Ollama Tool Calling"`, and `"running on Ollama"`.

---

## 4. Model Layer & Provider-Neutral Needs

Currently, `useChatStore.sendMessage` calls `chatWithOllama` directly, emitting `ollama://chat-chunk` events with `delta`, `thinking_delta`, and `tool_calls`. Cancellation (`stopStreaming`) increments `activeRunId` in JS so subsequent events are ignored, **but does not abort the in-flight Rust `reqwest` stream**, leaving Ollama generating in the background. Errors are caught as strings and mapped by `explainChatError`.

To support Ollama, LM Studio, llama.cpp, OpenAI, Anthropic, Gemini, OpenRouter, and custom OpenAI-compatible endpoints, `src/core/` and `src-tauri/` need a unified **Provider Adapter** interface:

```ts
export type ProviderKind = 'ollama' | 'openai-compat' | 'anthropic' | 'gemini';

export interface ProviderConfig {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string;
  apiKeyRef?: string; // OS keychain key name, never raw secret
  enabled: boolean;
}

export interface ModelProviderAdapter {
  listModels(config: ProviderConfig): Promise<ModelInfo[]>;
  chatStream(
    config: ProviderConfig,
    req: UnifiedChatRequest,
    onEvent: (ev: UnifiedStreamEvent) => void,
    signal: AbortSignal,
  ): Promise<UnifiedChatResult>;
}
```

In Rust (`src-tauri`), a `CancellationToken` map keyed by `request_id` is needed so `cancel_chat(request_id)` aborts the `reqwest` stream immediately.

---

## 5. Agent Tools, Memory, Chat History, Voice, Orb & Settings

- **Agent Tools (`toolRunner.ts`, `tools.rs`):** 6 tools (`get_studio_status`, `list_files`, `read_file`, `web_search`, `memory_search`, `save_memory`) run in a `MAX_TOOL_STEPS = 5` loop. Risky tools pause for inline `Approve`/`Deny`. End-to-end execution in Tauri has not been run live.
- **SQLite Memory (`memory.rs`):** `MemoryDb` opens `app_data_dir()/memory.db` and supports full CRUD + keyword-token search (`memory_search`), injected into `buildSystemPrompt`. Never tested against a live Tauri process.
- **Chat History (`useChatStore.ts`):** Single flat thread persisted in `window.localStorage` (`studio-ai.chat-history.v1`). Strip-tags guard keeps `<think>` out of saved answers.
- **Voice (`voice.ts`):** Mic `AnalyserNode` feeds real FFT bands to `useOrbStore`, while `speechSynthesis` reads replies aloud. Offline STT is missing; TTS cannot feed `AnalyserNode`.
- **Orb States (`useOrbStore.ts`):** Transitions between `idle`, `listening`, `thinking`, `acting` (real tool step progress), `speaking`, and `error`.
- **Settings (`LogoCard.tsx`):** Controls theme, `developerMode`, `reducedMotion`, and confirmed chat-history clear.

---

## 6. Security

- **API Key Storage:** Brave Search key is stored in Windows Credential Manager via `keyring` (`com.studioai.app`), never in `localStorage` or frontend state. (No provider key management exists yet for OpenAI/Anthropic/Gemini/OpenRouter.)
- **File Access Limits:** `tools.rs` uses `fs::canonicalize` and `canonical_target.starts_with(&canonical_root)` to block `..` traversal, and caps reads at `64 KB` (`MAX_READ_BYTES`).
- **Approvals:** `list_files`, `read_file`, `web_search`, and `save_memory` require explicit `Approve` click before execution.
- **Prompt Injection:** `read_file` and `web_search` outputs are passed back as `role: 'tool'` messages without delimiters or untrusted-data framing; injected instructions in files/web pages could influence tool calls within the 5-step loop.
- **Tauri Permissions & CSP (`tauri.conf.json`, `capabilities/default.json`):** `csp` is `null` (disabled!). Any XSS bypass would have unrestricted script/network access. Capabilities are minimal (`core:default`). Markdown HTML is sanitized via `DOMPurify.sanitize`.

---

## 7. UI & UX Problems

- **First-Run Setup:** No onboarding wizard. If Ollama is not running, Chat shows `"No model"` and clicking an example prompt immediately triggers an error message + `error` orb state.
- **Cold-Load Latency:** `qwen3:4b` on CPU/slow GPU takes >60s in `thinking` before first content token; `Thinking · Xs` updates, but there is no model warm-up indicator or timeout warning.
- **Mobile/Narrow Sheet Overlap Risk:** At `<= 900px`, `FixedDock` sits at `bottom: 92px` above the collapsed `76px` chat peek, leaving minimal vertical room for the orb and `OrbDevPanel` (`top: 20px; right: 20px`).
- **Hidden Scrollbar Affordance:** Global `* { scrollbar-width: none; }` hides scrollbars everywhere, including `<pre>` code blocks and `Settings`/`OrbDevPanel` popovers, with no horizontal fade on wide code blocks.
- **Memory Search Coupling:** Typing in the `Memory` dock search box filters SQLite facts, but `Memory` also has no empty-state hint when 0 facts are saved.

---

## 8. Incomplete Areas for a Finished Product

- **Onboarding:** First-run setup guiding local server detection or cloud API key entry.
- **Adding Providers:** UI and backend registry to add/edit/test OpenAI, Anthropic, Gemini, OpenRouter, LM Studio, llama.cpp, and custom `base_url` endpoints with per-provider OS keychain keys.
- **Multiple Chats:** Conversation list, new thread, rename, delete, and SQLite persistence for threads (currently 1 `localStorage` array).
- **Attachments:** File/image dropzone, PDF/text extraction, and vision payload support.
- **Export:** Export conversations as Markdown or JSON.
- **Updates & Installer:** `tauri-plugin-updater`, signed Windows MSI/NSIS installer config, and proper high-res app icons (currently `32x32` solid-color `icon.png` / `icon.ico`).

---

## 9. Bugs Ranked by Severity

### Critical

1. **In-flight Rust HTTP streams are never aborted on Stop** (`src/chat/useChatStore.ts`, `src-tauri/src/ollama.rs`)
   - _Cause:_ `stopStreaming()` only increments `activeRunId` in JS; `ollama_chat` has no `CancellationToken` or abort command.
   - _Repro:_ Send a prompt to `qwen3:4b`, click **Stop**, and observe Ollama continuing to consume CPU/VRAM until completion.

### High

2. **CSP is disabled (`"csp": null`)** (`src-tauri/tauri.conf.json:24`)
   - _Cause:_ Default Tauri scaffold left `csp: null`.
   - _Repro:_ Inspect `src-tauri/tauri.conf.json`.
3. **Sync `rfd::FileDialog` blocks Tauri command thread / potential UI freeze** (`src-tauri/src/tools.rs:64`)
   - _Cause:_ `pick_allowed_folder` is a sync `#[tauri::command]` calling `rfd::FileDialog::new().pick_folder()` instead of `rfd::AsyncFileDialog` or an async thread.
   - _Repro:_ Invoke `pick_allowed_folder` from the Tools dock on Windows.
4. **Clearing SQLite facts fails silently or leaves partial state on parallel delete error** (`src/dock/FixedDock.tsx:419`)
   - _Cause:_ `Promise.all(memories.map((m) => deleteMemory(m.id)))` issues N individual IPC calls instead of a single `memory_clear` SQLite transaction.
   - _Repro:_ Add multiple facts in Memory and click **Clear facts -> Confirm**.

### Medium

5. **`thinkingMs` timer stops updating if `content` starts or while waiting before first chunk** (`src/chat/useChatStore.ts:380`)
   - _Cause:_ `thinkingMs` is only updated when `chunk.thinking_delta.length > 0`, not on an interval while waiting.
   - _Repro:_ Send a prompt with `qwen3:4b` and watch the timer freeze between chunks.
6. **`act(...)` warnings in `FixedDock.test.tsx`** (`src/dock/FixedDock.test.tsx`)
   - _Cause:_ `useEffect` async `Promise.all([getAllowedFolder(), hasSearchApiKey()])` resolves after test assertions finish.
   - _Repro:_ Run `npm test` and observe `stderr` warnings in `FixedDock.test.tsx`.
7. **Placeholder `32x32` solid-color app icons** (`src-tauri/icons/icon.png`, `icon.ico`)
   - _Cause:_ Generated minimal icons during initial scaffold.
   - _Repro:_ Build or launch Tauri window and inspect taskbar/titlebar icon.

### Low

8. **`textarea` height does not reset if cleared externally, and `Example` click skips `shift` check** (`src/chat/ChatPanel.tsx`)
   - _Cause:_ `adjustInputHeight` only runs on `onChange`.
   - _Repro:_ Type multi-line text, clear it via another action, or paste long text.
9. **`Agent` toggle (`Studio Assistant`) has no effect** (`src/registry/sampleManifests.ts`)
   - _Cause:_ Toggle mutates `useRegistryStore`, which `useChatStore` never reads for `agent.assistant`.
   - _Repro:_ Disable `Studio Assistant` in the Agents dock and send a chat message.

---

## 10. Command Results & What Could Not Be Verified

### Observed Command Results (This Audit)

- `npm run lint` (`eslint .`) — **Passed** (`exit 0`)
- `npm run format:check` (`prettier --check .`) — **Passed** (`exit 0`)
- `npm test` (`vitest run`) — **Passed** (`exit 0`, 5 test files, 22 tests; uses mocked `@tauri-apps/api` and mocked `@react-three/fiber` `<Canvas>`)
- `npm run build` (`tsc && vite build`) — **Passed** (`exit 0`, built `dist/` in 28.48s; bundle chunk warning `1,345.57 kB`)
- `cargo check --manifest-path src-tauri/Cargo.toml` — **Passed** (`exit 0` in 22.20s)

### Could Not Be Verified

- Launching and interacting with the live Tauri desktop window (`npm run tauri dev`) — headless environment without interactive GUI automation.
- Live WebGL2 GPU particle rendering, 1.5M-particle `ultra` tier FPS, and visual orb sizing/glow in WebView2.
- Live `rfd` folder picker, Windows Credential Manager `keyring` persistence, SQLite `memory.db` persistence across restarts, Brave Search HTTP calls, and WebView2 microphone `getUserMedia` / `speechSynthesis`.
