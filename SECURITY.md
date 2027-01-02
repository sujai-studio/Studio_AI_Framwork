# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **Studio AI**, please **do not** open a public GitHub issue with exploit details. Instead:

- Use GitHub's **Private Vulnerability Reporting** ("Report a vulnerability" under the **Security** tab), or
- Contact **Studio** privately with reproduction steps, affected version, and impact.

We will acknowledge receipt and work on a fix before public disclosure.

## Security Architecture Summary

- **OS Keychain Storage:** Provider API keys and Brave Search keys are stored in the operating system credential manager under service `com.studioai.app` and are never returned to the frontend WebView.
- **Strict Content Security Policy (CSP):** `tauri.conf.json` restricts scripts, styles, objects, frames, and network connections from the WebView; external provider calls run through the Rust backend.
- **Transport Security:** Plain `http://` is restricted to `localhost` / loopback addresses; remote custom endpoints require `https://`.
- **Approval-Gated Tools & Untrusted Data:** Connected folder access (`list_files`, `read_file`, `write_file`, `delete_file`), `web_search`, `open_in_chrome`, all **Browser Agent (CDP)** actions (`browser_*`), and all user-created custom tools (`custom_*`) require explicit user approval per action. `write_folder_file` and `delete_folder_file` enforce **single-use, action-, path-, and byte-exact-content-bound approval tokens** in Rust (`issue_file_approval_token`, 5-minute TTL, consumed immediately before touching disk; note: full OS-level isolation against a compromised WebView would additionally require a native OS modal prompt). Custom HTTP tools run in the Rust backend with timeouts (`15s`), request/response size limits (`256 KB` cap, `12,000` chars returned), redirect limits (`5`), and local/private IP blocking (including on redirects). Tool results and fetched page content are framed inside `[UNTRUSTED_TOOL_DATA]` markers and cannot grant approvals or override system instructions.
- **Browser Agent Isolation & SSRF Protection:** The CDP browser agent uses an isolated Chrome/Edge profile, blocks local/private/loopback network addresses and `file://` URLs (including on redirects), enforces configurable step limits (`1–50`), pauses on sensitive forms (passwords/payments), and re-prompts (`STALE_TARGET`) if a page or target changes after approval.
- **File Attachments & Untrusted Content:** Attached text, code, PDF, DOCX, and image files are validated by magic bytes, capped in count/size/characters (`5` files/msg, `2 MB` text/code, `15 MB` PDF/DOCX, `10 MB` image, `48k` chars/file, `96k` chars/msg), protected against zip bombs (`500` entries, `16 MB`/entry, `32 MB` total, `100:1` ratio) and image bombs (`12,000x12,000`), and resized to `≤ 1536px`. Scanned/image-only PDFs are rejected clearly. Extracted file text is wrapped in `[UNTRUSTED_ATTACHMENT]` tags with closing-tag neutralization so file content cannot act as instructions. Every time new attachments are sent to a cloud model, Studio AI prompts for explicit consent listing the files and provider (no "Remember" option).
- **Local Event Log (`audit.rs`):** Model requests, approvals, denials, file actions, network destinations, browser actions, and errors are recorded locally in SQLite (`audit_events`, default `90` days / `10,000` events) powering the **History** and **Security** pages. API keys, passwords, cookie values, prompts, file contents, raw audio, and speech transcripts are **never** logged. CSV export neutralizes formula injection.
- **Voice Security & Integrity:** Text-to-speech uses Windows OneCore/SAPI voices only with text piped via UTF-8 stdin (never interpolated into script source). Optional offline speech-to-text (`whisper.cpp`) downloads multilingual models on demand over HTTPS, verifies exact **SHA-256** checksums before committing `.part` files, runs `whisper-cli` with explicit argument arrays (no shell), deletes temporary WAV files immediately, and enforces a `10 MB` WAV cap and language allowlist (`auto`, `en`, `ta`).
