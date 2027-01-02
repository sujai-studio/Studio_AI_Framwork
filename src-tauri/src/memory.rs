use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

use crate::attachments::AttachmentsState;
use crate::audit::{log_event, AuditEventInput, DEFAULT_MAX_EVENTS, DEFAULT_RETENTION_DAYS};

pub struct MemoryDb {
    conn: Mutex<Connection>,
}

const LATEST_SCHEMA_VERSION: i64 = 2;

#[derive(Debug, Clone, Serialize)]
pub struct MemoryRecord {
    pub id: i64,
    pub key: String,
    pub content: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatThreadRecord {
    pub id: String,
    pub title: String,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessageRecord {
    pub id: String,
    pub thread_id: String,
    pub role: String,
    pub content: String,
    pub thinking: Option<String>,
    pub thinking_ms: Option<i64>,
    pub status: String,
    pub model: Option<String>,
    pub steps_json: Option<String>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LegacyChatMessageInput {
    pub id: String,
    pub role: String,
    pub content: String,
    pub thinking: Option<String>,
    pub thinking_ms: Option<i64>,
    pub status: String,
    pub model: Option<String>,
    pub steps_json: Option<String>,
    pub created_at: i64,
}

fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

impl MemoryDb {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|err| format!("Failed to create memory directory: {err}"))?;
        }

        let db_existed_with_data = path
            .metadata()
            .map(|m| m.is_file() && m.len() > 0)
            .unwrap_or(false);

        let conn = Connection::open(path)
            .map_err(|err| format!("Failed to open SQLite memory database: {err}"))?;

        conn.execute_batch("PRAGMA foreign_keys = ON;")
            .map_err(|err| format!("Failed to enable SQLite foreign keys: {err}"))?;

        let current_version: i64 = conn
            .query_row("PRAGMA user_version;", [], |row| row.get(0))
            .map_err(|err| format!("Failed to read SQLite schema version: {err}"))?;

        if current_version < LATEST_SCHEMA_VERSION {
            if current_version == 0 && db_existed_with_data {
                let backup_path = path.with_file_name("memory.db.bak-v2");
                if !backup_path.exists() {
                    let _ = std::fs::copy(path, &backup_path);
                }
            }

            Self::apply_migrations(&conn, current_version)?;
        }

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn apply_migrations(conn: &Connection, from_version: i64) -> Result<(), String> {
        // Baseline 2.0.x tables (idempotent so fresh DBs and existing 2.0.x DBs both work).
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                key TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS chat_threads (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS chat_messages (
                id TEXT PRIMARY KEY,
                thread_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                thinking TEXT,
                thinking_ms INTEGER,
                status TEXT NOT NULL,
                model TEXT,
                steps_json TEXT,
                created_at INTEGER NOT NULL,
                FOREIGN KEY (thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE
            );",
        )
        .map_err(|err| format!("Failed to initialize baseline SQLite tables: {err}"))?;

        if from_version < 1 {
            conn.execute_batch(
                "BEGIN IMMEDIATE;
                CREATE TABLE IF NOT EXISTS chat_attachments (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    kind TEXT NOT NULL,
                    mime TEXT NOT NULL,
                    size_bytes INTEGER NOT NULL,
                    sha256 TEXT NOT NULL,
                    storage_rel_path TEXT NOT NULL,
                    extracted_text TEXT,
                    char_count INTEGER NOT NULL DEFAULT 0,
                    truncated INTEGER NOT NULL DEFAULT 0,
                    status TEXT NOT NULL DEFAULT 'staged',
                    created_at INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS message_attachments (
                    message_id TEXT NOT NULL,
                    attachment_id TEXT NOT NULL,
                    position INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (message_id, attachment_id),
                    FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE,
                    FOREIGN KEY (attachment_id) REFERENCES chat_attachments(id) ON DELETE CASCADE
                );
                CREATE INDEX IF NOT EXISTS idx_chat_attachments_status_created
                    ON chat_attachments(status, created_at);
                PRAGMA user_version = 1;
                COMMIT;",
            )
            .map_err(|err| format!("Failed to apply SQLite migration v1: {err}"))?;
        }

        if from_version < 2 {
            let now = now_epoch_ms();
            conn.execute_batch(
                "BEGIN IMMEDIATE;
                CREATE TABLE IF NOT EXISTS audit_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    timestamp_ms INTEGER NOT NULL,
                    category TEXT NOT NULL,
                    event_type TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    status TEXT NOT NULL,
                    thread_id TEXT,
                    thread_deleted INTEGER NOT NULL DEFAULT 0,
                    model TEXT,
                    is_local INTEGER,
                    destination_host TEXT,
                    target_path TEXT,
                    bytes_sent INTEGER,
                    bytes_received INTEGER,
                    duration_ms INTEGER,
                    summary TEXT NOT NULL,
                    error_code TEXT
                );
                CREATE INDEX IF NOT EXISTS idx_audit_events_ts ON audit_events(timestamp_ms DESC);
                CREATE INDEX IF NOT EXISTS idx_audit_events_thread ON audit_events(thread_id);
                CREATE INDEX IF NOT EXISTS idx_audit_events_cat_type ON audit_events(category, event_type);
                CREATE INDEX IF NOT EXISTS idx_audit_events_dest ON audit_events(destination_host);
                CREATE TABLE IF NOT EXISTS audit_meta (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    retention_days INTEGER NOT NULL DEFAULT 90,
                    max_events INTEGER NOT NULL DEFAULT 10000,
                    recording_started_at INTEGER NOT NULL,
                    last_pruned_at INTEGER,
                    last_pruned_count INTEGER NOT NULL DEFAULT 0,
                    pruned_total INTEGER NOT NULL DEFAULT 0
                );
                PRAGMA user_version = 2;
                COMMIT;",
            )
            .map_err(|err| format!("Failed to apply SQLite migration v2: {err}"))?;
            conn.execute(
                "INSERT OR IGNORE INTO audit_meta (id, retention_days, max_events, recording_started_at, last_pruned_at, last_pruned_count, pruned_total)
                 VALUES (1, ?1, ?2, ?3, NULL, 0, 0)",
                params![DEFAULT_RETENTION_DAYS, DEFAULT_MAX_EVENTS, now],
            )
            .map_err(|err| format!("Failed to seed audit metadata: {err}"))?;
        }

        Ok(())
    }

    pub fn with_conn<T, F>(&self, f: F) -> Result<T, String>
    where
        F: FnOnce(&Connection) -> Result<T, String>,
    {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Memory database lock poisoned".to_string())?;
        f(&conn)
    }

    #[cfg(test)]
    pub fn schema_version(&self) -> Result<i64, String> {
        self.with_conn(|conn| {
            conn.query_row("PRAGMA user_version;", [], |row| row.get(0))
                .map_err(|err| format!("Failed to read SQLite schema version: {err}"))
        })
    }

    pub fn list_memories_inner(&self) -> Result<Vec<MemoryRecord>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Memory database lock poisoned".to_string())?;

        let mut stmt = conn
            .prepare("SELECT id, key, content, created_at, updated_at FROM memories ORDER BY updated_at DESC")
            .map_err(|err| format!("Failed to prepare memory query: {err}"))?;

        let rows = stmt
            .query_map([], |row| {
                Ok(MemoryRecord {
                    id: row.get(0)?,
                    key: row.get(1)?,
                    content: row.get(2)?,
                    created_at: row.get(3)?,
                    updated_at: row.get(4)?,
                })
            })
            .map_err(|err| format!("Failed to query memories: {err}"))?;

        let mut records = Vec::new();
        for row in rows {
            records.push(row.map_err(|err| format!("Failed to read memory row: {err}"))?);
        }
        Ok(records)
    }

    pub fn save_memory_inner(&self, key: &str, content: &str) -> Result<MemoryRecord, String> {
        let trimmed_key = key.trim();
        let trimmed_content = content.trim();
        if trimmed_key.is_empty() || trimmed_content.is_empty() {
            return Err("Memory key and content cannot be empty.".to_string());
        }

        let now = now_epoch_ms();
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Memory database lock poisoned".to_string())?;

        conn.execute(
            "INSERT INTO memories (key, content, created_at, updated_at) VALUES (?1, ?2, ?3, ?4)",
            params![trimmed_key, trimmed_content, now, now],
        )
        .map_err(|err| format!("Failed to save memory: {err}"))?;

        let id = conn.last_insert_rowid();
        Ok(MemoryRecord {
            id,
            key: trimmed_key.to_string(),
            content: trimmed_content.to_string(),
            created_at: now,
            updated_at: now,
        })
    }

    pub fn delete_thread_inner(&self, id: &str) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| "Memory database lock poisoned".to_string())?;
        // Remove the deleted chat's ID and title link while keeping the anonymized security record.
        let _ = conn.execute(
            "UPDATE audit_events SET thread_id = NULL, thread_deleted = 1 WHERE thread_id = ?1",
            params![id],
        );
        conn.execute("DELETE FROM chat_threads WHERE id = ?1", params![id])
            .map_err(|err| format!("Failed to delete thread: {err}"))?;
        Ok(())
    }

    pub fn clear_memories_inner(&self) -> Result<(), String> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| "Memory database lock poisoned".to_string())?;

        let tx = conn
            .transaction()
            .map_err(|err| format!("Failed to start memory clear transaction: {err}"))?;
        tx.execute("DELETE FROM memories", [])
            .map_err(|err| format!("Failed to clear memories: {err}"))?;
        tx.commit()
            .map_err(|err| format!("Failed to commit memory clear transaction: {err}"))?;

        Ok(())
    }
}

#[tauri::command]
pub fn memory_list(db: State<MemoryDb>) -> Result<Vec<MemoryRecord>, String> {
    db.list_memories_inner()
}

#[tauri::command]
pub fn memory_save(
    db: State<MemoryDb>,
    key: String,
    content: String,
) -> Result<MemoryRecord, String> {
    let saved = db.save_memory_inner(&key, &content)?;
    log_event(
        &db,
        AuditEventInput {
            category: "memory".to_string(),
            event_type: "memory.saved".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            summary: format!("Saved memory key \"{}\"", saved.key),
            ..Default::default()
        },
    );
    Ok(saved)
}

#[tauri::command]
pub fn memory_update(
    db: State<MemoryDb>,
    id: i64,
    key: String,
    content: String,
) -> Result<MemoryRecord, String> {
    let trimmed_key = key.trim();
    let trimmed_content = content.trim();
    if trimmed_key.is_empty() || trimmed_content.is_empty() {
        return Err("Memory key and content cannot be empty.".to_string());
    }

    let now = now_epoch_ms();
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Memory database lock poisoned".to_string())?;

    let affected = conn
        .execute(
            "UPDATE memories SET key = ?1, content = ?2, updated_at = ?3 WHERE id = ?4",
            params![trimmed_key, trimmed_content, now, id],
        )
        .map_err(|err| format!("Failed to update memory: {err}"))?;

    if affected == 0 {
        return Err(format!("Memory #{id} not found."));
    }

    let created_at: i64 = conn
        .query_row(
            "SELECT created_at FROM memories WHERE id = ?1",
            params![id],
            |row| row.get(0),
        )
        .unwrap_or(now);

    log_event(
        &db,
        AuditEventInput {
            category: "memory".to_string(),
            event_type: "memory.updated".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            summary: format!("Updated memory key \"{trimmed_key}\""),
            ..Default::default()
        },
    );

    Ok(MemoryRecord {
        id,
        key: trimmed_key.to_string(),
        content: trimmed_content.to_string(),
        created_at,
        updated_at: now,
    })
}

#[tauri::command]
pub fn memory_delete(db: State<MemoryDb>, id: i64) -> Result<(), String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Memory database lock poisoned".to_string())?;

    conn.execute("DELETE FROM memories WHERE id = ?1", params![id])
        .map_err(|err| format!("Failed to delete memory: {err}"))?;
    drop(conn);

    log_event(
        &db,
        AuditEventInput {
            category: "memory".to_string(),
            event_type: "memory.deleted".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            summary: format!("Deleted memory entry #{id}"),
            ..Default::default()
        },
    );

    Ok(())
}

#[tauri::command]
pub fn memory_clear(db: State<MemoryDb>) -> Result<(), String> {
    db.clear_memories_inner()?;
    log_event(
        &db,
        AuditEventInput {
            category: "memory".to_string(),
            event_type: "memory.cleared".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            summary: "Cleared all saved memories".to_string(),
            ..Default::default()
        },
    );
    Ok(())
}

#[tauri::command]
pub fn memory_search(
    db: State<MemoryDb>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<MemoryRecord>, String> {
    let max_results = limit.unwrap_or(6).min(20);
    let tokens: Vec<String> = query
        .split_whitespace()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| s.len() >= 2)
        .take(6)
        .collect();

    let all = db.list_memories_inner()?;
    if tokens.is_empty() {
        return Ok(all.into_iter().take(max_results).collect());
    }

    let mut scored: Vec<(usize, MemoryRecord)> = all
        .into_iter()
        .filter_map(|rec| {
            let haystack = format!("{} {}", rec.key.to_lowercase(), rec.content.to_lowercase());
            let score = tokens.iter().filter(|tok| haystack.contains(tok.as_str())).count();
            if score > 0 {
                Some((score, rec))
            } else {
                None
            }
        })
        .collect();

    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.updated_at.cmp(&a.1.updated_at)));
    Ok(scored.into_iter().take(max_results).map(|(_, rec)| rec).collect())
}

#[tauri::command]
pub fn chat_list_threads(db: State<MemoryDb>) -> Result<Vec<ChatThreadRecord>, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Memory database lock poisoned".to_string())?;

    let mut stmt = conn
        .prepare("SELECT id, title, created_at, updated_at FROM chat_threads ORDER BY updated_at DESC")
        .map_err(|err| format!("Failed to prepare thread query: {err}"))?;

    let rows = stmt
        .query_map([], |row| {
            Ok(ChatThreadRecord {
                id: row.get(0)?,
                title: row.get(1)?,
                created_at: row.get(2)?,
                updated_at: row.get(3)?,
            })
        })
        .map_err(|err| format!("Failed to query threads: {err}"))?;

    let mut threads = Vec::new();
    for row in rows {
        threads.push(row.map_err(|err| format!("Failed to read thread row: {err}"))?);
    }
    Ok(threads)
}

#[tauri::command]
pub fn chat_create_thread(
    db: State<MemoryDb>,
    id: String,
    title: String,
) -> Result<ChatThreadRecord, String> {
    let now = now_epoch_ms();
    let clean_title = if title.trim().is_empty() {
        "New Chat".to_string()
    } else {
        title.trim().to_string()
    };

    let conn = db
        .conn
        .lock()
        .map_err(|_| "Memory database lock poisoned".to_string())?;

    conn.execute(
        "INSERT OR IGNORE INTO chat_threads (id, title, created_at, updated_at) VALUES (?1, ?2, ?3, ?4)",
        params![id, clean_title, now, now],
    )
    .map_err(|err| format!("Failed to create thread: {err}"))?;

    Ok(ChatThreadRecord {
        id,
        title: clean_title,
        created_at: now,
        updated_at: now,
    })
}

#[tauri::command]
pub fn chat_rename_thread(db: State<MemoryDb>, id: String, title: String) -> Result<(), String> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err("Thread title cannot be empty.".to_string());
    }
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Memory database lock poisoned".to_string())?;
    conn.execute(
        "UPDATE chat_threads SET title = ?1, updated_at = ?2 WHERE id = ?3",
        params![trimmed, now_epoch_ms(), id],
    )
    .map_err(|err| format!("Failed to rename thread: {err}"))?;
    Ok(())
}

#[tauri::command]
pub fn chat_delete_thread(
    db: State<MemoryDb>,
    attachments: State<AttachmentsState>,
    id: String,
) -> Result<(), String> {
    db.delete_thread_inner(&id)?;
    let _ = attachments.gc_orphans_inner(&db);
    Ok(())
}

#[tauri::command]
pub fn chat_get_messages(
    db: State<MemoryDb>,
    thread_id: String,
) -> Result<Vec<ChatMessageRecord>, String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Memory database lock poisoned".to_string())?;

    let mut stmt = conn
        .prepare(
            "SELECT id, thread_id, role, content, thinking, thinking_ms, status, model, steps_json, created_at
             FROM chat_messages WHERE thread_id = ?1 ORDER BY created_at ASC",
        )
        .map_err(|err| format!("Failed to prepare message query: {err}"))?;

    let rows = stmt
        .query_map(params![thread_id], |row| {
            Ok(ChatMessageRecord {
                id: row.get(0)?,
                thread_id: row.get(1)?,
                role: row.get(2)?,
                content: row.get(3)?,
                thinking: row.get(4)?,
                thinking_ms: row.get(5)?,
                status: row.get(6)?,
                model: row.get(7)?,
                steps_json: row.get(8)?,
                created_at: row.get(9)?,
            })
        })
        .map_err(|err| format!("Failed to query messages: {err}"))?;

    let mut messages = Vec::new();
    for row in rows {
        messages.push(row.map_err(|err| format!("Failed to read message row: {err}"))?);
    }
    Ok(messages)
}

#[tauri::command]
pub fn chat_upsert_message(db: State<MemoryDb>, message: ChatMessageRecord) -> Result<(), String> {
    let conn = db
        .conn
        .lock()
        .map_err(|_| "Memory database lock poisoned".to_string())?;

    conn.execute(
        "INSERT INTO chat_messages (id, thread_id, role, content, thinking, thinking_ms, status, model, steps_json, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
         ON CONFLICT(id) DO UPDATE SET
           content = excluded.content,
           thinking = excluded.thinking,
           thinking_ms = excluded.thinking_ms,
           status = excluded.status,
           model = excluded.model,
           steps_json = excluded.steps_json",
        params![
            message.id,
            message.thread_id,
            message.role,
            message.content,
            message.thinking,
            message.thinking_ms,
            message.status,
            message.model,
            message.steps_json,
            message.created_at
        ],
    )
    .map_err(|err| format!("Failed to save chat message: {err}"))?;

    conn.execute(
        "UPDATE chat_threads SET updated_at = ?1 WHERE id = ?2",
        params![now_epoch_ms(), message.thread_id],
    )
    .map_err(|err| format!("Failed to update thread timestamp: {err}"))?;

    Ok(())
}

#[tauri::command]
pub fn chat_clear_thread(
    db: State<MemoryDb>,
    attachments: State<AttachmentsState>,
    thread_id: String,
) -> Result<(), String> {
    {
        let conn = db
            .conn
            .lock()
            .map_err(|_| "Memory database lock poisoned".to_string())?;
        conn.execute(
            "DELETE FROM chat_messages WHERE thread_id = ?1",
            params![thread_id],
        )
        .map_err(|err| format!("Failed to clear thread messages: {err}"))?;
    }
    let _ = attachments.gc_orphans_inner(&db);
    Ok(())
}

#[tauri::command]
pub fn chat_migrate_legacy(
    db: State<MemoryDb>,
    messages: Vec<LegacyChatMessageInput>,
) -> Result<Option<ChatThreadRecord>, String> {
    if messages.is_empty() {
        return Ok(None);
    }

    let now = now_epoch_ms();
    let thread_id = format!("migrated-{now}");
    let mut conn = db
        .conn
        .lock()
        .map_err(|_| "Memory database lock poisoned".to_string())?;

    let tx = conn
        .transaction()
        .map_err(|err| format!("Failed to start migration transaction: {err}"))?;

    tx.execute(
        "INSERT INTO chat_threads (id, title, created_at, updated_at) VALUES (?1, ?2, ?3, ?4)",
        params![thread_id, "Migrated Chat", now, now],
    )
    .map_err(|err| format!("Failed to create migrated thread: {err}"))?;

    for msg in messages {
        tx.execute(
            "INSERT OR IGNORE INTO chat_messages (id, thread_id, role, content, thinking, thinking_ms, status, model, steps_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                msg.id,
                thread_id,
                msg.role,
                msg.content,
                msg.thinking,
                msg.thinking_ms,
                msg.status,
                msg.model,
                msg.steps_json,
                msg.created_at
            ],
        )
        .map_err(|err| format!("Failed to migrate message: {err}"))?;
    }

    tx.commit()
        .map_err(|err| format!("Failed to commit migration transaction: {err}"))?;

    Ok(Some(ChatThreadRecord {
        id: thread_id,
        title: "Migrated Chat".to_string(),
        created_at: now,
        updated_at: now,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env::temp_dir;

    #[test]
    fn sqlite_memory_crud_and_atomic_clear() {
        let path = temp_dir().join(format!("studio_ai_mem_test_{}.db", now_epoch_ms()));
        let db = MemoryDb::open(&path).expect("open sqlite db");

        let saved = db.save_memory_inner("stack", "Tauri 2 + React").expect("save");
        assert_eq!(saved.key, "stack");

        let list = db.list_memories_inner().expect("list");
        assert_eq!(list.len(), 1);

        db.clear_memories_inner().expect("atomic clear");
        let after = db.list_memories_inner().expect("list after clear");
        assert!(after.is_empty());

        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn migration_v1_preserves_legacy_v2_data_creates_backup_and_is_idempotent() {
        let dir = temp_dir().join(format!("studio_ai_mig_test_{}", now_epoch_ms()));
        let _ = std::fs::create_dir_all(&dir);
        let db_path = dir.join("memory.db");
        let backup_path = dir.join("memory.db.bak-v2");

        // Create a real 2.0.x schema database (user_version = 0) with existing rows.
        {
            let conn = Connection::open(&db_path).expect("create legacy db");
            conn.execute_batch(
                "CREATE TABLE memories (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
                 CREATE TABLE chat_threads (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
                 CREATE TABLE chat_messages (id TEXT PRIMARY KEY, thread_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, thinking TEXT, thinking_ms INTEGER, status TEXT NOT NULL, model TEXT, steps_json TEXT, created_at INTEGER NOT NULL);
                 INSERT INTO memories (key, content, created_at, updated_at) VALUES ('lang', 'Tamil & English', 100, 100);
                 INSERT INTO chat_threads (id, title, created_at, updated_at) VALUES ('t1', 'Legacy Thread', 200, 200);
                 INSERT INTO chat_messages (id, thread_id, role, content, status, created_at) VALUES ('m1', 't1', 'user', 'Hello 2.0.2', 'complete', 201);"
            ).expect("seed legacy db");
        }

        // Open with v3 MemoryDb -> backs up and migrates to latest version.
        {
            let db = MemoryDb::open(&db_path).expect("migrate legacy db");
            assert_eq!(db.schema_version().expect("version"), LATEST_SCHEMA_VERSION);
            assert!(backup_path.is_file(), "expected memory.db.bak-v2 backup");
            let mems = db.list_memories_inner().expect("list memories");
            assert_eq!(mems.len(), 1);
            assert_eq!(mems[0].key, "lang");
            db.with_conn(|conn| {
                let count: i64 = conn
                    .query_row("SELECT COUNT(*) FROM chat_attachments", [], |r| r.get(0))
                    .map_err(|e| e.to_string())?;
                assert_eq!(count, 0);
                let audit_count: i64 = conn
                    .query_row("SELECT COUNT(*) FROM audit_events", [], |r| r.get(0))
                    .map_err(|e| e.to_string())?;
                assert_eq!(audit_count, 0);
                let msg_count: i64 = conn
                    .query_row("SELECT COUNT(*) FROM chat_messages", [], |r| r.get(0))
                    .map_err(|e| e.to_string())?;
                assert_eq!(msg_count, 1);
                Ok(())
            })
            .expect("verify tables");
        }

        let backup_len_first = std::fs::metadata(&backup_path).expect("backup meta").len();

        // Re-opening is idempotent and does not fail or delete backup.
        {
            let db = MemoryDb::open(&db_path).expect("reopen migrated db");
            assert_eq!(db.schema_version().expect("version"), LATEST_SCHEMA_VERSION);
            assert_eq!(
                std::fs::metadata(&backup_path).expect("backup meta").len(),
                backup_len_first
            );
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn fresh_db_opens_at_latest_version_without_backup() {
        let dir = temp_dir().join(format!("studio_ai_fresh_test_{}", now_epoch_ms()));
        let _ = std::fs::create_dir_all(&dir);
        let db_path = dir.join("memory.db");
        let backup_path = dir.join("memory.db.bak-v2");

        let db = MemoryDb::open(&db_path).expect("open fresh db");
        assert_eq!(db.schema_version().expect("version"), LATEST_SCHEMA_VERSION);
        assert!(!backup_path.exists());

        let _ = std::fs::remove_dir_all(&dir);
    }
}
