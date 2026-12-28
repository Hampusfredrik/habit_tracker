import { describe, expect, it, beforeAll } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../App';
import { sv } from '../i18n/sv';
import { db } from '../db';
import { saveRoutine } from '../data/routines';
import { startOfDay } from '../lib/dates';

// React needs this flag to run act() outside a test framework integration.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

beforeAll(() => {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

/** Wait (up to 3 s) until the element's text contains `text`; data loads asynchronously from IndexedDB. */
async function waitForText(el: HTMLElement, text: string) {
  const until = Date.now() + 3000;
  while (!el.textContent?.includes(text) && Date.now() < until) await flush();
  expect(el.textContent).toContain(text);
}

describe('App shell', () => {
  it('shows a Swedish empty state on every tab', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => root.render(<App />));
    await flush();

    const tabs = Array.from(el.querySelectorAll<HTMLButtonElement>('nav.tabbar button'));
    expect(tabs.map((b) => b.textContent)).toEqual([sv.tabs.routines, sv.tabs.trackers, sv.tabs.todo, sv.tabs.overview, sv.tabs.settings]);

    await waitForText(el, sv.empty.routinesTitle);
    expect(el.textContent).toContain(sv.header.today);

    await act(async () => tabs[1].click());
    await flush();
    await waitForText(el, sv.empty.trackersTitle);
    expect(location.hash).toBe('#/trackers');

    await act(async () => tabs[2].click());
    await flush();
    await waitForText(el, sv.todo.emptyTitle);
    expect(location.hash).toBe('#/attgora');

    await act(async () => tabs[3].click());
    await flush();
    await waitForText(el, sv.empty.overviewTitle);

    await act(async () => tabs[4].click());
    await flush();
    await waitForText(el, sv.settings.syncOff);

    await act(async () => root.unmount());
  });

  it('switches to dark mode from Settings', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    location.hash = '#/installningar';
    const root = createRoot(el);
    await act(async () => root.render(<App />));
    await flush();
    const dark = Array.from(el.querySelectorAll('button')).find((b) => b.textContent === sv.settings.themeDark)!;
    await act(async () => dark.click());
    expect(document.documentElement.classList.contains('ht-dark')).toBe(true);
    expect(dark.getAttribute('aria-pressed')).toBe('true');
    await act(async () => root.unmount());
  });

  it('opens the edit sheet when the row is tapped, and only checks off via the checkbox', async () => {
    location.hash = '#/rutiner';
    await saveRoutine({ name: 'Testvana', days: [0, 1, 2, 3, 4, 5, 6], target: 1, times: null, paused: false }, startOfDay(new Date()));
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => root.render(<App />));
    await waitForText(el, 'Testvana');
    const checks = async () => (await db.routineChecks.toArray()).filter((c) => c.done && !c.deleted_at).length;

    const row = el.querySelector<HTMLButtonElement>(`button[aria-label="${sv.routines.ariaEdit('Testvana')}"]`)!;
    await act(async () => row.click());
    await waitForText(document.body, sv.sheet.editRoutine);
    expect(await checks()).toBe(0);
    await act(async () => root.unmount());

    const el2 = document.createElement('div');
    document.body.appendChild(el2);
    const root2 = createRoot(el2);
    await act(async () => root2.render(<App />));
    await waitForText(el2, 'Testvana');
    const box = el2.querySelector<HTMLButtonElement>(`button[aria-label="${sv.routines.ariaNotDone('Testvana')}"]`)!;
    await act(async () => box.click());
    const until = Date.now() + 3000;
    while ((await checks()) === 0 && Date.now() < until) await flush();
    expect(await checks()).toBe(1);
    await act(async () => root2.unmount());
  });
});
