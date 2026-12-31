# Studio AI v2 — Phase 4 Bug Hunt (`BUG_HUNT.md`)

**Environment Tested:** Live Vite app at `http://localhost:1420/` (browser runtime, Dark & Light themes, `1280×800` and `800×600` viewports) + code check for IME composition.  
**Browser Console Errors:** `0` uncaught JS/page errors (`0` console errors in HUD). Tauri IPC features (Ollama probe, SQLite Memory, Folder picker, Brave Search Keychain) show inline `"requires the Tauri desktop runtime"` errors in browser-only mode.

---

## High Severity

### `BH-01`: Narrow (`800×600`) `WorkspaceSidebar` overlays content with no backdrop and clips its `Settings` footer offscreen
- **Severity:** High
- **Steps:** Resize window to `800×600` with the sidebar expanded on Home (Light or Dark theme). Try clicking the covered Home area or scrolling to `Settings` at the bottom of the sidebar.
- **Expected:** Below `820px`, the overlay sidebar renders a dimmed backdrop, dismisses on outside click / Escape / navigation, and fits within `calc(100vh - 44px)` without clipping `Settings`.
- **Actual:** `WorkspaceSidebar` renders at `height: 600px` starting at `y=44`, pushing the bottom user footer (`Alex · Local workspace` + `Settings`) offscreen below `y=600`. It has no backdrop and clicking outside does not close it. At `800×600`, the top of the Home orb is also slightly clipped beneath the `TitleBar`.

### `BH-02`: `SearchChatsModal` (`Ctrl+K`) `ArrowDown` + `Enter` fails to open the selected chat and toggles Theme instead
- **Severity:** High
- **Steps:** Create a chat (`"New Chat"`), switch to Light theme, press `Ctrl+K` to open `SearchChatsModal`, press `ArrowDown`, then press `Enter`.
- **Expected:** Opens the highlighted chat thread in Conversation view and leaves the theme unchanged.
- **Actual:** The modal closed, stayed on Home instead of opening `"New Chat"`, and toggled the theme back from Light to Dark.

### `BH-03`: `StageModeOverlay` opens into `"Something went wrong"` with an active `Stop` button when no model is connected
- **Severity:** High
- **Steps:** On Home (with no model connected or after a failed prompt), click the `Stage mode` icon button.
- **Expected:** Stage mode shows an idle/disconnected prompt (e.g. `"Ready"` or `"No model connected"`) and disables `Stop` when not streaming.
- **Actual:** Immediately shows `"Something went wrong"` alongside an active `"Stop"` button even though nothing is running.

### `BH-04`: `ModelsView` clips URLs/placeholders, skips URL validation, clips 8th `Provider type` option, and deletes without confirmation
- **Severity:** High
- **Steps:** Open `Models` (`1280×800` with sidebar open). Inspect `Address` (`http://localhost:11434`) and `API key` (`"Optional for local"`), click `Test connection`, enter `"not-a-url"` and click `Save`, open `Provider type` dropdown, and click `Remove`.
- **Expected:** Inputs show full URLs and visible borders; invalid URLs fail validation before saving; `Test connection` shows status/error feedback; all 8 provider types fit cleanly without clipping; `Enabled` and `Save` are visually distinct; `Remove` asks confirmation and shows a visible focus ring.
- **Actual:** `Address` clips to `"http://localhost:"` / `"https://api.opena"`, `API key` placeholder clips `"Optional for loca"` (even on Cloud providers), `"not-a-url"` saves with no error, `Test connection` shows no visible feedback, `"Google Gemini (Cloud)"` wraps onto 2 lines clipping the 8th option (`"Custom OpenAI-Compatible (Cloud)"`), `Enabled` and `Save` share identical primary button styling, inputs blend into dark surface, and `Remove` deletes immediately with no confirmation or focus ring.

### `BH-05`: `SettingsView` Developer FPS pill/panel overlaps Sidebar & Settings content; `Clear Chat History` leaves thread in sidebar
- **Severity:** High
- **Steps:** Open `Settings`, turn `Developer Mode (FPS)` On, click `"Orb: error 60 FPS"`, then test `Chat History -> Clear -> Confirm clear`. Also inspect `Orb Colour` `"Default neutral"` swatch in Light theme.
- **Expected:** Developer FPS pill/panel does not cover sidebar navigation/footer or Settings content; clearing chat history removes or updates the sidebar thread state consistently; Light-theme swatch has a visible border; consistent spelling.
- **Actual:** The `"Orb: error 60 FPS"` pill overlaps the bottom-left sidebar footer (`Alex · Local workspace`) and expands over the sidebar/Settings; `Clear -> Confirm clear` keeps `"New Chat"` in the sidebar list; `"Default neutral"` swatch has near-zero contrast in Light theme; mixed US/UK spelling (`"Personalize"` vs `"Orb Colour"` / `"Summarise text"`).

### `BH-06`: Missing IME `isComposing` guard on `Enter` in composers (`HomeView`, `ChatPanel`)
- **Severity:** High
- **Steps:** Type Tamil or another IME-composed script in the Home or Chat composer and press `Enter` to confirm an IME candidate (`KeyboardEvent.isComposing === true`).
- **Expected:** `Enter` completes the IME composition without sending the message.
- **Actual:** Neither `HomeView` nor `ChatPanel` checks `event.nativeEvent.isComposing`, so pressing `Enter` during IME composition submits the message prematurely.

---

## Medium Severity

### `BH-07`: `FirstRunModal` ignores `Escape` / backdrop click, leaves `Continue` enabled when empty, and shows blank `"Local Servers"`
- **Severity:** Medium
- **Steps:** Load app on first run (or open `First-Run Setup` from Settings). Press `Escape` or click outside; leave `"Your Name"` empty; advance to `"Welcome to Studio AI"`.
- **Expected:** `Escape` / backdrop dismisses (or skips) cleanly; inputs have visible borders; `Continue` disables or clarifies `Skip` when empty; `"Local Servers"` shows detected status or an empty/error state.
- **Actual:** `Escape` and backdrop clicks do nothing; `Continue` stays enabled when empty; inputs blend into the dark card; `"Local Servers"` renders blank space below its heading.

### `BH-08`: `Select agent` dropdown on Home wraps `"Studio Assistant"` onto 2 lines and overlaps example cards
- **Severity:** Medium
- **Steps:** On Home, click the `Studio Assistant` (`Select agent`) dropdown.
- **Expected:** Options render on a single line with clean width and clear separation over cards below.
- **Actual:** `"Studio Assistant"` wraps onto two lines in a narrow menu overlapping the `"Plan a project"` card.

### `BH-09`: Home `Start voice input` toggles silently with no feedback when voice/STT is unavailable, and uses inconsistent labels
- **Severity:** Medium
- **Steps:** Click the mic button on Home (`Start voice input`) vs Chat (`Voice reaction only`).
- **Expected:** Consistent label/behavior; if mic/STT is unavailable, show a clear inline note or keep it off.
- **Actual:** Home mic toggles between `Start voice input` and `Stop voice input` with zero feedback when unavailable, and uses a different label than Chat (`Voice reaction only`).

### `BH-10`: `Ctrl+N` / clicking `"New Chat"` in sidebar from Home stays on Home instead of opening Chat view
- **Severity:** Medium
- **Steps:** On Home, press `Ctrl+N`, then click `"New Chat"` in the sidebar.
- **Expected:** Clicking a chat thread in the sidebar opens Conversation view (`ChatPanel`), and `Ctrl+N` either starts a fresh chat cleanly or focuses the Home composer without creating unused `"New Chat"` rows.
- **Actual:** Clicking `"New Chat"` in the sidebar after `Ctrl+N` left the view on Home (`ChatPanel` not shown).

### `BH-11`: No-model error message references nonexistent `"Models dock below"`; error card shows `Reply`/`Speak`; Inspector shows `"Ready"` while Offline
- **Severity:** Medium
- **Steps:** Send a prompt on Home with no model connected, then inspect the resulting Chat view and right Activity Inspector.
- **Expected:** Error text points to `Models` in the sidebar; error cards omit `Reply` and `Speak`; Inspector shows `Offline` / `Error` instead of `Ready` and shows an empty state under `Steps`.
- **Actual:** Error says `"Open the Models dock below..."`; error card renders `Copy`, `Reply`, `Retry`, and `Speak`; Inspector shows `"Ready"` above `"Offline · No model connected"` and blank space under `Steps`.

### `BH-12`: `AgentsView` missing search empty state, save feedback, `"Set Active"` control, and visible input borders
- **Severity:** Medium
- **Steps:** Open `Agents`, search `"zzz"`, create/edit an agent, and click `Save`.
- **Expected:** Shows `"No agents match..."` empty state, a save confirmation note, a `"Set Active"` action on non-active agents, and visible input borders in Dark theme.
- **Actual:** Blank list on no search match, no save feedback, no `"Set Active"` button for newly created agents, and low-contrast dark inputs.

### `BH-13`: `ToolsView` shows `"Ready"` on unconfigured tools, repeats copy, and nests clickable controls
- **Severity:** Medium
- **Steps:** Open `Tools` and inspect `Tool Calling`, `Read-Only Folder Access`, and `Brave Web Search`.
- **Expected:** Unconfigured tools (`No folder selected yet`, `Not set`) display `"Needs setup"` instead of `"Ready"`; no duplicate copy; no nested `<button>` inside clickable wrappers.
- **Actual:** Both unconfigured tools show `"Ready"`; `Tool Calling` and `Brave Web Search` repeat their subtitle under `"What it can access"`; tool cards wrap buttons inside a clickable card wrapper.

---

## Low Severity

### `BH-14`: Pressing `Enter` on whitespace-only Home composer inserts a newline (`\n`)
- **Severity:** Low
- **Steps:** Enter `"   "` in the Home composer and press `Enter`.
- **Expected:** Neither sends nor inserts a stray newline when `Send` is disabled.
- **Actual:** Inserts `\n` (`"   \n"`).

### `BH-15`: Home composer textarea stays locked at `52px` height on very long text
- **Severity:** Low
- **Steps:** Paste 1,250 characters into the Home `"Ask anything"` textarea.
- **Expected:** Auto-grows up to a comfortable max height (matching `ChatPanel`'s `adjustInputHeight`).
- **Actual:** Remains fixed at `52px` height.

### `BH-16`: Inconsistent `"No model"` control between Home (`No model connected`) and Chat (`No model v` with empty click)
- **Severity:** Low
- **Steps:** Compare the model control in Home vs Chat when 0 models are loaded; click `New Chat v` or `No model v` in Chat.
- **Expected:** Consistent label/behavior; clicking opens options or disables cleanly when empty.
- **Actual:** Home shows `"No model connected"` (link to Models), while Chat shows `"No model v"` combobox that opens no visible menu on click.

### `BH-17`: `SearchChatsModal` button advertises `"Search chats and commands"` while modal only searches chats
- **Severity:** Low
- **Steps:** Click `"Search chats and commands, Ctrl K"` in the TitleBar.
- **Expected:** Label matches functionality (`"Search chats"`), and modal centers cleanly without overlapping the sidebar border at `1280×800`.
- **Actual:** Modal placeholder says `"Search chats by title..."` and slightly overlaps the sidebar border at `1280×800`.

### `BH-18`: Missing `title` tooltips on `TitleBar` search and window control buttons
- **Severity:** Low
- **Steps:** Hover/inspect `Minimize window`, `Maximize window`, `Close window`, and `Search chats and commands` in `TitleBar`.
- **Expected:** Consistent `title` tooltips on all TitleBar icon/utility buttons.
- **Actual:** Only `Toggle sidebar` and `Switch to light/dark theme` have `title` attributes.

### `BH-19`: `MemoryView` heading inconsistency (`"Memory"` vs `"New memory"`) and live heading mutation before Save
- **Severity:** Low
- **Steps:** Open `Memory`, type in `Category` on the initial form, then click `+ Add memory`.
- **Expected:** Consistent `"New memory"` heading that updates only after saving.
- **Actual:** Initial form says `"Memory"` while `+ Add memory` says `"New memory"`, and typing in `Category` mutates the detail title immediately.
