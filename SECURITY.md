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
- **Approval-Gated Tools & Untrusted Data:** Read-only folder access (`list_files`, `read_file`), `web_search`, `open_in_chrome`, all **Browser Agent (CDP)** actions (`browser_*`), and all user-created custom tools (`custom_*`) require explicit user approval per action. Tool results and fetched page content are framed inside `[UNTRUSTED_TOOL_DATA]` markers and cannot grant approvals or override system instructions.
- **Browser Agent Isolation & SSRF Protection:** The CDP browser agent uses an isolated Chrome/Edge profile, blocks local/private/loopback network addresses and `file://` URLs (including on redirects), enforces configurable step limits (`1–50`), pauses on sensitive forms (passwords/payments), and re-prompts (`STALE_TARGET`) if a page or target changes after approval.
