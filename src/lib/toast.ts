// A short message at the bottom of the screen, optionally with one action
// (e.g. "Ångra" after deleting something). One at a time; a new one replaces it.

import { useSyncExternalStore } from 'react';

export interface Toast {
  id: number;
  text: string;
  action?: { label: string; run: () => void | Promise<void> };
}

const SHOW_MS = 2600;
const SHOW_WITH_ACTION_MS = 5000;

let current: Toast | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function showToast(text: string, action?: Toast['action']): void {
  clearTimeout(timer);
  current = { id: nextId++, text, action };
  emit();
  timer = setTimeout(hideToast, action ? SHOW_WITH_ACTION_MS : SHOW_MS);
}

export function hideToast(): void {
  clearTimeout(timer);
  current = null;
  emit();
}

export function useToast(): Toast | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
