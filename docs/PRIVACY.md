# Privacy Policy — Studio AI

Studio AI is designed by **Studio** to keep your data on your device by default. Studio AI has **no telemetry, no analytics, and no Studio-operated cloud backend**.

## What Stays Local on Your Device

- **Chat History & Threads:** Stored locally in your application data directory inside SQLite (`memory.db`).
- **Saved Facts / Memory:** Stored locally in SQLite (`memory.db`). You can view, edit, or delete individual facts or clear all facts at any time.
- **Display Name (Local Only):** Your optional display name is stored solely in local device storage (`localStorage`) to personalize greetings in the UI. It is **never** included in system prompts, model requests, or any network payload, and you can edit or remove it at any time in **Settings**.
- **API Keys:** Stored locally in your operating system's credential manager / keychain under service `com.studioai.app`. Keys are never logged and never returned to the frontend UI.
- **Connected Folders:** Folder paths and approval-gated file operations (`list_files`, `read_file`, `write_file`, `delete_file`) remain local unless you explicitly send a prompt containing file excerpts to a cloud model provider. Every read, write, and delete requires your explicit approval.
- **Local Model Inference:** When using local providers (Ollama, LM Studio, `llama.cpp`, or a localhost OpenAI-compatible server), prompts, memories, and tool results never leave your machine.

## What Goes to Third-Party Cloud Services (Only When You Choose)

- **Cloud Model Providers (OpenAI, Anthropic, Google Gemini, OpenRouter, or custom HTTPS endpoints):**
  - Before your first message to a cloud provider, Studio AI asks for explicit consent explaining that your chat messages, saved memories, and any approved file/tool results in that conversation will be sent to the selected provider.
  - Data sent to a cloud provider is governed by that provider's own privacy policy and terms.
- **Web Search (Brave Search API):**
  - Only active when you save a Brave Search API key and approve a `web_search` tool call. Only the search query is sent to `api.search.brave.com`.
- **Browser Control (`open_in_chrome` & Browser Agent CDP):**
  - `open_in_chrome` opens verified `http://` / `https://` URLs locally in your installed Google Chrome browser after approval; no page content is read back.
  - **Browser Agent (CDP)** runs Chrome or Edge in a separate, isolated app profile. Every action (including reading page text) waits for explicit approval showing the target site, action, and data to be sent. Local/private network addresses and `file://` URLs are blocked. If you are using a cloud model, Studio AI warns before page content is sent to that provider. Passwords, payments, and CAPTCHAs are entered by you directly.
- **Custom Tools:**
  - User-created custom tools (`HTTP GET`, `HTTP POST`, `Open URL in Chrome`) are stored locally in `localStorage` and run through the Rust backend with timeouts, request/response size limits, and private/local network blocking (including on redirects). They only send data to the URL you configured after your explicit approval on each call.
- **Microphone / Voice:**
  - Audio input is processed locally via the Web Audio API (`AnalyserNode`) to animate the orb. Studio AI does not record or upload audio files.
