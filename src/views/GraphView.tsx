import {
  BoxSelect,
  Lasso,
  MoonStar,
  MousePointer2,
  RotateCcw,
  Sparkles,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { BrowserIcon } from '../components/ui/BrowserIcon';
import { formatBrowserName, formatMemoryInline } from '../lib/format';
import {
  buildGraphEdges,
  buildGroupHulls,
  computeGraphLayout,
  type GraphPoint,
  groupColor,
  selectNodesInBox,
  selectNodesInLasso,
  suggestLocalGroupName,
} from '../lib/graph';
import type { ClusterMethod, TabRecord } from '../types/domain';

type SelectionTool = 'pointer' | 'box' | 'lasso';

interface GraphViewProps {
  tabs: TabRecord[];
  busy: boolean;
  onCreateGroup: (name: string, tabIds: string[]) => void;
  onUngroup: (tabIds: string[]) => void;
  onSuspendTabs: (tabIds: string[]) => void;
  onAutoGroup: (method: ClusterMethod) => void;
  onSuggestName: (tabIds: string[]) => Promise<string>;
}

const CANVAS_W = 1220;
const CANVAS_H = 700;

export function GraphView({
  tabs,
  busy,
  onCreateGroup,
  onUngroup,
  onSuspendTabs,
  onAutoGroup,
  onSuggestName,
}: GraphViewProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [tool, setTool] = useState<SelectionTool>('lasso');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showSemantic, setShowSemantic] = useState(true);
  const [showDomain, setShowDomain] = useState(true);
  const [showGroup, setShowGroup] = useState(true);
  const [threshold, setThreshold] = useState(0.2);
  const [zoom, setZoom] = useState(1);
  const [groupDraft, setGroupDraft] = useState('');
  const [autoMethod, setAutoMethod] = useState<ClusterMethod>('hybrid');
  const [pinnedPositions, setPinnedPositions] = useState<Record<string, GraphPoint>>({});

  // Interactive gesture state
  const [boxStart, setBoxStart] = useState<GraphPoint | null>(null);
  const [boxEnd, setBoxEnd] = useState<GraphPoint | null>(null);
  const [lassoPoints, setLassoPoints] = useState<GraphPoint[]>([]);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);

  const edges = useMemo(
    () =>
      buildGraphEdges(tabs, {
        showSemantic,
        showDomain,
        showGroup,
        semanticThreshold: threshold,
      }),
    [tabs, showSemantic, showDomain, showGroup, threshold]
  );

  const nodes = useMemo(
    () => computeGraphLayout(tabs, edges, CANVAS_W, CANVAS_H, pinnedPositions),
    [tabs, edges, pinnedPositions]
  );

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const hulls = useMemo(() => buildGroupHulls(nodes), [nodes]);

  const selectedTabs = useMemo(
    () => tabs.filter((t) => selectedIds.has(t.id)),
    [tabs, selectedIds]
  );
  const selectedMemoryMb = selectedTabs
    .filter((t) => !t.discarded)
    .reduce((a, t) => a + t.estMemoryMb, 0);
  const selectedBrowsers = Array.from(new Set(selectedTabs.map((t) => t.browser)));

  const toCanvasPoint = (e: React.PointerEvent<SVGSVGElement>): GraphPoint => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const viewW = CANVAS_W / zoom;
    const viewH = CANVAS_H / zoom;
    const minX = (CANVAS_W - viewW) / 2;
    const minY = (CANVAS_H - viewH) / 2;
    return {
      x: minX + ((e.clientX - rect.left) / rect.width) * viewW,
      y: minY + ((e.clientY - rect.top) / rect.height) * viewH,
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).closest('[data-node-id]')) return;
    const pt = toCanvasPoint(e);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === 'box') {
      setBoxStart(pt);
      setBoxEnd(pt);
      if (!e.shiftKey) setSelectedIds(new Set());
    } else if (tool === 'lasso') {
      setLassoPoints([pt]);
      if (!e.shiftKey) setSelectedIds(new Set());
    } else {
      if (!e.shiftKey) setSelectedIds(new Set());
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = toCanvasPoint(e);
    if (draggingNodeId) {
      setPinnedPositions((prev) => ({
        ...prev,
        [draggingNodeId]: {
          x: Math.max(36, Math.min(CANVAS_W - 36, pt.x)),
          y: Math.max(36, Math.min(CANVAS_H - 36, pt.y)),
        },
      }));
      return;
    }
    if (tool === 'box' && boxStart) {
      setBoxEnd(pt);
    } else if (tool === 'lasso' && lassoPoints.length > 0) {
      const last = lassoPoints[lassoPoints.length - 1];
      const dx = pt.x - last.x;
      const dy = pt.y - last.y;
      if (dx * dx + dy * dy > 36) {
        setLassoPoints((prev) => [...prev, pt]);
      }
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingNodeId) {
      setDraggingNodeId(null);
      return;
    }
    if (tool === 'box' && boxStart && boxEnd) {
      const ids = selectNodesInBox(nodes, boxStart.x, boxStart.y, boxEnd.x, boxEnd.y);
      setSelectedIds((prev) => {
        const next = e.shiftKey ? new Set(prev) : new Set<string>();
        ids.forEach((id) => next.add(id));
        return next;
      });
      setBoxStart(null);
      setBoxEnd(null);
    } else if (tool === 'lasso' && lassoPoints.length >= 3) {
      const ids = selectNodesInLasso(nodes, lassoPoints);
      setSelectedIds((prev) => {
        const next = e.shiftKey ? new Set(prev) : new Set<string>();
        ids.forEach((id) => next.add(id));
        return next;
      });
      setLassoPoints([]);
    } else {
      setLassoPoints([]);
    }
  };

  const handleNodePointerDown = (e: React.PointerEvent, nodeId: string) => {
    e.stopPropagation();
    if (tool === 'pointer') {
      setDraggingNodeId(nodeId);
      setSelectedIds((prev) => {
        if (e.shiftKey) {
          const next = new Set(prev);
          if (next.has(nodeId)) next.delete(nodeId);
          else next.add(nodeId);
          return next;
        }
        return new Set([nodeId]);
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(nodeId)) next.delete(nodeId);
        else next.add(nodeId);
        return next;
      });
    }
  };

  const handleCreateGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.size === 0) return;
    const name = groupDraft.trim() || suggestLocalGroupName(selectedTabs);
    onCreateGroup(name, Array.from(selectedIds));
    setGroupDraft('');
  };

  const handleAutoName = async () => {
    if (selectedIds.size === 0) return;
    const suggested = await onSuggestName(Array.from(selectedIds));
    setGroupDraft(suggested);
  };

  const viewW = CANVAS_W / zoom;
  const viewH = CANVAS_H / zoom;
  const viewX = (CANVAS_W - viewW) / 2;
  const viewY = (CANVAS_H - viewH) / 2;

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-6 md:px-8">
      {/* Toolbar */}
      <section className="flex flex-col justify-between gap-4 rounded-[var(--radius-lg)] border border-[var(--line)] bg-[var(--bg-surface)] p-4 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-2">
          {/* Selection tools */}
          <div className="inline-flex rounded-[10px] border border-[var(--line)] bg-[var(--bg-canvas)] p-1">
            {(
              [
                { id: 'pointer', label: 'Select', icon: MousePointer2 },
                { id: 'box', label: 'Box', icon: BoxSelect },
                { id: 'lasso', label: 'Lasso', icon: Lasso },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTool(id)}
                className={[
                  'inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] px-3 py-1.5 text-[13px] font-medium transition',
                  tool === id
                    ? 'bg-[var(--bg-ink)] text-white'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]',
                ].join(' ')}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.7} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* Edge layers */}
          <div className="flex flex-wrap items-center gap-1.5 pl-1 text-[12px]">
            <button
              type="button"
              onClick={() => setShowSemantic((v) => !v)}
              className={[
                'cursor-pointer rounded-[6px] border px-2.5 py-1 font-medium',
                showSemantic
                  ? 'border-[var(--accent-pine)] bg-[var(--accent-pine-soft)] text-[var(--accent-pine)]'
                  : 'border-[var(--line)] text-[var(--ink-muted)]',
              ].join(' ')}
            >
              Semantic
            </button>
            <button
              type="button"
              onClick={() => setShowDomain((v) => !v)}
              className={[
                'cursor-pointer rounded-[6px] border px-2.5 py-1 font-medium',
                showDomain
                  ? 'border-[var(--accent-amber)] bg-[#f7efe0] text-[#7b550e]'
                  : 'border-[var(--line)] text-[var(--ink-muted)]',
              ].join(' ')}
            >
              Domain
            </button>
            <button
              type="button"
              onClick={() => setShowGroup((v) => !v)}
              className={[
                'cursor-pointer rounded-[6px] border px-2.5 py-1 font-medium',
                showGroup
                  ? 'border-[var(--bg-ink)] bg-[var(--bg-inset)] text-[var(--ink-primary)]'
                  : 'border-[var(--line)] text-[var(--ink-muted)]',
              ].join(' ')}
            >
              Groups
            </button>
          </div>
        </div>

        {/* Auto-grouper + Zoom controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 pr-2">
            <span className="text-[12px] text-[var(--ink-muted)]">Link</span>
            <input
              type="range"
              min={0.14}
              max={0.45}
              step={0.02}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              className="tabline-slider w-20"
            />
            <span className="font-mono-tech w-9 text-[12px] text-[var(--ink-secondary)]">
              {threshold.toFixed(2)}
            </span>
          </div>

          <select
            aria-label="Auto-grouping provider"
            value={autoMethod}
            onChange={(e) => setAutoMethod(e.target.value as ClusterMethod)}
            className="rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink-primary)]"
          >
            <option value="hybrid">Hybrid (TF-IDF)</option>
            <option value="decisions">Gemini Decisions</option>
            <option value="embeddings">Gemini Vectors</option>
            <option value="domain">Domain</option>
          </select>

          <button
            type="button"
            disabled={busy}
            onClick={() => onAutoGroup(autoMethod)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--accent-pine)] px-3 py-1.5 text-[12px] font-medium text-white transition hover:brightness-110 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.7} />
            <span>{busy ? 'Grouping...' : 'Auto-group'}</span>
          </button>

          <div className="inline-flex items-center gap-1 rounded-[8px] border border-[var(--line)] bg-[var(--bg-canvas)] p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.15).toFixed(2)))}
              title="Zoom out"
              className="cursor-pointer rounded p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)]"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.9, +(z + 0.15).toFixed(2)))}
              title="Zoom in"
              className="cursor-pointer rounded p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)]"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPinnedPositions({});
              }}
              title="Reset layout"
              className="cursor-pointer rounded p-1 text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Interactive selection & naming bar */}
      {selectedTabs.length > 0 && (
        <form
          onSubmit={handleCreateGroup}
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--accent-pine)] bg-[var(--accent-pine-soft)]/70 px-4 py-3"
        >
          <div className="flex flex-wrap items-center gap-3">
            <span className="tabular-nums text-[13px] font-semibold text-[var(--accent-pine)]">
              {selectedTabs.length} selected · {formatMemoryInline(selectedMemoryMb)}
            </span>
            <div className="flex items-center gap-1">
              {selectedBrowsers.map((b) => (
                <BrowserIcon key={b} browser={b} size={15} />
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={groupDraft}
              onChange={(e) => setGroupDraft(e.target.value)}
              placeholder="Name this group..."
              className="w-[190px] rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px]"
            />
            <button
              type="button"
              onClick={() => void handleAutoName()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--accent-pine)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--accent-pine)] hover:bg-white"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Auto-name</span>
            </button>
            <button
              type="submit"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] bg-[var(--bg-ink)] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[var(--accent-pine)]"
            >
              <Tag className="h-3.5 w-3.5" />
              <span>Create group</span>
            </button>
            <button
              type="button"
              onClick={() => onSuspendTabs(Array.from(selectedIds))}
              className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--line-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--ink-primary)]"
            >
              <MoonStar className="h-3.5 w-3.5" />
              <span>Suspend</span>
            </button>
            <button
              type="button"
              onClick={() => onUngroup(Array.from(selectedIds))}
              className="cursor-pointer rounded-[8px] px-2 py-1.5 text-[12px] font-medium text-[var(--ink-secondary)] hover:underline"
            >
              Ungroup
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              aria-label="Clear selection"
              className="cursor-pointer rounded p-1 text-[var(--ink-secondary)] hover:bg-white/60"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </form>
      )}

      {/* Main Knowledge Graph SVG canvas */}
      <section className="drafting-grid relative mt-4 overflow-hidden rounded-[var(--radius-xl)] border border-[var(--line)] bg-[var(--bg-surface)]">
        <div className="pointer-events-none absolute left-4 top-3 z-10 flex flex-wrap items-center gap-3 text-[12px] text-[var(--ink-muted)]">
          <span>
            {tool === 'lasso'
              ? 'Drag a freehand loop around tabs to select'
              : tool === 'box'
              ? 'Drag a rectangle over tabs to select'
              : 'Click or drag tabs; hold Shift to multi-select'}
          </span>
          <span className="tabular-nums">
            · {nodes.length} nodes · {edges.length} links · {hulls.length} groups
          </span>
        </div>

        <svg
          ref={svgRef}
          viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          className={[
            'h-[540px] w-full select-none touch-none md:h-[600px]',
            tool === 'lasso' ? 'cursor-crosshair' : tool === 'box' ? 'cursor-crosshair' : 'cursor-default',
          ].join(' ')}
        >
          {/* Named group convex hulls */}
          {hulls.map((hull) => (
            <g key={hull.name}>
              <polygon
                points={hull.points.map((p) => `${p.x},${p.y}`).join(' ')}
                fill={hull.color}
                fillOpacity="0.09"
                stroke={hull.color}
                strokeWidth="1.5"
                strokeOpacity="0.55"
                strokeLinejoin="round"
              />
              <rect
                x={hull.cx - Math.max(58, hull.name.length * 4.2)}
                y={Math.min(...hull.points.map((p) => p.y)) - 22}
                width={Math.max(116, hull.name.length * 8.4)}
                height="20"
                rx="6"
                fill={hull.color}
              />
              <text
                x={hull.cx}
                y={Math.min(...hull.points.map((p) => p.y)) - 8.5}
                textAnchor="middle"
                fontSize="11"
                fontWeight="600"
                fill="#ffffff"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {hull.name} ({hull.count})
              </text>
            </g>
          ))}

          {/* Topic edges */}
          {edges.map((edge) => {
            const a = nodeById.get(edge.source);
            const b = nodeById.get(edge.target);
            if (!a || !b) return null;
            const highlighted = selectedIds.has(a.id) || selectedIds.has(b.id);
            const stroke =
              edge.kind === 'group'
                ? groupColor(edge.label)
                : edge.kind === 'domain'
                ? '#b8821d'
                : '#204e46';
            return (
              <line
                key={edge.id}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={stroke}
                strokeWidth={edge.kind === 'group' ? 2 : highlighted ? 1.8 : 1.1}
                strokeOpacity={highlighted ? 0.78 : edge.kind === 'group' ? 0.48 : 0.24}
                strokeDasharray={
                  edge.kind === 'semantic' ? '4 4' : edge.kind === 'domain' ? '2 3' : undefined
                }
              />
            );
          })}

          {/* Tab nodes */}
          {nodes.map((node) => {
            const isSelected = selectedIds.has(node.id);
            const showLabel = isSelected || zoom >= 1.15 || !node.group;
            const shortTitle =
              node.tab.domain.replace(/^www\./, '').slice(0, 18);
            const ringColor = isSelected
              ? '#204e46'
              : node.tab.duplicateOf
              ? '#d14d2b'
              : node.group
              ? groupColor(node.group)
              : '#c8c4b8';

            return (
              <g
                key={node.id}
                data-node-id={node.id}
                transform={`translate(${node.x},${node.y})`}
                onPointerDown={(e) => handleNodePointerDown(e, node.id)}
                className="cursor-pointer"
              >
                <title>{`${node.tab.title} (${formatBrowserName(node.tab.browser)} · ${formatMemoryInline(node.tab.estMemoryMb)})`}</title>
                {isSelected && (
                  <circle
                    r={node.radius + 6}
                    fill="#204e46"
                    fillOpacity="0.14"
                    stroke="#204e46"
                    strokeWidth="2"
                  />
                )}
                <circle
                  r={node.radius}
                  fill="#ffffff"
                  stroke={ringColor}
                  strokeWidth={isSelected ? 2.4 : node.tab.duplicateOf ? 2 : 1.5}
                  strokeDasharray={node.tab.discarded ? '3 2' : undefined}
                />
                <foreignObject
                  x={-9}
                  y={-9}
                  width="18"
                  height="18"
                  className="pointer-events-none"
                >
                  <div className="flex h-[18px] w-[18px] items-center justify-center">
                    <BrowserIcon browser={node.tab.browser} size={17} />
                  </div>
                </foreignObject>
                {showLabel && (
                  <text
                    y={node.radius + 12}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight={isSelected ? '600' : '500'}
                    fill={isSelected ? '#161614' : '#5e5c54'}
                    fontFamily="JetBrains Mono, monospace"
                    className="pointer-events-none"
                  >
                    {shortTitle}
                  </text>
                )}
              </g>
            );
          })}

          {/* Active box selection marquee */}
          {boxStart && boxEnd && (
            <rect
              x={Math.min(boxStart.x, boxEnd.x)}
              y={Math.min(boxStart.y, boxEnd.y)}
              width={Math.abs(boxEnd.x - boxStart.x)}
              height={Math.abs(boxEnd.y - boxStart.y)}
              fill="#204e46"
              fillOpacity="0.1"
              stroke="#204e46"
              strokeWidth="1.5"
              strokeDasharray="5 3"
            />
          )}

          {/* Active freehand lasso path */}
          {lassoPoints.length > 1 && (
            <polygon
              points={lassoPoints.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="#204e46"
              fillOpacity="0.12"
              stroke="#204e46"
              strokeWidth="2"
              strokeDasharray="5 3"
            />
          )}
        </svg>
      </section>

      {/* Active group summary chips below canvas */}
      {hulls.length > 0 && (
        <section className="mt-4 flex flex-wrap gap-2">
          {hulls.map((hull) => (
            <button
              key={hull.name}
              type="button"
              onClick={() => {
                const ids = nodes.filter((n) => n.group === hull.name).map((n) => n.id);
                setSelectedIds(new Set(ids));
              }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-3 py-1.5 text-[13px] font-medium text-[var(--ink-primary)] hover:border-[var(--line-strong)]"
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: hull.color }} />
              <span>{hull.name}</span>
              <span className="tabular-nums text-[12px] text-[var(--ink-muted)]">
                {hull.count} tabs · {formatMemoryInline(hull.memoryMb)}
              </span>
            </button>
          ))}
        </section>
      )}

      {selectedTabs.length === 1 && (
        <div className="mt-3 text-[12px] text-[var(--ink-muted)]">
          Selected: <strong className="text-[var(--ink-primary)]">{selectedTabs[0].title}</strong> ({formatBrowserName(selectedTabs[0].browser)} · {selectedTabs[0].domain})
        </div>
      )}
    </div>
  );
}
