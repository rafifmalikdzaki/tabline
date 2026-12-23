import { create } from 'zustand';
import { api } from '../lib/tauri';
import type {
  AppOverview,
  AppSettings,
  AppView,
  BrowserKind,
  BrowserProfileInfo,
  ClusterConfig,
  ClusterResult,
  DecisionInsight,
  GroupRule,
  IntegrationStatus,
  SearchEngineMode,
  SearchResponse,
  SnapshotRecord,
  TabFilter,
  TabRecord,
} from '../types/domain';

interface AppStoreState {
  view: AppView;
  filter: TabFilter;
  search: string;
  paletteOpen: boolean;
  loading: boolean;
  busy: boolean;
  notice: string | null;
  overview: AppOverview | null;
  tabs: TabRecord[];
  profiles: BrowserProfileInfo[];
  rules: GroupRule[];
  snapshots: SnapshotRecord[];
  clusterConfig: ClusterConfig;
  clusterResult: ClusterResult | null;
  integrations: IntegrationStatus | null;
  searchMode: SearchEngineMode;
  searchQuery: string;
  searchResponse: SearchResponse | null;
  decisions: Record<string, DecisionInsight>;

  setView: (view: AppView) => void;
  setFilter: (filter: TabFilter) => void;
  setSearch: (search: string) => void;
  setPaletteOpen: (open: boolean) => void;
  setSearchMode: (mode: SearchEngineMode) => void;
  clearNotice: () => void;

  loadAll: () => Promise<void>;
  recluster: (partial?: Partial<ClusterConfig>) => Promise<void>;
  runSearch: (query: string, mode?: SearchEngineMode) => Promise<void>;
  indexSearch: () => Promise<void>;
  runDecisions: () => Promise<void>;
  suggestGroupName: (tabIds: string[]) => Promise<string>;
  autoGroupGraph: (method: ClusterConfig['method']) => Promise<void>;
  ungroupTabs: (tabIds: string[]) => Promise<void>;
  focusTab: (tabId: string, browser: BrowserKind) => Promise<void>;
  openTabNew: (url: string, browser: BrowserKind) => Promise<void>;
  discardTabs: (tabIds: string[]) => Promise<void>;
  closeTabs: (tabIds: string[]) => Promise<void>;
  applyGroup: (name: string, tabIds: string[]) => Promise<void>;
  saveSnapshot: (name: string, tabIds?: string[]) => Promise<void>;
  deleteSnapshot: (id: string) => Promise<void>;
  upsertRule: (rule: GroupRule) => Promise<void>;
  deleteRule: (id: string) => Promise<void>;
  updateSettings: (settings: AppSettings) => Promise<void>;
  regenerateToken: () => Promise<void>;
  resetDemoTabs: () => Promise<void>;
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  view: 'overview',
  filter: 'all',
  search: '',
  paletteOpen: false,
  loading: true,
  busy: false,
  notice: null,
  overview: null,
  tabs: [],
  profiles: [],
  rules: [],
  snapshots: [],
  clusterConfig: {
    method: 'hybrid',
    similarityThreshold: 0.24,
    minGroupSize: 2,
  },
  clusterResult: null,
  integrations: null,
  searchMode: 'hybrid',
  searchQuery: '',
  searchResponse: null,
  decisions: {},

  setView: (view) => set({ view }),
  setFilter: (filter) => set({ filter }),
  setSearch: (search) => set({ search }),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setSearchMode: (searchMode) => {
    set({ searchMode });
    void get().runSearch(get().searchQuery, searchMode);
  },
  clearNotice: () => set({ notice: null }),

  loadAll: async () => {
    set({ loading: true });
    const [overview, tabs, profiles, rules, snapshots, integrations] = await Promise.all([
      api.getOverview(),
      api.getTabs(),
      api.getProfiles(),
      api.listRules(),
      api.listSnapshots(),
      api.getIntegrationStatus(),
    ]);
    const clusterResult = await api.clusterTabs(get().clusterConfig);
    const searchResponse = await api.searchTabs(get().searchQuery, get().searchMode, 25);
    set({
      overview,
      tabs,
      profiles,
      rules,
      snapshots,
      integrations,
      clusterResult,
      searchResponse,
      loading: false,
    });
  },

  recluster: async (partial) => {
    const next = { ...get().clusterConfig, ...partial };
    set({ clusterConfig: next, busy: true });
    try {
      const clusterResult = await api.clusterTabs(next);
      set({ clusterResult, busy: false });
    } catch (err) {
      set({ busy: false, notice: `Clustering failed: ${String(err)}` });
    }
  },

  runSearch: async (query, mode) => {
    const activeMode = mode ?? get().searchMode;
    set({ searchQuery: query, searchMode: activeMode });
    const searchResponse = await api.searchTabs(query, activeMode, 25);
    set({ searchResponse });
  },

  indexSearch: async () => {
    set({ busy: true });
    try {
      const outcome = await api.indexSearchTabs();
      const integrations = await api.getIntegrationStatus();
      set({ integrations, busy: false, notice: outcome.message });
      await get().runSearch(get().searchQuery, get().searchMode);
    } catch (err) {
      set({ busy: false, notice: `Index failed: ${String(err)}` });
    }
  },

  runDecisions: async () => {
    set({ busy: true });
    try {
      const list = await api.runDecisionsTriage();
      const next: Record<string, DecisionInsight> = { ...get().decisions };
      for (const item of list) {
        next[item.tabId] = item;
      }
      set({
        decisions: next,
        busy: false,
        notice:
          list.length > 0
            ? `Scored ${list.length} tabs with active decision provider.`
            : 'No tabs scored.',
      });
    } catch (err) {
      set({ busy: false, notice: `Decisions error: ${String(err)}` });
    }
  },

  suggestGroupName: async (tabIds) => {
    return api.suggestGroupName(tabIds);
  },

  autoGroupGraph: async (method) => {
    set({ busy: true });
    try {
      const result = await api.clusterTabs({ ...get().clusterConfig, method });
      for (const cluster of result.clusters) {
        await api.applyGroup(cluster.name, cluster.tabIds);
      }
      await get().loadAll();
      set({
        busy: false,
        clusterResult: result,
        notice: `Auto-grouped ${result.groupedTabs} tabs into ${result.clusters.length} named groups.`,
      });
    } catch (err) {
      set({ busy: false, notice: `Auto-group failed: ${String(err)}` });
    }
  },

  ungroupTabs: async (tabIds) => {
    const out = await api.ungroupTabs(tabIds);
    await get().loadAll();
    set({ notice: out.message });
  },

  focusTab: async (tabId, browser) => {
    const outcome = await api.focusTab(tabId, browser);
    await get().loadAll();
    set({ notice: outcome.message });
  },

  openTabNew: async (url, browser) => {
    const outcome = await api.openTabNew(url, browser);
    set({ notice: outcome.message });
  },

  discardTabs: async (tabIds) => {
    const outcome = await api.discardTabs(tabIds);
    await get().loadAll();
    set({ notice: `${outcome.message} Estimated ${Math.round(outcome.estMemorySavedMb)} MB released.` });
  },

  closeTabs: async (tabIds) => {
    const outcome = await api.closeTabs(tabIds);
    await get().loadAll();
    set({ notice: `${outcome.message} Estimated ${Math.round(outcome.estMemorySavedMb)} MB released.` });
  },

  applyGroup: async (name, tabIds) => {
    const outcome = await api.applyGroup(name, tabIds);
    await get().loadAll();
    set({ notice: outcome.message });
  },

  saveSnapshot: async (name, tabIds) => {
    const snap = await api.saveSnapshot(name, tabIds);
    await get().loadAll();
    set({ notice: `Saved snapshot "${snap.name}" (${snap.tabCount} tabs).` });
  },

  deleteSnapshot: async (id) => {
    await api.deleteSnapshot(id);
    await get().loadAll();
    set({ notice: 'Snapshot deleted.' });
  },

  upsertRule: async (rule) => {
    await api.upsertRule(rule);
    await get().loadAll();
    set({ notice: `Saved rule "${rule.name}".` });
  },

  deleteRule: async (id) => {
    await api.deleteRule(id);
    await get().loadAll();
    set({ notice: 'Rule removed.' });
  },

  updateSettings: async (settings) => {
    await api.updateSettings(settings);
    await get().loadAll();
    set({ notice: 'Settings updated.' });
  },

  regenerateToken: async () => {
    await api.regenerateToken();
    await get().loadAll();
    set({ notice: 'Generated a new pairing token.' });
  },

  resetDemoTabs: async () => {
    await api.resetDemoTabs();
    await get().loadAll();
    set({ notice: 'Sample tabs restored.' });
  },
}));
