use crate::cluster::tfidf::{compute_tfidf_vectors, humanize_terms};
use crate::env::EnvConfig;
use crate::gemini::{embed_documents_batch, embed_query, evaluate_tab_decision};
use crate::models::{DecisionInsight, TabRecord};
use std::collections::HashMap;
use std::future::Future;
use std::pin::Pin;

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// Provider-agnostic closed-set tab classification & suspend triage.
pub trait DecisionProvider: Send + Sync {
    fn provider_id(&self) -> &str;
    fn classify_tab<'a>(&'a self, tab: &'a TabRecord) -> BoxFuture<'a, Result<DecisionInsight, String>>;
}

/// Provider-agnostic dense text embedding generator.
pub trait EmbeddingProvider: Send + Sync {
    fn provider_id(&self) -> &str;
    fn embed_batch<'a>(
        &'a self,
        texts: &'a [String],
        task_type: &'a str,
    ) -> BoxFuture<'a, Result<Vec<Vec<f32>>, String>>;
    fn embed_query<'a>(&'a self, query: &'a str) -> BoxFuture<'a, Result<Vec<f32>, String>>;
}

/// Provider-agnostic group naming adapter for manual/lasso selections.
pub trait GroupNamingProvider: Send + Sync {
    fn provider_id(&self) -> &str;
    fn suggest_name<'a>(&'a self, tabs: &'a [TabRecord]) -> BoxFuture<'a, Result<String, String>>;
}

/// Primary Decisions implementation backed by Gemini Decisions API (0 output tokens).
pub struct GeminiDecisionProvider {
    api_key: String,
    model: String,
}

impl GeminiDecisionProvider {
    pub fn new(api_key: String, model: String) -> Self {
        Self { api_key, model }
    }
}

impl DecisionProvider for GeminiDecisionProvider {
    fn provider_id(&self) -> &str {
        "gemini-decisions"
    }

    fn classify_tab<'a>(&'a self, tab: &'a TabRecord) -> BoxFuture<'a, Result<DecisionInsight, String>> {
        Box::pin(async move { evaluate_tab_decision(&self.api_key, &self.model, tab).await })
    }
}

/// Offline heuristic fallback implementing the same DecisionProvider contract.
pub struct HeuristicDecisionProvider;

impl DecisionProvider for HeuristicDecisionProvider {
    fn provider_id(&self) -> &str {
        "local-heuristic"
    }

    fn classify_tab<'a>(&'a self, tab: &'a TabRecord) -> BoxFuture<'a, Result<DecisionInsight, String>> {
        Box::pin(async move {
            let text = format!("{} {} {}", tab.title, tab.domain, tab.url).to_ascii_lowercase();
            let category = if text.contains("arxiv") || text.contains("paper") || text.contains("stanford") {
                "research"
            } else if text.contains("youtube") || text.contains("watch") || text.contains("video") {
                "media"
            } else if text.contains("figma") || text.contains("font") || text.contains("lucide") {
                "design"
            } else if text.contains("pricing") || text.contains("cloudflare") || text.contains("aws") {
                "cloud"
            } else if text.contains("notion") || text.contains("linear") {
                "productivity"
            } else if text.contains("store") || text.contains("shop") || text.contains("keycap") {
                "shopping"
            } else if text.contains("github") || text.contains("docs") || text.contains("tauri") || text.contains("rust") {
                "engineering"
            } else {
                "general"
            };
            let suspend_probability = if tab.pinned || tab.active {
                0.08
            } else if tab.idle_minutes >= 120 {
                0.92
            } else if tab.idle_minutes >= 45 {
                0.72
            } else {
                0.24
            };
            Ok(DecisionInsight {
                tab_id: tab.id.clone(),
                category: category.to_string(),
                category_confidence: 0.72,
                suspend_probability,
                input_tokens: 0,
                output_tokens: 0,
            })
        })
    }
}

/// Primary Embedding implementation backed by Gemini embedding models (768-d Matryoshka).
pub struct GeminiEmbeddingProvider {
    api_key: String,
    model: String,
}

impl GeminiEmbeddingProvider {
    pub fn new(api_key: String, model: String) -> Self {
        Self { api_key, model }
    }
}

impl EmbeddingProvider for GeminiEmbeddingProvider {
    fn provider_id(&self) -> &str {
        "gemini-embeddings"
    }

    fn embed_batch<'a>(
        &'a self,
        texts: &'a [String],
        task_type: &'a str,
    ) -> BoxFuture<'a, Result<Vec<Vec<f32>>, String>> {
        Box::pin(async move {
            embed_documents_batch(&self.api_key, &self.model, texts, task_type).await
        })
    }

    fn embed_query<'a>(&'a self, query: &'a str) -> BoxFuture<'a, Result<Vec<f32>, String>> {
        Box::pin(async move { embed_query(&self.api_key, &self.model, query).await })
    }
}

/// Deterministic offline TF-IDF group namer.
pub struct TfIdfGroupNamer;

impl GroupNamingProvider for TfIdfGroupNamer {
    fn provider_id(&self) -> &str {
        "local-tfidf"
    }

    fn suggest_name<'a>(&'a self, tabs: &'a [TabRecord]) -> BoxFuture<'a, Result<String, String>> {
        Box::pin(async move {
            if tabs.is_empty() {
                return Ok("New group".to_string());
            }
            let vectors = compute_tfidf_vectors(tabs);
            let mut weights: HashMap<String, f64> = HashMap::new();
            for v in vectors {
                for (term, w) in v.weights {
                    *weights.entry(term).or_insert(0.0) += w;
                }
            }
            let mut ranked: Vec<(String, f64)> = weights.into_iter().collect();
            ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
            let top: Vec<String> = ranked.into_iter().take(2).map(|(t, _)| t).collect();
            Ok(humanize_terms(&top))
        })
    }
}

/// Gemini Decisions-backed group namer (picks the consensus closed-set category in one pass).
pub struct DecisionGroupNamer {
    decision: Box<dyn DecisionProvider>,
}

impl DecisionGroupNamer {
    pub fn new(decision: Box<dyn DecisionProvider>) -> Self {
        Self { decision }
    }
}

impl GroupNamingProvider for DecisionGroupNamer {
    fn provider_id(&self) -> &str {
        self.decision.provider_id()
    }

    fn suggest_name<'a>(&'a self, tabs: &'a [TabRecord]) -> BoxFuture<'a, Result<String, String>> {
        Box::pin(async move {
            if tabs.is_empty() {
                return Ok("New group".to_string());
            }
            let mut votes: HashMap<String, f64> = HashMap::new();
            for tab in tabs.iter().take(6) {
                if let Ok(d) = self.decision.classify_tab(tab).await {
                    *votes.entry(d.category).or_insert(0.0) += d.category_confidence.max(0.1);
                }
            }
            let best = votes
                .into_iter()
                .max_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))
                .map(|(cat, _)| cat);
            if let Some(cat) = best {
                let mut ch = cat.chars();
                let pretty = match ch.next() {
                    Some(f) => f.to_uppercase().collect::<String>() + ch.as_str(),
                    None => "Topic".to_string(),
                };
                return Ok(pretty);
            }
            TfIdfGroupNamer.suggest_name(tabs).await
        })
    }
}

/// Factory returning the active decision provider (Gemini first, offline heuristic fallback).
pub fn build_decision_provider(env: &EnvConfig) -> Box<dyn DecisionProvider> {
    if let Some(key) = &env.gemini_api_key {
        Box::new(GeminiDecisionProvider::new(
            key.clone(),
            env.gemini_decision_model.clone(),
        ))
    } else {
        Box::new(HeuristicDecisionProvider)
    }
}

/// Factory returning the active embedding provider when configured.
pub fn build_embedding_provider(env: &EnvConfig) -> Option<Box<dyn EmbeddingProvider>> {
    env.gemini_api_key.as_ref().map(|key| {
        Box::new(GeminiEmbeddingProvider::new(
            key.clone(),
            env.gemini_embedding_model.clone(),
        )) as Box<dyn EmbeddingProvider>
    })
}

/// Factory returning the active group naming provider.
pub fn build_naming_provider(env: &EnvConfig) -> Box<dyn GroupNamingProvider> {
    if env.gemini_api_key.is_some() {
        Box::new(DecisionGroupNamer::new(build_decision_provider(env)))
    } else {
        Box::new(TfIdfGroupNamer)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::sample_tabs;

    #[tokio::test]
    async fn heuristic_provider_classifies_and_scores() {
        let tabs = sample_tabs();
        let provider = HeuristicDecisionProvider;
        let out = provider.classify_tab(&tabs[14]).await.expect("arxiv paper");
        assert_eq!(out.category, "research");
        assert!(out.suspend_probability > 0.5);
    }
}
