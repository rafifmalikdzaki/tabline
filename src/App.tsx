import { X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { AppShell } from './components/shell/AppShell';
import { CommandPalette } from './components/shell/CommandPalette';
import { LedgerStrip } from './components/shell/LedgerStrip';
import { filterTabs, formatBrowserName } from './lib/format';
import { useAppStore } from './store/useAppStore';
import type { BrowserKind, TabCluster, TabFilter } from './types/domain';
import { BrowsersView } from './views/BrowsersView';
import { GraphView } from './views/GraphView';
import { GroupsView } from './views/GroupsView';
import { OptimizerView } from './views/OptimizerView';
import { OverviewView } from './views/OverviewView';
import { SearchView } from './views/SearchView';
import { SnapshotsView } from './views/SnapshotsView';

const VIEW_HEADERS = {
  overview: {
    title: 'Workspace overview',
    subtitle: 'Monitor browser process trees, spot duplicate tabs, and suspend idle memory.',
  },
  graph: {
    title: 'Knowledge graph',
    subtitle: 'Connect related tabs across browsers. Use Select, Box, or Lasso to create named groups or auto-group.',
  },
  search: {
    title: 'Search & open tabs',
    subtitle: 'Query open tabs with Elasticsearch, Gemini 768-d vectors, or hybrid RRF ranking.',
  },
  browsers: {
    title: 'Browsers & bridge',
    subtitle: 'Inspect running process hierarchies and pair Chromium or Firefox companion extensions.',
  },
  groups: {
    title: 'Automatic grouping',
    subtitle: 'Combine rules, TF-IDF, Gemini Decisions (0 output tokens), and embedding vectors.',
  },
  snapshots: {
    title: 'Saved snapshots',
    subtitle: 'Archive open sessions locally in SQLite before closing heavy windows.',
  },
  optimizer: {
    title: 'Memory optimizer',
    subtitle: 'Sort and triage tabs by RAM footprint, idle duration, and duplicate status.',
  },
};

export function App() {
  const {
    view,
    filter,
    search,
    paletteOpen,
    busy,
    notice,
    overview,
    tabs,
    profiles,
    rules,
    snapshots,
    clusterConfig,
    clusterResult,
    integrations,
    searchMode,
    searchQuery,
    searchResponse,
    decisions,
    setView,
    setFilter,
    setSearch,
    setPaletteOpen,
    setSearchMode,
    clearNotice,
    loadAll,
    recluster,
    runSearch,
    indexSearch,
    runDecisions,
    suggestGroupName,
    autoGroupGraph,
    ungroupTabs,
    focusTab,
    openTabNew,
    discardTabs,
    closeTabs,
    applyGroup,
    saveSnapshot,
    deleteSnapshot,
    upsertRule,
    deleteRule,
    updateSettings,
    regenerateToken,
    resetDemoTabs,
  } = useAppStore();

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(!useAppStore.getState().paletteOpen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setPaletteOpen]);

  const idleThreshold = overview?.settings.idleThresholdMinutes ?? 45;

  const filteredTabs = useMemo(
    () => filterTabs(tabs, filter, idleThreshold, view === 'optimizer' ? search : ''),
    [tabs, filter, idleThreshold, view, search]
  );

  const filterCounts = useMemo<Record<TabFilter, number>>(
    () => ({
      all: tabs.length,
      chrome: tabs.filter((t) => t.browser === 'chrome').length,
      brave: tabs.filter((t) => t.browser === 'brave').length,
      firefox: tabs.filter((t) => t.browser === 'firefox').length,
      chromium: tabs.filter((t) => t.browser === 'chromium').length,
      duplicates: tabs.filter((t) => t.duplicateOf !== null).length,
      idle: tabs.filter((t) => !t.discarded && !t.pinned && t.idleMinutes >= idleThreshold).length,
      heavy: tabs.filter((t) => !t.discarded && t.estMemoryMb >= 160).length,
    }),
    [tabs, idleThreshold]
  );

  const filteredMemoryMb = useMemo(
    () => filteredTabs.filter((t) => !t.discarded).reduce((a, t) => a + t.estMemoryMb, 0),
    [filteredTabs]
  );
  const filteredDuplicates = useMemo(
    () => filteredTabs.filter((t) => t.duplicateOf !== null).length,
    [filteredTabs]
  );
  const filteredIdle = useMemo(
    () => filteredTabs.filter((t) => !t.discarded && !t.pinned && t.idleMinutes >= idleThreshold).length,
    [filteredTabs, idleThreshold]
  );
  const filteredSavingsMb = useMemo(
    () =>
      filteredTabs
        .filter((t) => !t.discarded && (t.duplicateOf !== null || (!t.pinned && t.idleMinutes >= idleThreshold)))
        .reduce((a, t) => a + t.estMemoryMb, 0),
    [filteredTabs, idleThreshold]
  );

  const handleGroupCluster = (cluster: TabCluster) => {
    void applyGroup(cluster.name, cluster.tabIds);
  };

  const handleSuspendClusterIdle = (cluster: TabCluster) => {
    const ids = cluster.tabs
      .filter((t) => !t.discarded && !t.pinned && t.idleMinutes >= idleThreshold)
      .map((t) => t.id);
    if (ids.length > 0) void discardTabs(ids);
  };

  const handleToggleDemo = () => {
    if (!overview) return;
    void updateSettings({ ...overview.settings, demoMode: !overview.settings.demoMode });
  };

  const handleQuickSnapshot = () => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const scope = filter === 'all' ? '' : ` (${formatBrowserName(filter as BrowserKind)})`;
    void saveSnapshot(
      `Snapshot ${time}${scope}`,
      filter === 'all' ? undefined : filteredTabs.map((t) => t.id)
    );
  };

  const meta = VIEW_HEADERS[view];

  return (
    <AppShell
      activeView={view}
      onSelectView={setView}
      onOpenPalette={() => setPaletteOpen(true)}
      demoMode={overview?.demoMode ?? true}
      onToggleDemo={handleToggleDemo}
      totalMemoryMb={overview?.totalMemoryMb ?? 0}
      estSavingsMb={overview?.estSavingsMb ?? 0}
      activeBrowsers={overview?.activeBrowsers ?? 0}
      connectedClients={overview?.bridge.clients.length ?? 0}
    >
      {overview && (
        <>
          <LedgerStrip
            title={meta.title}
            subtitle={overview.demoMode ? `${meta.subtitle} Currently showing sample data.` : meta.subtitle}
            filter={filter}
            onSelectFilter={setFilter}
            browsers={overview.browsers}
            totalMemoryMb={overview.totalMemoryMb}
            filteredMemoryMb={filteredMemoryMb}
            openTabs={overview.openTabs}
            filteredTabs={filteredTabs.length}
            duplicateCount={filteredDuplicates}
            idleCount={filteredIdle}
            estSavingsMb={filter === 'all' ? overview.estSavingsMb : filteredSavingsMb}
            cpuPct={overview.totalCpuPct}
            onQuickSnapshot={handleQuickSnapshot}
            showBrowserBar={view === 'overview' || view === 'optimizer'}
          />

          <main>
            {view === 'overview' && (
              <OverviewView
                overview={overview}
                filteredTabs={filteredTabs}
                activeFilter={filter}
                onGroupCluster={handleGroupCluster}
                onSuspendClusterIdle={handleSuspendClusterIdle}
                onInspectCluster={() => setView('groups')}
                onCloseDuplicates={(ids) => void closeTabs(ids)}
                onSuspendIdle={(ids) => void discardTabs(ids)}
                onOpenBrowsers={() => setView('browsers')}
                onOpenGroups={() => setView('groups')}
                onOpenOptimizer={() => setView('optimizer')}
              />
            )}

            {view === 'graph' && (
              <GraphView
                tabs={filteredTabs}
                busy={busy}
                onCreateGroup={(name, ids) => void applyGroup(name, ids)}
                onUngroup={(ids) => void ungroupTabs(ids)}
                onSuspendTabs={(ids) => void discardTabs(ids)}
                onAutoGroup={(method) => void autoGroupGraph(method)}
                onSuggestName={suggestGroupName}
              />
            )}

            {view === 'search' && (
              <SearchView
                query={searchQuery}
                mode={searchMode}
                response={searchResponse}
                integrations={integrations}
                busy={busy}
                onSearch={(q, m) => void runSearch(q, m)}
                onModeChange={setSearchMode}
                onIndex={() => void indexSearch()}
                onFocusExisting={(id, browser) => void focusTab(id, browser)}
                onOpenNew={(url, browser) => void openTabNew(url, browser)}
              />
            )}

            {view === 'browsers' && (
              <BrowsersView
                overview={overview}
                profiles={profiles}
                onRegenerateToken={() => void regenerateToken()}
                onToggleDemo={handleToggleDemo}
              />
            )}

            {view === 'groups' && (
              <GroupsView
                result={clusterResult}
                config={clusterConfig}
                rules={rules}
                settings={overview.settings}
                decisions={decisions}
                busy={busy}
                onRecluster={(partial) => void recluster(partial)}
                onRunDecisions={() => void runDecisions()}
                onGroupCluster={handleGroupCluster}
                onSuspendClusterIdle={handleSuspendClusterIdle}
                onUpsertRule={(rule) => void upsertRule(rule)}
                onDeleteRule={(id) => void deleteRule(id)}
                onUpdateSettings={(next) => void updateSettings(next)}
              />
            )}

            {view === 'snapshots' && (
              <SnapshotsView
                snapshots={snapshots}
                onSaveSnapshot={(name) => void saveSnapshot(name)}
                onDeleteSnapshot={(id) => void deleteSnapshot(id)}
              />
            )}

            {view === 'optimizer' && (
              <OptimizerView
                tabs={filteredTabs}
                filter={filter}
                filterCounts={filterCounts}
                search={search}
                demoMode={overview.demoMode}
                onSelectFilter={setFilter}
                onSearchChange={setSearch}
                onDiscard={(ids) => void discardTabs(ids)}
                onClose={(ids) => void closeTabs(ids)}
                onResetDemo={() => void resetDemoTabs()}
              />
            )}
          </main>
        </>
      )}

      <CommandPalette
        open={paletteOpen}
        tabs={tabs}
        onClose={() => setPaletteOpen(false)}
        onFocusExisting={(id, browser) => void focusTab(id, browser)}
        onOpenNew={(url, browser) => void openTabNew(url, browser)}
        onOpenFullSearch={(q) => {
          setView('search');
          void runSearch(q);
        }}
      />

      {notice && (
        <div
          role="status"
          className="fixed bottom-20 right-4 z-50 flex items-center gap-3 rounded-[10px] border border-[var(--bg-ink)] bg-[var(--bg-ink)] px-4 py-2.5 text-[13px] font-medium text-white shadow-lg md:bottom-5 md:right-5"
        >
          <span className="h-2 w-2 rounded-full bg-[var(--accent-vermilion)]" aria-hidden="true" />
          <span>{notice}</span>
          <button
            type="button"
            onClick={clearNotice}
            aria-label="Dismiss message"
            className="cursor-pointer rounded p-0.5 text-white/70 hover:text-white"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.8} />
          </button>
        </div>
      )}
    </AppShell>
  );
}
