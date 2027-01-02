use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

use crate::attachments::AttachmentsState;
use crate::audit::{extract_host_only, log_event, AuditEventInput};
use crate::memory::MemoryDb;
use crate::ollama::{
    shared_http_client, ActiveChats, OllamaChatChunkEvent, OllamaChatMessage, OllamaChatResult,
    OllamaToolCall, OllamaToolDefinition, OllamaToolFunctionCall,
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
    #[serde(default)]
    pub thread_id: Option<String>,
    #[serde(default)]
    pub attachment_ids: Option<Vec<String>>,
    #[serde(default)]
    pub supports_vision: Option<bool>,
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
pub fn provider_set_key(
    db: State<MemoryDb>,
    provider_id: String,
    api_key: String,
) -> Result<(), String> {
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        return Err("API key cannot be empty.".to_string());
    }
    let entry = keyring::Entry::new(KEYRING_SERVICE, &keyring_account(&provider_id))
        .map_err(|err| format!("Failed to access OS keychain: {err}"))?;
    entry
        .set_password(trimmed)
        .map_err(|err| format!("Failed to save API key to OS keychain: {err}"))?;
    log_event(
        &db,
        AuditEventInput {
            category: "security".to_string(),
            event_type: "key.set".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            summary: format!("Saved API key for provider \"{}\" in OS keychain", provider_id.trim()),
            ..Default::default()
        },
    );
    Ok(())
}

#[tauri::command]
pub fn provider_has_key(provider_id: String) -> Result<bool, String> {
    Ok(read_provider_key(&provider_id)?.is_some())
}

#[tauri::command]
pub fn provider_delete_key(db: State<MemoryDb>, provider_id: String) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, &keyring_account(&provider_id))
        .map_err(|err| format!("Failed to access OS keychain: {err}"))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "security".to_string(),
                    event_type: "key.deleted".to_string(),
                    actor: "user_direct".to_string(),
                    status: "success".to_string(),
                    summary: format!("Removed API key for provider \"{}\" from OS keychain", provider_id.trim()),
                    ..Default::default()
                },
            );
            Ok(())
        }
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
    db: State<'_, MemoryDb>,
    kind: ProviderKind,
    base_url: String,
    provider_id: String,
) -> Result<ConnectionTestResult, String> {
    let normalized = match validate_and_normalize_url(&base_url) {
        Ok(u) => u,
        Err(msg) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "model".to_string(),
                    event_type: "model.connection_test".to_string(),
                    actor: "user_direct".to_string(),
                    status: "blocked".to_string(),
                    destination_host: extract_host_only(&base_url),
                    summary: "Rejected invalid provider URL during connection test".to_string(),
                    error_code: Some("INVALID_URL".to_string()),
                    ..Default::default()
                },
            );
            return Ok(ConnectionTestResult {
                ok: false,
                status: "wrong_url".to_string(),
                message: msg,
                model_count: 0,
            });
        }
    };

    let host = extract_host_only(&normalized);
    let is_local = host
        .as_deref()
        .map(|h| {
            let l = h.to_ascii_lowercase();
            l.starts_with("localhost") || l.starts_with("127.0.0.1") || l.starts_with("[::1]")
        })
        .unwrap_or(false);
    let api_key = read_provider_key(&provider_id)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|err| format!("Failed to build HTTP client: {err}"))?;

    match fetch_models_internal(&client, &kind, &normalized, api_key.as_deref()).await {
        Ok(models) => {
            let count = models.len();
            let noun = if count == 1 { "model" } else { "models" };
            log_event(
                &db,
                AuditEventInput {
                    category: "model".to_string(),
                    event_type: "model.connection_test".to_string(),
                    actor: "user_direct".to_string(),
                    status: "success".to_string(),
                    is_local: Some(is_local),
                    destination_host: host,
                    summary: format!("Tested connection ({count} {noun} available)"),
                    ..Default::default()
                },
            );
            Ok(ConnectionTestResult {
                ok: true,
                status: "success".to_string(),
                message: format!("Connected ({count} {noun} available)"),
                model_count: count,
            })
        }
        Err((status, message)) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "model".to_string(),
                    event_type: "model.connection_test".to_string(),
                    actor: "user_direct".to_string(),
                    status: "error".to_string(),
                    is_local: Some(is_local),
                    destination_host: host,
                    summary: format!("Connection test failed ({status})"),
                    error_code: Some(status.to_ascii_uppercase()),
                    ..Default::default()
                },
            );
            Ok(ConnectionTestResult {
                ok: false,
                status,
                message,
                model_count: 0,
            })
        }
    }
}

#[tauri::command]
pub async fn provider_list_models(
    db: State<'_, MemoryDb>,
    kind: ProviderKind,
    base_url: String,
    provider_id: String,
) -> Result<Vec<ProviderModelInfo>, String> {
    let normalized = validate_and_normalize_url(&base_url)?;
    let host = extract_host_only(&normalized);
    let is_local = host
        .as_deref()
        .map(|h| {
            let l = h.to_ascii_lowercase();
            l.starts_with("localhost") || l.starts_with("127.0.0.1") || l.starts_with("[::1]")
        })
        .unwrap_or(false);
    let api_key = read_provider_key(&provider_id)?;
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|err| format!("Failed to build HTTP client: {err}"))?;

    match fetch_models_internal(&client, &kind, &normalized, api_key.as_deref()).await {
        Ok(models) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "model".to_string(),
                    event_type: "model.list_models".to_string(),
                    actor: "automatic".to_string(),
                    status: "success".to_string(),
                    is_local: Some(is_local),
                    destination_host: host,
                    summary: format!("Listed {} model(s)", models.len()),
                    ..Default::default()
                },
            );
            Ok(models)
        }
        Err((code, msg)) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "model".to_string(),
                    event_type: "model.list_models".to_string(),
                    actor: "automatic".to_string(),
                    status: "error".to_string(),
                    is_local: Some(is_local),
                    destination_host: host,
                    summary: format!("Failed to list models ({code})"),
                    error_code: Some(code.to_ascii_uppercase()),
                    ..Default::default()
                },
            );
            Err(msg)
        }
    }
}

#[tauri::command]
pub async fn detect_local_providers(
    db: State<'_, MemoryDb>,
) -> Result<Vec<DetectedLocalProvider>, String> {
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
    let mut found_count = 0usize;
    for (preset, name, kind, url) in candidates {
        let res = fetch_models_internal(&client, &kind, url, None).await;
        let (available, model_count) = match res {
            Ok(models) => {
                found_count += 1;
                (true, models.len())
            }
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

    log_event(
        &db,
        AuditEventInput {
            category: "model".to_string(),
            event_type: "model.local_detect".to_string(),
            actor: "automatic".to_string(),
            status: "success".to_string(),
            is_local: Some(true),
            summary: format!("Checked 3 localhost model ports ({found_count} available)"),
            ..Default::default()
        },
    );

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

#[derive(Debug, Default)]
struct PendingStreamToolCall {
    id: Option<String>,
    name: String,
    arguments_json: String,
}

fn finalize_pending_tool_call(pending: PendingStreamToolCall) -> Option<OllamaToolCall> {
    let name = pending.name.trim().to_string();
    if name.is_empty() {
        return None;
    }
    let arguments = if pending.arguments_json.trim().is_empty() {
        json!({})
    } else {
        serde_json::from_str::<Value>(pending.arguments_json.trim()).unwrap_or_else(|_| json!({}))
    };
    Some(OllamaToolCall {
        id: pending.id,
        thought_signature: None,
        function: OllamaToolFunctionCall { name, arguments },
    })
}

fn flush_pending_tool_calls(map: &mut BTreeMap<usize, PendingStreamToolCall>) -> Vec<OllamaToolCall> {
    let taken = std::mem::take(map);
    taken
        .into_values()
        .filter_map(finalize_pending_tool_call)
        .collect()
}

fn build_openai_messages(messages: &[OllamaChatMessage]) -> Vec<Value> {
    messages
        .iter()
        .map(|m| {
            if m.role == "tool" {
                let mut msg = json!({
                    "role": "tool",
                    "content": m.content,
                });
                if let Some(call_id) = m.tool_call_id.as_deref().or(m.tool_name.as_deref()) {
                    msg["tool_call_id"] = json!(call_id);
                }
                if let Some(name) = m.tool_name.as_deref() {
                    msg["name"] = json!(name);
                }
                msg
            } else if m.role == "assistant" {
                if let Some(tcs) = &m.tool_calls {
                    if !tcs.is_empty() {
                        let mapped_tcs: Vec<Value> = tcs
                            .iter()
                            .enumerate()
                            .map(|(idx, tc)| {
                                let call_id = tc
                                    .id
                                    .clone()
                                    .unwrap_or_else(|| format!("call_{idx}"));
                                json!({
                                    "id": call_id,
                                    "type": "function",
                                    "function": {
                                        "name": tc.function.name,
                                        "arguments": tc.function.arguments.to_string(),
                                    }
                                })
                            })
                            .collect();
                        return json!({
                            "role": "assistant",
                            "content": if m.content.is_empty() { Value::Null } else { json!(m.content) },
                            "tool_calls": mapped_tcs,
                        });
                    }
                }
                json!({ "role": m.role, "content": m.content })
            } else if m.role == "user" {
                if let Some(imgs) = m.images.as_ref().filter(|v| !v.is_empty()) {
                    let mut parts: Vec<Value> = Vec::with_capacity(imgs.len() + 1);
                    if !m.content.is_empty() {
                        parts.push(json!({ "type": "text", "text": m.content }));
                    }
                    for img in imgs {
                        parts.push(json!({
                            "type": "image_url",
                            "image_url": {
                                "url": format!("data:{};base64,{}", img.mime_type, img.data_base64),
                            },
                        }));
                    }
                    return json!({ "role": "user", "content": parts });
                }
                json!({ "role": m.role, "content": m.content })
            } else {
                json!({ "role": m.role, "content": m.content })
            }
        })
        .collect()
}

fn build_anthropic_messages(messages: &[OllamaChatMessage]) -> Vec<Value> {
    messages
        .iter()
        .filter(|m| m.role != "system")
        .map(|m| {
            if m.role == "tool" {
                let tool_use_id = m
                    .tool_call_id
                    .as_deref()
                    .or(m.tool_name.as_deref())
                    .unwrap_or("tool_call");
                json!({
                    "role": "user",
                    "content": [{
                        "type": "tool_result",
                        "tool_use_id": tool_use_id,
                        "content": m.content,
                    }]
                })
            } else if m.role == "assistant" {
                if let Some(tcs) = &m.tool_calls {
                    if !tcs.is_empty() {
                        let mut blocks: Vec<Value> = Vec::new();
                        if !m.content.is_empty() {
                            blocks.push(json!({ "type": "text", "text": m.content }));
                        }
                        for (idx, tc) in tcs.iter().enumerate() {
                            let call_id = tc
                                .id
                                .clone()
                                .unwrap_or_else(|| format!("toolu_{idx}"));
                            blocks.push(json!({
                                "type": "tool_use",
                                "id": call_id,
                                "name": tc.function.name,
                                "input": tc.function.arguments,
                            }));
                        }
                        return json!({ "role": "assistant", "content": blocks });
                    }
                }
                json!({ "role": "assistant", "content": m.content })
            } else if let Some(imgs) = m.images.as_ref().filter(|v| !v.is_empty()) {
                let mut blocks: Vec<Value> = Vec::with_capacity(imgs.len() + 1);
                for img in imgs {
                    blocks.push(json!({
                        "type": "image",
                        "source": {
                            "type": "base64",
                            "media_type": img.mime_type,
                            "data": img.data_base64,
                        },
                    }));
                }
                if !m.content.is_empty() {
                    blocks.push(json!({ "type": "text", "text": m.content }));
                }
                json!({ "role": "user", "content": blocks })
            } else {
                json!({ "role": "user", "content": m.content })
            }
        })
        .collect()
}

fn build_anthropic_tools(tools: &[OllamaToolDefinition]) -> Vec<Value> {
    tools
        .iter()
        .map(|t| {
            json!({
                "name": t.function.name,
                "description": t.function.description,
                "input_schema": t.function.parameters,
            })
        })
        .collect()
}

fn build_gemini_contents(messages: &[OllamaChatMessage]) -> Vec<Value> {
    messages
        .iter()
        .filter(|m| m.role != "system")
        .map(|m| {
            if m.role == "tool" {
                let name = m.tool_name.as_deref().unwrap_or("tool");
                json!({
                    "role": "user",
                    "parts": [{
                        "functionResponse": {
                            "name": name,
                            "response": { "result": m.content },
                        }
                    }]
                })
            } else if m.role == "assistant" {
                if let Some(tcs) = &m.tool_calls {
                    if !tcs.is_empty() {
                        let mut parts: Vec<Value> = Vec::new();
                        if !m.content.is_empty() {
                            parts.push(json!({ "text": m.content }));
                        }
                        for tc in tcs {
                            let mut call_part = json!({
                                "functionCall": {
                                    "name": tc.function.name,
                                    "args": tc.function.arguments,
                                }
                            });
                            if let Some(sig) = &tc.thought_signature {
                                call_part["thoughtSignature"] = Value::String(sig.clone());
                            }
                            parts.push(call_part);
                        }
                        return json!({ "role": "model", "parts": parts });
                    }
                }
                json!({ "role": "model", "parts": [{ "text": m.content }] })
            } else if let Some(imgs) = m.images.as_ref().filter(|v| !v.is_empty()) {
                let mut parts: Vec<Value> = Vec::with_capacity(imgs.len() + 1);
                if !m.content.is_empty() {
                    parts.push(json!({ "text": m.content }));
                }
                for img in imgs {
                    parts.push(json!({
                        "inlineData": {
                            "mimeType": img.mime_type,
                            "data": img.data_base64,
                        },
                    }));
                }
                json!({ "role": "user", "parts": parts })
            } else {
                json!({ "role": "user", "parts": [{ "text": m.content }] })
            }
        })
        .collect()
}

fn build_gemini_tools(tools: &[OllamaToolDefinition]) -> Value {
    let declarations: Vec<Value> = tools
        .iter()
        .map(|t| {
            json!({
                "name": t.function.name,
                "description": t.function.description,
                "parameters": t.function.parameters,
            })
        })
        .collect();
    json!([{ "functionDeclarations": declarations }])
}

#[tauri::command]
pub async fn provider_chat(
    app: AppHandle,
    active_chats: State<'_, ActiveChats>,
    db: State<'_, MemoryDb>,
    attachments: State<'_, AttachmentsState>,
    request: ProviderChatRequest,
) -> Result<OllamaChatResult, String> {
    let base_url = validate_and_normalize_url(&request.base_url)?;
    let mut messages = request.messages;

    if let Some(att_ids) = request.attachment_ids.as_ref().filter(|v| !v.is_empty()) {
        let model_supports_vision = request
            .supports_vision
            .unwrap_or_else(|| infer_capabilities_from_name(&request.model, &request.kind).vision);
        let resolved = attachments.load_attachments_for_send(&db, att_ids, model_supports_vision)?;

        if let Some(last_user) = messages.iter_mut().rev().find(|m| m.role == "user") {
            if !resolved.framed_text_blocks.is_empty() {
                let joined = resolved.framed_text_blocks.join("\n\n");
                last_user.content = if last_user.content.trim().is_empty() {
                    joined
                } else {
                    format!("{}\n\n{}", last_user.content, joined)
                };
            }
            if !resolved.images.is_empty() {
                let existing = last_user.images.get_or_insert_with(Vec::new);
                existing.extend(resolved.images);
            }
        }

        let host_for_log = extract_host_only(&base_url);
        let is_local_log = host_for_log
            .as_deref()
            .map(|h| {
                let l = h.to_ascii_lowercase();
                l.starts_with("localhost") || l.starts_with("127.0.0.1") || l.starts_with("[::1]")
            })
            .unwrap_or(false);
        log_event(
            &db,
            AuditEventInput {
                category: "file".to_string(),
                event_type: "attachment.sent".to_string(),
                actor: "user_direct".to_string(),
                status: "success".to_string(),
                thread_id: request.thread_id.clone(),
                model: Some(request.model.clone()),
                is_local: Some(is_local_log),
                destination_host: host_for_log,
                bytes_sent: Some(resolved.total_bytes),
                summary: format!(
                    "Sent {} attachment(s) ({}) to {}",
                    resolved.count,
                    resolved.kinds.join(", "),
                    request.model
                ),
                ..Default::default()
            },
        );
    }

    if request.kind == ProviderKind::Ollama {
        let ollama_req = crate::ollama::OllamaChatRequest {
            request_id: request.request_id,
            model: request.model,
            messages,
            tools: request.tools,
            stream: request.stream,
            think: request.think,
            keep_alive: request.keep_alive,
            options: None,
            thread_id: request.thread_id,
        };
        return crate::ollama::ollama_chat(app, active_chats, db, ollama_req, Some(base_url)).await;
    }

    let started = Instant::now();
    let host = extract_host_only(&base_url);
    let is_local = host
        .as_deref()
        .map(|h| {
            let l = h.to_ascii_lowercase();
            l.starts_with("localhost") || l.starts_with("127.0.0.1") || l.starts_with("[::1]")
        })
        .unwrap_or(false);
    let api_key = read_provider_key(&request.provider_id)?;
    let notify = active_chats.register(&request.request_id);
    let _guard = ActiveRequestGuard {
        state: &active_chats,
        request_id: request.request_id.clone(),
    };

    let client = shared_http_client();
    let bytes_sent: i64;
    let req_builder = match request.kind {
        ProviderKind::OpenaiCompat => {
            let url = format!("{base_url}/chat/completions");
            let mapped_msgs = build_openai_messages(&messages);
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
            bytes_sent = serde_json::to_vec(&body).map(|v| v.len() as i64).unwrap_or(0);
            let mut rb = client.post(&url).json(&body);
            if let Some(k) = api_key.as_deref() {
                rb = rb.bearer_auth(k);
            }
            rb
        }
        ProviderKind::Anthropic => {
            let url = format!("{base_url}/messages");
            let system_prompt: String = messages
                .iter()
                .filter(|m| m.role == "system")
                .map(|m| m.content.as_str())
                .collect::<Vec<_>>()
                .join("\n\n");
            let mapped_msgs = build_anthropic_messages(&messages);
            let mut body = json!({
                "model": request.model,
                "max_tokens": 4096,
                "messages": mapped_msgs,
                "stream": true,
            });
            if !system_prompt.is_empty() {
                body["system"] = json!(system_prompt);
            }
            if let Some(tools) = &request.tools {
                if !tools.is_empty() {
                    body["tools"] = json!(build_anthropic_tools(tools));
                }
            }
            bytes_sent = serde_json::to_vec(&body).map(|v| v.len() as i64).unwrap_or(0);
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
            let system_prompt: String = messages
                .iter()
                .filter(|m| m.role == "system")
                .map(|m| m.content.as_str())
                .collect::<Vec<_>>()
                .join("\n\n");
            let contents = build_gemini_contents(&messages);
            let mut body = json!({ "contents": contents });
            if !system_prompt.is_empty() {
                body["systemInstruction"] = json!({ "parts": [{ "text": system_prompt }] });
            }
            if let Some(tools) = &request.tools {
                if !tools.is_empty() {
                    body["tools"] = build_gemini_tools(tools);
                }
            }
            bytes_sent = serde_json::to_vec(&body).map(|v| v.len() as i64).unwrap_or(0);
            let mut rb = client.post(&url).json(&body);
            if let Some(k) = api_key.as_deref() {
                rb = rb.header("x-goog-api-key", k);
            }
            rb
        }
        ProviderKind::Ollama => unreachable!(),
    };

    let response = tokio::select! {
        _ = notify.notified() => {
            log_event(&db, AuditEventInput {
                category: "model".to_string(),
                event_type: "model.request".to_string(),
                actor: "user_direct".to_string(),
                status: "denied".to_string(),
                thread_id: request.thread_id.clone(),
                model: Some(request.model.clone()),
                is_local: Some(is_local),
                destination_host: host.clone(),
                bytes_sent: Some(bytes_sent),
                duration_ms: Some(started.elapsed().as_millis() as i64),
                summary: format!("Cancelled request to {}", request.model),
                error_code: Some("CANCELLED".to_string()),
                ..Default::default()
            });
            return Err("Chat request cancelled.".to_string());
        }
        res = req_builder.send() => {
            match res {
                Ok(r) => r,
                Err(err) => {
                    let code = if err.is_timeout() { "TIMEOUT" } else { "CONNECT_ERROR" };
                    log_event(&db, AuditEventInput {
                        category: "model".to_string(),
                        event_type: "model.request".to_string(),
                        actor: "user_direct".to_string(),
                        status: "error".to_string(),
                        thread_id: request.thread_id.clone(),
                        model: Some(request.model.clone()),
                        is_local: Some(is_local),
                        destination_host: host.clone(),
                        bytes_sent: Some(bytes_sent),
                        duration_ms: Some(started.elapsed().as_millis() as i64),
                        summary: format!("Failed connecting to {}", request.model),
                        error_code: Some(code.to_string()),
                        ..Default::default()
                    });
                    return Err(if err.is_connect() || err.is_timeout() {
                        format!("Cannot reach provider at {base_url}. Check that it is running or you are online.")
                    } else {
                        format!("Provider request failed: {err}")
                    });
                }
            }
        }
    };

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        log_event(&db, AuditEventInput {
            category: "model".to_string(),
            event_type: "model.request".to_string(),
            actor: "user_direct".to_string(),
            status: "error".to_string(),
            thread_id: request.thread_id.clone(),
            model: Some(request.model.clone()),
            is_local: Some(is_local),
            destination_host: host.clone(),
            bytes_sent: Some(bytes_sent),
            bytes_received: Some(body.len() as i64),
            duration_ms: Some(started.elapsed().as_millis() as i64),
            summary: format!("{} returned HTTP {status}", request.model),
            error_code: Some(format!("HTTP_{}", status.as_u16())),
            ..Default::default()
        });
        return Err(map_http_status_error(status, &body));
    }

    let mut full_content = String::new();
    let mut full_thinking = String::new();
    let mut all_tool_calls: Vec<OllamaToolCall> = Vec::new();
    let mut pending_tool_calls: BTreeMap<usize, PendingStreamToolCall> = BTreeMap::new();
    let mut bytes_received: i64 = 0;
    let mut buffer: Vec<u8> = Vec::new();
    let mut byte_stream = response.bytes_stream();

    loop {
        let next_item = tokio::select! {
            _ = notify.notified() => {
                log_event(&db, AuditEventInput {
                    category: "model".to_string(),
                    event_type: "model.request".to_string(),
                    actor: "user_direct".to_string(),
                    status: "denied".to_string(),
                    thread_id: request.thread_id.clone(),
                    model: Some(request.model.clone()),
                    is_local: Some(is_local),
                    destination_host: host.clone(),
                    bytes_sent: Some(bytes_sent),
                    bytes_received: Some(bytes_received),
                    duration_ms: Some(started.elapsed().as_millis() as i64),
                    summary: format!("Cancelled stream from {}", request.model),
                    error_code: Some("CANCELLED".to_string()),
                    ..Default::default()
                });
                return Err("Chat request cancelled.".to_string());
            }
            item = byte_stream.next() => item,
        };

        let Some(item) = next_item else {
            break;
        };

        let bytes = item.map_err(|err| format!("Stream read error: {err}"))?;
        bytes_received += bytes.len() as i64;
        buffer.extend_from_slice(&bytes);

        while let Some(newline_idx) = buffer.iter().position(|&b| b == b'\n') {
            let line_bytes: Vec<u8> = buffer.drain(..=newline_idx).collect();
            let line = String::from_utf8_lossy(&line_bytes).trim().to_string();

            if line.is_empty() || line.starts_with(':') {
                continue;
            }
            let Some(data) = line.strip_prefix("data:") else {
                continue;
            };
            let payload_str = data.trim();
            if payload_str == "[DONE]" {
                let flushed = flush_pending_tool_calls(&mut pending_tool_calls);
                if !flushed.is_empty() {
                    all_tool_calls.extend(flushed.iter().cloned());
                    let event = OllamaChatChunkEvent {
                        request_id: request.request_id.clone(),
                        delta: String::new(),
                        thinking_delta: String::new(),
                        tool_calls: flushed,
                        done: false,
                        done_reason: None,
                    };
                    let _ = app.emit("ollama://chat-chunk", &event);
                }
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
                                for (fallback_idx, tc) in tcs.iter().enumerate() {
                                    let idx = tc
                                        .get("index")
                                        .and_then(|v| v.as_u64())
                                        .map(|v| v as usize)
                                        .unwrap_or(fallback_idx);
                                    let entry = pending_tool_calls.entry(idx).or_default();
                                    if let Some(id) = tc.get("id").and_then(|v| v.as_str()) {
                                        if !id.is_empty() {
                                            entry.id = Some(id.to_string());
                                        }
                                    }
                                    if let Some(fn_obj) = tc.get("function") {
                                        if let Some(name) =
                                            fn_obj.get("name").and_then(|v| v.as_str())
                                        {
                                            entry.name.push_str(name);
                                        }
                                        if let Some(args) =
                                            fn_obj.get("arguments").and_then(|v| v.as_str())
                                        {
                                            entry.arguments_json.push_str(args);
                                        }
                                    }
                                }
                            }
                        }
                        if choice
                            .get("finish_reason")
                            .and_then(|v| v.as_str())
                            .is_some()
                        {
                            chunk_tools.extend(flush_pending_tool_calls(&mut pending_tool_calls));
                        }
                    }
                }
                ProviderKind::Anthropic => {
                    let event_type = chunk.get("type").and_then(|v| v.as_str()).unwrap_or("");
                    if event_type == "content_block_start" {
                        if let (Some(idx), Some(block)) = (
                            chunk.get("index").and_then(|v| v.as_u64()).map(|v| v as usize),
                            chunk.get("content_block"),
                        ) {
                            if block.get("type").and_then(|v| v.as_str()) == Some("tool_use") {
                                let id = block
                                    .get("id")
                                    .and_then(|v| v.as_str())
                                    .map(|s| s.to_string());
                                let name = block
                                    .get("name")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("")
                                    .to_string();
                                pending_tool_calls.insert(
                                    idx,
                                    PendingStreamToolCall {
                                        id,
                                        name,
                                        arguments_json: String::new(),
                                    },
                                );
                            }
                        }
                    } else if event_type == "content_block_delta" {
                        let idx = chunk
                            .get("index")
                            .and_then(|v| v.as_u64())
                            .map(|v| v as usize)
                            .unwrap_or(0);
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
                            } else if dtype == "input_json_delta" {
                                if let Some(partial) =
                                    d.get("partial_json").and_then(|v| v.as_str())
                                {
                                    if let Some(entry) = pending_tool_calls.get_mut(&idx) {
                                        entry.arguments_json.push_str(partial);
                                    }
                                }
                            }
                        }
                    } else if event_type == "content_block_stop" {
                        if let Some(idx) =
                            chunk.get("index").and_then(|v| v.as_u64()).map(|v| v as usize)
                        {
                            if let Some(pending) = pending_tool_calls.remove(&idx) {
                                if let Some(tc) = finalize_pending_tool_call(pending) {
                                    chunk_tools.push(tc);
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
                            if let Some(fc) = part.get("functionCall") {
                                if let Some(name) = fc.get("name").and_then(|v| v.as_str()) {
                                    let args = fc.get("args").cloned().unwrap_or_else(|| json!({}));
                                    let thought_signature = part
                                        .get("thoughtSignature")
                                        .or_else(|| part.get("thought_signature"))
                                        .and_then(|v| v.as_str())
                                        .map(|s| s.to_string());
                                    chunk_tools.push(OllamaToolCall {
                                        id: None,
                                        thought_signature,
                                        function: OllamaToolFunctionCall {
                                            name: name.to_string(),
                                            arguments: args,
                                        },
                                    });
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

    let trailing_tools = flush_pending_tool_calls(&mut pending_tool_calls);
    if !trailing_tools.is_empty() {
        all_tool_calls.extend(trailing_tools);
    }

    log_event(
        &db,
        AuditEventInput {
            category: "model".to_string(),
            event_type: "model.request".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            thread_id: request.thread_id.clone(),
            model: Some(request.model.clone()),
            is_local: Some(is_local),
            destination_host: host,
            bytes_sent: Some(bytes_sent),
            bytes_received: Some(bytes_received),
            duration_ms: Some(started.elapsed().as_millis() as i64),
            summary: format!(
                "Completed {} request to {}",
                if is_local { "local" } else { "cloud" },
                request.model
            ),
            ..Default::default()
        },
    );

    Ok(OllamaChatResult {
        content: full_content,
        thinking: full_thinking,
        tool_calls: all_tool_calls,
        done_reason: Some("stop".to_string()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ollama::OllamaToolFunctionDef;

    #[test]
    fn openai_streaming_tool_calls_accumulate_across_chunks() {
        let mut pending: BTreeMap<usize, PendingStreamToolCall> = BTreeMap::new();
        let entry0 = pending.entry(0).or_default();
        entry0.id = Some("call_abc".to_string());
        entry0.name.push_str("web_search");
        entry0.arguments_json.push_str("{\"query\":");

        let entry0_next = pending.entry(0).or_default();
        entry0_next.arguments_json.push_str("\"today weather\"}");

        let flushed = flush_pending_tool_calls(&mut pending);
        assert_eq!(flushed.len(), 1);
        assert_eq!(flushed[0].id.as_deref(), Some("call_abc"));
        assert_eq!(flushed[0].function.name, "web_search");
        assert_eq!(flushed[0].function.arguments["query"], "today weather");
    }

    #[test]
    fn openai_messages_preserve_tool_call_id_and_assistant_tool_calls() {
        let msgs = vec![
            OllamaChatMessage {
                role: "assistant".to_string(),
                content: String::new(),
                thinking: None,
                tool_calls: Some(vec![OllamaToolCall {
                    id: Some("call_123".to_string()),
                    thought_signature: None,
                    function: OllamaToolFunctionCall {
                        name: "list_files".to_string(),
                        arguments: json!({ "subpath": "docs" }),
                    },
                }]),
                tool_name: None,
                tool_call_id: None,
                images: None,
            },
            OllamaChatMessage {
                role: "tool".to_string(),
                content: "[\"PLAN.md\"]".to_string(),
                thinking: None,
                tool_calls: None,
                tool_name: Some("list_files".to_string()),
                tool_call_id: Some("call_123".to_string()),
                images: None,
            },
        ];

        let mapped = build_openai_messages(&msgs);
        assert_eq!(mapped[0]["tool_calls"][0]["id"], "call_123");
        assert_eq!(mapped[1]["tool_call_id"], "call_123");
    }

    #[test]
    fn anthropic_and_gemini_tool_mappings_include_schemas_and_results() {
        let tool = OllamaToolDefinition {
            tool_type: "function".to_string(),
            function: OllamaToolFunctionDef {
                name: "web_search".to_string(),
                description: "Search the web".to_string(),
                parameters: json!({ "type": "object", "properties": { "query": { "type": "string" } } }),
            },
        };
        let msgs = vec![OllamaChatMessage {
            role: "tool".to_string(),
            content: "Sunny".to_string(),
            thinking: None,
            tool_calls: None,
            tool_name: Some("web_search".to_string()),
            tool_call_id: Some("toolu_1".to_string()),
            images: None,
        }];

        let anthropic_tools = build_anthropic_tools(std::slice::from_ref(&tool));
        assert_eq!(anthropic_tools[0]["name"], "web_search");
        assert!(anthropic_tools[0]["input_schema"].is_object());

        let anthropic_msgs = build_anthropic_messages(&msgs);
        assert_eq!(anthropic_msgs[0]["content"][0]["type"], "tool_result");
        assert_eq!(anthropic_msgs[0]["content"][0]["tool_use_id"], "toolu_1");

        let gemini_tools = build_gemini_tools(std::slice::from_ref(&tool));
        assert_eq!(gemini_tools[0]["functionDeclarations"][0]["name"], "web_search");

        let gemini_contents = build_gemini_contents(&msgs);
        assert_eq!(gemini_contents[0]["parts"][0]["functionResponse"]["name"], "web_search");

        let gemini_call_msgs = vec![OllamaChatMessage {
            role: "assistant".to_string(),
            content: String::new(),
            thinking: None,
            tool_calls: Some(vec![OllamaToolCall {
                id: None,
                thought_signature: Some("sig_abc123".to_string()),
                function: OllamaToolFunctionCall {
                    name: "get_studio_status".to_string(),
                    arguments: json!({}),
                },
            }]),
            tool_name: None,
            tool_call_id: None,
            images: None,
        }];
        let mapped_calls = build_gemini_contents(&gemini_call_msgs);
        assert_eq!(
            mapped_calls[0]["parts"][0]["thoughtSignature"],
            "sig_abc123"
        );
    }

    #[test]
    fn validate_url_rejects_remote_plaintext_http() {
        assert!(validate_and_normalize_url("http://192.168.1.50:11434").is_err());
        assert!(validate_and_normalize_url("http://localhost:11434/").is_ok());
        assert!(validate_and_normalize_url("https://api.example.com/v1").is_ok());
    }

    #[test]
    fn multimodal_image_mappings_match_openai_anthropic_and_gemini_specs() {
        use crate::ollama::ChatImagePart;

        let msgs = vec![
            OllamaChatMessage {
                role: "user".to_string(),
                content: "What is in this diagram?".to_string(),
                thinking: None,
                tool_calls: None,
                tool_name: None,
                tool_call_id: None,
                images: Some(vec![ChatImagePart {
                    mime_type: "image/png".to_string(),
                    data_base64: "iVBORw0KGgo=".to_string(),
                }]),
            },
            OllamaChatMessage {
                role: "user".to_string(),
                content: "plain follow-up".to_string(),
                thinking: None,
                tool_calls: None,
                tool_name: None,
                tool_call_id: None,
                images: None,
            },
        ];

        let openai = build_openai_messages(&msgs);
        assert_eq!(openai[0]["content"][0]["type"], "text");
        assert_eq!(
            openai[0]["content"][1]["image_url"]["url"],
            "data:image/png;base64,iVBORw0KGgo="
        );
        assert_eq!(openai[1]["content"], "plain follow-up");

        let anthropic = build_anthropic_messages(&msgs);
        assert_eq!(anthropic[0]["content"][0]["type"], "image");
        assert_eq!(anthropic[0]["content"][0]["source"]["media_type"], "image/png");
        assert_eq!(anthropic[0]["content"][0]["source"]["data"], "iVBORw0KGgo=");
        assert_eq!(anthropic[0]["content"][1]["text"], "What is in this diagram?");
        assert_eq!(anthropic[1]["content"], "plain follow-up");

        let gemini = build_gemini_contents(&msgs);
        assert_eq!(gemini[0]["parts"][0]["text"], "What is in this diagram?");
        assert_eq!(gemini[0]["parts"][1]["inlineData"]["mimeType"], "image/png");
        assert_eq!(gemini[0]["parts"][1]["inlineData"]["data"], "iVBORw0KGgo=");
        assert_eq!(gemini[1]["parts"][0]["text"], "plain follow-up");
    }
}
