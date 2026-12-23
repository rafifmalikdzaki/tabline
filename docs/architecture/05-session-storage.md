# 05 — Browser Profile & Session Storage Safety

Browser profile directories contain live SQLite databases and binary session journals while a browser is running.

## Discovery (`src-tauri/src/browsers/mod.rs`)

On Linux, `tabline` checks standard config roots:

- `~/.config/google-chrome` (`Default`, `Profile *`)
- `~/.config/BraveSoftware/Brave-Browser`
- `~/.config/chromium`
- `~/.config/microsoft-edge`
- `~/.mozilla/firefox` (directories containing `prefs.js`)
- `~/.zen`

Only directory existence and profile counts are read during automatic scans. No cookies, credentials, or locked history files are opened or modified.

## Application Storage (`src-tauri/src/store/mod.rs`)

`tabline` stores its own state in a local SQLite database (`tabline.db` inside `dirs::data_local_dir()/tabline/`):

- `snapshots` — Saved tab sessions with serialized tab payloads and estimated reclaimed RAM
- `rules` — User-defined grouping rules with priority and enabled flag
- `settings` — Demo mode flag, idle threshold, clustering similarity threshold, bridge port, and optional LLM config

No personal browsing history is ever written to the repository or committed to git.
