import { BookmarkPlus } from 'lucide-react';
import { formatBrowserName, formatMemory, formatMemoryInline } from '../../lib/format';
import type { BrowserKind, BrowserProcessSummary, TabFilter } from '../../types/domain';
import { BrowserIcon } from '../ui/BrowserIcon';

interface LedgerStripProps {
  title: string;
  subtitle: string;
  filter: TabFilter;
  onSelectFilter: (filter: TabFilter) => void;
  browsers: BrowserProcessSummary[];
  totalMemoryMb: number;
  filteredMemoryMb: number;
  openTabs: number;
  filteredTabs: number;
  duplicateCount: number;
  idleCount: number;
  estSavingsMb: number;
  cpuPct: number;
  onQuickSnapshot: () => void;
  showBrowserBar?: boolean;
}

const BROWSER_COLORS: Record<string, string> = {
  chrome: 'var(--browser-chrome)',
  brave: 'var(--browser-brave)',
  firefox: 'var(--browser-firefox)',
  chromium: 'var(--browser-chromium)',
};

export function LedgerStrip({
  title,
  subtitle,
  filter,
  onSelectFilter,
  browsers,
  totalMemoryMb,
  filteredMemoryMb,
  openTabs,
  filteredTabs,
  duplicateCount,
  idleCount,
  estSavingsMb,
  cpuPct,
  onQuickSnapshot,
  showBrowserBar = true,
}: LedgerStripProps) {
  const isFiltered = filter !== 'all';
  const mem = formatMemory(isFiltered ? filteredMemoryMb : totalMemoryMb);
  const save = formatMemory(estSavingsMb);
  const browserTotal = Math.max(
    browsers.reduce((acc, b) => acc + b.memoryMb, 0),
    1
  );

  return (
    <section className="border-b border-[var(--line)] bg-[var(--bg-surface)]">
      <div className="mx-auto max-w-[1280px] px-4 py-5 md:px-8 md:py-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-[240px] flex-1">
            <h1 className="text-[24px] font-semibold tracking-[-0.03em] text-[var(--ink-primary)] md:text-[28px]">
              {title}
            </h1>
            <p className="mt-1 max-w-[64ch] text-[14px] text-[var(--ink-muted)]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onQuickSnapshot}
            className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-[10px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-[13px] font-medium text-[var(--ink-primary)] transition hover:border-[var(--bg-ink)] hover:bg-[var(--bg-canvas)]"
          >
            <BookmarkPlus className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
            <span>Save snapshot</span>
          </button>
        </div>

        {/* Hairline ledger metrics row */}
        <div className="mt-5 grid grid-cols-2 gap-y-4 border-t border-[var(--line)] pt-5 sm:grid-cols-3 lg:grid-cols-5 lg:divide-x lg:divide-[var(--line)]">
          <LedgerCell
            label={isFiltered ? 'Filtered RAM' : 'RAM in use'}
            value={mem.value}
            unit={mem.unit}
            meta={`${cpuPct.toFixed(1)}% CPU`}
          />
          <LedgerCell
            label="Open tabs"
            value={String(filteredTabs)}
            unit={isFiltered ? `of ${openTabs}` : undefined}
            meta={`${browsers.length} active browsers`}
            className="lg:pl-6"
          />
          <LedgerCell
            label="Duplicates"
            value={String(duplicateCount)}
            meta="Canonical URL match"
            tone={duplicateCount > 0 ? 'alert' : 'neutral'}
            className="lg:pl-6"
          />
          <LedgerCell
            label="Idle queue"
            value={String(idleCount)}
            meta="45m+ inactive"
            className="lg:pl-6"
          />
          <LedgerCell
            label="Reclaimable"
            value={save.value}
            unit={save.unit}
            meta="Duplicates + idle"
            tone="pine"
            className="lg:pl-6"
          />
        </div>

        {/* Interactive proportional browser memory bar */}
        {showBrowserBar && browsers.length > 0 && (
          <div className="mt-5 border-t border-[var(--line)] pt-4">
            <div className="flex h-3 w-full overflow-hidden rounded-[6px] bg-[var(--bg-inset)]">
              {browsers.map((b) => {
                const widthPct = (b.memoryMb / browserTotal) * 100;
                const active = filter === b.browser;
                const dimmed =
                  (filter === 'chrome' ||
                    filter === 'brave' ||
                    filter === 'firefox' ||
                    filter === 'chromium') &&
                  !active;
                return (
                  <button
                    key={b.browser}
                    type="button"
                    onClick={() =>
                      onSelectFilter(active ? 'all' : (b.browser as TabFilter))
                    }
                    title={`Filter by ${b.label} (${formatMemoryInline(b.memoryMb)})`}
                    className="h-full cursor-pointer transition-opacity hover:opacity-90"
                    style={{
                      width: `${widthPct}%`,
                      backgroundColor: BROWSER_COLORS[b.browser] ?? 'var(--accent-slate)',
                      opacity: dimmed ? 0.25 : 1,
                    }}
                  />
                );
              })}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
              {browsers.map((b) => {
                const active = filter === b.browser;
                return (
                  <button
                    key={b.browser}
                    type="button"
                    onClick={() =>
                      onSelectFilter(active ? 'all' : (b.browser as TabFilter))
                    }
                    className={[
                      'inline-flex cursor-pointer items-center gap-2 rounded-[6px] px-1.5 py-0.5 transition',
                      active
                        ? 'bg-[var(--bg-inset)] font-medium text-[var(--ink-primary)]'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]',
                    ].join(' ')}
                  >
                    <BrowserIcon browser={b.browser as BrowserKind} size={15} />
                    <span>{formatBrowserName(b.browser as BrowserKind)}</span>
                    <span className="tabular-nums text-[var(--ink-muted)]">
                      {formatMemoryInline(b.memoryMb)}
                    </span>
                  </button>
                );
              })}
              {isFiltered && (
                <button
                  type="button"
                  onClick={() => onSelectFilter('all')}
                  className="ml-auto cursor-pointer text-[12px] font-medium text-[var(--accent-pine)] underline underline-offset-4"
                >
                  Clear filter
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function LedgerCell({
  label,
  value,
  unit,
  meta,
  tone = 'neutral',
  className = '',
}: {
  label: string;
  value: string;
  unit?: string;
  meta: string;
  tone?: 'neutral' | 'pine' | 'alert';
  className?: string;
}) {
  return (
    <div className={className}>
      <div className="text-[13px] font-medium text-[var(--ink-muted)]">{label}</div>
      <div className="tabular-nums mt-0.5 flex items-baseline gap-1.5 whitespace-nowrap">
        <span
          className={[
            'text-[26px] font-semibold leading-[1.15] tracking-[-0.03em] md:text-[30px]',
            tone === 'pine'
              ? 'text-[var(--accent-pine)]'
              : tone === 'alert'
              ? 'text-[var(--accent-vermilion)]'
              : 'text-[var(--ink-primary)]',
          ].join(' ')}
        >
          {value}
        </span>
        {unit && <span className="text-[14px] text-[var(--ink-secondary)]">{unit}</span>}
      </div>
      <div className="mt-0.5 text-[12px] text-[var(--ink-muted)]">{meta}</div>
    </div>
  );
}
