# 06 — Provider-Agnostic Traits & Topic Knowledge Graph

## Provider Traits (`src-tauri/src/providers/mod.rs`)

`tabline` is built around three async traits designed first-class for Gemini while staying decoupled from any single vendor:

- `DecisionProvider` — closed-set classification (`choice`) and suspend triage (`noul`).
  - Default when `GEMINI_API_KEY` is present: `GeminiDecisionProvider` (`gemini-decision-2`, single prefill pass, zero output tokens).
  - Offline fallback: `HeuristicDecisionProvider`.
- `EmbeddingProvider` — dense vector generation for clustering and local vector search.
  - Default when `GEMINI_API_KEY` is present: `GeminiEmbeddingProvider` (`gemini-embedding-001`, 768-d Matryoshka vectors cached in SQLite `tab_embeddings`).
- `GroupNamingProvider` — suggests concise group labels for manual lasso/box selections.
  - Default: `DecisionGroupNamer` (consensus category via active `DecisionProvider`).
  - Offline fallback: `TfIdfGroupNamer`.

Swapping in another provider (Ollama, OpenAI-compatible, or a custom local model) means implementing the matching trait without changing IPC commands or UI components.

## Topic Knowledge Graph (`src/lib/graph.ts` + `src/views/GraphView.tsx`)

- **Edges:** Connect tabs by semantic similarity (TF-IDF cosine or cached vectors), shared registrable domain (`eTLD+1`), and manual group membership.
- **Layout:** Deterministic spring-repulsion simulation (`computeGraphLayout`) seeded cleanly by node index so initial renders are reproducible. Pinned/dragged node positions stay fixed.
- **Selection tools:**
  - `Pointer`: click single node, `Shift+click` to multi-select, drag node to reposition.
  - `Box`: axis-aligned bounding box marquee (`selectNodesInBox`).
  - `Lasso`: freehand polygon ray-casting point-in-polygon check (`selectNodesInLasso`).
- **Group halos:** Convex hull (`convexHull`) computed over padded member node bounds draws translucent group regions labeled with member count and RAM total.
