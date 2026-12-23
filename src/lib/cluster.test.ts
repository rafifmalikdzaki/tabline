import { describe, expect, it } from 'vitest';
import { canonicalizeUrl, extractDomain, markDuplicates, runClusteringLocal } from './cluster';
import { sampleRules, sampleTabs } from './mockData';

describe('clustering engine', () => {
  it('strips tracking parameters and fragments when canonicalizing URLs', () => {
    const a = canonicalizeUrl('https://github.com/rusqlite/rusqlite?utm_source=search#readme');
    const b = canonicalizeUrl('https://github.com/rusqlite/rusqlite');
    expect(a).toBe(b);
  });

  it('extracts registrable domain including two-part TLDs', () => {
    expect(extractDomain('https://v2.tauri.app/security/capabilities/')).toBe('tauri.app');
    expect(extractDomain('https://www.bbc.co.uk/news')).toBe('bbc.co.uk');
  });

  it('marks exact duplicate tabs across browsers', () => {
    const tabs = markDuplicates(sampleTabs());
    const dups = tabs.filter((t) => t.duplicateOf !== null);
    expect(dups.length).toBeGreaterThanOrEqual(2);
  });

  it('produces hybrid clusters covering a majority of sample tabs', () => {
    const result = runClusteringLocal(
      sampleTabs(),
      sampleRules(),
      { method: 'hybrid', similarityThreshold: 0.24, minGroupSize: 2 },
      45
    );
    expect(result.clusters.length).toBeGreaterThanOrEqual(5);
    expect(result.groupedTabs).toBeGreaterThan(20);
    expect(result.groupedTabs + result.ungroupedTabs.length).toBe(result.totalTabs);
  });
});
