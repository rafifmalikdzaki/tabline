use crate::gemini::vector_cosine;
use crate::models::{SearchEngineMode, SearchHit, SearchResponse, TabRecord};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

#[derive(Debug, Deserialize)]
struct EsSearchResponse {
    hits: EsHitsEnvelope,
}

#[derive(Debug, Deserialize)]
struct EsHitsEnvelope {
    hits: Vec<EsHit>,
}

#[derive(Debug, Deserialize)]
struct EsHit {
    #[serde(rename = "_id")]
    id: String,
    #[serde(rename = "_score")]
    score: Option<f64>,
}

pub async fn probe_elasticsearch(base_url: &str) -> bool {
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_millis(1200))
        .build()
    else {
        return false;
    };
    let url = format!("{}/_cluster/health", base_url.trim_end_matches('/'));
    client
        .get(url)
        .send()
        .await
        .map(|r| r.status().is_success())
        .unwrap_or(false)
}

pub async fn index_tabs_in_elasticsearch(
    base_url: &str,
    index: &str,
    tabs: &[TabRecord],
) -> Result<usize, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let root = base_url.trim_end_matches('/');
    let idx_url = format!("{root}/{index}");

    // Create index if missing (ignore 400 resource_already_exists).
    let _ = client
        .put(&idx_url)
        .json(&serde_json::json!({
            "mappings": {
                "properties": {
                    "id": { "type": "keyword" },
                    "browser": { "type": "keyword" },
                    "title": { "type": "text" },
                    "domain": { "type": "text" },
                    "url": { "type": "text" },
                    "groupName": { "type": "text" },
                    "idleMinutes": { "type": "integer" },
                    "estMemoryMb": { "type": "float" },
                    "discarded": { "type": "boolean" }
                }
            }
        }))
        .send()
        .await;

    if tabs.is_empty() {
        return Ok(0);
    }

    let mut ndjson = String::new();
    for tab in tabs {
        ndjson.push_str(&format!(
            "{{\"index\":{{\"_index\":\"{index}\",\"_id\":\"{}\"}}}}\n",
            tab.id
        ));
        let doc = serde_json::json!({
            "id": tab.id,
            "browser": format!("{:?}", tab.browser).to_ascii_lowercase(),
            "title": tab.title,
            "domain": tab.domain,
            "url": tab.url,
            "groupName": tab.group_name.clone().unwrap_or_default(),
            "idleMinutes": tab.idle_minutes,
            "estMemoryMb": tab.est_memory_mb,
            "discarded": tab.discarded
        });
        ndjson.push_str(&doc.to_string());
        ndjson.push('\n');
    }

    let resp = client
        .post(format!("{root}/_bulk?refresh=wait_for"))
        .header("Content-Type", "application/x-ndjson")
        .body(ndjson)
        .send()
        .await
        .map_err(|e| format!("Elasticsearch bulk index failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Elasticsearch bulk HTTP {}", resp.status()));
    }
    Ok(tabs.len())
}

pub async fn query_elasticsearch(
    base_url: &str,
    index: &str,
    query: &str,
    limit: usize,
) -> Result<Vec<(String, f64)>, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let url = format!("{}/{index}/_search", base_url.trim_end_matches('/'));
    let body = serde_json::json!({
        "size": limit,
        "query": {
            "multi_match": {
                "query": query,
                "fields": ["title^3", "domain^2", "groupName^2", "url"],
                "fuzziness": "AUTO"
            }
        }
    });

    let resp = client
        .post(url)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Elasticsearch query failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Elasticsearch search HTTP {}", resp.status()));
    }

    let parsed: EsSearchResponse = resp
        .json()
        .await
        .map_err(|e| format!("Invalid ES response: {e}"))?;

    Ok(parsed
        .hits
        .hits
        .into_iter()
        .map(|h| (h.id, h.score.unwrap_or(0.0)))
        .collect())
}

fn tokenize(text: &str) -> Vec<String> {
    text.to_ascii_lowercase()
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| t.len() >= 2)
        .map(|s| s.to_string())
        .collect()
}

fn levenshtein(a: &str, b: &str) -> usize {
    let ab: Vec<char> = a.chars().collect();
    let bb: Vec<char> = b.chars().collect();
    if ab.is_empty() {
        return bb.len();
    }
    if bb.is_empty() {
        return ab.len();
    }
    let mut prev: Vec<usize> = (0..=bb.len()).collect();
    let mut curr = vec![0; bb.len() + 1];
    for (i, &ca) in ab.iter().enumerate() {
        curr[0] = i + 1;
        for (j, &cb) in bb.iter().enumerate() {
            let cost = if ca == cb { 0 } else { 1 };
            curr[j + 1] = (prev[j + 1] + 1).min(curr[j] + 1).min(prev[j] + cost);
        }
        std::mem::swap(&mut prev, &mut curr);
    }
    prev[bb.len()]
}

fn fuzzy_match_ratio(query_tok: &str, doc_tok: &str) -> f64 {
    if doc_tok == query_tok {
        return 1.0;
    }
    if doc_tok.contains(query_tok) {
        return 0.92;
    }
    if query_tok.len() < 4 || doc_tok.len() < 4 {
        return 0.0;
    }
    let max_dist = if query_tok.len() >= 7 { 2 } else { 1 };
    if query_tok.len().abs_diff(doc_tok.len()) > max_dist {
        return 0.0;
    }
    let dist = levenshtein(query_tok, doc_tok);
    if dist <= max_dist {
        let max_len = query_tok.len().max(doc_tok.len()) as f64;
        (1.0 - (dist as f64 / max_len)).max(0.5) * 0.85
    } else {
        0.0
    }
}

/// Fuzzy BM25 fallback matching exact, substring, and typo-tolerant tokens.
pub fn local_bm25_search(tabs: &[TabRecord], query: &str, limit: usize) -> Vec<(String, f64, Vec<String>)> {
    let q_terms: Vec<String> = tokenize(query);
    if q_terms.is_empty() {
        return tabs
            .iter()
            .take(limit)
            .map(|t| (t.id.clone(), 0.0, Vec::new()))
            .collect();
    }

    let docs: Vec<Vec<String>> = tabs
        .iter()
        .map(|t| {
            tokenize(&format!(
                "{} {} {} {} {}",
                t.title,
                t.title,
                t.domain,
                t.group_name.clone().unwrap_or_default(),
                t.url
            ))
        })
        .collect();

    let n = docs.len().max(1) as f64;
    let avgdl = (docs.iter().map(|d| d.len()).sum::<usize>() as f64 / n).max(1.0);
    let mut df: HashMap<String, usize> = HashMap::new();
    for doc in &docs {
        let uniq: HashSet<&String> = doc.iter().collect();
        for term in uniq {
            *df.entry(term.clone()).or_insert(0) += 1;
        }
    }

    let k1 = 1.2_f64;
    let b = 0.75_f64;
    let mut scored = Vec::new();

    for (idx, doc) in docs.iter().enumerate() {
        let dl = doc.len() as f64;
        let mut score = 0.0_f64;
        let mut matched = Vec::new();
        for q in &q_terms {
            let mut tf = 0.0_f64;
            let mut best_token: Option<&str> = None;
            let mut best_ratio = 0.0_f64;
            for tok in doc {
                let r = fuzzy_match_ratio(q, tok);
                if r > 0.0 {
                    tf += r;
                    if r > best_ratio {
                        best_ratio = r;
                        best_token = Some(tok.as_str());
                    }
                }
            }
            if tf == 0.0 {
                continue;
            }
            if let Some(tok) = best_token {
                if best_ratio < 0.9 && tok != q {
                    matched.push(format!("fuzzy:{q}->{tok}"));
                } else {
                    matched.push(q.clone());
                }
            }
            let doc_freq = *df.get(q).unwrap_or(&1) as f64;
            let idf = ((n - doc_freq + 0.5) / (doc_freq + 0.5) + 1.0).ln().max(0.1);
            let denom = tf + k1 * (1.0 - b + b * dl / avgdl);
            score += idf * (tf * (k1 + 1.0) / denom);
        }
        if score > 0.0 {
            scored.push((tabs[idx].id.clone(), (score * 1000.0).round() / 1000.0, matched));
        }
    }

    scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    scored.truncate(limit);
    scored
}

pub fn vector_search_local(
    tabs: &[TabRecord],
    embeddings: &HashMap<String, Vec<f32>>,
    query_vec: &[f32],
    limit: usize,
) -> Vec<(String, f64)> {
    let mut hits: Vec<(String, f64)> = tabs
        .iter()
        .filter_map(|t| {
            let vec = embeddings.get(&t.canonical_url)?;
            let sim = vector_cosine(query_vec, vec);
            Some((t.id.clone(), (sim * 1000.0).round() / 1000.0))
        })
        .collect();
    hits.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    hits.truncate(limit);
    hits
}

pub fn fuse_rrf(
    tabs: &[TabRecord],
    mode: SearchEngineMode,
    lexical_hits: &[(String, f64, Vec<String>)],
    vector_hits: &[(String, f64)],
    engine_used: String,
    note: Option<String>,
    started: Instant,
    limit: usize,
) -> SearchResponse {
    let tab_map: HashMap<&str, &TabRecord> = tabs.iter().map(|t| (t.id.as_str(), t)).collect();
    let k = 60.0_f64;

    let mut rrf_scores: HashMap<String, f64> = HashMap::new();
    let mut lex_score: HashMap<String, f64> = HashMap::new();
    let mut vec_score: HashMap<String, f64> = HashMap::new();
    let mut reasons: HashMap<String, Vec<String>> = HashMap::new();

    for (rank, (id, score, terms)) in lexical_hits.iter().enumerate() {
        *rrf_scores.entry(id.clone()).or_insert(0.0) += 1.0 / (k + (rank as f64) + 1.0);
        lex_score.insert(id.clone(), *score);
        if !terms.is_empty() {
            reasons
                .entry(id.clone())
                .or_default()
                .push(format!("keyword: {}", terms.join(", ")));
        } else {
            reasons
                .entry(id.clone())
                .or_default()
                .push(format!("ES score {score:.2}"));
        }
    }

    for (rank, (id, sim)) in vector_hits.iter().enumerate() {
        *rrf_scores.entry(id.clone()).or_insert(0.0) += 1.0 / (k + (rank as f64) + 1.0);
        vec_score.insert(id.clone(), *sim);
        reasons
            .entry(id.clone())
            .or_default()
            .push(format!("semantic cos {sim:.3}"));
    }

    let mut ranked: Vec<(String, f64)> = rrf_scores.into_iter().collect();
    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    ranked.truncate(limit);

    let hits = ranked
        .into_iter()
        .filter_map(|(id, score)| {
            let tab = (*tab_map.get(id.as_str())?).clone();
            Some(SearchHit {
                tab,
                score: (score * 1000.0).round() / 1000.0,
                lexical_score: lex_score.get(&id).copied(),
                vector_score: vec_score.get(&id).copied(),
                match_reasons: reasons.remove(&id).unwrap_or_default(),
            })
        })
        .collect();

    SearchResponse {
        mode,
        engine_used,
        note,
        took_ms: ((started.elapsed().as_secs_f64() * 1000.0) * 100.0).round() / 100.0,
        hits,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::sample_tabs;

    #[test]
    fn local_bm25_ranks_matching_tabs_first() {
        let tabs = sample_tabs();
        let hits = local_bm25_search(&tabs, "sqlite wal", 5);
        assert!(!hits.is_empty());
        assert!(hits[0].0 == "t-28" || hits[0].0 == "t-06" || hits[0].0 == "t-07");
    }

    #[test]
    fn fuzzy_search_matches_typos() {
        let tabs = sample_tabs();
        let sqlite_hits = local_bm25_search(&tabs, "sqllite", 5);
        assert!(!sqlite_hits.is_empty());
        assert!(sqlite_hits.iter().any(|h| h.0 == "t-28" || h.0 == "t-06"));
        let tauri_hits = local_bm25_search(&tabs, "taurii", 5);
        assert!(!tauri_hits.is_empty());
        assert!(tauri_hits.iter().any(|h| h.0 == "t-01" || h.0 == "t-02"));
    }
}
