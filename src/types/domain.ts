export type BrowserKind =
  | 'chrome'
  | 'brave'
  | 'chromium'
  | 'firefox'
  | 'edge'
  | 'arc'
  | 'zen'
  | 'unknown';

export interface ProcessEntry {
  pid: number;
  parentPid: number | null;
  name: string;
  role: string;
  memoryMb: number;
  cpuPct: number;
}

export interface BrowserProcessSummary {
  browser: BrowserKind;
  label: string;
  running: boolean;
  rootPid: number | null;
  processCount: number;
  rendererCount: number;
  gpuCount: number;
  utilityCount: number;
  memoryMb: number;
  cpuPct: number;
  openTabs: number;
  profileCount: number;
  extensionConnected: boolean;
  topProcesses: ProcessEntry[];
}

export interface BrowserMemoryPoint {
  browser: BrowserKind;
  memoryMb: number;
}

export interface MemorySample {
  ts: number;
  label: string;
  totalMb: number;
  activeMb: number;
  idleMb: number;
  byBrowser: BrowserMemoryPoint[];
}

export interface TabRecord {
  id: string;
  browser: BrowserKind;
  windowId: number;
  tabIndex: number;
  title: string;
  url: string;
  canonicalUrl: string;
  domain: string;
  active: boolean;
  pinned: boolean;
  discarded: boolean;
  audible: boolean;
  lastAccessedMs: number;
  idleMinutes: number;
  estMemoryMb: number;
  duplicateOf: string | null;
  groupName: string | null;
}

export type ClusterMethod =
  | 'domain'
  | 'rules'
  | 'tfidf'
  | 'hybrid'
  | 'embeddings'
  | 'decisions'
  | 'ai';

export interface ClusterConfig {
  method: ClusterMethod;
  similarityThreshold: number;
  minGroupSize: number;
}

export interface SimilarityPair {
  tabAId: string;
  tabBId: string;
  tabATitle: string;
  tabBTitle: string;
  score: number;
  sharedTerms: string[];
}

export interface TabCluster {
  id: string;
  name: string;
  reason: string;
  source: string;
  confidence: number;
  topTerms: string[];
  browsers: BrowserKind[];
  tabIds: string[];
  tabs: TabRecord[];
  duplicateCount: number;
  idleCount: number;
  estMemoryMb: number;
  samplePairs: SimilarityPair[];
}

export interface ClusterResult {
  method: ClusterMethod;
  similarityThreshold: number;
  usedAi: boolean;
  aiNote: string | null;
  totalTabs: number;
  groupedTabs: number;
  clusters: TabCluster[];
  ungroupedTabs: TabRecord[];
  durationMs: number;
}

export interface GroupRule {
  id: string;
  name: string;
  pattern: string;
  targetGroup: string;
  priority: number;
  enabled: boolean;
}

export interface SnapshotRecord {
  id: string;
  name: string;
  createdAt: string;
  tabCount: number;
  browserCount: number;
  estMemorySavedMb: number;
  tabs: TabRecord[];
}

export interface AiProviderConfig {
  enabled: boolean;
  provider: string;
  baseUrl: string;
  model: string;
  apiKey: string | null;
}

export interface AppSettings {
  demoMode: boolean;
  idleThresholdMinutes: number;
  similarityThreshold: number;
  bridgePort: number;
  ai: AiProviderConfig;
}

export interface BridgeClientInfo {
  browser: BrowserKind;
  extensionVersion: string;
  tabCount: number;
  connectedAt: string;
}

export interface BridgeStatus {
  listening: boolean;
  port: number;
  token: string;
  clients: BridgeClientInfo[];
}

export interface AppOverview {
  demoMode: boolean;
  totalMemoryMb: number;
  totalCpuPct: number;
  openTabs: number;
  duplicateTabs: number;
  idleTabs: number;
  activeBrowsers: number;
  estSavingsMb: number;
  browsers: BrowserProcessSummary[];
  memorySeries: MemorySample[];
  clusterPreview: ClusterResult;
  bridge: BridgeStatus;
  settings: AppSettings;
}

export interface ActionOutcome {
  ok: boolean;
  affectedTabs: number;
  estMemorySavedMb: number;
  message: string;
}

export interface BrowserProfileInfo {
  browser: BrowserKind;
  configDir: string;
  profileCount: number;
  exists: boolean;
}

export type AppView = 'overview' | 'graph' | 'search' | 'browsers' | 'groups' | 'snapshots' | 'optimizer';
export type TabFilter = 'all' | 'chrome' | 'brave' | 'firefox' | 'chromium' | 'duplicates' | 'idle' | 'heavy';

export type SearchEngineMode = 'hybrid' | 'elastic' | 'vector' | 'local';

export interface SearchHit {
  tab: TabRecord;
  score: number;
  lexicalScore: number | null;
  vectorScore: number | null;
  matchReasons: string[];
}

export interface SearchResponse {
  mode: SearchEngineMode;
  engineUsed: string;
  note: string | null;
  tookMs: number;
  hits: SearchHit[];
}

export interface DecisionInsight {
  tabId: string;
  category: string;
  categoryConfidence: number;
  suspendProbability: number;
  inputTokens: number;
  outputTokens: number;
}

export interface IntegrationStatus {
  geminiConfigured: boolean;
  geminiDecisionModel: string;
  geminiEmbeddingModel: string;
  elasticsearchUrl: string;
  elasticsearchReachable: boolean;
  cachedEmbeddings: number;
}

export interface IndexOutcome {
  elasticsearchIndexed: number;
  elasticsearchError: string | null;
  embeddingsCreated: number;
  embeddingsCached: number;
  embeddingsError: string | null;
  message: string;
}
