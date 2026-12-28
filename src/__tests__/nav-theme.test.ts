import { describe, expect, it } from 'vitest';
import { hashForTab, tabFromHash } from '../lib/nav';
import { accentFor, loadThemePref, resolveDark, saveThemePref } from '../lib/theme';

describe('nav', () => {
  it('maps hashes to tabs and falls back to Rutiner', () => {
    expect(tabFromHash('')).toBe('rutiner');
    expect(tabFromHash('#/trackers')).toBe('trackers');
    expect(tabFromHash('#/loggar')).toBe('trackers'); // old name still works
    expect(tabFromHash('#oversikt')).toBe('oversikt');
    expect(tabFromHash('#/installningar?x=1')).toBe('installningar');
    expect(tabFromHash('#/nope')).toBe('rutiner');
    expect(tabFromHash('', true)).toBe('start'); // on a computer: the start page
    expect(tabFromHash('#/start', false)).toBe('start');
    expect(hashForTab('trackers')).toBe('#/trackers');
  });
});

describe('theme', () => {
  it('resolves system/light/dark', () => {
    expect(resolveDark('system', true)).toBe(true);
    expect(resolveDark('system', false)).toBe(false);
    expect(resolveDark('light', true)).toBe(false);
    expect(resolveDark('dark', false)).toBe(true);
  });

  it('persists the preference and ignores junk', () => {
    const m = new Map<string, string>();
    const s = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(loadThemePref(s)).toBe('system');
    saveThemePref('dark', s);
    expect(loadThemePref(s)).toBe('dark');
    m.set('ht.theme', 'purple');
    expect(loadThemePref(s)).toBe('system');
  });

  it('dark mode uses the brighter default accent', () => {
    expect(accentFor(false)).toBe('#2563EB');
    expect(accentFor(true)).toBe('#3B82F6');
  });
});
