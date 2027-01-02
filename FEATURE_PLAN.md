# Studio AI v3.0.0 — Backend Audit & Feature Plan

> **Branch:** `v3` (branched from `main` at `729b6f3`, Studio AI `2.0.2`).
> **Current Status:** Phase 0 (`785b91b`), Phase 1 DB migrations (`eb37f9e`), local Rust event logging (`52f67be`), **History & Security pages** (`996e10d`), and **Phase 1 Rust single-use write/delete approvals** are complete. Next up: **Phase 2 (Attachment Backend)**.
> **Release gate:** Do not merge, tag, or release without explicit user approval.

---

## 0. Approved v3.0.0 Decisions

| #   | Decision                                                                                                                                                                                       | Status                                                                                                                                                                                                                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Fix MSVC build tools first.**                                                                                                                                                                | **Resolved (no install needed).** VS 18 Build Tools (`MSVC 14.52.37025`) & Windows SDK `10.0.26100.0` are installed at `C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools`; load `vcvars64.bat` before `cargo test`. |
| 2   | **Voice TTS uses Windows voices ONLY in v3.0.0.** No Piper, no `espeak-ng`, no Rasa download, no GPL-3.0 dependency, no MMS-TTS. If Tamil voice is missing on a PC, say so clearly in the app. | **Locked & checked live on this PC** (see Section 3 below).                                                                                                                                                                     |
| 3   | **Rust-enforced, single-use approval for `write_file` and `delete_file` moved into Phase 1.**                                                                                                  | **Implemented in Phase 1** (`issue_file_approval_token` + single-use consume in `src-tauri/src/tools.rs`, bound to action, normalized path, and exact UTF-8 content, 5-min TTL).                                                |
| 4   | **Event logging is a backend feature** (`audit.rs` in `memory.db`), not a separate Event Log page — started early so it feeds both **History** and **Security**.                               | **Implemented** (`52f67be`), default **90 days / max 10,000 events** (`7d`, `30d`, `90d` options), shows pruned counts, `"Deleted chat"` anonymization, formula-safe CSV + JSON export.                                         |
| 5   | **History page** shows chat name, date, time, model, local/cloud, approved & declined actions, errors, and files read/created/edited/deleted.                                                  | **Implemented** (`996e10d`, [HistoryView.tsx](file:///d:/Projects/Studio_AI/src/dock/HistoryView.tsx)).                                                                                                                         |
| 6   | **Security page** shows data sent & received, what each model received, app browser cookies (**no values**), permissions, revoke controls, and all backend actions.                            | **Implemented** (`996e10d`, [SecurityView.tsx](file:///d:/Projects/Studio_AI/src/dock/SecurityView.tsx)).                                                                                                                       |
| 7   | **Cloud attachment warning:** Ask **each time** new files go to a cloud model, listing files and provider (no "Remember" yet).                                                                 | **Locked** — Phase 4.                                                                                                                                                                                                           |
| 8   | **Scanned PDFs:** Reject clearly; leave OCR for later.                                                                                                                                         | **Locked** — Phase 2.                                                                                                                                                                                                           |
| 9   | **Custom HTTP tools in Rust** with approval, timeouts, size limits, redirect limits, and private-address blocking.                                                                             | **Implemented in Phase 0** (`785b91b`).                                                                                                                                                                                         |
| 10  | **Keep legacy particle orb code** (`src/orb/particleShaders.ts`, `QUALITY_TIERS`, `OrbDevPanel`).                                                                                              | **Honored.**                                                                                                                                                                                                                    |
| 11  | **Fix inaccurate "read-only" folder wording** across docs, tool descriptions, and system prompt.                                                                                               | **Fixed in Phase 0** (`785b91b`).                                                                                                                                                                                               |

---

## 1. Current State & Backend Module Inventory

| Area                                 | Status             | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **SQLite migrations & 2.0.x backup** | **Done (Phase 1)** | [src-tauri/src/memory.rs](file:///d:/Projects/Studio_AI/src-tauri/src/memory.rs): `PRAGMA user_version = 2`, one-time `memory.db.bak-v2` backup, `chat_attachments`, `message_attachments`, `audit_events`, `audit_meta`.                                                                                                                                                                                                                                                                                          |
| **Single-use file approval tokens**  | **Done (Phase 1)** | [src-tauri/src/tools.rs](file:///d:/Projects/Studio_AI/src-tauri/src/tools.rs): `issue_file_approval_token` + single-use enforcement in `write_folder_file` and `delete_folder_file`. Blocks missing, expired, replayed, wrong-action, wrong-path, and tampered-content calls (`file.blocked` logged). _Security note: protects against replay/tampering/unapproved tool calls; full OS-level isolation against a compromised WebView would additionally require a native OS modal prompt (`rfd::MessageDialog`)._ |
| **Backend event log (`audit.rs`)**   | **Done**           | [src-tauri/src/audit.rs](file:///d:/Projects/Studio_AI/src-tauri/src/audit.rs): records real model requests, cancellations, approvals/denials, cloud consents, file actions/blocks, Brave search, custom HTTP/blocks, Chrome launches, browser actions/blocks/downloads, memory events (keys only), cookie inspection/deletes, and errors. Never stores keys, passwords, cookie values, prompts, or file contents.                                                                                                 |
| **Isolated browser cookies IPC**     | **Done**           | [src-tauri/src/browser.rs](file:///d:/Projects/Studio_AI/src-tauri/src/browser.rs): `browser_list_cookies`, `browser_delete_cookie`, `browser_clear_cookies` (isolated `<app_data_dir>/browser-profile/` only; metadata only, never values or encrypted blobs).                                                                                                                                                                                                                                                    |
| **History & Security pages**         | **Done**           | [HistoryView.tsx](file:///d:/Projects/Studio_AI/src/dock/HistoryView.tsx), [SecurityView.tsx](file:///d:/Projects/Studio_AI/src/dock/SecurityView.tsx) wired in [WorkspaceSidebar.tsx](file:///d:/Projects/Studio_AI/src/dock/WorkspaceSidebar.tsx) and [App.tsx](file:///d:/Projects/Studio_AI/src/app/App.tsx).                                                                                                                                                                                                  |
| **Custom HTTP tools proxy**          | **Done (Phase 0)** | `custom_http_request` in [src-tauri/src/tools.rs](file:///d:/Projects/Studio_AI/src-tauri/src/tools.rs).                                                                                                                                                                                                                                                                                                                                                                                                           |

---

## 2. Attachments Plan (Phases 2–4)

- **Phase 2 (Attachment Backend, `src-tauri/src/attachments.rs`):** Text/code (`.txt`, `.md`, `.csv`, `.json`, `.ts`, `.py`, `.rs`, etc.; warn on `.env`), PDF (`pdf-extract`/`lopdf`; **reject scanned/image-only PDFs clearly**), Word (`.docx` via `zip` + `quick-xml`; reject legacy `.doc`/encrypted), images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`; magic-byte check, resize ≤ `1536px`). Limits: `5`/msg, `2 MB` text/code, `15 MB` PDF/DOCX, `10 MB` image, `48k chars`/file, `96k chars`/msg. Disk storage `<app_data_dir>/attachments/<uuid>.<ext>`, orphan GC, `[UNTRUSTED_ATTACHMENT]` framing + closing-tag escaping.
- **Phase 3 (Vision & Provider Integration):** Extend `OllamaChatMessage` with `images`; map Ollama, OpenAI, Anthropic, Gemini; shared `reqwest::Client` with connect timeout.
- **Phase 4 (Attachment UI & Cloud Warnings):** Enable Add (`+`) button & drag-drop in `HomeView` and `ChatPanel`; chips with errors/secret warnings; **every-send cloud attachment warning** listing files & provider (no "Remember"); non-vision image block; Settings storage usage & cleanup.

---

## 3. Voice Plan — Windows Voices Only in v3.0.0 (Phases 5–6)

**No Piper. No `espeak-ng`. No Rasa download. No MMS-TTS. Zero GPL-3.0 dependencies.**

### Live Windows Voice Inventory Checked on This PC

| API                    | Voice                         | Language | Gender |
| ---------------------- | ----------------------------- | -------- | ------ |
| SAPI (`System.Speech`) | `Microsoft Zira Desktop`      | `en-US`  | Female |
| OneCore (WinRT)        | `Microsoft David`             | `en-US`  | Male   |
| OneCore (WinRT)        | `Microsoft Mark`              | `en-US`  | Male   |
| OneCore (WinRT)        | `Microsoft Zira`              | `en-US`  | Female |
| OneCore (WinRT)        | `Microsoft Heera`             | `en-IN`  | Female |
| OneCore (WinRT)        | `Microsoft Ravi`              | `en-IN`  | Male   |
| **Tamil (`ta-IN`)**    | **None installed on this PC** | —        | —      |

- **Phase 5 (Windows TTS → WAV → Real Orb Sync):**
  - Enumerate installed Windows OneCore (preferred) and SAPI voices from Rust.
  - Synthesize speech directly to **in-memory WAV/PCM** bytes (zero external downloads, zero GPL-3.0!) and pipe through Web Audio `AudioBufferSourceNode` → `AnalyserNode` → `destination` (enabled by `media-src 'self' blob:`) to drive real `low`/`mid`/`high` bands in `DotSphere.tsx`.
  - Remove fake `chunk.delta.length` `audioBands` writes from `useChatStore.ts`.
  - **Missing Tamil voice UX:** Clearly display _"No Windows Tamil voice is installed on this PC. Install Tamil Speech in Windows Settings → Time & language → Speech to enable Tamil read-aloud."_
  - `VoiceController` interrupt / barge-in: Stop / `Escape` / Mic-while-speaking immediately stops audio playback, cancels LLM stream (`cancel_chat`), and zeroes `audioBands`.
- **Phase 6 (Offline STT, Tamil & Barge-in):**
  - On-demand downloadable **whisper.cpp** multilingual models (`base` ~142 MB, `small` ~466 MB recommended for Tamil) + Silero VAD (~2 MB), showing exact size, cancel, SHA-256 verification, and delete.
  - Language selector (`Auto`, `English`, `Tamil`), `Noto Sans Tamil` fallback check, and OS microphone permission recovery guidance.

---

## 4. Ordered Phases Summary

| Phase                                                          | Scope                                                                                                                                   | Status                                |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| **0. Baseline & Hygiene + Rust Custom HTTP**                   | MSVC check, `custom_http_request`, read-only wording fixes, CSP `media-src`, keep legacy orb code                                       | **Done** (`785b91b`)                  |
| **1. DB Migrations, 2.0.x Backup & Single-Use File Approvals** | `PRAGMA user_version` runner, `memory.db.bak-v2`, attachment & audit tables, Rust single-use `write_file`/`delete_file` approval tokens | **Done** (`eb37f9e` + current commit) |
| **Early (Done): Backend Event Log + History & Security Pages** | `audit.rs`, `90d`/`10,000` retention, formula-safe CSV/JSON export, isolated cookies IPC, Stitch-based History & Security UI            | **Done** (`52f67be`, `996e10d`)       |
| **2. Attachment Backend**                                      | `attachments.rs` (text/code/PDF/DOCX/image extraction, limits, clear scanned-PDF reject, GC, `[UNTRUSTED_ATTACHMENT]` framing)          | **Next**                              |
| **3. Vision & Provider Integration**                           | Multimodal payloads for Ollama/OpenAI/Anthropic/Gemini + shared `reqwest::Client`                                                       | Pending                               |
| **4. Attachment UI & Cloud Warnings**                          | Enable `+` button, chips, every-send cloud warning, non-vision guard                                                                    | Pending                               |
| **5. Voice Foundation & Windows TTS Orb Sync**                 | Windows OneCore/SAPI WAV → `AnalyserNode` → `DotSphere`, remove fake bands, missing-Tamil notice, interrupt                             | Pending                               |
| **6. Offline STT, Tamil & Barge-in**                           | On-demand whisper.cpp + Silero VAD, SHA-256 verify, delete, language selector                                                           | Pending                               |
| **7. Final QA & v3.0.0 Release Gate**                          | End-to-end 2.0.2 upgrade check, cross-platform `download_dir()`, docs/license audit, `npm run tauri build`                              | Pending                               |
