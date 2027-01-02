use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::net::{IpAddr, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Manager, State};
use tokio::sync::{Mutex as AsyncMutex, Notify};
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::Message;

use crate::audit::{extract_host_only, log_event, AuditEventInput};
use crate::memory::MemoryDb;

const CDP_TIMEOUT: Duration = Duration::from_secs(15);
const MAX_TEXT_CHARS: usize = 6_000;
const MAX_ELEMENTS: usize = 40;
const MAX_DOWNLOAD_BYTES: usize = 25 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserElement {
    pub id: String,
    pub tag: String,
    pub role: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub href: Option<String>,
    pub sensitive: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserTabInfo {
    pub id: String,
    pub title: String,
    pub url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserCookieInfo {
    pub name: String,
    pub domain: String,
    pub path: String,
    pub secure: bool,
    pub http_only: bool,
    pub same_site: String,
    pub expires_ms: Option<i64>,
    pub session: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserCookiesResult {
    pub cookies: Vec<BrowserCookieInfo>,
    pub profile_exists: bool,
    pub browser_running: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserPageResult {
    pub action: String,
    pub url: String,
    pub title: String,
    pub text_excerpt: String,
    pub elements: Vec<BrowserElement>,
    pub tabs: Vec<BrowserTabInfo>,
    pub tab_id: String,
    pub snapshot_id: String,
    pub has_sensitive_form: bool,
    pub action_verified: bool,
    pub message: String,
}

struct BrowserSession {
    child: Child,
    port: u16,
    active_target_id: String,
    active_ws_url: String,
    snapshot_counter: u64,
    last_url: String,
    last_snapshot_id: String,
    element_selectors: HashMap<String, String>,
    element_sensitive: HashMap<String, bool>,
}

impl Drop for BrowserSession {
    fn drop(&mut self) {
        let _ = self.child.kill();
    }
}

pub struct BrowserState {
    profile_dir: Mutex<Option<PathBuf>>,
    session: AsyncMutex<Option<BrowserSession>>,
    cancel_notify: Arc<Notify>,
}

impl Default for BrowserState {
    fn default() -> Self {
        Self {
            profile_dir: Mutex::new(None),
            session: AsyncMutex::new(None),
            cancel_notify: Arc::new(Notify::new()),
        }
    }
}

impl BrowserState {
    pub fn init_from_data_dir(&self, data_dir: &Path) {
        if let Ok(mut guard) = self.profile_dir.lock() {
            *guard = Some(data_dir.join("browser-profile"));
        }
    }

    fn get_profile_dir(&self) -> Result<PathBuf, String> {
        let guard = self
            .profile_dir
            .lock()
            .map_err(|_| "Browser state lock poisoned".to_string())?;
        Ok(guard
            .clone()
            .unwrap_or_else(|| std::env::temp_dir().join("studio-ai-browser-profile")))
    }
}

fn is_blocked_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_multicast()
                || v4.is_broadcast()
                || v4.is_unspecified()
                || (v4.octets()[0] == 100 && (v4.octets()[1] & 0b1100_0000) == 64)
        }
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || ((v6.segments()[0] & 0xfe00) == 0xfc00) // unique local fc00::/7
                || ((v6.segments()[0] & 0xffc0) == 0xfe80) // link-local fe80::/10
        }
    }
}

pub fn validate_public_http_url(raw: &str, allow_local_test: bool) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("URL cannot be empty.".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("URL contains invalid whitespace or control characters.".to_string());
    }

    let parsed =
        reqwest::Url::parse(trimmed).map_err(|err| format!("Invalid URL: {err}"))?;

    match parsed.scheme() {
        "http" | "https" => {}
        other => {
            return Err(format!(
                "Blocked URL scheme \"{other}://\". Only http:// and https:// are allowed."
            ));
        }
    }

    let host = parsed
        .host_str()
        .ok_or_else(|| "URL must include a host name.".to_string())?;

    if !allow_local_test {
        let lower_host = host.to_ascii_lowercase();
        if lower_host == "localhost"
            || lower_host.ends_with(".localhost")
            || lower_host.ends_with(".local")
        {
            return Err(format!(
                "Blocked local address \"{host}\". The browser agent cannot access local or private network addresses."
            ));
        }

        if let Ok(ip) = host.trim_matches(['[', ']']).parse::<IpAddr>() {
            if is_blocked_ip(ip) {
                return Err(format!(
                    "Blocked private or local IP address \"{ip}\"."
                ));
            }
        } else {
            let port = parsed.port_or_known_default().unwrap_or(80);
            if let Ok(addrs) = (host, port).to_socket_addrs() {
                for addr in addrs {
                    if is_blocked_ip(addr.ip()) {
                        return Err(format!(
                            "Blocked address \"{host}\" resolving to private/local IP \"{}\".",
                            addr.ip()
                        ));
                    }
                }
            }
        }
    }

    Ok(parsed.to_string())
}

fn detect_browser_binary() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        let candidates = [
            ("PROGRAMFILES", &["Google", "Chrome", "Application", "chrome.exe"][..]),
            ("PROGRAMFILES(X86)", &["Google", "Chrome", "Application", "chrome.exe"][..]),
            ("LOCALAPPDATA", &["Google", "Chrome", "Application", "chrome.exe"][..]),
            ("PROGRAMFILES(X86)", &["Microsoft", "Edge", "Application", "msedge.exe"][..]),
            ("PROGRAMFILES", &["Microsoft", "Edge", "Application", "msedge.exe"][..]),
        ];
        for (env_var, segments) in candidates {
            if let Ok(base) = std::env::var(env_var) {
                let mut path = PathBuf::from(base);
                for seg in segments {
                    path.push(seg);
                }
                if path.is_file() {
                    return Some(path);
                }
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        for candidate in [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ] {
            let path = PathBuf::from(candidate);
            if path.is_file() {
                return Some(path);
            }
        }
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for candidate in [
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/usr/bin/chromium",
            "/usr/bin/microsoft-edge",
        ] {
            let path = PathBuf::from(candidate);
            if path.is_file() {
                return Some(path);
            }
        }
    }

    None
}

fn sanitize_filename(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches(['.', '_']);
    if trimmed.is_empty() {
        "download.bin".to_string()
    } else {
        trimmed.chars().take(80).collect()
    }
}

async fn fetch_cdp_tabs(port: u16) -> Result<Vec<BrowserTabInfo>, String> {
    let url = format!("http://127.0.0.1:{port}/json/list");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|e| format!("Failed to create CDP HTTP client: {e}"))?;
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Browser is closed or unreachable: {e}"))?;
    let list: Vec<Value> = res
        .json()
        .await
        .map_err(|e| format!("Invalid CDP tab list response: {e}"))?;

    let tabs = list
        .into_iter()
        .filter(|item| item.get("type").and_then(|v| v.as_str()) == Some("page"))
        .filter_map(|item| {
            let id = item.get("id")?.as_str()?.to_string();
            let title = item
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let url = item
                .get("url")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            Some(BrowserTabInfo { id, title, url })
        })
        .collect();
    Ok(tabs)
}

async fn find_tab_ws_url(port: u16, target_id: Option<&str>) -> Result<(String, String), String> {
    let url = format!("http://127.0.0.1:{port}/json/list");
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|e| format!("Failed to create CDP HTTP client: {e}"))?;
    let res = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Browser is closed or unreachable: {e}"))?;
    let list: Vec<Value> = res
        .json()
        .await
        .map_err(|e| format!("Invalid CDP tab list response: {e}"))?;

    let chosen = if let Some(tid) = target_id {
        list.iter()
            .find(|item| item.get("id").and_then(|v| v.as_str()) == Some(tid))
            .cloned()
    } else {
        list.iter()
            .find(|item| item.get("type").and_then(|v| v.as_str()) == Some("page"))
            .cloned()
    };

    let tab = chosen.ok_or_else(|| "No active browser tab found. The browser may have been closed.".to_string())?;
    let id = tab
        .get("id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Tab missing id.".to_string())?
        .to_string();
    let ws_url = tab
        .get("webSocketDebuggerUrl")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "Tab missing WebSocket debugger URL.".to_string())?
        .to_string();
    Ok((id, ws_url))
}

async fn cdp_send(
    ws_url: &str,
    method: &str,
    params: Value,
    cancel: &Arc<Notify>,
) -> Result<Value, String> {
    let fut = async {
        let (mut ws, _) = connect_async(ws_url)
            .await
            .map_err(|e| format!("Failed to connect to browser DevTools: {e}"))?;
        let req_id = 1u64;
        let payload = json!({
            "id": req_id,
            "method": method,
            "params": params,
        });
        ws.send(Message::Text(payload.to_string()))
            .await
            .map_err(|e| format!("Failed to send CDP command: {e}"))?;

        while let Some(msg) = ws.next().await {
            let msg = msg.map_err(|e| format!("CDP socket error: {e}"))?;
            if let Message::Text(text) = msg {
                if let Ok(val) = serde_json::from_str::<Value>(&text) {
                    if val.get("id").and_then(|v| v.as_u64()) == Some(req_id) {
                        let _ = ws.close(None).await;
                        if let Some(err) = val.get("error") {
                            let msg = err
                                .get("message")
                                .and_then(|v| v.as_str())
                                .unwrap_or("Unknown CDP error");
                            return Err(format!("Browser command failed: {msg}"));
                        }
                        return Ok(val.get("result").cloned().unwrap_or(Value::Null));
                    }
                }
            }
        }
        Err("Browser connection closed before response.".to_string())
    };

    tokio::select! {
        _ = cancel.notified() => Err("Browser action cancelled.".to_string()),
        res = tokio::time::timeout(CDP_TIMEOUT, fut) => {
            res.map_err(|_| "Browser action timed out after 15 seconds.".to_string())?
        }
    }
}

async fn cdp_eval(ws_url: &str, expression: &str, cancel: &Arc<Notify>) -> Result<Value, String> {
    let res = cdp_send(
        ws_url,
        "Runtime.evaluate",
        json!({
            "expression": expression,
            "returnByValue": true,
            "awaitPromise": true,
        }),
        cancel,
    )
    .await?;

    if let Some(exc) = res.get("exceptionDetails") {
        let text = exc
            .get("text")
            .and_then(|v| v.as_str())
            .unwrap_or("JavaScript evaluation error");
        return Err(format!("Browser script error: {text}"));
    }

    Ok(res
        .pointer("/result/value")
        .cloned()
        .unwrap_or(Value::Null))
}

async fn ensure_session(state: &BrowserState) -> Result<(), String> {
    let mut guard = state.session.lock().await;
    if let Some(existing) = guard.as_mut() {
        if existing.child.try_wait().ok().flatten().is_none() {
            if let Ok((tid, ws)) = find_tab_ws_url(existing.port, Some(&existing.active_target_id)).await
            {
                existing.active_target_id = tid;
                existing.active_ws_url = ws;
                return Ok(());
            }
            if let Ok((tid, ws)) = find_tab_ws_url(existing.port, None).await {
                existing.active_target_id = tid;
                existing.active_ws_url = ws;
                return Ok(());
            }
        }
        *guard = None;
    }

    let browser_bin = detect_browser_binary().ok_or_else(|| {
        "Neither Google Chrome nor Microsoft Edge was found on this device.".to_string()
    })?;
    let profile_dir = state.get_profile_dir()?;
    fs::create_dir_all(&profile_dir)
        .map_err(|e| format!("Failed to create browser profile directory: {e}"))?;

    let port_file = profile_dir.join("DevToolsActivePort");
    let _ = fs::remove_file(&port_file);

    let child = std::process::Command::new(&browser_bin)
        .arg("--remote-debugging-port=0")
        .arg(format!("--user-data-dir={}", profile_dir.to_string_lossy()))
        .arg("--no-first-run")
        .arg("--no-default-browser-check")
        .arg("about:blank")
        .spawn()
        .map_err(|e| format!("Failed to launch browser: {e}"))?;

    let mut port: Option<u16> = None;
    for _ in 0..40 {
        if let Ok(contents) = fs::read_to_string(&port_file) {
            if let Some(first_line) = contents.lines().next() {
                if let Ok(parsed_port) = first_line.trim().parse::<u16>() {
                    port = Some(parsed_port);
                    break;
                }
            }
        }
        tokio::time::sleep(Duration::from_millis(150)).await;
    }

    let Some(port) = port else {
        return Err("Browser launched but DevTools port did not become ready in time.".to_string());
    };

    let (target_id, ws_url) = find_tab_ws_url(port, None).await?;

    *guard = Some(BrowserSession {
        child,
        port,
        active_target_id: target_id,
        active_ws_url: ws_url,
        snapshot_counter: 0,
        last_url: String::new(),
        last_snapshot_id: String::new(),
        element_selectors: HashMap::new(),
        element_sensitive: HashMap::new(),
    });
    Ok(())
}

fn check_stale_approval(
    session: &BrowserSession,
    expected_url: Option<&str>,
    expected_snapshot_id: Option<&str>,
) -> Result<(), String> {
    if let Some(exp_url) = expected_url {
        if !exp_url.is_empty() && !session.last_url.is_empty() && session.last_url != exp_url {
            return Err(format!(
                "STALE_TARGET: Page URL changed from \"{exp_url}\" to \"{}\" after approval. Please re-approve.",
                session.last_url
            ));
        }
    }
    if let Some(exp_snap) = expected_snapshot_id {
        if !exp_snap.is_empty()
            && !session.last_snapshot_id.is_empty()
            && session.last_snapshot_id != exp_snap
        {
            return Err(
                "STALE_TARGET: Page content changed after approval. Please re-approve.".to_string(),
            );
        }
    }
    Ok(())
}

const SNAPSHOT_JS: &str = r#"(() => {
  const sensitiveNodes = document.querySelectorAll(
    'input[type="password"], input[autocomplete*="cc-"], input[name*="card" i], input[name*="cvv" i], iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], .g-recaptcha, .h-captcha'
  );
  const text = (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 6000);
  const candidates = Array.from(document.querySelectorAll('a[href], button, input, select, textarea, [role="button"], [role="link"]'));
  const elements = [];
  let idx = 1;
  for (const el of candidates) {
    if (idx > 40) break;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    const tag = el.tagName.toLowerCase();
    const inputType = tag === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : null;
    const auto = (el.getAttribute('autocomplete') || '').toLowerCase();
    const nameAttr = (el.getAttribute('name') || '').toLowerCase();
    const sensitive = inputType === 'password' || auto.includes('cc-') || /card|cvv|password|otp/.test(nameAttr);
    const idAttr = el.id ? '#' + CSS.escape(el.id) : null;
    const elId = 'el_' + idx;
    el.setAttribute('data-studio-el', elId);
    const selector = idAttr || ('[data-studio-el="' + elId + '"]');
    const label = (
      el.getAttribute('aria-label') ||
      el.innerText ||
      el.getAttribute('placeholder') ||
      el.getAttribute('title') ||
      el.getAttribute('name') ||
      tag
    ).replace(/\s+/g, ' ').trim().slice(0, 100);
    const role = el.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'button' ? 'button' : tag);
    const href = tag === 'a' ? (el.href || null) : null;
    elements.push({ id: elId, selector, tag, role, label, inputType, href, sensitive });
    idx += 1;
  }
  return {
    url: location.href,
    title: document.title || '',
    textExcerpt: text,
    hasSensitiveForm: sensitiveNodes.length > 0,
    elements
  };
})()"#;

async fn capture_page_snapshot(
    session: &mut BrowserSession,
    action: &str,
    cancel: &Arc<Notify>,
    verify_public: bool,
    message: String,
) -> Result<BrowserPageResult, String> {
    let raw = cdp_eval(&session.active_ws_url, SNAPSHOT_JS, cancel).await?;
    let url = raw
        .get("url")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();

    if verify_public && url != "about:blank" && !url.is_empty() {
        if let Err(err) = validate_public_http_url(&url, cfg!(test)) {
            let _ = cdp_send(
                &session.active_ws_url,
                "Page.navigate",
                json!({ "url": "about:blank" }),
                cancel,
            )
            .await;
            session.last_url = "about:blank".to_string();
            return Err(format!("Redirect blocked: {err}"));
        }
    }

    let title = raw
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let text_excerpt = raw
        .get("textExcerpt")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .chars()
        .take(MAX_TEXT_CHARS)
        .collect::<String>();
    let has_sensitive_form = raw
        .get("hasSensitiveForm")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    session.element_selectors.clear();
    session.element_sensitive.clear();
    let mut elements = Vec::new();
    if let Some(arr) = raw.get("elements").and_then(|v| v.as_array()) {
        for item in arr.iter().take(MAX_ELEMENTS) {
            let id = item.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let selector = item
                .get("selector")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let sensitive = item
                .get("sensitive")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if !id.is_empty() && !selector.is_empty() {
                session.element_selectors.insert(id.clone(), selector);
                session.element_sensitive.insert(id.clone(), sensitive);
            }
            elements.push(BrowserElement {
                id,
                tag: item.get("tag").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                role: item.get("role").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                label: item.get("label").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                input_type: item
                    .get("inputType")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string()),
                href: item
                    .get("href")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string()),
                sensitive,
            });
        }
    }

    session.snapshot_counter += 1;
    let snapshot_id = format!("snap_{}", session.snapshot_counter);
    session.last_url = url.clone();
    session.last_snapshot_id = snapshot_id.clone();

    let tabs = fetch_cdp_tabs(session.port).await.unwrap_or_default();

    Ok(BrowserPageResult {
        action: action.to_string(),
        url,
        title,
        text_excerpt,
        elements,
        tabs,
        tab_id: session.active_target_id.clone(),
        snapshot_id,
        has_sensitive_form,
        action_verified: true,
        message,
    })
}

#[tauri::command]
pub fn browser_check_available() -> bool {
    detect_browser_binary().is_some()
}

#[tauri::command]
pub fn browser_stop(state: State<'_, BrowserState>) {
    state.cancel_notify.notify_waiters();
}

#[tauri::command]
pub async fn browser_open(
    state: State<'_, BrowserState>,
    db: State<'_, MemoryDb>,
    url: String,
    expected_url: Option<String>,
    expected_snapshot_id: Option<String>,
) -> Result<BrowserPageResult, String> {
    let validated = match validate_public_http_url(&url, cfg!(test)) {
        Ok(u) => u,
        Err(err) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "browser".to_string(),
                    event_type: "browser.blocked".to_string(),
                    actor: "policy_blocked".to_string(),
                    status: "blocked".to_string(),
                    destination_host: extract_host_only(&url),
                    summary: format!("Blocked browser_open: {err}"),
                    error_code: Some("SSRF_BLOCKED".to_string()),
                    ..Default::default()
                },
            );
            return Err(err);
        }
    };
    ensure_session(&state).await?;
    let mut guard = state.session.lock().await;
    let session = guard.as_mut().ok_or_else(|| "Browser session unavailable.".to_string())?;
    check_stale_approval(
        session,
        expected_url.as_deref(),
        expected_snapshot_id.as_deref(),
    )?;

    cdp_send(
        &session.active_ws_url,
        "Page.navigate",
        json!({ "url": validated }),
        &state.cancel_notify,
    )
    .await?;
    tokio::time::sleep(Duration::from_millis(800)).await;

    let res = capture_page_snapshot(
        session,
        "browser_open",
        &state.cancel_notify,
        true,
        format!("Opened {validated}."),
    )
    .await;
    let host = extract_host_only(&validated);
    log_event(
        &db,
        AuditEventInput {
            category: "browser".to_string(),
            event_type: if res.is_ok() { "browser.action" } else { "browser.blocked" }.to_string(),
            actor: if res.is_ok() { "user_approved" } else { "policy_blocked" }.to_string(),
            status: if res.is_ok() { "success" } else { "blocked" }.to_string(),
            destination_host: host.clone(),
            summary: format!("browser_open {}", host.as_deref().unwrap_or("page")),
            error_code: res.as_ref().err().map(|_| "REDIRECT_BLOCKED".to_string()),
            ..Default::default()
        },
    );
    res
}

#[tauri::command]
pub async fn browser_search(
    state: State<'_, BrowserState>,
    db: State<'_, MemoryDb>,
    query: String,
) -> Result<BrowserPageResult, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("Search query cannot be empty.".to_string());
    }
    let mut search_url = reqwest::Url::parse("https://html.duckduckgo.com/html/")
        .map_err(|e| format!("Failed to build search URL: {e}"))?;
    search_url.query_pairs_mut().append_pair("q", trimmed);
    let url_str = search_url.to_string();

    ensure_session(&state).await?;
    let mut guard = state.session.lock().await;
    let session = guard.as_mut().ok_or_else(|| "Browser session unavailable.".to_string())?;

    cdp_send(
        &session.active_ws_url,
        "Page.navigate",
        json!({ "url": url_str }),
        &state.cancel_notify,
    )
    .await?;
    tokio::time::sleep(Duration::from_millis(900)).await;

    let res = capture_page_snapshot(
        session,
        "browser_search",
        &state.cancel_notify,
        true,
        format!("Searched web for \"{trimmed}\"."),
    )
    .await;
    log_event(
        &db,
        AuditEventInput {
            category: "browser".to_string(),
            event_type: if res.is_ok() { "browser.action" } else { "browser.blocked" }.to_string(),
            actor: if res.is_ok() { "user_approved" } else { "policy_blocked" }.to_string(),
            status: if res.is_ok() { "success" } else { "error" }.to_string(),
            destination_host: Some("html.duckduckgo.com".to_string()),
            summary: "browser_search on html.duckduckgo.com".to_string(),
            ..Default::default()
        },
    );
    res
}

#[tauri::command]
pub async fn browser_read_page(
    state: State<'_, BrowserState>,
    expected_url: Option<String>,
    expected_snapshot_id: Option<String>,
) -> Result<BrowserPageResult, String> {
    ensure_session(&state).await?;
    let mut guard = state.session.lock().await;
    let session = guard.as_mut().ok_or_else(|| "Browser session unavailable.".to_string())?;
    check_stale_approval(
        session,
        expected_url.as_deref(),
        expected_snapshot_id.as_deref(),
    )?;

    capture_page_snapshot(
        session,
        "browser_read_page",
        &state.cancel_notify,
        true,
        "Read current page content.".to_string(),
    )
    .await
}

#[tauri::command]
pub async fn browser_list_elements(
    state: State<'_, BrowserState>,
    expected_url: Option<String>,
    expected_snapshot_id: Option<String>,
) -> Result<BrowserPageResult, String> {
    ensure_session(&state).await?;
    let mut guard = state.session.lock().await;
    let session = guard.as_mut().ok_or_else(|| "Browser session unavailable.".to_string())?;
    check_stale_approval(
        session,
        expected_url.as_deref(),
        expected_snapshot_id.as_deref(),
    )?;

    capture_page_snapshot(
        session,
        "browser_list_elements",
        &state.cancel_notify,
        true,
        "Listed interactive links and fields.".to_string(),
    )
    .await
}

#[tauri::command]
pub async fn browser_click(
    state: State<'_, BrowserState>,
    element_id: String,
    expected_url: Option<String>,
    expected_snapshot_id: Option<String>,
) -> Result<BrowserPageResult, String> {
    ensure_session(&state).await?;
    let mut guard = state.session.lock().await;
    let session = guard.as_mut().ok_or_else(|| "Browser session unavailable.".to_string())?;
    check_stale_approval(
        session,
        expected_url.as_deref(),
        expected_snapshot_id.as_deref(),
    )?;

    let selector = session
        .element_selectors
        .get(&element_id)
        .cloned()
        .ok_or_else(|| {
            format!("STALE_TARGET: Element \"{element_id}\" is no longer on the current snapshot.")
        })?;
    let sel_json = serde_json::to_string(&selector).unwrap_or_else(|_| "\"\"".to_string());
    let js = format!(
        "(() => {{ const el = document.querySelector({sel_json}); if (!el) return false; el.click(); return true; }})()"
    );
    let clicked = cdp_eval(&session.active_ws_url, &js, &state.cancel_notify)
        .await?
        .as_bool()
        .unwrap_or(false);
    if !clicked {
        return Err(format!("STALE_TARGET: Element \"{element_id}\" could not be found to click."));
    }
    tokio::time::sleep(Duration::from_millis(600)).await;

    capture_page_snapshot(
        session,
        "browser_click",
        &state.cancel_notify,
        true,
        format!("Clicked \"{element_id}\"."),
    )
    .await
}

#[tauri::command]
pub async fn browser_type(
    state: State<'_, BrowserState>,
    db: State<'_, MemoryDb>,
    element_id: String,
    text: String,
    expected_url: Option<String>,
    expected_snapshot_id: Option<String>,
) -> Result<BrowserPageResult, String> {
    ensure_session(&state).await?;
    let mut guard = state.session.lock().await;
    let session = guard.as_mut().ok_or_else(|| "Browser session unavailable.".to_string())?;
    check_stale_approval(
        session,
        expected_url.as_deref(),
        expected_snapshot_id.as_deref(),
    )?;

    if session.element_sensitive.get(&element_id).copied().unwrap_or(false) {
        log_event(
            &db,
            AuditEventInput {
                category: "browser".to_string(),
                event_type: "browser.blocked".to_string(),
                actor: "policy_blocked".to_string(),
                status: "blocked".to_string(),
                destination_host: extract_host_only(&session.last_url),
                summary: "Blocked typing into sensitive field (password/payment/OTP)".to_string(),
                error_code: Some("SENSITIVE_FORM".to_string()),
                ..Default::default()
            },
        );
        return Err(
            "Sensitive field detected (password, payment, or OTP). Please type it directly in the browser window."
                .to_string(),
        );
    }

    let selector = session
        .element_selectors
        .get(&element_id)
        .cloned()
        .ok_or_else(|| {
            format!("STALE_TARGET: Element \"{element_id}\" is no longer on the current snapshot.")
        })?;
    let sel_json = serde_json::to_string(&selector).unwrap_or_else(|_| "\"\"".to_string());
    let val_json = serde_json::to_string(&text).unwrap_or_else(|_| "\"\"".to_string());
    let js = format!(
        "(() => {{ const el = document.querySelector({sel_json}); if (!el) return 'missing'; if (el.type === 'password') return 'sensitive'; el.focus(); el.value = {val_json}; el.dispatchEvent(new Event('input', {{ bubbles: true }})); el.dispatchEvent(new Event('change', {{ bubbles: true }})); return 'ok'; }})()"
    );
    let outcome = cdp_eval(&session.active_ws_url, &js, &state.cancel_notify)
        .await?
        .as_str()
        .unwrap_or("missing")
        .to_string();

    if outcome == "sensitive" {
        log_event(
            &db,
            AuditEventInput {
                category: "browser".to_string(),
                event_type: "browser.blocked".to_string(),
                actor: "policy_blocked".to_string(),
                status: "blocked".to_string(),
                destination_host: extract_host_only(&session.last_url),
                summary: "Blocked typing into password field".to_string(),
                error_code: Some("SENSITIVE_FORM".to_string()),
                ..Default::default()
            },
        );
        return Err(
            "Password field detected. Please enter passwords directly in the browser window."
                .to_string(),
        );
    }
    if outcome != "ok" {
        return Err(format!("STALE_TARGET: Element \"{element_id}\" was not found."));
    }

    log_event(
        &db,
        AuditEventInput {
            category: "browser".to_string(),
            event_type: "browser.action".to_string(),
            actor: "user_approved".to_string(),
            status: "success".to_string(),
            destination_host: extract_host_only(&session.last_url),
            summary: format!("browser_type into \"{element_id}\" (text not logged)"),
            ..Default::default()
        },
    );

    capture_page_snapshot(
        session,
        "browser_type",
        &state.cancel_notify,
        true,
        format!("Typed into \"{element_id}\"."),
    )
    .await
}

#[tauri::command]
pub async fn browser_select(
    state: State<'_, BrowserState>,
    element_id: String,
    value: String,
    expected_url: Option<String>,
    expected_snapshot_id: Option<String>,
) -> Result<BrowserPageResult, String> {
    ensure_session(&state).await?;
    let mut guard = state.session.lock().await;
    let session = guard.as_mut().ok_or_else(|| "Browser session unavailable.".to_string())?;
    check_stale_approval(
        session,
        expected_url.as_deref(),
        expected_snapshot_id.as_deref(),
    )?;

    let selector = session
        .element_selectors
        .get(&element_id)
        .cloned()
        .ok_or_else(|| format!("STALE_TARGET: Element \"{element_id}\" not found."))?;
    let sel_json = serde_json::to_string(&selector).unwrap_or_else(|_| "\"\"".to_string());
    let val_json = serde_json::to_string(&value).unwrap_or_else(|_| "\"\"".to_string());
    let js = format!(
        "(() => {{ const el = document.querySelector({sel_json}); if (!el) return false; el.value = {val_json}; el.dispatchEvent(new Event('change', {{ bubbles: true }})); return true; }})()"
    );
    let ok = cdp_eval(&session.active_ws_url, &js, &state.cancel_notify)
        .await?
        .as_bool()
        .unwrap_or(false);
    if !ok {
        return Err(format!("STALE_TARGET: Could not select option on \"{element_id}\"."));
    }

    capture_page_snapshot(
        session,
        "browser_select",
        &state.cancel_notify,
        true,
        format!("Selected \"{value}\" on \"{element_id}\"."),
    )
    .await
}

#[tauri::command]
pub async fn browser_scroll(
    state: State<'_, BrowserState>,
    direction: String,
    amount: Option<i64>,
    expected_url: Option<String>,
    expected_snapshot_id: Option<String>,
) -> Result<BrowserPageResult, String> {
    ensure_session(&state).await?;
    let mut guard = state.session.lock().await;
    let session = guard.as_mut().ok_or_else(|| "Browser session unavailable.".to_string())?;
    check_stale_approval(
        session,
        expected_url.as_deref(),
        expected_snapshot_id.as_deref(),
    )?;

    let px = amount.unwrap_or(600).clamp(100, 2400);
    let delta_y = if direction.eq_ignore_ascii_case("up") {
        -px
    } else {
        px
    };
    let js = format!("window.scrollBy(0, {delta_y}); true");
    let _ = cdp_eval(&session.active_ws_url, &js, &state.cancel_notify).await?;
    tokio::time::sleep(Duration::from_millis(250)).await;

    capture_page_snapshot(
        session,
        "browser_scroll",
        &state.cancel_notify,
        true,
        format!("Scrolled {direction} by {px}px."),
    )
    .await
}

#[tauri::command]
pub async fn browser_back(
    state: State<'_, BrowserState>,
    expected_url: Option<String>,
    expected_snapshot_id: Option<String>,
) -> Result<BrowserPageResult, String> {
    ensure_session(&state).await?;
    let mut guard = state.session.lock().await;
    let session = guard.as_mut().ok_or_else(|| "Browser session unavailable.".to_string())?;
    check_stale_approval(
        session,
        expected_url.as_deref(),
        expected_snapshot_id.as_deref(),
    )?;

    let _ = cdp_eval(&session.active_ws_url, "history.back(); true", &state.cancel_notify).await?;
    tokio::time::sleep(Duration::from_millis(600)).await;

    capture_page_snapshot(
        session,
        "browser_back",
        &state.cancel_notify,
        true,
        "Navigated back.".to_string(),
    )
    .await
}

#[tauri::command]
pub async fn browser_switch_tab(
    state: State<'_, BrowserState>,
    tab_id: String,
) -> Result<BrowserPageResult, String> {
    ensure_session(&state).await?;
    let mut guard = state.session.lock().await;
    let session = guard.as_mut().ok_or_else(|| "Browser session unavailable.".to_string())?;
    let (tid, ws_url) = find_tab_ws_url(session.port, Some(&tab_id)).await?;
    session.active_target_id = tid;
    session.active_ws_url = ws_url;

    capture_page_snapshot(
        session,
        "browser_switch_tab",
        &state.cancel_notify,
        true,
        format!("Switched to tab \"{tab_id}\"."),
    )
    .await
}

#[tauri::command]
pub async fn browser_extract_data(
    state: State<'_, BrowserState>,
    selector: Option<String>,
    expected_url: Option<String>,
    expected_snapshot_id: Option<String>,
) -> Result<BrowserPageResult, String> {
    ensure_session(&state).await?;
    let mut guard = state.session.lock().await;
    let session = guard.as_mut().ok_or_else(|| "Browser session unavailable.".to_string())?;
    check_stale_approval(
        session,
        expected_url.as_deref(),
        expected_snapshot_id.as_deref(),
    )?;

    let mut page = capture_page_snapshot(
        session,
        "browser_extract_data",
        &state.cancel_notify,
        true,
        "Extracted page data.".to_string(),
    )
    .await?;

    if let Some(sel) = selector {
        let trimmed = sel.trim();
        if !trimmed.is_empty() {
            let sel_json = serde_json::to_string(trimmed).unwrap_or_else(|_| "\"\"".to_string());
            let js = format!(
                "Array.from(document.querySelectorAll({sel_json})).slice(0, 30).map(e => (e.innerText || '').trim()).filter(Boolean).join('\\n')"
            );
            let extracted = cdp_eval(&session.active_ws_url, &js, &state.cancel_notify)
                .await?
                .as_str()
                .unwrap_or("")
                .chars()
                .take(MAX_TEXT_CHARS)
                .collect::<String>();
            if !extracted.is_empty() {
                page.text_excerpt = extracted;
            }
        }
    }

    Ok(page)
}

#[tauri::command]
pub async fn browser_submit(
    state: State<'_, BrowserState>,
    db: State<'_, MemoryDb>,
    element_id: Option<String>,
    expected_url: Option<String>,
    expected_snapshot_id: Option<String>,
) -> Result<BrowserPageResult, String> {
    ensure_session(&state).await?;
    let mut guard = state.session.lock().await;
    let session = guard.as_mut().ok_or_else(|| "Browser session unavailable.".to_string())?;
    check_stale_approval(
        session,
        expected_url.as_deref(),
        expected_snapshot_id.as_deref(),
    )?;

    let has_sensitive = cdp_eval(
        &session.active_ws_url,
        "document.querySelectorAll('input[type=\"password\"], input[autocomplete*=\"cc-\"], iframe[src*=\"recaptcha\" i], iframe[src*=\"hcaptcha\" i]').length > 0",
        &state.cancel_notify,
    )
    .await?
    .as_bool()
    .unwrap_or(false);

    if has_sensitive {
        log_event(
            &db,
            AuditEventInput {
                category: "browser".to_string(),
                event_type: "browser.blocked".to_string(),
                actor: "policy_blocked".to_string(),
                status: "blocked".to_string(),
                destination_host: extract_host_only(&session.last_url),
                summary: "Blocked form submission on sensitive form or CAPTCHA".to_string(),
                error_code: Some("SENSITIVE_FORM".to_string()),
                ..Default::default()
            },
        );
        return Err(
            "Sensitive form or CAPTCHA detected. Please review and submit it yourself in the browser window."
                .to_string(),
        );
    }

    let js = if let Some(eid) = element_id.as_deref() {
        let selector = session
            .element_selectors
            .get(eid)
            .cloned()
            .ok_or_else(|| format!("STALE_TARGET: Element \"{eid}\" not found."))?;
        let sel_json = serde_json::to_string(&selector).unwrap_or_else(|_| "\"\"".to_string());
        format!(
            "(() => {{ const el = document.querySelector({sel_json}); if (!el) return false; if (el.tagName === 'FORM') {{ el.requestSubmit ? el.requestSubmit() : el.submit(); }} else {{ el.click(); }} return true; }})()"
        )
    } else {
        "(() => { const f = document.querySelector('form'); if (!f) return false; f.requestSubmit ? f.requestSubmit() : f.submit(); return true; })()".to_string()
    };

    let submitted = cdp_eval(&session.active_ws_url, &js, &state.cancel_notify)
        .await?
        .as_bool()
        .unwrap_or(false);
    if !submitted {
        return Err("STALE_TARGET: Form or submit button not found on page.".to_string());
    }
    tokio::time::sleep(Duration::from_millis(800)).await;

    log_event(
        &db,
        AuditEventInput {
            category: "browser".to_string(),
            event_type: "browser.action".to_string(),
            actor: "user_approved".to_string(),
            status: "success".to_string(),
            destination_host: extract_host_only(&session.last_url),
            summary: "Submitted form in isolated browser".to_string(),
            ..Default::default()
        },
    );

    capture_page_snapshot(
        session,
        "browser_submit",
        &state.cancel_notify,
        true,
        "Submitted form.".to_string(),
    )
    .await
}

#[tauri::command]
pub async fn browser_download(
    app: AppHandle,
    state: State<'_, BrowserState>,
    db: State<'_, MemoryDb>,
    url: String,
    expected_url: Option<String>,
    expected_snapshot_id: Option<String>,
) -> Result<String, String> {
    let validated = match validate_public_http_url(&url, cfg!(test)) {
        Ok(u) => u,
        Err(err) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "browser".to_string(),
                    event_type: "browser.blocked".to_string(),
                    actor: "policy_blocked".to_string(),
                    status: "blocked".to_string(),
                    destination_host: extract_host_only(&url),
                    summary: format!("Blocked browser_download: {err}"),
                    error_code: Some("SSRF_BLOCKED".to_string()),
                    ..Default::default()
                },
            );
            return Err(err);
        }
    };
    {
        let guard = state.session.lock().await;
        if let Some(session) = guard.as_ref() {
            check_stale_approval(
                session,
                expected_url.as_deref(),
                expected_snapshot_id.as_deref(),
            )?;
        }
    }

    let client = reqwest::Client::builder()
        .timeout(CDP_TIMEOUT)
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            let next_url = attempt.url().as_str();
            if validate_public_http_url(next_url, cfg!(test)).is_err() {
                attempt.stop()
            } else if attempt.previous().len() >= 5 {
                attempt.stop()
            } else {
                attempt.follow()
            }
        }))
        .build()
        .map_err(|e| format!("Failed to initialize download client: {e}"))?;

    let response = client
        .get(&validated)
        .send()
        .await
        .map_err(|e| format!("Download failed: {e}"))?;

    let final_url = response.url().to_string();
    validate_public_http_url(&final_url, cfg!(test))
        .map_err(|e| format!("Download redirect blocked: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("Download failed with HTTP {}.", response.status()));
    }

    let mut bytes = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("Download stream error: {e}"))?;
        if bytes.len() + chunk.len() > MAX_DOWNLOAD_BYTES {
            log_event(
                &db,
                AuditEventInput {
                    category: "browser".to_string(),
                    event_type: "browser.blocked".to_string(),
                    actor: "policy_blocked".to_string(),
                    status: "blocked".to_string(),
                    destination_host: extract_host_only(&final_url),
                    summary: "Aborted browser download exceeding 25 MB limit".to_string(),
                    error_code: Some("SIZE_LIMIT".to_string()),
                    ..Default::default()
                },
            );
            return Err("Download aborted: file exceeds 25 MB safety limit.".to_string());
        }
        bytes.extend_from_slice(&chunk);
    }

    let raw_name = reqwest::Url::parse(&final_url)
        .ok()
        .and_then(|u| u.path_segments().and_then(|s| s.last()).map(|s| s.to_string()))
        .unwrap_or_else(|| "download.bin".to_string());
    let file_name = sanitize_filename(&raw_name);
    let target_dir = app
        .path()
        .download_dir()
        .unwrap_or_else(|_| std::env::temp_dir());
    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Failed to access Downloads directory: {e}"))?;
    let target_path = target_dir.join(&file_name);
    fs::write(&target_path, &bytes).map_err(|e| format!("Failed to save download: {e}"))?;

    let host = extract_host_only(&final_url);
    log_event(
        &db,
        AuditEventInput {
            category: "browser".to_string(),
            event_type: "browser.download".to_string(),
            actor: "user_approved".to_string(),
            status: "success".to_string(),
            destination_host: host.clone(),
            target_path: Some(file_name.clone()),
            bytes_received: Some(bytes.len() as i64),
            summary: format!("Downloaded \"{file_name}\" ({} bytes)", bytes.len()),
            ..Default::default()
        },
    );

    Ok(format!(
        "Downloaded {} bytes to {}.",
        bytes.len(),
        target_path.to_string_lossy()
    ))
}

#[tauri::command]
pub async fn browser_close(
    state: State<'_, BrowserState>,
    db: State<'_, MemoryDb>,
) -> Result<String, String> {
    let mut guard = state.session.lock().await;
    if let Some(mut session) = guard.take() {
        let _ = session.child.kill();
        log_event(
            &db,
            AuditEventInput {
                category: "browser".to_string(),
                event_type: "browser.action".to_string(),
                actor: "user_direct".to_string(),
                status: "success".to_string(),
                summary: "Closed isolated Studio AI browser session".to_string(),
                ..Default::default()
            },
        );
        Ok("Closed Studio AI browser session.".to_string())
    } else {
        Ok("Browser session was already closed.".to_string())
    }
}

fn find_isolated_cookies_db(profile_dir: &Path) -> Option<PathBuf> {
    let candidates = [
        profile_dir.join("Default").join("Network").join("Cookies"),
        profile_dir.join("Default").join("Cookies"),
    ];
    candidates.into_iter().find(|p| p.is_file())
}

/// Convert Chromium's `expires_utc` (microseconds since 1601-01-01 UTC) to Unix ms.
fn chromium_expires_to_unix_ms(expires_utc: i64) -> Option<i64> {
    if expires_utc <= 0 {
        return None;
    }
    const WINDOWS_TO_UNIX_EPOCH_US: i64 = 11_644_473_600_000_000;
    let unix_us = expires_utc.checked_sub(WINDOWS_TO_UNIX_EPOCH_US)?;
    if unix_us <= 0 {
        None
    } else {
        Some(unix_us / 1_000)
    }
}

fn same_site_label(raw: i64) -> String {
    match raw {
        0 => "None".to_string(),
        1 => "Lax".to_string(),
        2 => "Strict".to_string(),
        _ => "Unspecified".to_string(),
    }
}

/// Read cookie metadata ONLY (never `value` or `encrypted_value`) from the closed isolated DB.
fn read_cookies_metadata_from_sqlite(cookies_db: &Path) -> Result<Vec<BrowserCookieInfo>, String> {
    let temp_copy = std::env::temp_dir().join(format!(
        "studio_ai_cookies_ro_{}.db",
        std::process::id()
    ));
    fs::copy(cookies_db, &temp_copy)
        .map_err(|e| format!("Failed to inspect isolated cookie store: {e}"))?;

    let result = (|| -> Result<Vec<BrowserCookieInfo>, String> {
        let conn = rusqlite::Connection::open_with_flags(
            &temp_copy,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        )
        .map_err(|e| format!("Failed to open isolated cookie store: {e}"))?;

        let mut stmt = conn
            .prepare(
                "SELECT name, host_key, path, is_secure, is_httponly, samesite, expires_utc
                 FROM cookies
                 ORDER BY host_key ASC, name ASC",
            )
            .map_err(|e| format!("Failed to read cookie metadata: {e}"))?;

        let rows = stmt
            .query_map([], |row| {
                let is_secure: i64 = row.get(3)?;
                let is_httponly: i64 = row.get(4)?;
                let samesite: i64 = row.get(5)?;
                let expires_utc: i64 = row.get(6)?;
                let expires_ms = chromium_expires_to_unix_ms(expires_utc);
                Ok(BrowserCookieInfo {
                    name: row.get(0)?,
                    domain: row.get(1)?,
                    path: row.get(2)?,
                    secure: is_secure != 0,
                    http_only: is_httponly != 0,
                    same_site: same_site_label(samesite),
                    expires_ms,
                    session: expires_ms.is_none(),
                })
            })
            .map_err(|e| format!("Failed to query cookie metadata: {e}"))?;

        let mut out = Vec::new();
        for row in rows {
            out.push(row.map_err(|e| format!("Failed to read cookie row: {e}"))?);
        }
        Ok(out)
    })();

    let _ = fs::remove_file(&temp_copy);
    result
}

#[tauri::command]
pub async fn browser_list_cookies(
    state: State<'_, BrowserState>,
    db: State<'_, MemoryDb>,
) -> Result<BrowserCookiesResult, String> {
    let profile_dir = state.get_profile_dir()?;
    let profile_exists = profile_dir.is_dir();

    // If the isolated browser is actively running, inspect via CDP and immediately drop `value`.
    let active_ws = {
        let mut guard = state.session.lock().await;
        if let Some(session) = guard.as_mut() {
            if session.child.try_wait().ok().flatten().is_none() {
                Some(session.active_ws_url.clone())
            } else {
                *guard = None;
                None
            }
        } else {
            None
        }
    };

    if let Some(ws_url) = active_ws {
        let res = cdp_send(&ws_url, "Network.getAllCookies", json!({}), &state.cancel_notify).await?;
        let mut cookies = Vec::new();
        if let Some(arr) = res.get("cookies").and_then(|v| v.as_array()) {
            for item in arr {
                let expires_sec = item.get("expires").and_then(|v| v.as_f64()).unwrap_or(-1.0);
                let session = item
                    .get("session")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(expires_sec <= 0.0);
                let expires_ms = if !session && expires_sec > 0.0 {
                    Some((expires_sec * 1000.0) as i64)
                } else {
                    None
                };
                cookies.push(BrowserCookieInfo {
                    name: item.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                    domain: item.get("domain").and_then(|v| v.as_str()).unwrap_or("").to_string(),
                    path: item.get("path").and_then(|v| v.as_str()).unwrap_or("/").to_string(),
                    secure: item.get("secure").and_then(|v| v.as_bool()).unwrap_or(false),
                    http_only: item.get("httpOnly").and_then(|v| v.as_bool()).unwrap_or(false),
                    same_site: item
                        .get("sameSite")
                        .and_then(|v| v.as_str())
                        .unwrap_or("Unspecified")
                        .to_string(),
                    expires_ms,
                    session,
                });
            }
        }
        cookies.sort_by(|a, b| a.domain.cmp(&b.domain).then_with(|| a.name.cmp(&b.name)));
        log_event(
            &db,
            AuditEventInput {
                category: "security".to_string(),
                event_type: "cookies.inspected".to_string(),
                actor: "user_direct".to_string(),
                status: "success".to_string(),
                summary: format!(
                    "Inspected {} cookie(s) from isolated browser profile (values hidden)",
                    cookies.len()
                ),
                ..Default::default()
            },
        );
        return Ok(BrowserCookiesResult {
            cookies,
            profile_exists: true,
            browser_running: true,
        });
    }

    if let Some(cookies_db) = find_isolated_cookies_db(&profile_dir) {
        let cookies = read_cookies_metadata_from_sqlite(&cookies_db)?;
        return Ok(BrowserCookiesResult {
            cookies,
            profile_exists: true,
            browser_running: false,
        });
    }

    Ok(BrowserCookiesResult {
        cookies: Vec::new(),
        profile_exists,
        browser_running: false,
    })
}

#[tauri::command]
pub async fn browser_delete_cookie(
    state: State<'_, BrowserState>,
    db: State<'_, MemoryDb>,
    name: String,
    domain: String,
    path: String,
) -> Result<String, String> {
    let active_ws = {
        let mut guard = state.session.lock().await;
        if let Some(session) = guard.as_mut() {
            if session.child.try_wait().ok().flatten().is_none() {
                Some(session.active_ws_url.clone())
            } else {
                *guard = None;
                None
            }
        } else {
            None
        }
    };

    if let Some(ws_url) = active_ws {
        cdp_send(
            &ws_url,
            "Network.deleteCookies",
            json!({ "name": name, "domain": domain, "path": path }),
            &state.cancel_notify,
        )
        .await?;
    } else {
        let profile_dir = state.get_profile_dir()?;
        if let Some(cookies_db) = find_isolated_cookies_db(&profile_dir) {
            let conn = rusqlite::Connection::open(&cookies_db)
                .map_err(|e| format!("Failed to open isolated cookie store: {e}"))?;
            conn.execute(
                "DELETE FROM cookies WHERE name = ?1 AND host_key = ?2 AND path = ?3",
                rusqlite::params![name, domain, path],
            )
            .map_err(|e| format!("Failed to delete cookie: {e}"))?;
        }
    }

    log_event(
        &db,
        AuditEventInput {
            category: "security".to_string(),
            event_type: "cookies.deleted".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            destination_host: extract_host_only(&domain),
            summary: format!("Deleted cookie \"{name}\" from isolated browser profile"),
            ..Default::default()
        },
    );

    Ok(format!("Deleted cookie \"{name}\" for {domain}."))
}

#[tauri::command]
pub async fn browser_clear_cookies(
    state: State<'_, BrowserState>,
    db: State<'_, MemoryDb>,
) -> Result<String, String> {
    let active_ws = {
        let mut guard = state.session.lock().await;
        if let Some(session) = guard.as_mut() {
            if session.child.try_wait().ok().flatten().is_none() {
                Some(session.active_ws_url.clone())
            } else {
                *guard = None;
                None
            }
        } else {
            None
        }
    };

    if let Some(ws_url) = active_ws {
        cdp_send(
            &ws_url,
            "Network.clearBrowserCookies",
            json!({}),
            &state.cancel_notify,
        )
        .await?;
    } else {
        let profile_dir = state.get_profile_dir()?;
        if let Some(cookies_db) = find_isolated_cookies_db(&profile_dir) {
            if let Ok(conn) = rusqlite::Connection::open(&cookies_db) {
                let _ = conn.execute("DELETE FROM cookies", []);
            } else {
                let _ = fs::remove_file(&cookies_db);
            }
        }
    }

    log_event(
        &db,
        AuditEventInput {
            category: "security".to_string(),
            event_type: "cookies.cleared".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            summary: "Cleared all cookies from isolated browser profile".to_string(),
            ..Default::default()
        },
    );

    Ok("Cleared all cookies from Studio AI's isolated browser profile.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_public_http_url_blocks_private_local_and_unsafe_schemes() {
        assert!(validate_public_http_url("https://example.com/page", false).is_ok());
        assert!(validate_public_http_url("http://127.0.0.1:8080/test", false).is_err());
        assert!(validate_public_http_url("http://localhost:3000", false).is_err());
        assert!(validate_public_http_url("http://192.168.1.10/admin", false).is_err());
        assert!(validate_public_http_url("http://10.0.0.1/internal", false).is_err());
        assert!(validate_public_http_url("http://172.16.0.5/", false).is_err());
        assert!(validate_public_http_url("http://169.254.169.254/latest/meta-data", false).is_err());
        assert!(validate_public_http_url("http://[::1]:8080/", false).is_err());
        assert!(validate_public_http_url("file:///C:/Windows/System32", false).is_err());
        assert!(validate_public_http_url("javascript:alert(1)", false).is_err());
        assert!(validate_public_http_url("chrome://settings", false).is_err());
        // Allowed only in test mode
        assert!(validate_public_http_url("http://127.0.0.1:8080/test.html", true).is_ok());
    }

    #[test]
    fn sanitize_filename_strips_path_traversal() {
        assert_eq!(sanitize_filename("../../evil file?.txt"), "evil_file_.txt");
        assert_eq!(sanitize_filename("..."), "download.bin");
    }

    #[test]
    fn cookie_sqlite_reader_returns_metadata_only() {
        let path = std::env::temp_dir().join(format!(
            "studio_ai_cookie_unit_{}.db",
            std::process::id()
        ));
        {
            let conn = rusqlite::Connection::open(&path).expect("create fake cookies db");
            conn.execute_batch(
                "CREATE TABLE cookies (
                    name TEXT, host_key TEXT, path TEXT, value TEXT,
                    encrypted_value BLOB, is_secure INTEGER, is_httponly INTEGER,
                    samesite INTEGER, expires_utc INTEGER
                );
                INSERT INTO cookies VALUES (
                    'ddg_prefs', '.duckduckgo.com', '/', 'SECRET_VALUE',
                    X'DEADBEEF', 1, 1, 1, 13443235200000000
                );",
            )
            .expect("seed cookie row");
        }

        let cookies = read_cookies_metadata_from_sqlite(&path).expect("read metadata");
        assert_eq!(cookies.len(), 1);
        assert_eq!(cookies[0].name, "ddg_prefs");
        assert_eq!(cookies[0].domain, ".duckduckgo.com");
        assert!(cookies[0].secure);
        assert!(cookies[0].http_only);
        assert_eq!(cookies[0].same_site, "Lax");
        assert!(!cookies[0].session);

        let serialized = serde_json::to_string(&cookies[0]).expect("serialize cookie");
        assert!(!serialized.contains("SECRET_VALUE"));
        assert!(!serialized.contains("value"));

        let _ = fs::remove_file(&path);
    }
}
