---
name: tabline
description: Inspect open browser tabs, tab groups, topic knowledge graphs, browser RAM/CPU telemetry, rules, and saved snapshots through the tabline MCP server. Use when the user asks what tabs or groups are open, wants to find a tab or past research session (even with typos), audit browser memory, organize or name groups, save a snapshot, or safely suspend idle tabs.
---

# Tabline Workbench Skill

Query and organize multi-browser state through the `tabline-mcp` stdio MCP server.

## Ground Rules

- **Always state the data source.** Every tab-bearing response includes `"source": "live" | "sample"`. Tell the user explicitly when results come from `sample` data (no browser extension has synced `live_tabs` yet) so demo tabs are never mistaken for real sessions.
- **Snapshot before suspending.** `tabline_suspend_tabs` defaults to `dryRun: true`. Preview candidates first, save a recovery snapshot with `tabline_save_snapshot`, and confirm before calling `tabline_suspend_tabs` with `dryRun: false`.
- **No tab closing.** `tabline-mcp` intentionally omits a `close_tabs` tool; suspend (`discard`) or snapshot instead.
- **Offline-safe defaults.** Local fuzzy BM25, TF-IDF clustering, and heuristic triage work with zero API keys or running Docker containers. Note when `tabline_open_tab` returns `forwarded: false` because the desktop app or extension is offline.

## Workflows

### 1. Find open or archived context
1. Call `tabline_search_tabs` with `query`, `mode: "hybrid"`, and `includeSnapshots: true` when looking across current and saved sessions (typo-tolerant via fuzzy BM25 / Elasticsearch).
2. If you need neighboring topics, call `tabline_get_graph` with `includeSemantic: true`, `includeDomain: true`, and `includeGroup: true`, then filter edges touching the matched tab IDs.
3. Done when you report: `source`, matching open tabs (browser, title, URL, assigned group, idle minutes), any snapshot hits, and an offer to focus an existing tab via `tabline_open_tab` (`mode: "existing"`) or group related matches.

### 2. Inspect tabs and groups
1. Call `tabline_list_groups` (`mode: "all"`) to see both user-assigned groups and hybrid auto-clusters, or `tabline_get_group` for one group's full members.
2. Call `tabline_list_tabs` with narrow filters (`browser`, `group`, `domain`, `onlyDuplicates`, `onlyIdle`, `limit`) instead of dumping every tab blindly.
3. Done when you list `source`, group counts/memory, and exact member tab IDs needed for any follow-up action.

### 3. Audit and reclaim browser memory safely
1. Call `tabline_overview` and `tabline_list_browsers` for RSS/CPU totals and profile discovery.
2. Call `tabline_list_tabs` with `onlyDuplicates: true` and again with `onlyIdle: true` (excluding discarded tabs with `includeDiscarded: false`).
3. Call `tabline_suspend_tabs` with `dryRun: true` on the candidate IDs to calculate `estMemorySavedMb`.
4. Stop and present the reclaim table (`source`, browser totals, candidates, est. MB saved). Only after user confirmation, call `tabline_save_snapshot` first and then `tabline_suspend_tabs` with `dryRun: false`.

### 4. Organize tabs and persist rules
1. Call `tabline_list_groups` (`mode: "all"`) and `tabline_list_rules`.
2. Propose concise topic names for ungrouped clusters and recurring domains that merit a rule.
3. After user confirmation, call `tabline_create_group` (`name`, `tabIds`) to group tabs or `tabline_upsert_rule` (`name`, `pattern`, `targetGroup`, `priority`, `enabled`) for automatic future grouping.
4. Done when you report the returned `affectedTabs`, `forwarded` flag, and saved rule ID.

## Reference

See [references/mcp-tools.md](references/mcp-tools.md) for all 16 tools, 7 `tabline://` resources, 3 prompts, and parameter defaults.
