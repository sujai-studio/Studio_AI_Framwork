use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

use crate::ollama::{
    ActiveChats, OllamaChatChunkEvent, OllamaChatMessage, OllamaChatResult, OllamaToolCall,
    OllamaToolDefinition, OllamaToolFunctionCall,
};

const KEYRING_SERVICE: &str = "com.studioai.app";

struct ActiveRequestGuard<'a> {
    state: &'a ActiveChats,
    request_id: String,
}

impl Drop for ActiveRequestGuard<'_> {
    fn drop(&mut self) {
        self.state.remove(&self.request_id);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ProviderKind {
    Ollama,
    OpenaiCompat,
    Anthropic,
    Gemini,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelCapabilities {
    pub tools: bool,
    pub reasoning: bool,
    pub vision: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderModelInfo {
    pub id: String,
    pub name: String,
    pub capabilities: ModelCapabilities,
}

#[derive(Debug, Clone, Serialize)]
pub struct ConnectionTestResult {
    pub ok: bool,
    pub status: String,
    pub message: String,
    pub model_count: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct DetectedLocalProvider {
    pub preset: String,
    pub name: String,
    pub kind: ProviderKind,
    pub base_url: String,
    pub available: bool,
    pub model_count: usize,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ProviderChatRequest {
    pub request_id: String,
    pub kind: ProviderKind,
    pub base_url: String,
    pub provider_id: String,
    pub model: String,
    pub messages: Vec<OllamaChatMessage>,
    pub tools: Option<Vec<OllamaToolDefinition>>,
    pub stream: Option<bool>,
    pub think: Option<bool>,
    pub keep_alive: Option<String>,
}

fn validate_and_normalize_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    let parsed = reqwest::Url::parse(trimmed)
        .map_err(|_| "Invalid URL. Enter a valid http(s):// URL.".to_string())?;

    match parsed.scheme() {
        "https" => Ok(trimmed.to_string()),
        "http" => {
            let host = parsed.host_str().unwrap_or("");
            let is_local = host.eq_ignore_ascii_case("localhost")
                || host == "127.0.0.1"
                || host == "::1"
                || host == "[::1]";
            if is_local {
                Ok(trimmed.to_string())
            } else {
                Err("Plain HTTP is only allowed for localhost. Use https:// for remote providers.".to_string())
            }
        }
        _ => Err("Unsupported URL scheme. Use http:// (localhost) or https://.".to_string()),
    }
}

fn keyring_account(provider_id: &str) -> String {
    format!("provider_key_{}", provider_id.trim())
}

fn read_provider_key(provider_id: &str) -> Result<Option<String>, String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, &keyring_account(provider_id))
        .map_err(|err| format!("Failed to access OS keychain: {err}"))?;
    match entry.get_password() {
        Ok(val) if !val.trim().is_empty() => Ok(Some(val)),
        Ok(_) | Err(keyring::Error::NoEntry) => Ok(None),
        Err(err) => Err(format!("Failed to read key from OS keychain: {err}")),
    }
}

#[tauri::command]
pub fn provider_set_key(provider_id: String, api_key: String) -> Result<(), String> {
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        return Err("API key cannot be empty.".to_string());
    }
    let entry = keyring::Entry::new(KEYRING_SERVICE, &keyring_account(&provider_id))
        .map_err(|err| format!("Failed to access OS keychain: {err}"))?;
    entry
        .set_password(trimmed)
        .map_err(|err| format!("Failed to save API key to OS keychain: {err}"))
}

#[tauri::command]
pub fn provider_has_key(provider_id: String) -> Result<bool, String> {
    Ok(read_provider_key(&provider_id)?.is_some())
}

#[tauri::command]
pub fn provider_delete_key(provider_id: String) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, &keyring_account(&provider_id))
        .map_err(|err| format!("Failed to access OS keychain: {err}"))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(err) => Err(format!("Failed to delete API key from OS keychain: {err}")),
    }
}

fn infer_capabilities_from_name(name: &str, kind: &ProviderKind) -> ModelCapabilities {
    let lower = name.to_lowercase();
    let reasoning = lower.contains("qwen3")
        || lower.contains("deepseek-r1")
        || lower.contains("o1")
        || lower.contains("o3")
        || lower.contains("o4")
        || lower.contains("thinking")
        || lower.contains("reasoner")
        || (*kind == ProviderKind::Anthropic && lower.contains("claude-3-7"))
        || (*kind == ProviderKind::Anthropic && lower.contains("claude-4"))
        || (*kind == ProviderKind::Gemini && lower.contains("2.5"));
    let vision = lower.contains("vision")
        || lower.contains("vl")
        || lower.contains("gpt-4o")
        || lower.contains("gpt-4.1")
        || lower.contains("claude-3")
        || lower.contains("claude-4")
        || lower.contains("gemini");
    let tools = !lower.contains("embed");
    ModelCapabilities {
        tools,
        reasoning,
        vision,
    }
}

async fn fetch_models_internal(
    client: &reqwest::Client,
    kind: &ProviderKind,
    base_url: &str,
    api_key: Option<&str>,
) -> Result<Vec<ProviderModelInfo>, (String, String)> {
    let (url, req) = match kind {
        ProviderKind::Ollama => {
            let u = format!("{base_url}/api/tags");
            (u.clone(), client.get(&u))
        }
        ProviderKind::OpenaiCompat => {
            let u = format!("{base_url}/models");
            let mut r = client.get(&u);
            if let Some(k) = api_key {
                r = r.bearer_auth(k);
            }
            (u, r)
        }
        ProviderKind::Anthropic => {
            let u = format!("{base_url}/models");
            let mut r = client.get(&u).header("anthropic-version", "2023-06-01");
            if let Some(k) = api_key {
                r = r.header("x-api-key", k);
            }
            (u, r)
        }
        ProviderKind::Gemini => {
            let u = format!("{base_url}/models");
            let mut r = client.get(&u);
            if let Some(k) = api_key {
                r = r.header("x-goog-api-key", k);
            }
            (u, r)
        }
    };

    let response = req.send().await.map_err(|err| {
        if err.is_connect() || err.is_timeout() {
            (
                "offline".to_string(),
                format!("Cannot reach {url}. Make sure the server is running or you are online."),
            )
        } else {
            ("error".to_string(), format!("Network error: {err}"))
        }
    })?;

    let status = response.status();
    if status.as_u16() == 401 || status.as_u16() == 403 {
        return Err((
            "bad_key".to_string(),
            "Invalid or missing API key (HTTP 401/403).".to_string(),
        ));
    }
    if status.as_u16() == 404 {
        return Err((
            "wrong_url".to_string(),
            format!("Endpoint not found at {url} (HTTP 404). Check the base URL."),
        ));
    }
    if status.as_u16() == 429 {
        return Err((
            "rate_limited".to_string(),
            "Rate limited by provider (HTTP 429). Try again shortly.".to_string(),
        ));
    }
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err((
            "error".to_string(),
            format!("Provider returned HTTP {status}: {body}"),
        ));
    }

    let body: Value = response.json().await.map_err(|err| {
        (
            "wrong_url".to_string(),
            format!("Unexpected JSON response from {url}: {err}"),
        )
    })?;

    let mut models = Vec::new();
    match kind {
        ProviderKind::Ollama => {
            if let Some(arr) = body.get("models").and_then(|v| v.as_array()) {
                for item in arr {
                    if let Some(name) = item.get("name").and_then(|v| v.as_str()) {
                        let mut caps = infer_capabilities_from_name(name, kind);
                        if let Some(cap_arr) = item.get("capabilities").and_then(|v| v.as_array()) {
                            let list: Vec<&str> =
                                cap_arr.iter().filter_map(|v| v.as_str()).collect();
                            if !list.is_empty() {
                                caps.tools = list.contains(&"tools");
                                caps.reasoning = list.contains(&"thinking");
                                caps.vision = list.contains(&"vision");
                            }
                        }
                        models.push(ProviderModelInfo {
                            id: name.to_string(),
                            name: name.to_string(),
                            capabilities: caps,
                        });
                    }
                }
            }
        }
        ProviderKind::OpenaiCompat | ProviderKind::Anthropic => {
            if let Some(arr) = body.get("data").and_then(|v| v.as_array()) {
                for item in arr {
                    if let Some(id) = item.get("id").and_then(|v| v.as_str()) {
                        let display = item
                            .get("display_name")
                            .and_then(|v| v.as_str())
                            .unwrap_or(id);
                        models.push(ProviderModelInfo {
                            id: id.to_string(),
                            name: display.to_string(),
                            capabilities: infer_capabilities_from_name(id, kind),
                        });
                    }
                }
            }
        }
        ProviderKind::Gemini => {
            if let Some(arr) = body.get("models").and_then(|v| v.as_array()) {
                for item in arr {
                    let methods = item
                        .get("supportedGenerationMethods")
                        .and_then(|v| v.as_array());
                    let supports_gen = methods
                        .map(|m| m.iter().any(|x| x.as_str() == Some("generateContent")))
                        .unwrap_or(true);
                    if !supports_gen {
                        continue;
                    }
                    if let Some(raw_name) = item.get("name").and_then(|v| v.as_str()) {
                        let id = raw_name.strip_prefix("models/").unwrap_or(raw_name);
                        let display = item
                            .get("displayName")
                            .and_then(|v| v.as_str())
                            .unwrap_or(id);
                        models.push(ProviderModelInfo {
                            id: id.to_string(),
                            name: display.to_string(),
                            capabilities: infer_capabilities_from_name(id, kind),
                        });
                    }
                }
            }
        }
    }

    Ok(models)
}

#[tauri::command]
pub async fn provider_test_connection(
    kind: ProviderKind,
    base_url: String,
    provider_id: String,
) -> Result<ConnectionTestResult, String> {
    let normalized = match validate_and_normalize_url(&base_url) {
        Ok(u) => u,
        Err(msg) => {
            return Ok(ConnectionTestResult {
                ok: false,
                status: "wrong_url".to_string(),
                message: msg,
                model_count: 0,
            });
        }
    };

    let api_key = read_provider_key(&provider_id)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|err| format!("Failed to build HTTP client: {err}"))?;

    match fetch_models_internal(&client, &kind, &normalized, api_key.as_deref()).await {
        Ok(models) => {
            let count = models.len();
            let noun = if count == 1 { "model" } else { "models" };
            Ok(ConnectionTestResult {
                ok: true,
                status: "success".to_string(),
                message: format!("Connected ({count} {noun} available)"),
                model_count: count,
            })
        }
        Err((status, message)) => Ok(ConnectionTestResult {
            ok: false,
            status,
            message,
            model_count: 0,
        }),
    }
}

#[tauri::command]
pub async fn provider_list_models(
    kind: ProviderKind,
    base_url: String,
    provider_id: String,
) -> Result<Vec<ProviderModelInfo>, String> {
    let normalized = validate_and_normalize_url(&base_url)?;
    let api_key = read_provider_key(&provider_id)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|err| format!("Failed to build HTTP client: {err}"))?;

    fetch_models_internal(&client, &kind, &normalized, api_key.as_deref())
        .await
        .map_err(|(_, msg)| msg)
}

#[tauri::command]
pub async fn detect_local_providers() -> Result<Vec<DetectedLocalProvider>, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_millis(1500))
        .build()
        .map_err(|err| format!("Failed to build HTTP client: {err}"))?;

    let candidates = [
        ("ollama", "Ollama", ProviderKind::Ollama, "http://localhost:11434"),
        (
            "lm-studio",
            "LM Studio",
            ProviderKind::OpenaiCompat,
            "http://localhost:1234/v1",
        ),
        (
            "llama-cpp",
            "llama.cpp",
            ProviderKind::OpenaiCompat,
            "http://localhost:8080/v1",
        ),
    ];

    let mut results = Vec::new();
    for (preset, name, kind, url) in candidates {
        let res = fetch_models_internal(&client, &kind, url, None).await;
        let (available, model_count) = match res {
            Ok(models) => (true, models.len()),
            Err(_) => (false, 0),
        };
        results.push(DetectedLocalProvider {
            preset: preset.to_string(),
            name: name.to_string(),
            kind,
            base_url: url.to_string(),
            available,
            model_count,
        });
    }

    Ok(results)
}

fn map_http_status_error(status: reqwest::StatusCode, body: &str) -> String {
    match status.as_u16() {
        401 | 403 => "Invalid or missing API key (HTTP 401/403).".to_string(),
        404 => "Endpoint not found (HTTP 404). Check the provider base URL.".to_string(),
        429 => "Rate limited by provider (HTTP 429). Please wait and try again.".to_string(),
        _ => format!("Provider returned HTTP {status}: {body}"),
    }
}

#[tauri::command]
pub async fn provider_chat(
    app: AppHandle,
    active_chats: State<'_, ActiveChats>,
    request: ProviderChatRequest,
) -> Result<OllamaChatResult, String> {
    if request.kind == ProviderKind::Ollama {
        let ollama_req = crate::ollama::OllamaChatRequest {
            request_id: request.request_id,
            model: request.model,
            messages: request.messages,
            tools: request.tools,
            stream: request.stream,
            think: request.think,
            keep_alive: request.keep_alive,
            options: None,
        };
        return crate::ollama::ollama_chat(app, active_chats, ollama_req, Some(request.base_url))
            .await;
    }

    let base_url = validate_and_normalize_url(&request.base_url)?;
    let api_key = read_provider_key(&request.provider_id)?;
    let notify = active_chats.register(&request.request_id);
    let _guard = ActiveRequestGuard {
        state: &active_chats,
        request_id: request.request_id.clone(),
    };

    let client = reqwest::Client::new();
    let req_builder = match request.kind {
        ProviderKind::OpenaiCompat => {
            let url = format!("{base_url}/chat/completions");
            let mapped_msgs: Vec<Value> = request
                .messages
                .iter()
                .map(|m| {
                    if m.role == "tool" {
                        json!({
                            "role": "tool",
                            "content": m.content,
                            "name": m.tool_name,
                        })
                    } else {
                        json!({ "role": m.role, "content": m.content })
                    }
                })
                .collect();
            let mut body = json!({
                "model": request.model,
                "messages": mapped_msgs,
                "stream": true,
            });
            if let Some(tools) = &request.tools {
                if !tools.is_empty() {
                    body["tools"] = json!(tools);
                }
            }
            let mut rb = client.post(&url).json(&body);
            if let Some(k) = api_key.as_deref() {
                rb = rb.bearer_auth(k);
            }
            rb
        }
        ProviderKind::Anthropic => {
            let url = format!("{base_url}/messages");
            let system_prompt: String = request
                .messages
                .iter()
                .filter(|m| m.role == "system")
                .map(|m| m.content.as_str())
                .collect::<Vec<_>>()
                .join("\n\n");
            let mapped_msgs: Vec<Value> = request
                .messages
                .iter()
                .filter(|m| m.role != "system")
                .map(|m| {
                    let role = if m.role == "assistant" {
                        "assistant"
                    } else {
                        "user"
                    };
                    json!({ "role": role, "content": m.content })
                })
                .collect();
            let mut body = json!({
                "model": request.model,
                "max_tokens": 4096,
                "messages": mapped_msgs,
                "stream": true,
            });
            if !system_prompt.is_empty() {
                body["system"] = json!(system_prompt);
            }
            let mut rb = client
                .post(&url)
                .header("anthropic-version", "2023-06-01")
                .json(&body);
            if let Some(k) = api_key.as_deref() {
                rb = rb.header("x-api-key", k);
            }
            rb
        }
        ProviderKind::Gemini => {
            let url = format!(
                "{base_url}/models/{}:streamGenerateContent?alt=sse",
                request.model
            );
            let system_prompt: String = request
                .messages
                .iter()
                .filter(|m| m.role == "system")
                .map(|m| m.content.as_str())
                .collect::<Vec<_>>()
                .join("\n\n");
            let contents: Vec<Value> = request
                .messages
                .iter()
                .filter(|m| m.role != "system")
                .map(|m| {
                    let role = if m.role == "assistant" {
                        "model"
                    } else {
                        "user"
                    };
                    json!({ "role": role, "parts": [{ "text": m.content }] })
                })
                .collect();
            let mut body = json!({ "contents": contents });
            if !system_prompt.is_empty() {
                body["systemInstruction"] = json!({ "parts": [{ "text": system_prompt }] });
            }
            let mut rb = client.post(&url).json(&body);
            if let Some(k) = api_key.as_deref() {
                rb = rb.header("x-goog-api-key", k);
            }
            rb
        }
        ProviderKind::Ollama => unreachable!(),
    };

    let response = tokio::select! {
        _ = notify.notified() => return Err("Chat request cancelled.".to_string()),
        res = req_builder.send() => {
            res.map_err(|err| {
                if err.is_connect() || err.is_timeout() {
                    format!("Cannot reach provider at {base_url}. Check that it is running or you are online.")
                } else {
                    format!("Provider request failed: {err}")
                }
            })?
        }
    };

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        return Err(map_http_status_error(status, &body));
    }

    let mut full_content = String::new();
    let mut full_thinking = String::new();
    let mut all_tool_calls: Vec<OllamaToolCall> = Vec::new();
    let mut buffer = String::new();
    let mut byte_stream = response.bytes_stream();

    loop {
        let next_item = tokio::select! {
            _ = notify.notified() => return Err("Chat request cancelled.".to_string()),
            item = byte_stream.next() => item,
        };

        let Some(item) = next_item else {
            break;
        };

        let bytes = item.map_err(|err| format!("Stream read error: {err}"))?;
        buffer.push_str(&String::from_utf8_lossy(&bytes));

        while let Some(newline_idx) = buffer.find('\n') {
            let line = buffer[..newline_idx].trim().to_string();
            buffer.drain(..=newline_idx);

            if line.is_empty() || line.starts_with(':') {
                continue;
            }
            let Some(data) = line.strip_prefix("data:") else {
                continue;
            };
            let payload_str = data.trim();
            if payload_str == "[DONE]" {
                continue;
            }

            let Ok(chunk) = serde_json::from_str::<Value>(payload_str) else {
                continue;
            };

            let mut delta = String::new();
            let mut thinking_delta = String::new();
            let mut chunk_tools: Vec<OllamaToolCall> = Vec::new();

            match request.kind {
                ProviderKind::OpenaiCompat => {
                    if let Some(choice) = chunk.get("choices").and_then(|c| c.get(0)) {
                        if let Some(d) = choice.get("delta") {
                            if let Some(txt) = d.get("content").and_then(|v| v.as_str()) {
                                delta.push_str(txt);
                            }
                            if let Some(r) = d
                                .get("reasoning_content")
                                .or_else(|| d.get("reasoning"))
                                .and_then(|v| v.as_str())
                            {
                                thinking_delta.push_str(r);
                            }
                            if let Some(tcs) = d.get("tool_calls").and_then(|v| v.as_array()) {
                                for tc in tcs {
                                    if let Some(fn_obj) = tc.get("function") {
                                        if let Some(name) =
                                            fn_obj.get("name").and_then(|v| v.as_str())
                                        {
                                            let args_val = fn_obj
                                                .get("arguments")
                                                .and_then(|v| v.as_str())
                                                .and_then(|s| serde_json::from_str::<Value>(s).ok())
                                                .unwrap_or_else(|| json!({}));
                                            chunk_tools.push(OllamaToolCall {
                                                function: OllamaToolFunctionCall {
                                                    name: name.to_string(),
                                                    arguments: args_val,
                                                },
                                            });
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                ProviderKind::Anthropic => {
                    let event_type = chunk.get("type").and_then(|v| v.as_str()).unwrap_or("");
                    if event_type == "content_block_delta" {
                        if let Some(d) = chunk.get("delta") {
                            let dtype = d.get("type").and_then(|v| v.as_str()).unwrap_or("");
                            if dtype == "text_delta" {
                                if let Some(txt) = d.get("text").and_then(|v| v.as_str()) {
                                    delta.push_str(txt);
                                }
                            } else if dtype == "thinking_delta" {
                                if let Some(txt) = d.get("thinking").and_then(|v| v.as_str()) {
                                    thinking_delta.push_str(txt);
                                }
                            }
                        }
                    }
                }
                ProviderKind::Gemini => {
                    if let Some(parts) = chunk
                        .pointer("/candidates/0/content/parts")
                        .and_then(|v| v.as_array())
                    {
                        for part in parts {
                            if let Some(txt) = part.get("text").and_then(|v| v.as_str()) {
                                if part.get("thought").and_then(|v| v.as_bool()) == Some(true) {
                                    thinking_delta.push_str(txt);
                                } else {
                                    delta.push_str(txt);
                                }
                            }
                        }
                    }
                }
                ProviderKind::Ollama => {}
            }

            if !delta.is_empty() {
                full_content.push_str(&delta);
            }
            if !thinking_delta.is_empty() {
                full_thinking.push_str(&thinking_delta);
            }
            if !chunk_tools.is_empty() {
                all_tool_calls.extend(chunk_tools.iter().cloned());
            }

            if !delta.is_empty() || !thinking_delta.is_empty() || !chunk_tools.is_empty() {
                let event = OllamaChatChunkEvent {
                    request_id: request.request_id.clone(),
                    delta,
                    thinking_delta,
                    tool_calls: chunk_tools,
                    done: false,
                    done_reason: None,
                };
                let _ = app.emit("ollama://chat-chunk", &event);
            }
        }
    }

    Ok(OllamaChatResult {
        content: full_content,
        thinking: full_thinking,
        tool_calls: all_tool_calls,
        done_reason: Some("stop".to_string()),
    })
}
