# 02 — Browser Process Trees & Memory Accounting

Modern browsers isolate tabs, GPU drivers, and network stacks into separate OS processes (`src-tauri/src/monitor/mod.rs`).

## Typical Process Hierarchy

```text
browser (root PID)     — UI chrome, bookmarks, IPC coordinator
  ├── gpu-process      — Compositing and hardware acceleration
  ├── utility          — Network service, audio, storage
  ├── zygote           — Linux fork helper for sandboxing
  └── renderer (×N)    — Site-isolated web origins and active tabs
```

## RSS vs PSS vs USS

- **RSS (Resident Set Size):** Total physical pages mapped into a process. Fast to read cross-platform via `sysinfo`, but summing RSS across 20 Chromium renderers double-counts shared libraries and copy-on-write pages.
- **PSS (Proportional Set Size):** Linux `/proc/<pid>/smaps_rollup` metric that divides shared pages by the number of sharing processes. Much closer to true RAM cost.
- **USS (Unique Set Size):** Pages mapped strictly to one process — the memory immediately freed when that single renderer exits.

`tabline` currently uses RSS via `sysinfo` for portable, permission-free sampling and separates `browser`, `gpu`, `utility`, and `renderer` counts so you can spot runaway renderers quickly.

## Improving Further

Reading `/proc/<pid>/smaps_rollup` on Linux (guarded by `#[cfg(target_os = "linux")]`) is a clean next step to replace summed RSS with PSS.
