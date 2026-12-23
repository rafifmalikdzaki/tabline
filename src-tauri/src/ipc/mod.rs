use crate::bridge::{BridgeState, OutgoingBridgeCommand};
use crate::browsers::discover_profiles;
use crate::cluster::{run_clustering, run_clustering_with_optional_ai};
use crate::env::EnvConfig;
use crate::fixtures::{sample_browsers, sample_memory_series, sample_tabs};
use crate::gemini::{
    evaluate_tab_decision, format_tab_document, vector_cosine,
};
use crate::models::{
    ActionOutcome, AppOverview, AppSettings, BrowserKind, BrowserProcessSummary,
    BrowserProfileInfo, BridgeStatus, ClusterConfig, ClusterMethod, ClusterResult, DecisionInsight,
    GroupRule, IndexOutcome, IntegrationStatus, SearchEngineMode, SearchResponse, SnapshotRecord,
    TabCluster, TabRecord,
};
use crate::monitor::ProcessMonitor;
use crate::providers::{build_decision_provider, build_embedding_provider, build_naming_provider};
use crate::search::{
    fuse_rrf, index_tabs_in_elasticsearch, local_bm25_search, probe_elasticsearch,
    query_elasticsearch, vector_search_local,
};
use crate::store::AppStore;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Arc;
use std::time::Instant;
use tauri::State;
use tokio::sync::RwLock;

pub struct AppState {
    pub store: Arc<AppStore>,
    pub monitor: Arc<RwLock<ProcessMonitor>>,
    pub bridge: Arc<RwLock<BridgeState>>,
    pub demo_tabs: Arc<RwLock<Vec<TabRecord>>>,
    pub env: Arc<EnvConfig>,
}

async fn current_tabs(state: &AppState, demo_mode: bool) -> Vec<TabRecord> {
    if demo_mode {
        state.demo_tabs.read().await.clone()
    } else {
        state.bridge.read().await.live_tabs.clone()
    }
}

async fn ensure_tab_embeddings(
    state: &AppState,
    tabs: &[TabRecord],
) -> Result<(usize, usize), String> {
    let existing = state.store.load_all_embeddings()?;
    let missing: Vec<&TabRecord> = tabs
        .iter()
        .filter(|t| !existing.contains_key(&t.canonical_url))
        .collect();

    if missing.is_empty() {
        return Ok((0, existing.len()));
    }

    let Some(embedder) = build_embedding_provider(&state.env) else {
        return Err("No embedding provider configured (set GEMINI_API_KEY in .env).".to_string());
    };

    let mut seen_urls = HashSet::new();
    let mut unique_tabs = Vec::new();
    for tab in missing {
        if seen_urls.insert(tab.canonical_url.clone()) {
            unique_tabs.push(tab);
        }
    }

    let texts: Vec<String> = unique_tabs.iter().map(|t| format_tab_document(t)).collect();
    let vectors = embedder.embed_batch(&texts, "RETRIEVAL_DOCUMENT").await?;

    let mut created = 0usize;
    for (tab, vec) in unique_tabs.into_iter().zip(vectors.into_iter()) {
        state
            .store
            .upsert_embedding(&tab.canonical_url, &state.env.gemini_embedding_model, &vec)?;
        created += 1;
    }

    let total = state.store.count_embeddings()?;
    Ok((created, total))
}

#[tauri::command]
pub async fn get_overview(state: State<'_, AppState>) -> Result<AppOverview, String> {
    let settings = state.store.get_settings()?;
    let rules = state.store.list_rules()?;
    let tabs = current_tabs(&state, settings.demo_mode).await;
    let bridge = state.bridge.read().await.status();

    let (browsers, memory_series, total_memory_mb, total_cpu_pct) = if settings.demo_mode {
        let browsers = sample_browsers(&tabs);
        let series = sample_memory_series();
        let mem: f64 = browsers.iter().map(|b| b.memory_mb).sum();
        let cpu: f32 = browsers.iter().map(|b| b.cpu_pct).sum();
        (
            browsers,
            series,
            (mem * 10.0).round() / 10.0,
            (cpu * 10.0).round() / 10.0,
        )
    } else {
        let mut counts: HashMap<BrowserKind, usize> = HashMap::new();
        for t in &tabs {
            *counts.entry(t.browser).or_insert(0) += 1;
        }
        let connected = state.bridge.read().await.connected_map();
        let mut monitor = state.monitor.write().await;
        let (browsers, latest) = monitor.sample(&counts, &connected);
        let cpu: f32 = browsers.iter().map(|b| b.cpu_pct).sum();
        let series = monitor.history();
        (browsers, series, latest.total_mb, (cpu * 10.0).round() / 10.0)
    };

    let duplicate_tabs = tabs.iter().filter(|t| t.duplicate_of.is_some()).count();
    let idle_tabs = tabs
        .iter()
        .filter(|t| !t.discarded && !t.pinned && t.idle_minutes >= settings.idle_threshold_minutes)
        .count();
    let est_savings_mb: f64 = tabs
        .iter()
        .filter(|t| {
            !t.discarded
                && (t.duplicate_of.is_some()
                    || (!t.pinned && t.idle_minutes >= settings.idle_threshold_minutes))
        })
        .map(|t| t.est_memory_mb)
        .sum();
    let active_browsers = browsers.iter().filter(|b| b.running).count();

    let cluster_preview = run_clustering(
        &tabs,
        &rules,
        &ClusterConfig {
            similarity_threshold: settings.similarity_threshold,
            ..ClusterConfig::default()
        },
        settings.idle_threshold_minutes,
    );

    Ok(AppOverview {
        demo_mode: settings.demo_mode,
        total_memory_mb,
        total_cpu_pct,
        open_tabs: tabs.len(),
        duplicate_tabs,
        idle_tabs,
        active_browsers,
        est_savings_mb: (est_savings_mb * 10.0).round() / 10.0,
        browsers,
        memory_series,
        cluster_preview,
        bridge,
        settings,
    })
}

#[tauri::command]
pub async fn get_tabs(state: State<'_, AppState>) -> Result<Vec<TabRecord>, String> {
    let settings = state.store.get_settings()?;
    Ok(current_tabs(&state, settings.demo_mode).await)
}

#[tauri::command]
pub async fn get_browsers(state: State<'_, AppState>) -> Result<Vec<BrowserProcessSummary>, String> {
    let settings = state.store.get_settings()?;
    let tabs = current_tabs(&state, settings.demo_mode).await;
    if settings.demo_mode {
        return Ok(sample_browsers(&tabs));
    }
    let mut counts: HashMap<BrowserKind, usize> = HashMap::new();
    for t in &tabs {
        *counts.entry(t.browser).or_insert(0) += 1;
    }
    let connected = state.bridge.read().await.connected_map();
    let (browsers, _) = state.monitor.write().await.sample(&counts, &connected);
    Ok(browsers)
}

#[tauri::command]
pub async fn get_profiles() -> Result<Vec<BrowserProfileInfo>, String> {
    Ok(discover_profiles())
}

#[tauri::command]
pub async fn cluster_tabs(
    state: State<'_, AppState>,
    config: ClusterConfig,
) -> Result<ClusterResult, String> {
    let settings = state.store.get_settings()?;
    let rules = state.store.list_rules()?;
    let tabs = current_tabs(&state, settings.demo_mode).await;

    if config.method == ClusterMethod::Embeddings {
        let started = Instant::now();
        let _ = ensure_tab_embeddings(&state, &tabs).await;
        let embeddings = state.store.load_all_embeddings()?;
        if embeddings.is_empty() {
            let mut fallback = run_clustering(
                &tabs,
                &rules,
                &ClusterConfig {
                    method: ClusterMethod::Hybrid,
                    ..config
                },
                settings.idle_threshold_minutes,
            );
            fallback.method = ClusterMethod::Embeddings;
            fallback.ai_note = Some(
                "No Gemini embeddings cached yet; fell back to hybrid TF-IDF.".to_string(),
            );
            return Ok(fallback);
        }

        // Union-Find over cosine similarity of cached 768-d Gemini embeddings.
        let n = tabs.len();
        let mut parent: Vec<usize> = (0..n).collect();
        fn find(p: &mut [usize], mut x: usize) -> usize {
            while p[x] != x {
                p[x] = p[p[x]];
                x = p[x];
            }
            x
        }
        let threshold = (config.similarity_threshold + 0.45).clamp(0.58, 0.88);
        let mut pairs = Vec::new();
        for i in 0..n {
            let Some(vi) = embeddings.get(&tabs[i].canonical_url) else {
                continue;
            };
            for j in (i + 1)..n {
                let Some(vj) = embeddings.get(&tabs[j].canonical_url) else {
                    continue;
                };
                let sim = vector_cosine(vi, vj);
                if sim >= threshold {
                    let ri = find(&mut parent, i);
                    let rj = find(&mut parent, j);
                    if ri != rj {
                        parent[rj] = ri;
                    }
                    pairs.push((i, sim));
                }
            }
        }

        let mut comps: HashMap<usize, Vec<usize>> = HashMap::new();
        for i in 0..n {
            let r = find(&mut parent, i);
            comps.entry(r).or_default().push(i);
        }

        let mut clusters = Vec::new();
        let mut grouped = HashSet::new();
        for (idx, (root, indices)) in comps.into_iter().enumerate() {
            if indices.len() < config.min_group_size.max(2) {
                continue;
            }
            let group_tabs: Vec<TabRecord> = indices.iter().map(|&i| tabs[i].clone()).collect();
            for t in &group_tabs {
                grouped.insert(t.id.clone());
            }
            let mut domain_freq: HashMap<String, usize> = HashMap::new();
            for t in &group_tabs {
                *domain_freq.entry(t.domain.clone()).or_insert(0) += 1;
            }
            let mut top_terms: Vec<(String, usize)> = domain_freq.into_iter().collect();
            top_terms.sort_by(|a, b| b.1.cmp(&a.1));
            let label = top_terms
                .first()
                .map(|(d, _)| d.clone())
                .unwrap_or_else(|| format!("Topic {}", idx + 1));
            let scores: Vec<f64> = pairs
                .iter()
                .filter(|(i, _)| find(&mut parent, *i) == root)
                .map(|(_, s)| *s)
                .collect();
            let avg = if scores.is_empty() {
                threshold
            } else {
                scores.iter().sum::<f64>() / scores.len() as f64
            };
            let browsers: Vec<BrowserKind> = group_tabs
                .iter()
                .map(|t| t.browser)
                .collect::<HashSet<_>>()
                .into_iter()
                .collect();
            let est_memory_mb: f64 = group_tabs
                .iter()
                .filter(|t| !t.discarded)
                .map(|t| t.est_memory_mb)
                .sum();
            clusters.push(TabCluster {
                id: format!("emb-{idx}"),
                name: label,
                reason: format!(
                    "Gemini {} vector cos >= {:.2} (avg {:.2})",
                    state.env.gemini_embedding_model, threshold, avg
                ),
                source: "gemini-embedding".to_string(),
                confidence: (avg * 100.0).round() / 100.0,
                top_terms: top_terms.into_iter().take(4).map(|(k, _)| k).collect(),
                browsers,
                tab_ids: group_tabs.iter().map(|t| t.id.clone()).collect(),
                duplicate_count: group_tabs.iter().filter(|t| t.duplicate_of.is_some()).count(),
                idle_count: group_tabs
                    .iter()
                    .filter(|t| !t.discarded && t.idle_minutes >= settings.idle_threshold_minutes)
                    .count(),
                est_memory_mb: (est_memory_mb * 10.0).round() / 10.0,
                sample_pairs: Vec::new(),
                tabs: group_tabs,
            });
        }

        clusters.sort_by(|a, b| {
            b.est_memory_mb
                .partial_cmp(&a.est_memory_mb)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        let ungrouped_tabs: Vec<TabRecord> = tabs
            .iter()
            .filter(|t| !grouped.contains(&t.id))
            .cloned()
            .collect();
        return Ok(ClusterResult {
            method: ClusterMethod::Embeddings,
            similarity_threshold: threshold,
            used_ai: true,
            ai_note: Some(format!(
                "Clustered with cached {} vectors (768-d cosine).",
                state.env.gemini_embedding_model
            )),
            total_tabs: tabs.len(),
            grouped_tabs: tabs.len() - ungrouped_tabs.len(),
            clusters,
            ungrouped_tabs,
            duration_ms: ((started.elapsed().as_secs_f64() * 1000.0) * 100.0).round() / 100.0,
        });
    }

    if config.method == ClusterMethod::Decisions {
        let started = Instant::now();
        let Some(api_key) = state.env.gemini_api_key.as_deref() else {
            let mut fallback = run_clustering(
                &tabs,
                &rules,
                &ClusterConfig {
                    method: ClusterMethod::Hybrid,
                    ..config
                },
                settings.idle_threshold_minutes,
            );
            fallback.method = ClusterMethod::Decisions;
            fallback.ai_note = Some(
                "GEMINI_API_KEY not found in .env; fell back to hybrid rules + TF-IDF.".to_string(),
            );
            return Ok(fallback);
        };

        let mut by_category: BTreeMap<String, Vec<(TabRecord, f64)>> = BTreeMap::new();
        for tab in tabs.iter().take(24) {
            if let Ok(insight) =
                evaluate_tab_decision(api_key, &state.env.gemini_decision_model, tab).await
            {
                by_category
                    .entry(insight.category)
                    .or_default()
                    .push((tab.clone(), insight.category_confidence));
            }
        }
        if by_category.is_empty() {
            let mut fallback = run_clustering(
                &tabs,
                &rules,
                &ClusterConfig {
                    method: ClusterMethod::Hybrid,
                    ..config
                },
                settings.idle_threshold_minutes,
            );
            fallback.method = ClusterMethod::Decisions;
            fallback.ai_note =
                Some("Decisions API returned no answers; fell back to hybrid.".to_string());
            return Ok(fallback);
        }

        let mut clusters = Vec::new();
        let mut grouped = HashSet::new();
        for (idx, (cat, items)) in by_category.into_iter().enumerate() {
            let avg_conf =
                items.iter().map(|(_, c)| *c).sum::<f64>() / items.len().max(1) as f64;
            let group_tabs: Vec<TabRecord> = items.into_iter().map(|(t, _)| t).collect();
            for t in &group_tabs {
                grouped.insert(t.id.clone());
            }
            let browsers: Vec<BrowserKind> = group_tabs
                .iter()
                .map(|t| t.browser)
                .collect::<HashSet<_>>()
                .into_iter()
                .collect();
            let est_memory_mb: f64 = group_tabs
                .iter()
                .filter(|t| !t.discarded)
                .map(|t| t.est_memory_mb)
                .sum();
            let title = {
                let mut ch = cat.chars();
                match ch.next() {
                    Some(f) => f.to_uppercase().collect::<String>() + ch.as_str(),
                    None => cat.clone(),
                }
            };
            clusters.push(TabCluster {
                id: format!("dec-{idx}"),
                name: title,
                reason: format!(
                    "{} choice (avg conf {:.0}%, 0 output tokens)",
                    state.env.gemini_decision_model,
                    avg_conf * 100.0
                ),
                source: "gemini-decision".to_string(),
                confidence: (avg_conf * 100.0).round() / 100.0,
                top_terms: vec![cat],
                browsers,
                tab_ids: group_tabs.iter().map(|t| t.id.clone()).collect(),
                duplicate_count: group_tabs.iter().filter(|t| t.duplicate_of.is_some()).count(),
                idle_count: group_tabs
                    .iter()
                    .filter(|t| !t.discarded && t.idle_minutes >= settings.idle_threshold_minutes)
                    .count(),
                est_memory_mb: (est_memory_mb * 10.0).round() / 10.0,
                sample_pairs: Vec::new(),
                tabs: group_tabs,
            });
        }
        clusters.sort_by(|a, b| {
            b.est_memory_mb
                .partial_cmp(&a.est_memory_mb)
                .unwrap_or(std::cmp::Ordering::Equal)
        });
        let ungrouped_tabs: Vec<TabRecord> = tabs
            .iter()
            .filter(|t| !grouped.contains(&t.id))
            .cloned()
            .collect();
        return Ok(ClusterResult {
            method: ClusterMethod::Decisions,
            similarity_threshold: config.similarity_threshold,
            used_ai: true,
            ai_note: Some(format!(
                "Classified with {} (single-pass prefill, 0 output tokens).",
                state.env.gemini_decision_model
            )),
            total_tabs: tabs.len(),
            grouped_tabs: tabs.len() - ungrouped_tabs.len(),
            clusters,
            ungrouped_tabs,
            duration_ms: ((started.elapsed().as_secs_f64() * 1000.0) * 100.0).round() / 100.0,
        });
    }

    Ok(run_clustering_with_optional_ai(
        &tabs,
        &rules,
        &config,
        settings.idle_threshold_minutes,
        &settings.ai,
    )
    .await)
}

#[tauri::command]
pub async fn get_integration_status(
    state: State<'_, AppState>,
) -> Result<IntegrationStatus, String> {
    let es_ok = probe_elasticsearch(&state.env.elasticsearch_url).await;
    let cached_embeddings = state.store.count_embeddings().unwrap_or(0);
    Ok(IntegrationStatus {
        gemini_configured: state.env.gemini_api_key.is_some(),
        gemini_decision_model: state.env.gemini_decision_model.clone(),
        gemini_embedding_model: state.env.gemini_embedding_model.clone(),
        elasticsearch_url: state.env.elasticsearch_url.clone(),
        elasticsearch_reachable: es_ok,
        cached_embeddings,
    })
}

#[tauri::command]
pub async fn index_search_tabs(state: State<'_, AppState>) -> Result<IndexOutcome, String> {
    let settings = state.store.get_settings()?;
    let tabs = current_tabs(&state, settings.demo_mode).await;

    let (es_indexed, es_err) = match index_tabs_in_elasticsearch(
        &state.env.elasticsearch_url,
        &state.env.elasticsearch_index,
        &tabs,
    )
    .await
    {
        Ok(n) => (n, None),
        Err(e) => (0, Some(e)),
    };

    let (emb_created, emb_cached, emb_err) = match ensure_tab_embeddings(&state, &tabs).await {
        Ok((created, total)) => (created, total, None),
        Err(e) => (0, state.store.count_embeddings().unwrap_or(0), Some(e)),
    };

    let message = format!(
        "Indexed {es_indexed} tabs in Elasticsearch; {emb_created} new Gemini embeddings ({emb_cached} cached)."
    );

    Ok(IndexOutcome {
        elasticsearch_indexed: es_indexed,
        elasticsearch_error: es_err,
        embeddings_created: emb_created,
        embeddings_cached: emb_cached,
        embeddings_error: emb_err,
        message,
    })
}

#[tauri::command]
pub async fn search_tabs(
    state: State<'_, AppState>,
    query: String,
    mode: SearchEngineMode,
    limit: Option<usize>,
) -> Result<SearchResponse, String> {
    let started = Instant::now();
    let settings = state.store.get_settings()?;
    let tabs = current_tabs(&state, settings.demo_mode).await;
    let max_hits = limit.unwrap_or(20).clamp(1, 100);
    let q = query.trim();

    if q.is_empty() {
        let initial: Vec<(String, f64, Vec<String>)> = tabs
            .iter()
            .take(max_hits)
            .map(|t| (t.id.clone(), 0.0, Vec::new()))
            .collect();
        return Ok(fuse_rrf(
            &tabs,
            mode,
            &initial,
            &[],
            "ready".to_string(),
            None,
            started,
            max_hits,
        ));
    }

    let mut notes = Vec::new();
    let mut lexical_hits: Vec<(String, f64, Vec<String>)> = Vec::new();
    let mut vector_hits: Vec<(String, f64)> = Vec::new();
    let mut used: Vec<String> = Vec::new();

    if matches!(mode, SearchEngineMode::Hybrid | SearchEngineMode::Elastic | SearchEngineMode::Local) {
        if matches!(mode, SearchEngineMode::Hybrid | SearchEngineMode::Elastic) {
            match query_elasticsearch(
                &state.env.elasticsearch_url,
                &state.env.elasticsearch_index,
                q,
                max_hits,
            )
            .await
            {
                Ok(hits) => {
                    lexical_hits = hits.into_iter().map(|(id, s)| (id, s, Vec::new())).collect();
                    used.push("elasticsearch".to_string());
                }
                Err(_) => {
                    lexical_hits = local_bm25_search(&tabs, q, max_hits);
                    used.push("local-bm25".to_string());
                    notes.push("Elasticsearch unreachable; used local BM25 fallback.".to_string());
                }
            }
        } else {
            lexical_hits = local_bm25_search(&tabs, q, max_hits);
            used.push("local-bm25".to_string());
        }
    }

    if matches!(mode, SearchEngineMode::Hybrid | SearchEngineMode::Vector) {
        if let Some(embedder) = build_embedding_provider(&state.env) {
            let embeddings = state.store.load_all_embeddings()?;
            if !embeddings.is_empty() {
                match embedder.embed_query(q).await {
                    Ok(q_vec) => {
                        vector_hits = vector_search_local(&tabs, &embeddings, &q_vec, max_hits);
                        used.push(embedder.provider_id().to_string());
                    }
                    Err(err) => {
                        notes.push(format!("Vector query skipped: {err}"));
                    }
                }
            } else {
                notes.push("No cached vectors yet. Click Index tabs to embed with Gemini.".to_string());
            }
        } else {
            notes.push("No embedding provider configured for vector search.".to_string());
        }
    }

    let engine_used = if used.is_empty() {
        "none".to_string()
    } else {
        used.join(" + ")
    };

    Ok(fuse_rrf(
        &tabs,
        mode,
        &lexical_hits,
        &vector_hits,
        engine_used,
        if notes.is_empty() {
            None
        } else {
            Some(notes.join(" "))
        },
        started,
        max_hits,
    ))
}

#[tauri::command]
pub async fn run_decisions_triage(
    state: State<'_, AppState>,
    tab_ids: Option<Vec<String>>,
) -> Result<Vec<DecisionInsight>, String> {
    let provider = build_decision_provider(&state.env);
    let settings = state.store.get_settings()?;
    let tabs = current_tabs(&state, settings.demo_mode).await;
    let selected: Vec<TabRecord> = match tab_ids {
        Some(ids) => tabs.into_iter().filter(|t| ids.contains(&t.id)).collect(),
        None => tabs.into_iter().take(12).collect(),
    };

    let mut insights = Vec::new();
    for tab in selected {
        if let Ok(d) = provider.classify_tab(&tab).await {
            insights.push(d);
        }
    }
    Ok(insights)
}

#[tauri::command]
pub async fn suggest_group_name(
    state: State<'_, AppState>,
    tab_ids: Vec<String>,
) -> Result<String, String> {
    let settings = state.store.get_settings()?;
    let tabs = current_tabs(&state, settings.demo_mode).await;
    let subset: Vec<TabRecord> = tabs
        .into_iter()
        .filter(|t| tab_ids.contains(&t.id))
        .collect();
    let namer = build_naming_provider(&state.env);
    namer.suggest_name(&subset).await
}

#[tauri::command]
pub async fn focus_tab(
    state: State<'_, AppState>,
    tab_id: String,
    browser: BrowserKind,
) -> Result<ActionOutcome, String> {
    let settings = state.store.get_settings()?;
    if settings.demo_mode {
        let mut tabs = state.demo_tabs.write().await;
        for t in tabs.iter_mut() {
            t.active = t.id == tab_id;
            if t.active {
                t.discarded = false;
                t.idle_minutes = 0;
            }
        }
        return Ok(ActionOutcome {
            ok: true,
            affected_tabs: 1,
            est_memory_saved_mb: 0.0,
            message: format!("Focused existing tab in {} (sample mode).", browser.display_name()),
        });
    }

    let raw_id = tab_id.split(':').nth(1).unwrap_or(&tab_id).to_string();
    let sent = state
        .bridge
        .read()
        .await
        .send_to_browser(browser, &OutgoingBridgeCommand::FocusTab { tab_id: raw_id });
    if sent {
        let _ = state.store.mark_tab_active(&tab_id, browser);
        if let Ok(reloaded) = state.store.load_live_tabs() {
            state.bridge.write().await.live_tabs = reloaded;
        }
    }
    Ok(ActionOutcome {
        ok: sent,
        affected_tabs: if sent { 1 } else { 0 },
        est_memory_saved_mb: 0.0,
        message: if sent {
            format!("Switched to existing {} tab.", browser.display_name())
        } else {
            format!("Connect the {} companion extension to focus live tabs.", browser.display_name())
        },
    })
}

#[tauri::command]
pub async fn open_tab_new(
    state: State<'_, AppState>,
    url: String,
    browser: BrowserKind,
) -> Result<ActionOutcome, String> {
    let settings = state.store.get_settings()?;
    if settings.demo_mode {
        return Ok(ActionOutcome {
            ok: true,
            affected_tabs: 1,
            est_memory_saved_mb: 0.0,
            message: format!("Opened URL in a new {} tab.", browser.display_name()),
        });
    }
    let sent = state.bridge.read().await.send_to_browser(
        browser,
        &OutgoingBridgeCommand::OpenTabs {
            urls: vec![url.clone()],
        },
    );
    Ok(ActionOutcome {
        ok: sent,
        affected_tabs: if sent { 1 } else { 0 },
        est_memory_saved_mb: 0.0,
        message: if sent {
            format!("Opened new tab in {}.", browser.display_name())
        } else {
            format!("Connect the {} companion extension to open live tabs.", browser.display_name())
        },
    })
}

#[tauri::command]
pub async fn discard_tabs(
    state: State<'_, AppState>,
    tab_ids: Vec<String>,
) -> Result<ActionOutcome, String> {
    let settings = state.store.get_settings()?;
    let mut saved_mb = 0.0;
    let mut affected = 0usize;

    if settings.demo_mode {
        let mut tabs = state.demo_tabs.write().await;
        for tab in tabs.iter_mut() {
            if tab_ids.contains(&tab.id) && !tab.discarded {
                tab.discarded = true;
                saved_mb += tab.est_memory_mb;
                affected += 1;
            }
        }
    } else {
        let mut by_browser: HashMap<BrowserKind, Vec<String>> = HashMap::new();
        {
            let bridge = state.bridge.read().await;
            for tab in &bridge.live_tabs {
                if tab_ids.contains(&tab.id) && !tab.discarded {
                    saved_mb += tab.est_memory_mb;
                    affected += 1;
                    if let Some(raw_id) = tab.id.split(':').nth(1) {
                        by_browser
                            .entry(tab.browser)
                            .or_default()
                            .push(raw_id.to_string());
                    }
                }
            }
            for (browser, ids) in &by_browser {
                bridge.send_to_browser(
                    *browser,
                    &OutgoingBridgeCommand::DiscardTabs {
                        tab_ids: ids.clone(),
                    },
                );
            }
        }
        let _ = state.store.mark_tabs_discarded(&tab_ids);
        if let Ok(reloaded) = state.store.load_live_tabs() {
            state.bridge.write().await.live_tabs = reloaded;
        }
    }

    Ok(ActionOutcome {
        ok: true,
        affected_tabs: affected,
        est_memory_saved_mb: (saved_mb * 10.0).round() / 10.0,
        message: format!("Suspended {affected} tabs."),
    })
}

#[tauri::command]
pub async fn close_tabs(
    state: State<'_, AppState>,
    tab_ids: Vec<String>,
) -> Result<ActionOutcome, String> {
    let settings = state.store.get_settings()?;
    let mut saved_mb = 0.0;
    let mut affected = 0usize;

    if settings.demo_mode {
        let mut tabs = state.demo_tabs.write().await;
        tabs.retain(|tab| {
            if tab_ids.contains(&tab.id) {
                if !tab.discarded {
                    saved_mb += tab.est_memory_mb;
                }
                affected += 1;
                false
            } else {
                true
            }
        });
        crate::cluster::rules::mark_duplicates(&mut tabs);
    } else {
        let mut by_browser: HashMap<BrowserKind, Vec<String>> = HashMap::new();
        {
            let bridge = state.bridge.read().await;
            for tab in &bridge.live_tabs {
                if tab_ids.contains(&tab.id) {
                    saved_mb += tab.est_memory_mb;
                    affected += 1;
                    if let Some(raw_id) = tab.id.split(':').nth(1) {
                        by_browser
                            .entry(tab.browser)
                            .or_default()
                            .push(raw_id.to_string());
                    }
                }
            }
            for (browser, ids) in by_browser {
                bridge.send_to_browser(browser, &OutgoingBridgeCommand::CloseTabs { tab_ids: ids });
            }
        }
        let _ = state.store.delete_live_tabs(&tab_ids);
        if let Ok(reloaded) = state.store.load_live_tabs() {
            state.bridge.write().await.live_tabs = reloaded;
        }
    }

    Ok(ActionOutcome {
        ok: true,
        affected_tabs: affected,
        est_memory_saved_mb: (saved_mb * 10.0).round() / 10.0,
        message: format!("Closed {affected} tabs."),
    })
}

#[tauri::command]
pub async fn apply_group(
    state: State<'_, AppState>,
    name: String,
    tab_ids: Vec<String>,
) -> Result<ActionOutcome, String> {
    let settings = state.store.get_settings()?;
    if settings.demo_mode {
        let mut tabs = state.demo_tabs.write().await;
        let mut count = 0usize;
        for tab in tabs.iter_mut() {
            if tab_ids.contains(&tab.id) {
                tab.group_name = Some(name.clone());
                count += 1;
            }
        }
        return Ok(ActionOutcome {
            ok: true,
            affected_tabs: count,
            est_memory_saved_mb: 0.0,
            message: format!("Grouped {count} tabs under {name}."),
        });
    }

    let _ = state.store.update_tab_group(&tab_ids, Some(&name));
    let mut by_browser: HashMap<BrowserKind, Vec<String>> = HashMap::new();
    let mut count = 0usize;
    {
        let mut guard = state.bridge.write().await;
        if let Ok(reloaded) = state.store.load_live_tabs() {
            guard.live_tabs = reloaded;
        }
        for tab in &guard.live_tabs {
            if tab_ids.contains(&tab.id) {
                if let Some(raw_id) = tab.id.split(':').nth(1) {
                    by_browser
                        .entry(tab.browser)
                        .or_default()
                        .push(raw_id.to_string());
                }
            }
        }
        for (browser, ids) in by_browser {
            count += ids.len();
            guard.send_to_browser(
                browser,
                &OutgoingBridgeCommand::GroupTabs {
                    name: name.clone(),
                    tab_ids: ids,
                },
            );
        }
    }

    Ok(ActionOutcome {
        ok: true,
        affected_tabs: count,
        est_memory_saved_mb: 0.0,
        message: format!("Sent group command for {count} tabs."),
    })
}

#[tauri::command]
pub async fn save_snapshot(
    state: State<'_, AppState>,
    name: String,
    tab_ids: Option<Vec<String>>,
) -> Result<SnapshotRecord, String> {
    let settings = state.store.get_settings()?;
    let tabs = current_tabs(&state, settings.demo_mode).await;
    let subset: Vec<TabRecord> = match tab_ids {
        Some(ids) => tabs.into_iter().filter(|t| ids.contains(&t.id)).collect(),
        None => tabs,
    };
    state.store.save_snapshot(&name, &subset)
}

#[tauri::command]
pub async fn list_snapshots(state: State<'_, AppState>) -> Result<Vec<SnapshotRecord>, String> {
    state.store.list_snapshots()
}

#[tauri::command]
pub async fn delete_snapshot(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.store.delete_snapshot(&id)
}

#[tauri::command]
pub async fn list_rules(state: State<'_, AppState>) -> Result<Vec<GroupRule>, String> {
    state.store.list_rules()
}

#[tauri::command]
pub async fn upsert_rule(state: State<'_, AppState>, rule: GroupRule) -> Result<(), String> {
    state.store.upsert_rule(&rule)
}

#[tauri::command]
pub async fn delete_rule(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.store.delete_rule(&id)
}

#[tauri::command]
pub async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    state.store.get_settings()
}

#[tauri::command]
pub async fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<(), String> {
    state.store.save_settings(&settings)
}

#[tauri::command]
pub async fn get_bridge_status(state: State<'_, AppState>) -> Result<BridgeStatus, String> {
    Ok(state.bridge.read().await.status())
}

#[tauri::command]
pub async fn regenerate_bridge_token(state: State<'_, AppState>) -> Result<String, String> {
    Ok(state.bridge.write().await.regenerate_token())
}

#[tauri::command]
pub async fn reset_demo_tabs(state: State<'_, AppState>) -> Result<(), String> {
    *state.demo_tabs.write().await = sample_tabs();
    Ok(())
}
