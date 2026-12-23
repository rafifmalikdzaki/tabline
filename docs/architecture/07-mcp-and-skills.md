# 07 — MCP Server, Loopback Control Relay, and Agent Skills

`tabline` exposes its browser tabs, groups, topic knowledge graph, search engine, rules, and snapshots over the Model Context Protocol (`MCP`) via a native Rust stdio binary (`tabline-mcp`).

## Process Topology

```text
MCP Client (IDE / CLI / Desktop Agent)
   │  stdio JSON-RPC 2.0 (stdout strictly clean; diagnostics on stderr)
   ▼
tabline-mcp (src-tauri/src/bin/tabline-mcp.rs)
   ├── Reads & writes SQLite WAL (~/.local/share/tabline/tabline.db)
   │      ├── live_tabs       (synced from connected extensions, preserves group_name)
   │      ├── snapshots       (archived tab sessions)
   │      ├── rules           (deterministic pattern rules)
   │      ├── settings        (idle threshold, AI config)
   │      └── tab_embeddings  (768-d cached Gemini Embedding 2 vectors)
   ├── Reuses core Rust modules (cluster, search, providers, monitor, browsers)
   └── Optional loopback TCP relay (127.0.0.1:47822, token from runtime.json 0600)
          ▼
tabline Desktop App (src-tauri/src/control/mod.rs)
   └── Forwards focus/open/group/discard commands over ws://127.0.0.1:47821
          ▼
Chromium MV3 / Firefox Companion Extensions
```

## SQLite WAL & Group Preservation

When running as separate processes, `tabline` (desktop) and `tabline-mcp` (MCP stdio server) share the same SQLite database file:

1. `AppStore::open` enables `PRAGMA journal_mode = WAL;` and `PRAGMA busy_timeout = 5000;` so concurrent readers never block writers.
2. On every `TabsSnapshot` arriving from a browser extension, `replace_browser_tabs` captures existing `canonical_url -> group_name` mappings for that browser before replacing its rows. User-assigned and MCP-assigned groups survive extension reconnects and refreshes.
3. On extension disconnect, that browser's rows are cleared from `live_tabs`.
4. Every live mutation from Tauri IPC (`focus_tab`, `discard_tabs`, `close_tabs`, `apply_group`) and from the control relay keeps both SQLite `live_tabs` and in-memory `BridgeState.live_tabs` synchronized.

## Live vs. Sample Data Honesty

If `live_tabs` is empty or `--demo` is passed, `tabline-mcp` serves deterministic sample fixtures and explicitly labels responses with `"source": "sample"`. Sample-mode mutations (`tabline_create_group`, `tabline_suspend_tabs`) modify only an in-memory copy and never insert fixture rows into `live_tabs`.

## Loopback Control Relay (`src-tauri/src/control/mod.rs`)

Because stdio MCP clients often launch `tabline-mcp` as an independent process, live browser actions (`tabline_open_tab`, forwarding `tabline_create_group`, forwarding `tabline_suspend_tabs`) use a minimal single-line JSON TCP relay bound strictly to `127.0.0.1:47822` (falling back to an ephemeral loopback port if `47822` is occupied):

- On startup, the desktop app writes `{ "port", "token", "pid" }` to `runtime.json` beside `tabline.db` with `0600` permissions on Unix.
- Each request carries `token` and a typed `ControlAction`. Unauthorized tokens are rejected.
- `tabline-mcp` never exposes the token in tool payloads, resources, or logs.
- When the desktop app is offline, read tools, search, clustering, graph generation, rules, snapshots, and offline SQLite group/suspend persistence continue working seamlessly; `tabline_open_tab` returns `{ ok: false, forwarded: false }` with clear instructions.

## Tool & Safety Surface

`tabline-mcp` exports **16 tools**, **7 resources** (`tabline://overview`, `tabline://tabs`, `tabline://groups`, `tabline://browsers`, `tabline://snapshots`, `tabline://rules`, `tabline://graph`), and **3 prompts** (`find-research-context`, `audit-browser-memory`, `organize-tabs`):

- No `close_tabs` tool is exposed through MCP.
- `tabline_suspend_tabs` defaults to `dryRun: true` so agents preview reclaimable memory and save a snapshot before discarding tabs.
- API keys (`GEMINI_API_KEY`) are read from environment or `.env` for optional vector search and Gemini Decisions triage, and are never returned to MCP callers.

## Agent Skills

Two repository skills package the workflows cleanly using progressive disclosure:

- `skills/tabline/SKILL.md` — Model-invoked workflow guide covering research lookup (including archived snapshots), group inspection, snapshot-first memory audits, and rule/group organization, referencing `skills/tabline/references/mcp-tools.md`.
- `skills/tabline-setup/SKILL.md` — User-invoked setup playbook (`disable-model-invocation: true`) covering binary build, `mcpServers` JSON registration, extension pairing, and stdio smoke verification.
