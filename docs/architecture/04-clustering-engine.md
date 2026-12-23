# 04 — Deterministic & Optional LLM Clustering Engine

The clustering pipeline lives in `src-tauri/src/cluster/` (with a matching TypeScript mirror in `src/lib/cluster.ts` for standalone browser preview).

## Stage 1: URL Normalization & Duplicate Detection (`rules.rs`)

1. Strip URL fragments (`#...`) and tracking query parameters (`utm_*`, `fbclid`, `gclid`, `ref`, `source`).
2. Extract the registrable domain (`eTLD+1`) while preserving common two-part suffixes (`co.uk`, `ac.id`, `github.io`).
3. Track the first tab seen for each canonical URL and tag subsequent matches with `duplicateOf`.

## Stage 2: Priority Rule Matching (`rules.rs`)

User rules run before statistical clustering. Each rule supports pipe-delimited wildcards (`arxiv.org/*|scholar.google.com/*`) ordered by descending `priority`.

## Stage 3: TF-IDF Cosine Similarity & Union-Find (`tfidf.rs`)

For tabs not claimed by rules:

1. Tokenize title, domain, and URL path; drop stopwords and tokens shorter than 3 chars.
2. Compute Term Frequency–Inverse Document Frequency weights:
   `w(t, d) = (count(t, d) / |d|) * (ln((N + 1) / (df(t) + 1)) + 1)`
3. Calculate pairwise cosine similarity:
   `cos(a, b) = (a · b) / (||a|| * ||b||)`
4. Merge tab pairs with `cos(a, b) >= threshold` using a Disjoint Set Union (Union-Find) structure with path compression and union by rank.
5. Keep components with size >= `min_group_size`, name them from the highest-weighted shared terms, and return top `SimilarityPair` records for the explainability inspector.

## Stage 4: Optional LLM Relabeling (`ai.rs`)

When the user switches mode to `AI` and enables an endpoint (local Ollama `/api/chat` or OpenAI-compatible `/v1/chat/completions`), `relabel_clusters_with_llm` asks only for concise JSON labels mapped by cluster ID. On timeout or error, deterministic labels remain intact.
