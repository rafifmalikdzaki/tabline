import { CornerDownLeft, ExternalLink, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BrowserIcon } from '../ui/BrowserIcon';
import { fuzzySearchTabs } from '../../lib/fuzzy';
import { formatBrowserName, formatMemoryInline } from '../../lib/format';
import type { BrowserKind, TabRecord } from '../../types/domain';

interface CommandPaletteProps {
  open: boolean;
  tabs: TabRecord[];
  onClose: () => void;
  onFocusExisting: (tabId: string, browser: BrowserKind) => void;
  onOpenNew: (url: string, browser: BrowserKind) => void;
  onOpenFullSearch: (query: string) => void;
}

export function CommandPalette({
  open,
  tabs,
  onClose,
  onFocusExisting,
  onOpenNew,
  onOpenFullSearch,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setCursor(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      setQuery('');
    }
  }, [open]);

  const matches = useMemo(() => {
    const q = query.trim();
    if (!q) return tabs.slice(0, 10);
    return fuzzySearchTabs(tabs, q, 10).map((h) => h.tab);
  }, [query, tabs]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, Math.max(matches.length - 1, 0)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === 'Enter' && matches[cursor]) {
      e.preventDefault();
      const target = matches[cursor];
      if (e.shiftKey) onOpenNew(target.url, target.browser);
      else onFocusExisting(target.id, target.browser);
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quick tab switcher"
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#17201e]/40 px-4 pt-[12vh] backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-[640px] overflow-hidden rounded-[var(--radius-xl)] border border-[var(--line-strong)] bg-[var(--bg-surface)] shadow-2xl"
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-[var(--line)] px-4 py-3.5">
          <Search className="h-5 w-5 shrink-0 text-[var(--ink-muted)]" strokeWidth={1.7} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            placeholder="Jump to open tab or search..."
            className="w-full border-0 bg-transparent text-[15px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick switcher"
            className="cursor-pointer rounded-[6px] p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-inset)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>

        <ul className="max-h-[380px] divide-y divide-[var(--line)]/60 overflow-y-auto">
          {matches.map((t, idx) => {
            const active = idx === cursor;
            return (
              <li
                key={t.id}
                onMouseEnter={() => setCursor(idx)}
                className={[
                  'flex items-center justify-between gap-3 px-4 py-2.5',
                  active ? 'bg-[var(--accent-pine-soft)]/70' : 'bg-[var(--bg-surface)]',
                ].join(' ')}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <BrowserIcon browser={t.browser} size={18} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium text-[var(--ink-primary)]">
                      {t.title}
                    </div>
                    <div className="truncate text-[11px] text-[var(--ink-muted)]">
                      {formatBrowserName(t.browser)} · {t.domain} · {formatMemoryInline(t.estMemoryMb)}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onFocusExisting(t.id, t.browser);
                      onClose();
                    }}
                    title="Focus existing tab (Enter)"
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[6px] bg-[var(--bg-ink)] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[var(--accent-pine)]"
                  >
                    <CornerDownLeft className="h-3 w-3" strokeWidth={1.8} />
                    <span>Switch</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenNew(t.url, t.browser);
                      onClose();
                    }}
                    title="Open in new tab (Shift+Enter)"
                    className="inline-flex cursor-pointer items-center justify-center rounded-[6px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-inset)]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.7} />
                  </button>
                </div>
              </li>
            );
          })}
          {matches.length === 0 && (
            <li className="px-4 py-8 text-center text-[13px] text-[var(--ink-muted)]">
              No quick matches for "{query}".
            </li>
          )}
        </ul>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-rail)] px-4 py-2.5 text-[11px] text-[var(--ink-muted)]">
          <span>Enter: switch existing · Shift+Enter: open new · Esc: close</span>
          <button
            type="button"
            onClick={() => {
              onOpenFullSearch(query);
              onClose();
            }}
            className="cursor-pointer font-medium text-[var(--accent-pine)] hover:underline"
          >
            Deep search (ES + vectors)
          </button>
        </div>
      </div>
    </div>
  );
}
