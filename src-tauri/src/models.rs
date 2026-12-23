use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BrowserKind {
    Chrome,
    Brave,
    Chromium,
    Firefox,
    Edge,
    Arc,
    Zen,
    Unknown,
}

impl BrowserKind {
    pub fn display_name(&self) -> &'static str {
        match self {
            BrowserKind::Chrome => "Chrome",
            BrowserKind::Brave => "Brave",
            BrowserKind::Chromium => "Chromium",
            BrowserKind::Firefox => "Firefox",
            BrowserKind::Edge => "Edge",
            BrowserKind::Arc => "Arc",
            BrowserKind::Zen => "Zen",
            BrowserKind::Unknown => "Other",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessEntry {
    pub pid: u32,
    pub parent_pid: Option<u32>,
    pub name: String,
    pub role: String,
    pub memory_mb: f64,
    pub cpu_pct: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserProcessSummary {
    pub browser: BrowserKind,
    pub label: String,
    pub running: bool,
    pub root_pid: Option<u32>,
    pub process_count: usize,
    pub renderer_count: usize,
    pub gpu_count: usize,
    pub utility_count: usize,
    pub memory_mb: f64,
    pub cpu_pct: f32,
    pub open_tabs: usize,
    pub profile_count: usize,
    pub extension_connected: bool,
    pub top_processes: Vec<ProcessEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemorySample {
    pub ts: i64,
    pub label: String,
    pub total_mb: f64,
    pub active_mb: f64,
    pub idle_mb: f64,
    pub by_browser: Vec<BrowserMemoryPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserMemoryPoint {
    pub browser: BrowserKind,
    pub memory_mb: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TabRecord {
    pub id: String,
    pub browser: BrowserKind,
    pub window_id: i64,
    pub tab_index: i64,
    pub title: String,
    pub url: String,
    pub canonical_url: String,
    pub domain: String,
    pub active: bool,
    pub pinned: bool,
    pub discarded: bool,
    pub audible: bool,
    pub last_accessed_ms: i64,
    pub idle_minutes: i64,
    pub est_memory_mb: f64,
    pub duplicate_of: Option<String>,
    pub group_name: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ClusterMethod {
    Domain,
    Rules,
    Tfidf,
    Hybrid,
    Embeddings,
    Decisions,
    Ai,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClusterConfig {
    pub method: ClusterMethod,
    pub similarity_threshold: f64,
    pub min_group_size: usize,
}

impl Default for ClusterConfig {
    fn default() -> Self {
        Self {
            method: ClusterMethod::Hybrid,
            similarity_threshold: 0.24,
            min_group_size: 2,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SimilarityPair {
    pub tab_a_id: String,
    pub tab_b_id: String,
    pub tab_a_title: String,
    pub tab_b_title: String,
    pub score: f64,
    pub shared_terms: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TabCluster {
    pub id: String,
    pub name: String,
    pub reason: String,
    pub source: String,
    pub confidence: f64,
    pub top_terms: Vec<String>,
    pub browsers: Vec<BrowserKind>,
    pub tab_ids: Vec<String>,
    pub tabs: Vec<TabRecord>,
    pub duplicate_count: usize,
    pub idle_count: usize,
    pub est_memory_mb: f64,
    pub sample_pairs: Vec<SimilarityPair>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClusterResult {
    pub method: ClusterMethod,
    pub similarity_threshold: f64,
    pub used_ai: bool,
    pub ai_note: Option<String>,
    pub total_tabs: usize,
    pub grouped_tabs: usize,
    pub clusters: Vec<TabCluster>,
    pub ungrouped_tabs: Vec<TabRecord>,
    pub duration_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupRule {
    pub id: String,
    pub name: String,
    pub pattern: String,
    pub target_group: String,
    pub priority: i32,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotRecord {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub tab_count: usize,
    pub browser_count: usize,
    pub est_memory_saved_mb: f64,
    pub tabs: Vec<TabRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiProviderConfig {
    pub enabled: bool,
    pub provider: String,
    pub base_url: String,
    pub model: String,
    pub api_key: Option<String>,
}

impl Default for AiProviderConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            provider: "ollama".to_string(),
            base_url: "http://localhost:11434".to_string(),
            model: "qwen2.5:7b-instruct".to_string(),
            api_key: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub demo_mode: bool,
    pub idle_threshold_minutes: i64,
    pub similarity_threshold: f64,
    pub bridge_port: u16,
    pub ai: AiProviderConfig,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            demo_mode: true,
            idle_threshold_minutes: 45,
            similarity_threshold: 0.24,
            bridge_port: 47821,
            ai: AiProviderConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeClientInfo {
    pub browser: BrowserKind,
    pub extension_version: String,
    pub tab_count: usize,
    pub connected_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeStatus {
    pub listening: bool,
    pub port: u16,
    pub token: String,
    pub clients: Vec<BridgeClientInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppOverview {
    pub demo_mode: bool,
    pub total_memory_mb: f64,
    pub total_cpu_pct: f32,
    pub open_tabs: usize,
    pub duplicate_tabs: usize,
    pub idle_tabs: usize,
    pub active_browsers: usize,
    pub est_savings_mb: f64,
    pub browsers: Vec<BrowserProcessSummary>,
    pub memory_series: Vec<MemorySample>,
    pub cluster_preview: ClusterResult,
    pub bridge: BridgeStatus,
    pub settings: AppSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActionOutcome {
    pub ok: bool,
    pub affected_tabs: usize,
    pub est_memory_saved_mb: f64,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserProfileInfo {
    pub browser: BrowserKind,
    pub config_dir: String,
    pub profile_count: usize,
    pub exists: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SearchEngineMode {
    Hybrid,
    Elastic,
    Vector,
    Local,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub tab: TabRecord,
    pub score: f64,
    pub lexical_score: Option<f64>,
    pub vector_score: Option<f64>,
    pub match_reasons: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResponse {
    pub mode: SearchEngineMode,
    pub engine_used: String,
    pub note: Option<String>,
    pub took_ms: f64,
    pub hits: Vec<SearchHit>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DecisionInsight {
    pub tab_id: String,
    pub category: String,
    pub category_confidence: f64,
    pub suspend_probability: f64,
    pub input_tokens: u64,
    pub output_tokens: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationStatus {
    pub gemini_configured: bool,
    pub gemini_decision_model: String,
    pub gemini_embedding_model: String,
    pub elasticsearch_url: String,
    pub elasticsearch_reachable: bool,
    pub cached_embeddings: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexOutcome {
    pub elasticsearch_indexed: usize,
    pub elasticsearch_error: Option<String>,
    pub embeddings_created: usize,
    pub embeddings_cached: usize,
    pub embeddings_error: Option<String>,
    pub message: String,
}
