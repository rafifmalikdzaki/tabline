use crate::cluster::rules::{canonicalize_url, extract_domain};
use crate::models::{
    BrowserKind, BrowserMemoryPoint, BrowserProcessSummary, GroupRule, MemorySample, ProcessEntry,
    TabRecord,
};
use chrono::Utc;
use std::collections::HashMap;

fn make_tab(
    id: &str,
    browser: BrowserKind,
    window_id: i64,
    tab_index: i64,
    title: &str,
    url: &str,
    idle_minutes: i64,
    est_memory_mb: f64,
    active: bool,
    pinned: bool,
    discarded: bool,
) -> TabRecord {
    let canonical_url = canonicalize_url(url);
    let domain = extract_domain(url);
    let now_ms = Utc::now().timestamp_millis();
    TabRecord {
        id: id.to_string(),
        browser,
        window_id,
        tab_index,
        title: title.to_string(),
        url: url.to_string(),
        canonical_url,
        domain,
        active,
        pinned,
        discarded,
        audible: false,
        last_accessed_ms: now_ms - (idle_minutes * 60_000),
        idle_minutes,
        est_memory_mb,
        duplicate_of: None,
        group_name: None,
    }
}

pub fn sample_tabs() -> Vec<TabRecord> {
    let mut tabs = vec![
        make_tab("t-01", BrowserKind::Chrome, 1, 0, "tauri-apps/tauri: Build smaller, faster desktop apps", "https://github.com/tauri-apps/tauri", 4, 148.0, true, true, false),
        make_tab("t-02", BrowserKind::Chrome, 1, 1, "Tauri 2.0 Calling Rust from the Frontend", "https://v2.tauri.app/develop/calling-rust/", 12, 112.0, false, false, false),
        make_tab("t-03", BrowserKind::Chrome, 1, 2, "Tauri 2.0 Capabilities and Permissions", "https://v2.tauri.app/security/capabilities/", 28, 94.0, false, false, false),
        make_tab("t-04", BrowserKind::Brave, 2, 0, "sysinfo - Rust crate documentation", "https://docs.rs/sysinfo/latest/sysinfo/", 36, 86.0, false, false, false),
        make_tab("t-05", BrowserKind::Chrome, 1, 3, "tokio-tungstenite WebSocket server examples", "https://github.com/snapview/tokio-tungstenite", 51, 134.0, false, false, false),
        make_tab("t-06", BrowserKind::Firefox, 3, 0, "rusqlite bundled SQLite configuration", "https://github.com/rusqlite/rusqlite?utm_source=search", 64, 118.0, false, false, false),
        make_tab("t-07", BrowserKind::Chrome, 1, 4, "rusqlite bundled SQLite configuration", "https://github.com/rusqlite/rusqlite", 92, 121.0, false, false, false),
        make_tab("t-08", BrowserKind::Chromium, 4, 0, "React 19 Release Notes and Hooks", "https://react.dev/blog/2024/12/05/react-19", 18, 108.0, false, false, false),
        make_tab("t-09", BrowserKind::Chrome, 1, 5, "TanStack Table v8 Virtualization Guide", "https://tanstack.com/table/latest/docs/guide/virtualization", 42, 129.0, false, false, false),
        make_tab("t-10", BrowserKind::Brave, 2, 1, "Tailwind CSS v4 Theme Variables", "https://tailwindcss.com/docs/theme", 74, 96.0, false, false, false),
        make_tab("t-11", BrowserKind::Firefox, 3, 1, "Chrome Tab Groups API Reference", "https://developer.chrome.com/docs/extensions/reference/api/tabGroups", 30, 88.0, false, false, false),
        make_tab("t-12", BrowserKind::Chrome, 1, 6, "Chrome Tabs Discard API Documentation", "https://developer.chrome.com/docs/extensions/reference/api/tabs#method-discard", 62, 74.0, false, false, false),
        make_tab("t-13", BrowserKind::Firefox, 3, 2, "Firefox WebExtensions tabs.discard compatibility", "https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/discard", 48, 92.0, false, false, false),
        make_tab("t-14", BrowserKind::Brave, 2, 2, "Manifest V3 Service Worker Lifecycle", "https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle", 115, 104.0, false, false, false),
        make_tab("t-15", BrowserKind::Chrome, 1, 7, "Attention Is All You Need - arXiv", "https://arxiv.org/abs/1706.03762", 140, 186.0, false, false, false),
        make_tab("t-16", BrowserKind::Firefox, 3, 3, "Retrieval-Augmented Generation for Knowledge-Intensive NLP", "https://arxiv.org/abs/2005.11401", 88, 174.0, false, false, false),
        make_tab("t-17", BrowserKind::Firefox, 3, 4, "Sentence-BERT: Sentence Embeddings using Siamese BERT", "https://arxiv.org/abs/1908.10084", 162, 162.0, false, false, false),
        make_tab("t-18", BrowserKind::Brave, 2, 3, "TF-IDF and Cosine Similarity Notes", "https://nlp.stanford.edu/IR-book/html/htmledition/scoring-term-weighting-and-the-vector-space-model-1.html", 29, 78.0, false, false, false),
        make_tab("t-19", BrowserKind::Chrome, 1, 8, "Understanding Linux Process Memory PSS vs RSS", "https://docs.kernel.org/filesystems/proc.html", 57, 94.0, false, false, false),
        make_tab("t-20", BrowserKind::Chromium, 4, 1, "Chromium Multi-process Architecture Overview", "https://www.chromium.org/developers/design-documents/multi-process-architecture/", 23, 116.0, true, false, false),
        make_tab("t-21", BrowserKind::Chrome, 1, 9, "Chromium Multi-process Architecture Overview", "https://www.chromium.org/developers/design-documents/multi-process-architecture/?ref=hn", 81, 122.0, false, false, false),
        make_tab("t-22", BrowserKind::Brave, 2, 4, "Site Isolation Security Design - Chromium", "https://www.chromium.org/Home/chromium-security/site-isolation/", 119, 109.0, false, false, false),
        make_tab("t-23", BrowserKind::Chrome, 1, 10, "Grafana Cloud Billing Overview", "https://grafana.com/pricing/", 210, 146.0, false, false, false),
        make_tab("t-24", BrowserKind::Brave, 2, 5, "Cloudflare Workers Pricing & Limits", "https://developers.cloudflare.com/workers/platform/pricing/", 132, 95.0, false, false, false),
        make_tab("t-25", BrowserKind::Chrome, 1, 11, "AWS EC2 Pricing Calculator", "https://calculator.aws/", 184, 248.0, false, false, false),
        make_tab("t-26", BrowserKind::Chromium, 4, 2, "Cloudflare R2 Zero Egress Storage Docs", "https://developers.cloudflare.com/r2/", 96, 88.0, false, false, false),
        make_tab("t-27", BrowserKind::Chrome, 1, 12, "PostgreSQL Vacuum and Index Tuning", "https://www.postgresql.org/docs/current/routine-vacuuming.html", 127, 82.0, false, false, false),
        make_tab("t-28", BrowserKind::Firefox, 3, 5, "SQLite WAL Mode Concurrency Guide", "https://www.sqlite.org/wal.html", 67, 68.0, false, false, false),
        make_tab("t-29", BrowserKind::Brave, 2, 6, "YouTube - Systems Design Lecture: Process Isolation", "https://www.youtube.com/watch?v=sysdesign01", 195, 312.0, false, false, false),
        make_tab("t-30", BrowserKind::Chrome, 1, 13, "YouTube - Rust Async Runtime Deep Dive", "https://www.youtube.com/watch?v=rustasync02", 142, 286.0, false, false, false),
        make_tab("t-31", BrowserKind::Chrome, 1, 14, "YouTube - Rust Async Runtime Deep Dive", "https://www.youtube.com/watch?v=rustasync02&t=420s", 220, 264.0, false, false, false),
        make_tab("t-32", BrowserKind::Firefox, 3, 6, "Figma - tabline Dashboard Exploration", "https://www.figma.com/file/tabline-ui-board", 16, 428.0, true, true, false),
        make_tab("t-33", BrowserKind::Chromium, 4, 3, "Linear Issue Board - Q1 Performance", "https://linear.app/workspace/team/PERF", 38, 198.0, false, false, false),
        make_tab("t-34", BrowserKind::Brave, 2, 7, "Notion - Weekly Engineering Notes", "https://www.notion.so/engineering-weekly-notes", 77, 236.0, false, false, false),
        make_tab("t-35", BrowserKind::Chrome, 1, 15, "MDN WebSockets API Reference", "https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API", 44, 72.0, false, false, false),
        make_tab("t-36", BrowserKind::Brave, 2, 8, "Ollama REST API Reference", "https://github.com/ollama/ollama/blob/main/docs/api.md", 34, 91.0, false, false, false),
        make_tab("t-37", BrowserKind::Chrome, 1, 16, "Local LLM Structured Output Benchmarks", "https://ollama.com/blog/structured-outputs", 108, 102.0, false, false, false),
        make_tab("t-38", BrowserKind::Firefox, 3, 7, "Plus Jakarta Sans Specimen - Google Fonts", "https://fonts.google.com/specimen/Plus+Jakarta+Sans", 155, 134.0, false, false, false),
        make_tab("t-39", BrowserKind::Chromium, 4, 4, "Lucide Icons Explorer", "https://lucide.dev/icons/", 83, 146.0, false, false, true),
        make_tab("t-40", BrowserKind::Chrome, 1, 17, "Union-Find Disjoint Set Data Structure", "https://cp-algorithms.com/data_structures/disjoint_set_union.html", 52, 64.0, false, false, false),
        make_tab("t-41", BrowserKind::Brave, 2, 9, "Mechanical Keyboard Keycaps Store", "https://kbdfans.com/collections/keycaps", 268, 184.0, false, false, false),
        make_tab("t-42", BrowserKind::Chrome, 1, 18, "Hacker News Front Page", "https://news.ycombinator.com/", 19, 68.0, false, false, false),
    ];

    let mut seen: HashMap<String, String> = HashMap::new();
    for tab in &mut tabs {
        if let Some(first_id) = seen.get(&tab.canonical_url) {
            tab.duplicate_of = Some(first_id.clone());
        } else {
            seen.insert(tab.canonical_url.clone(), tab.id.clone());
        }
    }
    tabs
}

pub fn sample_browsers(tabs: &[TabRecord]) -> Vec<BrowserProcessSummary> {
    let counts = |b: BrowserKind| tabs.iter().filter(|t| t.browser == b).count();
    let mem = |b: BrowserKind| -> f64 {
        let sum: f64 = tabs
            .iter()
            .filter(|t| t.browser == b && !t.discarded)
            .map(|t| t.est_memory_mb)
            .sum();
        (sum * 10.0).round() / 10.0
    };

    vec![
        BrowserProcessSummary {
            browser: BrowserKind::Chrome,
            label: "Chrome".to_string(),
            running: true,
            root_pid: Some(4180),
            process_count: 27,
            renderer_count: 20,
            gpu_count: 1,
            utility_count: 4,
            memory_mb: mem(BrowserKind::Chrome) + 420.0,
            cpu_pct: 14.8,
            open_tabs: counts(BrowserKind::Chrome),
            profile_count: 4,
            extension_connected: true,
            top_processes: vec![
                ProcessEntry { pid: 4412, parent_pid: Some(4180), name: "chrome".into(), role: "renderer".into(), memory_mb: 312.4, cpu_pct: 4.9 },
                ProcessEntry { pid: 4205, parent_pid: Some(4180), name: "chrome".into(), role: "gpu".into(), memory_mb: 248.2, cpu_pct: 3.1 },
                ProcessEntry { pid: 4180, parent_pid: Some(1), name: "chrome".into(), role: "browser".into(), memory_mb: 214.0, cpu_pct: 2.2 },
                ProcessEntry { pid: 4590, parent_pid: Some(4180), name: "chrome".into(), role: "renderer".into(), memory_mb: 196.8, cpu_pct: 1.7 },
            ],
        },
        BrowserProcessSummary {
            browser: BrowserKind::Brave,
            label: "Brave".to_string(),
            running: true,
            root_pid: Some(6120),
            process_count: 16,
            renderer_count: 11,
            gpu_count: 1,
            utility_count: 3,
            memory_mb: mem(BrowserKind::Brave) + 290.0,
            cpu_pct: 8.2,
            open_tabs: counts(BrowserKind::Brave),
            profile_count: 2,
            extension_connected: true,
            top_processes: vec![
                ProcessEntry { pid: 6338, parent_pid: Some(6120), name: "brave".into(), role: "renderer".into(), memory_mb: 284.6, cpu_pct: 3.4 },
                ProcessEntry { pid: 6155, parent_pid: Some(6120), name: "brave".into(), role: "gpu".into(), memory_mb: 176.2, cpu_pct: 1.9 },
                ProcessEntry { pid: 6120, parent_pid: Some(1), name: "brave".into(), role: "browser".into(), memory_mb: 148.5, cpu_pct: 1.1 },
            ],
        },
        BrowserProcessSummary {
            browser: BrowserKind::Firefox,
            label: "Firefox".to_string(),
            running: true,
            root_pid: Some(7490),
            process_count: 13,
            renderer_count: 8,
            gpu_count: 1,
            utility_count: 2,
            memory_mb: mem(BrowserKind::Firefox) + 310.0,
            cpu_pct: 6.4,
            open_tabs: counts(BrowserKind::Firefox),
            profile_count: 2,
            extension_connected: false,
            top_processes: vec![
                ProcessEntry { pid: 7621, parent_pid: Some(7490), name: "Isolated Web Co".into(), role: "renderer".into(), memory_mb: 398.4, cpu_pct: 2.8 },
                ProcessEntry { pid: 7490, parent_pid: Some(1), name: "firefox".into(), role: "browser".into(), memory_mb: 274.1, cpu_pct: 1.5 },
            ],
        },
        BrowserProcessSummary {
            browser: BrowserKind::Chromium,
            label: "Chromium".to_string(),
            running: true,
            root_pid: Some(9012),
            process_count: 9,
            renderer_count: 5,
            gpu_count: 1,
            utility_count: 2,
            memory_mb: mem(BrowserKind::Chromium) + 185.0,
            cpu_pct: 2.9,
            open_tabs: counts(BrowserKind::Chromium),
            profile_count: 1,
            extension_connected: false,
            top_processes: vec![
                ProcessEntry { pid: 9104, parent_pid: Some(9012), name: "chromium".into(), role: "renderer".into(), memory_mb: 184.0, cpu_pct: 1.2 },
                ProcessEntry { pid: 9012, parent_pid: Some(1), name: "chromium".into(), role: "browser".into(), memory_mb: 132.4, cpu_pct: 0.7 },
            ],
        },
    ]
}

pub fn sample_memory_series() -> Vec<MemorySample> {
    let now = Utc::now().timestamp_millis();
    let labels = [
        "08:00", "08:30", "09:00", "09:30", "10:00", "10:30",
        "11:00", "11:30", "12:00", "12:30", "13:00", "13:30",
    ];
    let totals = [
        3420.0, 3890.0, 4410.0, 5120.0, 5880.0, 6460.0,
        7180.0, 6840.0, 6320.0, 6950.0, 7420.0, 7090.0,
    ];
    let idles = [
        980.0, 1140.0, 1380.0, 1790.0, 2120.0, 2540.0,
        3040.0, 2810.0, 2410.0, 2690.0, 3120.0, 2840.0,
    ];

    labels
        .iter()
        .enumerate()
        .map(|(i, label)| {
            let total = totals[i];
            let idle = idles[i];
            let active = total - idle;
            MemorySample {
                ts: now - ((labels.len() - i) as i64 * 1_800_000),
                label: (*label).to_string(),
                total_mb: total,
                active_mb: active,
                idle_mb: idle,
                by_browser: vec![
                    BrowserMemoryPoint { browser: BrowserKind::Chrome, memory_mb: total * 0.42 },
                    BrowserMemoryPoint { browser: BrowserKind::Brave, memory_mb: total * 0.23 },
                    BrowserMemoryPoint { browser: BrowserKind::Firefox, memory_mb: total * 0.21 },
                    BrowserMemoryPoint { browser: BrowserKind::Chromium, memory_mb: total * 0.14 },
                ],
            }
        })
        .collect()
}

pub fn default_rules() -> Vec<GroupRule> {
    vec![
        GroupRule {
            id: "rule-arxiv".into(),
            name: "Research papers".into(),
            pattern: "arxiv.org/*".into(),
            target_group: "Research".into(),
            priority: 100,
            enabled: true,
        },
        GroupRule {
            id: "rule-video".into(),
            name: "Video lectures".into(),
            pattern: "youtube.com/*".into(),
            target_group: "Media".into(),
            priority: 90,
            enabled: true,
        },
        GroupRule {
            id: "rule-ext".into(),
            name: "Extension APIs".into(),
            pattern: "*extensions*".into(),
            target_group: "Browser APIs".into(),
            priority: 80,
            enabled: true,
        },
        GroupRule {
            id: "rule-cloud".into(),
            name: "Cloud & pricing".into(),
            pattern: "*pricing*|calculator.aws/*|developers.cloudflare.com/*".into(),
            target_group: "Cloud".into(),
            priority: 70,
            enabled: true,
        },
    ]
}
