import { Check, Copy, Link2, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { formatBrowserName, formatMemoryInline } from '../lib/format';
import type { AppOverview, BrowserProfileInfo } from '../types/domain';
import { BrowserIcon } from '../components/ui/BrowserIcon';

interface BrowsersViewProps {
  overview: AppOverview;
  profiles: BrowserProfileInfo[];
  onRegenerateToken: () => void;
  onToggleDemo: () => void;
}

export function BrowsersView({
  overview,
  profiles,
  onRegenerateToken,
  onToggleDemo,
}: BrowsersViewProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyToken = async () => {
    try {
      await navigator.clipboard.writeText(overview.bridge.token);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 md:px-8">
      {/* Pairing bar */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-5 md:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--ink-muted)]">
              <Link2 className="h-4 w-4" strokeWidth={1.7} />
              <span>Loopback WebSocket bridge</span>
            </div>
            <h2 className="font-mono-tech mt-1 text-[18px] font-medium text-[var(--ink-primary)] md:text-[20px]">
              ws://127.0.0.1:{overview.bridge.port}
            </h2>
            <p className="mt-1 max-w-[66ch] text-[13px] text-[var(--ink-secondary)]">
              Load <code className="font-mono-tech rounded bg-[var(--bg-inset)] px-1.5 py-0.5 text-[12px]">extension/chromium</code> or{' '}
              <code className="font-mono-tech rounded bg-[var(--bg-inset)] px-1.5 py-0.5 text-[12px]">extension/firefox</code> and paste this token to sync tabs and apply live discard/group actions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <code className="font-mono-tech rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13px] font-medium text-[var(--ink-primary)]">
              {overview.bridge.token}
            </code>
            <button
              type="button"
              onClick={handleCopyToken}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--bg-ink)] px-3.5 py-2 text-[13px] font-medium text-white transition hover:bg-[var(--accent-pine)]"
            >
              {copied ? <Check className="h-4 w-4" strokeWidth={1.7} /> : <Copy className="h-4 w-4" strokeWidth={1.7} />}
              <span>{copied ? 'Copied' : 'Copy token'}</span>
            </button>
            <button
              type="button"
              onClick={onRegenerateToken}
              title="Rotate pairing token"
              className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-inset)]"
            >
              <RefreshCw className="h-4 w-4" strokeWidth={1.7} />
            </button>
            <button
              type="button"
              onClick={onToggleDemo}
              className="cursor-pointer rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13px] font-medium text-[var(--ink-primary)] hover:border-[var(--line-strong)]"
            >
              {overview.demoMode ? 'Switch to live' : 'Use sample data'}
            </button>
          </div>
        </div>
      </section>

      {/* Process trees */}
      <section className="mt-6 grid grid-cols-1 gap-5 lg:grid-cols-2">
        {overview.browsers.map((b) => (
          <article
            key={b.browser}
            className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)]">
                  <BrowserIcon browser={b.browser} size={22} />
                </div>
                <div>
                  <h3 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                    {b.label}
                  </h3>
                  <div className="tabular-nums mt-0.5 text-[12px] text-[var(--ink-muted)]">
                    {b.rootPid ? `Root PID ${b.rootPid}` : 'Not running'} · {b.profileCount} profiles · {b.openTabs} tabs
                  </div>
                </div>
              </div>
              <span
                className={[
                  'rounded-[6px] px-2.5 py-1 text-[12px] font-medium',
                  b.extensionConnected
                    ? 'bg-[var(--accent-pine-soft)] text-[var(--accent-pine)]'
                    : 'bg-[var(--bg-inset)] text-[var(--ink-secondary)]',
                ].join(' ')}
              >
                {b.extensionConnected ? 'Bridge linked' : 'Process only'}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 border-y border-[var(--line)] py-3.5 sm:grid-cols-4">
              <div>
                <div className="text-[12px] text-[var(--ink-muted)]">RSS RAM</div>
                <div className="tabular-nums text-[16px] font-semibold text-[var(--ink-primary)]">
                  {formatMemoryInline(b.memoryMb)}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--ink-muted)]">CPU</div>
                <div className="tabular-nums text-[16px] font-semibold text-[var(--ink-primary)]">
                  {b.cpuPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--ink-muted)]">Renderers</div>
                <div className="tabular-nums text-[16px] font-semibold text-[var(--ink-primary)]">
                  {b.rendererCount}
                </div>
              </div>
              <div>
                <div className="text-[12px] text-[var(--ink-muted)]">GPU / Util</div>
                <div className="tabular-nums text-[16px] font-semibold text-[var(--ink-primary)]">
                  {b.gpuCount} / {b.utilityCount}
                </div>
              </div>
            </div>

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="border-b border-[var(--line)] text-[12px] text-[var(--ink-muted)]">
                    <th className="py-2 pr-2 font-medium">PID</th>
                    <th className="py-2 pr-2 font-medium">Role</th>
                    <th className="hidden py-2 pr-2 font-medium sm:table-cell">Process</th>
                    <th className="py-2 text-right font-medium">RAM</th>
                    <th className="hidden py-2 pl-3 text-right font-medium sm:table-cell">CPU</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]/70">
                  {b.topProcesses.map((proc) => (
                    <tr key={proc.pid}>
                      <td className="font-mono-tech py-2 pr-2 text-[12px] text-[var(--ink-muted)]">
                        {proc.pid}
                      </td>
                      <td className="py-2 pr-2 text-[var(--ink-secondary)]">{proc.role}</td>
                      <td className="hidden max-w-[140px] truncate py-2 pr-2 text-[var(--ink-primary)] sm:table-cell">
                        {proc.name}
                      </td>
                      <td className="tabular-nums py-2 text-right font-medium text-[var(--ink-primary)]">
                        {formatMemoryInline(proc.memoryMb)}
                      </td>
                      <td className="tabular-nums hidden py-2 pl-3 text-right text-[var(--ink-muted)] sm:table-cell">
                        {proc.cpuPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        ))}
      </section>

      {/* Discovered local profiles */}
      <section className="mt-6 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-5 md:p-6">
        <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
          Profile directories
        </h3>
        <p className="mt-0.5 text-[13px] text-[var(--ink-muted)]">
          Read-only directory scan. No locked history or cookie files are opened.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {profiles.map((p) => (
            <div key={p.browser} className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-medium text-[var(--ink-primary)]">
                  {formatBrowserName(p.browser)}
                </span>
                <span className="tabular-nums text-[12px] text-[var(--ink-secondary)]">
                  {p.exists ? `${p.profileCount} profiles` : 'Not found'}
                </span>
              </div>
              <div className="font-mono-tech mt-1.5 truncate text-[11px] text-[var(--ink-muted)]" title={p.configDir}>
                {p.configDir}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
