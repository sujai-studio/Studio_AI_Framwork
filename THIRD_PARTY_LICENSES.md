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
