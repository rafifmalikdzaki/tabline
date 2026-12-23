import { canonicalizeUrl, extractDomain, markDuplicates } from './cluster';
import type {
  AppSettings,
  BrowserKind,
  BrowserProcessSummary,
  BrowserProfileInfo,
  GroupRule,
  MemorySample,
  SnapshotRecord,
  TabRecord,
} from '../types/domain';

function makeTab(
  id: string,
  browser: BrowserKind,
  windowId: number,
  tabIndex: number,
  title: string,
  url: string,
  idleMinutes: number,
  estMemoryMb: number,
  active = false,
  pinned = false,
  discarded = false
): TabRecord {
  return {
    id,
    browser,
    windowId,
    tabIndex,
    title,
    url,
    canonicalUrl: canonicalizeUrl(url),
    domain: extractDomain(url),
    active,
    pinned,
    discarded,
    audible: false,
    lastAccessedMs: Date.now() - idleMinutes * 60_000,
    idleMinutes,
    estMemoryMb,
    duplicateOf: null,
    groupName: null,
  };
}

export function sampleTabs(): TabRecord[] {
  return markDuplicates([
    makeTab('t-01', 'chrome', 1, 0, 'tauri-apps/tauri: Build smaller, faster desktop apps', 'https://github.com/tauri-apps/tauri', 4, 148, true, true),
    makeTab('t-02', 'chrome', 1, 1, 'Tauri 2.0 Calling Rust from the Frontend', 'https://v2.tauri.app/develop/calling-rust/', 12, 112),
    makeTab('t-03', 'chrome', 1, 2, 'Tauri 2.0 Capabilities and Permissions', 'https://v2.tauri.app/security/capabilities/', 28, 94),
    makeTab('t-04', 'brave', 2, 0, 'sysinfo - Rust crate documentation', 'https://docs.rs/sysinfo/latest/sysinfo/', 36, 86),
    makeTab('t-05', 'chrome', 1, 3, 'tokio-tungstenite WebSocket server examples', 'https://github.com/snapview/tokio-tungstenite', 51, 134),
    makeTab('t-06', 'firefox', 3, 0, 'rusqlite bundled SQLite configuration', 'https://github.com/rusqlite/rusqlite?utm_source=search', 64, 118),
    makeTab('t-07', 'chrome', 1, 4, 'rusqlite bundled SQLite configuration', 'https://github.com/rusqlite/rusqlite', 92, 121),
    makeTab('t-08', 'chromium', 4, 0, 'React 19 Release Notes and Hooks', 'https://react.dev/blog/2024/12/05/react-19', 18, 108),
    makeTab('t-09', 'chrome', 1, 5, 'TanStack Table v8 Virtualization Guide', 'https://tanstack.com/table/latest/docs/guide/virtualization', 42, 129),
    makeTab('t-10', 'brave', 2, 1, 'Tailwind CSS v4 Theme Variables', 'https://tailwindcss.com/docs/theme', 74, 96),
    makeTab('t-11', 'firefox', 3, 1, 'Chrome Tab Groups API Reference', 'https://developer.chrome.com/docs/extensions/reference/api/tabGroups', 30, 88),
    makeTab('t-12', 'chrome', 1, 6, 'Chrome Tabs Discard API Documentation', 'https://developer.chrome.com/docs/extensions/reference/api/tabs#method-discard', 62, 74),
    makeTab('t-13', 'firefox', 3, 2, 'Firefox WebExtensions tabs.discard compatibility', 'https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/discard', 48, 92),
    makeTab('t-14', 'brave', 2, 2, 'Manifest V3 Service Worker Lifecycle', 'https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle', 115, 104),
    makeTab('t-15', 'chrome', 1, 7, 'Attention Is All You Need - arXiv', 'https://arxiv.org/abs/1706.03762', 140, 186),
    makeTab('t-16', 'firefox', 3, 3, 'Retrieval-Augmented Generation for Knowledge-Intensive NLP', 'https://arxiv.org/abs/2005.11401', 88, 174),
    makeTab('t-17', 'firefox', 3, 4, 'Sentence-BERT: Sentence Embeddings using Siamese BERT', 'https://arxiv.org/abs/1908.10084', 162, 162),
    makeTab('t-18', 'brave', 2, 3, 'TF-IDF and Cosine Similarity Notes', 'https://nlp.stanford.edu/IR-book/html/htmledition/scoring-term-weighting-and-the-vector-space-model-1.html', 29, 78),
    makeTab('t-19', 'chrome', 1, 8, 'Understanding Linux Process Memory PSS vs RSS', 'https://docs.kernel.org/filesystems/proc.html', 57, 94),
    makeTab('t-20', 'chromium', 4, 1, 'Chromium Multi-process Architecture Overview', 'https://www.chromium.org/developers/design-documents/multi-process-architecture/', 23, 116, true),
    makeTab('t-21', 'chrome', 1, 9, 'Chromium Multi-process Architecture Overview', 'https://www.chromium.org/developers/design-documents/multi-process-architecture/?ref=hn', 81, 122),
    makeTab('t-22', 'brave', 2, 4, 'Site Isolation Security Design - Chromium', 'https://www.chromium.org/Home/chromium-security/site-isolation/', 119, 109),
    makeTab('t-23', 'chrome', 1, 10, 'Grafana Cloud Billing Overview', 'https://grafana.com/pricing/', 210, 146),
    makeTab('t-24', 'brave', 2, 5, 'Cloudflare Workers Pricing & Limits', 'https://developers.cloudflare.com/workers/platform/pricing/', 132, 95),
    makeTab('t-25', 'chrome', 1, 11, 'AWS EC2 Pricing Calculator', 'https://calculator.aws/', 184, 248),
    makeTab('t-26', 'chromium', 4, 2, 'Cloudflare R2 Zero Egress Storage Docs', 'https://developers.cloudflare.com/r2/', 96, 88),
    makeTab('t-27', 'chrome', 1, 12, 'PostgreSQL Vacuum and Index Tuning', 'https://www.postgresql.org/docs/current/routine-vacuuming.html', 127, 82),
    makeTab('t-28', 'firefox', 3, 5, 'SQLite WAL Mode Concurrency Guide', 'https://www.sqlite.org/wal.html', 67, 68),
    makeTab('t-29', 'brave', 2, 6, 'YouTube - Systems Design Lecture: Process Isolation', 'https://www.youtube.com/watch?v=sysdesign01', 195, 312),
    makeTab('t-30', 'chrome', 1, 13, 'YouTube - Rust Async Runtime Deep Dive', 'https://www.youtube.com/watch?v=rustasync02', 142, 286),
    makeTab('t-31', 'chrome', 1, 14, 'YouTube - Rust Async Runtime Deep Dive', 'https://www.youtube.com/watch?v=rustasync02&t=420s', 220, 264),
    makeTab('t-32', 'firefox', 3, 6, 'Figma - tabline Dashboard Exploration', 'https://www.figma.com/file/tabline-ui-board', 16, 428, true, true),
    makeTab('t-33', 'chromium', 4, 3, 'Linear Issue Board - Q1 Performance', 'https://linear.app/workspace/team/PERF', 38, 198),
    makeTab('t-34', 'brave', 2, 7, 'Notion - Weekly Engineering Notes', 'https://www.notion.so/engineering-weekly-notes', 77, 236),
    makeTab('t-35', 'chrome', 1, 15, 'MDN WebSockets API Reference', 'https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API', 44, 72),
    makeTab('t-36', 'brave', 2, 8, 'Ollama REST API Reference', 'https://github.com/ollama/ollama/blob/main/docs/api.md', 34, 91),
    makeTab('t-37', 'chrome', 1, 16, 'Local LLM Structured Output Benchmarks', 'https://ollama.com/blog/structured-outputs', 108, 102),
    makeTab('t-38', 'firefox', 3, 7, 'Plus Jakarta Sans Specimen - Google Fonts', 'https://fonts.google.com/specimen/Plus+Jakarta+Sans', 155, 134),
    makeTab('t-39', 'chromium', 4, 4, 'Lucide Icons Explorer', 'https://lucide.dev/icons/', 83, 146, false, false, true),
    makeTab('t-40', 'chrome', 1, 17, 'Union-Find Disjoint Set Data Structure', 'https://cp-algorithms.com/data_structures/disjoint_set_union.html', 52, 64),
    makeTab('t-41', 'brave', 2, 9, 'Mechanical Keyboard Keycaps Store', 'https://kbdfans.com/collections/keycaps', 268, 184),
    makeTab('t-42', 'chrome', 1, 18, 'Hacker News Front Page', 'https://news.ycombinator.com/', 19, 68),
  ]);
}

export function sampleBrowsers(tabs: TabRecord[]): BrowserProcessSummary[] {
  const count = (b: BrowserKind) => tabs.filter((t) => t.browser === b).length;
  const mem = (b: BrowserKind) =>
    Math.round(
      tabs
        .filter((t) => t.browser === b && !t.discarded)
        .reduce((acc, t) => acc + t.estMemoryMb, 0) * 10
    ) / 10;

  return [
    {
      browser: 'chrome',
      label: 'Chrome',
      running: true,
      rootPid: 4180,
      processCount: 27,
      rendererCount: 20,
      gpuCount: 1,
      utilityCount: 4,
      memoryMb: mem('chrome') + 420,
      cpuPct: 14.8,
      openTabs: count('chrome'),
      profileCount: 4,
      extensionConnected: true,
      topProcesses: [
        { pid: 4412, parentPid: 4180, name: 'chrome', role: 'renderer', memoryMb: 312.4, cpuPct: 4.9 },
        { pid: 4205, parentPid: 4180, name: 'chrome', role: 'gpu', memoryMb: 248.2, cpuPct: 3.1 },
        { pid: 4180, parentPid: 1, name: 'chrome', role: 'browser', memoryMb: 214.0, cpuPct: 2.2 },
        { pid: 4590, parentPid: 4180, name: 'chrome', role: 'renderer', memoryMb: 196.8, cpuPct: 1.7 },
      ],
    },
    {
      browser: 'brave',
      label: 'Brave',
      running: true,
      rootPid: 6120,
      processCount: 16,
      rendererCount: 11,
      gpuCount: 1,
      utilityCount: 3,
      memoryMb: mem('brave') + 290,
      cpuPct: 8.2,
      openTabs: count('brave'),
      profileCount: 2,
      extensionConnected: true,
      topProcesses: [
        { pid: 6338, parentPid: 6120, name: 'brave', role: 'renderer', memoryMb: 284.6, cpuPct: 3.4 },
        { pid: 6155, parentPid: 6120, name: 'brave', role: 'gpu', memoryMb: 176.2, cpuPct: 1.9 },
        { pid: 6120, parentPid: 1, name: 'brave', role: 'browser', memoryMb: 148.5, cpuPct: 1.1 },
      ],
    },
    {
      browser: 'firefox',
      label: 'Firefox',
      running: true,
      rootPid: 7490,
      processCount: 13,
      rendererCount: 8,
      gpuCount: 1,
      utilityCount: 2,
      memoryMb: mem('firefox') + 310,
      cpuPct: 6.4,
      openTabs: count('firefox'),
      profileCount: 2,
      extensionConnected: false,
      topProcesses: [
        { pid: 7621, parentPid: 7490, name: 'Isolated Web Co', role: 'renderer', memoryMb: 398.4, cpuPct: 2.8 },
        { pid: 7490, parentPid: 1, name: 'firefox', role: 'browser', memoryMb: 274.1, cpuPct: 1.5 },
      ],
    },
    {
      browser: 'chromium',
      label: 'Chromium',
      running: true,
      rootPid: 9012,
      processCount: 9,
      rendererCount: 5,
      gpuCount: 1,
      utilityCount: 2,
      memoryMb: mem('chromium') + 185,
      cpuPct: 2.9,
      openTabs: count('chromium'),
      profileCount: 1,
      extensionConnected: false,
      topProcesses: [
        { pid: 9104, parentPid: 9012, name: 'chromium', role: 'renderer', memoryMb: 184.0, cpuPct: 1.2 },
        { pid: 9012, parentPid: 1, name: 'chromium', role: 'browser', memoryMb: 132.4, cpuPct: 0.7 },
      ],
    },
  ];
}

export function sampleMemorySeries(): MemorySample[] {
  const labels = [
    '08:00', '08:30', '09:00', '09:30', '10:00', '10:30',
    '11:00', '11:30', '12:00', '12:30', '13:00', '13:30',
  ];
  const totals = [3420, 3890, 4410, 5120, 5880, 6460, 7180, 6840, 6320, 6950, 7420, 7090];
  const idles = [980, 1140, 1380, 1790, 2120, 2540, 3040, 2810, 2410, 2690, 3120, 2840];
  const now = Date.now();
  return labels.map((label, i) => ({
    ts: now - (labels.length - i) * 1_800_000,
    label,
    totalMb: totals[i],
    activeMb: totals[i] - idles[i],
    idleMb: idles[i],
    byBrowser: [
      { browser: 'chrome', memoryMb: totals[i] * 0.42 },
      { browser: 'brave', memoryMb: totals[i] * 0.23 },
      { browser: 'firefox', memoryMb: totals[i] * 0.21 },
      { browser: 'chromium', memoryMb: totals[i] * 0.14 },
    ],
  }));
}

export function sampleRules(): GroupRule[] {
  return [
    { id: 'rule-arxiv', name: 'Research papers', pattern: 'arxiv.org/*', targetGroup: 'Research', priority: 100, enabled: true },
    { id: 'rule-video', name: 'Video lectures', pattern: 'youtube.com/*', targetGroup: 'Media', priority: 90, enabled: true },
    { id: 'rule-ext', name: 'Extension APIs', pattern: '*extensions*', targetGroup: 'Browser APIs', priority: 80, enabled: true },
    { id: 'rule-cloud', name: 'Cloud & pricing', pattern: '*pricing*|calculator.aws/*|developers.cloudflare.com/*', targetGroup: 'Cloud', priority: 70, enabled: true },
  ];
}

export function sampleSnapshots(tabs: TabRecord[]): SnapshotRecord[] {
  return [
    {
      id: 'snap-morning',
      name: 'Morning architecture review',
      createdAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
      tabCount: 8,
      browserCount: 3,
      estMemorySavedMb: 942,
      tabs: tabs.slice(0, 8),
    },
    {
      id: 'snap-papers',
      name: 'Retrieval reading sprint',
      createdAt: new Date(Date.now() - 26 * 3600_000).toISOString(),
      tabCount: 5,
      browserCount: 2,
      estMemorySavedMb: 684,
      tabs: tabs.slice(14, 19),
    },
  ];
}

export function sampleProfiles(): BrowserProfileInfo[] {
  return [
    { browser: 'chrome', configDir: '~/.config/google-chrome', profileCount: 4, exists: true },
    { browser: 'brave', configDir: '~/.config/BraveSoftware/Brave-Browser', profileCount: 2, exists: true },
    { browser: 'chromium', configDir: '~/.config/chromium', profileCount: 1, exists: true },
    { browser: 'firefox', configDir: '~/.mozilla/firefox', profileCount: 2, exists: true },
  ];
}

export function defaultSettings(): AppSettings {
  return {
    demoMode: true,
    idleThresholdMinutes: 45,
    similarityThreshold: 0.24,
    bridgePort: 47821,
    ai: {
      enabled: false,
      provider: 'ollama',
      baseUrl: 'http://localhost:11434',
      model: 'qwen2.5:7b-instruct',
      apiKey: null,
    },
  };
}
