import { Archive, Download, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { BrowserIcon } from '../components/ui/BrowserIcon';
import { formatBrowserName, formatMemoryInline, formatRelativeDate } from '../lib/format';
import type { SnapshotRecord } from '../types/domain';

interface SnapshotsViewProps {
  snapshots: SnapshotRecord[];
  onSaveSnapshot: (name: string) => void;
  onDeleteSnapshot: (id: string) => void;
}

function downloadJson(snapshot: SnapshotRecord) {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${snapshot.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'snapshot'}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function SnapshotsView({
  snapshots,
  onSaveSnapshot,
  onDeleteSnapshot,
}: SnapshotsViewProps) {
  const [name, setName] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const label =
      name.trim() ||
      `Session ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    onSaveSnapshot(label);
    setName('');
  };

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 md:px-8">
      <section className="flex flex-col justify-between gap-4 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-5 md:flex-row md:items-center md:p-6">
        <div>
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
            Session snapshots
          </h2>
          <p className="mt-0.5 text-[13px] text-[var(--ink-muted)]">
            Save open tabs to local SQLite before closing heavy windows. Export any archive as JSON.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Snapshot name"
            className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13px] sm:w-[220px]"
          />
          <button
            type="submit"
            className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] bg-[var(--bg-ink)] px-4 py-2 text-[13px] font-medium text-white transition hover:bg-[var(--accent-pine)]"
          >
            <Archive className="h-4 w-4" strokeWidth={1.7} />
            <span>Save snapshot</span>
          </button>
        </form>
      </section>

      <section className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2">
        {snapshots.map((snap) => (
          <article
            key={snap.id}
            className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                  {snap.name}
                </h3>
                <p className="mt-0.5 text-[12px] text-[var(--ink-muted)]">
                  {formatRelativeDate(snap.createdAt)} · {snap.tabCount} tabs · {snap.browserCount} browsers
                </p>
              </div>
              <span className="tabular-nums rounded-[6px] bg-[var(--accent-pine-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--accent-pine)]">
                {formatMemoryInline(snap.estMemorySavedMb)}
              </span>
            </div>

            <ul className="mt-4 divide-y divide-[var(--line)]/70 border-y border-[var(--line)]">
              {snap.tabs.slice(0, 5).map((tab) => (
                <li key={tab.id} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                  <span className="truncate text-[var(--ink-primary)]">{tab.title}</span>
                  <span className="inline-flex shrink-0 items-center gap-1.5 text-[12px] text-[var(--ink-muted)]">
                    <BrowserIcon browser={tab.browser} size={13} />
                    <span>{formatBrowserName(tab.browser)}</span>
                  </span>
                </li>
              ))}
            </ul>
            {snap.tabs.length > 5 && (
              <div className="mt-2 text-[12px] text-[var(--ink-muted)]">
                +{snap.tabs.length - 5} more tabs stored in archive
              </div>
            )}

            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={() => downloadJson(snap)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-primary)] hover:border-[var(--line-strong)]"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Export JSON</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteSnapshot(snap.id)}
                className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-muted)] hover:bg-[var(--accent-vermilion-soft)] hover:text-[var(--accent-vermilion)]"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>Delete</span>
              </button>
            </div>
          </article>
        ))}

        {snapshots.length === 0 && (
          <div className="col-span-full rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-10 text-center text-[14px] text-[var(--ink-muted)]">
            No snapshots saved yet. Archive open tabs before closing heavy windows.
          </div>
        )}
      </section>
    </div>
  );
}
