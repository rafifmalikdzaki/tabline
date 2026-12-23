use crate::browsers::discover_profiles;
use crate::cluster::run_clustering;
use crate::control::{send_control_action, ControlAction};
use crate::env::EnvConfig;
use crate::fixtures::{sample_browsers, sample_memory_series, sample_tabs};
use crate::mcp::graph::build_topic_graph;
use crate::mcp::protocol::{
    negotiate_protocol_version, tool_error_result, tool_json_result, JsonRpcRequest,
    JsonRpcResponse, ERR_INVALID_PARAMS, ERR_METHOD_NOT_FOUND,
};
use crate::models::{
    BrowserKind, ClusterConfig, ClusterMethod, GroupRule, SearchEngineMode, TabRecord,
};
use crate::monitor::ProcessMonitor;
use crate::providers::{build_decision_provider, build_embedding_provider};
use crate::search::{
    fuse_rrf, local_bm25_search, probe_elasticsearch, query_elasticsearch, vector_search_local,
};
use crate::store::AppStore;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Instant;
use uuid::Uuid;

pub struct McpServer {
    store: Arc<AppStore>,
    env: Arc<EnvConfig>,
    monitor: Arc<Mutex<ProcessMonitor>>,
    data_dir: PathBuf,
    force_demo: bool,
    sample_state: Mutex<Vec<TabRecord>>,
}

fn parse_browser(raw: &str) -> Option<BrowserKind> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "chrome" => Some(BrowserKind::Chrome),
        "brave" => Some(BrowserKind::Brave),
        "chromium" => Some(BrowserKind::Chromium),
        "firefox" => Some(BrowserKind::Firefox),
        "edge" => Some(BrowserKind::Edge),
        "arc" => Some(BrowserKind::Arc),
        "zen" => Some(BrowserKind::Zen),
        "unknown" | "other" => Some(BrowserKind::Unknown),
        _ => None,
    }
}

fn parse_cluster_method(raw: &str) -> ClusterMethod {
    match raw.trim().to_ascii_lowercase().as_str() {
        "domain" => ClusterMethod::Domain,
        "rules" => ClusterMethod::Rules,
        "tfidf" => ClusterMethod::Tfidf,
        _ => ClusterMethod::Hybrid,
    }
}

fn parse_search_mode(raw: &str) -> SearchEngineMode {
    match raw.trim().to_ascii_lowercase().as_str() {
        "elastic" => SearchEngineMode::Elastic,
        "vector" => SearchEngineMode::Vector,
        "local" => SearchEngineMode::Local,
        _ => SearchEngineMode::Hybrid,
    }
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn assigned_groups_payload(tabs: &[TabRecord]) -> Vec<Value> {
    let mut map: BTreeMap<String, Vec<&TabRecord>> = BTreeMap::new();
    for tab in tabs {
        if let Some(name) = tab.group_name.as_deref().filter(|s| !s.trim().is_empty()) {
            map.entry(name.trim().to_string()).or_default().push(tab);
        }
    }
    map.into_iter()
        .map(|(name, members)| {
            let mut seen = HashSet::new();
            let mut browsers = Vec::new();
            let mut est_memory_mb = 0.0_f64;
            let mut tab_ids = Vec::with_capacity(members.len());
            for t in &members {
                tab_ids.push(t.id.clone());
                if seen.insert(t.browser) {
                    browsers.push(t.browser);
                }
                if !t.discarded {
                    est_memory_mb += t.est_memory_mb;
                }
            }
            json!({
                "name": name,
                "source": "assigned",
                "tabCount": members.len(),
                "browsers": browsers,
                "tabIds": tab_ids,
                "estMemoryMb": round1(est_memory_mb),
                "tabs": members
            })
        })
        .collect()
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "tabline_overview",
            "description": "Get an executive snapshot of browser RAM/CPU, open/duplicate/idle tab counts, top clusters, integration readiness, and whether data comes from live tabs or sample mode.",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_list_tabs",
            "description": "List open tabs with optional filters for browser, assigned group, domain substring, duplicates, idle state, and discarded state.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "browser": { "type": "string", "description": "Filter by browser (chrome, brave, chromium, firefox, edge, arc, zen)." },
                    "group": { "type": "string", "description": "Filter by assigned group name (case-insensitive substring match)." },
                    "domain": { "type": "string", "description": "Filter by registrable domain substring." },
                    "onlyDuplicates": { "type": "boolean", "default": false },
                    "onlyIdle": { "type": "boolean", "default": false },
                    "includeDiscarded": { "type": "boolean", "default": true },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 500, "default": 100 }
                },
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_list_groups",
            "description": "List assigned tab groups and/or auto-clustered topic groups with memory footprint, browsers, and member tab IDs.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "mode": { "type": "string", "enum": ["auto", "assigned", "all"], "default": "all" },
                    "method": { "type": "string", "enum": ["hybrid", "tfidf", "rules", "domain"], "default": "hybrid" },
                    "similarityThreshold": { "type": "number", "minimum": 0.05, "maximum": 0.95, "default": 0.24 },
                    "minGroupSize": { "type": "integer", "minimum": 1, "maximum": 20, "default": 2 }
                },
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_get_group",
            "description": "Fetch detailed member tabs, browsers, and similarity context for one named assigned or auto-clustered group.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string", "description": "Group name (case-insensitive match)." }
                },
                "required": ["name"],
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_search_tabs",
            "description": "Search open tabs using Elasticsearch (if running), Gemini Embedding 2 vectors (if cached and configured), and typo-tolerant fuzzy BM25 fused via RRF. Optionally searches saved snapshots too.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Search query (typos tolerated)." },
                    "mode": { "type": "string", "enum": ["hybrid", "elastic", "vector", "local"], "default": "hybrid" },
                    "includeSnapshots": { "type": "boolean", "default": false },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 100, "default": 15 }
                },
                "required": ["query"],
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_get_graph",
            "description": "Return the topic knowledge graph (nodes, semantic/domain/group edges, group summaries, and stats).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "semanticThreshold": { "type": "number", "minimum": 0.05, "maximum": 0.95, "default": 0.22 },
                    "includeSemantic": { "type": "boolean", "default": true },
                    "includeDomain": { "type": "boolean", "default": true },
                    "includeGroup": { "type": "boolean", "default": true }
                },
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_list_browsers",
            "description": "List detected browser process trees (RAM, CPU, renderer/GPU/utility counts) and read-only browser profile directories.",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_list_snapshots",
            "description": "List saved session snapshots (metadata without full tab payloads).",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_get_snapshot",
            "description": "Retrieve one saved session snapshot including its full list of archived tabs.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string", "description": "Snapshot ID from tabline_list_snapshots." }
                },
                "required": ["id"],
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_list_rules",
            "description": "List deterministic domain/keyword grouping rules sorted by priority.",
            "inputSchema": {
                "type": "object",
                "properties": {},
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_triage_tabs",
            "description": "Classify tabs into topic categories and estimate safe-to-suspend probabilities using Gemini Decisions when configured or the offline heuristic provider.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "tabIds": { "type": "array", "items": { "type": "string" } },
                    "limit": { "type": "integer", "minimum": 1, "maximum": 50, "default": 12 }
                },
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_create_group",
            "description": "Assign a named group to one or more tabs. Persists to SQLite live_tabs and forwards to connected browser extensions when the desktop app is running.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "tabIds": { "type": "array", "items": { "type": "string" }, "minItems": 1 }
                },
                "required": ["name", "tabIds"],
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_save_snapshot",
            "description": "Save a snapshot of all current tabs or a specified subset of tabIds into SQLite.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "tabIds": { "type": "array", "items": { "type": "string" } }
                },
                "required": ["name"],
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_upsert_rule",
            "description": "Create or update a deterministic grouping rule in SQLite.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string" },
                    "name": { "type": "string" },
                    "pattern": { "type": "string", "description": "Substring or regex matched against tab title/domain/URL." },
                    "targetGroup": { "type": "string" },
                    "priority": { "type": "integer", "default": 100 },
                    "enabled": { "type": "boolean", "default": true }
                },
                "required": ["name", "pattern", "targetGroup"],
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_open_tab",
            "description": "Focus an existing open tab or open a URL in a new tab via the running tabline desktop app and companion extension.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "mode": { "type": "string", "enum": ["existing", "new"] },
                    "tabId": { "type": "string", "description": "Required when mode is 'existing'." },
                    "url": { "type": "string", "description": "Required when mode is 'new'." },
                    "browser": { "type": "string", "description": "Target browser (chrome, brave, chromium, firefox, edge, arc, zen)." }
                },
                "required": ["mode"],
                "additionalProperties": false
            }
        },
        {
            "name": "tabline_suspend_tabs",
            "description": "Preview or suspend (discard) tabs to reclaim RAM. Defaults to dryRun: true. Save a snapshot first before executing with dryRun: false.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "tabIds": { "type": "array", "items": { "type": "string" }, "minItems": 1 },
                    "dryRun": { "type": "boolean", "default": true }
                },
                "required": ["tabIds"],
                "additionalProperties": false
            }
        }
    ])
}

fn resource_definitions() -> Value {
    json!([
        {
            "uri": "tabline://overview",
            "name": "Workspace overview",
            "description": "Summary telemetry, tab counts, clusters, and source flag (live or sample).",
            "mimeType": "application/json"
        },
        {
            "uri": "tabline://tabs",
            "name": "Open tabs",
            "description": "Current open tabs from SQLite live_tabs or deterministic sample data.",
            "mimeType": "application/json"
        },
        {
            "uri": "tabline://groups",
            "name": "Tab groups",
            "description": "Assigned groups and hybrid auto-clustered topic groups.",
            "mimeType": "application/json"
        },
        {
            "uri": "tabline://browsers",
            "name": "Browsers & profiles",
            "description": "Detected browser process trees and read-only profile directories.",
            "mimeType": "application/json"
        },
        {
            "uri": "tabline://snapshots",
            "name": "Session snapshots",
            "description": "Saved session snapshot metadata from SQLite.",
            "mimeType": "application/json"
        },
        {
            "uri": "tabline://rules",
            "name": "Grouping rules",
            "description": "Deterministic domain/pattern grouping rules stored in SQLite.",
            "mimeType": "application/json"
        },
        {
            "uri": "tabline://graph",
            "name": "Topic knowledge graph",
            "description": "Graph nodes, semantic/domain/group edges, and group stats.",
            "mimeType": "application/json"
        }
    ])
}

fn prompt_definitions() -> Value {
    json!([
        {
            "name": "find-research-context",
            "description": "Locate open and archived tabs related to a topic and summarize what is already open.",
            "arguments": [
                {
                    "name": "topic",
                    "description": "Topic or concept to search across tabs and snapshots.",
                    "required": true
                }
            ]
        },
        {
            "name": "audit-browser-memory",
            "description": "Inspect browser RAM usage, duplicates, and idle tabs and propose a safe snapshot-first reclaim plan.",
            "arguments": []
        },
        {
            "name": "organize-tabs",
            "description": "Cluster open tabs into coherent groups and recommend rule additions or manual group assignments.",
            "arguments": [
                {
                    "name": "method",
                    "description": "Clustering method (hybrid, tfidf, rules, or domain).",
                    "required": false
                }
            ]
        }
    ])
}

impl McpServer {
    pub fn new(store: Arc<AppStore>, env: Arc<EnvConfig>, data_dir: PathBuf, force_demo: bool) -> Self {
        Self {
            store,
            env,
            monitor: Arc::new(Mutex::new(ProcessMonitor::default())),
            data_dir,
            force_demo,
            sample_state: Mutex::new(sample_tabs()),
        }
    }

    pub fn load_active_tabs(&self) -> (Vec<TabRecord>, &'static str) {
        if !self.force_demo {
            if let Ok(live) = self.store.load_live_tabs() {
                if !live.is_empty() {
                    return (live, "live");
                }
            }
        }
        let sample = self
            .sample_state
            .lock()
            .map(|g| g.clone())
            .unwrap_or_else(|_| sample_tabs());
        (sample, "sample")
    }

    fn settings_idle_threshold(&self) -> i64 {
        self.store
            .get_settings()
            .map(|s| s.idle_threshold_minutes)
            .unwrap_or(45)
    }

    fn tab_counts(tabs: &[TabRecord]) -> HashMap<BrowserKind, usize> {
        let mut counts = HashMap::new();
        for tab in tabs {
            *counts.entry(tab.browser).or_insert(0) += 1;
        }
        counts
    }

    async fn build_overview_payload(&self) -> Value {
        let (tabs, source) = self.load_active_tabs();
        let idle_threshold = self.settings_idle_threshold();
        let rules = self.store.list_rules().unwrap_or_default();
        let cluster_preview = run_clustering(&tabs, &rules, &ClusterConfig::default(), idle_threshold);
        let duplicate_tabs = tabs.iter().filter(|t| t.duplicate_of.is_some()).count();
        let idle_tabs = tabs
            .iter()
            .filter(|t| !t.discarded && !t.pinned && t.idle_minutes >= idle_threshold)
            .count();
        let est_savings_mb = round1(
            tabs.iter()
                .filter(|t| !t.discarded && (t.duplicate_of.is_some() || (!t.pinned && t.idle_minutes >= idle_threshold)))
                .map(|t| t.est_memory_mb)
                .sum(),
        );

        let (browsers, series_len) = if source == "sample" {
            let b = sample_browsers(&tabs);
            let s = sample_memory_series();
            (b, s.len())
        } else {
            let counts = Self::tab_counts(&tabs);
            let connected = HashMap::new();
            let sampled = self
                .monitor
                .lock()
                .map(|mut m| m.sample(&counts, &connected))
                .ok();
            let b = sampled
                .map(|(list, _)| list)
                .unwrap_or_else(|| sample_browsers(&tabs));
            (b, 1)
        };

        let total_memory_mb = round1(browsers.iter().map(|b| b.memory_mb).sum());
        let total_cpu_pct = (browsers.iter().map(|b| b.cpu_pct).sum::<f32>() * 10.0).round() / 10.0;
        let active_browsers = browsers.iter().filter(|b| b.running).count();
        let es_reachable = probe_elasticsearch(&self.env.elasticsearch_url).await;
        let cached_embeddings = self.store.count_embeddings().unwrap_or(0);

        json!({
            "source": source,
            "totalMemoryMb": total_memory_mb,
            "totalCpuPct": total_cpu_pct,
            "openTabs": tabs.len(),
            "duplicateTabs": duplicate_tabs,
            "idleTabs": idle_tabs,
            "idleThresholdMinutes": idle_threshold,
            "activeBrowsers": active_browsers,
            "estSavingsMb": est_savings_mb,
            "assignedGroupCount": assigned_groups_payload(&tabs).len(),
            "autoClusterCount": cluster_preview.clusters.len(),
            "topClusters": cluster_preview.clusters.iter().take(6).map(|c| json!({
                "name": c.name,
                "source": c.source,
                "tabCount": c.tab_ids.len(),
                "estMemoryMb": c.est_memory_mb,
                "browsers": c.browsers
            })).collect::<Vec<_>>(),
            "browsers": browsers.iter().map(|b| json!({
                "browser": b.browser,
                "label": b.label,
                "running": b.running,
                "memoryMb": b.memory_mb,
                "cpuPct": b.cpu_pct,
                "openTabs": b.open_tabs,
                "processCount": b.process_count
            })).collect::<Vec<_>>(),
            "memorySamples": series_len,
            "integrations": {
                "geminiConfigured": self.env.gemini_api_key.is_some(),
                "geminiDecisionModel": self.env.gemini_decision_model,
                "geminiEmbeddingModel": self.env.gemini_embedding_model,
                "elasticsearchUrl": self.env.elasticsearch_url,
                "elasticsearchReachable": es_reachable,
                "cachedEmbeddings": cached_embeddings
            }
        })
    }

    fn build_groups_payload(
        &self,
        mode: &str,
        method: ClusterMethod,
        threshold: f64,
        min_group_size: usize,
    ) -> Value {
        let (tabs, source) = self.load_active_tabs();
        let idle_threshold = self.settings_idle_threshold();
        let rules = self.store.list_rules().unwrap_or_default();
        let assigned = if mode == "auto" {
            Vec::new()
        } else {
            assigned_groups_payload(&tabs)
        };
        let auto_result = if mode == "assigned" {
            None
        } else {
            Some(run_clustering(
                &tabs,
                &rules,
                &ClusterConfig {
                    method,
                    similarity_threshold: threshold,
                    min_group_size,
                },
                idle_threshold,
            ))
        };

        json!({
            "source": source,
            "mode": mode,
            "assignedGroups": assigned,
            "autoClusters": auto_result.as_ref().map(|r| &r.clusters).cloned().unwrap_or_default(),
            "ungroupedCount": auto_result.as_ref().map(|r| r.ungrouped_tabs.len()).unwrap_or(0),
            "totalTabs": tabs.len(),
            "durationMs": auto_result.as_ref().map(|r| r.duration_ms).unwrap_or(0.0)
        })
    }

    fn build_browsers_payload(&self) -> Value {
        let (tabs, source) = self.load_active_tabs();
        let browsers = if source == "sample" {
            sample_browsers(&tabs)
        } else {
            let counts = Self::tab_counts(&tabs);
            let connected = HashMap::new();
            self.monitor
                .lock()
                .map(|mut m| m.sample(&counts, &connected).0)
                .unwrap_or_else(|_| sample_browsers(&tabs))
        };
        let profiles = discover_profiles();
        json!({
            "source": source,
            "browsers": browsers,
            "profiles": profiles
        })
    }

    fn build_snapshots_metadata(&self) -> Value {
        let snapshots = self.store.list_snapshots().unwrap_or_default();
        let items: Vec<Value> = snapshots
            .into_iter()
            .map(|s| {
                json!({
                    "id": s.id,
                    "name": s.name,
                    "createdAt": s.created_at,
                    "tabCount": s.tab_count,
                    "browserCount": s.browser_count,
                    "estMemorySavedMb": s.est_memory_saved_mb
                })
            })
            .collect();
        json!({ "snapshots": items, "count": items.len() })
    }

    fn build_rules_payload(&self) -> Value {
        let rules = self.store.list_rules().unwrap_or_default();
        json!({ "rules": rules, "count": rules.len() })
    }

    async fn read_resource(&self, uri: &str) -> Result<Value, String> {
        let payload = match uri {
            "tabline://overview" => self.build_overview_payload().await,
            "tabline://tabs" => {
                let (tabs, source) = self.load_active_tabs();
                json!({ "source": source, "count": tabs.len(), "tabs": tabs })
            }
            "tabline://groups" => self.build_groups_payload("all", ClusterMethod::Hybrid, 0.24, 2),
            "tabline://browsers" => self.build_browsers_payload(),
            "tabline://snapshots" => self.build_snapshots_metadata(),
            "tabline://rules" => self.build_rules_payload(),
            "tabline://graph" => {
                let (tabs, source) = self.load_active_tabs();
                let mut graph = build_topic_graph(&tabs, 0.22, true, true, true);
                if let Some(obj) = graph.as_object_mut() {
                    obj.insert("source".to_string(), json!(source));
                }
                graph
            }
            _ => return Err(format!("Unknown resource URI: {uri}")),
        };
        let text = serde_json::to_string_pretty(&payload).unwrap_or_else(|_| payload.to_string());
        Ok(json!({
            "contents": [
                {
                    "uri": uri,
                    "mimeType": "application/json",
                    "text": text
                }
            ]
        }))
    }

    fn get_prompt(&self, name: &str, args: &Value) -> Result<Value, String> {
        match name {
            "find-research-context" => {
                let topic = args
                    .get("topic")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "Missing required argument 'topic'.".to_string())?;
                Ok(json!({
                    "description": format!("Find open and archived tab context for '{topic}'."),
                    "messages": [
                        {
                            "role": "user",
                            "content": {
                                "type": "text",
                                "text": format!(
                                    "Use tabline_search_tabs with query=\"{topic}\" and includeSnapshots=true, then inspect related edges with tabline_get_graph. Report whether the source is live or sample, list matching open tabs (browser, title, URL, group, idle time), highlight any archived snapshot matches, and offer to switch to an existing tab or group them."
                                )
                            }
                        }
                    ]
                }))
            }
            "audit-browser-memory" => Ok(json!({
                "description": "Audit browser RAM footprint, duplicates, and idle tabs safely.",
                "messages": [
                    {
                        "role": "user",
                        "content": {
                            "type": "text",
                            "text": "Call tabline_overview, tabline_list_browsers, and tabline_list_tabs (onlyDuplicates=true and onlyIdle=true). State whether the source is live or sample, summarize RAM per browser, list top duplicate and idle suspend candidates with estimated savings, and preview tabline_suspend_tabs with dryRun=true. Recommend saving a snapshot via tabline_save_snapshot before executing any suspension."
                        }
                    }
                ]
            })),
            "organize-tabs" => {
                let method = args
                    .get("method")
                    .and_then(Value::as_str)
                    .unwrap_or("hybrid");
                Ok(json!({
                    "description": "Suggest and apply tab groups from clustering results.",
                    "messages": [
                        {
                            "role": "user",
                            "content": {
                                "type": "text",
                                "text": format!(
                                    "Call tabline_list_groups with mode=\"all\" and method=\"{method}\", plus tabline_list_rules. State whether the source is live or sample, propose clear topic group names for ungrouped tabs, flag recurring domains that deserve a rule via tabline_upsert_rule, and wait for confirmation before calling tabline_create_group."
                                )
                            }
                        }
                    ]
                }))
            }
            _ => Err(format!("Unknown prompt: {name}")),
        }
    }

    async fn call_tool(&self, name: &str, args: &Value) -> Value {
        match name {
            "tabline_overview" => tool_json_result(self.build_overview_payload().await, false),
            "tabline_list_tabs" => {
                let (mut tabs, source) = self.load_active_tabs();
                let idle_threshold = self.settings_idle_threshold();
                if let Some(browser_raw) = args.get("browser").and_then(Value::as_str) {
                    if let Some(kind) = parse_browser(browser_raw) {
                        tabs.retain(|t| t.browser == kind);
                    } else {
                        return tool_error_result(format!("Unknown browser filter: {browser_raw}"));
                    }
                }
                if let Some(group_raw) = args.get("group").and_then(Value::as_str) {
                    let needle = group_raw.trim().to_ascii_lowercase();
                    tabs.retain(|t| {
                        t.group_name
                            .as_deref()
                            .map(|g| g.to_ascii_lowercase().contains(&needle))
                            .unwrap_or(false)
                    });
                }
                if let Some(domain_raw) = args.get("domain").and_then(Value::as_str) {
                    let needle = domain_raw.trim().to_ascii_lowercase();
                    tabs.retain(|t| t.domain.to_ascii_lowercase().contains(&needle));
                }
                if args.get("onlyDuplicates").and_then(Value::as_bool).unwrap_or(false) {
                    tabs.retain(|t| t.duplicate_of.is_some());
                }
                if args.get("onlyIdle").and_then(Value::as_bool).unwrap_or(false) {
                    tabs.retain(|t| !t.discarded && !t.pinned && t.idle_minutes >= idle_threshold);
                }
                if !args.get("includeDiscarded").and_then(Value::as_bool).unwrap_or(true) {
                    tabs.retain(|t| !t.discarded);
                }
                let limit = args
                    .get("limit")
                    .and_then(Value::as_u64)
                    .unwrap_or(100)
                    .clamp(1, 500) as usize;
                let total_matched = tabs.len();
                tabs.truncate(limit);
                tool_json_result(
                    json!({
                        "source": source,
                        "totalMatched": total_matched,
                        "returned": tabs.len(),
                        "tabs": tabs
                    }),
                    false,
                )
            }
            "tabline_list_groups" => {
                let mode = args.get("mode").and_then(Value::as_str).unwrap_or("all");
                let method = args
                    .get("method")
                    .and_then(Value::as_str)
                    .map(parse_cluster_method)
                    .unwrap_or(ClusterMethod::Hybrid);
                let threshold = args
                    .get("similarityThreshold")
                    .and_then(Value::as_f64)
                    .unwrap_or(0.24)
                    .clamp(0.05, 0.95);
                let min_group_size = args
                    .get("minGroupSize")
                    .and_then(Value::as_u64)
                    .unwrap_or(2)
                    .clamp(1, 20) as usize;
                tool_json_result(
                    self.build_groups_payload(mode, method, threshold, min_group_size),
                    false,
                )
            }
            "tabline_get_group" => {
                let Some(group_name) = args
                    .get("name")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    return tool_error_result("Missing required argument 'name'.");
                };
                let needle = group_name.to_ascii_lowercase();
                let (tabs, source) = self.load_active_tabs();
                let assigned = assigned_groups_payload(&tabs);
                if let Some(found) = assigned.into_iter().find(|g| {
                    g.get("name")
                        .and_then(Value::as_str)
                        .map(|n| n.to_ascii_lowercase() == needle)
                        .unwrap_or(false)
                }) {
                    return tool_json_result(json!({ "source": source, "group": found }), false);
                }
                let rules = self.store.list_rules().unwrap_or_default();
                let clustered = run_clustering(
                    &tabs,
                    &rules,
                    &ClusterConfig::default(),
                    self.settings_idle_threshold(),
                );
                if let Some(found) = clustered
                    .clusters
                    .into_iter()
                    .find(|c| c.name.to_ascii_lowercase() == needle)
                {
                    return tool_json_result(json!({ "source": source, "group": found }), false);
                }
                tool_error_result(format!("Group not found: {group_name}"))
            }
            "tabline_search_tabs" => {
                let Some(query) = args
                    .get("query")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    return tool_error_result("Missing required argument 'query'.");
                };
                let mode = args
                    .get("mode")
                    .and_then(Value::as_str)
                    .map(parse_search_mode)
                    .unwrap_or(SearchEngineMode::Hybrid);
                let include_snapshots = args
                    .get("includeSnapshots")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                let limit = args
                    .get("limit")
                    .and_then(Value::as_u64)
                    .unwrap_or(15)
                    .clamp(1, 100) as usize;

                let (tabs, source) = self.load_active_tabs();
                let started = Instant::now();
                let mut used: Vec<String> = Vec::new();
                let mut notes: Vec<String> = Vec::new();
                let mut lexical_hits: Vec<(String, f64, Vec<String>)> = Vec::new();
                let mut vector_hits: Vec<(String, f64)> = Vec::new();

                if matches!(
                    mode,
                    SearchEngineMode::Hybrid | SearchEngineMode::Elastic | SearchEngineMode::Local
                ) {
                    if matches!(mode, SearchEngineMode::Hybrid | SearchEngineMode::Elastic)
                        && probe_elasticsearch(&self.env.elasticsearch_url).await
                    {
                        match query_elasticsearch(
                            &self.env.elasticsearch_url,
                            &self.env.elasticsearch_index,
                            query,
                            limit,
                        )
                        .await
                        {
                            Ok(hits) => {
                                lexical_hits = hits
                                    .into_iter()
                                    .map(|(id, score)| (id, score, Vec::new()))
                                    .collect();
                                used.push("elasticsearch".to_string());
                            }
                            Err(err) => {
                                notes.push(format!("Elasticsearch fallback: {err}"));
                            }
                        }
                    }
                    if lexical_hits.is_empty() {
                        lexical_hits = local_bm25_search(&tabs, query, limit);
                        used.push("fuzzy-bm25".to_string());
                    }
                }

                if matches!(mode, SearchEngineMode::Hybrid | SearchEngineMode::Vector) {
                    if let Some(embedder) = build_embedding_provider(&self.env) {
                        let embeddings = self.store.load_all_embeddings().unwrap_or_default();
                        if !embeddings.is_empty() {
                            match embedder.embed_query(query).await {
                                Ok(qvec) => {
                                    vector_hits =
                                        vector_search_local(&tabs, &embeddings, &qvec, limit);
                                    used.push(embedder.provider_id().to_string());
                                }
                                Err(err) => notes.push(format!("Vector search skipped: {err}")),
                            }
                        }
                    }
                }

                let engine_used = if used.is_empty() {
                    "fuzzy-bm25".to_string()
                } else {
                    used.join("+")
                };
                let note = if notes.is_empty() {
                    None
                } else {
                    Some(notes.join(" · "))
                };
                let response = fuse_rrf(
                    &tabs,
                    mode,
                    &lexical_hits,
                    &vector_hits,
                    engine_used,
                    note,
                    started,
                    limit,
                );

                let mut snapshot_hits: Vec<Value> = Vec::new();
                if include_snapshots {
                    let snapshots = self.store.list_snapshots().unwrap_or_default();
                    for snap in snapshots {
                        let hits = local_bm25_search(&snap.tabs, query, 5);
                        let by_id: HashMap<&str, &TabRecord> =
                            snap.tabs.iter().map(|t| (t.id.as_str(), t)).collect();
                        for (id, score, reasons) in hits {
                            if let Some(tab) = by_id.get(id.as_str()) {
                                snapshot_hits.push(json!({
                                    "snapshotId": snap.id,
                                    "snapshotName": snap.name,
                                    "snapshotCreatedAt": snap.created_at,
                                    "score": score,
                                    "matchReasons": reasons,
                                    "tab": tab
                                }));
                            }
                        }
                    }
                    snapshot_hits.sort_by(|a, b| {
                        let sa = a.get("score").and_then(Value::as_f64).unwrap_or(0.0);
                        let sb = b.get("score").and_then(Value::as_f64).unwrap_or(0.0);
                        sb.partial_cmp(&sa).unwrap_or(std::cmp::Ordering::Equal)
                    });
                    snapshot_hits.truncate(limit);
                }

                tool_json_result(
                    json!({
                        "source": source,
                        "query": query,
                        "mode": response.mode,
                        "engineUsed": response.engine_used,
                        "note": response.note,
                        "tookMs": response.took_ms,
                        "hits": response.hits,
                        "snapshotHits": snapshot_hits
                    }),
                    false,
                )
            }
            "tabline_get_graph" => {
                let semantic_threshold = args
                    .get("semanticThreshold")
                    .and_then(Value::as_f64)
                    .unwrap_or(0.22)
                    .clamp(0.05, 0.95);
                let include_semantic = args
                    .get("includeSemantic")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                let include_domain = args
                    .get("includeDomain")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                let include_group = args
                    .get("includeGroup")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                let (tabs, source) = self.load_active_tabs();
                let mut graph = build_topic_graph(
                    &tabs,
                    semantic_threshold,
                    include_semantic,
                    include_domain,
                    include_group,
                );
                if let Some(obj) = graph.as_object_mut() {
                    obj.insert("source".to_string(), json!(source));
                }
                tool_json_result(graph, false)
            }
            "tabline_list_browsers" => tool_json_result(self.build_browsers_payload(), false),
            "tabline_list_snapshots" => tool_json_result(self.build_snapshots_metadata(), false),
            "tabline_get_snapshot" => {
                let Some(id) = args
                    .get("id")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    return tool_error_result("Missing required argument 'id'.");
                };
                match self.store.get_snapshot(id) {
                    Ok(Some(snapshot)) => tool_json_result(json!({ "snapshot": snapshot }), false),
                    Ok(None) => tool_error_result(format!("Snapshot not found: {id}")),
                    Err(err) => tool_error_result(err),
                }
            }
            "tabline_list_rules" => tool_json_result(self.build_rules_payload(), false),
            "tabline_triage_tabs" => {
                let (tabs, source) = self.load_active_tabs();
                let limit = args
                    .get("limit")
                    .and_then(Value::as_u64)
                    .unwrap_or(12)
                    .clamp(1, 50) as usize;
                let selected: Vec<TabRecord> = match args.get("tabIds").and_then(Value::as_array) {
                    Some(arr) => {
                        let ids: HashSet<&str> = arr.iter().filter_map(Value::as_str).collect();
                        tabs.into_iter()
                            .filter(|t| ids.contains(t.id.as_str()))
                            .take(limit)
                            .collect()
                    }
                    None => tabs.into_iter().take(limit).collect(),
                };
                let provider = build_decision_provider(&self.env);
                let mut insights = Vec::new();
                for tab in &selected {
                    if let Ok(d) = provider.classify_tab(tab).await {
                        insights.push(d);
                    }
                }
                tool_json_result(
                    json!({
                        "source": source,
                        "provider": provider.provider_id(),
                        "count": insights.len(),
                        "insights": insights
                    }),
                    false,
                )
            }
            "tabline_create_group" => {
                let Some(group_name) = args
                    .get("name")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    return tool_error_result("Missing required argument 'name'.");
                };
                let tab_ids: Vec<String> = args
                    .get("tabIds")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(Value::as_str)
                            .map(|s| s.to_string())
                            .collect()
                    })
                    .unwrap_or_default();
                if tab_ids.is_empty() {
                    return tool_error_result("Provide at least one tabId in 'tabIds'.");
                }
                let (_, source) = self.load_active_tabs();
                if source == "sample" {
                    let mut count = 0usize;
                    if let Ok(mut guard) = self.sample_state.lock() {
                        for tab in guard.iter_mut() {
                            if tab_ids.contains(&tab.id) {
                                tab.group_name = Some(group_name.to_string());
                                count += 1;
                            }
                        }
                    }
                    return tool_json_result(
                        json!({
                            "ok": count > 0,
                            "source": "sample",
                            "forwarded": false,
                            "groupName": group_name,
                            "affectedTabs": count,
                            "message": format!("Grouped {count} sample tabs under '{group_name}' in memory (no live browser tabs present).")
                        }),
                        count == 0,
                    );
                }

                if let Some(resp) = send_control_action(
                    &self.data_dir,
                    ControlAction::GroupTabs {
                        name: group_name.to_string(),
                        tab_ids: tab_ids.clone(),
                    },
                ) {
                    return tool_json_result(
                        json!({
                            "ok": resp.ok,
                            "source": "live",
                            "forwarded": true,
                            "groupName": group_name,
                            "affectedTabs": resp.affected_tabs,
                            "message": resp.message
                        }),
                        !resp.ok,
                    );
                }

                match self.store.update_tab_group(&tab_ids, Some(group_name)) {
                    Ok(affected) => tool_json_result(
                        json!({
                            "ok": affected > 0,
                            "source": "live",
                            "forwarded": false,
                            "groupName": group_name,
                            "affectedTabs": affected,
                            "message": format!("Persisted group '{group_name}' for {affected} tabs in SQLite (desktop app offline).")
                        }),
                        affected == 0,
                    ),
                    Err(err) => tool_error_result(err),
                }
            }
            "tabline_save_snapshot" => {
                let Some(snap_name) = args
                    .get("name")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    return tool_error_result("Missing required argument 'name'.");
                };
                let (tabs, source) = self.load_active_tabs();
                let subset: Vec<TabRecord> = match args.get("tabIds").and_then(Value::as_array) {
                    Some(arr) => {
                        let ids: HashSet<&str> = arr.iter().filter_map(Value::as_str).collect();
                        tabs.into_iter()
                            .filter(|t| ids.contains(t.id.as_str()))
                            .collect()
                    }
                    None => tabs,
                };
                match self.store.save_snapshot(snap_name, &subset) {
                    Ok(snapshot) => tool_json_result(
                        json!({
                            "ok": true,
                            "source": source,
                            "snapshot": {
                                "id": snapshot.id,
                                "name": snapshot.name,
                                "createdAt": snapshot.created_at,
                                "tabCount": snapshot.tab_count,
                                "browserCount": snapshot.browser_count,
                                "estMemorySavedMb": snapshot.est_memory_saved_mb
                            }
                        }),
                        false,
                    ),
                    Err(err) => tool_error_result(err),
                }
            }
            "tabline_upsert_rule" => {
                let Some(rule_name) = args
                    .get("name")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    return tool_error_result("Missing required argument 'name'.");
                };
                let Some(pattern) = args
                    .get("pattern")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    return tool_error_result("Missing required argument 'pattern'.");
                };
                let Some(target_group) = args
                    .get("targetGroup")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    return tool_error_result("Missing required argument 'targetGroup'.");
                };
                let rule = GroupRule {
                    id: args
                        .get("id")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(|s| s.to_string())
                        .unwrap_or_else(|| format!("rule-{}", &Uuid::new_v4().simple().to_string()[..8])),
                    name: rule_name.to_string(),
                    pattern: pattern.to_string(),
                    target_group: target_group.to_string(),
                    priority: args.get("priority").and_then(Value::as_i64).unwrap_or(100) as i32,
                    enabled: args.get("enabled").and_then(Value::as_bool).unwrap_or(true),
                };
                match self.store.upsert_rule(&rule) {
                    Ok(()) => tool_json_result(json!({ "ok": true, "rule": rule }), false),
                    Err(err) => tool_error_result(err),
                }
            }
            "tabline_open_tab" => {
                let Some(mode) = args.get("mode").and_then(Value::as_str) else {
                    return tool_error_result("Missing required argument 'mode' ('existing' or 'new').");
                };
                let (_, source) = self.load_active_tabs();
                match mode {
                    "existing" => {
                        let Some(tab_id) = args
                            .get("tabId")
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                        else {
                            return tool_error_result("Missing required argument 'tabId' for mode='existing'.");
                        };
                        let browser = args
                            .get("browser")
                            .and_then(Value::as_str)
                            .and_then(parse_browser)
                            .or_else(|| tab_id.split(':').next().and_then(parse_browser))
                            .unwrap_or(BrowserKind::Chrome);
                        if let Some(resp) = send_control_action(
                            &self.data_dir,
                            ControlAction::FocusTab {
                                tab_id: tab_id.to_string(),
                                browser,
                            },
                        ) {
                            return tool_json_result(
                                json!({
                                    "ok": resp.ok,
                                    "source": source,
                                    "forwarded": true,
                                    "mode": "existing",
                                    "tabId": tab_id,
                                    "browser": browser,
                                    "message": resp.message
                                }),
                                false,
                            );
                        }
                        tool_json_result(
                            json!({
                                "ok": false,
                                "source": source,
                                "forwarded": false,
                                "mode": "existing",
                                "tabId": tab_id,
                                "browser": browser,
                                "message": "tabline desktop app is not running. Start the desktop app with its companion extension connected to focus existing browser tabs."
                            }),
                            false,
                        )
                    }
                    "new" => {
                        let Some(url) = args
                            .get("url")
                            .and_then(Value::as_str)
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                        else {
                            return tool_error_result("Missing required argument 'url' for mode='new'.");
                        };
                        let browser = args
                            .get("browser")
                            .and_then(Value::as_str)
                            .and_then(parse_browser)
                            .unwrap_or(BrowserKind::Chrome);
                        if let Some(resp) = send_control_action(
                            &self.data_dir,
                            ControlAction::OpenTabNew {
                                url: url.to_string(),
                                browser,
                            },
                        ) {
                            return tool_json_result(
                                json!({
                                    "ok": resp.ok,
                                    "source": source,
                                    "forwarded": true,
                                    "mode": "new",
                                    "url": url,
                                    "browser": browser,
                                    "message": resp.message
                                }),
                                false,
                            );
                        }
                        tool_json_result(
                            json!({
                                "ok": false,
                                "source": source,
                                "forwarded": false,
                                "mode": "new",
                                "url": url,
                                "browser": browser,
                                "message": "tabline desktop app is not running. Start the desktop app with its companion extension connected to open new browser tabs."
                            }),
                            false,
                        )
                    }
                    other => tool_error_result(format!("Invalid mode '{other}': expected 'existing' or 'new'.")),
                }
            }
            "tabline_suspend_tabs" => {
                let tab_ids: Vec<String> = args
                    .get("tabIds")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(Value::as_str)
                            .map(|s| s.to_string())
                            .collect()
                    })
                    .unwrap_or_default();
                if tab_ids.is_empty() {
                    return tool_error_result("Provide at least one tabId in 'tabIds'.");
                }
                let dry_run = args.get("dryRun").and_then(Value::as_bool).unwrap_or(true);
                let (tabs, source) = self.load_active_tabs();
                let candidates: Vec<&TabRecord> = tabs
                    .iter()
                    .filter(|t| tab_ids.contains(&t.id) && !t.discarded)
                    .collect();
                let est_saved_mb = round1(candidates.iter().map(|t| t.est_memory_mb).sum());

                if dry_run {
                    return tool_json_result(
                        json!({
                            "ok": true,
                            "source": source,
                            "dryRun": true,
                            "candidateCount": candidates.len(),
                            "estMemorySavedMb": est_saved_mb,
                            "candidates": candidates.iter().map(|t| json!({
                                "id": t.id,
                                "browser": t.browser,
                                "title": t.title,
                                "domain": t.domain,
                                "pinned": t.pinned,
                                "active": t.active,
                                "idleMinutes": t.idle_minutes,
                                "estMemoryMb": t.est_memory_mb
                            })).collect::<Vec<_>>(),
                            "message": "Dry run only. Save a snapshot with tabline_save_snapshot, then rerun with dryRun=false to suspend these tabs."
                        }),
                        false,
                    );
                }

                if source == "sample" {
                    let mut affected = 0usize;
                    let mut saved = 0.0_f64;
                    if let Ok(mut guard) = self.sample_state.lock() {
                        for tab in guard.iter_mut() {
                            if tab_ids.contains(&tab.id) && !tab.discarded {
                                tab.discarded = true;
                                saved += tab.est_memory_mb;
                                affected += 1;
                            }
                        }
                    }
                    return tool_json_result(
                        json!({
                            "ok": true,
                            "source": "sample",
                            "dryRun": false,
                            "forwarded": false,
                            "affectedTabs": affected,
                            "estMemorySavedMb": round1(saved),
                            "message": format!("Marked {affected} sample tabs discarded in memory.")
                        }),
                        false,
                    );
                }

                if let Some(resp) = send_control_action(
                    &self.data_dir,
                    ControlAction::DiscardTabs {
                        tab_ids: tab_ids.clone(),
                    },
                ) {
                    return tool_json_result(
                        json!({
                            "ok": resp.ok,
                            "source": "live",
                            "dryRun": false,
                            "forwarded": true,
                            "affectedTabs": resp.affected_tabs,
                            "estMemorySavedMb": est_saved_mb,
                            "message": resp.message
                        }),
                        false,
                    );
                }

                match self.store.mark_tabs_discarded(&tab_ids) {
                    Ok((affected, saved)) => tool_json_result(
                        json!({
                            "ok": true,
                            "source": "live",
                            "dryRun": false,
                            "forwarded": false,
                            "affectedTabs": affected,
                            "estMemorySavedMb": saved,
                            "message": format!("Marked {affected} tabs discarded in SQLite (desktop app offline).")
                        }),
                        false,
                    ),
                    Err(err) => tool_error_result(err),
                }
            }
            _ => tool_error_result(format!("Unknown tool: {name}")),
        }
    }

    pub async fn handle_request(&self, req: JsonRpcRequest) -> Option<JsonRpcResponse> {
        let id = req.id?;
        let params = req.params.unwrap_or(Value::Null);

        let response = match req.method.as_str() {
            "initialize" => {
                let requested = params.get("protocolVersion").and_then(Value::as_str);
                let version = negotiate_protocol_version(requested);
                JsonRpcResponse::ok(
                    id,
                    json!({
                        "protocolVersion": version,
                        "capabilities": {
                            "tools": {},
                            "resources": {},
                            "prompts": {}
                        },
                        "serverInfo": {
                            "name": "tabline-mcp",
                            "version": env!("CARGO_PKG_VERSION")
                        }
                    }),
                )
            }
            "ping" => JsonRpcResponse::ok(id, json!({})),
            "tools/list" => JsonRpcResponse::ok(id, json!({ "tools": tool_definitions() })),
            "tools/call" => {
                let Some(name) = params.get("name").and_then(Value::as_str) else {
                    return Some(JsonRpcResponse::err(
                        id,
                        ERR_INVALID_PARAMS,
                        "Missing tool name in tools/call.",
                    ));
                };
                let args = params
                    .get("arguments")
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                JsonRpcResponse::ok(id, self.call_tool(name, &args).await)
            }
            "resources/list" => {
                JsonRpcResponse::ok(id, json!({ "resources": resource_definitions() }))
            }
            "resources/read" => {
                let Some(uri) = params.get("uri").and_then(Value::as_str) else {
                    return Some(JsonRpcResponse::err(
                        id,
                        ERR_INVALID_PARAMS,
                        "Missing resource uri in resources/read.",
                    ));
                };
                match self.read_resource(uri).await {
                    Ok(res) => JsonRpcResponse::ok(id, res),
                    Err(err) => JsonRpcResponse::err(id, ERR_INVALID_PARAMS, err),
                }
            }
            "prompts/list" => JsonRpcResponse::ok(id, json!({ "prompts": prompt_definitions() })),
            "prompts/get" => {
                let Some(name) = params.get("name").and_then(Value::as_str) else {
                    return Some(JsonRpcResponse::err(
                        id,
                        ERR_INVALID_PARAMS,
                        "Missing prompt name in prompts/get.",
                    ));
                };
                let args = params
                    .get("arguments")
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                match self.get_prompt(name, &args) {
                    Ok(res) => JsonRpcResponse::ok(id, res),
                    Err(err) => JsonRpcResponse::err(id, ERR_INVALID_PARAMS, err),
                }
            }
            other => JsonRpcResponse::err(
                id,
                ERR_METHOD_NOT_FOUND,
                format!("Method not found: {other}"),
            ),
        };
        Some(response)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_server(force_demo: bool) -> McpServer {
        let store = Arc::new(AppStore::open_in_memory().expect("in-memory store"));
        let env = Arc::new(EnvConfig {
            gemini_api_key: None,
            gemini_decision_model: "gemini-decision-2".to_string(),
            gemini_embedding_model: "gemini-embedding-2".to_string(),
            gemini_lite_model: "gemini-flash-lite-latest".to_string(),
            elasticsearch_url: "http://127.0.0.1:9".to_string(),
            elasticsearch_index: "tabline-test".to_string(),
        });
        let data_dir = std::env::temp_dir().join(format!("tabline-mcp-test-{}", Uuid::new_v4()));
        McpServer::new(store, env, data_dir, force_demo)
    }

    fn req(id: i64, method: &str, params: Value) -> JsonRpcRequest {
        JsonRpcRequest {
            jsonrpc: Some("2.0".to_string()),
            id: Some(json!(id)),
            method: method.to_string(),
            params: Some(params),
        }
    }

    fn parse_tool_payload(resp: JsonRpcResponse) -> Value {
        let result = resp.result.expect("result");
        let text = result["content"][0]["text"].as_str().expect("text");
        serde_json::from_str(text).expect("json payload")
    }

    #[tokio::test]
    async fn mcp_initialize_and_lists_capabilities() {
        let server = test_server(true);
        let init = server
            .handle_request(req(
                1,
                "initialize",
                json!({ "protocolVersion": "2025-03-26" }),
            ))
            .await
            .expect("response");
        let res = init.result.expect("init result");
        assert_eq!(res["protocolVersion"], "2025-03-26");
        assert_eq!(res["serverInfo"]["name"], "tabline-mcp");

        // Notification returns None.
        let notif = JsonRpcRequest {
            jsonrpc: Some("2.0".to_string()),
            id: None,
            method: "notifications/initialized".to_string(),
            params: None,
        };
        assert!(server.handle_request(notif).await.is_none());

        let tools = server
            .handle_request(req(2, "tools/list", json!({})))
            .await
            .expect("tools");
        let tool_list = tools.result.unwrap()["tools"].as_array().cloned().unwrap();
        assert_eq!(tool_list.len(), 16);
        assert!(tool_list.iter().all(|t| t["name"] != "tabline_close_tabs"));

        let resources = server
            .handle_request(req(3, "resources/list", json!({})))
            .await
            .expect("resources");
        assert_eq!(resources.result.unwrap()["resources"].as_array().unwrap().len(), 7);

        let prompts = server
            .handle_request(req(4, "prompts/list", json!({})))
            .await
            .expect("prompts");
        assert_eq!(prompts.result.unwrap()["prompts"].as_array().unwrap().len(), 3);
    }

    #[tokio::test]
    async fn mcp_reads_all_resources() {
        let server = test_server(true);
        for uri in [
            "tabline://overview",
            "tabline://tabs",
            "tabline://groups",
            "tabline://browsers",
            "tabline://snapshots",
            "tabline://rules",
            "tabline://graph",
        ] {
            let resp = server
                .handle_request(req(10, "resources/read", json!({ "uri": uri })))
                .await
                .expect("resource response");
            assert!(resp.error.is_none(), "error reading {uri}");
            let contents = resp.result.unwrap()["contents"].as_array().cloned().unwrap();
            assert_eq!(contents.len(), 1);
            assert_eq!(contents[0]["uri"], uri);
            let parsed: Value = serde_json::from_str(contents[0]["text"].as_str().unwrap()).unwrap();
            assert!(parsed.is_object());
        }
    }

    #[tokio::test]
    async fn mcp_fuzzy_search_and_grouping_tools() {
        let server = test_server(false);
        let tabs = sample_tabs();
        server.store.replace_all_live_tabs(&tabs).expect("seed live tabs");

        let search_resp = server
            .handle_request(req(
                1,
                "tools/call",
                json!({
                    "name": "tabline_search_tabs",
                    "arguments": { "query": "sqllite", "mode": "local", "limit": 5 }
                }),
            ))
            .await
            .expect("search");
        let search_payload = parse_tool_payload(search_resp);
        assert_eq!(search_payload["source"], "live");
        let hits = search_payload["hits"].as_array().unwrap();
        assert!(!hits.is_empty());
        assert!(hits
            .iter()
            .any(|h| h["tab"]["id"] == "t-28" || h["tab"]["id"] == "t-06"));

        let groups_resp = server
            .handle_request(req(
                2,
                "tools/call",
                json!({
                    "name": "tabline_list_groups",
                    "arguments": { "mode": "all" }
                }),
            ))
            .await
            .expect("groups");
        let groups_payload = parse_tool_payload(groups_resp);
        assert_eq!(groups_payload["source"], "live");
        assert!(!groups_payload["autoClusters"].as_array().unwrap().is_empty());

        let graph_resp = server
            .handle_request(req(
                3,
                "tools/call",
                json!({ "name": "tabline_get_graph", "arguments": {} }),
            ))
            .await
            .expect("graph");
        let graph_payload = parse_tool_payload(graph_resp);
        assert_eq!(graph_payload["stats"]["nodeCount"], tabs.len());
        assert!(graph_payload["stats"]["edgeCount"].as_u64().unwrap() > 0);

        let grp_resp = server
            .handle_request(req(
                4,
                "tools/call",
                json!({
                    "name": "tabline_create_group",
                    "arguments": { "name": "MCP Audit", "tabIds": ["t-01", "t-02"] }
                }),
            ))
            .await
            .expect("create group");
        let grp_payload = parse_tool_payload(grp_resp);
        assert_eq!(grp_payload["ok"], true);
        assert_eq!(grp_payload["affectedTabs"], 2);

        let snap_resp = server
            .handle_request(req(
                5,
                "tools/call",
                json!({
                    "name": "tabline_save_snapshot",
                    "arguments": { "name": "Before suspend", "tabIds": ["t-01", "t-02"] }
                }),
            ))
            .await
            .expect("snapshot");
        let snap_payload = parse_tool_payload(snap_resp);
        assert_eq!(snap_payload["snapshot"]["tabCount"], 2);
        let snap_id = snap_payload["snapshot"]["id"].as_str().unwrap().to_string();

        // Search inside snapshots as well.
        let snap_search = server
            .handle_request(req(
                6,
                "tools/call",
                json!({
                    "name": "tabline_search_tabs",
                    "arguments": { "query": "tauri", "mode": "local", "includeSnapshots": true }
                }),
            ))
            .await
            .expect("snapshot search");
        let snap_search_payload = parse_tool_payload(snap_search);
        assert!(snap_search_payload["snapshotHits"]
            .as_array()
            .unwrap()
            .iter()
            .any(|h| h["snapshotId"] == snap_id));

        // Verify dryRun defaults to true and leaves live_tabs undiscarded.
        let suspend_resp = server
            .handle_request(req(
                7,
                "tools/call",
                json!({
                    "name": "tabline_suspend_tabs",
                    "arguments": { "tabIds": ["t-01", "t-02"] }
                }),
            ))
            .await
            .expect("suspend dry run");
        let suspend_payload = parse_tool_payload(suspend_resp);
        assert_eq!(suspend_payload["dryRun"], true);
        let live_after = server.store.load_live_tabs().unwrap();
        assert!(!live_after.iter().find(|t| t.id == "t-01").unwrap().discarded);
    }
}
