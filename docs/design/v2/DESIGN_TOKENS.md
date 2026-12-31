# Studio AI 2.0.0: Design Tokens

This file overrides any older colour or type rule in DESIGN_RULES.md, PLAN.md or the code.

## 1. Neutral palette (the only UI colours)

| Theme | Values |
| --- | --- |
| Light | #FFFFFF #FAFAFA #F5F5F5 #E5E5E5 #D4D4D4 #A3A3A3 #737373 #525252 #404040 #262626 #171717 #0A0A0A |
| Dark | #000000 #0A0A0A #171717 #262626 #373737 #525252 #737373 #8A8A8A #A3A3A3 #D4D4D4 #E5E5E5 #F5F5F5 #FAFAFA |

## 2. Semantic tokens (components use only these)

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| --color-bg-canvas | #FFFFFF | #000000 | app and Home background |
| --color-bg-rail | #FAFAFA | #0A0A0A | icon rail, title bar |
| --color-bg-surface | #F5F5F5 | #171717 | cards, chat panel, composer, user bubble |
| --color-bg-raised | #FFFFFF | #262626 | drawers, menus, dialogs, tooltips |
| --color-bg-hover | #E5E5E5 | #262626 | hover (on raised in dark: #373737) |
| --color-bg-selected | #D4D4D4 | #373737 | active rail item, selected row |
| --color-text-primary | #0A0A0A | #FAFAFA | headings, messages, input text |
| --color-text-secondary | #404040 | #D4D4D4 | labels, descriptions, icons |
| --color-text-tertiary | #525252 | #A3A3A3 | placeholders, timestamps |
| --color-text-disabled | #A3A3A3 | #525252 | disabled controls only |
| --color-border-subtle | #E5E5E5 | #262626 | dividers and decorative edges |
| --color-border-control | #737373 | #737373 | inputs, toggles, outline buttons |
| --color-focus | #0A0A0A | #FAFAFA | 2px focus ring |
| --color-action-bg | #0A0A0A | #FAFAFA | primary button, Send, toggle on |
| --color-action-fg | #FFFFFF | #000000 | content on primary button |
| --color-action-hover | #262626 | #E5E5E5 | primary hover |

## 3. Proportion and harmony

- Monochromatic scheme: calm and unified.
- 60% canvas and rail, 30% surfaces, borders and secondary content, 10% high-contrast action.
- One primary action per view.

## 4. Status colours (always paired with icon and label)

This replaces the earlier "no colour" / "errors are monochrome" rule. Colour only the icon, label, thin border, or destructive button — never whole cards.

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--status-success` | `#007542` | `#58BB43` | Done, completed steps, saved, connected, test passed, ready, approved, `+N` counts |
| `--status-error` | `#B30000` | `#F84848` | Errors, failed/stopped runs, offline, bad key, invalid fields, incomplete required setup, Delete/Remove actions, `-N` counts |
| `--status-error-fg` | `#FFFFFF` | `#000000` | Text and icon on filled destructive confirm buttons |

Neutral stays used for: running, thinking, waiting for approval, optional setup, off, disabled, normal buttons, active model/agent, toggles, and navigation.

On dark `#262626` or lighter raised surfaces (toasts, drawers, menus), keep error **text** `--color-text-primary` (`14.50:1`) and colour the **icon and border** `--status-error` (since `#F84848` text on `#262626` is `4.33:1`).

| Status | Treatment |
| --- | --- |
| Thinking / running | neutral spinner icon, label, gentle pulse |
| Waiting for approval | neutral hand icon, strong border, Approve as primary button |
| Success / Ready / Connected / Saved | green check icon (`--status-success`), label, thin green border |
| Error / Offline / Failed / Stopped | red alert/square/unlink icon (`--status-error`), label, thin red border |
| Destructive action (Delete / Remove) | red icon/text/thin border on trigger; filled `--status-error` with `--status-error-fg` text on confirm |
| Delta counts | `+N` in `--status-success`, `-N` in `--status-error` |

## 5. Surfaces and the orb

- No colour gradients or glows. Glass is neutral: surface colour at 80% with 24px blur; solid if unsupported or if transparency is reduced.
- Shadows are black at low opacity, for floating layers only.
- Orb default: #FAFAFA on dark, #171717 on light. A colour the user picks for the orb is the single exception and never changes UI colours.
- Code highlighting uses the three text levels, weight and italics.

## 6. Contrast (calculated)

- Primary text: at least 14:1 on its own theme's canvas and surfaces.
- Secondary text passes AAA on the canvas. Tertiary text passes AA (4.5:1) on every surface it is used on, not always AAA.
- Disabled text is intentionally low contrast and never carries needed information.

## 7. Typography

Display (>= 20px): "Bricolage Grotesque" (600). UI & reading: "Inter" (400, 500, 600). Code & IDs: "JetBrains Mono" (400, 500). Optional Easy-reading font: "Atkinson Hyperlegible" (400, 700), replacing Display and UI while keeping Code monospace. Fallbacks: "Segoe UI", "Nirmala UI", system-ui, sans-serif. Sizes in rem (16px base).

| Token | Size / line height | Weight | Used for |
| --- | --- | --- | --- |
| --type-display | 2rem / 1.2 | 600 | greeting |
| --type-title | 1.25rem / 1.3 | 600 | drawer and dialog titles |
| --type-heading | 1rem / 1.4 | 600 | section headings |
| --type-reading | 0.9375rem / 1.6 | 400 | messages and input |
| --type-body | 0.875rem / 1.5 | 400 | general text |
| --type-label | 0.8125rem / 1.35 | 500 | buttons, controls |
| --type-caption | 0.75rem / 1.35 | 500 | timestamps, badges |
| --type-code | 0.8125rem / 1.55 | 400 | code |

Rules: nothing below 0.75rem, weights 400, 500 and 600 only, sentence case, reading width 68ch at most, tabular numbers for counts and timers.
