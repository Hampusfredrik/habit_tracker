// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { sv } from '../i18n/sv';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const URL_A = 'https://example.test/functions/v1/habit_widget?token=' + 'a'.repeat(64);
const calls: string[] = [];
vi.mock('../sync/widget', () => ({
  widgetCodeMadeAt: async () => null,
  newWidgetLink: async () => { calls.push('new'); return URL_A; },
  removeWidgetLink: async () => { calls.push('remove'); },
}));

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 10)); });
const button = (el: HTMLElement, text: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === text)!;

describe('WidgetCard', () => {
  it('makes a link, shows it once, asks before replacing or removing it', async () => {
    const { WidgetCard } = await import('../components/WidgetCard');
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    await act(async () => root.render(<WidgetCard />));
    await flush();
    expect(el.textContent).toContain(sv.widget.none);

    await act(async () => button(el, sv.widget.create).click());
    await flush();
    expect((el.querySelector('input.widget-url') as HTMLInputElement).value).toBe(URL_A);
    expect(el.textContent).toContain(sv.widget.showOnce);

    // Replacing asks first.
    await act(async () => button(el, sv.widget.renew).click());
    expect(calls).toEqual(['new']);
    expect(el.textContent).toContain(sv.widget.renewHint);

    // Removing asks first, then turns it off.
    await act(async () => button(el, sv.widget.remove).click());
    await act(async () => button(el, sv.widget.confirmRemove).click());
    await flush();
    expect(calls).toEqual(['new', 'remove']);
    expect(el.textContent).toContain(sv.widget.none);
    expect(el.querySelector('input.widget-url')).toBeNull();
    root.unmount();
  });
});
