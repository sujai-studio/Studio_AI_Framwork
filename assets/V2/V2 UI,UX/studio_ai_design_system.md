---
name: "Studio AI"
description: "Calm, monochrome Windows AI workspace for local and cloud model chat, tool approvals, and transparent execution."
---

## Overview

Studio AI is a calm, content-first Windows desktop AI workspace designed around clarity, restraint, and direct control. The interface is strictly monochrome—pure black, white, and neutral greys—with zero decorative color, zero gradients, zero glows, zero emoji, and zero sparkle motifs.

Typography pairs **Bricolage Grotesque** for welcoming greetings and page titles with **Inter** for crisp interface controls and **JetBrains Mono** for code, terminal output, and model identifiers.

## Colors

The palette is strictly achromatic across both Light and Dark modes, using tonal surface steps and crisp 1px borders to separate regions without visual noise.

```yaml
colors:
  light:
    background: "#FFFFFF"
    on-background: "#0A0A0A"
    sidebar: "#FAFAFA"
    on-sidebar: "#0A0A0A"
    surface: "#F5F5F5"
    on-surface: "#0A0A0A"
    on-surface-muted: "#525252"
    border: "#E5E5E5"
    primary: "#0A0A0A"
    on-primary: "#FFFFFF"
  dark:
    background: "#000000"
    on-background: "#FAFAFA"
    sidebar: "#0A0A0A"
    on-sidebar: "#FAFAFA"
    surface: "#171717"
    on-surface: "#FAFAFA"
    on-surface-muted: "#A3A3A3"
    border: "#262626"
    primary: "#FAFAFA"
    on-primary: "#000000"
```

## Typography

**Bricolage Grotesque** brings quiet character to greetings and section titles, **Inter** handles all navigation, controls, and prose, and **JetBrains Mono** renders code blocks, paths, and model identifiers.

Icons: Lucide

```yaml
typography:
  display-lg:
    fontFamily: "Bricolage Grotesque"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 44px
    letterSpacing: -0.02em
  display-lg-mobile:
    fontFamily: "Bricolage Grotesque"
    fontSize: 32px
    fontWeight: 600
    lineHeight: 40px
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: "Bricolage Grotesque"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.015em
  headline-md:
    fontFamily: "Bricolage Grotesque"
    fontSize: 22px
    fontWeight: 600
    lineHeight: 28px
    letterSpacing: -0.01em
  title-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.01em
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 22px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 500
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.01em
  mono-sm:
    fontFamily: "JetBrains Mono"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop-first 1440×900 workspace shell with a 44px title bar, collapsible 248px left sidebar, 720px centered reading/composer column, and optional 312px right activity inspector. Built on an 8px spacing grid with 32px minimum interactive hit targets and clear keyboard focus rings.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 48px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy is established purely through tonal surface contrast (`background` → `sidebar` → `surface`) and crisp 1px borders (`border`). No drop shadows, no glows, no gradients, and no backdrop blur are used anywhere in the workspace.

## Shapes

Clean, restrained corner radii: 8px for standard buttons and sidebar rows, 12px for cards and code blocks, 16px for the composer container, and pill (`9999px`) for model/agent selectors and the send button.

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are crisp, quiet, and functional. Interactive hover and focus states settle within 100ms. State panels and collapsible tool drawers enter smoothly without bounce, and `prefers-reduced-motion` is respected.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

Copy is calm, plain-spoken, and transparent. Tool actions state exactly what the model did or wants to do (`Searched the web`, `Allow Studio AI to read notes.txt?`). Buttons name concrete outcomes (`Approve once`, `Deny`, `Test connection`, `New chat`). Never use emoji, exclamation marks, or marketing superlatives.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
