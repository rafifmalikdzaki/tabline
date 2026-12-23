use crate::models::{AiProviderConfig, TabCluster};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::Duration;

#[derive(Debug, Serialize)]
struct OllamaChatRequest<'a> {
    model: &'a str,
    stream: bool,
    format: &'static str,
    messages: Vec<ChatMessage<'a>>,
}

#[derive(Debug, Serialize)]
struct ChatMessage<'a> {
    role: &'static str,
    content: &'a str,
}

#[derive(Debug, Deserialize)]
struct OllamaChatResponse {
    message: Option<ResponseMessage>,
}

#[derive(Debug, Deserialize)]
struct OpenAiChatResponse {
    choices: Vec<OpenAiChoice>,
}

#[derive(Debug, Deserialize)]
struct OpenAiChoice {
    message: ResponseMessage,
}

#[derive(Debug, Deserialize)]
struct ResponseMessage {
    content: String,
}

#[derive(Debug, Deserialize)]
struct LabelMapPayload {
    labels: HashMap<String, String>,
}

pub async fn relabel_clusters_with_llm(
    config: &AiProviderConfig,
    clusters: &mut [TabCluster],
) -> Result<String, String> {
    if !config.enabled {
        return Err("LLM provider is disabled in settings.".to_string());
    }
    if clusters.is_empty() {
        return Ok("No clusters to label.".to_string());
    }

    let summary_lines: Vec<String> = clusters
        .iter()
        .map(|c| {
            let titles: Vec<&str> = c.tabs.iter().take(4).map(|t| t.title.as_str()).collect();
            format!("id={} terms={} titles={}", c.id, c.top_terms.join(","), titles.join(" | "))
        })
        .collect();

    let prompt = format!(
        "Return strict JSON matching {{\"labels\": {{\"<id>\": \"<2-3 word label>\"}}}}. Keep labels concise and technical.\n{}",
        summary_lines.join("\n")
    );

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {e}"))?;

    let raw_content = if config.provider == "ollama" {
        let url = format!("{}/api/chat", config.base_url.trim_end_matches('/'));
        let body = OllamaChatRequest {
            model: &config.model,
            stream: false,
            format: "json",
            messages: vec![ChatMessage {
                role: "user",
                content: &prompt,
            }],
        };
        let resp = client
            .post(&url)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Ollama request failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("Ollama returned HTTP {}", resp.status()));
        }
        let parsed: OllamaChatResponse = resp
            .json()
            .await
            .map_err(|e| format!("Invalid Ollama response: {e}"))?;
        parsed
            .message
            .map(|m| m.content)
            .ok_or_else(|| "Empty Ollama message.".to_string())?
    } else {
        let url = format!("{}/v1/chat/completions", config.base_url.trim_end_matches('/'));
        let mut req = client.post(&url).json(&serde_json::json!({
            "model": config.model,
            "response_format": { "type": "json_object" },
            "messages": [{ "role": "user", "content": prompt }],
        }));
        if let Some(key) = &config.api_key {
            if !key.trim().is_empty() {
                req = req.bearer_auth(key.trim());
            }
        }
        let resp = req
            .send()
            .await
            .map_err(|e| format!("LLM endpoint request failed: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("LLM endpoint returned HTTP {}", resp.status()));
        }
        let parsed: OpenAiChatResponse = resp
            .json()
            .await
            .map_err(|e| format!("Invalid LLM response: {e}"))?;
        parsed
            .choices
            .into_iter()
            .next()
            .map(|c| c.message.content)
            .ok_or_else(|| "Empty LLM choices.".to_string())?
    };

    let payload: LabelMapPayload = serde_json::from_str(&raw_content)
        .map_err(|e| format!("Could not parse JSON label payload: {e}"))?;

    let mut applied = 0usize;
    for cluster in clusters.iter_mut() {
        if let Some(label) = payload.labels.get(&cluster.id) {
            let clean = label.trim();
            if !clean.is_empty() && clean.len() <= 36 {
                cluster.name = clean.to_string();
                cluster.source = format!("llm:{}", config.provider);
                applied += 1;
            }
        }
    }

    Ok(format!("Updated {applied} group labels via {}", config.model))
}
