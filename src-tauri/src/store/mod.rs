use crate::fixtures::default_rules;
use crate::models::{AppSettings, GroupRule, SnapshotRecord, TabRecord};
use chrono::Utc;
use rusqlite::{params, Connection};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;
use uuid::Uuid;

pub struct AppStore {
    conn: Mutex<Connection>,
}

impl AppStore {
    pub fn open(path: PathBuf) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let conn = Connection::open(path).map_err(|e| e.to_string())?;
        let store = Self {
            conn: Mutex::new(conn),
        };
        store.migrate()?;
        store.seed_defaults()?;
        Ok(store)
    }

    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        let store = Self {
            conn: Mutex::new(conn),
        };
        store.migrate()?;
        store.seed_defaults()?;
        Ok(store)
    }

    fn migrate(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS snapshots (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                created_at TEXT NOT NULL,
                tab_count INTEGER NOT NULL,
                browser_count INTEGER NOT NULL,
                est_memory_saved_mb REAL NOT NULL,
                payload_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS rules (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                pattern TEXT NOT NULL,
                target_group TEXT NOT NULL,
                priority INTEGER NOT NULL,
                enabled INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS tab_embeddings (
                canonical_url TEXT PRIMARY KEY,
                model TEXT NOT NULL,
                dim INTEGER NOT NULL,
                vector_blob BLOB NOT NULL,
                updated_at TEXT NOT NULL
            );
            ",
        )
        .map_err(|e| e.to_string())
    }

    fn seed_defaults(&self) -> Result<(), String> {
        let existing_rules = self.list_rules()?;
        if existing_rules.is_empty() {
            for rule in default_rules() {
                self.upsert_rule(&rule)?;
            }
        }
        Ok(())
    }

    pub fn list_rules(&self) -> Result<Vec<GroupRule>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, pattern, target_group, priority, enabled
                 FROM rules ORDER BY priority DESC, name ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(GroupRule {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    pattern: row.get(2)?,
                    target_group: row.get(3)?,
                    priority: row.get(4)?,
                    enabled: row.get::<_, i32>(5)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;

        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn upsert_rule(&self, rule: &GroupRule) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO rules (id, name, pattern, target_group, priority, enabled)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               pattern = excluded.pattern,
               target_group = excluded.target_group,
               priority = excluded.priority,
               enabled = excluded.enabled",
            params![
                rule.id,
                rule.name,
                rule.pattern,
                rule.target_group,
                rule.priority,
                if rule.enabled { 1 } else { 0 }
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete_rule(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM rules WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn save_snapshot(&self, name: &str, tabs: &[TabRecord]) -> Result<SnapshotRecord, String> {
        let browser_count = tabs
            .iter()
            .map(|t| t.browser)
            .collect::<HashSet<_>>()
            .len();
        let est_memory_saved_mb: f64 = tabs
            .iter()
            .filter(|t| !t.discarded)
            .map(|t| t.est_memory_mb)
            .sum();
        let rounded = (est_memory_saved_mb * 10.0).round() / 10.0;
        let snapshot = SnapshotRecord {
            id: Uuid::new_v4().to_string(),
            name: name.trim().to_string(),
            created_at: Utc::now().to_rfc3339(),
            tab_count: tabs.len(),
            browser_count,
            est_memory_saved_mb: rounded,
            tabs: tabs.to_vec(),
        };
        let payload = serde_json::to_string(&snapshot.tabs).map_err(|e| e.to_string())?;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO snapshots (id, name, created_at, tab_count, browser_count, est_memory_saved_mb, payload_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                snapshot.id,
                snapshot.name,
                snapshot.created_at,
                snapshot.tab_count as i64,
                snapshot.browser_count as i64,
                snapshot.est_memory_saved_mb,
                payload
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(snapshot)
    }

    pub fn list_snapshots(&self) -> Result<Vec<SnapshotRecord>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, created_at, tab_count, browser_count, est_memory_saved_mb, payload_json
                 FROM snapshots ORDER BY created_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                let payload: String = row.get(6)?;
                let tabs: Vec<TabRecord> = serde_json::from_str(&payload).unwrap_or_default();
                Ok(SnapshotRecord {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    created_at: row.get(2)?,
                    tab_count: row.get::<_, i64>(3)? as usize,
                    browser_count: row.get::<_, i64>(4)? as usize,
                    est_memory_saved_mb: row.get(5)?,
                    tabs,
                })
            })
            .map_err(|e| e.to_string())?;

        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn delete_snapshot(&self, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM snapshots WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_settings(&self) -> Result<AppSettings, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT value_json FROM settings WHERE key = 'app_settings'")
            .map_err(|e| e.to_string())?;
        let result: Option<String> = stmt.query_row([], |row| row.get(0)).ok();
        match result {
            Some(json) => Ok(serde_json::from_str(&json).unwrap_or_default()),
            None => Ok(AppSettings::default()),
        }
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<(), String> {
        let json = serde_json::to_string(settings).map_err(|e| e.to_string())?;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO settings (key, value_json) VALUES ('app_settings', ?1)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            params![json],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn upsert_embedding(
        &self,
        canonical_url: &str,
        model: &str,
        vector: &[f32],
    ) -> Result<(), String> {
        let blob = crate::gemini::encode_vector_blob(vector);
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO tab_embeddings (canonical_url, model, dim, vector_blob, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(canonical_url) DO UPDATE SET
               model = excluded.model,
               dim = excluded.dim,
               vector_blob = excluded.vector_blob,
               updated_at = excluded.updated_at",
            params![
                canonical_url,
                model,
                vector.len() as i64,
                blob,
                Utc::now().to_rfc3339()
            ],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn load_all_embeddings(
        &self,
    ) -> Result<std::collections::HashMap<String, Vec<f32>>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT canonical_url, vector_blob FROM tab_embeddings")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                let url: String = row.get(0)?;
                let blob: Vec<u8> = row.get(1)?;
                Ok((url, crate::gemini::decode_vector_blob(&blob)))
            })
            .map_err(|e| e.to_string())?;
        let mut map = std::collections::HashMap::new();
        for row in rows {
            let (url, vec) = row.map_err(|e| e.to_string())?;
            if !vec.is_empty() {
                map.insert(url, vec);
            }
        }
        Ok(map)
    }

    pub fn count_embeddings(&self) -> Result<usize, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM tab_embeddings", [], |row| row.get(0))
            .map_err(|e| e.to_string())?;
        Ok(count.max(0) as usize)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::sample_tabs;

    #[test]
    fn round_trips_snapshots_and_rules() {
        let store = AppStore::open_in_memory().expect("in-memory sqlite");
        let tabs = sample_tabs();
        let saved = store.save_snapshot("Morning session", &tabs[..5]).expect("save");
        let list = store.list_snapshots().expect("list");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, saved.id);
        assert_eq!(list[0].tab_count, 5);
        store.delete_snapshot(&saved.id).expect("delete");
        assert!(store.list_snapshots().expect("list after delete").is_empty());
    }
}
