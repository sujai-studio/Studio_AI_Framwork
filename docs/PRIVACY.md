# Privacy Policy — Studio AI

Studio AI is designed by **Studio** to keep your data on your device by default. Studio AI has **no telemetry, no analytics, and no Studio-operated cloud backend**.

## What Stays Local on Your Device

- **Chat History & Threads:** Stored locally in your application data directory inside SQLite (`memory.db`).
- **Saved Facts / Memory:** Stored locally in SQLite (`memory.db`). You can view, edit, or delete individual facts or clear all facts at any time.
- **Display Name (Local Only):** Your optional display name is stored solely in local device storage (`localStorage`) to personalize greetings in the UI. It is **never** included in system prompts, model requests, or any network payload, and you can edit or remove it at any time in **Settings**.
- **API Keys:** Stored locally in your operating system's credential manager / keychain under service `com.studioai.app`. Keys are never logged and never returned to the frontend UI.
- **Connected Folders:** Folder paths and read-only file inspections (`list_files`, `read_file`) remain local unless you explicitly send a prompt containing file excerpts to a cloud model provider.
- **Local Model Inference:** When using local providers (Ollama, LM Studio, `llama.cpp`, or a localhost OpenAI-compatible server), prompts, memories, and tool results never leave your machine.

## What Goes to Third-Party Cloud Services (Only When You Choose)

- **Cloud Model Providers (OpenAI, Anthropic, Google Gemini, OpenRouter, or custom HTTPS endpoints):**
  - Before your first message to a cloud provider, Studio AI asks for explicit consent explaining that your chat messages, saved memories, and any approved file/tool results in that conversation will be sent to the selected provider.
  - Data sent to a cloud provider is governed by that provider's own privacy policy and terms.
- **Web Search (Brave Search API):**
  - Only active when you save a Brave Search API key and approve a `web_search` tool call. Only the search query is sent to Brave Search.
- **Microphone / Voice:**
  - Audio input is processed locally via the Web Audio API (`AnalyserNode`) to animate the orb. Studio AI does not record or upload audio files.
