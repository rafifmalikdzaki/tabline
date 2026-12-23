import { Activity, Archive, Gauge, Layers, Monitor, Network, Radio, Search } from 'lucide-react';
import { formatMemoryInline } from '../../lib/format';
import type { AppView } from '../../types/domain';

interface AppShellProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  onOpenPalette: () => void;
  demoMode: boolean;
  onToggleDemo: () => void;
  totalMemoryMb: number;
  estSavingsMb: number;
  activeBrowsers: number;
  connectedClients: number;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: AppView; label: string; icon: typeof Activity }> = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'graph', label: 'Graph', icon: Network },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'browsers', label: 'Browsers', icon: Monitor },
  { id: 'groups', label: 'Groups', icon: Layers },
  { id: 'snapshots', label: 'Snapshots', icon: Archive },
  { id: 'optimizer', label: 'Optimizer', icon: Gauge },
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

export function AppShell({
  activeView,
  onSelectView,
  onOpenPalette,
  demoMode,
  onToggleDemo,
  totalMemoryMb,
  estSavingsMb,
  activeBrowsers,
  connectedClients,
  children,
}: AppShellProps) {
  const reclaimPct = totalMemoryMb > 0 ? Math.min(100, Math.round((estSavingsMb / totalMemoryMb) * 100)) : 0;

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)] lg:flex-row">
      {/* Desktop vertical architectural rail */}
      <aside className="hidden w-[236px] shrink-0 flex-col justify-between border-r border-[var(--line)] bg-[var(--bg-rail)] lg:sticky lg:top-0 lg:flex lg:h-screen">
        <div>
          <div className="flex items-center gap-2.5 border-b border-[var(--line)] px-5 py-4">
            <BrandMark />
            <span className="text-[17px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)]">
              tabline
            </span>
          </div>

          <div className="px-3 pt-3">
            <button
              type="button"
              onClick={onOpenPalette}
              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] text-[var(--ink-muted)] transition hover:border-[var(--line-strong)] hover:text-[var(--ink-primary)]"
            >
              <span className="inline-flex items-center gap-2">
                <Search className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Quick jump</span>
              </span>
              <kbd className="font-mono-tech rounded bg-[var(--bg-inset)] px-1.5 py-0.5 text-[11px] text-[var(--ink-secondary)]">
                ⌘K
              </kbd>
            </button>
          </div>

          <nav aria-label="Workspace navigation" className="flex flex-col gap-1 px-3 py-3">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const isActive = activeView === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectView(id)}
                  className={[
                    'relative flex w-full cursor-pointer items-center gap-3 rounded-[10px] px-3 py-2.5 text-left text-[14px] font-medium transition-colors',
                    isActive
                      ? 'bg-[var(--accent-pine-soft)] text-[var(--accent-pine)]'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-inset)] hover:text-[var(--ink-primary)]',
                  ].join(' ')}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-[var(--accent-pine)]"
                    />
                  )}
                  <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={1.7} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-[var(--line)] p-4">
          <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-3.5">
            <div className="flex items-baseline justify-between gap-2 text-[12px]">
              <span className="text-[var(--ink-muted)]">Memory pressure</span>
              <span className="tabular-nums font-medium text-[var(--ink-primary)]">
                {formatMemoryInline(totalMemoryMb)}
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--bg-inset)]">
              <div
                className="h-full bg-[var(--accent-pine)] transition-all duration-300"
                style={{ width: `${Math.max(12, 100 - reclaimPct)}%` }}
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-[12px] text-[var(--ink-muted)]">
              <span className="tabular-nums">{activeBrowsers} browsers</span>
              <span className="tabular-nums text-[var(--accent-vermilion)]">
                {formatMemoryInline(estSavingsMb)} idle
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleDemo}
            className="mt-3 flex w-full cursor-pointer items-center justify-between rounded-[10px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 py-2 text-[13px] font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-inset)]"
          >
            <span className="inline-flex items-center gap-2">
              <Radio
                className={[
                  'h-3.5 w-3.5',
                  demoMode ? 'text-[var(--accent-amber)]' : 'text-[var(--accent-pine)]',
                ].join(' ')}
                strokeWidth={1.8}
              />
              <span>{demoMode ? 'Sample data' : `Live (${connectedClients})`}</span>
            </span>
            <span className="text-[12px] text-[var(--ink-muted)]">Switch</span>
          </button>
        </div>
      </aside>

      {/* Tablet & mobile top header */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[var(--line)] bg-[var(--bg-rail)]/95 px-4 py-3 backdrop-blur lg:hidden md:px-6">
        <div className="flex items-center gap-2.5">
          <BrandMark />
          <span className="text-[17px] font-semibold tracking-[-0.025em]">tabline</span>
        </div>

        {/* Inline nav for tablet (md..lg) */}
        <nav aria-label="Tablet navigation" className="hidden items-center gap-1 md:flex">
          {NAV_ITEMS.map(({ id, label }) => {
            const isActive = activeView === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectView(id)}
                className={[
                  'cursor-pointer rounded-[8px] px-3 py-1.5 text-[13px] font-medium transition-colors',
                  isActive
                    ? 'bg-[var(--accent-pine-soft)] text-[var(--accent-pine)]'
                    : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-inset)]',
                ].join(' ')}
              >
                {label}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onToggleDemo}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink-primary)]"
        >
          <span
            className={[
              'h-2 w-2 rounded-full',
              demoMode ? 'bg-[var(--accent-amber)]' : 'bg-[var(--accent-pine)]',
            ].join(' ')}
          />
          <span>{demoMode ? 'Sample' : 'Live'}</span>
        </button>
      </header>

      {/* Main scrollable content column */}
      <div className="min-w-0 flex-1 pb-20 md:pb-8">{children}</div>

      {/* Mobile bottom navigation dock (<md) */}
      <nav
        aria-label="Mobile navigation"
        className="no-scrollbar fixed inset-x-0 bottom-0 z-40 flex items-center justify-between border-t border-[var(--line)] bg-[var(--bg-rail)]/95 px-1 pb-[max(env(safe-area-inset-bottom),4px)] pt-1 backdrop-blur md:hidden"
      >
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectView(id)}
              className={[
                'flex min-h-[48px] min-w-[54px] shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-[8px] px-1.5 text-[11px] font-medium transition-colors',
                isActive ? 'text-[var(--accent-pine)]' : 'text-[var(--ink-muted)]',
              ].join(' ')}
            >
              <Icon className="h-[18px] w-[18px]" strokeWidth={isActive ? 2 : 1.6} aria-hidden="true" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
