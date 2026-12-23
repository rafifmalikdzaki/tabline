import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BrowserIcon } from '../components/ui/BrowserIcon';
import { ClusterCard } from '../components/viz/ClusterCard';
import { formatBrowserName, formatMemoryInline } from '../lib/format';
import type {
  AppSettings,
  ClusterConfig,
  ClusterMethod,
  ClusterResult,
  DecisionInsight,
  GroupRule,
  TabCluster,
} from '../types/domain';

interface GroupsViewProps {
  result: ClusterResult | null;
  config: ClusterConfig;
  rules: GroupRule[];
  settings: AppSettings;
  decisions: Record<string, DecisionInsight>;
  busy: boolean;
  onRecluster: (partial: Partial<ClusterConfig>) => void;
  onRunDecisions: () => void;
  onGroupCluster: (cluster: TabCluster) => void;
  onSuspendClusterIdle: (cluster: TabCluster) => void;
  onUpsertRule: (rule: GroupRule) => void;
  onDeleteRule: (id: string) => void;
  onUpdateSettings: (settings: AppSettings) => void;
}

const METHODS: Array<{ id: ClusterMethod; label: string; hint: string }> = [
  { id: 'hybrid', label: 'Hybrid', hint: 'Rules first, then TF-IDF cosine' },
  { id: 'decisions', label: 'Decisions', hint: 'Gemini decision model (0 output tokens)' },
  { id: 'embeddings', label: 'Vectors', hint: 'Gemini 768-d embedding cosine clustering' },
  { id: 'tfidf', label: 'TF-IDF', hint: 'Statistical cosine similarity' },
  { id: 'domain', label: 'Domain', hint: 'Shared registrable eTLD+1' },
  { id: 'rules', label: 'Rules only', hint: 'Deterministic wildcard list' },
  { id: 'ai', label: 'AI labels', hint: 'Hybrid + optional local LLM' },
];

export function GroupsView({
  result,
  config,
  rules,
  settings,
  decisions,
  busy,
  onRecluster,
  onRunDecisions,
  onGroupCluster,
  onSuspendClusterIdle,
  onUpsertRule,
  onDeleteRule,
  onUpdateSettings,
}: GroupsViewProps) {
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [rulePattern, setRulePattern] = useState('');
  const [ruleTarget, setRuleTarget] = useState('');

  const selectedCluster =
    result?.clusters.find((c) => c.id === selectedClusterId) ?? result?.clusters[0] ?? null;

  const maxClusterMem = useMemo(
    () => Math.max(...(result?.clusters.map((c) => c.estMemoryMb) ?? [1]), 1),
    [result]
  );

  const handleAddRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleName.trim() || !rulePattern.trim() || !ruleTarget.trim()) return;
    onUpsertRule({
      id: `rule-${Date.now()}`,
      name: ruleName.trim(),
      pattern: rulePattern.trim(),
      targetGroup: ruleTarget.trim(),
      priority: 85,
      enabled: true,
    });
    setRuleName('');
    setRulePattern('');
    setRuleTarget('');
  };

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 md:px-8">
      {/* Control panel */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-5 md:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
              Clustering workbench
            </h2>
            <p className="mt-0.5 text-[13px] text-[var(--ink-muted)]">
              {result
                ? `Grouped ${result.groupedTabs} of ${result.totalTabs} tabs into ${result.clusters.length} clusters (${result.durationMs.toFixed(2)} ms).`
                : 'Running clustering engine...'}
            </p>
          </div>

          <div className="no-scrollbar flex items-center gap-1.5">
            {METHODS.map((m) => (
              <button
                key={m.id}
                type="button"
                title={m.hint}
                onClick={() => onRecluster({ method: m.id })}
                className={[
                  'shrink-0 cursor-pointer rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-colors',
                  config.method === m.id
                    ? 'border-[var(--bg-ink)] bg-[var(--bg-ink)] text-white'
                    : 'border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-secondary)] hover:border-[var(--line-strong)] hover:text-[var(--ink-primary)]',
                ].join(' ')}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 border-t border-[var(--line)] pt-5 md:grid-cols-2">
          <div>
            <div className="flex items-center justify-between text-[13px]">
              <label htmlFor="sim-slider" className="font-medium text-[var(--ink-primary)]">
                Cosine similarity threshold
              </label>
              <span className="font-mono-tech text-[13px] font-medium text-[var(--accent-pine)]">
                {config.similarityThreshold.toFixed(2)}
              </span>
            </div>
            <input
              id="sim-slider"
              type="range"
              min={0.12}
              max={0.65}
              step={0.02}
              value={config.similarityThreshold}
              onChange={(e) => onRecluster({ similarityThreshold: Number(e.target.value) })}
              className="tabline-slider mt-3 w-full"
            />
            <div className="mt-1.5 flex justify-between text-[12px] text-[var(--ink-muted)]">
              <span>Broader merges (0.12)</span>
              <span>Tighter topics (0.65)</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--bg-canvas)] px-4 py-3">
            <div className="min-w-0">
              <div className="text-[13px] font-medium text-[var(--ink-primary)]">
                Optional LLM labeler ({settings.ai.provider})
              </div>
              <div className="font-mono-tech truncate text-[12px] text-[var(--ink-muted)]">
                {settings.ai.baseUrl} · {settings.ai.model}
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onRunDecisions}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--accent-pine)] px-3 py-1.5 text-[12px] font-medium text-white transition hover:brightness-110 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" strokeWidth={1.7} />
              <span>{busy ? 'Scoring...' : 'Run Decisions triage'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  ai: { ...settings.ai, enabled: !settings.ai.enabled },
                })
              }
              className={[
                'cursor-pointer rounded-[8px] px-3 py-1.5 text-[12px] font-medium transition-colors',
                settings.ai.enabled
                  ? 'bg-[var(--bg-ink)] text-white'
                  : 'border border-[var(--line-strong)] bg-[var(--bg-surface)] text-[var(--ink-secondary)]',
              ].join(' ')}
            >
              {settings.ai.enabled ? 'LLM on' : 'LLM off'}
            </button>
          </div>
        </div>

        {result?.aiNote && (
          <p className="mt-3 rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] px-4 py-2.5 text-[13px] text-[var(--ink-secondary)]">
            {result.aiNote}
          </p>
        )}
      </section>

      {/* Split layout: clusters + explainability inspector */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:col-span-7">
          {result?.clusters.map((cluster) => (
            <ClusterCard
              key={cluster.id}
              cluster={cluster}
              maxMemoryMb={maxClusterMem}
              selected={selectedCluster?.id === cluster.id}
              onGroup={onGroupCluster}
              onSuspendIdle={onSuspendClusterIdle}
              onInspect={(c) => setSelectedClusterId(c.id)}
            />
          ))}
        </div>

        <aside className="flex flex-col gap-5 lg:col-span-5">
          {selectedCluster && (
            <section className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[12px] text-[var(--ink-muted)]">Explainability trace</div>
                  <h3 className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                    {selectedCluster.name}
                  </h3>
                </div>
                <span className="font-mono-tech rounded-[6px] bg-[var(--accent-pine-soft)] px-2.5 py-1 text-[12px] font-medium text-[var(--accent-pine)]">
                  {selectedCluster.source} · {selectedCluster.confidence.toFixed(2)}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {selectedCluster.topTerms.map((term) => (
                  <span
                    key={term}
                    className="font-mono-tech rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[12px] text-[var(--ink-secondary)]"
                  >
                    {term}
                  </span>
                ))}
              </div>

              {selectedCluster.samplePairs.length > 0 && (
                <div className="mt-4 border-t border-[var(--line)] pt-4">
                  <div className="mb-2 text-[12px] font-medium text-[var(--ink-muted)]">
                    Highest cosine pairs
                  </div>
                  <div className="flex flex-col gap-2">
                    {selectedCluster.samplePairs.slice(0, 4).map((pair) => (
                      <div
                        key={`${pair.tabAId}-${pair.tabBId}`}
                        className="rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2 text-[12px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-tech font-medium text-[var(--accent-pine)]">
                            cos {pair.score.toFixed(3)}
                          </span>
                          <span className="truncate text-[var(--ink-muted)]">
                            {pair.sharedTerms.join(', ')}
                          </span>
                        </div>
                        <div className="mt-1 truncate text-[var(--ink-primary)]">{pair.tabATitle}</div>
                        <div className="truncate text-[var(--ink-muted)]">{pair.tabBTitle}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-4 border-t border-[var(--line)] pt-4">
                <div className="mb-2 text-[12px] font-medium text-[var(--ink-muted)]">
                  Members ({selectedCluster.tabs.length})
                </div>
                <ul className="max-h-[240px] divide-y divide-[var(--line)]/70 overflow-y-auto pr-1">
                  {selectedCluster.tabs.map((tab) => {
                    const insight = decisions[tab.id];
                    return (
                      <li key={tab.id} className="flex items-center justify-between gap-3 py-2 text-[12px]">
                        <div className="flex min-w-0 items-center gap-2">
                          <BrowserIcon browser={tab.browser} size={14} />
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[var(--ink-primary)]">{tab.title}</div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
                              <span>{formatBrowserName(tab.browser)} · {tab.domain}</span>
                              {insight && (
                                <span className="font-mono-tech rounded bg-[var(--accent-pine-soft)] px-1.5 py-0.5 text-[10px] text-[var(--accent-pine)]">
                                  {insight.category} · suspend {Math.round(insight.suspendProbability * 100)}%
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <span className="tabular-nums shrink-0 text-[var(--ink-secondary)]">
                          {formatMemoryInline(tab.estMemoryMb)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>
          )}

          {/* Priority rule editor */}
          <section className="rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-5">
            <h3 className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
              Priority rules
            </h3>
            <p className="mt-0.5 text-[13px] text-[var(--ink-muted)]">
              Pipe-separated wildcards evaluated before TF-IDF.
            </p>

            <ul className="mt-3 divide-y divide-[var(--line)] border-y border-[var(--line)]">
              {rules.map((rule) => (
                <li key={rule.id} className="flex items-center justify-between gap-2 py-2.5 text-[13px]">
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--ink-primary)]">
                      {rule.name}{' '}
                      <span className="text-[12px] font-normal text-[var(--ink-muted)]">
                        to {rule.targetGroup}
                      </span>
                    </div>
                    <div className="font-mono-tech truncate text-[11px] text-[var(--ink-muted)]">
                      {rule.pattern}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteRule(rule.id)}
                    title={`Delete rule ${rule.name}`}
                    className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--ink-muted)] hover:bg-[var(--accent-vermilion-soft)] hover:text-[var(--accent-vermilion)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                  </button>
                </li>
              ))}
            </ul>

            <form onSubmit={handleAddRule} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input
                type="text"
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="Rule name"
                className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px]"
              />
              <input
                type="text"
                value={rulePattern}
                onChange={(e) => setRulePattern(e.target.value)}
                placeholder="domain.com/*"
                className="font-mono-tech rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2 text-[12px]"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={ruleTarget}
                  onChange={(e) => setRuleTarget(e.target.value)}
                  placeholder="Group"
                  className="w-full min-w-0 rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px]"
                />
                <button
                  type="submit"
                  title="Add rule"
                  className="inline-flex h-[38px] w-[38px] shrink-0 cursor-pointer items-center justify-center rounded-[8px] bg-[var(--bg-ink)] text-white hover:bg-[var(--accent-pine)]"
                >
                  <Plus className="h-4 w-4" strokeWidth={1.8} />
                </button>
              </div>
            </form>
          </section>
        </aside>
      </div>
    </div>
  );
}
