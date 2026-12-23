import { invoke } from '@tauri-apps/api/core';
import { markDuplicates, runClusteringLocal } from './cluster';
import { fuzzySearchTabs } from './fuzzy';
import { suggestLocalGroupName } from './graph';
import {
  defaultSettings,
  sampleBrowsers,
  sampleMemorySeries,
  sampleProfiles,
  sampleRules,
  sampleSnapshots,
  sampleTabs,
} from './mockData';
import type {
  ActionOutcome,
  AppOverview,
  AppSettings,
  BrowserKind,
  BrowserProfileInfo,
  ClusterConfig,
  ClusterResult,
  DecisionInsight,
  GroupRule,
  IndexOutcome,
  IntegrationStatus,
  SearchEngineMode,
  SearchResponse,
  SnapshotRecord,
  TabRecord,
} from '../types/domain';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const initialTabs = sampleTabs();
let localTabs: TabRecord[] = initialTabs;
let localRules: GroupRule[] = sampleRules();
let localSnapshots: SnapshotRecord[] = sampleSnapshots(initialTabs);
let localSettings: AppSettings = defaultSettings();
let localToken = '7a9e4c2b81f0';

function buildLocalOverview(): AppOverview {
  const browsers = sampleBrowsers(localTabs);
  const totalMemoryMb = Math.round(browsers.reduce((a, b) => a + b.memoryMb, 0) * 10) / 10;
  const totalCpuPct = Math.round(browsers.reduce((a, b) => a + b.cpuPct, 0) * 10) / 10;
  const duplicateTabs = localTabs.filter((t) => t.duplicateOf !== null).length;
  const idleTabs = localTabs.filter(
    (t) => !t.discarded && !t.pinned && t.idleMinutes >= localSettings.idleThresholdMinutes
  ).length;
  const estSavingsMb = Math.round(
    localTabs
      .filter(
        (t) =>
          !t.discarded &&
          (t.duplicateOf !== null || (!t.pinned && t.idleMinutes >= localSettings.idleThresholdMinutes))
      )
      .reduce((a, t) => a + t.estMemoryMb, 0) * 10
  ) / 10;

  return {
    demoMode: localSettings.demoMode,
    totalMemoryMb,
    totalCpuPct,
    openTabs: localTabs.length,
    duplicateTabs,
    idleTabs,
    activeBrowsers: browsers.filter((b) => b.running).length,
    estSavingsMb,
    browsers,
    memorySeries: sampleMemorySeries(),
    clusterPreview: runClusteringLocal(
      localTabs,
      localRules,
      {
        method: 'hybrid',
        similarityThreshold: localSettings.similarityThreshold,
        minGroupSize: 2,
      },
      localSettings.idleThresholdMinutes
    ),
    bridge: {
      listening: false,
      port: localSettings.bridgePort,
      token: localToken,
      clients: [
        {
          browser: 'chrome',
          extensionVersion: '0.1.0',
          tabCount: localTabs.filter((t) => t.browser === 'chrome').length,
          connectedAt: new Date().toISOString(),
        },
        {
          browser: 'brave',
          extensionVersion: '0.1.0',
          tabCount: localTabs.filter((t) => t.browser === 'brave').length,
          connectedAt: new Date().toISOString(),
        },
      ],
    },
    settings: { ...localSettings },
  };
}

export const api = {
  async getOverview(): Promise<AppOverview> {
    if (isTauriRuntime()) return invoke<AppOverview>('get_overview');
    return buildLocalOverview();
  },
  async getTabs(): Promise<TabRecord[]> {
    if (isTauriRuntime()) return invoke<TabRecord[]>('get_tabs');
    return [...localTabs];
  },
  async getProfiles(): Promise<BrowserProfileInfo[]> {
    if (isTauriRuntime()) return invoke<BrowserProfileInfo[]>('get_profiles');
    return sampleProfiles();
  },
  async clusterTabs(config: ClusterConfig): Promise<ClusterResult> {
    if (isTauriRuntime()) return invoke<ClusterResult>('cluster_tabs', { config });
    return runClusteringLocal(localTabs, localRules, config, localSettings.idleThresholdMinutes);
  },
  async discardTabs(tabIds: string[]): Promise<ActionOutcome> {
    if (isTauriRuntime()) return invoke<ActionOutcome>('discard_tabs', { tabIds });
    let saved = 0;
    let affected = 0;
    const target = new Set(tabIds);
    localTabs = localTabs.map((t) => {
      if (target.has(t.id) && !t.discarded) {
        saved += t.estMemoryMb;
        affected += 1;
        return { ...t, discarded: true };
      }
      return t;
    });
    return {
      ok: true,
      affectedTabs: affected,
      estMemorySavedMb: Math.round(saved * 10) / 10,
      message: `Suspended ${affected} tabs.`,
    };
  },
  async closeTabs(tabIds: string[]): Promise<ActionOutcome> {
    if (isTauriRuntime()) return invoke<ActionOutcome>('close_tabs', { tabIds });
    let saved = 0;
    let affected = 0;
    const target = new Set(tabIds);
    localTabs = markDuplicates(
      localTabs.filter((t) => {
        if (target.has(t.id)) {
          if (!t.discarded) saved += t.estMemoryMb;
          affected += 1;
          return false;
        }
        return true;
      })
    );
    return {
      ok: true,
      affectedTabs: affected,
      estMemorySavedMb: Math.round(saved * 10) / 10,
      message: `Closed ${affected} tabs.`,
    };
  },
  async applyGroup(name: string, tabIds: string[]): Promise<ActionOutcome> {
    if (isTauriRuntime()) return invoke<ActionOutcome>('apply_group', { name, tabIds });
    const target = new Set(tabIds);
    let affected = 0;
    localTabs = localTabs.map((t) => {
      if (target.has(t.id)) {
        affected += 1;
        return { ...t, groupName: name };
      }
      return t;
    });
    return {
      ok: true,
      affectedTabs: affected,
      estMemorySavedMb: 0,
      message: `Grouped ${affected} tabs under ${name}.`,
    };
  },
  async saveSnapshot(name: string, tabIds?: string[]): Promise<SnapshotRecord> {
    if (isTauriRuntime()) return invoke<SnapshotRecord>('save_snapshot', { name, tabIds });
    const subset = tabIds ? localTabs.filter((t) => tabIds.includes(t.id)) : localTabs;
    const snap: SnapshotRecord = {
      id: `snap-${Date.now()}`,
      name: name.trim(),
      createdAt: new Date().toISOString(),
      tabCount: subset.length,
      browserCount: new Set(subset.map((t) => t.browser)).size,
      estMemorySavedMb: Math.round(
        subset.filter((t) => !t.discarded).reduce((a, t) => a + t.estMemoryMb, 0) * 10
      ) / 10,
      tabs: subset,
    };
    localSnapshots = [snap, ...localSnapshots];
    return snap;
  },
  async listSnapshots(): Promise<SnapshotRecord[]> {
    if (isTauriRuntime()) return invoke<SnapshotRecord[]>('list_snapshots');
    return [...localSnapshots];
  },
  async deleteSnapshot(id: string): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('delete_snapshot', { id });
    localSnapshots = localSnapshots.filter((s) => s.id !== id);
  },
  async listRules(): Promise<GroupRule[]> {
    if (isTauriRuntime()) return invoke<GroupRule[]>('list_rules');
    return [...localRules];
  },
  async upsertRule(rule: GroupRule): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('upsert_rule', { rule });
    const idx = localRules.findIndex((r) => r.id === rule.id);
    if (idx >= 0) localRules[idx] = rule;
    else localRules = [rule, ...localRules];
  },
  async deleteRule(id: string): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('delete_rule', { id });
    localRules = localRules.filter((r) => r.id !== id);
  },
  async updateSettings(settings: AppSettings): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('update_settings', { settings });
    localSettings = { ...settings };
  },
  async regenerateToken(): Promise<string> {
    if (isTauriRuntime()) return invoke<string>('regenerate_bridge_token');
    localToken = Math.random().toString(16).slice(2, 14);
    return localToken;
  },
  async resetDemoTabs(): Promise<void> {
    if (isTauriRuntime()) return invoke<void>('reset_demo_tabs');
    localTabs = sampleTabs();
  },
  async getIntegrationStatus(): Promise<IntegrationStatus> {
    if (isTauriRuntime()) return invoke<IntegrationStatus>('get_integration_status');
    return {
      geminiConfigured: false,
      geminiDecisionModel: 'gemini-decision-2',
      geminiEmbeddingModel: 'gemini-embedding-2',
      elasticsearchUrl: 'http://127.0.0.1:9200',
      elasticsearchReachable: false,
      cachedEmbeddings: 0,
    };
  },
  async indexSearchTabs(): Promise<IndexOutcome> {
    if (isTauriRuntime()) return invoke<IndexOutcome>('index_search_tabs');
    return {
      elasticsearchIndexed: 0,
      elasticsearchError: 'Run desktop app (pnpm tauri:dev) to index into Elasticsearch.',
      embeddingsCreated: 0,
      embeddingsCached: 0,
      embeddingsError: 'Run desktop app (pnpm tauri:dev) to embed with Gemini.',
      message: 'Browser preview uses instant local BM25 search.',
    };
  },
  async searchTabs(query: string, mode: SearchEngineMode, limit = 20): Promise<SearchResponse> {
    if (isTauriRuntime()) {
      return invoke<SearchResponse>('search_tabs', { query, mode, limit });
    }
    const started = performance.now();
    const hits = fuzzySearchTabs(localTabs, query, limit);

    return {
      mode,
      engineUsed: 'fuzzy-bm25',
      note:
        mode === 'vector' || mode === 'elastic' || mode === 'hybrid'
          ? 'Browser preview uses fuzzy BM25 (Levenshtein + IDF). Run pnpm tauri:dev for Gemini Embedding 2 vectors and Elasticsearch.'
          : null,
      tookMs: Math.round((performance.now() - started) * 100) / 100,
      hits,
    };
  },
  async runDecisionsTriage(tabIds?: string[]): Promise<DecisionInsight[]> {
    if (isTauriRuntime()) return invoke<DecisionInsight[]>('run_decisions_triage', { tabIds });
    return [];
  },
  async suggestGroupName(tabIds: string[]): Promise<string> {
    if (isTauriRuntime()) return invoke<string>('suggest_group_name', { tabIds });
    const subset = localTabs.filter((t) => tabIds.includes(t.id));
    return suggestLocalGroupName(subset);
  },
  async ungroupTabs(tabIds: string[]): Promise<ActionOutcome> {
    const target = new Set(tabIds);
    let affected = 0;
    localTabs = localTabs.map((t) => {
      if (target.has(t.id) && t.groupName !== null) {
        affected += 1;
        return { ...t, groupName: null };
      }
      return t;
    });
    return {
      ok: true,
      affectedTabs: affected,
      estMemorySavedMb: 0,
      message: `Removed group label from ${affected} tabs.`,
    };
  },
  async focusTab(tabId: string, browser: BrowserKind): Promise<ActionOutcome> {
    if (isTauriRuntime()) return invoke<ActionOutcome>('focus_tab', { tabId, browser });
    localTabs = localTabs.map((t) => ({
      ...t,
      active: t.id === tabId,
      discarded: t.id === tabId ? false : t.discarded,
      idleMinutes: t.id === tabId ? 0 : t.idleMinutes,
    }));
    return {
      ok: true,
      affectedTabs: 1,
      estMemorySavedMb: 0,
      message: `Focused existing ${browser} tab.`,
    };
  },
  async openTabNew(url: string, browser: BrowserKind): Promise<ActionOutcome> {
    if (isTauriRuntime()) return invoke<ActionOutcome>('open_tab_new', { url, browser });
    if (typeof window !== 'undefined') {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
    return {
      ok: true,
      affectedTabs: 1,
      estMemorySavedMb: 0,
      message: `Opened URL in a new ${browser} tab.`,
    };
  },
};
