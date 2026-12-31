# Studio AI v2.0.0 — Background Audit & Fix Plan

This document lists every UI, CSS, state, and Tauri integration bug found during the codebase audit, along with the exact fix for each.

---

## 1. Broken Chat Top Bar & Legacy Responsive Rules (`ChatPanel.css`)
- **Symptom**: In Conversation view, the `New Chat v  +  ...` header bar has mismatched padding relative to the `720px` reading column, `.chat-panel__thread-wrap` clips titles at `max-width: 230px`, and legacy `@media (max-width: 900px)` rules turn `.chat-panel` into a `1.0.x` fixed bottom sheet.
- **Fix**:
  - Set `.v2-conv-shell .chat-panel__header` padding to `12px 0` (aligned flush with `.chat-panel__messages-wrap` and `.chat-panel__composer`).
  - Remove `max-width: 230px` on `.chat-panel__thread-wrap` so thread titles use available header width cleanly.
  - Scope/remove the `1.0.x` fixed-bottom-sheet media query inside `.v2-conv-shell .chat-panel` so medium/narrow windows keep the V2 conversation layout cleanly scrollable and responsive.

---

## 2. Unstyled Controls Due to Unmounted `FixedDock.css` / `LeftRail.css`
- **Symptom**: `SettingsDrawerPanel`, `FirstRunModal`, `ToolsView`, and `ChatPanel` (rename input) use `.dock-panel__*`, `.dock-switch*`, and `.rail-chat-row__select` classes, but neither `FixedDock.tsx` nor `LeftRail.tsx` is mounted in `App.tsx`, so their CSS files are never loaded in the live app.
- **Fix**:
  - Move all shared switch, input, button, and list-row styles (`.v2-switch`, `.v2-input`, `.v2-btn`, `.v2-list-row`) into `src/dock/WorkspaceViews.css` / `src/app/SettingsModal.css` / `src/app/FirstRunModal.css` and import them directly in the components that use them.

---

## 3. `FirstRunModal` Opens Behind `SettingsModal` (`z-index` inversion)
- **Symptom**: Clicking **Open** on *First-Run Setup* inside `SettingsModal` (`z-index: 65`) opens `FirstRunModal` (`z-index: 60`) *underneath* `SettingsModal`, making it unreachable.
- **Fix**:
  - Close `SettingsModal` (`setSettingsOpen(false)`) when `resetOnboarding()` is clicked, and raise `.first-run-backdrop` to `z-index: 75`.

---

## 4. Tauri Borderless Title Bar Drag Region (`TitleBar.tsx`)
- **Symptom**: Having `data-tauri-drag-region` on the outer `<header>` element can intercept pointer events on child buttons in WebView2 on Windows.
- **Fix**:
  - Put `data-tauri-drag-region` only on the non-interactive `.v2-titlebar__spacer` (and non-button empty space), never wrapping interactive buttons.

---

## 5. Stale Memory Count in `WorkspaceSidebar`
- **Symptom**: `WorkspaceSidebar` only calls `listMemories()` when `activeScreen` changes; adding or deleting a fact inside `MemoryView` does not update the sidebar's `Memory` badge until navigating away.
- **Fix**:
  - Add a lightweight `memoryVersion` counter (or `memories` count) in `useAppStore` (incremented on save/update/delete/clear) so `WorkspaceSidebar` refreshes immediately.

---

## 6. `retryLast` Does Not Sync SQLite (`useChatStore.ts`)
- **Symptom**: `editAndResendMessage` syncs trimmed history to SQLite, but `retryLast` only updates `localStorage`, leaving the superseded AI message in SQLite on reload.
- **Fix**:
  - Share one helper `syncTrimmedThreadToDb(threadId, trimmedHistory)` between `retryLast` and `editAndResendMessage`.

---

## 7. Voice Dictation Overwrites Existing Draft (`HomeView.tsx`)
- **Symptom**: Using microphone speech-to-text in `HomeView` replaces `draft` instead of appending to existing typed text.
- **Fix**:
  - Capture the draft prefix before starting recognition and append the transcript cleanly, matching `ChatPanel`.

---

## 8. `Ctrl+K` Toggle & `Enter` on Cloud API Key (`SearchChatsModal.tsx`, `FirstRunModal.tsx`)
- **Symptom**: Pressing `Ctrl+K` while `SearchChatsModal` is already open doesn't toggle it closed; pressing `Enter` in the Cloud API key field in `FirstRunModal` doesn't submit.
- **Fix**:
  - Toggle `isSearchChatsOpen` on `Ctrl+K` and wire `onKeyDown` `Enter` on the Cloud API key input.

---

## 9. Inline Styles & Missing `DotSphere` Reduced-Motion Guard (`AgentsView.tsx`, `DotSphere.tsx`)
- **Symptom**: `AgentsView.tsx` has an inline `style` object on the allowed-tools row; `DotSphere` runs `setAngle(0)` synchronously inside `useEffect` on reduced-motion change.
- **Fix**:
  - Replace the inline style with `.v2-sublist__btn` in `WorkspaceViews.css` and initialize `DotSphere` state cleanly without redundant `setState` in `useEffect`.

---

## Execution Order
1. Fix `ChatPanel.css` header alignment, thread title width, and remove `1.0.x` sheet override.
2. Migrate shared switch/input/button styles out of `FixedDock.css` / `LeftRail.css` into `SettingsModal.css`, `FirstRunModal.css`, and `WorkspaceViews.css`.
3. Fix `FirstRunModal` `z-index` + auto-close `SettingsModal`, `TitleBar` drag region, `WorkspaceSidebar` memory count sync, `useChatStore` `retryLast` SQLite sync, `HomeView` voice append, `Ctrl+K` toggle, and `AgentsView` CSS class.
4. Run `npm run lint`, `npm run build`, and `npm test`, then commit on `v2`.
