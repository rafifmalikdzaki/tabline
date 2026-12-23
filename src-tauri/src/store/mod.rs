use crate::cluster::rules::mark_duplicates;
use crate::fixtures::default_rules;
use crate::models::{AppSettings, BrowserKind, GroupRule, SnapshotRecord, TabRecord};
use chrono::Utc;
use rusqlite::{params, Connection};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;
use uuid::Uuid;

fn browser_key(browser: BrowserKind) -> String {
    format!("{:?}", browser).to_ascii_lowercase()
}

pub struct AppStore {
    conn: Mutex<Connection>,
}

impl AppStore {
    pub fn open(path: PathBuf) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let conn = Connection::open(path).map_err(|e| e.to_string())?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;")
            .map_err(|e| e.to_string())?;
        let store = Self {
            conn: Mutex::new(conn),
        };
        store.migrate()?;
        store.seed_defaults()?;
        Ok(store)
    }

    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        conn.execute_batch("PRAGMA busy_timeout = 5000;")
            .map_err(|e| e.to_string())?;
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
            CREATE TABLE IF NOT EXISTS live_tabs (
                id TEXT PRIMARY KEY,
                browser TEXT NOT NULL,
                canonical_url TEXT NOT NULL,
                group_name TEXT,
                payload_json TEXT NOT NULL,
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

    pub fn get_snapshot(&self, id: &str) -> Result<Option<SnapshotRecord>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, name, created_at, tab_count, browser_count, est_memory_saved_mb, payload_json
                 FROM snapshots WHERE id = ?1",
            )
            .map_err(|e| e.to_string())?;
        let mut rows = stmt
            .query_map(params![id], |row| {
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
        match rows.next() {
            Some(row) => Ok(Some(row.map_err(|e| e.to_string())?)),
            None => Ok(None),
        }
    }

    pub fn replace_browser_tabs(
        &self,
        browser: BrowserKind,
        tabs: &[TabRecord],
    ) -> Result<(), String> {
        let bkey = browser_key(browser);
        let now = Utc::now().to_rfc3339();
        let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;

        let mut existing_groups: HashMap<String, String> = HashMap::new();
        {
            let mut stmt = tx
                .prepare(
                    "SELECT canonical_url, group_name FROM live_tabs
                     WHERE browser = ?1 AND group_name IS NOT NULL AND group_name != ''",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![&bkey], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })
                .map_err(|e| e.to_string())?;
            for row in rows {
                let (url, grp) = row.map_err(|e| e.to_string())?;
                existing_groups.insert(url, grp);
            }
        }

        tx.execute("DELETE FROM live_tabs WHERE browser = ?1", params![&bkey])
            .map_err(|e| e.to_string())?;

        {
            let mut insert = tx
                .prepare(
                    "INSERT OR REPLACE INTO live_tabs (id, browser, canonical_url, group_name, payload_json, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                )
                .map_err(|e| e.to_string())?;
            for raw in tabs {
                let mut tab = raw.clone();
                if tab.group_name.as_deref().unwrap_or("").is_empty() {
                    if let Some(prev_group) = existing_groups.get(&tab.canonical_url) {
                        tab.group_name = Some(prev_group.clone());
                    }
                }
                let payload = serde_json::to_string(&tab).map_err(|e| e.to_string())?;
                insert
                    .execute(params![
                        tab.id,
                        bkey,
                        tab.canonical_url,
                        tab.group_name,
                        payload,
                        now
                    ])
                    .map_err(|e| e.to_string())?;
            }
        }

        tx.commit().map_err(|e| e.to_string())
    }

    pub fn replace_all_live_tabs(&self, tabs: &[TabRecord]) -> Result<(), String> {
        let now = Utc::now().to_rfc3339();
        let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM live_tabs", [])
            .map_err(|e| e.to_string())?;
        {
            let mut insert = tx
                .prepare(
                    "INSERT OR REPLACE INTO live_tabs (id, browser, canonical_url, group_name, payload_json, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                )
                .map_err(|e| e.to_string())?;
            for tab in tabs {
                let payload = serde_json::to_string(tab).map_err(|e| e.to_string())?;
                insert
                    .execute(params![
                        tab.id,
                        browser_key(tab.browser),
                        tab.canonical_url,
                        tab.group_name,
                        payload,
                        now
                    ])
                    .map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn load_live_tabs(&self) -> Result<Vec<TabRecord>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT group_name, payload_json FROM live_tabs
                 ORDER BY browser ASC, id ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                let grp: Option<String> = row.get(0)?;
                let payload: String = row.get(1)?;
                Ok((grp, payload))
            })
            .map_err(|e| e.to_string())?;
        let mut tabs = Vec::new();
        for row in rows {
            let (grp, payload) = row.map_err(|e| e.to_string())?;
            if let Ok(mut tab) = serde_json::from_str::<TabRecord>(&payload) {
                tab.group_name = grp;
                tabs.push(tab);
            }
        }
        mark_duplicates(&mut tabs);
        Ok(tabs)
    }

    pub fn update_tab_group(
        &self,
        tab_ids: &[String],
        group_name: Option<&str>,
    ) -> Result<usize, String> {
        if tab_ids.is_empty() {
            return Ok(0);
        }
        let now = Utc::now().to_rfc3339();
        let cleaned = group_name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let mut affected = 0usize;
        for id in tab_ids {
            let existing: Option<String> = tx
                .query_row(
                    "SELECT payload_json FROM live_tabs WHERE id = ?1",
                    params![id],
                    |row| row.get(0),
                )
                .ok();
            let Some(payload) = existing else {
                continue;
            };
            if let Ok(mut tab) = serde_json::from_str::<TabRecord>(&payload) {
                tab.group_name = cleaned.clone();
                let updated = serde_json::to_string(&tab).map_err(|e| e.to_string())?;
                tx.execute(
                    "UPDATE live_tabs SET group_name = ?1, payload_json = ?2, updated_at = ?3 WHERE id = ?4",
                    params![cleaned, updated, now, id],
                )
                .map_err(|e| e.to_string())?;
                affected += 1;
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(affected)
    }

    pub fn mark_tabs_discarded(&self, tab_ids: &[String]) -> Result<(usize, f64), String> {
        if tab_ids.is_empty() {
            return Ok((0, 0.0));
        }
        let now = Utc::now().to_rfc3339();
        let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let mut affected = 0usize;
        let mut saved_mb = 0.0_f64;
        for id in tab_ids {
            let existing: Option<String> = tx
                .query_row(
                    "SELECT payload_json FROM live_tabs WHERE id = ?1",
                    params![id],
                    |row| row.get(0),
                )
                .ok();
            let Some(payload) = existing else {
                continue;
            };
            if let Ok(mut tab) = serde_json::from_str::<TabRecord>(&payload) {
                if !tab.discarded {
                    saved_mb += tab.est_memory_mb;
                    tab.discarded = true;
                    let updated = serde_json::to_string(&tab).map_err(|e| e.to_string())?;
                    tx.execute(
                        "UPDATE live_tabs SET payload_json = ?1, updated_at = ?2 WHERE id = ?3",
                        params![updated, now, id],
                    )
                    .map_err(|e| e.to_string())?;
                    affected += 1;
                }
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok((affected, (saved_mb * 10.0).round() / 10.0))
    }

    pub fn mark_tab_active(&self, tab_id: &str, browser: BrowserKind) -> Result<usize, String> {
        let bkey = browser_key(browser);
        let now = Utc::now().to_rfc3339();
        let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let rows: Vec<(String, String)> = {
            let mut stmt = tx
                .prepare("SELECT id, payload_json FROM live_tabs WHERE browser = ?1")
                .map_err(|e| e.to_string())?;
            let mapped = stmt
                .query_map(params![&bkey], |row| Ok((row.get(0)?, row.get(1)?)))
                .map_err(|e| e.to_string())?;
            mapped.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?
        };
        let mut affected = 0usize;
        for (id, payload) in rows {
            if let Ok(mut tab) = serde_json::from_str::<TabRecord>(&payload) {
                let should_active = id == tab_id;
                if tab.active != should_active || (should_active && (tab.discarded || tab.idle_minutes != 0)) {
                    tab.active = should_active;
                    if should_active {
                        tab.discarded = false;
                        tab.idle_minutes = 0;
                        affected = 1;
                    }
                    let updated = serde_json::to_string(&tab).map_err(|e| e.to_string())?;
                    tx.execute(
                        "UPDATE live_tabs SET payload_json = ?1, updated_at = ?2 WHERE id = ?3",
                        params![updated, now, id],
                    )
                    .map_err(|e| e.to_string())?;
                }
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(affected)
    }

    pub fn delete_live_tabs(&self, tab_ids: &[String]) -> Result<usize, String> {
        if tab_ids.is_empty() {
            return Ok(0);
        }
        let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let mut affected = 0usize;
        for id in tab_ids {
            affected += tx
                .execute("DELETE FROM live_tabs WHERE id = ?1", params![id])
                .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(affected)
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
        let fetched = store.get_snapshot(&saved.id).expect("get").expect("present");
        assert_eq!(fetched.id, saved.id);
        assert_eq!(fetched.tabs.len(), 5);
        store.delete_snapshot(&saved.id).expect("delete");
        assert!(store.list_snapshots().expect("list after delete").is_empty());
        assert!(store.get_snapshot(&saved.id).expect("get after delete").is_none());
    }

    #[test]
    fn live_tabs_persist_and_preserve_groups() {
        let store = AppStore::open_in_memory().expect("in-memory sqlite");
        let tabs = sample_tabs();
        let chrome_tabs: Vec<TabRecord> = tabs
            .iter()
            .filter(|t| t.browser == BrowserKind::Chrome)
            .cloned()
            .collect();
        assert!(!chrome_tabs.is_empty());
        let target_id = chrome_tabs[0].id.clone();
        let target_canonical = chrome_tabs[0].canonical_url.clone();

        store
            .replace_browser_tabs(BrowserKind::Chrome, &chrome_tabs)
            .expect("insert chrome tabs");
        let updated = store
            .update_tab_group(&[target_id.clone()], Some("Morning Research"))
            .expect("assign group");
        assert_eq!(updated, 1);

        // Refreshing tabs without group_name preserves the stored group by canonical_url.
        let mut refreshed = chrome_tabs.clone();
        for t in &mut refreshed {
            t.group_name = None;
        }
        store
            .replace_browser_tabs(BrowserKind::Chrome, &refreshed)
            .expect("refresh chrome tabs");
        let loaded = store.load_live_tabs().expect("load live tabs");
        let found = loaded
            .iter()
            .find(|t| t.canonical_url == target_canonical)
            .expect("tab present");
        assert_eq!(found.group_name.as_deref(), Some("Morning Research"));

        let (discarded, saved_mb) = store
            .mark_tabs_discarded(&[target_id.clone()])
            .expect("mark discarded");
        assert!(discarded == 1 || chrome_tabs[0].discarded);
        assert!(saved_mb >= 0.0);

        store
            .replace_browser_tabs(BrowserKind::Chrome, &[])
            .expect("clear chrome tabs");
        assert!(store.load_live_tabs().expect("after clear").is_empty());
    }

    #[test]
    fn file_store_uses_wal_mode() {
        let tmp_dir = std::env::temp_dir().join(format!("tabline-wal-test-{}", Uuid::new_v4()));
        let db_path = tmp_dir.join("tabline.db");
        let store = AppStore::open(db_path.clone()).expect("open file store");
        let mode: String = store
            .conn
            .lock()
            .expect("lock")
            .query_row("PRAGMA journal_mode;", [], |row| row.get(0))
            .expect("pragma");
        assert_eq!(mode.to_ascii_lowercase(), "wal");
        drop(store);
        let _ = std::fs::remove_dir_all(&tmp_dir);
    }
}
