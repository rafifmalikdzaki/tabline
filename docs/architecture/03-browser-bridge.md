# 03 — Companion Browser Bridge

Desktop apps cannot safely inspect live tab titles, call `tabs.discard`, or organize native tab groups across arbitrary browsers through OS APIs alone. `tabline` solves this with a tiny loopback WebSocket bridge (`src-tauri/src/bridge/mod.rs`).

## Connection Lifecycle

1. On startup, Rust generates a random 12-character pairing token and binds `TcpListener` strictly to `127.0.0.1:47821`.
2. The user pastes the token into the companion extension popup (`extension/chromium` or `extension/firefox`).
3. The extension sends `{ "type": "hello", "token": "...", "browser": "chrome", "extension_version": "0.1.0" }`.
4. If the token matches, the server replies with `request_tabs`, and the extension pushes a `tabs_snapshot`.
5. Future commands (`discard_tabs`, `close_tabs`, `group_tabs`, `open_tabs`) flow directly from Rust to the authenticated client channel.

## Why Loopback + Ephemeral Token

- Binding `127.0.0.1` prevents external network hosts from reaching the socket.
- Requiring a per-launch token blocks random local web pages from issuing commands to your browser bridge.

## Browser Differences

- **Chromium browsers (Chrome, Brave, Chromium, Edge):** Support native `chrome.tabGroups` labeling plus `chrome.tabs.discard`.
- **Firefox:** Supports `browser.tabs.discard`, and groups tabs by moving them into dedicated windows (`browser.windows.create` + `browser.tabs.move`) because standard tab-group APIs differ across Gecko releases.
