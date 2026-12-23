import { describe, expect, it } from 'vitest';
import {
  buildGraphEdges,
  buildGroupHulls,
  computeGraphLayout,
  pointInPolygon,
  selectNodesInBox,
  selectNodesInLasso,
  suggestLocalGroupName,
} from './graph';
import { sampleTabs } from './mockData';

describe('knowledge graph geometry & selection', () => {
  it('selects nodes inside a box marquee', () => {
    const tabs = sampleTabs().slice(0, 4);
    const nodes = [
      { id: 'a', tab: tabs[0], x: 50, y: 50, radius: 12, group: null },
      { id: 'b', tab: tabs[1], x: 150, y: 120, radius: 12, group: null },
      { id: 'c', tab: tabs[2], x: 400, y: 400, radius: 12, group: null },
    ];
    expect(selectNodesInBox(nodes, 0, 0, 200, 200)).toEqual(['a', 'b']);
  });

  it('selects nodes inside a freehand lasso polygon', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 200, y: 200 },
      { x: 0, y: 200 },
    ];
    expect(pointInPolygon({ x: 100, y: 100 }, square)).toBe(true);
    expect(pointInPolygon({ x: 260, y: 100 }, square)).toBe(false);

    const tabs = sampleTabs().slice(0, 3);
    const nodes = [
      { id: 'in', tab: tabs[0], x: 80, y: 90, radius: 12, group: null },
      { id: 'out', tab: tabs[1], x: 320, y: 90, radius: 12, group: null },
    ];
    expect(selectNodesInLasso(nodes, square)).toEqual(['in']);
  });

  it('builds semantic and domain edges plus deterministic layout hulls', () => {
    const tabs = sampleTabs().slice(0, 12).map((t, i) => ({
      ...t,
      groupName: i < 3 ? 'Tauri Core' : null,
    }));
    const edges = buildGraphEdges(tabs, {
      showSemantic: true,
      showDomain: true,
      showGroup: true,
      semanticThreshold: 0.2,
    });
    expect(edges.length).toBeGreaterThan(3);

    const nodes = computeGraphLayout(tabs, edges, 960, 560);
    expect(nodes).toHaveLength(12);
    const hulls = buildGroupHulls(nodes);
    expect(hulls).toHaveLength(1);
    expect(hulls[0].name).toBe('Tauri Core');
    expect(suggestLocalGroupName(tabs.slice(0, 3)).length).toBeGreaterThan(2);
  });
});
