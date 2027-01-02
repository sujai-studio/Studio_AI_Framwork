use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

use crate::memory::MemoryDb;

pub const DEFAULT_RETENTION_DAYS: i64 = 90;
pub const DEFAULT_MAX_EVENTS: i64 = 10_000;
const MS_PER_DAY: i64 = 86_400_000;
const MAX_SUMMARY_CHARS: usize = 240;

fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

#[derive(Debug, Clone, Default)]
pub struct AuditEventInput {
    pub category: String,
    pub event_type: String,
    pub actor: String,
    pub status: String,
    pub thread_id: Option<String>,
    pub model: Option<String>,
    pub is_local: Option<bool>,
    pub destination_host: Option<String>,
    pub target_path: Option<String>,
    pub bytes_sent: Option<i64>,
    pub bytes_received: Option<i64>,
    pub duration_ms: Option<i64>,
    pub summary: String,
    pub error_code: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEventRecord {
    pub id: i64,
    pub timestamp_ms: i64,
    pub category: String,
    pub event_type: String,
    pub actor: String,
    pub status: String,
    pub thread_id: Option<String>,
    pub thread_title: Option<String>,
    pub thread_deleted: bool,
    pub model: Option<String>,
    pub is_local: Option<bool>,
    pub destination_host: Option<String>,
    pub target_path: Option<String>,
    pub bytes_sent: Option<i64>,
    pub bytes_received: Option<i64>,
    pub duration_ms: Option<i64>,
    pub summary: String,
    pub error_code: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditMeta {
    pub retention_days: i64,
    pub max_events: i64,
    pub recording_started_at: i64,
    pub last_pruned_at: Option<i64>,
    pub last_pruned_count: i64,
    pub pruned_total: i64,
    pub total_events: i64,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AuditListFilter {
    pub search: Option<String>,
    pub date_range: Option<String>,
    pub thread_id: Option<String>,
    pub model: Option<String>,
    pub category: Option<String>,
    pub actor: Option<String>,
    pub status: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditChatOption {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditListResponse {
    pub items: Vec<AuditEventRecord>,
    pub total_matching: i64,
    pub meta: AuditMeta,
    pub available_models: Vec<String>,
    pub available_chats: Vec<AuditChatOption>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DestinationStat {
    pub destination_host: String,
    pub is_local: bool,
    pub request_count: i64,
    pub bytes_sent: i64,
    pub bytes_received: i64,
    pub blocked_count: i64,
    pub last_seen_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelSharingStat {
    pub model: String,
    pub is_local: bool,
    pub request_count: i64,
    pub bytes_sent: i64,
    pub bytes_received: i64,
    pub last_seen_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecuritySummary {
    pub meta: AuditMeta,
    pub blocked_and_error_count: i64,
    pub destinations: Vec<DestinationStat>,
    pub models: Vec<ModelSharingStat>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiAuditDecisionInput {
    pub event_type: String,
    pub thread_id: Option<String>,
    pub tool_or_provider: String,
    pub destination_host: Option<String>,
    pub target_path: Option<String>,
    pub model: Option<String>,
    pub is_local: Option<bool>,
}

/// Extract only `host` or `host:port` from a URL so query strings, credentials,
/// fragments, and paths are never stored in the event log.
pub fn extract_host_only(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(parsed) = reqwest::Url::parse(trimmed) {
        let host = parsed.host_str()?;
        return Some(match parsed.port() {
            Some(port) => format!("{host}:{port}"),
            None => host.to_string(),
        });
    }
    // Fallback for bare host[:port] without scheme
    let no_path = trimmed
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .rsplit('@')
        .next()
        .unwrap_or("")
        .trim();
    if no_path.is_empty() {
        None
    } else {
        Some(no_path.chars().take(120).collect())
    }
}

/// Sanitize a relative file path (never returns raw system drive paths or control chars).
pub fn sanitize_rel_path(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .trim()
        .to_string();
    let redacted = redact_text(&cleaned, 180);
    // Strip Windows drive prefix if accidentally passed
    if redacted.len() >= 3 && redacted.as_bytes()[1] == b':' {
        return redacted
            .rsplit(['\\', '/'])
            .next()
            .unwrap_or("file")
            .to_string();
    }
    redacted
}

/// Redact common API key, bearer token, password, and query-secret patterns.
pub fn redact_text(raw: &str, max_chars: usize) -> String {
    let normalized: String = raw
        .chars()
        .map(|c| if c == '\n' || c == '\r' || c == '\t' { ' ' } else { c })
        .filter(|c| !c.is_control())
        .collect();

    let mut tokens: Vec<String> = Vec::new();
    let mut redact_next = false;
    for tok in normalized.split_whitespace() {
        if redact_next {
            tokens.push("[REDACTED]".to_string());
            redact_next = false;
            continue;
        }
        let lower = tok.to_ascii_lowercase();
        if lower == "bearer" || lower == "authorization:" || lower == "x-api-key:" || lower == "x-goog-api-key:" || lower == "x-subscription-token:" {
            tokens.push(tok.to_string());
            redact_next = true;
            continue;
        }
        if let Some(eq_idx) = tok.find('=') {
            let key = lower[..eq_idx].trim();
            if key.contains("key")
                || key.contains("token")
                || key.contains("password")
                || key.contains("secret")
                || key.contains("cookie")
            {
                tokens.push(format!("{}=[REDACTED]", &tok[..eq_idx]));
                continue;
            }
        }
        if (tok.starts_with("sk-") && tok.len() >= 12)
            || (tok.starts_with("AIza") && tok.len() >= 16)
            || (tok.starts_with("BSA") && tok.len() >= 16)
            || (tok.starts_with("ghp_") && tok.len() >= 16)
        {
            tokens.push("[REDACTED_KEY]".to_string());
            continue;
        }
        tokens.push(tok.to_string());
    }

    let joined = tokens.join(" ");
    let mut chars = joined.chars();
    let out: String = chars.by_ref().take(max_chars).collect();
    if chars.next().is_some() {
        format!("{out}...")
    } else {
        out
    }
}

/// RFC 4180 CSV escaping with spreadsheet formula-injection protection.
pub fn csv_escape_safe(raw: &str) -> String {
    let trimmed_start = raw.trim_start();
    let dangerous = raw.starts_with(['=', '+', '-', '@', '\t', '\r'])
        || trimmed_start.starts_with(['=', '+', '-', '@']);
    let neutralized = if dangerous {
        format!("'{raw}")
    } else {
        raw.to_string()
    };
    let needs_quotes = neutralized.contains([',', '"', '\n', '\r', '\'']);
    if needs_quotes {
        format!("\"{}\"", neutralized.replace('"', "\"\""))
    } else {
        neutralized
    }
}

fn ensure_meta_row(conn: &Connection) -> Result<(), String> {
    conn.execute(
        "INSERT OR IGNORE INTO audit_meta (id, retention_days, max_events, recording_started_at, last_pruned_at, last_pruned_count, pruned_total)
         VALUES (1, ?1, ?2, ?3, NULL, 0, 0)",
        params![DEFAULT_RETENTION_DAYS, DEFAULT_MAX_EVENTS, now_epoch_ms()],
    )
    .map_err(|err| format!("Failed to initialize audit metadata: {err}"))?;
    Ok(())
}

fn read_meta_locked(conn: &Connection) -> Result<AuditMeta, String> {
    ensure_meta_row(conn)?;
    let total_events: i64 = conn
        .query_row("SELECT COUNT(*) FROM audit_events", [], |r| r.get(0))
        .unwrap_or(0);
    conn.query_row(
        "SELECT retention_days, max_events, recording_started_at, last_pruned_at, last_pruned_count, pruned_total
         FROM audit_meta WHERE id = 1",
        [],
        |r| {
            Ok(AuditMeta {
                retention_days: r.get(0)?,
                max_events: r.get(1)?,
                recording_started_at: r.get(2)?,
                last_pruned_at: r.get(3)?,
                last_pruned_count: r.get(4)?,
                pruned_total: r.get(5)?,
                total_events,
            })
        },
    )
    .map_err(|err| format!("Failed to read audit metadata: {err}"))
}

pub fn prune_locked(conn: &Connection) -> Result<i64, String> {
    ensure_meta_row(conn)?;
    let (retention_days, max_events): (i64, i64) = conn
        .query_row(
            "SELECT retention_days, max_events FROM audit_meta WHERE id = 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap_or((DEFAULT_RETENTION_DAYS, DEFAULT_MAX_EVENTS));

    let now = now_epoch_ms();
    let cutoff = now.saturating_sub(retention_days.max(1) * MS_PER_DAY);
    let age_deleted = conn
        .execute(
            "DELETE FROM audit_events WHERE timestamp_ms < ?1",
            params![cutoff],
        )
        .map_err(|err| format!("Failed to prune old audit events: {err}"))? as i64;

    let count_deleted = conn
        .execute(
            "DELETE FROM audit_events WHERE id NOT IN (
                SELECT id FROM audit_events ORDER BY timestamp_ms DESC, id DESC LIMIT ?1
             )",
            params![max_events.max(1)],
        )
        .map_err(|err| format!("Failed to enforce max audit event count: {err}"))? as i64;

    let total_deleted = age_deleted + count_deleted;
    if total_deleted > 0 {
        conn.execute(
            "UPDATE audit_meta
             SET last_pruned_at = ?1, last_pruned_count = ?2, pruned_total = pruned_total + ?2
             WHERE id = 1",
            params![now, total_deleted],
        )
        .map_err(|err| format!("Failed to update audit prune stats: {err}"))?;
    }
    Ok(total_deleted)
}

pub fn log_event(db: &MemoryDb, input: AuditEventInput) {
    let summary = redact_text(&input.summary, MAX_SUMMARY_CHARS);
    let dest = input.destination_host.as_deref().and_then(extract_host_only);
    let target = input.target_path.as_deref().map(sanitize_rel_path);
    let err_code = input
        .error_code
        .as_deref()
        .map(|s| redact_text(s, 48));
    let model = input.model.as_deref().map(|s| redact_text(s, 120));
    let thread_id = input
        .thread_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(120).collect::<String>());
    let is_local_int = input.is_local.map(|b| if b { 1i64 } else { 0i64 });

    let _ = db.with_conn(|conn| {
        ensure_meta_row(conn)?;
        conn.execute(
            "INSERT INTO audit_events (
                timestamp_ms, category, event_type, actor, status,
                thread_id, thread_deleted, model, is_local, destination_host,
                target_path, bytes_sent, bytes_received, duration_ms, summary, error_code
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                now_epoch_ms(),
                input.category,
                input.event_type,
                input.actor,
                input.status,
                thread_id,
                model,
                is_local_int,
                dest,
                target,
                input.bytes_sent,
                input.bytes_received,
                input.duration_ms,
                summary,
                err_code,
            ],
        )
        .map_err(|err| format!("Failed to insert audit event: {err}"))?;
        let _ = prune_locked(conn);
        Ok(())
    });
}

fn format_csv(records: &[AuditEventRecord], meta: &AuditMeta) -> String {
    let mut lines = Vec::with_capacity(records.len() + 2);
    lines.push(format!(
        "# Studio AI Local Event Log — earlier activity before {} was not recorded; cloud providers' internal handling is not visible.",
        meta.recording_started_at
    ));
    lines.push(
        "id,timestamp_ms,category,event_type,actor,status,thread_id,thread_title,thread_deleted,model,is_local,destination_host,target_path,bytes_sent,bytes_received,duration_ms,error_code,summary"
            .to_string(),
    );
    for r in records {
        let row = [
            csv_escape_safe(&r.id.to_string()),
            csv_escape_safe(&r.timestamp_ms.to_string()),
            csv_escape_safe(&r.category),
            csv_escape_safe(&r.event_type),
            csv_escape_safe(&r.actor),
            csv_escape_safe(&r.status),
            csv_escape_safe(r.thread_id.as_deref().unwrap_or("")),
            csv_escape_safe(if r.thread_deleted {
                "Deleted chat"
            } else {
                r.thread_title.as_deref().unwrap_or("")
            }),
            csv_escape_safe(if r.thread_deleted { "true" } else { "false" }),
            csv_escape_safe(r.model.as_deref().unwrap_or("")),
            csv_escape_safe(match r.is_local {
                Some(true) => "local",
                Some(false) => "cloud",
                None => "",
            }),
            csv_escape_safe(r.destination_host.as_deref().unwrap_or("")),
            csv_escape_safe(r.target_path.as_deref().unwrap_or("")),
            csv_escape_safe(&r.bytes_sent.map(|v| v.to_string()).unwrap_or_default()),
            csv_escape_safe(&r.bytes_received.map(|v| v.to_string()).unwrap_or_default()),
            csv_escape_safe(&r.duration_ms.map(|v| v.to_string()).unwrap_or_default()),
            csv_escape_safe(r.error_code.as_deref().unwrap_or("")),
            csv_escape_safe(&r.summary),
        ];
        lines.push(row.join(","));
    }
    lines.join("\r\n")
}

fn format_json(records: &[AuditEventRecord], meta: &AuditMeta) -> Result<String, String> {
    let payload = serde_json::json!({
        "schemaVersion": 1,
        "exportedAtMs": now_epoch_ms(),
        "notice": "Earlier activity before recordingStartedAt was not recorded. Cloud providers' internal handling of data sent to them is not visible to Studio AI. No API keys, passwords, cookie values, prompts, or file contents are stored.",
        "retention": {
            "retentionDays": meta.retention_days,
            "maxEvents": meta.max_events,
            "recordingStartedAtMs": meta.recording_started_at,
            "prunedTotal": meta.pruned_total,
        },
        "eventCount": records.len(),
        "events": records,
    });
    serde_json::to_string_pretty(&payload)
        .map_err(|err| format!("Failed to serialize audit export JSON: {err}"))
}

fn query_events_locked(
    conn: &Connection,
    filter: &AuditListFilter,
) -> Result<(Vec<AuditEventRecord>, i64), String> {
    let mut clauses: Vec<String> = Vec::new();
    let mut values: Vec<rusqlite::types::Value> = Vec::new();

    if let Some(search) = filter.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let like = format!("%{}%", search.to_lowercase());
        clauses.push(
            "(LOWER(e.summary) LIKE ? OR LOWER(COALESCE(e.event_type,'')) LIKE ? OR LOWER(COALESCE(e.target_path,'')) LIKE ? OR LOWER(COALESCE(e.destination_host,'')) LIKE ? OR LOWER(COALESCE(e.model,'')) LIKE ? OR LOWER(COALESCE(t.title,'')) LIKE ?)".to_string(),
        );
        for _ in 0..6 {
            values.push(rusqlite::types::Value::Text(like.clone()));
        }
    }

    if let Some(range) = filter.date_range.as_deref() {
        let now = now_epoch_ms();
        match range {
            "today" => {
                clauses.push("e.timestamp_ms >= ?".to_string());
                values.push(rusqlite::types::Value::Integer(now.saturating_sub(MS_PER_DAY)));
            }
            "7d" => {
                clauses.push("e.timestamp_ms >= ?".to_string());
                values.push(rusqlite::types::Value::Integer(now.saturating_sub(7 * MS_PER_DAY)));
            }
            "30d" => {
                clauses.push("e.timestamp_ms >= ?".to_string());
                values.push(rusqlite::types::Value::Integer(now.saturating_sub(30 * MS_PER_DAY)));
            }
            "90d" => {
                clauses.push("e.timestamp_ms >= ?".to_string());
                values.push(rusqlite::types::Value::Integer(now.saturating_sub(90 * MS_PER_DAY)));
            }
            _ => {}
        }
    }

    if let Some(tid) = filter.thread_id.as_deref().map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
        if tid == "__deleted__" {
            clauses.push("e.thread_deleted = 1".to_string());
        } else {
            clauses.push("e.thread_id = ?".to_string());
            values.push(rusqlite::types::Value::Text(tid.to_string()));
        }
    }

    if let Some(model) = filter.model.as_deref().map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
        clauses.push("e.model = ?".to_string());
        values.push(rusqlite::types::Value::Text(model.to_string()));
    }

    if let Some(cat) = filter.category.as_deref().map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
        clauses.push("e.category = ?".to_string());
        values.push(rusqlite::types::Value::Text(cat.to_string()));
    }

    if let Some(actor) = filter.actor.as_deref().map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
        clauses.push("e.actor = ?".to_string());
        values.push(rusqlite::types::Value::Text(actor.to_string()));
    }

    if let Some(status) = filter.status.as_deref().map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
        clauses.push("e.status = ?".to_string());
        values.push(rusqlite::types::Value::Text(status.to_string()));
    }

    let where_sql = if clauses.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", clauses.join(" AND "))
    };

    let count_sql = format!(
        "SELECT COUNT(*) FROM audit_events e LEFT JOIN chat_threads t ON t.id = e.thread_id {where_sql}"
    );
    let total_matching: i64 = conn
        .query_row(&count_sql, rusqlite::params_from_iter(values.iter()), |r| r.get(0))
        .map_err(|err| format!("Failed to count audit events: {err}"))?;

    let limit = filter.limit.unwrap_or(500).clamp(1, DEFAULT_MAX_EVENTS);
    let select_sql = format!(
        "SELECT e.id, e.timestamp_ms, e.category, e.event_type, e.actor, e.status,
                e.thread_id, t.title, e.thread_deleted, e.model, e.is_local,
                e.destination_host, e.target_path, e.bytes_sent, e.bytes_received,
                e.duration_ms, e.summary, e.error_code
         FROM audit_events e
         LEFT JOIN chat_threads t ON t.id = e.thread_id
         {where_sql}
         ORDER BY e.timestamp_ms DESC, e.id DESC
         LIMIT {limit}"
    );

    let mut stmt = conn
        .prepare(&select_sql)
        .map_err(|err| format!("Failed to prepare audit query: {err}"))?;
    let rows = stmt
        .query_map(rusqlite::params_from_iter(values.iter()), |row| {
            let is_local_opt: Option<i64> = row.get(10)?;
            let deleted_int: i64 = row.get(8)?;
            Ok(AuditEventRecord {
                id: row.get(0)?,
                timestamp_ms: row.get(1)?,
                category: row.get(2)?,
                event_type: row.get(3)?,
                actor: row.get(4)?,
                status: row.get(5)?,
                thread_id: row.get(6)?,
                thread_title: row.get(7)?,
                thread_deleted: deleted_int != 0,
                model: row.get(9)?,
                is_local: is_local_opt.map(|v| v != 0),
                destination_host: row.get(11)?,
                target_path: row.get(12)?,
                bytes_sent: row.get(13)?,
                bytes_received: row.get(14)?,
                duration_ms: row.get(15)?,
                summary: row.get(16)?,
                error_code: row.get(17)?,
            })
        })
        .map_err(|err| format!("Failed to query audit events: {err}"))?;

    let mut items = Vec::new();
    for row in rows {
        items.push(row.map_err(|err| format!("Failed to read audit row: {err}"))?);
    }

    Ok((items, total_matching))
}

#[tauri::command]
pub fn audit_list(
    db: State<MemoryDb>,
    filter: Option<AuditListFilter>,
) -> Result<AuditListResponse, String> {
    let effective = filter.unwrap_or_default();
    db.with_conn(|conn| {
        let _ = prune_locked(conn);
        let (items, total_matching) = query_events_locked(conn, &effective)?;
        let meta = read_meta_locked(conn)?;

        let mut model_stmt = conn
            .prepare("SELECT DISTINCT model FROM audit_events WHERE model IS NOT NULL AND model != '' ORDER BY model ASC")
            .map_err(|e| format!("Failed to query models: {e}"))?;
        let available_models: Vec<String> = model_stmt
            .query_map([], |r| r.get(0))
            .map_err(|e| e.to_string())?
            .flatten()
            .collect();

        let mut chat_stmt = conn
            .prepare(
                "SELECT DISTINCT t.id, t.title
                 FROM audit_events e
                 INNER JOIN chat_threads t ON t.id = e.thread_id
                 WHERE e.thread_deleted = 0
                 ORDER BY t.title ASC",
            )
            .map_err(|e| format!("Failed to query chats: {e}"))?;
        let available_chats: Vec<AuditChatOption> = chat_stmt
            .query_map([], |r| {
                Ok(AuditChatOption {
                    id: r.get(0)?,
                    title: r.get(1)?,
                })
            })
            .map_err(|e| e.to_string())?
            .flatten()
            .collect();

        Ok(AuditListResponse {
            items,
            total_matching,
            meta,
            available_models,
            available_chats,
        })
    })
}

#[tauri::command]
pub fn audit_security_summary(db: State<MemoryDb>) -> Result<SecuritySummary, String> {
    db.with_conn(|conn| {
        let _ = prune_locked(conn);
        let meta = read_meta_locked(conn)?;

        let blocked_and_error_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM audit_events WHERE status IN ('blocked', 'error', 'denied')",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);

        let mut dest_stmt = conn
            .prepare(
                "SELECT destination_host,
                        COALESCE(MAX(CASE WHEN is_local = 1 THEN 1 ELSE 0 END), 0) AS any_local,
                        COUNT(*) AS req_count,
                        COALESCE(SUM(COALESCE(bytes_sent, 0)), 0) AS sent,
                        COALESCE(SUM(COALESCE(bytes_received, 0)), 0) AS recv,
                        SUM(CASE WHEN status IN ('blocked', 'error') THEN 1 ELSE 0 END) AS blocked_cnt,
                        MAX(timestamp_ms) AS last_seen
                 FROM audit_events
                 WHERE destination_host IS NOT NULL AND destination_host != ''
                 GROUP BY destination_host
                 ORDER BY last_seen DESC",
            )
            .map_err(|e| format!("Failed to aggregate destinations: {e}"))?;
        let destinations: Vec<DestinationStat> = dest_stmt
            .query_map([], |r| {
                let any_local: i64 = r.get(1)?;
                Ok(DestinationStat {
                    destination_host: r.get(0)?,
                    is_local: any_local != 0,
                    request_count: r.get(2)?,
                    bytes_sent: r.get(3)?,
                    bytes_received: r.get(4)?,
                    blocked_count: r.get(5)?,
                    last_seen_ms: r.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?
            .flatten()
            .collect();

        let mut model_stmt = conn
            .prepare(
                "SELECT model,
                        COALESCE(MAX(CASE WHEN is_local = 1 THEN 1 ELSE 0 END), 0) AS any_local,
                        COUNT(*) AS req_count,
                        COALESCE(SUM(COALESCE(bytes_sent, 0)), 0) AS sent,
                        COALESCE(SUM(COALESCE(bytes_received, 0)), 0) AS recv,
                        MAX(timestamp_ms) AS last_seen
                 FROM audit_events
                 WHERE category = 'model' AND event_type = 'model.request' AND model IS NOT NULL AND model != ''
                 GROUP BY model
                 ORDER BY last_seen DESC",
            )
            .map_err(|e| format!("Failed to aggregate model sharing: {e}"))?;
        let models: Vec<ModelSharingStat> = model_stmt
            .query_map([], |r| {
                let any_local: i64 = r.get(1)?;
                Ok(ModelSharingStat {
                    model: r.get(0)?,
                    is_local: any_local != 0,
                    request_count: r.get(2)?,
                    bytes_sent: r.get(3)?,
                    bytes_received: r.get(4)?,
                    last_seen_ms: r.get(5)?,
                })
            })
            .map_err(|e| e.to_string())?
            .flatten()
            .collect();

        Ok(SecuritySummary {
            meta,
            blocked_and_error_count,
            destinations,
            models,
        })
    })
}

#[tauri::command]
pub fn audit_set_retention(db: State<MemoryDb>, retention_days: i64) -> Result<AuditMeta, String> {
    if !matches!(retention_days, 7 | 30 | 90) {
        return Err("Retention must be 7, 30, or 90 days.".to_string());
    }
    let meta = db.with_conn(|conn| {
        ensure_meta_row(conn)?;
        conn.execute(
            "UPDATE audit_meta SET retention_days = ?1 WHERE id = 1",
            params![retention_days],
        )
        .map_err(|e| format!("Failed to update retention policy: {e}"))?;
        let _ = prune_locked(conn)?;
        read_meta_locked(conn)
    })?;

    log_event(
        &db,
        AuditEventInput {
            category: "security".to_string(),
            event_type: "audit.retention_changed".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            summary: format!("Retention changed to {retention_days} days (max {DEFAULT_MAX_EVENTS} events)"),
            ..Default::default()
        },
    );
    Ok(meta)
}

#[tauri::command]
pub fn audit_clear(db: State<MemoryDb>) -> Result<AuditMeta, String> {
    db.with_conn(|conn| {
        ensure_meta_row(conn)?;
        conn.execute("DELETE FROM audit_events", [])
            .map_err(|e| format!("Failed to clear event log: {e}"))?;
        read_meta_locked(conn)
    })
}

fn export_to_path(
    db: &MemoryDb,
    format: &str,
    path: &Path,
) -> Result<usize, String> {
    let is_csv = format.eq_ignore_ascii_case("csv");
    let (records, meta) = db.with_conn(|conn| {
        let _ = prune_locked(conn);
        let filter = AuditListFilter {
            limit: Some(DEFAULT_MAX_EVENTS),
            ..Default::default()
        };
        let (items, _) = query_events_locked(conn, &filter)?;
        let meta = read_meta_locked(conn)?;
        Ok((items, meta))
    })?;

    let content = if is_csv {
        format_csv(&records, &meta)
    } else {
        format_json(&records, &meta)?
    };

    std::fs::write(path, content.as_bytes())
        .map_err(|err| format!("Failed to write export file: {err}"))?;
    Ok(records.len())
}

#[tauri::command]
pub async fn audit_export(
    db: State<'_, MemoryDb>,
    format: String,
) -> Result<Option<String>, String> {
    let is_csv = match format.trim().to_ascii_lowercase().as_str() {
        "csv" => true,
        "json" => false,
        other => return Err(format!("Unsupported export format \"{other}\". Use \"json\" or \"csv\".")),
    };

    let ext = if is_csv { "csv" } else { "json" };
    let default_name = format!("studio-ai-history.{ext}");
    let picked = rfd::AsyncFileDialog::new()
        .set_title("Export Studio AI event log")
        .set_file_name(&default_name)
        .add_filter(if is_csv { "CSV" } else { "JSON" }, &[ext])
        .save_file()
        .await;

    let Some(file) = picked else {
        return Ok(None);
    };

    let count = export_to_path(&db, ext, file.path())?;
    let name = file.file_name();
    log_event(
        &db,
        AuditEventInput {
            category: "security".to_string(),
            event_type: "audit.exported".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            summary: format!("Exported {count} events as {}", ext.to_ascii_uppercase()),
            ..Default::default()
        },
    );
    Ok(Some(name))
}

#[tauri::command]
pub fn audit_record_ui_decision(
    db: State<MemoryDb>,
    input: UiAuditDecisionInput,
) -> Result<(), String> {
    let (category, actor, status, summary) = match input.event_type.as_str() {
        "approval.approved" => (
            "approval",
            "user_approved",
            "success",
            format!("Approved {}", input.tool_or_provider),
        ),
        "approval.denied" => (
            "approval",
            "user_denied",
            "denied",
            format!("Denied {}", input.tool_or_provider),
        ),
        "consent.cloud_granted" => (
            "security",
            "user_direct",
            "success",
            format!("Granted cloud consent for {}", input.tool_or_provider),
        ),
        "consent.cloud_revoked" => (
            "security",
            "user_direct",
            "success",
            format!("Revoked cloud consent for {}", input.tool_or_provider),
        ),
        "consent.all_revoked" => (
            "security",
            "user_direct",
            "success",
            "Revoked all cloud consents and permissions".to_string(),
        ),
        other => {
            return Err(format!("Disallowed UI audit event type \"{other}\"."));
        }
    };

    log_event(
        &db,
        AuditEventInput {
            category: category.to_string(),
            event_type: input.event_type,
            actor: actor.to_string(),
            status: status.to_string(),
            thread_id: input.thread_id,
            model: input.model,
            is_local: input.is_local,
            destination_host: input.destination_host,
            target_path: input.target_path,
            summary,
            ..Default::default()
        },
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env::temp_dir;

    #[test]
    fn redacts_secrets_and_strips_url_queries() {
        let s = redact_text(
            "Error calling Authorization: Bearer sk-1234567890abcdef api_key=mysecret123 AIzaSyAbCdEfGhIjKlMnOp",
            240,
        );
        assert!(!s.contains("sk-1234567890abcdef"));
        assert!(!s.contains("mysecret123"));
        assert!(!s.contains("AIzaSyAbCdEfGhIjKlMnOp"));
        assert!(s.contains("[REDACTED]"));

        assert_eq!(
            extract_host_only("https://api.search.brave.com/res/v1/web/search?q=secret+query&count=5")
                .as_deref(),
            Some("api.search.brave.com")
        );
        assert_eq!(
            extract_host_only("http://user:pass@localhost:11434/api/chat?foo=bar").as_deref(),
            Some("localhost:11434")
        );
    }

    #[test]
    fn csv_escape_neutralizes_formula_injection() {
        assert_eq!(csv_escape_safe("=SUM(A1:A2)"), "\"'=SUM(A1:A2)\"");
        assert_eq!(csv_escape_safe("+cmd|' /C calc'!A0"), "\"'+cmd|' /C calc'!A0\"");
        assert_eq!(csv_escape_safe("@import(\"x\")"), "\"'@import(\"\"x\"\")\"");
        assert_eq!(csv_escape_safe("  -1+1"), "\"'  -1+1\"");
        assert_eq!(csv_escape_safe("plain text"), "plain text");
    }

    #[test]
    fn retention_pruning_deleted_chat_and_export_work_end_to_end() {
        let dir = temp_dir().join(format!("studio_ai_audit_test_{}", now_epoch_ms()));
        let _ = std::fs::create_dir_all(&dir);
        let db_path = dir.join("memory.db");
        let db = MemoryDb::open(&db_path).expect("open db");

        // Create a real chat thread and log an event linked to it
        db.with_conn(|conn| {
            conn.execute(
                "INSERT INTO chat_threads (id, title, created_at, updated_at) VALUES ('t1', 'Secret Title', 1000, 1000)",
                [],
            )
            .map_err(|e| e.to_string())?;
            Ok(())
        })
        .expect("insert thread");

        log_event(
            &db,
            AuditEventInput {
                category: "model".to_string(),
                event_type: "model.request".to_string(),
                actor: "user_direct".to_string(),
                status: "success".to_string(),
                thread_id: Some("t1".to_string()),
                model: Some("qwen3:4b".to_string()),
                is_local: Some(true),
                destination_host: Some("http://localhost:11434/api/chat".to_string()),
                bytes_sent: Some(120),
                bytes_received: Some(480),
                summary: "=cmd|'bad' test event".to_string(),
                ..Default::default()
            },
        );

        // Insert an event older than 90 days to test retention pruning
        db.with_conn(|conn| {
            let old_ts = now_epoch_ms() - 100 * MS_PER_DAY;
            conn.execute(
                "INSERT INTO audit_events (timestamp_ms, category, event_type, actor, status, summary)
                 VALUES (?1, 'system', 'old.event', 'automatic', 'success', 'ancient')",
                params![old_ts],
            )
            .map_err(|e| e.to_string())?;
            let pruned = prune_locked(conn)?;
            assert_eq!(pruned, 1);
            let meta = read_meta_locked(conn)?;
            assert_eq!(meta.retention_days, 90);
            assert_eq!(meta.max_events, 10_000);
            assert_eq!(meta.pruned_total, 1);
            assert_eq!(meta.last_pruned_count, 1);
            Ok(())
        })
        .expect("prune old event");

        // Deleting the chat removes thread_id and title, marking thread_deleted = true
        db.delete_thread_inner("t1").expect("delete thread");
        db.with_conn(|conn| {
            let (rows, total) = query_events_locked(conn, &AuditListFilter::default())?;
            assert_eq!(total, 1);
            assert_eq!(rows[0].thread_id, None);
            assert_eq!(rows[0].thread_title, None);
            assert!(rows[0].thread_deleted);
            assert_eq!(rows[0].destination_host.as_deref(), Some("localhost:11434"));
            Ok(())
        })
        .expect("verify deleted chat anonymization");

        // Export CSV & JSON
        let csv_path = dir.join("export.csv");
        let json_path = dir.join("export.json");
        assert_eq!(export_to_path(&db, "csv", &csv_path).expect("csv export"), 1);
        assert_eq!(export_to_path(&db, "json", &json_path).expect("json export"), 1);
        let csv_text = std::fs::read_to_string(&csv_path).expect("read csv");
        assert!(csv_text.contains("\"'=cmd|'bad' test event\""));
        assert!(csv_text.contains("Deleted chat"));
        let json_text = std::fs::read_to_string(&json_path).expect("read json");
        assert!(json_text.contains("\"threadDeleted\": true"));

        let _ = std::fs::remove_dir_all(&dir);
    }
}
