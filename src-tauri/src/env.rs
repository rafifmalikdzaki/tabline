use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
pub struct EnvConfig {
    pub gemini_api_key: Option<String>,
    pub gemini_decision_model: String,
    pub gemini_embedding_model: String,
    pub gemini_lite_model: String,
    pub elasticsearch_url: String,
    pub elasticsearch_index: String,
}

fn parse_dotenv_file(path: &Path, map: &mut HashMap<String, String>) {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return;
    };
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let Some((k, v)) = trimmed.split_once('=') else {
            continue;
        };
        let key = k.trim().to_string();
        let val = v.trim().trim_matches('"').trim_matches('\'').to_string();
        if !key.is_empty() && !val.is_empty() {
            map.entry(key).or_insert(val);
        }
    }
}

pub fn load_env_config() -> EnvConfig {
    let mut map: HashMap<String, String> = HashMap::new();

    for key in [
        "GEMINI_API_KEY",
        "GEMINI_DECISION_MODEL",
        "GEMINI_EMBEDDING_MODEL",
        "GEMINI_LITE_MODEL",
        "ELASTICSEARCH_URL",
        "ELASTICSEARCH_INDEX",
    ] {
        if let Ok(val) = std::env::var(key) {
            let trimmed = val.trim().to_string();
            if !trimmed.is_empty() {
                map.insert(key.to_string(), trimmed);
            }
        }
    }

    let mut candidates: Vec<PathBuf> = vec![PathBuf::from(".env"), PathBuf::from("../.env")];
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join(".env"));
        if let Some(parent) = cwd.parent() {
            candidates.push(parent.join(".env"));
        }
    }
    for path in candidates {
        parse_dotenv_file(&path, &mut map);
    }

    EnvConfig {
        gemini_api_key: map.remove("GEMINI_API_KEY"),
        gemini_decision_model: map
            .remove("GEMINI_DECISION_MODEL")
            .unwrap_or_else(|| "gemini-decision-2".to_string()),
        gemini_embedding_model: map
            .remove("GEMINI_EMBEDDING_MODEL")
            .unwrap_or_else(|| "gemini-embedding-2".to_string()),
        gemini_lite_model: map
            .remove("GEMINI_LITE_MODEL")
            .unwrap_or_else(|| "gemini-flash-lite-latest".to_string()),
        elasticsearch_url: map
            .remove("ELASTICSEARCH_URL")
            .unwrap_or_else(|| "http://127.0.0.1:9200".to_string()),
        elasticsearch_index: map
            .remove("ELASTICSEARCH_INDEX")
            .unwrap_or_else(|| "tabline-tabs".to_string()),
    }
}
