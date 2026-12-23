use crate::models::{DecisionInsight, TabRecord};
use serde::Deserialize;
use std::collections::HashMap;
use std::time::Duration;

const BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta";
pub const EMBEDDING_DIM: usize = 768;

#[derive(Debug, Deserialize)]
struct DecisionResponse {
    answers: HashMap<String, DecisionAnswer>,
    usage: Option<DecisionUsage>,
}

#[derive(Debug, Deserialize)]
struct DecisionAnswer {
    choice: Option<String>,
    noul: Option<f64>,
    confidence: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct DecisionUsage {
    total_input_tokens: Option<u64>,
    total_output_tokens: Option<u64>,
}

#[derive(Debug, Deserialize)]
struct EmbedContentResponse {
    embedding: EmbeddingValues,
}

#[derive(Debug, Deserialize)]
struct BatchEmbedResponse {
    embeddings: Vec<EmbeddingValues>,
}

#[derive(Debug, Deserialize)]
struct EmbeddingValues {
    values: Vec<f32>,
}

pub fn format_tab_document(tab: &TabRecord) -> String {
    format!("{} | {} | {}", tab.title, tab.domain, tab.url)
}

pub async fn evaluate_tab_decision(
    api_key: &str,
    model: &str,
    tab: &TabRecord,
) -> Result<DecisionInsight, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let input = format!(
        "Tab title: {}\nDomain: {}\nURL: {}\nIdle minutes: {}\nEstimated RAM MB: {:.0}\nPinned: {}",
        tab.title, tab.domain, tab.url, tab.idle_minutes, tab.est_memory_mb, tab.pinned
    );

    let body = serde_json::json!({
        "model": model,
        "input": input,
        "questions": {
            "category": {
                "type": "choice",
                "instructions": "Select the single best workspace group for this browser tab.",
                "criteria": {
                    "engineering": "Code repositories, API docs, frameworks, developer tools, system internals.",
                    "research": "Papers, benchmarks, algorithms, technical articles, learning notes.",
                    "cloud": "Infrastructure, pricing calculators, hosting, databases, analytics.",
                    "media": "Videos, lectures, streams, audio, podcasts.",
                    "design": "UI mockups, fonts, icons, visual inspiration.",
                    "productivity": "Issue trackers, notes, calendars, email, workspace apps.",
                    "shopping": "Stores, product pages, keyboards, pricing comparisons.",
                    "general": "News aggregators, social feeds, miscellaneous browsing."
                }
            },
            "safe_to_suspend": {
                "type": "noul",
                "instructions": "Is this tab safe to suspend (unload from RAM) without interrupting active focused work?"
            }
        }
    });

    let resp = client
        .post(format!("{BASE_URL}/decisions"))
        .header("x-goog-api-key", api_key)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Gemini Decisions request failed: {e}"))?;

    let status = resp.status();
    if !status.is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Gemini Decisions HTTP {status}: {}", text.chars().take(240).collect::<String>()));
    }

    let parsed: DecisionResponse = resp
        .json()
        .await
        .map_err(|e| format!("Invalid Decisions response: {e}"))?;

    let cat = parsed.answers.get("category");
    let suspend = parsed.answers.get("safe_to_suspend");
    let usage = parsed.usage;

    Ok(DecisionInsight {
        tab_id: tab.id.clone(),
        category: cat
            .and_then(|c| c.choice.clone())
            .unwrap_or_else(|| "general".to_string()),
        category_confidence: cat.and_then(|c| c.confidence).unwrap_or(0.0),
        suspend_probability: suspend.and_then(|s| s.noul).unwrap_or(0.0),
        input_tokens: usage.as_ref().and_then(|u| u.total_input_tokens).unwrap_or(0),
        output_tokens: usage.as_ref().and_then(|u| u.total_output_tokens).unwrap_or(0),
    })
}

pub async fn embed_query(
    api_key: &str,
    model: &str,
    query: &str,
) -> Result<Vec<f32>, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let model_path = if model.starts_with("models/") {
        model.to_string()
    } else {
        format!("models/{model}")
    };

    let body = serde_json::json!({
        "model": model_path,
        "content": { "parts": [{ "text": query }] },
        "taskType": "RETRIEVAL_QUERY",
        "outputDimensionality": EMBEDDING_DIM
    });

    let resp = client
        .post(format!("{BASE_URL}/{model_path}:embedContent?key={api_key}"))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Embedding query failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Embedding API HTTP {}", resp.status()));
    }

    let parsed: EmbedContentResponse = resp
        .json()
        .await
        .map_err(|e| format!("Invalid embedding response: {e}"))?;
    Ok(parsed.embedding.values)
}

pub async fn embed_documents_batch(
    api_key: &str,
    model: &str,
    texts: &[String],
    task_type: &str,
) -> Result<Vec<Vec<f32>>, String> {
    if texts.is_empty() {
        return Ok(Vec::new());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let model_path = if model.starts_with("models/") {
        model.to_string()
    } else {
        format!("models/{model}")
    };

    let mut all_vectors = Vec::with_capacity(texts.len());
    for chunk in texts.chunks(32) {
        let requests: Vec<serde_json::Value> = chunk
            .iter()
            .map(|text| {
                serde_json::json!({
                    "model": model_path,
                    "content": { "parts": [{ "text": text }] },
                    "taskType": task_type,
                    "outputDimensionality": EMBEDDING_DIM
                })
            })
            .collect();

        let resp = client
            .post(format!("{BASE_URL}/{model_path}:batchEmbedContents?key={api_key}"))
            .json(&serde_json::json!({ "requests": requests }))
            .send()
            .await
            .map_err(|e| format!("Batch embed failed: {e}"))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err = resp.text().await.unwrap_or_default();
            return Err(format!("Batch embed HTTP {status}: {}", err.chars().take(200).collect::<String>()));
        }

        let parsed: BatchEmbedResponse = resp
            .json()
            .await
            .map_err(|e| format!("Invalid batch embed JSON: {e}"))?;
        for emb in parsed.embeddings {
            all_vectors.push(emb.values);
        }
    }

    Ok(all_vectors)
}

pub fn vector_cosine(a: &[f32], b: &[f32]) -> f64 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let mut dot = 0.0_f64;
    let mut na = 0.0_f64;
    let mut nb = 0.0_f64;
    for (&x, &y) in a.iter().zip(b.iter()) {
        let xf = x as f64;
        let yf = y as f64;
        dot += xf * yf;
        na += xf * xf;
        nb += yf * yf;
    }
    if na == 0.0 || nb == 0.0 {
        0.0
    } else {
        dot / (na.sqrt() * nb.sqrt())
    }
}

pub fn encode_vector_blob(vec: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(vec.len() * 4);
    for &v in vec {
        bytes.extend_from_slice(&v.to_le_bytes());
    }
    bytes
}

pub fn decode_vector_blob(bytes: &[u8]) -> Vec<f32> {
    if bytes.len() % 4 != 0 {
        return Vec::new();
    }
    bytes
        .chunks_exact(4)
        .map(|chunk| f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]))
        .collect()
}
