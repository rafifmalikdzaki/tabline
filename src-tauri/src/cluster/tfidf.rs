use crate::models::{SimilarityPair, TabRecord};
use std::collections::{HashMap, HashSet};

const STOPWORDS: &[&str] = &[
    "the", "and", "for", "with", "from", "this", "that", "into", "over", "your", "about", "how",
    "what", "when", "where", "which", "are", "was", "were", "will", "http", "https", "www", "com",
    "org", "net", "html", "htm", "php", "index", "docs", "doc", "latest", "main", "blob", "page",
    "guide", "overview", "reference", "notes", "api", "watch", "file", "abs", "en", "us", "new",
    "all", "using", "build", "current", "home",
];

pub fn tokenize_tab(tab: &TabRecord) -> Vec<String> {
    let raw = format!("{} {} {}", tab.title, tab.domain, tab.url);
    let mut tokens = Vec::new();
    let mut buf = String::new();

    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            buf.push(ch.to_ascii_lowercase());
        } else if !buf.is_empty() {
            if buf.len() >= 3 && !STOPWORDS.contains(&buf.as_str()) && !buf.chars().all(|c| c.is_ascii_digit()) {
                tokens.push(buf.clone());
            }
            buf.clear();
        }
    }
    if !buf.is_empty()
        && buf.len() >= 3
        && !STOPWORDS.contains(&buf.as_str())
        && !buf.chars().all(|c| c.is_ascii_digit())
    {
        tokens.push(buf);
    }

    tokens
}

#[derive(Debug, Clone)]
pub struct TfIdfVector {
    pub weights: HashMap<String, f64>,
    pub norm: f64,
}

pub fn compute_tfidf_vectors(tabs: &[TabRecord]) -> Vec<TfIdfVector> {
    let docs: Vec<Vec<String>> = tabs.iter().map(tokenize_tab).collect();
    let n = docs.len().max(1) as f64;

    let mut doc_freq: HashMap<String, usize> = HashMap::new();
    for doc in &docs {
        let unique: HashSet<&String> = doc.iter().collect();
        for term in unique {
            *doc_freq.entry(term.clone()).or_insert(0) += 1;
        }
    }

    docs.into_iter()
        .map(|doc| {
            let mut tf: HashMap<String, usize> = HashMap::new();
            let total = doc.len().max(1) as f64;
            for term in doc {
                *tf.entry(term).or_insert(0) += 1;
            }
            let mut weights = HashMap::new();
            let mut sq_sum = 0.0;
            for (term, count) in tf {
                let df = *doc_freq.get(&term).unwrap_or(&1) as f64;
                let idf = ((n + 1.0) / (df + 1.0)).ln() + 1.0;
                let w = (count as f64 / total) * idf;
                sq_sum += w * w;
                weights.insert(term, w);
            }
            TfIdfVector {
                weights,
                norm: sq_sum.sqrt(),
            }
        })
        .collect()
}

pub fn cosine_similarity(a: &TfIdfVector, b: &TfIdfVector) -> (f64, Vec<String>) {
    if a.norm == 0.0 || b.norm == 0.0 {
        return (0.0, Vec::new());
    }
    let mut dot = 0.0;
    let mut contributions: Vec<(String, f64)> = Vec::new();
    let (small, large) = if a.weights.len() <= b.weights.len() {
        (&a.weights, &b.weights)
    } else {
        (&b.weights, &a.weights)
    };
    for (term, w_small) in small {
        if let Some(w_large) = large.get(term) {
            let c = w_small * w_large;
            dot += c;
            contributions.push((term.clone(), c));
        }
    }
    contributions.sort_by(|x, y| y.1.partial_cmp(&x.1).unwrap_or(std::cmp::Ordering::Equal));
    let shared_terms = contributions.into_iter().take(4).map(|(t, _)| t).collect();
    (dot / (a.norm * b.norm), shared_terms)
}

struct UnionFind {
    parent: Vec<usize>,
    rank: Vec<usize>,
}

impl UnionFind {
    fn new(len: usize) -> Self {
        Self {
            parent: (0..len).collect(),
            rank: vec![0; len],
        }
    }

    fn find(&mut self, x: usize) -> usize {
        if self.parent[x] != x {
            self.parent[x] = self.find(self.parent[x]);
        }
        self.parent[x]
    }

    fn union(&mut self, a: usize, b: usize) {
        let ra = self.find(a);
        let rb = self.find(b);
        if ra == rb {
            return;
        }
        if self.rank[ra] < self.rank[rb] {
            self.parent[ra] = rb;
        } else if self.rank[ra] > self.rank[rb] {
            self.parent[rb] = ra;
        } else {
            self.parent[rb] = ra;
            self.rank[ra] += 1;
        }
    }
}

pub struct RawComponent {
    pub indices: Vec<usize>,
    pub top_terms: Vec<String>,
    pub pairs: Vec<SimilarityPair>,
    pub avg_score: f64,
}

pub fn cluster_by_tfidf(tabs: &[TabRecord], threshold: f64, min_size: usize) -> Vec<RawComponent> {
    if tabs.is_empty() {
        return Vec::new();
    }
    let vectors = compute_tfidf_vectors(tabs);
    let mut uf = UnionFind::new(tabs.len());
    let mut all_pairs: Vec<(usize, usize, SimilarityPair)> = Vec::new();

    for i in 0..tabs.len() {
        for j in (i + 1)..tabs.len() {
            let (score, shared_terms) = cosine_similarity(&vectors[i], &vectors[j]);
            if score >= threshold {
                uf.union(i, j);
                all_pairs.push((
                    i,
                    j,
                    SimilarityPair {
                        tab_a_id: tabs[i].id.clone(),
                        tab_b_id: tabs[j].id.clone(),
                        tab_a_title: tabs[i].title.clone(),
                        tab_b_title: tabs[j].title.clone(),
                        score: (score * 1000.0).round() / 1000.0,
                        shared_terms,
                    },
                ));
            }
        }
    }

    let mut groups: HashMap<usize, Vec<usize>> = HashMap::new();
    for i in 0..tabs.len() {
        let root = uf.find(i);
        groups.entry(root).or_default().push(i);
    }

    let mut components = Vec::new();
    for (root, indices) in groups {
        if indices.len() < min_size {
            continue;
        }

        let mut term_scores: HashMap<String, f64> = HashMap::new();
        for &idx in &indices {
            for (term, w) in &vectors[idx].weights {
                *term_scores.entry(term.clone()).or_insert(0.0) += w;
            }
        }
        let mut sorted_terms: Vec<(String, f64)> = term_scores.into_iter().collect();
        sorted_terms.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        let top_terms: Vec<String> = sorted_terms.into_iter().take(4).map(|(t, _)| t).collect();

        let mut pairs: Vec<SimilarityPair> = all_pairs
            .iter()
            .filter(|(i, _, _)| uf.find(*i) == root)
            .map(|(_, _, p)| p.clone())
            .collect();
        pairs.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
        let avg_score = if pairs.is_empty() {
            0.0
        } else {
            pairs.iter().map(|p| p.score).sum::<f64>() / pairs.len() as f64
        };
        pairs.truncate(6);

        components.push(RawComponent {
            indices,
            top_terms,
            pairs,
            avg_score: (avg_score * 100.0).round() / 100.0,
        });
    }

    components.sort_by(|a, b| b.indices.len().cmp(&a.indices.len()));
    components
}

pub fn humanize_terms(terms: &[String]) -> String {
    if terms.is_empty() {
        return "Related tabs".to_string();
    }
    terms
        .iter()
        .take(2)
        .map(|t| {
            let mut chars = t.chars();
            match chars.next() {
                None => String::new(),
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            }
        })
        .collect::<Vec<_>>()
        .join(" / ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::BrowserKind;

    fn tab(id: &str, title: &str, domain: &str, url: &str) -> TabRecord {
        TabRecord {
            id: id.into(),
            browser: BrowserKind::Chrome,
            window_id: 1,
            tab_index: 0,
            title: title.into(),
            url: url.into(),
            canonical_url: url.into(),
            domain: domain.into(),
            active: false,
            pinned: false,
            discarded: false,
            audible: false,
            last_accessed_ms: 0,
            idle_minutes: 0,
            est_memory_mb: 100.0,
            duplicate_of: None,
            group_name: None,
        }
    }

    #[test]
    fn groups_semantically_similar_tabs() {
        let tabs = vec![
            tab("1", "Tauri Rust IPC commands", "tauri.app", "https://v2.tauri.app/develop/calling-rust"),
            tab("2", "Tauri Rust security capabilities", "tauri.app", "https://v2.tauri.app/security/capabilities"),
            tab("3", "Mechanical keyboard keycaps store", "kbdfans.com", "https://kbdfans.com/collections/keycaps"),
        ];
        let clusters = cluster_by_tfidf(&tabs, 0.18, 2);
        assert_eq!(clusters.len(), 1);
        assert_eq!(clusters[0].indices.len(), 2);
    }
}
