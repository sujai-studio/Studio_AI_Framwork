# Studio AI v2.0.0 — UI/UX Redesign Plan

> **Scope**: UI/UX only. All existing backend adapters, model providers, tools, agents, SQLite memory, chat threads, and Tauri IPC commands remain unchanged.

- **Font**: Windows system UI (`Segoe UI Variable`, `Segoe UI`) or `Inter`; Lucide icons (`lucide-react`) exclusively (no SF Symbols, bundled SF fonts, or Apple logos).
- **Materials**: Glass is reserved for navigation and floating controls; text areas and cards stay solid and readable.
- **Orb**: Never scale the orb's `<canvas>` with CSS; animate the camera distance or orb radius inside WebGL so it stays sharp with no square edges.
- **New chat**: Only starts a new thread — it never clears or deletes an existing thread.

---

## 1. Screen Layouts

### 1.1 Home View (Desktop `> 900px`)

```text
+------+-------------------------------------------------------------------+
| [S]  |  [ Model Picker v ]                [ Search chats ]  [ + New chat ] |
|------+-------------------------------------------------------------------|
| [H]  |                                                                   |
| [C]  |                              (  o  )                              |
| [A]  |                       Good Evening, <Name>                        |
| [T]  |                        What's on your mind?                       |
| [M]  |                                                                   |
| [Me] |    +---------------------------------------------------------+    |
| [F]  |    | *  Ask AI a question or make a request...               |    |
|      |    |                                                         |    |
|      |    | [Attach] [Writing style v] [Think]    [Citation] (Mic)(^)|   |
|      |    +---------------------------------------------------------+    |
|      |                                                                   |
|      |    GET STARTED WITH AN EXAMPLE BELOW                              |
| [St] |    +----------+  +----------+  +----------+  +----------+         |
| [P]  |    | Card 1   |  | Card 2   |  | Card 3   |  | Card 4   |         |
+------+----+----------+--+----------+--+----------+--+----------+---------+
```

**Left Icon Rail (`56px` fixed width)**:
- Top: Studio AI mark (`[S]`)
- Primary nav: **Home** `[H]`, **Chats** `[C]`, **Agents** `[A]`, **Tools** `[T]`, **Models** `[M]`, **Memory** `[Me]`, **Features** `[F]`
- Bottom: **Settings** `[St]`, Local Profile badge `[P]` (shows user's initial/avatar)

**Top Bar**:
- Top-left: **Model picker** (`SelectDropdown` showing active provider + model)
- Top-right: **Search chats** button, **+ New chat** primary button *(no Invite button)*

**Center Stage**:
- Small ambient orb (`ParticleSphere` rendered with adjusted WebGL camera/radius — no CSS canvas scaling)
- Time-based greeting (`Good Morning` / `Good Afternoon` / `Good Evening`, plus `, <Name>` if set)
- Subtitle: `What's on your mind?` (with `your mind?` in accent gradient)
- Large solid/elevated composer with:
  - `Attach` (shows `"Coming soon"`), `Writing style` (shows `"Coming soon"`), `Deep thinking` toggle (active when supported by model)
  - `Citation` toggle (shows `"Coming soon"`), `Mic` voice input, `Send` (`↑`) / `Stop`
- `GET STARTED WITH AN EXAMPLE BELOW` + 4 clickable example cards (populate/send prompt on click)

---

### 1.2 Conversation View (Desktop `> 900px`)

```text
+------+------------------------------------+------------------------------+
| [S]  |  [ Model Picker v ]                |  (o) Chat Title      [New][.]|
|------+                                    |      Model / Mode            |
| [H]  |                                    |------------------------------|
| [C]  |                                    | (o) Assistant message...     |
| [A]  |                                    |     [Copy] [Speak]           |
| [T]  |           . * . * . * .            |                              |
| [M]  |         *   1.0.x Orb   *          |         +------------------+ |
| [Me] |           * . * . * . *            |         | User message     | |
| [F]  |                                    |         +------------------+ |
|      |                                    |                              |
|      |        [Task progress pill]        | (o) Thinking...              |
|      |                                    |------------------------------|
| [St] |                                    | ( Ask a follow-up... [Mic][^])|
+------+------------------------------------+------------------------------+
```

- **Left/Center Stage**: The same `ParticleSphere` orb grown to full `1.0.x` size via WebGL camera/radius and shifted left to balance the floating panel, with the `acting` progress pill underneath when tools run.
- **Floating Right Panel** (`clamp(340px, 32vw, 440px)`, `24px` inset from right/top/bottom, `24px` radius):
  - Styled after `chat.jpg`: frosted dark-navy glass frame (dark) or crisp frosted white glass frame (light), `1px` hairline border, solid/high-contrast message & composer surfaces.
  - Header: small orb avatar + thread title + active model/status + `New chat` (starts a new thread only, never clears/deletes) & `Chat options` menu (rename, clear, delete).
  - Messages: assistant turns paired with a mini orb avatar and clean prose (plus `Copy`, `Speak`, `Retry`); user turns in right-aligned solid-tinted bubbles; inline approval & cloud-consent banners preserved.
  - Bottom pill composer: input, `Deep thinking`, `Mic`, `Send` / `Stop`.

---

### 1.3 Rail Drawer & Modals

- Clicking **Chats**, **Agents**, **Tools**, **Models**, **Memory**, **Features**, or **Settings** in the left rail opens a frosted slide-over drawer (`360px` wide) anchored next to the rail (closing on `Escape` or outside click, restoring focus to the rail icon).
- **Search chats** opens a centered command-palette style search modal across existing threads.
- **First-Run & Upgrade Name Prompt**:
  1. **Step 1 — Your Name**: asks for the user's display name with **Continue** and **Skip** buttons (also shown once for upgrading `1.0.x` users). Stored **only** in `localStorage` on the device; **never** sent in system prompts, API payloads, or telemetry.
  2. **Step 2 — Model Setup**: existing local server scan + cloud API key setup (preserved from `1.0.x`).

---

## 2. Control Migration Map (`1.0.x` -> `2.0.0`)

| `1.0.x` Location | Control / Feature | `2.0.0` Destination |
| --- | --- | --- |
| `LogoCard` | Brand mark & "Studio AI" | Top of left icon rail + tooltip |
| `LogoCard` | Model / streaming status | **Settings** / Rail tooltip & Conversation panel header subtitle |
| `LogoCard` | Theme toggle (`Dark` / `Light`) | **Settings** drawer (+ quick theme toggle) |
| `LogoCard` | Developer Mode (FPS) toggle | **Settings** drawer (syncs with `feature.developer-mode`) |
| `LogoCard` | Reduced Motion toggle | **Settings** drawer |
| `LogoCard` | Clear Chat History | **Settings** drawer & **Chat options** menu |
| `LogoCard` | Open First-Run Setup | **Settings** drawer |
| `FixedDock` | `Tools`, `Agents`, `Features`, `Models`, `Memory` | **Left Icon Rail** items -> slide-over drawer |
| `ChatPanel` header | Model `SelectDropdown` | **Top-left** of main stage (Home) & synced in Chat header |
| `ChatPanel` header | Thread switcher | **Chats** rail drawer + **Search chats** modal (top-right) |
| `ChatPanel` header | `+ New` thread button | **+ New chat** button (starts a new thread only) |
| `ChatPanel` header | `...` menu (Rename, Clear, Delete) | **Conversation panel header** (`Chat options` menu) |
| `ChatPanel` composer | Input, `Deep thinking`, `Mic`, `Send`/`Stop` | **Home composer** & **Conversation pill composer** |
| `ChatPanel` body | Example tasks (3) | **Home center** 4 example cards |
| `ChatPanel` body | Approval & Cloud-consent banners | **Conversation panel** inline banners (unchanged) |
| `OrbArea` | `ParticleSphere` + progress pill + `OrbDevPanel` | **Shared single Orb** (WebGL camera/radius scaled) |
| `FirstRunModal` | Local scan + Cloud key setup | **First-Run Modal** (Step 2, after Name step) |
| *(New)* | User Name (device-only) | **First-Run Modal** (Step 1 with Skip) & **Settings** drawer |
| *(New)* | `Attach`, `Writing style`, `Citation` | **Home composer** buttons showing `"Coming soon"` |
| *(Removed)* | `Invite` (from `home.jpg` reference) | **Excluded** — not present in Studio AI |

---

## 3. Design Tokens

See `docs/design/v2/DESIGN_RULES.md` and `src/theme/tokens.v2.css`.

---

## 4. Home <-> Conversation Transition (`700ms`)

1. **Trigger**: User submits their first message on Home (or clicks an example card that sends a message).
2. **Single Coordinated Transition (`700ms`, `cubic-bezier(0.22, 1, 0.36, 1)`)**:
   - **Orb**: The *same* `OrbArea` / `ParticleSphere` instance animates its WebGL camera distance / orb radius (never CSS `transform: scale` on the canvas) and horizontal shift (`0` -> left-shifted `getWideScreenShiftRatio()`).
   - **Home Center**: Greeting, `"What's on your mind?"`, and the 4 example cards fade out (`opacity: 1 -> 0`, `translateY: 0 -> -12px`) over the first `260ms`.
   - **Chat Panel**: The floating right-hand glass panel (`chat.jpg` style) slides/fades in (`opacity: 0 -> 1`, `translateX: 24px -> 0`) while the composer docks cleanly to the bottom of the panel.
3. **Reverse (`New chat`)**: Clicking `+ New chat` starts a fresh empty thread (never clearing or deleting existing threads), smoothly collapses the floating chat panel, and returns the orb to its small centered Home position over `700ms`.
4. **Reduced Motion**: When `prefers-reduced-motion: reduce` or the in-app Reduced Motion toggle is active, durations collapse to `0.01ms` with no spatial flight.

---

## 5. Narrow-Window Behaviour

| Breakpoint | Rail | Top Bar & Home | Conversation View |
| --- | --- | --- | --- |
| `> 900px` (Desktop) | `56px` fixed left rail | Single-row top bar; 4 example cards in 1 row | Orb left-center + floating right panel (`340–440px`) |
| `641px – 900px` (Medium) | `52px` fixed left rail | Single-row top bar; 4 example cards in `2x2` grid | Orb centered behind/above; chat panel becomes a bottom-docked / expandable glass sheet |
| `<= 640px` (Compact) | `52px` bottom navigation bar or slide-over menu | Compact top bar; example cards stack (`1` column) | Full-width chat sheet with compact orb header |

---

## 6. Build Phases

- **Phase 1 (Complete)**: `PLAN.md`, `tokens.v2.css`, `ThemePreviewV2`
- **Phase 2 (Current)**: `DESIGN_RULES.md`, left icon rail + slide-over drawers (`Chats`, `Agents`, `Tools`, `Models`, `Memory`, `Features`, `Settings`), migration of all `LogoCard` controls, device-only User Name in First-Run/Upgrade + Settings + `PRIVACY.md`, and restyled shared controls
- **Phase 3**: Home view (`home.jpg` layout, small orb, time-based greeting, composer with `"Coming soon"` states, 4 example cards, `Search chats` modal)
- **Phase 4**: Conversation view (`chat.jpg` floating right panel), `700ms` unified WebGL orb + chat transition, `New chat` reverse transition, narrow-window polish
- **Phase 5**: Accessibility audit, keyboard navigation, reduced-motion verification, full QA across both themes
