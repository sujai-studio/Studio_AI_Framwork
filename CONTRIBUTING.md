# Contributing to Studio AI

Thank you for contributing to **Studio AI** by **Studio**.

## Development Setup

1. Install [Node.js 20+](https://nodejs.org/), [Rust (stable)](https://www.rust-lang.org/tools/install), and [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/).
2. Install dependencies:
   ```bash
   npm ci
   ```
3. Run the desktop app in development mode:
   ```bash
   npm run tauri dev
   ```

## Required Checks Before Opening a Pull Request

All pull requests must pass:

```bash
npm run lint
npm run format:check
npm test
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

## Guidelines

- Keep TypeScript strict (`noImplicitAny`, no `any` escapes) and match Prettier formatting (`npm run format`).
- Do not commit API keys, `.env` files, SQLite databases, logs, or personal filesystem paths.
- Keep existing app identifiers (`com.studioai.app`) and keychain service names unchanged unless coordinating a data migration.
- Write co-located unit tests (`*.test.ts` / `*.test.tsx` or Rust `#[test]` modules) for behavioral changes.
- Keep pull requests focused and describe manual verification steps in the PR description.
