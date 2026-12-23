import type { BrowserKind, TabFilter } from '../../types/domain';
import { BrowserIcon } from '../ui/BrowserIcon';

interface FilterPillBarProps {
  activeFilter: TabFilter;
  onSelectFilter: (filter: TabFilter) => void;
  counts: Record<TabFilter, number>;
}

const FILTER_OPTIONS: Array<{ id: TabFilter; label: string; browser?: BrowserKind }> = [
  { id: 'all', label: 'All' },
  { id: 'chrome', label: 'Chrome', browser: 'chrome' },
  { id: 'brave', label: 'Brave', browser: 'brave' },
  { id: 'firefox', label: 'Firefox', browser: 'firefox' },
  { id: 'chromium', label: 'Chromium', browser: 'chromium' },
  { id: 'duplicates', label: 'Duplicates' },
  { id: 'idle', label: 'Idle' },
  { id: 'heavy', label: 'Heavy' },
];

export function FilterPillBar({
  activeFilter,
  onSelectFilter,
  counts,
}: FilterPillBarProps) {
  return (
    <div className="no-scrollbar flex items-center gap-1.5 py-1">
      {FILTER_OPTIONS.map((opt) => {
        const isActive = activeFilter === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onSelectFilter(opt.id)}
            className={[
              'inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-colors',
              isActive
                ? 'border-[var(--bg-ink)] bg-[var(--bg-ink)] text-white'
                : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:border-[var(--line-strong)] hover:text-[var(--ink-primary)]',
            ].join(' ')}
          >
            {opt.browser && <BrowserIcon browser={opt.browser} size={14} />}
            <span>{opt.label}</span>
            <span
              className={[
                'tabular-nums text-[12px]',
                isActive ? 'text-white/75' : 'text-[var(--ink-muted)]',
              ].join(' ')}
            >
              {counts[opt.id] ?? 0}
            </span>
          </button>
        );
      })}
    </div>
  );
}
