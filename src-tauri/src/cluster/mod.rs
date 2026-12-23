pub mod ai;
pub mod rules;
pub mod tfidf;

use crate::models::{
    AiProviderConfig, BrowserKind, ClusterConfig, ClusterMethod, ClusterResult, GroupRule,
    TabCluster, TabRecord,
};
use std::collections::{BTreeMap, HashSet};
use std::time::Instant;

fn finalize_cluster(
    id: String,
    name: String,
    reason: String,
    source: String,
    confidence: f64,
    top_terms: Vec<String>,
    tabs: Vec<TabRecord>,
    idle_threshold_minutes: i64,
    sample_pairs: Vec<crate::models::SimilarityPair>,
) -> TabCluster {
    let mut browser_set = Vec::new();
    let mut seen: HashSet<BrowserKind> = HashSet::new();
    let mut duplicate_count = 0usize;
    let mut idle_count = 0usize;
    let mut est_memory_mb = 0.0;
    let mut tab_ids = Vec::new();

    for t in &tabs {
        tab_ids.push(t.id.clone());
        if seen.insert(t.browser) {
            browser_set.push(t.browser);
        }
        if t.duplicate_of.is_some() {
            duplicate_count += 1;
        }
        if t.idle_minutes >= idle_threshold_minutes && !t.discarded {
            idle_count += 1;
        }
        if !t.discarded {
            est_memory_mb += t.est_memory_mb;
        }
    }

    TabCluster {
        id,
        name,
        reason,
        source,
        confidence,
        top_terms,
        browsers: browser_set,
        tab_ids,
        tabs,
        duplicate_count,
        idle_count,
        est_memory_mb: (est_memory_mb * 10.0).round() / 10.0,
        sample_pairs,
    }
}

pub fn run_clustering(
    input_tabs: &[TabRecord],
    rules: &[GroupRule],
    config: &ClusterConfig,
    idle_threshold_minutes: i64,
) -> ClusterResult {
    let started = Instant::now();
    let mut tabs = input_tabs.to_vec();
    rules::mark_duplicates(&mut tabs);

    let mut clusters = Vec::new();
    let mut claimed: HashSet<String> = HashSet::new();
    let min_size = config.min_group_size.max(1);

    if matches!(
        config.method,
        ClusterMethod::Rules | ClusterMethod::Hybrid | ClusterMethod::Ai
    ) {
        let mut by_rule: BTreeMap<String, (String, Vec<TabRecord>)> = BTreeMap::new();
        for tab in &tabs {
            if let Some(rule) = rules::match_rule(tab, rules) {
                let entry = by_rule
                    .entry(rule.target_group.clone())
                    .or_insert_with(|| (rule.pattern.clone(), Vec::new()));
                entry.1.push(tab.clone());
            }
        }
        for (idx, (group_name, (pattern, group_tabs))) in by_rule.into_iter().enumerate() {
            if group_tabs.len() >= min_size {
                for t in &group_tabs {
                    claimed.insert(t.id.clone());
                }
                clusters.push(finalize_cluster(
                    format!("rule-{idx}"),
                    group_name,
                    format!("Matched rule pattern: {pattern}"),
                    "rule".to_string(),
                    1.0,
                    vec![pattern],
                    group_tabs,
                    idle_threshold_minutes,
                    Vec::new(),
                ));
            }
        }
    }

    let remaining: Vec<TabRecord> = tabs
        .iter()
        .filter(|t| !claimed.contains(&t.id))
        .cloned()
        .collect();

    if config.method == ClusterMethod::Domain {
        let mut by_domain: BTreeMap<String, Vec<TabRecord>> = BTreeMap::new();
        for tab in remaining {
            by_domain.entry(tab.domain.clone()).or_default().push(tab);
        }
        for (idx, (domain, group_tabs)) in by_domain.into_iter().enumerate() {
            if group_tabs.len() >= min_size {
                for t in &group_tabs {
                    claimed.insert(t.id.clone());
                }
                clusters.push(finalize_cluster(
                    format!("dom-{idx}"),
                    domain.clone(),
                    format!("Shared registrable domain ({domain})"),
                    "domain".to_string(),
                    0.95,
                    vec![domain],
                    group_tabs,
                    idle_threshold_minutes,
                    Vec::new(),
                ));
            }
        }
    } else if matches!(
        config.method,
        ClusterMethod::Tfidf | ClusterMethod::Hybrid | ClusterMethod::Ai
    ) {
        let components = tfidf::cluster_by_tfidf(&remaining, config.similarity_threshold, min_size);
        for (idx, comp) in components.into_iter().enumerate() {
            let group_tabs: Vec<TabRecord> = comp
                .indices
                .into_iter()
                .map(|i| remaining[i].clone())
                .collect();
            for t in &group_tabs {
                claimed.insert(t.id.clone());
            }
            let name = tfidf::humanize_terms(&comp.top_terms);
            let reason = format!(
                "TF-IDF cosine >= {:.2} (avg {:.2})",
                config.similarity_threshold, comp.avg_score
            );
            clusters.push(finalize_cluster(
                format!("tfidf-{idx}"),
                name,
                reason,
                "tfidf".to_string(),
                comp.avg_score,
                comp.top_terms,
                group_tabs,
                idle_threshold_minutes,
                comp.pairs,
            ));
        }
    }

    clusters.sort_by(|a, b| {
        b.est_memory_mb
            .partial_cmp(&a.est_memory_mb)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let ungrouped_tabs: Vec<TabRecord> = tabs
        .into_iter()
        .filter(|t| !claimed.contains(&t.id))
        .collect();
    let grouped_tabs = input_tabs.len() - ungrouped_tabs.len();
    let duration_ms = ((started.elapsed().as_secs_f64() * 1000.0) * 100.0).round() / 100.0;

    ClusterResult {
        method: config.method,
        similarity_threshold: config.similarity_threshold,
        used_ai: false,
        ai_note: None,
        total_tabs: input_tabs.len(),
        grouped_tabs,
        clusters,
        ungrouped_tabs,
        duration_ms,
    }
}

pub async fn run_clustering_with_optional_ai(
    input_tabs: &[TabRecord],
    rules: &[GroupRule],
    config: &ClusterConfig,
    idle_threshold_minutes: i64,
    ai_config: &AiProviderConfig,
) -> ClusterResult {
    let mut result = run_clustering(input_tabs, rules, config, idle_threshold_minutes);
    if config.method == ClusterMethod::Ai {
        match ai::relabel_clusters_with_llm(ai_config, &mut result.clusters).await {
            Ok(note) => {
                result.used_ai = true;
                result.ai_note = Some(note);
            }
            Err(err) => {
                result.used_ai = false;
                result.ai_note = Some(format!("Deterministic fallback used: {err}"));
            }
        }
    }
    result
}
