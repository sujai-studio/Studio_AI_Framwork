use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::collections::hash_map::RandomState;
use std::collections::HashMap;
use std::fs;
use std::hash::BuildHasher;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::State;

use crate::audit::{extract_host_only, log_event, AuditEventInput};
use crate::browser::validate_public_http_url;
use crate::memory::MemoryDb;

const KEYRING_SERVICE: &str = "com.studioai.app";
const KEYRING_SEARCH_KEY: &str = "brave_search_api_key";
const MAX_READ_BYTES: usize = 65_536;
const MAX_WRITE_BYTES: usize = 2 * 1024 * 1024;
const CUSTOM_HTTP_TIMEOUT_SECS: u64 = 15;
const CUSTOM_HTTP_CONNECT_TIMEOUT_SECS: u64 = 10;
const MAX_CUSTOM_HTTP_REQUEST_BYTES: usize = 256 * 1024;
const MAX_CUSTOM_HTTP_RESPONSE_BYTES: usize = 256 * 1024;
const MAX_CUSTOM_HTTP_TEXT_CHARS: usize = 12_000;
const MAX_CUSTOM_HTTP_REDIRECTS: usize = 5;
const FILE_APPROVAL_TTL_SECS: u64 = 300;
const MAX_PENDING_FILE_APPROVALS: usize = 20;

struct PendingFileApproval {
    action: String,
    normalized_path: String,
    expected_content: Option<String>,
    expires_at: Instant,
}

fn normalize_approval_path(raw: &str) -> String {
    let mut s = raw.trim().replace('\\', "/");
    while let Some(stripped) = s.strip_prefix("./") {
        s = stripped.to_string();
    }
    s
}

fn generate_approval_token(counter: u64) -> String {
    let s1 = RandomState::new().hash_one(counter);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let s2 = RandomState::new().hash_one((nanos, std::process::id(), counter));
    format!("apr_{s1:016x}{s2:016x}")
}

pub struct ToolsState {
    pub allowed_folder: Mutex<Option<PathBuf>>,
    pub config_path: Mutex<Option<PathBuf>>,
    pending_approvals: Mutex<HashMap<String, PendingFileApproval>>,
    approval_counter: Mutex<u64>,
}

impl Default for ToolsState {
    fn default() -> Self {
        Self {
            allowed_folder: Mutex::new(None),
            config_path: Mutex::new(None),
            pending_approvals: Mutex::new(HashMap::new()),
            approval_counter: Mutex::new(0),
        }
    }
}

impl ToolsState {
    pub fn issue_approval_inner(
        &self,
        action: &str,
        path: &str,
        content: Option<&str>,
    ) -> Result<String, String> {
        let clean_action = action.trim().to_ascii_lowercase();
        if clean_action != "write" && clean_action != "delete" {
            return Err("Approval action must be \"write\" or \"delete\".".to_string());
        }
        let norm_path = normalize_approval_path(path);
        if norm_path.is_empty() {
            return Err("File path cannot be empty.".to_string());
        }
        let expected_content = if clean_action == "write" {
            let body = content.unwrap_or("");
            if body.len() > MAX_WRITE_BYTES {
                return Err("File content exceeds the 2 MB write limit.".to_string());
            }
            Some(body.to_string())
        } else {
            None
        };

        let next_counter = {
            let mut c = self
                .approval_counter
                .lock()
                .map_err(|_| "Tools approval counter poisoned".to_string())?;
            *c = c.wrapping_add(1);
            *c
        };
        let token = generate_approval_token(next_counter);

        let now = Instant::now();
        let mut map = self
            .pending_approvals
            .lock()
            .map_err(|_| "Tools approval state poisoned".to_string())?;
        map.retain(|_, v| v.expires_at > now);
        while map.len() >= MAX_PENDING_FILE_APPROVALS {
            if let Some(oldest_key) = map
                .iter()
                .min_by_key(|(_, v)| v.expires_at)
                .map(|(k, _)| k.clone())
            {
                map.remove(&oldest_key);
            } else {
                break;
            }
        }
        map.insert(
            token.clone(),
            PendingFileApproval {
                action: clean_action,
                normalized_path: norm_path,
                expected_content,
                expires_at: now + Duration::from_secs(FILE_APPROVAL_TTL_SECS),
            },
        );
        Ok(token)
    }

    pub fn consume_approval_inner(
        &self,
        token: &str,
        expected_action: &str,
        path: &str,
        content: Option<&str>,
    ) -> Result<(), (&'static str, String)> {
        let trimmed = token.trim();
        if trimmed.is_empty() {
            return Err((
                "APPROVAL_REQUIRED",
                "Missing single-use approval token. Explicit user approval is required.".to_string(),
            ));
        }

        let now = Instant::now();
        let removed = {
            let mut map = self.pending_approvals.lock().map_err(|_| {
                (
                    "APPROVAL_INVALID",
                    "Tools approval state poisoned.".to_string(),
                )
            })?;
            map.retain(|_, v| v.expires_at > now);
            map.remove(trimmed)
        };

        let Some(entry) = removed else {
            return Err((
                "APPROVAL_INVALID",
                "Approval token is invalid, expired, or was already used.".to_string(),
            ));
        };

        if entry.action != expected_action {
            return Err((
                "APPROVAL_MISMATCH",
                "Approval token does not match this file action.".to_string(),
            ));
        }
        if entry.normalized_path != normalize_approval_path(path) {
            return Err((
                "APPROVAL_MISMATCH",
                "Approval token does not match this file path.".to_string(),
            ));
        }
        if expected_action == "write" && entry.expected_content.as_deref() != content {
            return Err((
                "APPROVAL_MISMATCH",
                "Approval token does not match the approved file content.".to_string(),
            ));
        }
        Ok(())
    }
    pub fn init_from_data_dir(&self, data_dir: &Path) {
        let cfg = data_dir.join("allowed_folder.txt");
        if let Ok(raw) = fs::read_to_string(&cfg) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                if let Ok(canonical) = fs::canonicalize(trimmed) {
                    if canonical.is_dir() {
                        if let Ok(mut guard) = self.allowed_folder.lock() {
                            *guard = Some(canonical);
                        }
                    }
                }
            }
        }
        if let Ok(mut cfg_guard) = self.config_path.lock() {
            *cfg_guard = Some(cfg);
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct WebSearchResult {
    pub title: String,
    pub url: String,
    pub description: String,
}

#[derive(Debug, Deserialize)]
struct BraveSearchResponse {
    web: Option<BraveWebResults>,
}

#[derive(Debug, Deserialize)]
struct BraveWebResults {
    results: Option<Vec<BraveWebItem>>,
}

#[derive(Debug, Deserialize)]
struct BraveWebItem {
    title: Option<String>,
    url: Option<String>,
    description: Option<String>,
}

fn resolve_safe_path(root: &Path, relative_or_subpath: Option<&str>) -> Result<PathBuf, String> {
    let canonical_root = fs::canonicalize(root)
        .map_err(|err| format!("Allowed folder is no longer accessible: {err}"))?;

    let target = match relative_or_subpath {
        Some(sub) if !sub.trim().is_empty() => canonical_root.join(sub.trim()),
        _ => canonical_root.clone(),
    };

    let canonical_target = fs::canonicalize(&target)
        .map_err(|err| format!("Path not found or inaccessible: {err}"))?;

    if !canonical_target.starts_with(&canonical_root) {
        return Err("Access denied: path escapes the allowed folder.".to_string());
    }

    Ok(canonical_target)
}

fn resolve_safe_write_path(root: &Path, relative_path: &str) -> Result<PathBuf, String> {
    let trimmed = relative_path.trim();
    if trimmed.is_empty() {
        return Err("File path cannot be empty.".to_string());
    }
    let rel = Path::new(trimmed);
    if rel.is_absolute() {
        return Err("Access denied: path must be relative to the allowed folder.".to_string());
    }
    for comp in rel.components() {
        match comp {
            Component::ParentDir | Component::Prefix(_) | Component::RootDir => {
                return Err("Access denied: path escapes the allowed folder.".to_string());
            }
            Component::CurDir | Component::Normal(_) => {}
        }
    }

    let canonical_root = fs::canonicalize(root)
        .map_err(|err| format!("Allowed folder is no longer accessible: {err}"))?;
    let target = canonical_root.join(rel);

    // Ensure the deepest existing ancestor stays inside canonical_root (blocks symlink escapes)
    let mut ancestor = target.as_path();
    while !ancestor.exists() {
        match ancestor.parent() {
            Some(p) => ancestor = p,
            None => break,
        }
    }
    if ancestor.exists() {
        let canonical_ancestor = fs::canonicalize(ancestor)
            .map_err(|err| format!("Path is not accessible: {err}"))?;
        if !canonical_ancestor.starts_with(&canonical_root) {
            return Err("Access denied: path escapes the allowed folder.".to_string());
        }
    }

    Ok(target)
}

fn strip_verbatim_prefix(path: &Path) -> String {
    let raw = path.to_string_lossy();
    raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_string()
}

#[tauri::command]
pub async fn pick_allowed_folder(
    state: State<'_, ToolsState>,
    db: State<'_, MemoryDb>,
) -> Result<Option<String>, String> {
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Choose connected folder for Studio AI")
        .pick_folder()
        .await;

    let Some(folder) = picked else {
        return Ok(None);
    };

    let canonical = fs::canonicalize(folder.path())
        .map_err(|err| format!("Failed to resolve selected folder: {err}"))?;

    let display = strip_verbatim_prefix(&canonical);
    let short_name = canonical
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "folder".to_string());
    {
        let mut guard = state
            .allowed_folder
            .lock()
            .map_err(|_| "Tools state lock poisoned".to_string())?;
        *guard = Some(canonical);
    }

    if let Ok(cfg_guard) = state.config_path.lock() {
        if let Some(cfg) = cfg_guard.as_ref() {
            if let Some(parent) = cfg.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let _ = fs::write(cfg, &display);
        }
    }

    log_event(
        &db,
        AuditEventInput {
            category: "file".to_string(),
            event_type: "file.folder_changed".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            target_path: Some(short_name.clone()),
            summary: format!("Connected folder \"{short_name}\""),
            ..Default::default()
        },
    );

    Ok(Some(display))
}

#[tauri::command]
pub fn clear_allowed_folder(
    state: State<ToolsState>,
    db: State<MemoryDb>,
) -> Result<(), String> {
    {
        let mut guard = state
            .allowed_folder
            .lock()
            .map_err(|_| "Tools state lock poisoned".to_string())?;
        *guard = None;
    }
    if let Ok(cfg_guard) = state.config_path.lock() {
        if let Some(cfg) = cfg_guard.as_ref() {
            let _ = fs::remove_file(cfg);
        }
    }
    log_event(
        &db,
        AuditEventInput {
            category: "file".to_string(),
            event_type: "file.folder_cleared".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            summary: "Disconnected workspace folder".to_string(),
            ..Default::default()
        },
    );
    Ok(())
}

#[tauri::command]
pub fn get_allowed_folder(state: State<ToolsState>) -> Result<Option<String>, String> {
    let guard = state
        .allowed_folder
        .lock()
        .map_err(|_| "Tools state lock poisoned".to_string())?;
    Ok(guard.as_ref().map(|p| strip_verbatim_prefix(p)))
}

#[tauri::command]
pub fn list_folder_files(
    state: State<ToolsState>,
    db: State<MemoryDb>,
    subpath: Option<String>,
    thread_id: Option<String>,
) -> Result<Vec<FileEntry>, String> {
    let root = {
        let guard = state
            .allowed_folder
            .lock()
            .map_err(|_| "Tools state lock poisoned".to_string())?;
        guard.clone().ok_or_else(|| {
            "No folder selected. Choose a folder in Tools first.".to_string()
        })?
    };

    let target = match resolve_safe_path(&root, subpath.as_deref()) {
        Ok(p) => p,
        Err(err) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "file".to_string(),
                    event_type: "file.blocked".to_string(),
                    actor: "policy_blocked".to_string(),
                    status: "blocked".to_string(),
                    thread_id,
                    target_path: subpath,
                    summary: format!("Blocked folder listing: {err}"),
                    error_code: Some("TRAVERSAL_BLOCKED".to_string()),
                    ..Default::default()
                },
            );
            return Err(err);
        }
    };
    if !target.is_dir() {
        return Err("Target path is not a directory.".to_string());
    }

    let canonical_root = fs::canonicalize(&root)
        .map_err(|err| format!("Allowed folder is no longer accessible: {err}"))?;

    let mut entries = Vec::new();
    let read_dir =
        fs::read_dir(&target).map_err(|err| format!("Failed to read directory: {err}"))?;

    for item in read_dir.flatten().take(100) {
        let path = item.path();
        let meta = item.metadata().ok();
        let rel = path
            .strip_prefix(&canonical_root)
            .unwrap_or(&path)
            .to_string_lossy()
            .to_string();

        entries.push(FileEntry {
            name: item.file_name().to_string_lossy().to_string(),
            path: rel,
            is_dir: meta.as_ref().map(|m| m.is_dir()).unwrap_or(false),
            size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
        });
    }

    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.cmp(&b.name)));
    let rel_sub = subpath.unwrap_or_else(|| ".".to_string());
    log_event(
        &db,
        AuditEventInput {
            category: "file".to_string(),
            event_type: "file.list".to_string(),
            actor: "user_approved".to_string(),
            status: "success".to_string(),
            thread_id,
            target_path: Some(rel_sub.clone()),
            summary: format!("Listed {} item(s) in \"{rel_sub}\"", entries.len()),
            ..Default::default()
        },
    );
    Ok(entries)
}

#[tauri::command]
pub fn read_folder_file(
    state: State<ToolsState>,
    db: State<MemoryDb>,
    path: String,
    thread_id: Option<String>,
) -> Result<String, String> {
    let root = {
        let guard = state
            .allowed_folder
            .lock()
            .map_err(|_| "Tools state lock poisoned".to_string())?;
        guard.clone().ok_or_else(|| {
            "No folder selected. Choose a folder in Tools first.".to_string()
        })?
    };

    let target = match resolve_safe_path(&root, Some(&path)) {
        Ok(p) => p,
        Err(err) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "file".to_string(),
                    event_type: "file.blocked".to_string(),
                    actor: "policy_blocked".to_string(),
                    status: "blocked".to_string(),
                    thread_id,
                    target_path: Some(path),
                    summary: format!("Blocked file read: {err}"),
                    error_code: Some("TRAVERSAL_BLOCKED".to_string()),
                    ..Default::default()
                },
            );
            return Err(err);
        }
    };
    if !target.is_file() {
        return Err("Target path is not a file.".to_string());
    }

    let file = fs::File::open(&target).map_err(|err| format!("Failed to read file: {err}"))?;
    let mut bytes = Vec::with_capacity(MAX_READ_BYTES.min(8192));
    file.take((MAX_READ_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|err| format!("Failed to read file: {err}"))?;
    let truncated = bytes.len() > MAX_READ_BYTES;
    let slice = if truncated {
        &bytes[..MAX_READ_BYTES]
    } else {
        &bytes[..]
    };

    let mut text = String::from_utf8_lossy(slice).to_string();
    if truncated {
        text.push_str("\n\n[Truncated at 64 KB]");
    }
    log_event(
        &db,
        AuditEventInput {
            category: "file".to_string(),
            event_type: "file.read".to_string(),
            actor: "user_approved".to_string(),
            status: "success".to_string(),
            thread_id,
            target_path: Some(path.clone()),
            bytes_received: Some(slice.len() as i64),
            summary: format!("Read \"{path}\" ({} bytes)", slice.len()),
            ..Default::default()
        },
    );
    Ok(text)
}

#[tauri::command]
pub fn issue_file_approval_token(
    state: State<ToolsState>,
    action: String,
    path: String,
    content: Option<String>,
) -> Result<String, String> {
    state.issue_approval_inner(&action, &path, content.as_deref())
}

#[tauri::command]
pub fn write_folder_file(
    state: State<ToolsState>,
    db: State<MemoryDb>,
    path: String,
    content: String,
    approval_token: Option<String>,
    thread_id: Option<String>,
) -> Result<String, String> {
    if let Err((code, msg)) = state.consume_approval_inner(
        approval_token.as_deref().unwrap_or(""),
        "write",
        &path,
        Some(&content),
    ) {
        log_event(
            &db,
            AuditEventInput {
                category: "file".to_string(),
                event_type: "file.blocked".to_string(),
                actor: "policy_blocked".to_string(),
                status: "blocked".to_string(),
                thread_id,
                target_path: Some(path),
                summary: format!("Blocked unapproved file write: {msg}"),
                error_code: Some(code.to_string()),
                ..Default::default()
            },
        );
        return Err(msg);
    }

    if content.len() > MAX_WRITE_BYTES {
        log_event(
            &db,
            AuditEventInput {
                category: "file".to_string(),
                event_type: "file.blocked".to_string(),
                actor: "policy_blocked".to_string(),
                status: "blocked".to_string(),
                thread_id,
                target_path: Some(path),
                bytes_sent: Some(content.len() as i64),
                summary: "Blocked write exceeding 2 MB limit".to_string(),
                error_code: Some("SIZE_LIMIT".to_string()),
                ..Default::default()
            },
        );
        return Err("File content exceeds the 2 MB write limit.".to_string());
    }

    let root = {
        let guard = state
            .allowed_folder
            .lock()
            .map_err(|_| "Tools state lock poisoned".to_string())?;
        guard.clone().ok_or_else(|| {
            "No folder selected. Choose a folder in Tools first.".to_string()
        })?
    };

    let target = match resolve_safe_write_path(&root, &path) {
        Ok(p) => p,
        Err(err) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "file".to_string(),
                    event_type: "file.blocked".to_string(),
                    actor: "policy_blocked".to_string(),
                    status: "blocked".to_string(),
                    thread_id,
                    target_path: Some(path),
                    summary: format!("Blocked file write: {err}"),
                    error_code: Some("TRAVERSAL_BLOCKED".to_string()),
                    ..Default::default()
                },
            );
            return Err(err);
        }
    };
    if target.is_dir() {
        return Err("Target path is a directory, not a file.".to_string());
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("Failed to create parent folder: {err}"))?;
    }

    fs::write(&target, content.as_bytes())
        .map_err(|err| format!("Failed to write file: {err}"))?;

    let canonical_root = fs::canonicalize(&root)
        .map_err(|err| format!("Allowed folder is no longer accessible: {err}"))?;
    let rel = target
        .strip_prefix(&canonical_root)
        .unwrap_or(&target)
        .to_string_lossy()
        .to_string();
    log_event(
        &db,
        AuditEventInput {
            category: "file".to_string(),
            event_type: "file.write".to_string(),
            actor: "user_approved".to_string(),
            status: "success".to_string(),
            thread_id,
            target_path: Some(rel.clone()),
            bytes_sent: Some(content.len() as i64),
            summary: format!("Wrote \"{rel}\" ({} bytes)", content.len()),
            ..Default::default()
        },
    );
    Ok(format!("Saved \"{rel}\" ({} bytes).", content.len()))
}

#[tauri::command]
pub fn delete_folder_file(
    state: State<ToolsState>,
    db: State<MemoryDb>,
    path: String,
    approval_token: Option<String>,
    thread_id: Option<String>,
) -> Result<String, String> {
    if let Err((code, msg)) = state.consume_approval_inner(
        approval_token.as_deref().unwrap_or(""),
        "delete",
        &path,
        None,
    ) {
        log_event(
            &db,
            AuditEventInput {
                category: "file".to_string(),
                event_type: "file.blocked".to_string(),
                actor: "policy_blocked".to_string(),
                status: "blocked".to_string(),
                thread_id,
                target_path: Some(path),
                summary: format!("Blocked unapproved file delete: {msg}"),
                error_code: Some(code.to_string()),
                ..Default::default()
            },
        );
        return Err(msg);
    }

    let root = {
        let guard = state
            .allowed_folder
            .lock()
            .map_err(|_| "Tools state lock poisoned".to_string())?;
        guard.clone().ok_or_else(|| {
            "No folder selected. Choose a folder in Tools first.".to_string()
        })?
    };

    let canonical_root = fs::canonicalize(&root)
        .map_err(|err| format!("Allowed folder is no longer accessible: {err}"))?;
    let target = match resolve_safe_path(&root, Some(&path)) {
        Ok(p) => p,
        Err(err) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "file".to_string(),
                    event_type: "file.blocked".to_string(),
                    actor: "policy_blocked".to_string(),
                    status: "blocked".to_string(),
                    thread_id,
                    target_path: Some(path),
                    summary: format!("Blocked file delete: {err}"),
                    error_code: Some("TRAVERSAL_BLOCKED".to_string()),
                    ..Default::default()
                },
            );
            return Err(err);
        }
    };
    if target == canonical_root {
        return Err("Access denied: cannot delete the root allowed folder.".to_string());
    }
    if !target.is_file() {
        return Err("Only individual files can be deleted (not folders).".to_string());
    }

    fs::remove_file(&target).map_err(|err| format!("Failed to delete file: {err}"))?;
    let rel = target
        .strip_prefix(&canonical_root)
        .unwrap_or(&target)
        .to_string_lossy()
        .to_string();
    log_event(
        &db,
        AuditEventInput {
            category: "file".to_string(),
            event_type: "file.delete".to_string(),
            actor: "user_approved".to_string(),
            status: "success".to_string(),
            thread_id,
            target_path: Some(rel.clone()),
            summary: format!("Deleted \"{rel}\""),
            ..Default::default()
        },
    );
    Ok(format!("Deleted \"{rel}\"."))
}

#[tauri::command]
pub fn set_search_api_key(db: State<MemoryDb>, api_key: String) -> Result<(), String> {
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        return Err("API key cannot be empty.".to_string());
    }

    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_SEARCH_KEY)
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
            summary: "Saved Brave Search API key in OS keychain".to_string(),
            ..Default::default()
        },
    );
    Ok(())
}

#[tauri::command]
pub fn has_search_api_key() -> Result<bool, String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_SEARCH_KEY)
        .map_err(|err| format!("Failed to access OS keychain: {err}"))?;
    match entry.get_password() {
        Ok(val) => Ok(!val.trim().is_empty()),
        Err(keyring::Error::NoEntry) => Ok(false),
        Err(err) => Err(format!("Failed to read OS keychain: {err}")),
    }
}

#[tauri::command]
pub fn delete_search_api_key(db: State<MemoryDb>) -> Result<(), String> {
    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_SEARCH_KEY)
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
                    summary: "Removed Brave Search API key from OS keychain".to_string(),
                    ..Default::default()
                },
            );
            Ok(())
        }
        Err(err) => Err(format!("Failed to delete API key from OS keychain: {err}")),
    }
}

#[tauri::command]
pub async fn web_search(
    db: State<'_, MemoryDb>,
    query: String,
    thread_id: Option<String>,
) -> Result<Vec<WebSearchResult>, String> {
    let trimmed = query.trim();
    if trimmed.is_empty() {
        return Err("Search query cannot be empty.".to_string());
    }

    let entry = keyring::Entry::new(KEYRING_SERVICE, KEYRING_SEARCH_KEY)
        .map_err(|err| format!("Failed to access OS keychain: {err}"))?;
    let api_key = entry.get_password().map_err(|err| match err {
        keyring::Error::NoEntry => {
            "Web search requires a Brave Search API key. Add one in Tools (stored in your OS keychain)."
                .to_string()
        }
        other => format!("Failed to read Brave Search API key from OS keychain: {other}"),
    })?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|err| format!("Failed to initialize HTTP client: {err}"))?;
    let response = client
        .get("https://api.search.brave.com/res/v1/web/search")
        .query(&[("q", trimmed), ("count", "5")])
        .header("Accept", "application/json")
        .header("X-Subscription-Token", api_key.trim())
        .send()
        .await
        .map_err(|err| {
            let code = if err.is_timeout() { "TIMEOUT" } else { "CONNECT_ERROR" };
            log_event(
                &db,
                AuditEventInput {
                    category: "network".to_string(),
                    event_type: "network.web_search".to_string(),
                    actor: "user_approved".to_string(),
                    status: "error".to_string(),
                    thread_id: thread_id.clone(),
                    is_local: Some(false),
                    destination_host: Some("api.search.brave.com".to_string()),
                    bytes_sent: Some(trimmed.len() as i64),
                    summary: "Brave web search request failed".to_string(),
                    error_code: Some(code.to_string()),
                    ..Default::default()
                },
            );
            if err.is_timeout() {
                "Web search timed out after 15 seconds. Check your internet connection and try again."
                    .to_string()
            } else if err.is_connect() {
                "Could not connect to Brave Search. Check your internet connection and try again."
                    .to_string()
            } else {
                format!("Web search request failed: {err}")
            }
        })?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        log_event(
            &db,
            AuditEventInput {
                category: "network".to_string(),
                event_type: "network.web_search".to_string(),
                actor: "user_approved".to_string(),
                status: "error".to_string(),
                thread_id,
                is_local: Some(false),
                destination_host: Some("api.search.brave.com".to_string()),
                bytes_sent: Some(trimmed.len() as i64),
                bytes_received: Some(body.len() as i64),
                summary: format!("Brave web search returned HTTP {status}"),
                error_code: Some(format!("HTTP_{}", status.as_u16())),
                ..Default::default()
            },
        );
        let trimmed_body = body.trim();
        let snippet: String = trimmed_body.chars().take(180).collect();
        if status.as_u16() == 401 || status.as_u16() == 403 {
            return Err(format!(
                "Brave Search API key was rejected (HTTP {status}). Check your key in Tools."
            ));
        }
        if status.as_u16() == 429 {
            return Err(
                "Brave Search rate limit reached (HTTP 429). Wait a moment and try again."
                    .to_string(),
            );
        }
        return Err(if snippet.is_empty() {
            format!("Brave Search returned HTTP {status}.")
        } else {
            format!("Brave Search returned HTTP {status}: {snippet}")
        });
    }

    let raw_body = response
        .bytes()
        .await
        .map_err(|err| format!("Invalid response from Brave Search: {err}"))?;
    let parsed: BraveSearchResponse = serde_json::from_slice(&raw_body)
        .map_err(|err| format!("Invalid response from Brave Search: {err}"))?;

    let results: Vec<WebSearchResult> = parsed
        .web
        .and_then(|w| w.results)
        .unwrap_or_default()
        .into_iter()
        .map(|item| WebSearchResult {
            title: item.title.unwrap_or_default(),
            url: item.url.unwrap_or_default(),
            description: item.description.unwrap_or_default(),
        })
        .collect();

    log_event(
        &db,
        AuditEventInput {
            category: "network".to_string(),
            event_type: "network.web_search".to_string(),
            actor: "user_approved".to_string(),
            status: "success".to_string(),
            thread_id,
            is_local: Some(false),
            destination_host: Some("api.search.brave.com".to_string()),
            bytes_sent: Some(trimmed.len() as i64),
            bytes_received: Some(raw_body.len() as i64),
            summary: format!("Brave web search returned {} result(s)", results.len()),
            ..Default::default()
        },
    );

    Ok(results)
}

fn validate_chrome_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("URL cannot be empty.".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("URL contains invalid whitespace or control characters.".to_string());
    }
    let parsed = reqwest::Url::parse(trimmed)
        .map_err(|err| format!("Invalid URL for Google Chrome: {err}"))?;
    match parsed.scheme() {
        "http" | "https" => {}
        other => {
            return Err(format!(
                "Only http:// and https:// URLs can be opened in Google Chrome (got \"{other}://\")."
            ));
        }
    }
    if parsed.host_str().is_none() {
        return Err("URL must include a valid host name.".to_string());
    }
    Ok(parsed.to_string())
}

fn detect_chrome_path() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    {
        for var in ["PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"] {
            if let Ok(base) = std::env::var(var) {
                let candidate = PathBuf::from(base)
                    .join("Google")
                    .join("Chrome")
                    .join("Application")
                    .join("chrome.exe");
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        let candidate = PathBuf::from("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        for candidate in [
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/usr/bin/chromium",
        ] {
            let path = PathBuf::from(candidate);
            if path.is_file() {
                return Some(path);
            }
        }
    }

    None
}

#[tauri::command]
pub fn check_chrome_available() -> bool {
    detect_chrome_path().is_some()
}

#[tauri::command]
pub fn open_in_chrome(
    db: State<MemoryDb>,
    url: String,
    thread_id: Option<String>,
) -> Result<String, String> {
    let validated = match validate_chrome_url(&url) {
        Ok(u) => u,
        Err(err) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "network".to_string(),
                    event_type: "network.blocked".to_string(),
                    actor: "policy_blocked".to_string(),
                    status: "blocked".to_string(),
                    thread_id,
                    destination_host: extract_host_only(&url),
                    summary: format!("Blocked Chrome URL: {err}"),
                    error_code: Some("SCHEME_BLOCKED".to_string()),
                    ..Default::default()
                },
            );
            return Err(err);
        }
    };
    let chrome_path = detect_chrome_path().ok_or_else(|| {
        "Google Chrome was not found on this device. Install Google Chrome to use this tool."
            .to_string()
    })?;

    std::process::Command::new(&chrome_path)
        .arg(&validated)
        .spawn()
        .map_err(|err| format!("Failed to launch Google Chrome: {err}"))?;

    let host = extract_host_only(&validated);
    log_event(
        &db,
        AuditEventInput {
            category: "browser".to_string(),
            event_type: "browser.open_chrome".to_string(),
            actor: "user_approved".to_string(),
            status: "success".to_string(),
            thread_id,
            destination_host: host.clone(),
            summary: format!(
                "Opened {} in Google Chrome",
                host.as_deref().unwrap_or("URL")
            ),
            ..Default::default()
        },
    );

    Ok(format!("Opened {validated} in Google Chrome."))
}

fn validate_custom_http_method(raw: &str) -> Result<reqwest::Method, String> {
    match raw.trim().to_ascii_uppercase().as_str() {
        "GET" => Ok(reqwest::Method::GET),
        "POST" => Ok(reqwest::Method::POST),
        other => Err(format!(
            "Unsupported HTTP method \"{other}\". Only GET and POST are allowed."
        )),
    }
}

async fn custom_http_request_inner(
    url: &str,
    method: &str,
    body: Option<&str>,
    allow_local_test: bool,
) -> Result<String, String> {
    let http_method = validate_custom_http_method(method)?;
    let validated = validate_public_http_url(url, allow_local_test)?;

    if let Some(payload) = body {
        if payload.len() > MAX_CUSTOM_HTTP_REQUEST_BYTES {
            return Err("Request body exceeds the 256 KB safety limit.".to_string());
        }
    }

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(CUSTOM_HTTP_CONNECT_TIMEOUT_SECS))
        .timeout(Duration::from_secs(CUSTOM_HTTP_TIMEOUT_SECS))
        .redirect(reqwest::redirect::Policy::custom(move |attempt| {
            let next_url = attempt.url().as_str();
            if validate_public_http_url(next_url, allow_local_test).is_err()
                || attempt.previous().len() >= MAX_CUSTOM_HTTP_REDIRECTS
            {
                attempt.stop()
            } else {
                attempt.follow()
            }
        }))
        .build()
        .map_err(|err| format!("Failed to initialize HTTP client: {err}"))?;

    let mut req = client.request(http_method.clone(), &validated);
    if http_method == reqwest::Method::POST {
        req = req.header("Content-Type", "application/json");
        if let Some(payload) = body {
            if !payload.is_empty() {
                req = req.body(payload.to_string());
            }
        }
    }

    let response = req.send().await.map_err(|err| {
        if err.is_timeout() {
            format!("Request timed out after {CUSTOM_HTTP_TIMEOUT_SECS} seconds.")
        } else if err.is_connect() {
            "Could not connect to the target URL. Check the address and your network.".to_string()
        } else {
            format!("Custom HTTP request failed: {err}")
        }
    })?;

    let final_url = response.url().to_string();
    validate_public_http_url(&final_url, allow_local_test)
        .map_err(|err| format!("Redirect blocked: {err}"))?;

    let status = response.status();
    let mut bytes = Vec::new();
    let mut byte_truncated = false;
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|err| format!("Failed while reading response body: {err}"))?;
        let remaining = MAX_CUSTOM_HTTP_RESPONSE_BYTES.saturating_sub(bytes.len());
        if chunk.len() > remaining {
            bytes.extend_from_slice(&chunk[..remaining]);
            byte_truncated = true;
            break;
        }
        bytes.extend_from_slice(&chunk);
    }

    let raw_text = String::from_utf8_lossy(&bytes);
    if !status.is_success() {
        let snippet: String = raw_text.trim().chars().take(300).collect();
        let reason = status.canonical_reason().unwrap_or("");
        return Err(if snippet.is_empty() {
            format!("HTTP {} {}", status.as_u16(), reason).trim().to_string()
        } else {
            format!("HTTP {} {}: {snippet}", status.as_u16(), reason)
        });
    }

    if raw_text.is_empty() {
        return Ok(format!("HTTP {} (empty response)", status.as_u16()));
    }

    let mut chars = raw_text.chars();
    let collected: String = chars.by_ref().take(MAX_CUSTOM_HTTP_TEXT_CHARS).collect();
    let char_truncated = chars.next().is_some();

    if char_truncated || byte_truncated {
        Ok(format!("{collected}\n...(truncated)"))
    } else {
        Ok(collected)
    }
}

#[tauri::command]
pub async fn custom_http_request(
    db: State<'_, MemoryDb>,
    url: String,
    method: String,
    body: Option<String>,
    thread_id: Option<String>,
    actor: Option<String>,
) -> Result<String, String> {
    let host = extract_host_only(&url);
    let actor_label = match actor.as_deref() {
        Some("user_direct") => "user_direct",
        _ => "user_approved",
    };
    let req_bytes = body.as_deref().map(|b| b.len() as i64).unwrap_or(0);
    match custom_http_request_inner(&url, &method, body.as_deref(), false).await {
        Ok(output) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "network".to_string(),
                    event_type: "network.custom_http".to_string(),
                    actor: actor_label.to_string(),
                    status: "success".to_string(),
                    thread_id,
                    is_local: Some(false),
                    destination_host: host.clone(),
                    bytes_sent: Some(req_bytes),
                    bytes_received: Some(output.len() as i64),
                    summary: format!(
                        "Custom HTTP {} {}",
                        method.to_ascii_uppercase(),
                        host.as_deref().unwrap_or("destination")
                    ),
                    ..Default::default()
                },
            );
            Ok(output)
        }
        Err(err) => {
            let (status, code) = if err.contains("Blocked") {
                ("blocked", "SSRF_BLOCKED")
            } else if err.contains("Redirect blocked") {
                ("blocked", "REDIRECT_BLOCKED")
            } else if err.contains("timed out") {
                ("error", "TIMEOUT")
            } else if err.contains("exceeds the 256 KB") {
                ("blocked", "SIZE_LIMIT")
            } else {
                ("error", "HTTP_ERROR")
            };
            log_event(
                &db,
                AuditEventInput {
                    category: "network".to_string(),
                    event_type: if status == "blocked" {
                        "network.blocked"
                    } else {
                        "network.custom_http"
                    }
                    .to_string(),
                    actor: if status == "blocked" {
                        "policy_blocked"
                    } else {
                        actor_label
                    }
                    .to_string(),
                    status: status.to_string(),
                    thread_id,
                    is_local: Some(false),
                    destination_host: host,
                    bytes_sent: Some(req_bytes),
                    summary: format!("Custom HTTP {} failed: {err}", method.to_ascii_uppercase()),
                    error_code: Some(code.to_string()),
                    ..Default::default()
                },
            );
            Err(err)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env::temp_dir;

    #[test]
    fn resolve_safe_path_blocks_traversal_and_strips_prefix() {
        let root = temp_dir().join("studio_ai_tools_test");
        let _ = fs::create_dir_all(&root);
        let file = root.join("hello.txt");
        fs::write(&file, "hi").expect("write test file");

        let ok = resolve_safe_path(&root, Some("hello.txt")).expect("resolve inside root");
        assert!(!strip_verbatim_prefix(&ok).starts_with(r"\\?\"));

        let escape = resolve_safe_path(&root, Some("../Windows/System32"));
        assert!(escape.is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn resolve_safe_write_path_blocks_traversal_and_absolute_paths() {
        let root = temp_dir().join("studio_ai_write_test");
        let _ = fs::create_dir_all(&root);

        let ok = resolve_safe_write_path(&root, "nested/index.html").expect("allow nested write");
        assert!(ok.ends_with(Path::new("nested").join("index.html")));

        assert!(resolve_safe_write_path(&root, "../escape.txt").is_err());
        assert!(resolve_safe_write_path(&root, "a/../../escape.txt").is_err());
        assert!(resolve_safe_write_path(&root, "").is_err());
        #[cfg(target_os = "windows")]
        assert!(resolve_safe_write_path(&root, r"C:\Windows\temp.txt").is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn validate_chrome_url_allows_only_http_and_https() {
        assert_eq!(
            validate_chrome_url("https://www.google.com/search?q=weather").expect("https valid"),
            "https://www.google.com/search?q=weather"
        );
        assert!(validate_chrome_url("http://localhost:1420").is_ok());
        assert!(validate_chrome_url("file:///C:/Windows/System32").is_err());
        assert!(validate_chrome_url("javascript:alert(1)").is_err());
        assert!(validate_chrome_url("chrome://settings").is_err());
        assert!(validate_chrome_url("https://example.com --flag").is_err());
        assert!(validate_chrome_url("   ").is_err());
    }

    #[test]
    fn custom_http_request_rejects_private_urls_methods_and_oversized_body() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("build tokio runtime");

        for blocked in [
            "http://127.0.0.1:8080/secret",
            "http://localhost:11434/api/tags",
            "http://192.168.1.1/router",
            "http://10.0.0.5/internal",
            "http://169.254.169.254/latest/meta-data",
            "http://[::1]:8080/",
            "file:///C:/Windows/System32",
            "javascript:alert(1)",
        ] {
            let res = rt.block_on(custom_http_request_inner(blocked, "GET", None, false));
            assert!(res.is_err(), "expected blocked URL to fail: {blocked}");
        }

        assert!(validate_custom_http_method("GET").is_ok());
        assert!(validate_custom_http_method("post").is_ok());
        assert!(validate_custom_http_method("DELETE").is_err());
        assert!(validate_custom_http_method("PUT").is_err());

        let big_body = "a".repeat(MAX_CUSTOM_HTTP_REQUEST_BYTES + 1);
        let res = rt.block_on(custom_http_request_inner(
            "https://example.com/hook",
            "POST",
            Some(&big_body),
            false,
        ));
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("256 KB"));
    }

    #[test]
    fn custom_http_request_truncates_large_responses_and_reports_http_errors() {
        use std::io::Write;
        use std::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind local test server");
        let addr = listener.local_addr().expect("get local addr");

        let handle = std::thread::spawn(move || {
            for idx in 0..3 {
                let (mut stream, _) = listener.accept().expect("accept client");
                let mut req_buf = [0u8; 2048];
                let n = stream.read(&mut req_buf).unwrap_or(0);
                let req_str = String::from_utf8_lossy(&req_buf[..n]);

                if idx == 0 {
                    // Huge 300 KB body to verify streaming byte cap + text cap
                    let payload = "x".repeat(300 * 1024);
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\n{}",
                        payload.len(),
                        payload
                    );
                    let _ = stream.write_all(resp.as_bytes());
                } else if idx == 1 {
                    let body = "missing resource";
                    let resp = format!(
                        "HTTP/1.1 404 Not Found\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        body.len(),
                        body
                    );
                    let _ = stream.write_all(resp.as_bytes());
                } else {
                    let echo = if req_str.contains("hello-post") {
                        "post-ok"
                    } else {
                        "post-missing"
                    };
                    let resp = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                        echo.len(),
                        echo
                    );
                    let _ = stream.write_all(resp.as_bytes());
                }
            }
        });

        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("build tokio runtime");
        let url = format!("http://{addr}/test");

        let ok_big = rt
            .block_on(custom_http_request_inner(&url, "GET", None, true))
            .expect("200 large response should succeed with truncation");
        assert!(ok_big.ends_with("\n...(truncated)"));
        assert!(ok_big.len() <= MAX_CUSTOM_HTTP_TEXT_CHARS + 20);

        let err_404 = rt
            .block_on(custom_http_request_inner(&url, "GET", None, true))
            .expect_err("404 should return Err");
        assert!(err_404.contains("HTTP 404"));
        assert!(err_404.contains("missing resource"));

        let ok_post = rt
            .block_on(custom_http_request_inner(
                &url,
                "POST",
                Some("{\"msg\":\"hello-post\"}"),
                true,
            ))
            .expect("POST should succeed");
        assert_eq!(ok_post, "post-ok");

        handle.join().expect("server thread finished cleanly");
    }

    #[test]
    fn single_use_file_approval_tokens_enforce_action_path_content_and_no_replay() {
        let state = ToolsState::default();

        // Missing token rejected
        assert_eq!(
            state
                .consume_approval_inner("", "write", "notes.md", Some("hi"))
                .unwrap_err()
                .0,
            "APPROVAL_REQUIRED"
        );

        // Valid write token succeeds exactly once
        let wt = state
            .issue_approval_inner("write", "./notes.md", Some("hello"))
            .expect("issue write token");
        assert!(state
            .consume_approval_inner(&wt, "write", "notes.md", Some("hello"))
            .is_ok());
        // Replay rejected
        assert_eq!(
            state
                .consume_approval_inner(&wt, "write", "notes.md", Some("hello"))
                .unwrap_err()
                .0,
            "APPROVAL_INVALID"
        );

        // Tampered content rejected and consumes token
        let wt2 = state
            .issue_approval_inner("write", "notes.md", Some("safe"))
            .expect("issue write token 2");
        assert_eq!(
            state
                .consume_approval_inner(&wt2, "write", "notes.md", Some("tampered"))
                .unwrap_err()
                .0,
            "APPROVAL_MISMATCH"
        );
        assert_eq!(
            state
                .consume_approval_inner(&wt2, "write", "notes.md", Some("safe"))
                .unwrap_err()
                .0,
            "APPROVAL_INVALID"
        );

        // Action mismatch rejected
        let dt = state
            .issue_approval_inner("delete", "old.txt", None)
            .expect("issue delete token");
        assert_eq!(
            state
                .consume_approval_inner(&dt, "write", "old.txt", Some("x"))
                .unwrap_err()
                .0,
            "APPROVAL_MISMATCH"
        );

        // Path mismatch rejected
        let dt2 = state
            .issue_approval_inner("delete", "a.txt", None)
            .expect("issue delete token 2");
        assert_eq!(
            state
                .consume_approval_inner(&dt2, "delete", "b.txt", None)
                .unwrap_err()
                .0,
            "APPROVAL_MISMATCH"
        );
    }
}
