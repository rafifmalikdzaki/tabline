<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/screenshots/logo-light.svg" />
    <img alt="tabline" src="docs/screenshots/logo-light.svg" width="220" />
  </picture>
</p>

<p align="center">
  <a href="https://rafifmalikdzaki.github.io/tabline/"><img alt="website" src="https://img.shields.io/badge/website-rafifmalikdzaki.github.io%2Ftabline-17201e?style=flat" /></a>
  <a href="https://rafifmalikdzaki.github.io/tabline/app.html"><img alt="demo" src="https://img.shields.io/badge/demo-interactive-d14d2b?style=flat" /></a>
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-204e46?style=flat" /></a>
  <a href="#models--search"><img alt="stack" src="https://img.shields.io/badge/stack-Tauri%202.0%20%2B%20React%2019-4d5c62?style=flat" /></a>
</p>

<p align="center">
  <strong>tabline</strong> tracks Chrome, Brave, Chromium, and Firefox process trees in one lightweight desktop app.<br />
  Group tabs on a lasso-selectable knowledge graph, search fuzzily across windows, and suspend idle RAM.
</p>

```bash
git clone https://github.com/rafifmalikdzaki/tabline.git && cd tabline && pnpm install && pnpm tauri:dev
```

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/overview.png" alt="Workspace overview showing multi-browser memory strip, RAM trend chart, and duplicate/idle triage queues" />
    </td>
    <td width="50%">
      <img src="docs/screenshots/graph.png" alt="Topic knowledge graph with 8 auto-grouped convex-hull islands, browser icons, and lasso/box selection toolbar" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/search.png" alt="Fuzzy and hybrid search view with Elasticsearch, Gemini Embedding 2 vectors, and Open existing / Open new actions" />
    </td>
    <td width="50%">
      <img src="docs/screenshots/site.png" alt="GitHub Pages product site hero with interactive browser footprint simulator" />
    </td>
  </tr>
</table>

<details>
  <summary>See the tablet and mobile layouts</summary>
  <br />
  <table>
    <tr>
      <td width="62%">
        <img src="docs/screenshots/tablet.png" alt="Tablet workspace layout at 768x1024" />
      </td>
      <td width="38%">
        <img src="docs/screenshots/mobile.png" alt="Mobile browsers view at 390x844 with bottom navigation dock" />
      </td>
    </tr>
  </table>
</details>

<p align="center">
  <a href="#architecture">Architecture</a> ·
  <a href="#models--search">Models &amp; search</a> ·
  <a href="#mcp-server--skills">MCP &amp; skills</a> ·
  <a href="#companion-extensions">Extensions</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#internals-guides">Internals guides</a>
</p>

---

## What it does

- **Multi-browser process monitor:** Inspects root PIDs, renderer counts, GPU/utility helpers, RSS RAM, and CPU% across Chrome, Brave, Chromium, Firefox, Edge, Arc, and Zen via `sysinfo`.
- **Interactive knowledge graph:** Connects tabs by semantic similarity, registrable domain (`eTLD+1`), and group membership. Select tabs with **Select**, **Box**, or **Lasso**, name custom groups, auto-name them, or run one-click **Auto-group**.
- **Fuzzy + semantic search (`⌘K`):** Searches across open tabs with Elasticsearch (`fuzziness: AUTO`), typo-tolerant local BM25 (Levenshtein edit distance + IDF), and Gemini Embedding 2 vectors fused via Reciprocal Rank Fusion. Jump to an **existing open tab** or open a **new tab**.
- **Memory optimizer & snapshots:** Flags canonical duplicate URLs (stripping `utm_*`, `fbclid`, `gclid`, fragments) and idle tabs, suspends them via `tabs.discard`, and archives sessions locally in SQLite with JSON export.
- **Provider-agnostic AI traits:** Designed first-class for low-cost Gemini endpoints while keeping `DecisionProvider`, `EmbeddingProvider`, and `GroupNamingProvider` swappable with offline deterministic fallbacks.

## Models & Search

Copy `.env.example` to `.env` to enable optional cloud models (the app works offline with zero API keys):

| Role | Default | Cost / Fallback |
| --- | --- | --- |
| Triage & classification | `gemini-decision-2` | Single-pass prefill, `0` output tokens · offline heuristic fallback |
| Local vector search & clusters | `gemini-embedding-2` | 768-d Matryoshka vectors cached once per URL in SQLite |
| Optional group relabeling | `gemini-flash-lite-latest` | Rolling Flash-Lite alias · offline TF-IDF fallback |
| Full-text fuzzy search | Elasticsearch (`127.0.0.1:9200`) | Built-in Levenshtein fuzzy BM25 when Docker/ES is off |

```bash
cp .env.example .env       # add GEMINI_API_KEY (optional)
docker compose up -d       # start local Elasticsearch (optional)
```

## Architecture

```text
React 19 + TypeScript UI (Tauri WebView)
   │  invoke() / listen()
   ▼
Tauri 2.0 Rust Core (src-tauri/src/)
   ├── monitor/    OS process tree & RAM/CPU ring buffer (sysinfo)
   ├── browsers/   Read-only profile directory discovery
   ├── cluster/    Rules, eTLD+1, TF-IDF cosine, Union-Find
   ├── providers/  DecisionProvider, EmbeddingProvider, GroupNamingProvider
   ├── gemini/     gemini-decision-2 & gemini-embedding-2 REST clients
   ├── search/     Elasticsearch bulk/query, fuzzy BM25, vector RRF fusion
   ├── store/      SQLite WAL persistence (live_tabs, snapshots, rules, settings, embeddings)
   ├── bridge/     Loopback WebSocket server (127.0.0.1:47821, token auth)
   ├── control/    Loopback TCP control relay (127.0.0.1:47822, runtime.json 0600)
   ├── mcp/        Native Rust stdio MCP server (16 tools, 7 resources, 3 prompts)
   └── ipc/        Typed Tauri commands
   ▲
   │  ws://127.0.0.1:47821 (token-authenticated)
extension/
   ├── chromium/   MV3 bridge (Chrome, Brave, Chromium, Edge)
   └── firefox/    Firefox WebExtension adapter
```

## MCP Server & Skills

`tabline-mcp` is a standalone Rust stdio binary that shares the SQLite WAL database (`live_tabs`, `snapshots`, `rules`, `settings`, `tab_embeddings`) with the desktop app and forwards live actions (`open_tab`, `create_group`, `suspend_tabs`) over the loopback control relay when `tabline` is running.

- **16 tools** covering overview, filtered tabs, assigned/auto groups, hybrid fuzzy search (including archived snapshots), topic knowledge graph, browsers/profiles, snapshots, rules, triage, safe grouping, and snapshot-first suspension (`dryRun: true` by default; no `close_tabs` tool).
- **7 resources** (`tabline://overview`, `tabs`, `groups`, `browsers`, `snapshots`, `rules`, `graph`) and **3 prompts** (`find-research-context`, `audit-browser-memory`, `organize-tabs`).
- Honest `"source": "live" | "sample"` labeling on every tab-bearing payload.

```bash
pnpm mcp:build
```

Add to your MCP client config:

```json
{
  "mcpServers": {
    "tabline": {
      "command": "/ABS/PATH/TO/tabline/src-tauri/target/release/tabline-mcp",
      "args": []
    }
  }
}
```

Install the companion Agent Skills (`skills/tabline` and `skills/tabline-setup`):

```bash
npx skills add rafifmalikdzaki/tabline
```

See [`docs/architecture/07-mcp-and-skills.md`](docs/architecture/07-mcp-and-skills.md) for the process topology, WAL group-preservation rules, and security boundaries.

## Companion Extensions

1. Start `tabline` with `pnpm tauri:dev`.
2. Open **Browsers** and copy the pairing token.
3. **Chromium:** open `chrome://extensions` (or `brave://extensions`), enable **Developer mode**, click **Load unpacked**, select `extension/chromium`, paste the token, and click **Connect**.
4. **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, select `extension/firefox/manifest.json`, paste the token, and click **Connect**.

## Quick Start

```bash
pnpm install
pnpm dev              # browser preview with fuzzy BM25 & sample dataset
pnpm tauri:dev        # full desktop app with OS telemetry & SQLite
pnpm build:pages      # rebuild static GitHub Pages bundle (dist-pages/)
```

### Verification

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm check:attribution
cd src-tauri && cargo test && cargo check --all-targets
```

## Internals Guides

- [`docs/architecture/01-tauri-ipc.md`](docs/architecture/01-tauri-ipc.md) — Tauri 2.0 IPC, capabilities, and shared state
- [`docs/architecture/02-process-trees.md`](docs/architecture/02-process-trees.md) — Multi-process browser trees and RSS vs PSS/USS
- [`docs/architecture/03-browser-bridge.md`](docs/architecture/03-browser-bridge.md) — Companion extension bridge and loopback token security
- [`docs/architecture/04-clustering-engine.md`](docs/architecture/04-clustering-engine.md) — URL normalization, TF-IDF cosine, and Union-Find
- [`docs/architecture/05-session-storage.md`](docs/architecture/05-session-storage.md) — Read-only browser profile discovery
- [`docs/architecture/06-provider-traits-and-graph.md`](docs/architecture/06-provider-traits-and-graph.md) — Provider-agnostic traits, lasso/box graph selection, and convex group halos
- [`docs/architecture/07-mcp-and-skills.md`](docs/architecture/07-mcp-and-skills.md) — Native Rust stdio MCP server, SQLite WAL live state, control relay, and agent skills

## License

MIT — see [LICENSE](LICENSE).
