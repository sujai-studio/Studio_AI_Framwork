use rusqlite::{params, Connection};
use serde::Serialize;
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

pub struct MemoryDb {
    conn: Mutex<Connection>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MemoryRecord {
    pub id: i64,
    pub key: String,
    pub content: String,
    pub created_at: i64,
    pub updated_at: i64,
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

        let conn = Connection::open(path)
            .map_err(|err| format!("Failed to open SQLite memory database: {err}"))?;

        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                key TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );",
        )
        .map_err(|err| format!("Failed to initialize memories table: {err}"))?;

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }
}

#[tauri::command]
pub fn memory_list(db: State<MemoryDb>) -> Result<Vec<MemoryRecord>, String> {
    let conn = db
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

#[tauri::command]
pub fn memory_save(
    db: State<MemoryDb>,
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

    Ok(())
}

#[tauri::command]
pub fn memory_clear(db: State<MemoryDb>) -> Result<(), String> {
    let mut conn = db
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

    let all = memory_list(db)?;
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
