import type { TabRecord } from '../types/domain';

export interface GraphPoint {
  x: number;
  y: number;
}

export interface GraphNode {
  id: string;
  tab: TabRecord;
  x: number;
  y: number;
  radius: number;
  group: string | null;
}

export type GraphEdgeKind = 'semantic' | 'domain' | 'group';

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  kind: GraphEdgeKind;
  weight: number;
  label: string;
}

export interface GroupHull {
  name: string;
  color: string;
  points: GraphPoint[];
  cx: number;
  cy: number;
  count: number;
  memoryMb: number;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'this', 'that', 'into', 'over', 'your', 'about', 'how',
  'what', 'when', 'where', 'which', 'are', 'was', 'were', 'will', 'http', 'https', 'www', 'com',
  'org', 'net', 'html', 'htm', 'docs', 'doc', 'latest', 'main', 'blob', 'page', 'guide',
  'overview', 'reference', 'notes', 'api', 'watch', 'file', 'abs', 'en', 'us', 'new', 'all',
  'using', 'build', 'current', 'home',
]);

export const GROUP_PALETTE = [
  '#204e46', // pine
  '#d14d2b', // vermilion
  '#b8821d', // amber
  '#4d5c62', // slate
  '#5d4e6d', // muted plum
  '#3f6b58', // sage
];

export function groupColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return GROUP_PALETTE[hash % GROUP_PALETTE.length];
}

function tokenize(tab: TabRecord): string[] {
  return `${tab.title} ${tab.domain} ${tab.url}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t) && !/^\d+$/.test(t));
}

function computeSimilarityEdges(tabs: TabRecord[], threshold: number): GraphEdge[] {
  const docs = tabs.map(tokenize);
  const n = Math.max(docs.length, 1);
  const df = new Map<string, number>();
  for (const doc of docs) {
    for (const term of new Set(doc)) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }
  const vecs = docs.map((doc) => {
    const tf = new Map<string, number>();
    for (const t of doc) tf.set(t, (tf.get(t) ?? 0) + 1);
    const total = Math.max(doc.length, 1);
    const w = new Map<string, number>();
    let sq = 0;
    for (const [term, count] of tf.entries()) {
      const idf = Math.log((n + 1) / ((df.get(term) ?? 1) + 1)) + 1;
      const val = (count / total) * idf;
      w.set(term, val);
      sq += val * val;
    }
    return { w, norm: Math.sqrt(sq) };
  });

  const edges: GraphEdge[] = [];
  for (let i = 0; i < tabs.length; i++) {
    for (let j = i + 1; j < tabs.length; j++) {
      if (vecs[i].norm === 0 || vecs[j].norm === 0) continue;
      let dot = 0;
      let bestTerm = '';
      let bestVal = 0;
      for (const [term, wi] of vecs[i].w.entries()) {
        const wj = vecs[j].w.get(term);
        if (wj !== undefined) {
          const c = wi * wj;
          dot += c;
          if (c > bestVal) {
            bestVal = c;
            bestTerm = term;
          }
        }
      }
      const sim = dot / (vecs[i].norm * vecs[j].norm);
      if (sim >= threshold) {
        edges.push({
          id: `sem:${tabs[i].id}:${tabs[j].id}`,
          source: tabs[i].id,
          target: tabs[j].id,
          kind: 'semantic',
          weight: Math.round(sim * 1000) / 1000,
          label: bestTerm || `${sim.toFixed(2)}`,
        });
      }
    }
  }
  return edges;
}

export function buildGraphEdges(
  tabs: TabRecord[],
  options: {
    showSemantic: boolean;
    showDomain: boolean;
    showGroup: boolean;
    semanticThreshold: number;
  }
): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const seenPairs = new Set<string>();
  const addEdge = (edge: GraphEdge) => {
    const key = [edge.source, edge.target].sort().join('|') + ':' + edge.kind;
    if (seenPairs.has(key)) return;
    seenPairs.add(key);
    edges.push(edge);
  };

  if (options.showSemantic) {
    for (const e of computeSimilarityEdges(tabs, options.semanticThreshold)) {
      addEdge(e);
    }
  }

  if (options.showDomain) {
    const byDomain = new Map<string, TabRecord[]>();
    for (const t of tabs) {
      const list = byDomain.get(t.domain) ?? [];
      list.push(t);
      byDomain.set(t.domain, list);
    }
    for (const [domain, group] of byDomain.entries()) {
      for (let i = 0; i < group.length - 1; i++) {
        addEdge({
          id: `dom:${group[i].id}:${group[i + 1].id}`,
          source: group[i].id,
          target: group[i + 1].id,
          kind: 'domain',
          weight: 0.7,
          label: domain,
        });
      }
    }
  }

  if (options.showGroup) {
    const byGroup = new Map<string, TabRecord[]>();
    for (const t of tabs) {
      if (!t.groupName) continue;
      const list = byGroup.get(t.groupName) ?? [];
      list.push(t);
      byGroup.set(t.groupName, list);
    }
    for (const [name, group] of byGroup.entries()) {
      for (let i = 0; i < group.length - 1; i++) {
        addEdge({
          id: `grp:${group[i].id}:${group[i + 1].id}`,
          source: group[i].id,
          target: group[i + 1].id,
          kind: 'group',
          weight: 1.0,
          label: name,
        });
      }
    }
  }

  return edges;
}

/** Deterministic force-directed layout so graph opens crisp and stable with zero jitter. */
export function computeGraphLayout(
  tabs: TabRecord[],
  edges: GraphEdge[],
  width: number,
  height: number,
  overrides: Record<string, GraphPoint> = {}
): GraphNode[] {
  const cx = width / 2;
  const cy = height / 2;

  // Assign spacious radial anchor centers for named groups so halos never collide
  const groupNames = Array.from(
    new Set(tabs.map((t) => t.groupName).filter((g): g is string => Boolean(g)))
  ).sort();
  const groupCenters = new Map<string, GraphPoint>();
  const numGroups = Math.max(groupNames.length, 1);
  groupNames.forEach((name, idx) => {
    const angle = (idx / numGroups) * Math.PI * 2 - Math.PI / 2;
    const rx = numGroups <= 2 ? 250 : Math.min(width * 0.37, 420);
    const ry = numGroups <= 2 ? 120 : Math.min(height * 0.35, 215);
    groupCenters.set(name, {
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
    });
  });

  const groupSlot = new Map<string, number>();
  let ungroupedIdx = 0;
  const ungroupedTotal = Math.max(tabs.filter((t) => !t.groupName).length, 1);

  const nodes: GraphNode[] = tabs.map((tab) => {
    const manual = overrides[tab.id];
    let x = cx;
    let y = cy;
    if (manual) {
      x = manual.x;
      y = manual.y;
    } else if (tab.groupName && groupCenters.has(tab.groupName)) {
      const center = groupCenters.get(tab.groupName)!;
      const slot = groupSlot.get(tab.groupName) ?? 0;
      groupSlot.set(tab.groupName, slot + 1);
      const localAngle = slot * 2.39996;
      const r = 34 + (slot % 3) * 24;
      x = center.x + Math.cos(localAngle) * r;
      y = center.y + Math.sin(localAngle) * r * 0.85;
    } else {
      const angle = (ungroupedIdx / ungroupedTotal) * Math.PI * 2 - Math.PI / 4;
      const hasGroups = groupNames.length > 0;
      const rx = hasGroups ? 170 + (ungroupedIdx % 2) * 58 : Math.min(width * 0.38, 390);
      const ry = hasGroups ? 105 + (ungroupedIdx % 2) * 34 : Math.min(height * 0.36, 200);
      x = cx + Math.cos(angle) * rx;
      y = cy + Math.sin(angle) * ry;
      ungroupedIdx += 1;
    }
    return {
      id: tab.id,
      tab,
      x,
      y,
      radius: Math.max(13, Math.min(20, 11 + Math.sqrt(Math.max(tab.estMemoryMb, 20)) * 0.45)),
      group: tab.groupName,
    };
  });

  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const vx = new Float64Array(nodes.length);
  const vy = new Float64Array(nodes.length);
  const indexById = new Map(nodes.map((node, i) => [node.id, i]));

  const iterations = 90;
  for (let iter = 0; iter < iterations; iter++) {
    // Repulsion between all pairs (stronger between different groups)
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        let dx = nodes[j].x - nodes[i].x;
        let dy = nodes[j].y - nodes[i].y;
        const distSq = dx * dx + dy * dy + 25;
        const dist = Math.sqrt(distSq);
        const sameGroup = nodes[i].group && nodes[i].group === nodes[j].group;
        const minDist = sameGroup ? 58 : 74;
        const force = (sameGroup ? 3200 : 7800) / distSq;
        dx /= dist;
        dy /= dist;
        vx[i] -= dx * force;
        vy[i] -= dy * force;
        vx[j] += dx * force;
        vy[j] += dy * force;

        if (dist < minDist) {
          const push = (minDist - dist) * 0.16;
          vx[i] -= dx * push;
          vy[i] -= dy * push;
          vx[j] += dx * push;
          vy[j] += dy * push;
        }
      }
    }

    // Spring attraction along edges
    for (const edge of edges) {
      const i = indexById.get(edge.source);
      const j = indexById.get(edge.target);
      if (i === undefined || j === undefined) continue;
      const dx = nodes[j].x - nodes[i].x;
      const dy = nodes[j].y - nodes[i].y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const targetLen = edge.kind === 'group' ? 66 : edge.kind === 'domain' ? 115 : 138;
      const strength = edge.kind === 'group' ? 0.065 : edge.kind === 'domain' ? 0.018 : 0.012;
      const pull = (dist - targetLen) * strength;
      const fx = (dx / dist) * pull;
      const fy = (dy / dist) * pull;
      vx[i] += fx;
      vy[i] += fy;
      vx[j] -= fx;
      vy[j] -= fy;
    }

    // Pull grouped nodes softly toward their radial anchor center
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (overrides[node.id]) {
        vx[i] = 0;
        vy[i] = 0;
        continue;
      }
      const anchor = node.group ? groupCenters.get(node.group) : undefined;
      const tx = anchor ? anchor.x : cx;
      const ty = anchor ? anchor.y : cy;
      const pull = anchor ? 0.055 : 0.006;
      vx[i] += (tx - node.x) * pull;
      vy[i] += (ty - node.y) * pull;
      vx[i] *= 0.78;
      vy[i] *= 0.78;
      node.x = Math.max(58, Math.min(width - 58, node.x + vx[i]));
      node.y = Math.max(66, Math.min(height - 46, node.y + vy[i]));
    }
  }

  // Keep manually pinned positions exact
  for (const [id, pt] of Object.entries(overrides)) {
    const node = nodeById.get(id);
    if (node) {
      node.x = pt.x;
      node.y = pt.y;
    }
  }

  return nodes;
}

/** Axis-aligned box selection hit test. */
export function selectNodesInBox(
  nodes: GraphNode[],
  x1: number,
  y1: number,
  x2: number,
  y2: number
): string[] {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  return nodes
    .filter((n) => n.x >= minX && n.x <= maxX && n.y >= minY && n.y <= maxY)
    .map((n) => n.id);
}

/** Ray-casting point-in-polygon check for freehand lasso selection. */
export function pointInPolygon(point: GraphPoint, polygon: GraphPoint[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersects =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function selectNodesInLasso(nodes: GraphNode[], polygon: GraphPoint[]): string[] {
  if (polygon.length < 3) return [];
  return nodes.filter((n) => pointInPolygon({ x: n.x, y: n.y }, polygon)).map((n) => n.id);
}

/** Monotone chain convex hull for rendering soft group halos. */
export function convexHull(points: GraphPoint[]): GraphPoint[] {
  if (points.length <= 2) return points;
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o: GraphPoint, a: GraphPoint, b: GraphPoint) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: GraphPoint[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: GraphPoint[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

export function buildGroupHulls(nodes: GraphNode[]): GroupHull[] {
  const byGroup = new Map<string, GraphNode[]>();
  for (const node of nodes) {
    if (!node.group) continue;
    const list = byGroup.get(node.group) ?? [];
    list.push(node);
    byGroup.set(node.group, list);
  }

  const hulls: GroupHull[] = [];
  for (const [name, members] of byGroup.entries()) {
    const cx = members.reduce((a, n) => a + n.x, 0) / members.length;
    const cy = members.reduce((a, n) => a + n.y, 0) / members.length;
    const rawPts: GraphPoint[] = [];
    for (const m of members) {
      const pad = m.radius + 18;
      rawPts.push(
        { x: m.x - pad, y: m.y - pad * 0.7 },
        { x: m.x + pad, y: m.y - pad * 0.7 },
        { x: m.x + pad, y: m.y + pad * 0.7 },
        { x: m.x - pad, y: m.y + pad * 0.7 }
      );
    }
    hulls.push({
      name,
      color: groupColor(name),
      points: convexHull(rawPts),
      cx,
      cy,
      count: members.length,
      memoryMb: members.filter((m) => !m.tab.discarded).reduce((a, m) => a + m.tab.estMemoryMb, 0),
    });
  }
  return hulls;
}

export function suggestLocalGroupName(tabs: TabRecord[]): string {
  const freq = new Map<string, number>();
  for (const t of tabs) {
    for (const tok of tokenize(t)) {
      freq.set(tok, (freq.get(tok) ?? 0) + 1);
    }
  }
  const top = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([k]) => k.charAt(0).toUpperCase() + k.slice(1));
  return top.length > 0 ? top.join(' / ') : 'Custom group';
}
