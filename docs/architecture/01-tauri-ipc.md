# 01 — Tauri 2.0 IPC & Capabilities

`tabline` separates UI rendering (WebView running React 19 + TypeScript) from privileged system work (Rust core via `src-tauri/`).

## Request Flow

```text
React Component
  -> api.getOverview()                  (src/lib/tauri.ts)
  -> invoke("get_overview")             (@tauri-apps/api/core)
  -> Tauri IPC bridge (JSON message)
  -> ipc::get_overview(State<AppState>) (src-tauri/src/ipc/mod.rs)
  -> Serde serializes AppOverview -> JS Promise resolves
```

## Why This Shape Works

1. **Shared contract:** Rust structs use `#[serde(rename_all = "camelCase")]` so serialized payloads match TypeScript interfaces in `src/types/domain.ts` 1:1.
2. **Thread safety:** `AppState` holds `Arc<AppStore>` (mutex-guarded SQLite), `Arc<RwLock<ProcessMonitor>>`, `Arc<RwLock<BridgeState>>`, and `Arc<RwLock<Vec<TabRecord>>>`.
3. **Browser preview mode:** `src/lib/tauri.ts` checks `isTauriRuntime()` (`'__TAURI_INTERNALS__' in window`). When opened in a standard browser (`pnpm dev`), it routes calls to `src/lib/mockFallback.ts` so UI development and visual checks run without native compilation.
4. **Least-privilege capabilities:** `src-tauri/capabilities/default.json` grants only `core:default`. No shell execution or broad filesystem access is exposed to the WebView.
