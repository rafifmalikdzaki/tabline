import type { SearchHit, TabRecord } from '../types/domain';

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
}

export function levenshtein(a: string, b: string): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function tokenMatchRatio(queryTok: string, docTok: string): number {
  if (docTok === queryTok) return 1.0;
  if (docTok.includes(queryTok)) return 0.92;
  if (queryTok.length < 4 || docTok.length < 4) return 0;
  const maxDist = queryTok.length >= 7 ? 2 : 1;
  if (Math.abs(queryTok.length - docTok.length) > maxDist) return 0;
  const dist = levenshtein(queryTok, docTok);
  if (dist <= maxDist) {
    const maxLen = Math.max(queryTok.length, docTok.length);
    return Math.max(0.5, 1 - dist / maxLen) * 0.85;
  }
  return 0;
}

export function fuzzySearchTabs(tabs: TabRecord[], query: string, limit = 20): SearchHit[] {
  const qTerms = tokenize(query);
  if (qTerms.length === 0) {
    return tabs.slice(0, limit).map((tab) => ({
      tab,
      score: 0,
      lexicalScore: 0,
      vectorScore: null,
      matchReasons: [],
    }));
  }

  const docs = tabs.map((t) =>
    tokenize(`${t.title} ${t.title} ${t.domain} ${t.groupName ?? ''} ${t.url}`)
  );
  const n = Math.max(docs.length, 1);
  const avgdl = Math.max(
    docs.reduce((acc, d) => acc + d.length, 0) / n,
    1
  );
  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const term of new Set(doc)) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const k1 = 1.2;
  const b = 0.75;
  const hits: SearchHit[] = [];

  for (let i = 0; i < tabs.length; i++) {
    const doc = docs[i];
    const dl = doc.length;
    let score = 0;
    const reasons: string[] = [];

    for (const q of qTerms) {
      let tf = 0;
      let bestToken = '';
      let bestRatio = 0;
      for (const tok of doc) {
        const r = tokenMatchRatio(q, tok);
        if (r > 0) {
          tf += r;
          if (r > bestRatio) {
            bestRatio = r;
            bestToken = tok;
          }
        }
      }
      if (tf === 0) continue;
      if (bestRatio < 0.9 && bestToken && bestToken !== q) {
        reasons.push(`fuzzy: ${q}→${bestToken}`);
      } else {
        reasons.push(`match: ${q}`);
      }
      const docFreq = df.get(q) ?? 1;
      const idf = Math.max(0.1, Math.log((n - docFreq + 0.5) / (docFreq + 0.5) + 1));
      const denom = tf + k1 * (1 - b + (b * dl) / avgdl);
      score += idf * ((tf * (k1 + 1)) / denom);
    }

    if (score > 0) {
      const rounded = Math.round(score * 1000) / 1000;
      hits.push({
        tab: tabs[i],
        score: rounded,
        lexicalScore: rounded,
        vectorScore: null,
        matchReasons: reasons,
      });
    }
  }

  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
}
