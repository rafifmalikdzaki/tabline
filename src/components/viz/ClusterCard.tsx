import { formatBrowserName, formatMemoryInline } from '../../lib/format';
import type { TabCluster } from '../../types/domain';
import { BrowserIcon } from '../ui/BrowserIcon';

interface ClusterCardProps {
  cluster: TabCluster;
  maxMemoryMb?: number;
  selected?: boolean;
  onGroup: (cluster: TabCluster) => void;
  onSuspendIdle: (cluster: TabCluster) => void;
  onInspect: (cluster: TabCluster) => void;
}

export function ClusterCard({
  cluster,
  maxMemoryMb,
  selected = false,
  onGroup,
  onSuspendIdle,
  onInspect,
}: ClusterCardProps) {
  const idleIds = cluster.tabs
    .filter((t) => !t.discarded && !t.pinned && t.idleMinutes >= 45)
    .map((t) => t.id);
  const ratio = maxMemoryMb && maxMemoryMb > 0 ? Math.max(8, Math.min(100, (cluster.estMemoryMb / maxMemoryMb) * 100)) : 50;

  return (
    <article
      className={[
        'flex h-full flex-col justify-between rounded-[var(--radius-lg)] border bg-[var(--bg-surface)] p-4 transition-colors',
        selected
          ? 'border-[var(--accent-pine)] ring-1 ring-[var(--accent-pine)]/25'
          : 'border-[var(--line)] hover:border-[var(--line-strong)]',
      ].join(' ')}
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => onInspect(cluster)}
              className="cursor-pointer truncate text-left text-[15px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)] hover:text-[var(--accent-pine)]"
            >
              {cluster.name}
            </button>
            <div className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
              {cluster.tabs.length} tabs · {cluster.source}
            </div>
          </div>
          <span className="tabular-nums shrink-0 text-[15px] font-semibold text-[var(--ink-primary)]">
            {formatMemoryInline(cluster.estMemoryMb)}
          </span>
        </div>

        {/* Relative memory bar */}
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-inset)]">
          <div
            className="h-full bg-[var(--accent-pine)] transition-all duration-300"
            style={{ width: `${ratio}%` }}
          />
        </div>

        <p className="mt-2.5 line-clamp-2 break-words text-[13px] leading-[1.45] text-[var(--ink-secondary)]">
          {cluster.reason}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[12px]">
          {cluster.browsers.map((browser) => (
            <span
              key={browser}
              className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[var(--ink-secondary)]"
            >
              <BrowserIcon browser={browser} size={13} />
              <span>{formatBrowserName(browser)}</span>
            </span>
          ))}
          {cluster.duplicateCount > 0 && (
            <span className="tabular-nums rounded-[6px] bg-[var(--accent-vermilion-soft)] px-2 py-0.5 font-medium text-[var(--accent-vermilion)]">
              {cluster.duplicateCount} dup
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
        <button
          type="button"
          onClick={() => onGroup(cluster)}
          className="cursor-pointer rounded-[8px] bg-[var(--bg-ink)] px-3 py-1.5 text-[12px] font-medium text-white transition hover:bg-[var(--accent-pine)]"
        >
          Group tabs
        </button>
        {idleIds.length > 0 && (
          <button
            type="button"
            onClick={() => onSuspendIdle(cluster)}
            className="cursor-pointer rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-primary)] transition hover:border-[var(--accent-vermilion)] hover:text-[var(--accent-vermilion)]"
          >
            Suspend {idleIds.length} idle
          </button>
        )}
        <button
          type="button"
          onClick={() => onInspect(cluster)}
          className="ml-auto cursor-pointer text-[12px] font-medium text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
        >
          Inspect
        </button>
      </div>
    </article>
  );
}
