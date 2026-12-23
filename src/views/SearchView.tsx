import { ArrowUpRight, CornerDownLeft, Database, ExternalLink, RefreshCw, Search, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BrowserIcon } from '../components/ui/BrowserIcon';
import { formatBrowserName, formatIdle, formatMemoryInline } from '../lib/format';
import type {
  BrowserKind,
  IntegrationStatus,
  SearchEngineMode,
  SearchResponse,
} from '../types/domain';

interface SearchViewProps {
  query: string;
  mode: SearchEngineMode;
  response: SearchResponse | null;
  integrations: IntegrationStatus | null;
  busy: boolean;
  onSearch: (query: string, mode?: SearchEngineMode) => void;
  onModeChange: (mode: SearchEngineMode) => void;
  onIndex: () => void;
  onFocusExisting: (tabId: string, browser: BrowserKind) => void;
  onOpenNew: (url: string, browser: BrowserKind) => void;
}

const MODES: Array<{ id: SearchEngineMode; label: string; hint: string }> = [
  { id: 'hybrid', label: 'Hybrid (RRF)', hint: 'Combines Elasticsearch / fuzzy BM25 + Gemini Embedding 2 vectors' },
  { id: 'elastic', label: 'Elasticsearch', hint: 'Fuzzy multi-field keyword search (fuzziness: AUTO)' },
  { id: 'vector', label: 'Gemini vectors', hint: 'Semantic 768-d cosine similarity (gemini-embedding-2)' },
  { id: 'local', label: 'Fuzzy BM25', hint: 'Typo-tolerant offline search (Levenshtein + IDF)' },
];

export function SearchView({
  query,
  mode,
  response,
  integrations,
  busy,
  onSearch,
  onModeChange,
  onIndex,
  onFocusExisting,
  onOpenNew,
}: SearchViewProps) {
  const [draft, setDraft] = useState(query);

  useEffect(() => {
    setDraft(query);
  }, [query]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (draft !== query) onSearch(draft, mode);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [draft, mode, onSearch, query]);

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 md:px-8">
      {/* Integration status + search box */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span
              className={[
                'inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 font-medium',
                integrations?.elasticsearchReachable
                  ? 'bg-[var(--accent-pine-soft)] text-[var(--accent-pine)]'
                  : 'bg-[var(--bg-inset)] text-[var(--ink-secondary)]',
              ].join(' ')}
            >
              <Database className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>
                {integrations?.elasticsearchReachable
                  ? 'Elasticsearch online'
                  : 'Elasticsearch offline (BM25 active)'}
              </span>
            </span>

            <span
              className={[
                'inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1 font-medium',
                integrations?.geminiConfigured
                  ? 'bg-[var(--accent-pine-soft)] text-[var(--accent-pine)]'
                  : 'bg-[var(--bg-inset)] text-[var(--ink-secondary)]',
              ].join(' ')}
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>
                {integrations?.geminiConfigured
                  ? `Gemini ready · ${integrations.cachedEmbeddings} vectors`
                  : 'Gemini key in .env (desktop mode)'}
              </span>
            </span>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onIndex}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-primary)] transition hover:border-[var(--accent-pine)] hover:text-[var(--accent-pine)] disabled:opacity-50"
          >
            <RefreshCw className={['h-3.5 w-3.5', busy ? 'animate-spin' : ''].join(' ')} strokeWidth={1.7} />
            <span>{busy ? 'Indexing...' : 'Index tabs'}</span>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearch(draft, mode);
          }}
          className="relative mt-4"
        >
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--ink-muted)]"
            strokeWidth={1.7}
          />
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Search any open tab by meaning, title, domain, or URL (e.g. sqlite concurrency, rust async, pricing)"
            className="w-full rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-canvas)] py-3.5 pl-12 pr-28 text-[15px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:border-[var(--accent-pine)]"
          />
          <button
            type="submit"
            className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer rounded-[8px] bg-[var(--bg-ink)] px-3.5 py-2 text-[13px] font-medium text-white transition hover:bg-[var(--accent-pine)]"
          >
            Search
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="no-scrollbar flex items-center gap-1.5">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                title={m.hint}
                onClick={() => onModeChange(m.id)}
                className={[
                  'shrink-0 cursor-pointer rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-colors',
                  mode === m.id
                    ? 'border-[var(--bg-ink)] bg-[var(--bg-ink)] text-white'
                    : 'border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-[var(--line-strong)]',
                ].join(' ')}
              >
                {m.label}
              </button>
            ))}
          </div>

          {response && (
            <div className="tabular-nums text-[12px] text-[var(--ink-muted)]">
              {response.hits.length} results via{' '}
              <span className="font-mono-tech text-[var(--ink-primary)]">{response.engineUsed}</span>{' '}
              ({response.tookMs.toFixed(2)} ms)
            </div>
          )}
        </div>

        {response?.note && (
          <p className="mt-3 rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[12px] text-[var(--ink-secondary)]">
            {response.note}
          </p>
        )}
      </section>

      {/* Search results with Open existing / Open new */}
      <section className="mt-5 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)]">
        <div className="border-b border-[var(--line)] px-5 py-3 text-[12px] font-medium text-[var(--ink-muted)]">
          Click <strong className="text-[var(--ink-primary)]">Open existing</strong> to jump right to the open browser tab, or{' '}
          <strong className="text-[var(--ink-primary)]">Open new</strong> to launch a fresh copy.
        </div>

        {response && response.hits.length > 0 ? (
          <ul className="divide-y divide-[var(--line)]">
            {response.hits.map((hit) => {
              const t = hit.tab;
              return (
                <li
                  key={t.id}
                  className="flex flex-col justify-between gap-3 px-5 py-4 transition-colors hover:bg-[var(--bg-canvas)]/60 md:flex-row md:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)]">
                      <BrowserIcon browser={t.browser} size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-[14px] font-semibold text-[var(--ink-primary)]">
                          {t.title}
                        </span>
                        {t.discarded && (
                          <span className="rounded-[5px] bg-[var(--bg-inset)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                            suspended
                          </span>
                        )}
                        {t.duplicateOf && (
                          <span className="rounded-[5px] bg-[var(--accent-vermilion-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-vermilion)]">
                            duplicate
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-[var(--ink-muted)]">
                        <span>{formatBrowserName(t.browser)}</span>
                        <span>·</span>
                        <span className="font-mono-tech">{t.domain}</span>
                        <span>·</span>
                        <span className="tabular-nums">{formatMemoryInline(t.estMemoryMb)}</span>
                        <span>·</span>
                        <span className="tabular-nums">idle {formatIdle(t.idleMinutes)}</span>
                      </div>
                      {hit.matchReasons.length > 0 && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {hit.matchReasons.map((reason) => (
                            <span
                              key={reason}
                              className="font-mono-tech rounded-[5px] bg-[var(--accent-pine-soft)] px-2 py-0.5 text-[11px] text-[var(--accent-pine)]"
                            >
                              {reason}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2 pl-11 md:pl-0">
                    <button
                      type="button"
                      onClick={() => onFocusExisting(t.id, t.browser)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--bg-ink)] px-3 py-2 text-[12px] font-medium text-white transition hover:bg-[var(--accent-pine)]"
                    >
                      <CornerDownLeft className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Open existing</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenNew(t.url, t.browser)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[12px] font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-inset)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.7} />
                      <span>Open new</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="px-6 py-12 text-center text-[14px] text-[var(--ink-muted)]">
            No matching tabs found for <strong className="text-[var(--ink-primary)]">{query}</strong>.
            <div className="mt-2">
              <button
                type="button"
                onClick={() => onSearch('', mode)}
                className="inline-flex cursor-pointer items-center gap-1 text-[13px] font-medium text-[var(--accent-pine)] hover:underline"
              >
                <span>Show all tabs</span>
                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
