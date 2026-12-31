# Studio AI — End-to-End Code & Architecture Audit

> **Audit Scope & Rules:** Complete static and CLI verification audit of branch `v2` from frontend to Rust backend. No application source, config, dependency, or test file was modified, deleted, or installed. `APP_AUDIT.md` is the sole created file. Findings cite exact code paths and line numbers directly observed on disk; behaviors not exercised in a live WebView2 desktop process are marked as unverified, and inferences are labeled **[Inferred]**.

---

## 1. Executive Summary & Home Send Bug Root Cause

### Short Summary

Studio AI `v2` (declared version `1.0.1` in `package.json`, `Cargo.toml`, and `tauri.conf.json`) replaced its V1 dashboard (`FixedDock`, `LogoCard`, `OrbArea`/`ParticleSphere`) and V2 Phase 2 rail (`LeftRail`) with a Stitch-inspired three-region workspace (`TitleBar`, `WorkspaceSidebar`, main view + right activity `v2-inspector`) rendered by `App.tsx`, while keeping all 32 Rust Tauri commands intact (`ollama.rs`, `providers.rs`, `tools.rs`, `memory.rs`).

The UI conversion introduced multiple state-lifecycle, store-synchronization, and provider-integration defects while leaving large amounts of legacy V1/Phase 2 code and tests in place:

1. **Critical Home Send Race Condition:** Sending a message from `HomeView` unmounts `HomeView` and mounts `ChatPanel` synchronously, whose mount `useEffect` unconditionally re-runs `initializeChatStore()` while `sendMessage()` is awaiting async IPC/consent calls—causing SQLite's pre-send snapshot to overwrite `messages` and `activeThreadId`, erasing the prompt and dropping all incoming `'ollama://chat-chunk'` events.
2. **Broken Non-Ollama Tool Calling:** `providers.rs` omits `tools` and tool-call parsing entirely for `Anthropic` and `Gemini`, and fails to accumulate streamed argument JSON or `tool_call_id` for `OpenaiCompat`.
3. **Disconnected UI Toggles & Hardcoded Inspector Data:** `ToolsView` switches for Read-Only Folder Access (`tool.workspace-files`) and Brave Web Search (`tool.web-search`) do not affect prompt building or tool execution; the right Activity Inspector hardcodes `"Local SQLite workspace memory"` and `"Runs on this device"` (even offline or when 0 memories exist).
4. **Lost Persistence & Broken CSS Tokens:** Theme choice (`dark`/`light`), selected `activeAgentId` on creation/deletion, manifest toggles, and Rust `allowed_folder` do not survive restarts; `ChatPanel.css` and `MarkdownContent.css` reference removed CSS tokens (`--focus-ring-soft`, `--border-hairline`, `--surface-pill`).
5. **Passing Tests Mask Broken Flows:** `npm run lint`, `npm test` (10 files, 41 tests), `npm run build`, and `cargo check` all pass, but tests mock `sendMessage` in `HomeView`, run with `isTauriRuntime() === false` (bypassing `initializeChatStore()`), and devote 3 of 10 test suites to unmounted V1/Phase 2 components (`FixedDock`, `LeftRail`, `ParticleSphere`).

---

### Exact Trace of the Home Send Bug

Every step from user trigger to silent message/reply loss:

1. **Trigger (Click or `Enter`):**
   - `src/home/HomeView.tsx:249-254`: `handleKeyDown` intercepts `Enter` (without `Shift`) and calls `handleSend()`.
   - `src/home/HomeView.tsx:459-467`: Send button (`ArrowUp`, disabled only when `!draft.trim()`) invokes `onClick={handleSend}`.
2. **Handler clears draft, navigates immediately, and fires unawaited `sendMessage`:**
   - `src/home/HomeView.tsx:236-247` (`handleSend`):
     - Line `244`: `setDraft('')`
     - Line `245`: `setActiveScreen('conversation')` (`src/store/useAppStore.ts:144-149`, synchronously switches `activeScreen` to `'conversation'` and `activeView` to `'chat'`).
     - Line `246`: `void sendMessage(trimmed)` (`src/chat/useChatStore.ts:510`).
3. **`sendMessage` pauses at async IPC/consent awaits BEFORE adding `userMessage` or `assistantPlaceholder` to Zustand:**
   - `src/chat/useChatStore.ts:510-608`:
     - Lines `517-518`: Resolves `model = resolveActiveProviderModel(activeAgent.model ?? get().activeModel)`.
       - *(Edge case at lines `525-543`: If `!model`, it synchronously pushes `[userMessage, errorMessage]` into `state.messages` and returns—which Step 5 below ALSO wipes milliseconds later!)*
     - Lines `546-563` (**Await #1**): For cloud models without stored consent, `await`s `pendingCloudConsent` user confirmation. If the user clicks `Cancel` (`line 559`), `sendMessage` returns with the draft already erased (`HomeView.tsx:244`) and the view stranded on an empty Conversation screen.
     - Lines `577-582` (**Await #2**): If `!threadId && isTauriRuntime()`, awaits `chatCreateThread(...)`.
     - Lines `586-590` (**Await #3 — always runs in desktop mode**): Awaits `Promise.all([getAllowedFolder(), hasSearchApiKey(), searchMemories(text, 5)])` over 3 Tauri IPC calls.
     - **Critically**, throughout lines `510-608`, `state.messages` does **not** yet contain `userMessage` or `assistantPlaceholder`, and `isStreaming` is still `false`.
4. **React mounts `<ChatPanel />` simultaneously, firing a second `initializeChatStore()`:**
   - Because `HomeView.tsx:245` already set `activeScreen = 'conversation'`, `src/app/App.tsx:76` unmounts `<HomeView />` and mounts `<ChatPanel />`.
   - `src/chat/ChatPanel.tsx:199-206` runs on mount:
     ```ts
     useEffect(() => {
       void initializeChatStore();
       ...
     }, [initializeChatStore]);
     ```
   - `src/chat/useChatStore.ts:314-350` (`initializeChatStore`): calls `await chatListThreads()` (`line 319`), picks `activeId = threads[0]?.id` (`line 342`), calls `await chatGetMessages(activeId)` (`line 344`), and executes:
     ```ts
     set({ threads, activeThreadId: activeId, messages: loadedMessages }); // line 346
     ```
5. **WHERE IT BREAKS (SQLite overwrite & chunk drop — `src/chat/ChatPanel.tsx:199-200` + `src/chat/useChatStore.ts:342-346, 586-624, 719-747`):**
   - `sendMessage` reaches `src/chat/useChatStore.ts:604-624`, appends `[userMessage, assistantPlaceholder]` to Zustand `messages`, sets `isStreaming: true`, and fires `void chatUpsertMessage(toMessageRecord(threadId, userMessage))` without awaiting it (`line 621`). **`assistantPlaceholder` is NOT written to SQLite** until streaming completes (`line 778`).
   - When `ChatPanel`'s `initializeChatStore()` finishes `await chatGetMessages(activeId)` (`line 344`) and runs `set(...)` (`line 346`):
     - If `chatGetMessages` queried SQLite before `chatUpsertMessage(userMessage)` finished (or queried `threads[0]` while `sendMessage` created a new thread at `line 578`), **`loadedMessages` contains neither `userMessage` nor `assistantPlaceholder`**. Line `346` **overwrites `state.messages` and resets `activeThreadId` to `threads[0]`**, wiping the conversation UI back to SQLite's pre-send state (showing empty `"How can I help today?"` or an old thread's history).
     - Even if `chatGetMessages` ran after `chatUpsertMessage(userMessage)`, `loadedMessages` still **lacks `assistantPlaceholder`** (because `assistantPlaceholder` is only in RAM). Line `346` deletes `assistantPlaceholder` from `state.messages`.
     - As `chatWithProvider` (`src/adapters/providers.ts:104-139` -> `invoke('provider_chat')` -> Rust `src-tauri/src/providers.rs:416` / `ollama.rs:222`) emits `'ollama://chat-chunk'` events (`providers.ts:114-118`), `useChatStore.ts:719-747` updates the reply by mapping `state.messages.map((msg) => (msg.id === assistantId ? ... : msg))`. Because `assistantId` was wiped from `state.messages`, **every streamed token (`delta` and `thinking_delta`) is silently dropped**.
     - On stream completion (`useChatStore.ts:758-785`), `savedMsg = next.find((m) => m.id === assistantId)` (`line 777`) evaluates to `undefined`, so `chatUpsertMessage(threadId, savedMsg)` (`line 778`) **is skipped**—permanently losing the assistant reply.
6. **Secondary Home Send UX Defect (Stale `activeThreadId`):**
   - Clicking `"Studio AI"` in `src/app/TitleBar.tsx:52-58` calls `setActiveScreen('start')` without starting or clearing `activeThreadId`. On app launch (`App.tsx:29`), `initializeChatStore` pre-loads `threads[0]`'s existing messages. Sending from Home therefore appends onto whatever thread happened to be `threads[0]` rather than creating a new thread (unless `threads[0]` was already empty).

---

## 2. How the App Works Now

### Architecture Overview

Studio AI is a single-window Tauri 2 desktop application (`decorations: false`, `1200x800` default, `800x600` min) with a React 19 + TypeScript UI bundled by Vite (`@fontsource/*` local fonts) communicating over Tauri IPC commands (`invoke`) and events (`'ollama://chat-chunk'`) with a Rust backend (`memory.rs` SQLite, `tools.rs` FS/Brave search/keyring, `providers.rs`/`ollama.rs` streaming HTTP clients).

### Folder Map

| Path | Role & Runtime Status |
| --- | --- |
| `src/main.tsx` | **Active entry:** Imports `@fontsource/*` fonts, `tokens.css`, `global.css`; mounts `<App />` (or dead `?preview=v2` `<ThemePreviewV2 />`). |
| `src/app/` | **Active shell:** `App.tsx`, `TitleBar.tsx`, `SettingsModal.tsx`, `FirstRunModal.tsx` (+ CSS, `App.test.tsx`). |
| `src/home/` | **Active Start view:** `HomeView.tsx`, `SearchChatsModal.tsx`, `greeting.ts` (+ CSS, `HomeView.test.tsx`). |
| `src/chat/` | **Active Conversation & engine:** `ChatPanel.tsx`, `useChatStore.ts`, `toolRunner.ts`, `systemPrompt.ts`, `MarkdownContent.tsx` (+ CSS, `ChatPanel.test.tsx`). |
| `src/dock/` | **Mixed (Active + Dead):** Active: `WorkspaceSidebar.tsx`, `AgentsView.tsx`, `ModelsView.tsx`, `MemoryView.tsx`, `ToolsView.tsx`, `SettingsDrawerPanel.tsx`, `WorkspaceViews.css`. **Dead/unmounted:** `FixedDock.tsx`, `LeftRail.tsx`, `ChatsDrawerPanel.tsx`, `AgentsPanel.tsx`, `ModelsPanel.tsx`, `DockIcon.tsx`, `FixedDock.css`, `LeftRail.css`, `FixedDock.test.tsx`, `LeftRail.test.tsx`. |
| `src/orb/` | **Mixed (Active + Dead):** Active: `DotSphere.tsx`, `StageModeOverlay.tsx`, `OrbDevPanel.tsx`, `useOrbStore.ts`, `orbStateMachine.ts`, `usePrefersReducedMotion.ts`. **Dead/unmounted:** `OrbArea.tsx`, `ParticleSphere.tsx`, `HomeOrbMesh.tsx`, `createFibonacciGeometry.ts`, `particleShaders.ts`, `OrbArea.css`, `ParticleSphere.test.tsx`. |
| `src/brand/` | **Completely Dead:** `LogoCard.tsx`, `LogoCard.css`, `index.ts`. |
| `src/registry/` | **Active:** `useRegistryStore.ts`, `useAgentStore.ts`, `manifest.ts`, `sampleManifests.ts`. |
| `src/core/` | **Active types/helpers:** `providers.ts`, `agents.ts`, `format.ts`, `index.ts`. |
| `src/adapters/` | **Active IPC wrappers:** `providers.ts`, `chatDb.ts`, `memory.ts`, `tools.ts`, `voice.ts`, `ollama.ts` (`ollama_list_models`/`ollama_chat` unused in app UI; only tested in `ollama.test.ts`). |
| `src/store/` | **Active:** `useAppStore.ts`. |
| `src/ui/` | **Active:** `SelectDropdown.tsx` (+ CSS, `SelectDropdown.test.tsx`). |
| `src/theme/` | **Active + Dev preview:** `tokens.css`, `global.css`, `noHardcodedColors.test.ts`; **Unused in normal launch:** `ThemePreviewV2.tsx`, `ThemePreviewV2.css`, `ThemePreviewV2.test.tsx`. |
| `src-tauri/src/` | **Rust backend:** `main.rs`, `lib.rs`, `providers.rs`, `ollama.rs`, `tools.rs`, `memory.rs`. |
| `assets/` | **Icons & Stitch mockups:** `assets/brand/studio-ai-icon.png`, `assets/V2/V2 UI,UX/studio_ai_*/{code.html,screen.png}` (design reference exports using CDN Tailwind; not bundled). |
| `docs/` | **Docs:** `docs/design/v2/{PLAN.md,DESIGN_RULES.md,DESIGN_TOKENS.md,AUDIT_FIX_PLAN.md}`, `docs/ARCHITECTURE.md`, `docs/AUDIT_BASELINE.md`, `docs/PRIVACY.md`. |

### State Stores

| Store (`File`) | Managed State | Persistence |
| --- | --- | --- |
| `useAppStore` (`src/store/useAppStore.ts`) | `theme`, `activeView` / `activeScreen`, `isSidebarOpen`, `isStageModeOpen`, `isSettingsOpen`, `memoryVersion`, `requestedDrawer` *(dead)*, `isSearchChatsOpen`, `isSheetOpen` *(dead)*, `developerMode`, `easyReadingFont`, `hasCompletedOnboarding`, `userName`, `hasPromptedName`, `cloudConsentByProvider` | `localStorage`: `studio-ai.onboarding.v1`, `studio-ai.cloud-consent.v1`, `studio-ai.user-name.v2`, `studio-ai.name-prompted.v2`, `studio-ai.easy-reading.v2`. **Not persisted:** `theme`, `developerMode`, `isSidebarOpen`. |
| `useChatStore` (`src/chat/useChatStore.ts`) | `threads`, `activeThreadId`, `messages`, `activeModel`, `deepThinking`, `isStreaming`, `isSlowLoading`, `activeRunId`, `activeStreamRequestId`, `pendingApproval`, `pendingCloudConsent` | SQLite (`memory.db` via `chat_*` commands) + legacy fallback `localStorage`: `studio-ai.chat-history.v1`, `studio-ai.chat-migrated.v1`. **Not persisted:** `activeModel`, `deepThinking`. |
| `useRegistryStore` (`src/registry/useRegistryStore.ts`) | `manifests` (initialized from `SAMPLE_MANIFESTS`), `providers`, `providerModels`, `modelsStatus`, `modelsError` | `localStorage`: `studio-ai.providers.v1` + OS keyring (`com.studioai.app`). **Not persisted:** `manifests` enabled flags. |
| `useAgentStore` (`src/registry/useAgentStore.ts`) | `agents`, `activeAgentId` | `localStorage`: `studio-ai.agents.v1`, `studio-ai.active-agent.v1` (partial: `createAgent`/`deleteAgent` skip updating `active-agent.v1`). |
| `useOrbStore` (`src/orb/useOrbStore.ts`) | `state`, `prevState`, `energy`, `progress`, `audioBands`, `quality`, `fps`, `reducedMotionOverride`, `customOrbColor`, `errorNonce` | `localStorage`: `studio-ai.orb-color.v2`. **Not persisted:** `reducedMotionOverride`, `quality`. |

### Architecture & Data Flow Diagrams

```mermaid
flowchart LR
  UI["React UI Views (App / HomeView / ChatPanel / Settings / Secondary Views)"]
  Stores["Zustand Stores (useAppStore, useChatStore, useRegistryStore, useAgentStore, useOrbStore)"]
  Adapters["IPC Adapters (providers, chatDb, memory, tools, voice)"]
  Rust["Rust Backend (lib.rs)"]
  SQLite["SQLite memory.db (chat_threads, chat_messages, memories)"]
  Keyring["Windows Credential Manager (com.studioai.app)"]
  HTTP["HTTP/SSE Clients (Ollama, OpenAI-compat, Anthropic, Gemini, Brave Search)"]
  FS["Local Read-Only Folder (rfd + fs::canonicalize)"]

  UI <--> Stores
  Stores --> Adapters
  Adapters -- "Tauri invoke" --> Rust
  Rust -- "emit ollama://chat-chunk" --> Adapters
  Rust <--> SQLite
  Rust <--> Keyring
  Rust <--> HTTP
  Rust <--> FS
```

#### Home Send Race Condition Flow (`HomeView` -> `ChatPanel` -> `useChatStore`)

```mermaid
sequenceDiagram
  actor User
  participant Home as "HomeView.tsx"
  participant App as "useAppStore / App.tsx"
  participant ChatUI as "ChatPanel.tsx"
  participant Store as "useChatStore.ts"
  participant DB as "SQLite (memory.db)"
  participant Rust as "provider_chat (Rust)"

  User->>Home: Click Send or press Enter
  Home->>App: setActiveScreen("conversation")
  Home->>Store: sendMessage(trimmed)
  Note over Store: Awaits cloud consent / chatCreateThread / getAllowedFolder / hasSearchApiKey / searchMemories
  App->>ChatUI: Mounts ChatPanel
  ChatUI->>Store: useEffect -> initializeChatStore()
  Store->>DB: chatListThreads() & chatGetMessages(activeId)
  Store->>Store: Add [userMessage, assistantPlaceholder], isStreaming=true
  Store-->>DB: unawaited chatUpsertMessage(userMessage)
  Store->>Rust: invoke("provider_chat")
  DB-->>Store: Returns pre-send messages (missing assistantPlaceholder, often missing userMessage)
  Note over Store: initializeChatStore line 346 overwrites state.messages & activeThreadId!
  Rust-->>Store: emit "ollama://chat-chunk"
  Note over Store: assistantId not in state.messages -> chunks & final DB upsert silently dropped
```

---

## 3. Screen & Control Inventory Table

### Global Shell & TitleBar (`src/app/App.tsx`, `src/app/TitleBar.tsx`, `src/app/App.css`)

| Region | Control & Location | Expected Behavior | Actual Behavior | Status |
| --- | --- | --- | --- | --- |
| TitleBar | Toggle sidebar button (`PanelLeft`, `TitleBar.tsx:41-50`) | Collapse/expand left sidebar | Toggles `useAppStore.isSidebarOpen`; updates `aria-expanded` | **Works** |
| TitleBar | Studio AI brand button (`TitleBar.tsx:52-60`) | Return to Home (`start`) cleanly | Sets `activeScreen='start'`, leaves previous non-empty `activeThreadId` active | **Partial** |
| TitleBar | Drag spacer (`data-tauri-drag-region`, `TitleBar.tsx:63`) | Drag borderless window | Placed only on non-button spacer; Tauri capability grants `allow-start-dragging` | **Not tested** *(live Tauri)* |
| TitleBar | `"Search chats and commands, Ctrl K"` (`TitleBar.tsx:66-76`) | Open command & chat search modal | Opens `SearchChatsModal` filtering thread titles only (no commands) | **Partial** |
| TitleBar | Theme toggle (`Sun`/`Moon`, `TitleBar.tsx:78-89`) | Switch Dark/Light & persist | Updates `data-theme` & calls `setTheme()` on Tauri window; resets to Dark on restart | **Partial** |
| TitleBar | Minimize / Maximize / Close (`TitleBar.tsx:93-113`) | Native window controls | Guarded by `isTauriRuntime()`; calls `minimize()`, `toggleMaximize()`, `close()` | **Not tested** *(live Tauri)* |
| Global | `Ctrl+K` / `Cmd+K` (`App.tsx:48-50`) | Toggle search modal | Toggles `isSearchChatsOpen` | **Works** |
| Global | `Ctrl+N` / `Cmd+N` (`App.tsx:51-55`) | Start new chat & open Start | Calls `startNewChat()` and sets `activeScreen='start'` even while streaming (`stopStreaming()`) | **Partial** *(no test)* |
| Dev UI | `OrbDevPanel` toggle (`OrbDevPanel.tsx:226-237`) | Show/adjust live orb FPS & states | Shows hardcoded `60 FPS` and controls (`quality`, `progress`) ignored by `DotSphere` | **Partial / Fake** *(fields)* |

### Workspace Sidebar (`src/dock/WorkspaceSidebar.tsx`)

| Region | Control & Location | Expected Behavior | Actual Behavior | Status |
| --- | --- | --- | --- | --- |
| Sidebar | `+ New chat` button (`WorkspaceSidebar.tsx:167-179`) | Start fresh thread & go Home | Calls `startNewChat()`, sets `activeScreen='start'` | **Works** |
| Sidebar | Thread history rows (`WorkspaceSidebar.tsx:142-162`) | Switch to thread, rename, delete | Switches thread (`conversation` if non-empty else `start`); **no rename or delete action in sidebar** | **Partial** |
| Sidebar | Workspace nav (`Agents`, `Tools`, `Models`, `Memory`, `WorkspaceSidebar.tsx:129-140, 194-213`) | Switch workspace page | Sets `activeScreen`; displays counts (triggers `listMemories()` on every screen change) | **Works** |
| Sidebar | Active model pill (`WorkspaceSidebar.tsx:218-251`) | Jump to Models & show live model | Opens `'models'`; ignores `activeAgent.model` override | **Partial** |
| Sidebar | Profile badge + `Settings` button (`WorkspaceSidebar.tsx:253-277`) | Open Settings dialog | Opens `SettingsModal`; shows capitalized `userName` initial or `User` icon | **Works** |
| Sidebar | Narrow overlay (`WorkspaceSidebar.css:256-264`) | Slide-over below `820px` with dismiss | Fixed at `<=820px` with no backdrop, click-outside, or `Escape` close | **Partial** |

### Start / Home Screen (`src/home/HomeView.tsx`)

| Region | Control & Location | Expected Behavior | Actual Behavior | Status |
| --- | --- | --- | --- | --- |
| Home | `DotSphere` (`size=128`, `HomeView.tsx:261-271`) | Crisp state-reactive monochrome orb | Re-renders 210 `<circle>` elements in React at 60Hz when motion active; no `error` shape/cue | **Partial** |
| Home | Time greeting + name (`HomeView.tsx:161-165, 274-276`) | Local greeting only; never sent to AI | Uses `getTimeGreeting()` + `userName` cleanly; subtitle reads `"What would you like to do?"` | **Works** |
| Home | Offline / Loading / Error status banners (`HomeView.tsx:279-329`) | Show next step (`Retry`, `Open Models`, `Connect a model`) | Navigates to `'models'` or calls `refreshAllModels()`; works cleanly | **Works** |
| Home | Composer `<textarea>` (`HomeView.tsx:332-346`) | Multi-line; `Enter` sends, `Shift+Enter` newline | Sends via `handleSend()`, which races with `ChatPanel` mount `initializeChatStore()` | **Broken** |
| Home | `+` Attach button (`HomeView.tsx:354-362`) | Disabled `"Coming soon"` placeholder | Disabled button with `title="Coming soon"` (`Writing style` and `Citation` buttons removed) | **Works** *(per spec)* |
| Home | Agent dropdown (`HomeView.tsx:364-372`) | Choose active agent | Sets `activeAgentId` | **Works** |
| Home | Model dropdown / `"No model connected"` (`HomeView.tsx:374-394`) | Show active model & switch model | Ignores `activeAgent.model` override in display; clicking `"No model connected"` opens `'models'` | **Partial** |
| Home | Deep `Thinking` pill (`HomeView.tsx:396-409`) | Toggle `deepThinking` on supported models | Hidden for `qwen3` / non-reasoning models; toggles `useChatStore.deepThinking` | **Works** |
| Home | Stage mode button (`AudioLines`, `HomeView.tsx:413-422`) | Open full-screen Stage Mode | Sets `isStageModeOpen(true)` (does not activate mic automatically) | **Works** |
| Home | Mic button (`HomeView.tsx:424-441`) | Start/stop WebAudio FFT + dictation | Not disabled if streaming or mic unsupported; navigating via sidebar while listening leaves `orbState='listening'` stuck | **Partial** |
| Home | Send / Stop button (`HomeView.tsx:443-468`) | Send prompt / stop stream | Triggers `handleSend()` -> breaks due to `ChatPanel` init race (`Section 1`); `Stop` wired cleanly | **Broken** |
| Home | Quick-start cards (`EXAMPLE_CARDS`, `HomeView.tsx:471-490`) | Fill composer without sending | 3 cards (spec/plan had 4) fill `draft` and focus textarea cleanly | **Partial** |

### Conversation Screen & Inspector (`src/chat/ChatPanel.tsx`)

| Region | Control & Location | Expected Behavior | Actual Behavior | Status |
| --- | --- | --- | --- | --- |
| Chat Header | Collapse grabber (`ChatPanel.tsx:446-455`) | Hidden desktop / V1 mobile handle | `display: none` in CSS across viewports; dead DOM button (`App.test.tsx` still clicks it) | **Partial** *(dead UI)* |
| Chat Header | Thread selector dropdown (`ChatPanel.tsx:459-475`) | Switch thread safely | Not disabled while streaming (calls `selectThread` which stops stream without warning) | **Partial** |
| Chat Header | `+` New chat button (`ChatPanel.tsx:478-490`) | Start new chat & go to Start | Calls `startNewChat()`, `setActiveView('home')`; disabled when streaming | **Works** |
| Chat Header | `...` Chat options menu (`ChatPanel.tsx:492-641`) | Rename, Clear chat, Delete chat | Rename, Clear, Delete all call `useChatStore` actions & close on outside click (no Escape handler for menu) | **Partial** |
| Chat Banner | Legacy leaked-reasoning banner (`ChatPanel.tsx:644-663`) | Offer clear/dismiss for old history | Clears active thread or dismisses | **Works** |
| Chat Banner | Cloud consent banner (`ChatPanel.tsx:666-686`) | Ask before first cloud send per provider | `Agree & Send` saves consent & continues; `Cancel` abandons send silently | **Works** |
| Messages | Welcome tasks (`EXAMPLE_TASKS`, `ChatPanel.tsx:700-715`) | Empty-thread quick prompts | Immediately calls `sendMessage(task)` (inconsistent with Home fill-only cards) | **Works** |
| Messages | Thinking `<details>` & streamed Markdown (`ChatPanel.tsx:726-856`) | Collapsible thinking timer + sanitized Markdown | Sanitized by DOMPurify; Markdown table borders/headers use undefined CSS vars `--border-hairline` / `--surface-pill` | **Partial** |
| Messages | Tool steps & `Approve once` / `Deny` (`ChatPanel.tsx:737-820`) | Show status & gate risky tools | Works in Ollama + mock tests; fails on Anthropic/Gemini/OpenAI-compat tool calls | **Partial** |
| Messages | User message `Copy` & inline `Edit` (`ChatPanel.tsx:831-912`) | Copy text; branch & re-send edited prompt | Both work cleanly and sync trimmed thread to SQLite | **Works** |
| Messages | Assistant `Copy`, `Reply`, `Retry`, `Speak` (`ChatPanel.tsx:927-985`) | Copy, quote-reply, retry, TTS | **`Retry` lacks `disabled={isStreaming}`, calls `retryLast()` even on older messages, and has no streaming guard in store (`wipes history mid-stream`)** | **Broken** *(Retry edge)* / **Partial** |
| Messages | `↓ Latest` jump button (`ChatPanel.tsx:995-1007`) | Scroll to bottom when scrolled up | Scrolls smoothly when `distanceFromBottom > 72` | **Works** |
| Composer | Reply chip, `<textarea>`, Attach, Agent/Model/Thinking pills (`ChatPanel.tsx:1012-1114`) | Multi-line composer + selectors | Works cleanly (`Enter` sends); Model picker ignores `activeAgent.model`; focus ring uses missing `--focus-ring-soft` | **Partial** |
| Composer | Stage mode & Mic buttons (`ChatPanel.tsx:1084-1143`) | Open Stage Mode; mic STT/FFT | `recognition.onend` (`line 329`) fails to call `stopMic()`, leaving mic state stuck ON after dictation ends | **Broken** *(STT end)* / **Not tested** |
| Composer | Send / Stop buttons (`ChatPanel.tsx:1145-1161`) | Send message / cancel Rust HTTP stream | Send works when started from ChatPanel directly (Ollama); Stop calls `cancel_chat` by `request_id` | **Works** |
| Inspector | Right `v2-inspector` (`ChatPanel.tsx:1164-1251`) | Live orb, steps, referenced files, memory & privacy status | **Fake `"Local SQLite workspace memory"` card**; Steps claims `"Loaded local model"` even if offline; footer claims `"Runs on this device"` when `activeModel` is null; hidden `<1020px` | **Fake / Partial** |

### Secondary Screens & Modals

| Screen | Controls & Location | Expected Behavior | Actual Behavior | Status |
| --- | --- | --- | --- | --- |
| Agents (`AgentsView.tsx`) | Search, `New agent`, list, form (`Name`, `Model`, `Instructions`, `Allowed tools` switches), `Use this agent`, `Save`, `Delete` | Create/edit/select/delete agent & persist active agent | Creating or deleting an agent does **not** persist `ACTIVE_AGENT_KEY` in `localStorage`; stale `agent.model` renders visually as `"Use current model"` | **Partial** |
| Tools (`ToolsView.tsx`) | Tool list + `On`/`Off` switches, `Choose folder`, Brave API key input/`Save`/`Remove` | Enable/disable tools, pick read-only folder, save Brave key | **`tool.workspace-files` & `tool.web-search` switches are completely ignored by `useChatStore`/prompt!** Only `tool.ollama-tools` is checked; no Clear Folder button; `allowed_folder` lost on restart | **Broken / Fake** *(sub-toggles)* |
| Models (`ModelsView.tsx`) | Provider list, `Add provider`, `Test connection`, `Save`, `Type`, `Name`, `Address`, `API key`, model search, `Use`/`Active`, `Remove` | Configure local/cloud providers, test, select model | **Changing `Type` (`preset`) when editing an existing provider does NOT save `preset`/`kind`/`isLocal`**; no `enable/disable` switch; no `Clear API key` button | **Partial / Broken** *(type edit)* |
| Memory (`MemoryView.tsx`) | Search, `Add memory`, list, `Category`, `Fact`, `Save`, `Delete memory` + confirm | CRUD local SQLite facts | Works in SQLite; `updateMemory` doesn't bump `memoryVersion`; **no Clear All button** despite backend command existing | **Works / Partial** |
| Search Modal (`SearchChatsModal.tsx`) | Searchbox, Escape, ArrowUp/Down, Enter, click outside, thread buttons | Filter & open chats (and commands per titlebar label) | Searches thread titles only (no commands); focus restored cleanly; opening empty thread goes to Home | **Partial** |
| Settings Modal (`SettingsModal.tsx` & `SettingsDrawerPanel.tsx`) | Escape/X/backdrop close, `Status`, `Your Name` (`Save`/`Remove`), `Appearance`, `Orb Colour` picker + `Reset`, `Easy-reading font`, `Developer Mode`, `Reduced Motion`, `Clear` history, `Open` First-Run | Configure app & return focus on close | **Does NOT restore focus on close**; `Reduced Motion` switch is one-way (`null <-> true` cannot set `false`, unlike `OrbDevPanel`); `Theme`/`Reduced Motion`/`Developer Mode` not persisted | **Partial** |
| First-Run Modal (`FirstRunModal.tsx`) | Local `Your Name` (`Continue`/`Skip`), local server scan (`Use`), Cloud preset + API key (`Save & Continue`), `Skip for now` | Onboard name (device-only) + provider | Reused when re-opened from Settings; relies on global `WorkspaceViews.css` for `.dock-*` classes | **Works** *(not tested live)* |
| Stage Mode (`StageModeOverlay.tsx`) | `DotSphere (size=256)`, status caption, `Stop`, `Close`, `Escape` | Voice/active full-screen orb view | Caption says `"Listening for your next instruction"` even when `idle` or `error`; no Mic button; `Stop` just closes when idle | **Partial** |

---

## 4. Flow-by-Flow End-to-End Trace

1. **First run (`FirstRunModal.tsx`, `useAppStore.ts`):**
   - `loadOnboardingDone()` / `loadNamePrompted()` check `localStorage`. On fresh desktop run without keys, prompts Name step (`Skip` or `Continue`, saved only in `localStorage`, never sent to AI). Upgrading users with onboarding done see Name step once (`hasPromptedName: false`). Step 2 runs `detect_local_providers` (`localhost:11434`, `1234`, `8080` at 1.5s timeout) and offers local `Use` or Cloud preset + OS keyring API key save. **Unverified live**; code trace works, though `FirstRunModal` depends on `WorkspaceViews.css` being loaded by `App.tsx`.
2. **New chat (`startNewChat`, `WorkspaceSidebar.tsx:126-130`, `ChatPanel.tsx:483-487`, `App.tsx:51-55`):**
   - Calls `startNewChat()` (`useChatStore.ts:375-384`): stops active stream if streaming, returns `activeThreadId` if already on an empty thread (prevents duplicate empty threads!), else creates `"New Chat"` in SQLite via `chat_create_thread`. Sidebars/Ctrl+N transition to `'start'`. Works in logic, except sending immediately afterwards from `'start'` hits the `ChatPanel` mount race (Section 1).
3. **Streaming (`useChatStore.ts:680-750`, `adapters/providers.ts:104-139`, `providers.rs`, `ollama.rs`):**
   - Frontend registers a listener on `'ollama://chat-chunk'` filtering `event.payload.request_id === requestId`, then invokes `provider_chat`.
   - **Ollama (`ollama.rs:222-392`):** Streams NDJSON cleanly, separates `thinking` and `content`, parses `tool_calls`, handles `<think>` tags fallback in UI. (`providers.rs:418-429` skips `validate_and_normalize_url` before calling `ollama_chat`!).
   - **OpenAI-compat (`providers.rs:582-648`):** Text and `reasoning_content` stream; `done` stays `false` on streamed chunks until promise resolves (`done_reason: "stop"`).
   - **Anthropic (`providers.rs:649-670`):** Text & `thinking_delta` stream (assuming `max_tokens: 4096`).
   - **Gemini (`providers.rs:671-687`):** Calls `:streamGenerateContent?alt=sse`, parses `text` & `thought`.
4. **Stop (`stopStreaming`, `useChatStore.ts:461-495`, `ollama.rs:193-197`):**
   - Resolves any pending approval/consent as `false`, invokes `cancel_chat({ requestId })`, marks streaming message `'stopped'`, increments `activeRunId`, resets orb to `'idle'`.
   - In Rust, `ActiveChats.cancel()` signals `tokio::sync::Notify`, waking `tokio::select!` in both `ollama.rs` and `providers.rs` to abort the HTTP request cleanly. Verified in Rust structure; unit-tested in JS with mock.
5. **Retry (`retryLast`, `useChatStore.ts:982-1014`, `ChatPanel.tsx:957-969`):**
   - **Bug 1:** `ChatPanel.tsx:957` renders `Retry` on **every** non-streaming assistant message without `disabled={isStreaming}`, and `retryLast()` does not check `if (get().isStreaming) return;`, allowing clicking Retry mid-stream to clear history & SQLite under an active stream!
   - **Bug 2:** Clicking Retry on an earlier assistant message deletes *everything from the last user message onward*, not the prompt above the clicked message. (SQLite sync works when idle: clears and re-upserts `trimmedHistory`.)
6. **Threads (`useChatStore.ts:314-420`, `memory.rs:314-500`):**
   - SQLite tables `chat_threads` and `chat_messages` (`ON DELETE CASCADE`) work cleanly in schema and commands (`chat_list_threads`, `chat_create_thread`, `chat_rename_thread`, `chat_delete_thread`, `chat_get_messages`, `chat_upsert_message`, `chat_clear_thread`).
   - Legacy migration (`chat_migrate_legacy`) migrates `localStorage` history once when SQLite is empty.
   - `ChatPanel.tsx` exposes Rename/Clear/Delete inside `...` menu; `WorkspaceSidebar.tsx` lacks Rename/Delete.
   - Note `useChatStore.ts:780`: AI assistant message is NOT saved if stream finishes with an error (`catch` block line `944` saves to `localStorage`, NOT SQLite!). On reload, errored replies vanish.
7. **Search (`SearchChatsModal.tsx`, `TitleBar.tsx:66`):**
   - `Ctrl+K` or TitleBar search button opens `SearchChatsModal`. Filters `threads` by `.title` only (`SearchChatsModal.tsx:20-26`), does **not** search commands despite TitleBar label `"Search chats and commands, Ctrl K"`, and does not search message bodies. Keyboard `ArrowUp`/`ArrowDown`/`Enter`/`Escape` work and restore focus.
8. **Model & provider setup (`ModelsView.tsx`, `useRegistryStore.ts`, `providers.rs`):**
   - Adding providers validates `https://` or localhost `http://` in Rust (`providers.rs:76-101`).
   - **Bug (`ModelsView.tsx:167-180`):** Editing an existing provider allows changing the `Type` dropdown (`preset`), which fills `nameDraft`/`urlDraft`, EXCEPT `updateProvider` (`useRegistryStore.ts:183-204`) ignores `preset`/`kind`/`isLocal`, silently saving the old backend type!
   - `refreshAllModels` fetches enabled providers sequentially (not `Promise.all`), blocking later providers behind any 10s offline timeout.
   - No UI toggle to disable a provider temporarily without removing it.
9. **API keys (`providers.rs:103-141`, `tools.rs:188-221`):**
   - Provider keys stored via `keyring::Entry::new("com.studioai.app", "provider_key_<id>")` and Brave key via `"brave_search_api_key"`. Never returned to frontend (`has_key` boolean only). Good security boundary; missing only a `Clear API Key` button in `ModelsView` (method `clearProviderKey` exists in `useRegistryStore.ts:217`).
10. **Agents (`AgentsView.tsx`, `useAgentStore.ts`, `useChatStore.ts`):**
    - `useAgentStore.ts:81-94`: `createAgent` updates `activeAgentId` in Zustand without writing `'studio-ai.active-agent.v1'` to `localStorage`; `deleteAgent` (`line 104`) also skips `localStorage`.
    - `AgentsView.tsx:180-191`: Editing or using an agent with a per-agent `model` causes a mismatch across Home/Chat/Sidebar pickers (`resolveActiveProviderModel(preferredModel)` ignores `activeAgent.model`), while `sendMessage` uses `activeAgent.model` and overwrites global `activeModel` (`useChatStore.ts:518, 612`).
    - `allowedTools` policy IS enforced at runtime (`useChatStore.ts:816-835`) even if a model attempts a disallowed tool call.
11. **Tool approval (`toolRunner.ts`, `useChatStore.ts:796-925`, `ChatPanel.tsx:783-819`):**
    - `MAX_TOOL_STEPS = 5`; risky tools (`list_files`, `read_file`, `web_search`, `save_memory`) pause for inline `Approve once` / `Deny`; non-risky (`get_studio_status`, `memory_search`) auto-execute. Tool outputs from `list_files`, `read_file`, `web_search` are wrapped in `[UNTRUSTED_TOOL_DATA ...]` delimiters.
    - **Broken Non-Ollama Tools (`providers.rs:444-530, 617-687`):** Anthropic & Gemini ignore `tools` completely; OpenAI-compat fails multi-chunk streaming JSON arguments and sends invalid `"tool"` role payloads without `tool_call_id`.
    - **Ignored Tool Toggles (`useChatStore.ts:569-574`):** Toggling `Read-Only Folder Access` or `Brave Web Search` off in `ToolsView` has zero effect on `STUDIO_TOOLS` or `buildSystemPrompt`.
12. **Folder access (`ToolsView.tsx`, `tools.rs:64-186`):**
    - `pick_allowed_folder` uses native `rfd::AsyncFileDialog` and canonicalizes the path; `resolve_safe_path` blocks `..` traversal via `canonical_target.starts_with(&canonical_root)`.
    - **Bugs:** `ToolsState.allowed_folder` (`tools.rs:11-15`) is RAM-only (lost every restart); no Clear/Remove folder button in `ToolsView`; `list_folder_files` silently truncates at 100 entries; `read_folder_file` (`tools.rs:177`) calls `fs::read(&target)` (reading the entire file into RAM) before slicing 64 KB!
13. **Web search (`ToolsView.tsx:128-184`, `tools.rs:223-277`):**
    - Saves/deletes Brave Search API key in OS keychain; calls `https://api.search.brave.com/res/v1/web/search`.
    - **Bugs:** `reqwest::Client::new()` in `web_search` (`tools.rs:245`) has no timeout configured; `tool.web-search` toggle in `ToolsView` does not gate `web_search` tool availability.
14. **Memory (`MemoryView.tsx`, `memory.rs:60-313`, `WorkspaceSidebar.tsx:96-101`):**
    - Full SQLite CRUD works (`memory_list`, `memory_save`, `memory_update`, `memory_delete`, `memory_search` top-5 keyword injection into system prompt).
    - **Missing:** No `Clear all memories` button in `MemoryView` (despite `clearMemories` in `adapters/memory.ts:41` and `memory_clear` in `memory.rs:247`). `memory.sqlite` toggle in `SAMPLE_MANIFESTS` has no UI or runtime check. `WorkspaceSidebar` calls full `memory_list()` on every screen change just to count rows.
15. **Settings (`SettingsModal.tsx`, `SettingsDrawerPanel.tsx`):**
    - Local name Edit/Remove, Orb Color picker + Reset, Easy-reading font toggle, Developer Mode switch, Clear active chat history (two-step Confirm), First-Run Setup reopen (`z-index: 75` above modal + closes Settings).
    - **Gaps:** `SettingsModal` does not save/restore focus or trap `Tab`; Reduced Motion switch cannot force `false` (only `null <-> true`); theme, developer mode, and reduced motion are not persisted; "Clear" clears only the active thread, not all chats.
16. **Themes (`tokens.css`, `global.css`, `App.tsx:33-42`, `tauri.conf.json:19-22`):**
    - Dark & Light monochrome tokens work smoothly with instant `[data-theme]` switching and `@fontsource/*` local fonts.
    - **Defects:** `theme` starts `'dark'` every launch (`useAppStore.ts:114`) with no `localStorage` persistence; `ChatPanel.css:452` uses undefined `--focus-ring-soft`; `MarkdownContent.css:76,81` uses undefined `--border-hairline` & `--surface-pill` (breaking Markdown tables); `FirstRunModal` & `SettingsDrawerPanel` depend on `.dock-*` rules living in `WorkspaceViews.css`.
17. **Voice (`adapters/voice.ts`, `HomeView.tsx:167-234`, `ChatPanel.tsx:297-382`):**
    - Mic `AnalyserNode` feeds `low`/`mid`/`high` audio bands into `useOrbStore`; TTS reads replies with `speechSynthesis`.
    - **Bugs:** `ChatPanel.tsx:329` (`recognition.onend`) clears ref without calling `stopMic()`, leaving `isMicListening` and audio monitor stuck active after speech ends. `HomeView.tsx:167-172` unmount stops streams without resetting `orbState` to `'idle'` or clearing `audioBands`. `HomeView` Mic button stays enabled even when mic APIs are unavailable or streaming.
18. **Orb states (`DotSphere.tsx`, `StageModeOverlay.tsx`, `OrbDevPanel.tsx`, `useChatStore.ts`):**
    - `useChatStore` transitions `'idle'` -> `'thinking'` -> `'speaking'` / `'acting'` -> `'idle'` / `'error'`.
    - **Defects:** `DotSphere.tsx` renders via React `setAngle`/`setPulse` every `requestAnimationFrame` (~60 VDOM circle reconciliations/sec per mounted orb, causing React `act(...)` warnings and needless CPU cost); `error` state only slows rotation to `0.05` with zero shape/border distinction; `StageModeOverlay` mislabels `idle` & `error` as `"Listening for your next instruction"`, lacks mic activation, and `Stop` closes when idle; `OrbDevPanel` displays dead `Three.js` controls (`Quality Tier`, `Task Progress`, hardcoded `60 FPS`).

---

## 5. Frontend-to-Rust IPC Contract Verification

All commands registered in `src-tauri/src/lib.rs:21-57` vs callers in `src/adapters/*.ts`. Tauri 2 auto-converts Rust snake_case parameter names to camelCase JSON keys unless wrapped in a `struct` (such as `ProviderChatRequest` / `ChatMessageRecord`, which match snake_case fields cleanly).

| Rust Command (`lib.rs`) | Adapter Caller (`src/adapters/`) | Arg & Return Match | Live Call Status & Notes |
| --- | --- | --- | --- |
| `ollama_list_models` (`ollama.rs:200`) | `listOllamaModels` (`ollama.ts:95`) | Match (`baseUrl?: string \| null` -> `Vec<OllamaModel>`) | **Unused in app UI** (legacy; `providers.rs` used instead) |
| `ollama_chat` (`ollama.rs:222`) | `chatWithOllama` (`ollama.ts:118`) | Match (`request` w/ snake_case + `baseUrl` -> `OllamaChatResult`) | **Unused directly** (called internally by `provider_chat` for Ollama) |
| `cancel_chat` (`ollama.rs:193`) | `cancelOllamaChat` (`ollama.ts:109`) | Match (`requestId: String` <-> `requestId`) | **Active** (`ActiveChats` notifies & cancels stream) |
| `provider_set_key` (`providers.rs:116`) | `setProviderKey` (`providers.ts:44`) | Match (`providerId, apiKey` <-> `provider_id, api_key`) | **Active** |
| `provider_has_key` (`providers.rs:128`) | `hasProviderKey` (`providers.ts:49`) | Match (`providerId` -> `bool`) | **Active** |
| `provider_delete_key` (`providers.rs:133`) | `deleteProviderKey` (`providers.ts:56`) | Match (`providerId` -> `()`) | **Active** (`clearProviderKey` in store has no UI button) |
| `provider_test_connection` (`providers.rs:335`) | `testProviderConnection` (`providers.ts:61`) | Match (`kind, baseUrl, providerId` -> `ConnectionTestResult`) | **Active** (Rust uses `ConnectionTestResult { model_count }` snake_case; TS expects `model_count`) |
| `provider_list_models` (`providers.rs:378`) | `listProviderModels` (`providers.ts:80`) | Match (`kind, baseUrl, providerId` -> `Vec<ProviderModelInfo>`) | **Active** |
| `detect_local_providers` (`providers.rs:392`) | `detectLocalProviders` (`providers.ts:96`) | Match (`()` -> `Vec<DetectedLocalProvider>`) | **Active** (`base_url`, `model_count` match TS `snake_case`) |
| `provider_chat` (`providers.rs:416`) | `chatWithProvider` (`providers.ts:104`) | **Args/Return Match; Non-Ollama Tool Calling Broken** | OpenAI/Anthropic/Gemini tool calling incomplete/broken; Ollama path skips URL scheme check |
| `pick_allowed_folder` (`tools.rs:76`) | `pickAllowedFolder` (`tools.ts:24`) | Match (`()` -> `Option<String>`) | **Active** (RAM-only state in Rust) |
| `get_allowed_folder` (`tools.rs:101`) | `getAllowedFolder` (`tools.ts:29`) | Match (`()` -> `Option<String>`) | **Active** |
| `list_folder_files` (`tools.rs:110`) | `listFolderFiles` (`tools.ts:36`) | Match (`subpath: Option<String>` -> `Vec<FileEntry>`) | **Active** (silently caps at 100 entries) |
| `read_folder_file` (`tools.rs:161`) | `readFolderFile` (`tools.ts:41`) | Match (`path: String` -> `String`) | **Active** (`fs::read` loads full file before 64KB slice) |
| `set_search_api_key` (`tools.rs:188`) | `setSearchApiKey` (`tools.ts:46`) | Match (`apiKey` <-> `api_key`) | **Active** |
| `has_search_api_key` (`tools.rs:202`) | `hasSearchApiKey` (`tools.ts:51`) | Match (`bool`) | **Active** |
| `delete_search_api_key` (`tools.rs:213`) | `deleteSearchApiKey` (`tools.ts:58`) | Match (`()`) | **Active** |
| `web_search` (`tools.rs:223`) | `webSearch` (`tools.ts:63`) | Match (`query: String` -> `Vec<WebSearchResult>`) | **Active** (`reqwest::Client::new()` has no timeout) |
| `memory_list` (`memory.rs:182`) | `listMemories` (`memory.ts:18`) | Match (`Vec<MemoryRecord>`) | **Active** |
| `memory_save` (`memory.rs:187`) | `saveMemory` (`memory.ts:25`) | Match (`key, content` -> `MemoryRecord`) | **Active** |
| `memory_update` (`memory.rs:196`) | `updateMemory` (`memory.ts:30`) | Match (`id, key, content` -> `MemoryRecord`) | **Active** |
| `memory_delete` (`memory.rs:236`) | `deleteMemory` (`memory.ts:41`) | Match (`id` -> `()`) | **Active** |
| `memory_clear` (`memory.rs:247`) | `clearMemories` (`memory.ts:46`) | Match (`()`) | **No UI caller** in V2 (`MemoryView` lacks Clear All) |
| `memory_search` (`memory.rs:252`) | `searchMemories` (`memory.ts:51`) | Match (`query, limit` -> `Vec<MemoryRecord>`) | **Active** (`Option<usize>` matches `limit`) |
| `chat_list_threads` (`memory.rs:286`) | `chatListThreads` (`chatDb.ts:37`) | Match (`Vec<ChatThreadRecord>`) | **Active** |
| `chat_create_thread` (`memory.rs:314`) | `chatCreateThread` (`chatDb.ts:44`) | Match (`id, title` -> `ChatThreadRecord`) | **Active** |
| `chat_rename_thread` (`memory.rs:344`) | `chatRenameThread` (`chatDb.ts:52`) | Match (`id, title` -> `()`) | **Active** |
| `chat_delete_thread` (`memory.rs:360`) | `chatDeleteThread` (`chatDb.ts:59`) | Match (`id` -> `()`) | **Active** |
| `chat_get_messages` (`memory.rs:371`) | `chatGetMessages` (`chatDb.ts:66`) | Match (`threadId` <-> `thread_id`) | **Active** |
| `chat_upsert_message` (`memory.rs:410`) | `chatUpsertMessage` (`chatDb.ts:73`) | Match (`message: ChatMessageRecord`) | **Active** |
| `chat_clear_thread` (`memory.rs:449`) | `chatClearThread` (`chatDb.ts:80`) | Match (`threadId` <-> `thread_id`) | **Active** |
| `chat_migrate_legacy` (`memory.rs:463`) | `chatMigrateLegacy` (`chatDb.ts:87`) | Match (`messages: Vec<LegacyChatMessageInput>`) | **Active** (runs once on upgrade) |

**Event Channel:** `'ollama://chat-chunk'` (`ollama.rs:313, 381`; `providers.rs:703`) <-> `listen<OllamaChatChunkEvent>('ollama://chat-chunk', ...)` (`adapters/providers.ts:114`). Payload fields (`request_id`, `delta`, `thinking_delta`, `tool_calls`, `done`, `done_reason`) match, though non-Ollama branches in `providers.rs` always emit `done: false` (`line 700`) and rely on `invoke` resolution for completion.

---

## 6. Ranked Bugs, Stitch Leftovers & Cross-Cutting Audit

### Critical Bugs

#### `CRIT-01`: Home Send Race Condition Wipes Prompt & Drops All Stream Chunks
- **Steps to Reproduce:** Launch desktop app (Tauri runtime), stay on Home (`start`) with empty or existing threads, type a message, press `Enter` or click Send.
- **Expected:** App switches to `conversation`, displays user bubble + streaming thinking/reply inside the active thread, and persists both messages to SQLite.
- **Actual:** User message and/or assistant reply placeholder vanish from the UI; incoming stream chunks are ignored; assistant reply is never persisted to SQLite.
- **Cause:** `HomeView.tsx:245-246` calls `setActiveScreen('conversation')` and `void sendMessage(trimmed)` together. Mounting `<ChatPanel />` triggers `useEffect` (`ChatPanel.tsx:199-206`), calling `initializeChatStore()` (`useChatStore.ts:314-350`), which awaits `chatListThreads()` + `chatGetMessages()` and unconditionally calls `set({ threads, activeThreadId, messages })` at `line 346`. Because `sendMessage` awaits async pre-checks (`546-590`) before appending messages (`609`) and never writes `assistantPlaceholder` to SQLite until completion (`778`), `initializeChatStore` overwrites `state.messages` and `activeThreadId`.
- **Files & Lines:** `src/home/HomeView.tsx:236-247`, `src/chat/ChatPanel.tsx:199-206`, `src/chat/useChatStore.ts:314-350, 546-624, 719-747, 777-778`.
- **Suggested Fix:** Guard `initializeChatStore()` with a module-level/store `hasInitialized` (or `isInitializing`) flag and never re-run it inside `ChatPanel` when `App.tsx` already initialized the store (and skip overwriting `state.messages` if `get().isStreaming` or `activeRunId` changed while awaiting DB reads). Append `userMessage` and `assistantPlaceholder` immediately (after validation/consent, before tool/memory IPC lookups), and if `!isStreaming` on Home brand navigation, either clear/start a clean thread or create the new thread atomically when sending from Home.

#### `CRIT-02`: Tool Calling Is Broken Across All Non-Ollama Providers (`OpenAI-Compat`, `Anthropic`, `Gemini`)
- **Steps to Reproduce:** Configure an OpenAI, OpenRouter, LM Studio (`openai-compat`), Anthropic, or Gemini model and ask a question requiring `list_files`, `read_file`, `web_search`, or `save_memory`.
- **Expected:** Model receives tool schemas and arguments cleanly across multi-chunk SSE streams, requests user approval, receives tool results, and finishes the multi-turn loop.
- **Actual:** Anthropic (`providers.rs:475-505, 649-670`) and Gemini (`506-530, 671-687`) never send `tools` in the JSON body and never parse tool-use SSE blocks. OpenAI-compat (`444-465, 617-644`) requires `name` and full valid JSON `arguments` to appear in the *exact same* SSE chunk (causing `serde_json::from_str` to fail on partial chunks and emit empty `{}` arguments) and sends `{ "role": "tool", "name": ... }` without `tool_call_id` or assistant `tool_calls` array (triggering HTTP 400 on turn 2).
- **Files & Lines:** `src-tauri/src/providers.rs:444-530, 617-687`.
- **Suggested Fix:** Buffer streamed tool calls per tool index in `OpenaiCompat` until `[DONE]`/`finish_reason`, track and preserve `id` / `tool_call_id` on `OllamaChatMessage`, and implement native `tools` + `tool_use` / `functionCall` request/SSE mapping for `Anthropic` and `Gemini`.

---

### High Severity Bugs

#### `HIGH-01`: `ToolsView` Switches for Folder Access & Web Search Are Fake / Ignored
- **Steps to Reproduce:** Open `Tools`, toggle `Read-Only Folder Access` (`tool.workspace-files`) or `Brave Web Search` (`tool.web-search`) **Off**, return to chat, and ask the AI to inspect files or search the web.
- **Expected:** Disabled tools are omitted from `systemPrompt` and `STUDIO_TOOLS` and blocked from executing.
- **Actual:** `useChatStore.ts:569-574` checks **only** `tool.ollama-tools` (`manifests.some(m => m.id === 'tool.ollama-tools' && m.enabled)`). Both `workspace-files` and `web-search` remain advertised in `buildSystemPrompt` and `STUDIO_TOOLS` and still execute; furthermore, manifest toggles are not persisted across restarts.
- **Files & Lines:** `src/chat/useChatStore.ts:569-574, 586-606`, `src/dock/ToolsView.tsx:52-74`, `src/registry/useRegistryStore.ts:135-148`.
- **Suggested Fix:** Filter `STUDIO_TOOLS` and system prompt tool flags by both `activeAgent.allowedTools` AND the matching manifest (`tool.workspace-files` -> `list_files`/`read_file`; `tool.web-search` -> `web_search`; `memory.sqlite` -> `memory_search`/`save_memory`), and persist enabled flags to `localStorage`.

#### `HIGH-02`: Rapid Double-Send Bypasses `isStreaming` Guard During Async Pre-Checks
- **Steps to Reproduce:** Click Send or press `Enter` twice quickly before `getAllowedFolder` / `hasSearchApiKey` / `searchMemories` (or cloud consent) resolve.
- **Expected:** Second send is ignored while the first send is in flight.
- **Actual:** `isStreaming` stays `false` until line `613` (after `await`s at `546-590`), so `if (!text || get().isStreaming)` at `line 512` passes twice, appending duplicate user messages and racing two streams.
- **Files & Lines:** `src/chat/useChatStore.ts:510-619`, `src/home/HomeView.tsx:236-247`, `src/chat/ChatPanel.tsx:250-262`.
- **Suggested Fix:** Set an in-flight lock / `isSending` (or set `isStreaming: true` synchronously at the start of `sendMessage` before any `await`, cleaning up on early cancel/error).

#### `HIGH-03`: Clicking `Retry` While Streaming Corrups History; Clicking Older `Retry` Re-Runs Wrong Prompt
- **Steps to Reproduce:** While a response is streaming, click `Retry` on an earlier assistant message in the thread; OR when idle, click `Retry` on an assistant reply that is not the last turn.
- **Expected:** `Retry` is disabled during streaming, and clicking `Retry` on a message regenerates *that* turn.
- **Actual:** `ChatPanel.tsx:957-969` lacks `disabled={isStreaming}`, and `retryLast()` (`useChatStore.ts:982-1014`) has no `if (get().isStreaming) return;` guard—so it slices `messages`, wipes SQLite via `chatClearThread`, and launches a duplicate stream while the prior one keeps emitting chunks. When idle, clicking any earlier `Retry` always re-runs the *final* user prompt in the thread.
- **Files & Lines:** `src/chat/ChatPanel.tsx:957-969`, `src/chat/useChatStore.ts:982-1014`.
- **Suggested Fix:** Pass `disabled={isStreaming}` on `Retry`, guard `if (get().isStreaming) return;` inside `retryLast`, and pass `messageId` (analogous to `editAndResendMessage`) to retry from the clicked turn.

#### `HIGH-04`: Clicking Home Brand While Thread Active Appends Home Prompt to Old Conversation
- **Steps to Reproduce:** View or load an existing non-empty conversation (`threads[0]` on startup, or after clicking `"Studio AI"` in `TitleBar.tsx:52-58`), then type a new topic on the Home screen and send.
- **Expected:** Home represents a fresh chat (`startNewChat`) unless continuing the empty thread.
- **Actual:** `TitleBar.tsx:52-58` sets `activeScreen('start')` without resetting `activeThreadId`; on startup `App.tsx:29` loads `threads[0]`'s messages into `useChatStore`, so sending from Home appends the prompt onto the bottom of that previous conversation.
- **Files & Lines:** `src/app/TitleBar.tsx:52-58`, `src/chat/useChatStore.ts:342-346`, `src/home/HomeView.tsx:236-247`.
- **Suggested Fix:** Clicking `"Studio AI"` or sending from Home when `useChatStore.getState().messages.length > 0` should create/select an empty thread via `startNewChat()` before appending the Home prompt, or keep Home decoupled (`activeThreadId = null` until first Home message is sent).

#### `HIGH-05`: Provider Type (`preset`) Changes Silently Dropped When Editing in `ModelsView`
- **Steps to Reproduce:** Open `Models`, select an existing provider, change `Type` dropdown (e.g. from Custom/OpenAI to Ollama/Anthropic), click `Save`.
- **Expected:** Provider `preset`, `kind`, and `isLocal` update cleanly.
- **Actual:** `ModelsView.tsx:167-180` calls `updateProvider({ id, name, baseUrl, enabled })`, omitting `preset`, `kind`, and `isLocal` (`useRegistryStore.ts:183-204`), so API calls continue hitting the old protocol endpoint with the new URL.
- **Files & Lines:** `src/dock/ModelsView.tsx:167-180, 217-229`, `src/registry/useRegistryStore.ts:75-81, 183-204`.
- **Suggested Fix:** Extend `UpdateProviderInput` and `updateProvider` to accept `preset` and update `preset`, `kind`, and `isLocal` via `getPresetMeta(preset)`.

#### `HIGH-06`: Connected Folder & `ProviderKind::Ollama` Security/Persistence Gaps (`tools.rs` & `providers.rs`)
- **Steps to Reproduce:** (A) Select a folder in `Tools`, restart Studio AI -> folder is gone (`null`). (B) Configure an `ollama` provider with non-localhost `http://` remote address -> `provider_chat` connects over plaintext HTTP, whereas OpenAI/Anthropic/Gemini reject it. (C) Ask `read_file` on a very large binary/log file inside the allowed folder -> `fs::read` loads the whole file into memory before slicing 64 KB.
- **Expected:** Connected folder persists in app config/SQLite (with a Clear button); `validate_and_normalize_url` protects all `provider_chat` kinds including Ollama; `read_folder_file` uses bounded `File::take(MAX_READ_BYTES + 1)`.
- **Actual:** `ToolsState.allowed_folder` is memory-only; `providers.rs:418-429` returns early into `ollama_chat` before `validate_and_normalize_url` on `line 433`; `tools.rs:177` calls `fs::read`.
- **Files & Lines:** `src-tauri/src/tools.rs:11-15, 161-185, 245`, `src-tauri/src/providers.rs:418-433`.
- **Suggested Fix:** Persist canonical folder path in `memory.db` / settings and revalidate on startup; call `validate_and_normalize_url` at top of `provider_chat` and `ollama_list_models`/`ollama_chat`; read at most `MAX_READ_BYTES + 1` bytes via `BufReader`/`take`; add `timeout(Duration::from_secs(15))` to `web_search` client.

---

### Medium Severity Bugs

#### `MED-01`: Theme Choice & Newly Created `activeAgentId` Not Persisted Across Restarts
- **Cause:** `useAppStore.ts:114, 132-137` stores `theme` in RAM only (always resets to `'dark'` on launch); `useAgentStore.ts:81-112` updates `activeAgentId` in `createAgent` and `deleteAgent` without writing `ACTIVE_AGENT_KEY` (`'studio-ai.active-agent.v1'`) to `localStorage`.
- **Files & Lines:** `src/store/useAppStore.ts:114, 132-137`, `src/registry/useAgentStore.ts:81-112`.
- **Suggested Fix:** Read/write `studio-ai.theme.v2` in `useAppStore`; extract a shared `persistActiveAgentId(id)` helper called from `setActiveAgent`, `createAgent`, and `deleteAgent`.

#### `MED-02`: Inspector Hardcodes Fake Memory & Offline Status (`ChatPanel.tsx`)
- **Cause:** `v2-inspector` hardcodes `"Local SQLite workspace memory"` (`line 1242`) even with 0 memories saved/used, shows checkmark `"Loaded local model ..."` unconditionally, evaluates `activeModel?.isLocal !== false ? 'Runs on this device' : 'Cloud provider'` (`line 1249`) to `'Runs on this device'` when offline (`null`), and only scans `latestAssistantSteps` for `"files in this chat"`.
- **Files & Lines:** `src/chat/ChatPanel.tsx:1182-1251`.
- **Suggested Fix:** Track matched memory count per message/thread in `useChatStore`, aggregate file steps across all messages in the thread, and display `"Offline · No model connected"` when `!activeModel`.

#### `MED-03`: Undefined CSS Tokens Break Composer Glow & Markdown Tables
- **Cause:** `ChatPanel.css:452` uses `var(--focus-ring-soft)` and `MarkdownContent.css:76,81` use `var(--border-hairline)` and `var(--surface-pill)`, none of which exist in `src/theme/tokens.css`.
- **Files & Lines:** `src/chat/ChatPanel.css:452`, `src/chat/MarkdownContent.css:76,81`, `src/theme/tokens.css:1-188`.
- **Suggested Fix:** Replace with `var(--color-border-subtle)` and `var(--color-bg-surface)` (and drop/replace `--focus-ring-soft` with `var(--color-focus)` border).

#### `MED-04`: `Per-Agent` Model Override Causes Model Display vs Execution Mismatch
- **Cause:** `useChatStore.ts:518` sends to `activeAgent.model ?? get().activeModel` (and overwrites global `activeModel` at `line 612`), while `HomeView.tsx:136`, `ChatPanel.tsx:157`, `WorkspaceSidebar.tsx:103`, `StageModeOverlay.tsx:26`, and `SettingsDrawerPanel.tsx:41` only inspect `preferredModel` (`useChatStore.activeModel`). Switching models in Home/Chat dropdowns appears to work while silently using `activeAgent.model`.
- **Files & Lines:** `src/chat/useChatStore.ts:518, 612`, `src/home/HomeView.tsx:136`, `src/chat/ChatPanel.tsx:157`, `src/dock/WorkspaceSidebar.tsx:103`, `src/orb/StageModeOverlay.tsx:26`.
- **Suggested Fix:** Create a selector `useEffectiveActiveModel()` returning `resolveActiveProviderModel(activeAgent.model ?? activeModel)` (or indicate `Controlled by <Agent>` and disable/sync picker cleanly).

#### `MED-05`: `DotSphere` Re-renders 210 SVG Circles via React State at 60Hz & Lacks Error Cue
- **Cause:** `DotSphere.tsx:76-89` calls React `setAngle` and `setPulse` inside `requestAnimationFrame`, triggering full React reconciliation of 210 `<circle>` elements 60 times/sec per mounted instance (even emitting `act(...)` warnings across `App.test.tsx`), and renders `state === 'error'` purely by spinning slower (`0.05` vs `0.16`) without shape/outline cues.
- **Files & Lines:** `src/orb/DotSphere.tsx:66-148`.
- **Suggested Fix:** Update `<circle>` `cx`/`cy`/`r`/`fill-opacity` attributes via SVG element refs inside `requestAnimationFrame` without React `setState`, and render a distinct broken/double ring or stroke cue for `state === 'error'`.

#### `MED-06`: Voice Mic Lifecycle Bugs in `ChatPanel` and `HomeView`
- **Cause:** `ChatPanel.tsx:329-330` sets `recognitionRef.current = null` in `onend` without calling `stopMic()`, leaving `isMicListening` and the WebAudio `AnalyserNode` active after speech ends. `HomeView.tsx:167-172` stops streams on unmount without resetting `useOrbStore.state` / `audioBands`, so navigating away mid-listening strands the orb in `'listening'`. `HomeView.tsx:433` does not disable Mic when voice APIs are missing or streaming.
- **Files & Lines:** `src/chat/ChatPanel.tsx:329-330`, `src/home/HomeView.tsx:167-172, 424-441`.
- **Suggested Fix:** Call `stopMic()` inside `ChatPanel`'s `recognition.onend`; reset orb state/bands in `HomeView` unmount cleanup; match disabled logic on Mic button across both views.

#### `MED-07`: Errored Assistant Replies Not Persisted to SQLite; Home Cloud-Consent Cancel Erases Draft
- **Cause:** `useChatStore.ts:940-965` writes failed error messages only to `localStorage` (`saveMessages`), not SQLite (`chatUpsertMessage`). On reload, failed replies disappear. On Home, `HomeView.tsx:244` clears `draft` and switches to `conversation` before cloud consent resolves (`useChatStore.ts:559`); clicking `Cancel` loses the user's unsent text.
- **Files & Lines:** `src/chat/useChatStore.ts:559, 940-965`, `src/home/HomeView.tsx:244-246`.
- **Suggested Fix:** Upsert error messages into SQLite if `threadId` exists; defer clearing `draft` until `sendMessage` gets consent (or preserve draft/show cloud consent modal before switching views).

#### `MED-08`: CSS Dependency Inversion Between `WorkspaceViews.css`, `FirstRunModal`, `SettingsModal`, & `ToolsView`
- **Cause:** `FirstRunModal.tsx`, `SettingsDrawerPanel.tsx`, `ToolsView.tsx`, and `ChatPanel.tsx:517` rely on `.dock-panel__*`, `.dock-switch*`, and `.rail-chat-row__select` CSS classes defined only in `src/dock/WorkspaceViews.css:314-458` (imported globally via `src/app/App.tsx:16` rather than in those components).
- **Files & Lines:** `src/app/App.tsx:16`, `src/dock/WorkspaceViews.css:314-458`, `src/app/FirstRunModal.tsx:99-118`, `src/dock/SettingsDrawerPanel.tsx:73-295`.
- **Suggested Fix:** Extract shared button/input/switch primitives into a dedicated imported stylesheet (or migrate modals/settings cleanly to `.v2-btn`, `.v2-input`, `.v2-switch` in shared `ui/` styles).

---

### Low Severity Bugs

#### `LOW-01`: Accessibility Gaps — Modal Focus Restore/Trap & Narrow Sidebar Backdrop
- **Details:** `SettingsModal.tsx` does not restore focus to the Settings button on `Escape` or `X` close (only `SearchChatsModal` does); none of `SettingsModal`, `SearchChatsModal`, or `FirstRunModal` traps `Tab` focus; `SelectDropdown.tsx` `Escape` handler only binds to `<button>` trigger, not document while open; below `820px` width, `WorkspaceSidebar.css:256-264` overlays fixed without backdrop, Escape key, or outside-click dismiss; `ChatPanel` `...` menu does not close on `Escape`; `.v2-inspector` disappears `<1020px` with no toggle to inspect steps/files on 800–1020px windows (`tauri.conf.json` `minWidth` is `800`).
- **Files & Lines:** `src/app/SettingsModal.tsx:1-65`, `src/dock/WorkspaceSidebar.css:256-264`, `src/chat/ChatPanel.tsx:214-228, 507`, `src/ui/SelectDropdown.tsx:113-119`, `src/chat/ChatPanel.css:832-836`.

#### `LOW-02`: `WorkspaceSidebar` Missing Thread Rename/Delete, Home Nav, & Full-Table Memory Query
- **Details:** Thread Rename & Delete exist only inside `ChatPanel`'s `...` menu (not in `WorkspaceSidebar` thread rows); `WorkspaceSidebar` calls full `listMemories()` (`memory_list`) on every screen switch just to read `.length` (`WorkspaceSidebar.tsx:96-101`). `MemoryView` lacks a `"Clear all"` UI button even though `memory_clear` exists; `ModelsView` lacks provider `enabled` toggle and `Clear API key` button even though `updateProvider({ enabled })` and `clearProviderKey()` exist in `useRegistryStore`.
- **Files & Lines:** `src/dock/WorkspaceSidebar.tsx:96-101, 142-162`, `src/dock/MemoryView.tsx:119-129`, `src/dock/ModelsView.tsx:100-344`.

#### `LOW-03`: Sequential Provider Polling Slows Startup & `refreshAllModels` Blocks Offline
- **Details:** `useRegistryStore.ts:253` uses a sequential `for (const provider of enabledProviders)` loop instead of `Promise.allSettled`, so a slow/unreachable local server (`10s` HTTP timeout) delays loading already-ready cloud providers.
- **Files & Lines:** `src/registry/useRegistryStore.ts:253-280`.

#### `LOW-04`: `StageModeOverlay`, `OrbDevPanel`, `SettingsDrawerPanel`, & Streaming UTF-8 Quirks
- **Details:** `StageModeOverlay.tsx:52-60` shows `"Listening for your next instruction"` for `'idle'` and `'error'` states and lacks a mic control; `SettingsDrawerPanel.tsx:222` Reduced Motion switch toggles only `null <-> true` (cannot select `false` to override OS reduced motion); `OrbDevPanel.tsx` displays non-functional Three.js `Quality Tier` / `Progress` / hardcoded `60 FPS`; `ollama.rs:321` & `providers.rs:593` decode TCP byte chunks individually via `String::from_utf8_lossy(&bytes)` which can mangle multi-byte UTF-8 characters split across network packets; `package.json:4`, `Cargo.toml:3`, and `tauri.conf.json:4` still report `"1.0.1"`.
- **Files & Lines:** `src/orb/StageModeOverlay.tsx:52-60`, `src/dock/SettingsDrawerPanel.tsx:221-223`, `src/orb/OrbDevPanel.tsx:52-238`, `src-tauri/src/ollama.rs:321`, `src-tauri/src/providers.rs:593`, `package.json:4`, `src-tauri/Cargo.toml:3`, `src-tauri/tauri.conf.json:4`.

---

### Cross-Cutting Checks (Errors, Race Conditions, Double Sends, Lost Data, Security, Performance, Accessibility)

| Category | Observed Behavior & Findings | Key File(s) |
| --- | --- | --- |
| **Error Handling** | `explainChatError` classifies 401/403, 404, 429, timeout, offline, and missing Tauri runtime clearly; however failed error messages on turn completion only call `saveMessages` (`localStorage`) and are not upserted to SQLite. Network timeouts are missing on `web_search`, `ollama_chat`, `ollama_list_models`, and `provider_chat`. | `src/chat/useChatStore.ts:220-264, 940-965`, `src-tauri/src/tools.rs:245`, `src-tauri/src/ollama.rs:201, 251`, `src-tauri/src/providers.rs:441` |
| **Race Conditions** | **Critical:** `ChatPanel` mount triggers `initializeChatStore()`, racing with `HomeView`'s `sendMessage()` async pre-checks and wiping `messages`/`activeThreadId`. Concurrent `refreshAllModels` / thread switches lack cancellation tokens on old async loads. | `src/chat/ChatPanel.tsx:199-206`, `src/chat/useChatStore.ts:314-350, 546-624` |
| **Double Sends** | Rapid clicks / `Enter` before async `getAllowedFolder` / `hasSearchApiKey` / `searchMemories` / cloud consent resolve bypass `if (!text \|\| get().isStreaming)` (`line 512`), because `isStreaming` isn't set `true` until `line 613`. Clicking `Retry` mid-stream also duplicates sends (`line 957-969`). | `src/chat/useChatStore.ts:510-619, 982-1014`, `src/chat/ChatPanel.tsx:957-969` |
| **Lost Data** | (1) Home sends lost via `CRIT-01`. (2) Cloud-consent `Cancel` loses cleared Home draft (`HomeView.tsx:244`). (3) Light theme preference, created `activeAgentId` (`createAgent`/`deleteAgent`), `allowed_folder` in Rust, and `ToolsView` manifest toggles reset on restart. (4) Errored replies disappear from SQLite on reload. | `src/home/HomeView.tsx:244`, `src/store/useAppStore.ts`, `src/registry/useAgentStore.ts:81-112`, `src-tauri/src/tools.rs:11-15` |
| **Security & Privacy** | **Good:** Strict Tauri CSP (`script-src 'self'`), bundled local `@fontsource` fonts, `DOMPurify.sanitize` on Markdown, Windows Credential Manager `keyring` for keys, `[UNTRUSTED_TOOL_DATA]` prompt framing, `userName` never leaves device (`PRIVACY.md` accurate). **Gap:** `provider_chat` skips `validate_and_normalize_url` when `kind == Ollama` (`providers.rs:418-429`), and `tools.rs:177` `fs::read` loads full file size into RAM before slicing 64 KB. | `src-tauri/tauri.conf.json:26`, `src-tauri/src/providers.rs:76-101, 418-433`, `src-tauri/src/tools.rs:50-65, 177`, `src/chat/MarkdownContent.tsx:101` |
| **Performance** | `DotSphere.tsx:76-123` updates React state (`setAngle`, `setPulse`) 60 times/sec, re-rendering 210 SVG `<circle>` elements in VDOM every animation frame. `useRegistryStore.refreshAllModels` loops providers sequentially. `WorkspaceSidebar` queries full `memory_list()` on every screen switch just for `.length`. | `src/orb/DotSphere.tsx:66-148`, `src/registry/useRegistryStore.ts:253`, `src/dock/WorkspaceSidebar.tsx:96-101` |
| **Accessibility** | Good ARIA roles, labels, and monochrome status icons+borders (`DESIGN_TOKENS.md`). Gaps: `SettingsModal` does not restore focus or trap `Tab`; narrow sidebar overlay (`<=820px`) lacks backdrop/Escape; `.v2-inspector` vanishes `<1020px` with no fallback; `...` menu & portaled `SelectDropdown` miss Escape on document/menu focus; missing CSS tokens break Markdown tables & composer focus ring. | `src/app/SettingsModal.tsx`, `src/dock/WorkspaceSidebar.css:256-264`, `src/chat/ChatPanel.css:452, 832-836`, `src/chat/MarkdownContent.css:76-81` |

---

### Stitch Export Leftovers, Dead Code & External Script Audit

1. **External Scripts / Fonts / Styles Check:**
   - **Active runtime (`index.html`, `src/`, `tauri.conf.json`):** Clean. Zero external `<script>`, CDN `<link>`, Tailwind runtime, or remote font URLs exist in `src/` or `index.html`. Fonts (`@fontsource/*`) are bundled locally in `dist/assets/*.woff2`, and `tauri.conf.json:26` enforces `default-src 'self'; script-src 'self'`.
   - **Design reference exports (`assets/V2/V2 UI,UX/studio_ai_*/code.html`):** Static Stitch HTML files contain `<script src="https://cdn.tailwindcss.com...">`, kept only under `assets/V2/` and not bundled into `dist/`.
2. **Dead / Unmounted Modules Still Present in `src/` (21 files + 4 dead test suites):**
   - `src/brand/`: `LogoCard.tsx`, `LogoCard.css`, `index.ts` (entire module dead).
   - `src/dock/` dead files: `FixedDock.tsx`, `FixedDock.css`, `FixedDock.test.tsx`, `LeftRail.tsx`, `LeftRail.css`, `LeftRail.test.tsx`, `ChatsDrawerPanel.tsx`, `AgentsPanel.tsx`, `ModelsPanel.tsx`, `DockIcon.tsx`.
   - `src/orb/` dead files: `OrbArea.tsx`, `OrbArea.css`, `ParticleSphere.tsx`, `ParticleSphere.test.tsx`, `HomeOrbMesh.tsx`, `createFibonacciGeometry.ts`, `particleShaders.ts` (keeping unused `three`, `@react-three/fiber`, and `@types/three` in `package.json`).
   - `src/theme/`: `ThemePreviewV2.tsx`, `ThemePreviewV2.css`, `ThemePreviewV2.test.tsx` (reachable only with `?preview=v2`, still displays early Phase 1 mock copy `Good evening, Alex`, `Attach / Writing style / Citation`).
3. **Unused Exported Store/UI/Adapter Fields:**
   - `useAppStore.ts`: `requestedDrawer`, `requestDrawer`, `isSheetOpen`, `setSheetOpen`, `toggleSheet`, `activeView`/`setActiveView` (legacy alias; `SearchChatsModal` & `ChatPanel` still use `setActiveView`, while `App`/`HomeView`/`WorkspaceSidebar` use `setActiveScreen`).
   - `ChatPanel.tsx:446-455`: `.chat-panel__grabber` DOM button (`display: none`).
   - `src/adapters/ollama.ts`: `listOllamaModels`, `chatWithOllama`, `ollamaModelsToManifests` + Rust `ollama_list_models` (`ollama.rs:200`) are bypassed in active app flows by `providers.rs`.
   - `src/registry/sampleManifests.ts`: `tool.workspace-files`, `tool.web-search`, `agent.assistant`, `feature.developer-mode`, `feature.reduced-motion`, `memory.sqlite` (none wired except `tool.ollama-tools`).
4. **Hardcoded / Sample Data & Lost Spec Features:**
   - `ChatPanel.tsx:1242`: `"Local SQLite workspace memory"` hardcoded string in Inspector.
   - `ChatPanel.tsx:1184`: `"Loaded local/cloud model ..."` hardcoded as succeeded without connection verification.
   - `HomeView.tsx:40-63` & `ChatPanel.tsx:52-56`: Sample prompt cards differ between Start (3 cards, fills input) and empty Chat (3 different `EXAMPLE_TASKS`, immediately sends!).
   - **Lost vs `PLAN.md` / Phase 2:** Left rail Features drawer (`SAMPLE_MANIFESTS` `Features` section unreachable), 4th quick-start card (`Explain how AI models work`), Home `Writing style` & `Citation` `"Coming soon"` buttons (dropped), Commands search promised by TitleBar placeholder `"Search chats and commands, Ctrl K"`, thread Rename/Delete in sidebar list, and Clear All Memories button.

---

## 7. Missing Tests & Phased Fix Order

### Why Existing Tests (`41/41` Passing) Missed These Bugs

1. **`isTauriRuntime()` is `false` in `jsdom`:** Both `App.test.tsx` and `ChatPanel.test.tsx` run without `window.__TAURI_INTERNALS__`, so `initializeChatStore()` (`useChatStore.ts:315-317`) returns on line 1, **never invoking `chatListThreads`/`chatGetMessages`** and completely hiding `CRIT-01`.
2. **`HomeView.test.tsx` Mocks `sendMessage` in Isolation:** `HomeView.test.tsx:69` replaces `useChatStore.sendMessage` with `vi.fn()` and never renders `<App />` switching from `HomeView` to `<ChatPanel />`.
3. **False Confidence from Dead-Code Suites:** 9 of the 41 passing Vitest assertions (`FixedDock.test.tsx` [5], `LeftRail.test.tsx` [2], `ParticleSphere.test.tsx` [2], plus `ThemePreviewV2.test.tsx` [1]) test unmounted V1/Phase 2 code.
4. **Active V2 Screens Have Zero Dedicated Tests:** `TitleBar.tsx`, `WorkspaceSidebar.tsx`, `AgentsView.tsx`, `ModelsView.tsx`, `MemoryView.tsx`, `ToolsView.tsx`, `FirstRunModal.tsx`, `SettingsModal.tsx`, `StageModeOverlay.tsx`, `DotSphere.tsx`, and `MarkdownContent` table CSS are untouched by unit tests (only superficial navigation smoke checks in `App.test.tsx`).
5. **No Rust Provider HTTP/SSE Tests & Unlinkable `cargo test`:** `providers.rs` has zero unit tests covering OpenAI-compat, Anthropic, or Gemini request serialization / chunk parsing / tool calls, and `cargo test` fails to link in this environment due to missing MSVC `link.exe`.
6. **CSS Token Audit Stops at Colors:** `noHardcodedColors.test.ts` catches hex/rgb/named colors but does not verify that `var(--...)` usages exist in `tokens.css`.

### Missing Tests to Add

- **Integration (Mock Tauri Runtime enabled):** Full `<App />` flow clicking Send / pressing `Enter` on `HomeView` with mocked `__TAURI_INTERNALS__` (`chat_list_threads`, `chat_get_messages`, `chat_create_thread`, `chat_upsert_message`, `provider_chat`, emitting `'ollama://chat-chunk'`) verifying user bubble, streamed reply, and SQLite upsert persist without overwrite (`CRIT-01`).
- **Concurrency & Guard Tests:** Double-send during slow async `searchMemories`/`getAllowedFolder`, cloud-consent cancellation preserving draft, and `Retry` disabled + guarded while streaming + retrying specific turn (`HIGH-02`, `HIGH-03`, `MED-07`).
- **Toggle & Persistence Tests:** `ToolsView` switches actually removing `list_files`/`read_file`/`web_search` from `systemPrompt` and `chatWithProvider` `tools` payload (`HIGH-01`); `ModelsView` preset editing updating `kind`/`isLocal` (`HIGH-05`); `theme` & `activeAgentId` persisting across re-mounts (`MED-01`).
- **Component & A11y Tests:** `SettingsModal` focus restoration & Escape, `AgentsView` / `MemoryView` / `WorkspaceSidebar` CRUD, `StageModeOverlay` idle/error states, `ChatPanel` `recognition.onend` cleanup (`MED-06`), CSS custom-property existence test checking every `var(--x)` against `tokens.css` (`MED-03`).
- **Rust Unit Tests (`providers.rs`):** SSE chunk accumulation for `OpenaiCompat` partial `tool_calls` JSON + `tool_call_id`, `Anthropic` `tools`/`tool_use`, `Gemini` `functionCall`, and `validate_and_normalize_url` applied to `ProviderKind::Ollama` (`CRIT-02`, `HIGH-06`).

### Recommended Fix Order (Small Phases)

1. **Phase 1 — Fix Sending, Streaming Race & Double-Send Safety (Unblocks core usage):**
   - Remove redundant `initializeChatStore()` from `ChatPanel.tsx:199-200` (and guard `initializeChatStore()` against re-running or overwriting active runs in `useChatStore.ts`).
   - Add synchronous in-flight guard in `sendMessage` before awaits (`HIGH-02`), handle Home -> new thread creation cleanly (`HIGH-04`), keep `HomeView` draft until cloud consent succeeds (`MED-07`), guard/fix `Retry` (`HIGH-03`), and persist error messages to SQLite.
2. **Phase 2 — Fix Non-Ollama Tools, Tool Toggles & Rust Safety:**
   - Implement `Anthropic` & `Gemini` tool definitions/parsing and fix `OpenaiCompat` chunked tool-call buffering + `tool_call_id` (`CRIT-02`).
   - Wire `ToolsView` switches (`tool.workspace-files`, `tool.web-search`, `memory.sqlite`) into `useChatStore`/`buildSystemPrompt` and persist (`HIGH-01`).
   - Persist `allowed_folder` across restarts + add Clear button; bound `read_folder_file` reads with `take(MAX_READ_BYTES + 1)`; enforce `validate_and_normalize_url` on `Ollama` inside `provider_chat`; add timeout to `web_search`; fix multi-byte UTF-8 SSE decoding (`HIGH-06`, `LOW-04`).
3. **Phase 3 — Fix State Persistence, Provider Editing, Inspector & Voice:**
   - Fix `ModelsView` / `updateProvider` to update `preset`/`kind`/`isLocal` (`HIGH-05`); parallelize `refreshAllModels` (`LOW-03`); add `enabled` toggle & `Clear API key`.
   - Persist `theme` & `activeAgentId` (`MED-01`); unify `useEffectiveActiveModel` across Home/Chat/Sidebar/StageMode (`MED-04`).
   - Replace fake Inspector `"Local SQLite workspace memory"` and offline `"Runs on this device"` (`MED-02`); fix `ChatPanel` `recognition.onend` and `HomeView` unmount orb reset (`MED-06`).
4. **Phase 4 — Polish CSS Tokens, Performance, Stage Mode & Accessibility:**
   - Fix missing `--focus-ring-soft`, `--border-hairline`, `--surface-pill` (`MED-03`) and untangle `.dock-*` styles out of `WorkspaceViews.css` (`MED-08`).
   - Convert `DotSphere.tsx` from 60Hz React state to direct SVG DOM ref updates and add `error` visual cue (`MED-05`).
   - Fix `StageModeOverlay` idle/error captions & add mic control; restore focus in `SettingsModal`, add narrow sidebar backdrop + Escape, add `...` menu Escape (`LOW-01`, `LOW-04`); add Rename/Delete to `WorkspaceSidebar` & Clear All to `MemoryView` (`LOW-02`).
5. **Phase 5 — Dead Code Cleanup & Test Suite Overhaul:**
   - Remove unmounted `src/brand/`, V1 `FixedDock`/`LeftRail`/`ChatsDrawerPanel`/`AgentsPanel`/`ModelsPanel`, and `ParticleSphere`/`OrbArea`/`HomeOrbMesh` (or drop unused `three`/`@react-three/fiber` deps once confirmed no longer wanted).
   - Add integration, Rust provider SSE, and CSS token validation tests listed above.

---

## 8. Command Results & Unverified Scope

### Observed CLI Check Results

| Check | Command | Exit Code | Duration / Summary | Exact Result |
| --- | --- | --- | --- | --- |
| ESLint | `npm run lint` (`eslint .`) | `0` | `3m 1s` (ran concurrently) | Passed with 0 errors and 0 warnings. |
| Frontend Tests | `npm test` (`vitest run`) | `0` | `138.70s` | **10/10 test files passed, 41/41 tests passed** (`FixedDock.test.tsx` [5], `App.test.tsx` [7], `LeftRail.test.tsx` [2], `SelectDropdown.test.tsx` [1], `HomeView.test.tsx` [5], `ChatPanel.test.tsx` [10], `ParticleSphere.test.tsx` [5], `ThemePreviewV2.test.tsx` [1], `noHardcodedColors.test.ts` [1], `ollama.test.ts` [4]). Stderr emitted React `act(...)` warnings from `DotSphere` animation ticks in `WorkspaceSidebar`, `HomeView`, `ChatPanel`, `StageModeOverlay`, and `SettingsDrawerPanel`, plus Three.js `THREE_CJS_DEPRECATED` warnings. |
| TypeScript & Vite Build | `npm run build` (`tsc && vite build`) | `0` | `2m 43s` (Vite build `46.52s`) | `tsc` passed cleanly; Vite transformed 2371 modules -> `dist/index.html` (0.46 kB), `dist/assets/index-Bx96FtXN.css` (80.65 kB), `dist/assets/index-B0UAl9Sn.js` (482.46 kB), plus 8 bundled `.woff2` `@fontsource` files. |
| Rust Typecheck | `cargo check --manifest-path src-tauri/Cargo.toml` | `0` | `1.93s` (clean incremental after initial `1m 36s` build) | Compiled `studio-ai` lib and bin targets cleanly (non-code incremental hard-linking warning only). |
| Rust Unit Tests | `cargo test --manifest-path src-tauri/Cargo.toml` | `1` | Failed during test linking | **Failed:** `error: linker 'link.exe' not found` (MSVC linker not present in shell `PATH`). |

### Everything Not Verified Live

Because this audit did not launch an interactive Tauri WebView2 desktop process (`npm run tauri dev`) or link Rust test binaries, the following behaviors are **unverified at runtime** (`[Inferred]` only from source inspection):

- Live `npm run tauri dev` desktop startup, borderless window dragging (`data-tauri-drag-region`), `getCurrentWindow().setTheme(theme)`, and Minimize/Maximize/Close buttons.
- End-to-end live SQLite (`memory.db`) reads/writes (`chat_*`, `memory_*`, legacy migration) and exact UI timing of the `CRIT-01` race condition in WebView2 (proven by static control-flow trace; exact frequency depends on IPC latency vs React mount timing **[Inferred]**).
- Live HTTP/SSE requests to Ollama, LM Studio, `llama.cpp`, OpenAI, Anthropic, Google Gemini, OpenRouter, and Brave Web Search API.
- Live Windows Credential Manager (`keyring` `com.studioai.app`) key persistence/deletion.
- Live native folder dialog (`rfd::AsyncFileDialog`) and OS filesystem reads (`list_folder_files`, `read_folder_file`).
- Live WebView2 media & speech APIs (`navigator.mediaDevices.getUserMedia`, `AudioContext`, `SpeechRecognition`, `window.speechSynthesis`).
- Live Rust unit tests (`tools::tests::resolve_safe_path_blocks_traversal_and_strips_prefix`, `memory::tests::sqlite_memory_crud_and_atomic_clear`), blocked by missing `link.exe`.
- Visual pixel layout, text truncation, and scroll behavior across `800px`–`1440px` widths and `100%`/`125%`/`150%` Windows DPI scaling.
