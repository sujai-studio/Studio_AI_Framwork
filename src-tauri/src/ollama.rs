use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Notify;

use crate::audit::{extract_host_only, log_event, AuditEventInput};
use crate::memory::MemoryDb;

const DEFAULT_OLLAMA_URL: &str = "http://localhost:11434";

pub fn shared_http_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new())
    })
}

pub struct ActiveChats {
    tokens: Mutex<HashMap<String, Arc<Notify>>>,
}

impl Default for ActiveChats {
    fn default() -> Self {
        Self {
            tokens: Mutex::new(HashMap::new()),
        }
    }
}

impl ActiveChats {
    pub fn register(&self, request_id: &str) -> Arc<Notify> {
        let notify = Arc::new(Notify::new());
        if let Ok(mut guard) = self.tokens.lock() {
            guard.insert(request_id.to_string(), notify.clone());
        }
        notify
    }

    pub fn remove(&self, request_id: &str) {
        if let Ok(mut guard) = self.tokens.lock() {
            guard.remove(request_id);
        }
    }

    fn cancel(&self, request_id: &str) {
        if let Ok(guard) = self.tokens.lock() {
            if let Some(notify) = guard.get(request_id) {
                notify.notify_waiters();
            }
        }
    }
}

struct ActiveChatGuard<'a> {
    state: &'a ActiveChats,
    request_id: String,
}

impl Drop for ActiveChatGuard<'_> {
    fn drop(&mut self) {
        self.state.remove(&self.request_id);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OllamaModelDetails {
    pub format: Option<String>,
    pub family: Option<String>,
    pub parameter_size: Option<String>,
    pub quantization_level: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OllamaModel {
    pub name: String,
    pub model: Option<String>,
    pub modified_at: Option<String>,
    pub size: Option<u64>,
    pub digest: Option<String>,
    pub details: Option<OllamaModelDetails>,
}

#[derive(Debug, Deserialize)]
struct OllamaTagsResponse {
    models: Option<Vec<OllamaModel>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OllamaToolFunctionCall {
    pub name: String,
    pub arguments: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OllamaToolCall {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thought_signature: Option<String>,
    pub function: OllamaToolFunctionCall,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatImagePart {
    pub mime_type: String,
    pub data_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OllamaChatMessage {
    pub role: String,
    pub content: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thinking: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_calls: Option<Vec<OllamaToolCall>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub images: Option<Vec<ChatImagePart>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OllamaToolFunctionDef {
    pub name: String,
    pub description: String,
    pub parameters: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OllamaToolDefinition {
    #[serde(rename = "type")]
    pub tool_type: String,
    pub function: OllamaToolFunctionDef,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OllamaChatRequest {
    pub request_id: String,
    pub model: String,
    pub messages: Vec<OllamaChatMessage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tools: Option<Vec<OllamaToolDefinition>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stream: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub think: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keep_alive: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thread_id: Option<String>,
}

#[derive(Debug, Serialize)]
struct OllamaApiChatMessage<'a> {
    role: &'a str,
    content: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    thinking: &'a Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_calls: &'a Option<Vec<OllamaToolCall>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_name: &'a Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tool_call_id: &'a Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    images: Option<Vec<&'a str>>,
}

#[derive(Debug, Serialize)]
struct OllamaApiChatPayload<'a> {
    model: &'a str,
    messages: Vec<OllamaApiChatMessage<'a>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: &'a Option<Vec<OllamaToolDefinition>>,
    stream: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    think: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    keep_alive: &'a Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    options: &'a Option<Value>,
}

fn map_ollama_api_messages(messages: &[OllamaChatMessage]) -> Vec<OllamaApiChatMessage<'_>> {
    messages
        .iter()
        .map(|m| {
            let images = m.images.as_ref().and_then(|imgs| {
                if imgs.is_empty() {
                    None
                } else {
                    Some(imgs.iter().map(|i| i.data_base64.as_str()).collect())
                }
            });
            OllamaApiChatMessage {
                role: &m.role,
                content: &m.content,
                thinking: &m.thinking,
                tool_calls: &m.tool_calls,
                tool_name: &m.tool_name,
                tool_call_id: &m.tool_call_id,
                images,
            }
        })
        .collect()
}

#[derive(Debug, Deserialize)]
struct OllamaApiChatChunk {
    message: Option<OllamaChatMessage>,
    done: Option<bool>,
    done_reason: Option<String>,
    error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OllamaChatChunkEvent {
    pub request_id: String,
    pub delta: String,
    pub thinking_delta: String,
    pub tool_calls: Vec<OllamaToolCall>,
    pub done: bool,
    pub done_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OllamaChatResult {
    pub content: String,
    pub thinking: String,
    pub tool_calls: Vec<OllamaToolCall>,
    pub done_reason: Option<String>,
}

fn normalize_base_url(base_url: Option<String>) -> String {
    base_url
        .map(|u| u.trim().trim_end_matches('/').to_string())
        .filter(|u| !u.is_empty())
        .unwrap_or_else(|| DEFAULT_OLLAMA_URL.to_string())
}

fn format_connection_error(err: &reqwest::Error, url: &str) -> String {
    if err.is_connect() || err.is_timeout() {
        return format!("Ollama is not running at {url}. Start Ollama and try again.");
    }
    format!("Failed to communicate with Ollama at {url}: {err}")
}

#[tauri::command]
pub fn cancel_chat(
    active_chats: State<ActiveChats>,
    db: State<MemoryDb>,
    request_id: String,
) -> Result<(), String> {
    active_chats.cancel(&request_id);
    log_event(
        &db,
        AuditEventInput {
            category: "model".to_string(),
            event_type: "model.cancelled".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            summary: format!("Cancelled active model request"),
            ..Default::default()
        },
    );
    Ok(())
}

#[tauri::command]
pub async fn ollama_list_models(
    db: State<'_, MemoryDb>,
    base_url: Option<String>,
) -> Result<Vec<OllamaModel>, String> {
    let base = normalize_base_url(base_url);
    let url = format!("{base}/api/tags");
    let host = extract_host_only(&base);

    let client = shared_http_client();
    let response = client
        .get(&url)
        .send()
        .await
        .map_err(|err| {
            let msg = format_connection_error(&err, &base);
            log_event(
                &db,
                AuditEventInput {
                    category: "model".to_string(),
                    event_type: "model.list_models".to_string(),
                    actor: "automatic".to_string(),
                    status: "error".to_string(),
                    is_local: Some(true),
                    destination_host: host.clone(),
                    summary: "Failed to list Ollama models".to_string(),
                    error_code: Some(if err.is_timeout() { "TIMEOUT" } else { "CONNECT_ERROR" }.to_string()),
                    ..Default::default()
                },
            );
            msg
        })?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        log_event(
            &db,
            AuditEventInput {
                category: "model".to_string(),
                event_type: "model.list_models".to_string(),
                actor: "automatic".to_string(),
                status: "error".to_string(),
                is_local: Some(true),
                destination_host: host,
                summary: format!("Ollama /api/tags returned HTTP {status}"),
                error_code: Some(format!("HTTP_{}", status.as_u16())),
                ..Default::default()
            },
        );
        return Err(format!("Ollama returned HTTP {status}: {body}"));
    }

    let parsed: OllamaTagsResponse = response
        .json()
        .await
        .map_err(|err| format!("Invalid response from Ollama /api/tags: {err}"))?;

    let models = parsed.models.unwrap_or_default();
    log_event(
        &db,
        AuditEventInput {
            category: "model".to_string(),
            event_type: "model.list_models".to_string(),
            actor: "automatic".to_string(),
            status: "success".to_string(),
            is_local: Some(true),
            destination_host: host,
            summary: format!("Listed {} Ollama model(s)", models.len()),
            ..Default::default()
        },
    );
    Ok(models)
}

#[tauri::command]
pub async fn ollama_chat(
    app: AppHandle,
    active_chats: State<'_, ActiveChats>,
    db: State<'_, MemoryDb>,
    request: OllamaChatRequest,
    base_url: Option<String>,
) -> Result<OllamaChatResult, String> {
    let started = Instant::now();
    let notify = active_chats.register(&request.request_id);
    let _guard = ActiveChatGuard {
        state: &active_chats,
        request_id: request.request_id.clone(),
    };

    let base = normalize_base_url(base_url);
    let host = extract_host_only(&base);
    let url = format!("{base}/api/chat");
    let stream_enabled = request.stream.unwrap_or(true);

    let payload = OllamaApiChatPayload {
        model: &request.model,
        messages: map_ollama_api_messages(&request.messages),
        tools: &request.tools,
        stream: stream_enabled,
        think: request.think,
        keep_alive: &request.keep_alive,
        options: &request.options,
    };
    let bytes_sent = serde_json::to_vec(&payload).map(|v| v.len() as i64).unwrap_or(0);

    let client = shared_http_client();
    let response = tokio::select! {
        _ = notify.notified() => {
            log_event(&db, AuditEventInput {
                category: "model".to_string(),
                event_type: "model.request".to_string(),
                actor: "user_direct".to_string(),
                status: "denied".to_string(),
                thread_id: request.thread_id.clone(),
                model: Some(request.model.clone()),
                is_local: Some(true),
                destination_host: host.clone(),
                bytes_sent: Some(bytes_sent),
                duration_ms: Some(started.elapsed().as_millis() as i64),
                summary: format!("Cancelled request to {}", request.model),
                error_code: Some("CANCELLED".to_string()),
                ..Default::default()
            });
            return Err("Chat request cancelled.".to_string());
        }
        res = client.post(&url).json(&payload).send() => {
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
                        is_local: Some(true),
                        destination_host: host.clone(),
                        bytes_sent: Some(bytes_sent),
                        duration_ms: Some(started.elapsed().as_millis() as i64),
                        summary: format!("Failed connecting to {}", request.model),
                        error_code: Some(code.to_string()),
                        ..Default::default()
                    });
                    return Err(format_connection_error(&err, &base));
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
            is_local: Some(true),
            destination_host: host.clone(),
            bytes_sent: Some(bytes_sent),
            duration_ms: Some(started.elapsed().as_millis() as i64),
            summary: format!("{} returned HTTP {status}", request.model),
            error_code: Some(format!("HTTP_{}", status.as_u16())),
            ..Default::default()
        });
        return Err(format!("Ollama chat failed with HTTP {status}: {body}"));
    }

    if !stream_enabled {
        let chunk: OllamaApiChatChunk = tokio::select! {
            _ = notify.notified() => {
                return Err("Chat request cancelled.".to_string());
            }
            res = response.json() => {
                res.map_err(|err| format!("Invalid response from Ollama /api/chat: {err}"))?
            }
        };

        if let Some(err_msg) = chunk.error {
            return Err(format!("Ollama error: {err_msg}"));
        }

        let msg = chunk.message.unwrap_or(OllamaChatMessage {
            role: "assistant".to_string(),
            content: String::new(),
            thinking: None,
            tool_calls: None,
            tool_name: None,
            tool_call_id: None,
            images: None,
        });
        let thinking = msg.thinking.unwrap_or_default();
        let tool_calls = msg.tool_calls.unwrap_or_default();

        let event = OllamaChatChunkEvent {
            request_id: request.request_id.clone(),
            delta: msg.content.clone(),
            thinking_delta: thinking.clone(),
            tool_calls: tool_calls.clone(),
            done: true,
            done_reason: chunk.done_reason.clone(),
        };
        let _ = app.emit("ollama://chat-chunk", &event);

        return Ok(OllamaChatResult {
            content: msg.content,
            thinking,
            tool_calls,
            done_reason: chunk.done_reason,
        });
    }

    let mut full_content = String::new();
    let mut full_thinking = String::new();
    let mut all_tool_calls: Vec<OllamaToolCall> = Vec::new();
    let mut final_done_reason: Option<String> = None;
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
                    is_local: Some(true),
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

        let bytes = item.map_err(|err| format!("Stream read error from Ollama: {err}"))?;
        bytes_received += bytes.len() as i64;
        buffer.extend_from_slice(&bytes);

        while let Some(newline_idx) = buffer.iter().position(|&b| b == b'\n') {
            let line_bytes: Vec<u8> = buffer.drain(..=newline_idx).collect();
            let line = String::from_utf8_lossy(&line_bytes).trim().to_string();

            if line.is_empty() {
                continue;
            }

            let chunk: OllamaApiChatChunk = serde_json::from_str(&line)
                .map_err(|err| format!("Failed to parse Ollama stream chunk: {err}"))?;

            if let Some(err_msg) = chunk.error {
                return Err(format!("Ollama error: {err_msg}"));
            }

            let delta = chunk
                .message
                .as_ref()
                .map(|m| m.content.clone())
                .unwrap_or_default();
            let thinking_delta = chunk
                .message
                .as_ref()
                .and_then(|m| m.thinking.clone())
                .unwrap_or_default();
            let chunk_tools = chunk
                .message
                .and_then(|m| m.tool_calls)
                .unwrap_or_default();

            if !delta.is_empty() {
                full_content.push_str(&delta);
            }
            if !thinking_delta.is_empty() {
                full_thinking.push_str(&thinking_delta);
            }
            if !chunk_tools.is_empty() {
                all_tool_calls.extend(chunk_tools.iter().cloned());
            }

            let is_done = chunk.done.unwrap_or(false);
            if is_done {
                final_done_reason = chunk.done_reason.clone();
            }

            let event = OllamaChatChunkEvent {
                request_id: request.request_id.clone(),
                delta,
                thinking_delta,
                tool_calls: chunk_tools,
                done: is_done,
                done_reason: chunk.done_reason,
            };
            let _ = app.emit("ollama://chat-chunk", &event);
        }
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
            is_local: Some(true),
            destination_host: host,
            bytes_sent: Some(bytes_sent),
            bytes_received: Some(bytes_received),
            duration_ms: Some(started.elapsed().as_millis() as i64),
            summary: format!("Completed local request to {}", request.model),
            ..Default::default()
        },
    );

    Ok(OllamaChatResult {
        content: full_content,
        thinking: full_thinking,
        tool_calls: all_tool_calls,
        done_reason: final_done_reason,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ollama_payload_maps_images_as_raw_base64_and_omits_when_empty() {
        let msgs = vec![
            OllamaChatMessage {
                role: "user".to_string(),
                content: "text only".to_string(),
                thinking: None,
                tool_calls: None,
                tool_name: None,
                tool_call_id: None,
                images: None,
            },
            OllamaChatMessage {
                role: "user".to_string(),
                content: "describe this".to_string(),
                thinking: None,
                tool_calls: None,
                tool_name: None,
                tool_call_id: None,
                images: Some(vec![ChatImagePart {
                    mime_type: "image/png".to_string(),
                    data_base64: "iVBORw0KGgo=".to_string(),
                }]),
            },
        ];

        let mapped = map_ollama_api_messages(&msgs);
        let json_val = serde_json::to_value(&mapped).expect("serialize ollama msgs");
        assert!(json_val[0].get("images").is_none());
        assert_eq!(json_val[1]["images"][0], "iVBORw0KGgo=");
    }
}
