import { describe, expect, it } from 'vitest';
import { fuzzySearchTabs, levenshtein } from './fuzzy';
import { sampleTabs } from './mockData';

describe('fuzzy search', () => {
  it('computes edit distance accurately', () => {
    expect(levenshtein('sqlite', 'sqllite')).toBe(1);
    expect(levenshtein('tauri', 'taurii')).toBe(1);
    expect(levenshtein('chrome', 'chrome')).toBe(0);
  });

  it('finds tabs even with misspelled queries', () => {
    const tabs = sampleTabs();
    const sqliteHits = fuzzySearchTabs(tabs, 'sqllite');
    expect(sqliteHits.length).toBeGreaterThan(0);
    expect(sqliteHits[0].tab.url.toLowerCase()).toContain('sqlite');
    expect(sqliteHits[0].matchReasons.some((r) => r.startsWith('fuzzy:'))).toBe(true);

    const tauriHits = fuzzySearchTabs(tabs, 'taurii');
    expect(tauriHits.length).toBeGreaterThan(0);
    expect(tauriHits[0].tab.title.toLowerCase()).toContain('tauri');
  });
});
