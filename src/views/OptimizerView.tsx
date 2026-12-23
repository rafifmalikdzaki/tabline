import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { ArrowUpDown, Copy, MoonStar, RotateCcw, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FilterPillBar } from '../components/shell/FilterPillBar';
import { BrowserIcon } from '../components/ui/BrowserIcon';
import { formatBrowserName, formatIdle, formatMemoryInline } from '../lib/format';
import type { TabFilter, TabRecord } from '../types/domain';

interface OptimizerViewProps {
  tabs: TabRecord[];
  filter: TabFilter;
  filterCounts: Record<TabFilter, number>;
  search: string;
  demoMode: boolean;
  onSelectFilter: (filter: TabFilter) => void;
  onSearchChange: (q: string) => void;
  onDiscard: (tabIds: string[]) => void;
  onClose: (tabIds: string[]) => void;
  onResetDemo: () => void;
}

const columnHelper = createColumnHelper<TabRecord>();

export function OptimizerView({
  tabs,
  filter,
  filterCounts,
  search,
  demoMode,
  onSelectFilter,
  onSearchChange,
  onDiscard,
  onClose,
  onResetDemo,
}: OptimizerViewProps) {
  const [sorting, setSorting] = useState<SortingState>([{ id: 'estMemoryMb', desc: true }]);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const duplicateIds = useMemo(() => tabs.filter((t) => t.duplicateOf !== null).map((t) => t.id), [tabs]);
  const idleIds = useMemo(
    () => tabs.filter((t) => !t.discarded && !t.pinned && t.idleMinutes >= 45).map((t) => t.id),
    [tabs]
  );

  const columns = useMemo(
    () => [
      columnHelper.display({
        id: 'select',
        header: () => (
          <input
            type="checkbox"
            aria-label="Select all visible tabs"
            checked={tabs.length > 0 && selected.size === tabs.length}
            onChange={(e) => {
              if (e.target.checked) setSelected(new Set(tabs.map((t) => t.id)));
              else setSelected(new Set());
            }}
          />
        ),
        cell: ({ row }) => {
          const id = row.original.id;
          return (
            <input
              type="checkbox"
              aria-label={`Select ${row.original.title}`}
              checked={selected.has(id)}
              onChange={(e) => {
                const next = new Set(selected);
                if (e.target.checked) next.add(id);
                else next.delete(id);
                setSelected(next);
              }}
            />
          );
        },
      }),
      columnHelper.accessor('title', {
        header: 'Tab',
        cell: ({ row }) => {
          const t = row.original;
          return (
            <div className="min-w-0 max-w-[440px]">
              <div className="truncate font-medium text-[var(--ink-primary)]">{t.title}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--ink-muted)]">
                <span className="font-mono-tech truncate">{t.domain}</span>
                {t.duplicateOf && (
                  <span className="rounded-[5px] bg-[var(--accent-vermilion-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-vermilion)]">
                    duplicate
                  </span>
                )}
                {t.discarded && (
                  <span className="rounded-[5px] bg-[var(--bg-inset)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--ink-secondary)]">
                    suspended
                  </span>
                )}
                {t.groupName && (
                  <span className="rounded-[5px] bg-[var(--accent-pine-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent-pine)]">
                    {t.groupName}
                  </span>
                )}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('browser', {
        header: 'Browser',
        cell: (info) => (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-[var(--ink-secondary)]">
            <BrowserIcon browser={info.getValue()} size={15} />
            <span>{formatBrowserName(info.getValue())}</span>
          </span>
        ),
      }),
      columnHelper.accessor('idleMinutes', {
        header: 'Idle',
        cell: (info) => (
          <span className="tabular-nums text-[var(--ink-secondary)]">{formatIdle(info.getValue())}</span>
        ),
      }),
      columnHelper.accessor('estMemoryMb', {
        header: 'Est. RAM',
        cell: ({ row }) => (
          <span
            className={[
              'tabular-nums font-medium',
              row.original.discarded ? 'text-[var(--ink-muted)] line-through' : 'text-[var(--ink-primary)]',
            ].join(' ')}
          >
            {formatMemoryInline(row.original.estMemoryMb)}
          </span>
        ),
      }),
    ],
    [selected, tabs]
  );

  const table = useReactTable({
    data: tabs,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const selectedList = Array.from(selected);
  const clearAndRun = (fn: (ids: string[]) => void, ids: string[]) => {
    fn(ids);
    setSelected(new Set());
  };

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 md:px-8">
      <div className="mb-4">
        <FilterPillBar
          activeFilter={filter}
          onSelectFilter={onSelectFilter}
          counts={filterCounts}
        />
      </div>

      <section className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="relative flex-1 lg:max-w-[360px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]"
              strokeWidth={1.7}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Filter by title, domain, or URL"
              className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] py-2 pl-9 pr-3 text-[13px]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={duplicateIds.length === 0}
              onClick={() => clearAndRun(onClose, duplicateIds)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--accent-vermilion)] px-3.5 py-2 text-[12px] font-medium text-white transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Copy className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Close duplicates ({duplicateIds.length})</span>
            </button>
            <button
              type="button"
              disabled={idleIds.length === 0}
              onClick={() => clearAndRun(onDiscard, idleIds)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--bg-ink)] px-3.5 py-2 text-[12px] font-medium text-white transition hover:bg-[var(--accent-pine)] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <MoonStar className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>Suspend idle ({idleIds.length})</span>
            </button>
            {selectedList.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => clearAndRun(onDiscard, selectedList)}
                  className="cursor-pointer rounded-[8px] bg-[var(--accent-pine-soft)] px-3 py-2 text-[12px] font-medium text-[var(--accent-pine)]"
                >
                  Suspend selected ({selectedList.length})
                </button>
                <button
                  type="button"
                  onClick={() => clearAndRun(onClose, selectedList)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--line-strong)] px-3 py-2 text-[12px] font-medium text-[var(--ink-primary)]"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                  <span>Close</span>
                </button>
              </>
            )}
            {demoMode && (
              <button
                type="button"
                onClick={onResetDemo}
                title="Restore sample tabs"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:bg-[var(--bg-inset)]"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[660px] text-left text-[13px]">
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id} className="border-b border-[var(--line)] text-[12px] text-[var(--ink-muted)]">
                  {hg.headers.map((header) => (
                    <th key={header.id} className="py-2.5 pr-4 font-medium">
                      {header.isPlaceholder ? null : header.column.getCanSort() ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex cursor-pointer items-center gap-1 hover:text-[var(--ink-primary)]"
                        >
                          <span>{flexRender(header.column.columnDef.header, header.getContext())}</span>
                          <ArrowUpDown className="h-3 w-3" strokeWidth={1.7} />
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-[var(--line)]/70">
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="transition-colors hover:bg-[var(--bg-canvas)]/70">
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="py-3 pr-4">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {tabs.length === 0 && (
            <p className="py-10 text-center text-[14px] text-[var(--ink-muted)]">
              No tabs match the current filter or search query.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
