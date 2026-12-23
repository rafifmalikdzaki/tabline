import {
  ArrowUpRight,
  BookOpen,
  BoxSelect,
  Code2,
  Copy,
  Cpu,
  Database,
  ExternalLink,
  Gauge,
  Github,
  Lasso,
  Link2,
  Monitor,
  MoonStar,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { BrowserIcon } from '../components/ui/BrowserIcon';
import { MemoryAreaChart } from '../components/viz/MemoryAreaChart';
import { runClusteringLocal } from '../lib/cluster';
import { formatBrowserName, formatMemoryInline } from '../lib/format';
import { fuzzySearchTabs } from '../lib/fuzzy';
import {
  buildGraphEdges,
  buildGroupHulls,
  computeGraphLayout,
  groupColor,
} from '../lib/graph';
import { sampleBrowsers, sampleMemorySeries, sampleRules, sampleTabs } from '../lib/mockData';

const REPO_URL = 'https://github.com/rafifmalikdzaki/tabline';

const BROWSER_COLORS: Record<string, string> = {
  chrome: 'var(--browser-chrome)',
  brave: 'var(--browser-brave)',
  firefox: 'var(--browser-firefox)',
  chromium: 'var(--browser-chromium)',
};

const FUZZY_EXAMPLES = ['sqllite', 'taurii', 'chromuim', 'arxive', 'asynk'];

const MODEL_STACK = [
  {
    role: 'Tab triage & classification',
    model: 'gemini-decision-2',
    cost: '0 output tokens',
    detail: 'Single-pass prefill returns calibrated category choice and safe-to-suspend probability in ~150-250 ms.',
    accent: 'pine',
  },
  {
    role: 'Local vector search & clusters',
    model: 'gemini-embedding-2',
    cost: '768-d cached in SQLite',
    detail: 'Matryoshka-truncated multimodal embeddings computed once per canonical URL so repeat searches cost zero tokens.',
    accent: 'ink',
  },
  {
    role: 'Optional group relabeling',
    model: 'gemini-flash-lite-latest',
    cost: 'Rolling Flash-Lite alias',
    detail: 'Only invoked when enabled; always points to the lowest-cost latest Flash-Lite tier behind a swappable trait.',
    accent: 'amber',
  },
  {
    role: 'Offline zero-cost fallback',
    model: 'Fuzzy BM25 + TF-IDF',
    cost: '$0 local CPU',
    detail: 'Typo-tolerant Levenshtein BM25 and Union-Find TF-IDF clustering keep every view instant without an API key.',
    accent: 'slate',
  },
];

const LEARNING_GUIDES = [
  {
    file: '01-tauri-ipc.md',
    title: 'Tauri 2.0 IPC & capabilities',
    summary: 'Typed invoke commands, shared Rust state, and least-privilege WebView permissions.',
  },
  {
    file: '02-process-trees.md',
    title: 'Process trees & RSS vs PSS',
    summary: 'Why multi-process browsers double-count shared memory under naive RSS sums.',
  },
  {
    file: '03-browser-bridge.md',
    title: 'Loopback WebSocket bridge',
    summary: 'Token-authenticated extension pairing across Chromium MV3 and Firefox.',
  },
  {
    file: '04-clustering-engine.md',
    title: 'TF-IDF cosine & Union-Find',
    summary: 'Deterministic grouping math, explainability pairs, and fallback behavior.',
  },
  {
    file: '05-session-storage.md',
    title: 'Read-only profile discovery',
    summary: 'Detecting browser profiles safely without touching locked history or cookie files.',
  },
  {
    file: '06-provider-traits-and-graph.md',
    title: 'Provider traits & lasso graph',
    summary: 'Agnostic AI interfaces, ray-casting lasso selection, and convex group halos.',
  },
  {
    file: '07-mcp-and-skills.md',
    title: 'MCP server & agent skills',
    summary: 'Native Rust stdio MCP binary, SQLite WAL live state, loopback control relay, and installable skills.',
  },
];

function BrandMark() {
  return (
    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-[var(--bg-ink)]" aria-hidden="true">
      <svg viewBox="0 0 24 24" className="h-4 w-4">
        <rect x="4" y="7" width="16" height="3" rx="1.5" fill="#f4f3ef" />
        <rect x="4" y="14" width="10" height="3" rx="1.5" fill="#d14d2b" />
      </svg>
    </span>
  );
}

export function ProductSite() {
  const [heroTabs, setHeroTabs] = useState(() => sampleTabs());
  const [fuzzyQuery, setFuzzyQuery] = useState('sqllite');

  const rules = useMemo(() => sampleRules(), []);
  const memorySeries = useMemo(() => sampleMemorySeries(), []);
  const baseTabs = useMemo(() => sampleTabs(), []);

  const heroBrowsers = useMemo(() => sampleBrowsers(heroTabs), [heroTabs]);
  const heroTotalMb = heroBrowsers.reduce((a, b) => a + b.memoryMb, 0);
  const heroDupIds = heroTabs.filter((t) => t.duplicateOf !== null).map((t) => t.id);
  const heroIdleIds = heroTabs
    .filter((t) => !t.discarded && !t.pinned && t.idleMinutes >= 45)
    .map((t) => t.id);
  const heroSavingsMb = heroTabs
    .filter((t) => !t.discarded && (t.duplicateOf !== null || (!t.pinned && t.idleMinutes >= 45)))
    .reduce((a, t) => a + t.estMemoryMb, 0);

  const fuzzyHits = useMemo(() => fuzzySearchTabs(baseTabs, fuzzyQuery, 5), [baseTabs, fuzzyQuery]);

  // Build crisp pre-grouped graph preview
  const graphData = useMemo(() => {
    const clustered = runClusteringLocal(
      baseTabs,
      rules,
      { method: 'hybrid', similarityThreshold: 0.24, minGroupSize: 2 },
      45
    );
    const groupByTab = new Map<string, string>();
    clustered.clusters.forEach((c) => c.tabIds.forEach((id) => groupByTab.set(id, c.name)));
    const labeled = baseTabs.map((t) => ({ ...t, groupName: groupByTab.get(t.id) ?? null }));
    const edges = buildGraphEdges(labeled, {
      showSemantic: true,
      showDomain: true,
      showGroup: true,
      semanticThreshold: 0.22,
    });
    const nodes = computeGraphLayout(labeled, edges, 1080, 560);
    const hulls = buildGroupHulls(nodes);
    return { nodes, edges, hulls, nodeMap: new Map(nodes.map((n) => [n.id, n])) };
  }, [baseTabs, rules]);

  const handleCloseHeroDups = () => {
    const dupSet = new Set(heroDupIds);
    setHeroTabs((prev) => prev.filter((t) => !dupSet.has(t.id)));
  };

  const handleSuspendHeroIdle = () => {
    const idleSet = new Set(heroIdleIds);
    setHeroTabs((prev) => prev.map((t) => (idleSet.has(t.id) ? { ...t, discarded: true } : t)));
  };

  const barTotal = Math.max(heroTotalMb, 1);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Crisp sticky top bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--bg-rail)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-4 px-5 py-3.5 md:px-8">
          <a href="#top" className="flex items-center gap-2.5 no-underline">
            <BrandMark />
            <span className="text-[17px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)]">
              tabline
            </span>
          </a>

          <nav aria-label="Primary navigation" className="hidden items-center gap-6 text-[14px] md:flex">
            <a href="#fuzzy" className="text-[var(--ink-secondary)] no-underline hover:text-[var(--ink-primary)]">
              Search
            </a>
            <a href="#graph" className="text-[var(--ink-secondary)] no-underline hover:text-[var(--ink-primary)]">
              Graph
            </a>
            <a href="#models" className="text-[var(--ink-secondary)] no-underline hover:text-[var(--ink-primary)]">
              Models
            </a>
            <a href="#guides" className="text-[var(--ink-secondary)] no-underline hover:text-[var(--ink-primary)]">
              Internals
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <a
              href={REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--ink-primary)] no-underline hover:border-[var(--line-strong)]"
            >
              <Github className="h-4 w-4" strokeWidth={1.7} />
              <span className="hidden sm:inline">GitHub</span>
            </a>
            <a
              href="./app.html"
              className="inline-flex items-center gap-1 rounded-[8px] bg-[var(--bg-ink)] px-3.5 py-1.5 text-[13px] font-medium text-white no-underline transition hover:bg-[var(--accent-pine)]"
            >
              <span>Open workbench</span>
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.8} />
            </a>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero with interactive multi-browser RAM drop simulator */}
        <section className="drafting-grid border-b border-[var(--line)]">
          <div className="mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-10 px-5 py-12 md:px-8 md:py-20 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <h1 className="text-[38px] font-semibold leading-[1.06] tracking-[-0.035em] text-[var(--ink-primary)] sm:text-[52px]">
                Tame four browsers. Find any tab in milliseconds.
              </h1>
              <p className="mt-5 max-w-[54ch] text-[16px] leading-[1.6] text-[var(--ink-secondary)]">
                tabline monitors Chrome, Brave, Chromium, and Firefox process trees, connects topics on a lasso-selectable knowledge graph, runs fuzzy Elasticsearch plus Gemini Embedding 2 search, and suspends idle RAM inside one Tauri 2.0 app.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <a
                  href="./app.html"
                  className="inline-flex items-center gap-2 rounded-[10px] bg-[var(--bg-ink)] px-5 py-3 text-[14px] font-medium text-white no-underline transition hover:bg-[var(--accent-pine)]"
                >
                  <span>Open live demo</span>
                  <ArrowUpRight className="h-4 w-4" strokeWidth={1.8} />
                </a>
                <a
                  href={REPO_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-[10px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-5 py-3 text-[14px] font-medium text-[var(--ink-primary)] no-underline hover:bg-[var(--bg-inset)]"
                >
                  <Github className="h-4 w-4" strokeWidth={1.7} />
                  <span>Browse source</span>
                </a>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-[var(--radius-xl)] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-5 shadow-[0_18px_48px_rgba(23,32,30,0.06)] md:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-4">
                  <div>
                    <div className="text-[12px] text-[var(--ink-muted)]">Interactive browser footprint</div>
                    <div className="tabular-nums mt-0.5 text-[28px] font-semibold tracking-[-0.03em] text-[var(--ink-primary)]">
                      {formatMemoryInline(heroTotalMb)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[12px] text-[var(--ink-muted)]">Reclaimable</div>
                    <div className="tabular-nums mt-0.5 text-[18px] font-semibold text-[var(--accent-vermilion)]">
                      {formatMemoryInline(heroSavingsMb)}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex h-4 w-full overflow-hidden rounded-[6px] bg-[var(--bg-inset)]">
                  {heroBrowsers.map((b) => (
                    <div
                      key={b.browser}
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${(b.memoryMb / barTotal) * 100}%`,
                        backgroundColor: BROWSER_COLORS[b.browser] ?? 'var(--accent-slate)',
                      }}
                    />
                  ))}
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {heroBrowsers.map((b) => (
                    <div key={b.browser} className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2">
                      <div className="flex items-center gap-1.5 text-[12px] text-[var(--ink-muted)]">
                        <BrowserIcon browser={b.browser} size={14} />
                        <span>{b.label}</span>
                      </div>
                      <div className="tabular-nums mt-0.5 text-[14px] font-semibold text-[var(--ink-primary)]">
                        {formatMemoryInline(b.memoryMb)}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={heroDupIds.length === 0}
                    onClick={handleCloseHeroDups}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--accent-vermilion)] px-3.5 py-2 text-[13px] font-medium text-white transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Close duplicates ({heroDupIds.length})</span>
                  </button>
                  <button
                    type="button"
                    disabled={heroIdleIds.length === 0}
                    onClick={handleSuspendHeroIdle}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--bg-ink)] px-3.5 py-2 text-[13px] font-medium text-white transition hover:bg-[var(--accent-pine)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <MoonStar className="h-3.5 w-3.5" strokeWidth={1.7} />
                    <span>Suspend idle ({heroIdleIds.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroTabs(sampleTabs())}
                    title="Reset simulation"
                    className="ml-auto inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] text-[var(--ink-secondary)] hover:bg-[var(--bg-inset)]"
                  >
                    <RotateCcw className="h-4 w-4" strokeWidth={1.7} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live Fuzzy Search Playground */}
        <section id="fuzzy" className="mx-auto max-w-[1280px] px-5 py-14 md:px-8 md:py-20">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <h2 className="text-[28px] font-semibold tracking-[-0.03em] md:text-[34px]">
                Typo-tolerant fuzzy search across every window
              </h2>
              <p className="mt-3 text-[15px] leading-[1.6] text-[var(--ink-secondary)]">
                Search runs Elasticsearch (<code className="font-mono-tech text-[13px]">fuzziness: AUTO</code>) fused with Gemini Embedding 2 vectors via Reciprocal Rank Fusion. When Elasticsearch is offline, tabline switches seamlessly to built-in Levenshtein fuzzy BM25.
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-2 text-[12px]">
                <span className="text-[var(--ink-muted)]">Try a typo:</span>
                {FUZZY_EXAMPLES.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setFuzzyQuery(sample)}
                    className={[
                      'font-mono-tech cursor-pointer rounded-[6px] border px-2.5 py-1 transition',
                      fuzzyQuery === sample
                        ? 'border-[var(--accent-pine)] bg-[var(--accent-pine-soft)] text-[var(--accent-pine)]'
                        : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:border-[var(--line-strong)]',
                    ].join(' ')}
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="rounded-[var(--radius-xl)] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-5">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
                    strokeWidth={1.7}
                  />
                  <input
                    type="text"
                    value={fuzzyQuery}
                    onChange={(e) => setFuzzyQuery(e.target.value)}
                    placeholder="Type a misspelled query like sqllite or taurii..."
                    className="w-full rounded-[10px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] py-2.5 pl-10 pr-4 text-[14px]"
                  />
                </div>

                <ul className="mt-4 divide-y divide-[var(--line)]">
                  {fuzzyHits.map((hit) => (
                    <li key={hit.tab.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <BrowserIcon browser={hit.tab.browser} size={17} className="mt-0.5" />
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-semibold text-[var(--ink-primary)]">
                            {hit.tab.title}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
                            <span>{formatBrowserName(hit.tab.browser)}</span>
                            <span>·</span>
                            <span className="font-mono-tech">{hit.tab.domain}</span>
                            {hit.matchReasons.map((r) => (
                              <span
                                key={r}
                                className="font-mono-tech rounded bg-[var(--accent-pine-soft)] px-1.5 py-0.5 text-[10px] text-[var(--accent-pine)]"
                              >
                                {r}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <a
                        href={hit.tab.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-primary)] no-underline hover:border-[var(--accent-pine)]"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Open</span>
                      </a>
                    </li>
                  ))}
                  {fuzzyHits.length === 0 && (
                    <li className="py-6 text-center text-[13px] text-[var(--ink-muted)]">
                      No fuzzy match for "{fuzzyQuery}".
                    </li>
                  )}
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Live Topic Knowledge Graph preview */}
        <section id="graph" className="border-y border-[var(--line)] bg-[var(--bg-surface)]">
          <div className="mx-auto max-w-[1280px] px-5 py-14 md:px-8 md:py-20">
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
              <div>
                <h2 className="text-[28px] font-semibold tracking-[-0.03em] md:text-[34px]">
                  Topic knowledge graph with lasso &amp; box selection
                </h2>
                <p className="mt-2 max-w-[62ch] text-[15px] text-[var(--ink-secondary)]">
                  See how open tabs connect by semantic similarity and shared domain across browsers. Select nodes individually, drag a rectangle, or draw a freehand lasso to create named groups or let the auto-grouper do it.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--bg-canvas)] px-2.5 py-1 font-medium text-[var(--ink-secondary)]">
                  <BoxSelect className="h-3.5 w-3.5" /> Box select
                </span>
                <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--bg-canvas)] px-2.5 py-1 font-medium text-[var(--ink-secondary)]">
                  <Lasso className="h-3.5 w-3.5" /> Freehand lasso
                </span>
                <a
                  href="./app.html"
                  className="inline-flex items-center gap-1 rounded-[8px] bg-[var(--bg-ink)] px-3.5 py-1.5 text-[13px] font-medium text-white no-underline hover:bg-[var(--accent-pine)]"
                >
                  <span>Try graph editor</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            <div className="drafting-grid mt-6 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--line)] bg-[var(--bg-canvas)]">
              <svg viewBox="0 0 1080 560" className="h-[360px] w-full md:h-[480px]" role="img" aria-label="Sample topic knowledge graph connecting 42 tabs across 4 browsers">
                {graphData.hulls.map((hull) => (
                  <g key={hull.name}>
                    <polygon
                      points={hull.points.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill={hull.color}
                      fillOpacity="0.1"
                      stroke={hull.color}
                      strokeWidth="1.4"
                      strokeOpacity="0.55"
                    />
                    <rect
                      x={hull.cx - Math.max(54, hull.name.length * 4)}
                      y={Math.min(...hull.points.map((p) => p.y)) - 20}
                      width={Math.max(108, hull.name.length * 8)}
                      height="19"
                      rx="5"
                      fill={hull.color}
                    />
                    <text
                      x={hull.cx}
                      y={Math.min(...hull.points.map((p) => p.y)) - 7}
                      textAnchor="middle"
                      fontSize="10.5"
                      fontWeight="600"
                      fill="#ffffff"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      {hull.name} ({hull.count})
                    </text>
                  </g>
                ))}

                {graphData.edges.map((edge) => {
                  const a = graphData.nodeMap.get(edge.source);
                  const b = graphData.nodeMap.get(edge.target);
                  if (!a || !b) return null;
                  return (
                    <line
                      key={edge.id}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={
                        edge.kind === 'group'
                          ? groupColor(edge.label)
                          : edge.kind === 'domain'
                          ? '#b8821d'
                          : '#204e46'
                      }
                      strokeWidth={edge.kind === 'group' ? 1.8 : 1}
                      strokeOpacity={edge.kind === 'group' ? 0.45 : 0.22}
                      strokeDasharray={edge.kind === 'semantic' ? '4 4' : undefined}
                    />
                  );
                })}

                {graphData.nodes.map((node) => (
                  <g key={node.id} transform={`translate(${node.x},${node.y})`}>
                    <circle
                      r={node.radius}
                      fill="#ffffff"
                      stroke={
                        node.tab.duplicateOf
                          ? '#d14d2b'
                          : node.group
                          ? groupColor(node.group)
                          : '#c8c4b8'
                      }
                      strokeWidth={node.tab.duplicateOf ? 2 : 1.4}
                      strokeDasharray={node.tab.discarded ? '3 2' : undefined}
                    />
                    <foreignObject x={-8} y={-8} width="16" height="16">
                      <div className="flex h-4 w-4 items-center justify-center">
                        <BrowserIcon browser={node.tab.browser} size={15} />
                      </div>
                    </foreignObject>
                  </g>
                ))}
              </svg>
            </div>
          </div>
        </section>

        {/* Latest Low-Cost Gemini Model Stack */}
        <section id="models" className="mx-auto max-w-[1280px] px-5 py-14 md:px-8 md:py-20">
          <div className="max-w-[66ch]">
            <h2 className="text-[28px] font-semibold tracking-[-0.03em] md:text-[34px]">
              Built for Gemini, engineered to stay cheap
            </h2>
            <p className="mt-2 text-[15px] leading-[1.6] text-[var(--ink-secondary)]">
              Every AI capability sits behind a provider-agnostic Rust trait (
              <code className="font-mono-tech text-[13px]">DecisionProvider</code>,{' '}
              <code className="font-mono-tech text-[13px]">EmbeddingProvider</code>,{' '}
              <code className="font-mono-tech text-[13px]">GroupNamingProvider</code>), defaulting
              to the lowest-cost latest Gemini endpoints with zero-cost local fallbacks.
            </p>
          </div>

          <div className="mt-7 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {MODEL_STACK.map((item) => (
              <article
                key={item.model}
                className="flex flex-col justify-between rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <Sparkles className="h-4 w-4 text-[var(--accent-pine)]" strokeWidth={1.7} />
                    <span className="rounded-[6px] bg-[var(--accent-pine-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-pine)]">
                      {item.cost}
                    </span>
                  </div>
                  <div className="mt-3 text-[12px] text-[var(--ink-muted)]">{item.role}</div>
                  <h3 className="font-mono-tech mt-1 text-[15px] font-semibold text-[var(--ink-primary)]">
                    {item.model}
                  </h3>
                  <p className="mt-2 text-[13px] leading-[1.5] text-[var(--ink-secondary)]">
                    {item.detail}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Multi-browser memory trend */}
        <section className="mx-auto max-w-[1280px] px-5 pb-14 md:px-8 md:pb-20">
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <MemoryAreaChart
                title="Sample 5-hour memory trend"
                samples={memorySeries}
                subtitle="Total resident memory versus idle tabs eligible for suspension"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 lg:col-span-5">
              <div className="rounded-[var(--radius-lg)] bg-[var(--bg-ink)] p-5 text-[var(--ink-inverse)]">
                <Monitor className="h-5 w-5 text-[#9cc6bc]" strokeWidth={1.7} />
                <h3 className="mt-2 text-[16px] font-semibold text-white">Tauri 2.0 + React 19</h3>
                <p className="mt-1 text-[13px] leading-[1.5] text-[#cbd0ce]">
                  Lightweight desktop shell communicating with Rust through typed serde IPC commands.
                </p>
              </div>
              <div className="rounded-[var(--radius-lg)] bg-[var(--bg-ink)] p-5 text-[var(--ink-inverse)]">
                <Database className="h-5 w-5 text-[#ec8a70]" strokeWidth={1.7} />
                <h3 className="mt-2 text-[16px] font-semibold text-white">SQLite + Elasticsearch</h3>
                <p className="mt-1 text-[13px] leading-[1.5] text-[#cbd0ce]">
                  Snapshots, rules, and 768-d vectors stay local in SQLite; optional Docker Elasticsearch accelerates multi-field search.
                </p>
              </div>
              <div className="rounded-[var(--radius-lg)] bg-[var(--bg-ink)] p-5 text-[var(--ink-inverse)]">
                <Link2 className="h-5 w-5 text-[#9cc6bc]" strokeWidth={1.7} />
                <h3 className="mt-2 text-[16px] font-semibold text-white">Companion Bridge</h3>
                <p className="mt-1 text-[13px] leading-[1.5] text-[#cbd0ce]">
                  Token-auth WebSocket on 127.0.0.1:47821 pairs Chromium MV3 and Firefox extensions for live tab switching and discard.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Internals guides */}
        <section id="guides" className="border-t border-[var(--line)] bg-[var(--bg-surface)]">
          <div className="mx-auto max-w-[1280px] px-5 py-14 md:px-8 md:py-20">
            <h2 className="text-[28px] font-semibold tracking-[-0.03em] md:text-[34px]">
              Internals documentation
            </h2>
            <p className="mt-2 max-w-[60ch] text-[15px] text-[var(--ink-secondary)]">
              Seven concise notes in <code className="font-mono-tech text-[13px]">docs/architecture/</code> explain how every subsystem works under the hood.
            </p>
            <div className="mt-7 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {LEARNING_GUIDES.map((g) => (
                <a
                  key={g.file}
                  href={`${REPO_URL}/blob/main/docs/architecture/${g.file}`}
                  target="_blank"
                  rel="noreferrer"
                  className="group rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-canvas)] p-5 no-underline transition hover:border-[var(--accent-pine)]"
                >
                  <div className="flex items-center justify-between text-[12px] text-[var(--ink-muted)]">
                    <span className="inline-flex items-center gap-1.5 font-mono-tech">
                      <BookOpen className="h-3.5 w-3.5" strokeWidth={1.7} />
                      {g.file}
                    </span>
                    <ArrowUpRight className="h-4 w-4 text-[var(--ink-muted)] transition group-hover:text-[var(--accent-pine)]" strokeWidth={1.7} />
                  </div>
                  <h3 className="mt-3 text-[16px] font-semibold text-[var(--ink-primary)]">{g.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-[1.5] text-[var(--ink-secondary)]">{g.summary}</p>
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* Quickstart */}
        <section className="mx-auto max-w-[1280px] px-5 py-14 md:px-8 md:py-20">
          <div className="grid grid-cols-1 gap-8 rounded-[var(--radius-xl)] border border-[var(--line)] bg-[var(--bg-surface)] p-6 md:p-8 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <div className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--ink-muted)]">
                <Terminal className="h-4 w-4" strokeWidth={1.7} />
                <span>Quickstart</span>
              </div>
              <h2 className="mt-2 text-[26px] font-semibold tracking-[-0.03em] md:text-[30px]">
                Run from source in minutes
              </h2>
              <p className="mt-2 text-[14px] leading-[1.6] text-[var(--ink-secondary)]">
                Runs offline immediately with fuzzy BM25 and sample tabs. Add <code className="font-mono-tech text-[12px]">GEMINI_API_KEY</code> in <code className="font-mono-tech text-[12px]">.env</code> for Gemini Decisions and Embedding 2, or connect agents via <code className="font-mono-tech text-[12px]">tabline-mcp</code> and <code className="font-mono-tech text-[12px]">skills/tabline</code>.
              </p>
              <div className="mt-5 flex flex-wrap gap-4 text-[13px] text-[var(--ink-secondary)]">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-[var(--accent-pine)]" strokeWidth={1.7} />
                  Local SQLite
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Code2 className="h-4 w-4 text-[var(--accent-pine)]" strokeWidth={1.7} />
                  MIT license
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="h-4 w-4 text-[var(--accent-pine)]" strokeWidth={1.7} />
                  Rust + Tauri 2.0
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Gauge className="h-4 w-4 text-[var(--accent-pine)]" strokeWidth={1.7} />
                  Zero telemetry
                </span>
              </div>
            </div>
            <div className="lg:col-span-6">
              <pre className="font-mono-tech m-0 overflow-x-auto rounded-[12px] bg-[var(--bg-ink)] p-5 text-[13px] leading-[1.7] text-[var(--ink-inverse)]">
{`git clone ${REPO_URL}.git
cd tabline
cp .env.example .env       # Add GEMINI_API_KEY (optional)
docker compose up -d       # Start Elasticsearch (optional)
pnpm install
pnpm tauri:dev             # Launch desktop app`}
              </pre>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[var(--line)] bg-[var(--bg-rail)]">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-5 py-6 text-[13px] text-[var(--ink-muted)] md:px-8">
          <span>tabline · MIT License · Dzaki Rafif Malik</span>
          <div className="flex items-center gap-5">
            <a href="./app.html" className="text-[var(--ink-secondary)] no-underline hover:text-[var(--ink-primary)]">
              Interactive demo
            </a>
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="text-[var(--ink-secondary)] no-underline hover:text-[var(--ink-primary)]">
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
