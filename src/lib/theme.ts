export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'ht.theme';

export function loadThemePref(storage: Pick<Storage, 'getItem'> = localStorage): ThemePref {
  const v = storage.getItem(KEY);
  return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
}

export function saveThemePref(pref: ThemePref, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(KEY, pref);
}

export function resolveDark(pref: ThemePref, systemDark: boolean): boolean {
  return pref === 'dark' || (pref === 'system' && systemDark);
}

/** Default accent; in dark mode it becomes #3B82F6 (as in the design). */
export function accentFor(dark: boolean): string {
  return dark ? '#3B82F6' : '#2563EB';
}
