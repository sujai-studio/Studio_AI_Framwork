# Tests

Studio AI co-locates frontend unit and component tests with their modules under `src/` (`*.test.ts`, `*.test.tsx`) and Rust unit tests inside `src-tauri/src/*.rs`.

Run all frontend tests:

```bash
npm test
```

Run Rust unit tests:

```bash
cargo test --manifest-path src-tauri/Cargo.toml
```
