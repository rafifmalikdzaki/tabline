use crate::cluster::tfidf::{compute_tfidf_vectors, cosine_similarity};
use crate::models::{BrowserKind, TabRecord};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};

fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn push_collection_edges(
    indices: &[usize],
    tabs: &[TabRecord],
    kind: &str,
    weight: f64,
    edges: &mut Vec<Value>,
) -> usize {
    if indices.len() < 2 {
        return 0;
    }
    let mut added = 0usize;
    if indices.len() <= 8 {
        for i in 0..indices.len() {
            for j in (i + 1)..indices.len() {
                edges.push(json!({
                    "source": tabs[indices[i]].id,
                    "target": tabs[indices[j]].id,
                    "kind": kind,
                    "weight": weight,
                    "sharedTerms": []
                }));
                added += 1;
            }
        }
    } else {
        // Use a star topology on larger collections to keep graph payloads compact and connected.
        let hub = indices[0];
        for &target in &indices[1..] {
            edges.push(json!({
                "source": tabs[hub].id,
                "target": tabs[target].id,
                "kind": kind,
                "weight": weight,
                "sharedTerms": []
            }));
            added += 1;
        }
    }
    added
}

pub fn build_topic_graph(
    tabs: &[TabRecord],
    semantic_threshold: f64,
    include_semantic: bool,
    include_domain: bool,
    include_group: bool,
) -> Value {
    let nodes: Vec<Value> = tabs
        .iter()
        .map(|t| {
            json!({
                "id": t.id,
                "title": t.title,
                "url": t.url,
                "domain": t.domain,
                "browser": t.browser,
                "groupName": t.group_name,
                "estMemoryMb": round1(t.est_memory_mb),
                "idleMinutes": t.idle_minutes,
                "discarded": t.discarded,
                "duplicateOf": t.duplicate_of
            })
        })
        .collect();

    let mut edges: Vec<Value> = Vec::new();
    let mut semantic_edges = 0usize;
    let mut domain_edges = 0usize;
    let mut group_edges = 0usize;

    if include_semantic && tabs.len() >= 2 {
        let vectors = compute_tfidf_vectors(tabs);
        for i in 0..tabs.len() {
            for j in (i + 1)..tabs.len() {
                let (score, shared_terms) = cosine_similarity(&vectors[i], &vectors[j]);
                if score >= semantic_threshold {
                    edges.push(json!({
                        "source": tabs[i].id,
                        "target": tabs[j].id,
                        "kind": "semantic",
                        "weight": round3(score),
                        "sharedTerms": shared_terms
                    }));
                    semantic_edges += 1;
                }
            }
        }
    }

    if include_domain {
        let mut by_domain: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
        for (idx, tab) in tabs.iter().enumerate() {
            if !tab.domain.is_empty() {
                by_domain.entry(tab.domain.as_str()).or_default().push(idx);
            }
        }
        for indices in by_domain.values() {
            domain_edges += push_collection_edges(indices, tabs, "domain", 0.65, &mut edges);
        }
    }

    let mut by_group: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    let mut ungrouped_count = 0usize;
    for (idx, tab) in tabs.iter().enumerate() {
        if let Some(name) = tab.group_name.as_deref().filter(|s| !s.trim().is_empty()) {
            by_group.entry(name.trim().to_string()).or_default().push(idx);
        } else {
            ungrouped_count += 1;
        }
    }

    if include_group {
        for indices in by_group.values() {
            group_edges += push_collection_edges(indices, tabs, "group", 1.0, &mut edges);
        }
    }

    let groups: Vec<Value> = by_group
        .iter()
        .map(|(name, indices)| {
            let mut browsers: Vec<BrowserKind> = Vec::new();
            let mut seen: HashSet<BrowserKind> = HashSet::new();
            let mut tab_ids: Vec<String> = Vec::with_capacity(indices.len());
            let mut est_memory_mb = 0.0_f64;
            for &idx in indices {
                let t = &tabs[idx];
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
                "tabCount": indices.len(),
                "tabIds": tab_ids,
                "browsers": browsers,
                "estMemoryMb": round1(est_memory_mb)
            })
        })
        .collect();

    json!({
        "nodes": nodes,
        "edges": edges,
        "groups": groups,
        "stats": {
            "nodeCount": tabs.len(),
            "edgeCount": edges.len(),
            "semanticEdges": semantic_edges,
            "domainEdges": domain_edges,
            "groupEdges": group_edges,
            "groupCount": groups.len(),
            "ungroupedCount": ungrouped_count
        }
    })
}
