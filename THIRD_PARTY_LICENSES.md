# Third-Party Licenses

Studio AI bundles open-source packages from npm and Cargo. Key runtime dependencies and their declared licenses are listed below.

## Frontend Runtime Dependencies (npm)

| Package                             | Version | License               |
| ----------------------------------- | ------- | --------------------- |
| `react`                             | ^19.0.0 | MIT                   |
| `react-dom`                         | ^19.0.0 | MIT                   |
| `zustand`                           | ^5.0.3  | MIT                   |
| `@tauri-apps/api`                   | ^2.2.0  | Apache-2.0 OR MIT     |
| `marked`                            | ^18.4.4 | MIT                   |
| `dompurify`                         | ^3.5.2  | MPL-2.0 OR Apache-2.0 |
| `lucide-react`                      | ^1.96.0 | ISC                   |
| `@fontsource/bricolage-grotesque`   | ^6.0.2  | OFL-1.1               |
| `@fontsource/inter`                 | ^6.0.1  | OFL-1.1               |
| `@fontsource/jetbrains-mono`        | ^6.0.1  | OFL-1.1               |
| `@fontsource/atkinson-hyperlegible` | ^6.0.0  | OFL-1.1               |

## Rust Backend Runtime Dependencies (Cargo)

| Crate               | Declared Version      | License                       |
| ------------------- | --------------------- | ----------------------------- |
| `tauri`             | 2                     | Apache-2.0 OR MIT             |
| `serde`             | 1                     | MIT OR Apache-2.0             |
| `serde_json`        | 1                     | MIT OR Apache-2.0             |
| `reqwest`           | 0.12                  | MIT OR Apache-2.0             |
| `tokio`             | 1                     | MIT                           |
| `tokio-tungstenite` | 0.24                  | MIT                           |
| `futures-util`      | 0.3                   | MIT OR Apache-2.0             |
| `rusqlite`          | 0.32 (bundled SQLite) | MIT (SQLite is Public Domain) |
| `keyring`           | 3                     | MIT OR Apache-2.0             |
| `rfd`               | 0.15                  | MIT OR Apache-2.0             |
| `zip`               | 2 (deflate)           | MIT                           |
| `quick-xml`         | 0.36                  | MIT                           |
| `lopdf`             | 0.34                  | MIT                           |
| `image`             | 0.25                  | MIT OR Apache-2.0             |
| `sha2`              | 0.10                  | MIT OR Apache-2.0             |

## Optional External Components (Not Bundled)

- **whisper.cpp (`whisper-cli`) & Multilingual GGML Models (`ggml-base.bin`, `ggml-small.bin`):** Optional, user-initiated offline speech-to-text downloads from Hugging Face (`ggerganov/whisper.cpp`), verified with SHA-256 before saving. Upstream `whisper.cpp` is **MIT**-licensed.
- **Text-to-Speech (v3.0.0):** Uses built-in **Windows OneCore / SAPI** voices only. **Zero GPL-3.0 dependencies** (no Piper TTS engine, no `espeak-ng`, no MMS-TTS). Note: the transitive Cargo crate `piper 0.2.5` is an unrelated Rust async byte-pipe library licensed under `MIT OR Apache-2.0`.

## Full Cargo License Audit Summary

- No GPL-only or AGPL crates are present in `Cargo.lock`.
- The only transitive entry mentioning LGPL is `r-efi` (`MIT OR Apache-2.0 OR LGPL-2.1-or-later`), used under MIT/Apache-2.0.
