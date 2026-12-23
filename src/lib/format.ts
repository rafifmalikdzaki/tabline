import type { BrowserKind, TabRecord } from '../types/domain';

export function formatMemory(mb: number): { value: string; unit: string } {
  if (mb >= 1024) {
    return { value: (mb / 1024).toFixed(1), unit: 'GB' };
  }
  return { value: String(Math.round(mb)), unit: 'MB' };
}

export function formatMemoryInline(mb: number): string {
  const { value, unit } = formatMemory(mb);
  return `${value} ${unit}`;
}

export function formatIdle(minutes: number): string {
  if (minutes < 1) return 'Now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return rem === 0 ? `${hours}h` : `${hours}h ${rem}m`;
}

export function formatBrowserName(browser: BrowserKind): string {
  switch (browser) {
    case 'chrome':
      return 'Chrome';
    case 'brave':
      return 'Brave';
    case 'chromium':
      return 'Chromium';
    case 'firefox':
      return 'Firefox';
    case 'edge':
      return 'Edge';
    case 'arc':
      return 'Arc';
    case 'zen':
      return 'Zen';
    default:
      return 'Other';
  }
}

export function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function filterTabs(
  tabs: TabRecord[],
  filter: string,
  idleThresholdMinutes: number,
  search = ''
): TabRecord[] {
  const q = search.trim().toLowerCase();
  return tabs.filter((tab) => {
    if (filter === 'chrome' || filter === 'brave' || filter === 'firefox' || filter === 'chromium') {
      if (tab.browser !== filter) return false;
    } else if (filter === 'duplicates') {
      if (!tab.duplicateOf) return false;
    } else if (filter === 'idle') {
      if (tab.discarded || tab.pinned || tab.idleMinutes < idleThresholdMinutes) return false;
    } else if (filter === 'heavy') {
      if (tab.discarded || tab.estMemoryMb < 160) return false;
    }
    if (!q) return true;
    return (
      tab.title.toLowerCase().includes(q) ||
      tab.domain.toLowerCase().includes(q) ||
      tab.url.toLowerCase().includes(q)
    );
  });
}
