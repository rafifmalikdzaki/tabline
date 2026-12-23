import type {
  BrowserKind,
  ClusterConfig,
  ClusterResult,
  GroupRule,
  SimilarityPair,
  TabCluster,
  TabRecord,
} from '../types/domain';

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'ref',
  'source',
]);

const TWO_PART_TLDS = new Set([
  'co.uk',
  'ac.uk',
  'org.uk',
  'co.id',
  'ac.id',
  'or.id',
  'go.id',
  'com.au',
  'co.jp',
  'github.io',
]);

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'this', 'that', 'into', 'over', 'your', 'about', 'how',
  'what', 'when', 'where', 'which', 'are', 'was', 'were', 'will', 'http', 'https', 'www', 'com',
  'org', 'net', 'html', 'htm', 'php', 'index', 'docs', 'doc', 'latest', 'main', 'blob', 'page',
  'guide', 'overview', 'reference', 'notes', 'api', 'watch', 'file', 'abs', 'en', 'us', 'new',
  'all', 'using', 'build', 'current', 'home',
]);

export function canonicalizeUrl(raw: string): string {
  try {
    const parsed = new URL(raw);
    parsed.hash = '';
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
      }
    }
    let out = parsed.toString();
    if (parsed.pathname === '/' && !parsed.search && out.endsWith('/')) {
      out = out.slice(0, -1);
    }
    return out.toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

export function extractDomain(raw: string): string {
  try {
    const host = new URL(raw).hostname.replace(/^www\./, '').toLowerCase();
    const parts = host.split('.');
    if (parts.length <= 2) return host;
    const lastTwo = `${parts[parts.length - 2]}.${parts[parts.length - 1]}`;
    if (TWO_PART_TLDS.has(lastTwo) && parts.length >= 3) {
      return `${parts[parts.length - 3]}.${lastTwo}`;
    }
    return lastTwo;
  } catch {
    return 'local';
  }
}

export function markDuplicates(tabs: TabRecord[]): TabRecord[] {
  const seen = new Map<string, string>();
  return tabs.map((tab) => {
    const canonicalUrl = tab.canonicalUrl || canonicalizeUrl(tab.url);
    const domain = tab.domain || extractDomain(tab.url);
    const existing = seen.get(canonicalUrl);
    if (existing) {
      return { ...tab, canonicalUrl, domain, duplicateOf: existing };
    }
    seen.set(canonicalUrl, tab.id);
    return { ...tab, canonicalUrl, domain, duplicateOf: null };
  });
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchRule(tab: TabRecord, rules: GroupRule[]): GroupRule | null {
  const target = `${tab.url} ${tab.title}`.toLowerCase();
  const ordered = [...rules].filter((r) => r.enabled).sort((a, b) => b.priority - a.priority);
  for (const rule of ordered) {
    for (const part of rule.pattern.split('|')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const re = new RegExp(escapeRegExp(trimmed).replace(/\\\*/g, '.*'), 'i');
      if (re.test(target)) return rule;
    }
  }
  return null;
}

function tokenizeTab(tab: TabRecord): string[] {
  const text = `${tab.title} ${tab.domain} ${tab.url}`.toLowerCase();
  return text
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token) && !/^\d+$/.test(token));
}

interface TfIdfVec {
  weights: Map<string, number>;
  norm: number;
}

function computeVectors(tabs: TabRecord[]): TfIdfVec[] {
  const docs = tabs.map(tokenizeTab);
  const n = Math.max(docs.length, 1);
  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const term of new Set(doc)) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }
  return docs.map((doc) => {
    const tf = new Map<string, number>();
    const total = Math.max(doc.length, 1);
    for (const term of doc) {
      tf.set(term, (tf.get(term) ?? 0) + 1);
    }
    const weights = new Map<string, number>();
    let sq = 0;
    for (const [term, count] of tf.entries()) {
      const idf = Math.log((n + 1) / ((df.get(term) ?? 1) + 1)) + 1;
      const w = (count / total) * idf;
      weights.set(term, w);
      sq += w * w;
    }
    return { weights, norm: Math.sqrt(sq) };
  });
}

function cosine(a: TfIdfVec, b: TfIdfVec): { score: number; shared: string[] } {
  if (a.norm === 0 || b.norm === 0) return { score: 0, shared: [] };
  const [small, large] = a.weights.size <= b.weights.size ? [a.weights, b.weights] : [b.weights, a.weights];
  let dot = 0;
  const contrib: Array<[string, number]> = [];
  for (const [term, ws] of small.entries()) {
    const wl = large.get(term);
    if (wl !== undefined) {
      const c = ws * wl;
      dot += c;
      contrib.push([term, c]);
    }
  }
  contrib.sort((x, y) => y[1] - x[1]);
  return { score: dot / (a.norm * b.norm), shared: contrib.slice(0, 4).map(([t]) => t) };
}

class UnionFind {
  parent: number[];
  rank: number[];
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
    this.rank = new Array(n).fill(0);
  }
  find(x: number): number {
    if (this.parent[x] !== x) this.parent[x] = this.find(this.parent[x]);
    return this.parent[x];
  }
  union(a: number, b: number) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (this.rank[ra] < this.rank[rb]) this.parent[ra] = rb;
    else if (this.rank[ra] > this.rank[rb]) this.parent[rb] = ra;
    else {
      this.parent[rb] = ra;
      this.rank[ra] += 1;
    }
  }
}

function humanize(terms: string[]): string {
  if (terms.length === 0) return 'Related tabs';
  return terms
    .slice(0, 2)
    .map((t) => t.charAt(0).toUpperCase() + t.slice(1))
    .join(' / ');
}

function finalizeCluster(
  id: string,
  name: string,
  reason: string,
  source: string,
  confidence: number,
  topTerms: string[],
  tabs: TabRecord[],
  idleThresholdMinutes: number,
  samplePairs: SimilarityPair[]
): TabCluster {
  const browsers: BrowserKind[] = [];
  const seen = new Set<BrowserKind>();
  let duplicateCount = 0;
  let idleCount = 0;
  let estMemoryMb = 0;
  for (const t of tabs) {
    if (!seen.has(t.browser)) {
      seen.add(t.browser);
      browsers.push(t.browser);
    }
    if (t.duplicateOf) duplicateCount += 1;
    if (!t.discarded && t.idleMinutes >= idleThresholdMinutes) idleCount += 1;
    if (!t.discarded) estMemoryMb += t.estMemoryMb;
  }
  return {
    id,
    name,
    reason,
    source,
    confidence: Math.round(confidence * 100) / 100,
    topTerms,
    browsers,
    tabIds: tabs.map((t) => t.id),
    tabs,
    duplicateCount,
    idleCount,
    estMemoryMb: Math.round(estMemoryMb * 10) / 10,
    samplePairs,
  };
}

export function runClusteringLocal(
  inputTabs: TabRecord[],
  rules: GroupRule[],
  config: ClusterConfig,
  idleThresholdMinutes: number
): ClusterResult {
  const started = performance.now();
  const tabs = markDuplicates(inputTabs);
  const claimed = new Set<string>();
  const clusters: TabCluster[] = [];
  const minSize = Math.max(config.minGroupSize, 1);

  if (config.method === 'rules' || config.method === 'hybrid' || config.method === 'ai') {
    const byRule = new Map<string, { pattern: string; tabs: TabRecord[] }>();
    for (const tab of tabs) {
      const rule = matchRule(tab, rules);
      if (!rule) continue;
      const entry = byRule.get(rule.targetGroup) ?? { pattern: rule.pattern, tabs: [] };
      entry.tabs.push(tab);
      byRule.set(rule.targetGroup, entry);
    }
    let idx = 0;
    for (const [name, entry] of byRule.entries()) {
      if (entry.tabs.length >= minSize) {
        entry.tabs.forEach((t) => claimed.add(t.id));
        clusters.push(
          finalizeCluster(
            `rule-${idx++}`,
            name,
            `Matched rule pattern: ${entry.pattern}`,
            'rule',
            1.0,
            [entry.pattern],
            entry.tabs,
            idleThresholdMinutes,
            []
          )
        );
      }
    }
  }

  const remaining = tabs.filter((t) => !claimed.has(t.id));

  if (config.method === 'domain') {
    const byDomain = new Map<string, TabRecord[]>();
    for (const tab of remaining) {
      const list = byDomain.get(tab.domain) ?? [];
      list.push(tab);
      byDomain.set(tab.domain, list);
    }
    let idx = 0;
    for (const [domain, groupTabs] of byDomain.entries()) {
      if (groupTabs.length >= minSize) {
        groupTabs.forEach((t) => claimed.add(t.id));
        clusters.push(
          finalizeCluster(
            `dom-${idx++}`,
            domain,
            `Shared registrable domain (${domain})`,
            'domain',
            0.95,
            [domain],
            groupTabs,
            idleThresholdMinutes,
            []
          )
        );
      }
    }
  } else if (config.method === 'tfidf' || config.method === 'hybrid' || config.method === 'ai') {
    const vecs = computeVectors(remaining);
    const uf = new UnionFind(remaining.length);
    const pairs: Array<{ i: number; pair: SimilarityPair }> = [];
    for (let i = 0; i < remaining.length; i++) {
      for (let j = i + 1; j < remaining.length; j++) {
        const { score, shared } = cosine(vecs[i], vecs[j]);
        if (score >= config.similarityThreshold) {
          uf.union(i, j);
          pairs.push({
            i,
            pair: {
              tabAId: remaining[i].id,
              tabBId: remaining[j].id,
              tabATitle: remaining[i].title,
              tabBTitle: remaining[j].title,
              score: Math.round(score * 1000) / 1000,
              sharedTerms: shared,
            },
          });
        }
      }
    }
    const grouped = new Map<number, number[]>();
    for (let i = 0; i < remaining.length; i++) {
      const root = uf.find(i);
      const list = grouped.get(root) ?? [];
      list.push(i);
      grouped.set(root, list);
    }
    let idx = 0;
    for (const [root, indices] of grouped.entries()) {
      if (indices.length < minSize) continue;
      const groupTabs = indices.map((i) => remaining[i]);
      groupTabs.forEach((t) => claimed.add(t.id));
      const termScores = new Map<string, number>();
      for (const i of indices) {
        for (const [term, w] of vecs[i].weights.entries()) {
          termScores.set(term, (termScores.get(term) ?? 0) + w);
        }
      }
      const topTerms = Array.from(termScores.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([t]) => t);
      const groupPairs = pairs
        .filter((p) => uf.find(p.i) === root)
        .map((p) => p.pair)
        .sort((a, b) => b.score - a.score);
      const avg =
        groupPairs.length > 0
          ? groupPairs.reduce((acc, p) => acc + p.score, 0) / groupPairs.length
          : 0;
      clusters.push(
        finalizeCluster(
          `tfidf-${idx++}`,
          humanize(topTerms),
          `TF-IDF cosine >= ${config.similarityThreshold.toFixed(2)} (avg ${avg.toFixed(2)})`,
          'tfidf',
          avg,
          topTerms,
          groupTabs,
          idleThresholdMinutes,
          groupPairs.slice(0, 6)
        )
      );
    }
  }

  clusters.sort((a, b) => b.estMemoryMb - a.estMemoryMb);
  const ungroupedTabs = tabs.filter((t) => !claimed.has(t.id));

  return {
    method: config.method,
    similarityThreshold: config.similarityThreshold,
    usedAi: false,
    aiNote:
      config.method === 'ai'
        ? 'Browser preview uses deterministic fallback. Launch Tauri desktop with Ollama enabled for live LLM labeling.'
        : null,
    totalTabs: tabs.length,
    groupedTabs: tabs.length - ungroupedTabs.length,
    clusters,
    ungroupedTabs,
    durationMs: Math.round((performance.now() - started) * 100) / 100,
  };
}
