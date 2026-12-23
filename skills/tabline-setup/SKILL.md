---
name: tabline-setup
description: Build tabline-mcp, register it in an MCP client config, pair companion browser extensions for live tab access, and run a stdio smoke check.
disable-model-invocation: true
---

# Tabline MCP Setup

Build and connect `tabline-mcp` so AI tools can query and organize browser tabs locally.

## 1. Build the MCP binary

From the repository root:

```bash
pnpm mcp:build
```

This builds `src-tauri/target/release/tabline-mcp` with zero external runtime dependencies.

## 2. Register in your MCP client config

Add this entry to your client's `mcpServers` JSON config, replacing `/ABS/PATH/TO/tabline` with the local repo path:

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

Optional flags:
- `"args": ["--demo"]` to inspect the built-in sample dataset without live browser tabs.
- `"args": ["--db", "/custom/path/tabline.db"]` (or `TABLINE_DB_PATH` in `env`) to override the SQLite location.

## 3. Connect live browser tabs (optional)

1. Launch the desktop app (`pnpm tauri:dev` or the built `tabline` binary). It opens the SQLite store in WAL mode, listens for browser extensions on `ws://127.0.0.1:47821`, and starts the loopback control relay on `127.0.0.1:47822` (`runtime.json` with `0600` perms).
2. In **Browsers**, copy the pairing token.
3. Load `extension/chromium` (Chrome, Brave, Chromium, Edge) via **Load unpacked**, or `extension/firefox/manifest.json` via `about:debugging#/runtime/this-firefox`.
4. Paste the token and click **Connect**. Open tabs immediately persist to SQLite `live_tabs`, switching `tabline-mcp` outputs from `"source": "sample"` to `"source": "live"`.

## 4. Verify with a stdio smoke test

```bash
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"smoke","version":"0.1.0"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' \
  '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"tabline_search_tabs","arguments":{"query":"sqllite","mode":"local"}}}' \
  | ./src-tauri/target/release/tabline-mcp --demo
```

Confirm:
- Every stdout line parses as valid JSON-RPC 2.0 (no logs or banners on stdout).
- `tools/list` returns 16 tools (no `tabline_close_tabs`).
- `tabline_search_tabs` with `"sqllite"` returns SQLite tabs via fuzzy BM25.

## 5. Install skills locally (optional)

```bash
npx skills add rafifmalikdzaki/tabline
```

Or symlink `skills/tabline` and `skills/tabline-setup` into your agent's global skills directory.
