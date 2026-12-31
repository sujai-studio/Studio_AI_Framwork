# Studio AI v2.0.0 — Design Rules

These rules govern every phase of the Studio AI `2.0.0` redesign. They apply Apple Human Interface Guidelines principles—clarity, content first, calm depth, consistency, and accessibility—adapted cleanly to a Windows desktop Tauri app.

---

## 1. Typography

- **Display Font (`>= 20px`)**: `'Bricolage Grotesque', 'Segoe UI', 'Nirmala UI', system-ui, sans-serif` (weight `600`, Home greeting, drawer/dialog/first-run titles).
- **UI & Reading Font**: `'Inter', 'Segoe UI', 'Nirmala UI', system-ui, sans-serif` (weights `400`, `500`, `600`).
- **Easy-Reading Option**: `'Atkinson Hyperlegible', 'Segoe UI', 'Nirmala UI', system-ui, sans-serif` (weights `400`, `700`), replacing Display and UI when enabled in Settings.
- **Monospace**: `'JetBrains Mono', 'Cascadia Code', Consolas, monospace` (weights `400`, `500`) with `font-variant-numeric: tabular-nums` for counts, FPS, and timers.
- **Type Scale**:
  - **Display Greeting**: `28px` / `1.2` line-height, weight `600`, letter-spacing `-0.025em`
  - **Panel / Drawer Title**: `18px` / `1.3`, weight `600`, letter-spacing `-0.015em`
  - **Section Heading**: `14px` / `1.4`, weight `600`
  - **Body / Message**: `14px` / `1.55`, weight `400`
  - **Control / Label**: `13px` / `1.35`, weight `500`
  - **Micro / Caption**: `11px` / `1.3`, weight `500` (uppercase section labels add `0.06em` tracking)

---

## 2. Spacing (`8px` Grid)

- Base unit: `8px` (`--v2-space-2`).
- Scale:
  - `4px` (`--v2-space-1`): tight icon-to-label gap inside pills
  - `8px` (`--v2-space-2`): compact gap between sibling controls
  - `12px` (`--v2-space-3`): inner control padding, list item gap
  - `16px` (`--v2-space-4`): card padding, drawer section gap
  - `24px` (`--v2-space-6`): shell outer margin, panel padding
  - `32px` (`--v2-space-8`): major vertical stage separation

---

## 3. Concentric Corner Radii

Nested containers must satisfy `outerRadius = innerRadius + padding`:
- **Floating Panels / Drawers**: `24px` (`--v2-radius-panel`) with `16px` inner padding → nested cards use `12px` (`--v2-radius-md`) or `8px` (`--v2-radius-sm`).
- **Cards / Composer**: `16px` (`--v2-radius-md`) with `8px` padding → inner buttons/inputs use `8px` (`--v2-radius-sm`) or pill (`9999px`).
- **Pills & Toggles**: `9999px` (`--v2-radius-pill`).

---

## 4. Materials & Contrast

- **Glass (`backdrop-filter: blur(28px) saturate(180%)`)**: Reserved for **navigation and floating chrome** (the left icon rail, slide-over drawers, floating chat shell, and modal backdrops).
- **Solid / High-Opacity Surfaces**: Text inputs, message reading areas, example cards, and settings rows use **solid or high-opacity surfaces** (`--v2-bg-elevated` / `--v2-surface-card`) so body copy and controls remain crisp and readable at all times.
- **Hairline Borders**: `1px solid var(--v2-border-hairline)` defines edges without heavy drop shadows.

---

## 5. Iconography

- **Library**: `lucide-react` exclusively. Do **not** use SF Symbols, emoji as UI icons, or Apple logos.
- **Sizing & Stroke**:
  - Rail navigation icons: `20px`, `strokeWidth={1.75}`
  - Standard button / header icons: `16px`, `strokeWidth={1.75}`
  - Micro / inline badges: `14px`, `strokeWidth={1.75}`
- **Icon-only buttons**: Always provide `aria-label` and a visible tooltip/title.

---

## 6. Control Sizes

- **Left Icon Rail**: `56px` fixed width; rail icon buttons `40px × 40px` (`12px` radius).
- **Standard Buttons & Inputs**: `34px` height (`32px–36px` range), horizontal padding `12px`.
- **Primary / Composer CTA**: `40px` height (or `36px × 36px` circular send button).
- **Toggle Switch**: `38px × 22px` track, `16px` thumb.

---

## 7. Interactive States

- **Hover**: Subtle surface shift (`--v2-surface-glass-hover`) over `180ms`; no jarring color jumps.
- **Press (`:active`)**: Gentle `transform: scale(0.97)` on buttons/rail icons.
- **Focus (`:focus-visible`)**: `2px solid var(--v2-accent-blue)` with `2px` offset—never suppressed.
- **Disabled**: `opacity: 0.45`, `cursor: not-allowed`, no hover/press transform.

---

## 8. Motion & Orb Rendering

- **Timing**:
  - Micro-interactions (hover, toggles, menus): `180ms` `cubic-bezier(0.22, 1, 0.36, 1)`
  - Slide-over drawers & modals: `280ms` `cubic-bezier(0.22, 1, 0.36, 1)`
  - Home ↔ Conversation stage transition: `700ms` (`600–800ms`) `cubic-bezier(0.22, 1, 0.36, 1)`
- **Orb Rule**: **Never scale the Three.js orb `<canvas>` with CSS `transform: scale(...)`**. Always animate the Three.js camera distance or particle/orb radius inside WebGL so the orb stays razor-sharp with no square clipping edges.
- **Reduced Motion**: Respect `@media (prefers-reduced-motion: reduce)` and the in-app **Reduced Motion** setting (`0.01ms` transitions).

---

## 9. Accessibility

- Minimum WCAG AA contrast (`4.5:1` for normal text, `3:1` for large text and UI controls) in both Dark and Light themes.
- Full keyboard navigation:
  - `ArrowUp` / `ArrowDown` (and `Home` / `End`) navigate the left icon rail.
  - `Escape` closes any open drawer, dropdown, or modal and **restores focus** to the trigger button.
  - Dialogs and drawers use `role="dialog"`, `aria-label` (or `aria-labelledby`), and `aria-modal="true"` for blocking modals.
