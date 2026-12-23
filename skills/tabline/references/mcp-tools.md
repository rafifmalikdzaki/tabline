# Tabline MCP Reference

The `tabline-mcp` binary speaks JSON-RPC 2.0 over stdio (negotiating protocol versions `2024-11-05` and `2025-03-26`). All tab-bearing payloads include `"source": "live" | "sample"`.

- **`live`**: read from SQLite `live_tabs` populated by companion extensions via the desktop WebSocket bridge.
- **`sample`**: deterministic fixture dataset returned when `--demo` is passed or `live_tabs` is empty. Mutations in `sample` mode stay in memory and never write fake rows into `live_tabs`.

## Tools (16)

| Tool | Purpose | Parameters & Defaults |
| --- | --- | --- |
| `tabline_overview` | Browser RAM/CPU totals, tab counts, top clusters, integration readiness | *(none)* |
| `tabline_list_tabs` | Filtered tab listing | `browser?`, `group?`, `domain?`, `onlyDuplicates?=false`, `onlyIdle?=false`, `includeDiscarded?=true`, `limit?=100` (`1..500`) |
| `tabline_list_groups` | Assigned and/or auto-clustered groups | `mode?="all"` (`auto\|assigned\|all`), `method?="hybrid"` (`hybrid\|tfidf\|rules\|domain`), `similarityThreshold?=0.24`, `minGroupSize?=2` |
| `tabline_get_group` | Single group details (assigned or auto) | `name` *(required)* |
| `tabline_search_tabs` | Hybrid/fuzzy/vector tab search + optional snapshot search | `query` *(required)*, `mode?="hybrid"` (`hybrid\|elastic\|vector\|local`), `includeSnapshots?=false`, `limit?=15` (`1..100`) |
| `tabline_get_graph` | Topic knowledge graph nodes, edges, groups, stats | `semanticThreshold?=0.22`, `includeSemantic?=true`, `includeDomain?=true`, `includeGroup?=true` |
| `tabline_list_browsers` | OS process trees (RAM/CPU/roles) and profile dirs | *(none)* |
| `tabline_list_snapshots` | Saved snapshot metadata list | *(none)* |
| `tabline_get_snapshot` | Full snapshot record with archived tabs | `id` *(required)* |
| `tabline_list_rules` | Deterministic grouping rules sorted by priority | *(none)* |
| `tabline_triage_tabs` | Category + suspend-probability triage | `tabIds?`, `limit?=12` (`1..50`) |
| `tabline_create_group` | Assign named group to tabs (SQLite + desktop relay) | `name` *(required)*, `tabIds` *(required, non-empty)* |
| `tabline_save_snapshot` | Save current or selected tabs as a SQLite snapshot | `name` *(required)*, `tabIds?` |
| `tabline_upsert_rule` | Create or update a deterministic grouping rule | `id?`, `name` *(required)*, `pattern` *(required)*, `targetGroup` *(required)*, `priority?=100`, `enabled?=true` |
| `tabline_open_tab` | Focus an existing tab or open a URL in a new tab | `mode` *(required: `existing\|new`)*, `tabId?`, `url?`, `browser?` |
| `tabline_suspend_tabs` | Preview or suspend (discard) tabs | `tabIds` *(required, non-empty)*, `dryRun?=true` |

> No `close_tabs` tool is exposed by design.

## Resources (7)

| URI | Content (`application/json`) |
| --- | --- |
| `tabline://overview` | Workspace summary, top clusters, integration status, `source` |
| `tabline://tabs` | Active tabs with `source` and `count` |
| `tabline://groups` | Assigned groups and hybrid auto-clusters |
| `tabline://browsers` | Browser process summaries and read-only profile directories |
| `tabline://snapshots` | Snapshot metadata (without full tab arrays) |
| `tabline://rules` | Deterministic grouping rules |
| `tabline://graph` | Graph nodes, semantic/domain/group edges, group summaries, stats |

## Prompts (3)

| Prompt | Arguments | Workflow |
| --- | --- | --- |
| `find-research-context` | `topic` *(required)* | Hybrid search across open tabs + snapshots, plus graph neighborhood |
| `audit-browser-memory` | *(none)* | Overview, duplicate/idle lists, dry-run suspend preview, snapshot-first plan |
| `organize-tabs` | `method?` (`hybrid\|tfidf\|rules\|domain`) | Inspect groups and rules, propose names/rules before modifying state |

## CLI Flags (`tabline-mcp`)

- `--db <path>`: Override SQLite database path (default: `$TABLINE_DB_PATH` or `~/.local/share/tabline/tabline.db`).
- `--demo`: Always serve the deterministic sample dataset instead of reading `live_tabs`.
- `-V, --version`: Print version to stderr and exit.
- `-h, --help`: Print usage to stderr and exit.

## Security & Secret Hygiene

- `tabline-mcp` never prints API keys (`GEMINI_API_KEY`) or loopback control tokens (`runtime.json`) in tool responses, resources, or stderr logs.
- Desktop control commands bind exclusively to `127.0.0.1:47822` (or an ephemeral loopback port) with a per-launch token stored in `runtime.json` (`0600` on Unix).
