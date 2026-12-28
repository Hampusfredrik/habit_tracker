// Drag and drop by pointer, for fingers and the mouse, without a library.
//
// A finger has to hold still for `hold` ms first (so a swipe still scrolls the
// page); the mouse starts once it has moved a few pixels. While dragging, a
// label follows the pointer, the page is kept from scrolling by the finger and
// scrolls by itself near the top and bottom edge, and the element that would
// take the drop is marked with a class. The click that ends a drag is swallowed.

import type { PointerEvent as ReactPointerEvent } from 'react';

export type DropMark = 'drop-into' | 'drop-before' | 'drop-after';

export interface DragOptions {
  /** Text shown beside the finger while dragging. */
  label: string;
  /** How long a finger must hold still before the drag starts, in ms (0: at once). */
  hold: number;
  /** The element that would take the drop at this point, and how; null if none. */
  target: (under: Element | null, x: number, y: number) => { el: HTMLElement; mark: DropMark } | null;
  drop: (el: HTMLElement, mark: DropMark) => void;
  /** The element that scrolls (for scrolling by itself near its edges). */
  scroller?: HTMLElement | null;
  /** Added to the dragged element while it is dragged. */
  source?: HTMLElement | null;
}

const SLOP = 8; // px a finger may move while holding
const MOUSE_START = 5;
const EDGE = 64; // px from the scroller's edge where it starts to scroll

let active = false;
/** Is a drag going on (for code that would otherwise react to the same pointer). */
export const isDragging = () => active;

export function startDrag(e: ReactPointerEvent, o: DragOptions): void {
  if (e.button !== 0 || active) return;
  const touch = e.pointerType !== 'mouse';
  const id = e.pointerId;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let x = x0;
  let y = y0;
  let state: 'pending' | 'drag' | 'done' = 'pending';
  let ghost: HTMLDivElement | null = null;
  let current: { el: HTMLElement; mark: DropMark } | null = null;
  let timer = 0;
  let frame = 0;

  const unmark = () => {
    if (current) current.el.classList.remove(current.mark);
    current = null;
  };
  const place = () => {
    if (!ghost) return;
    ghost.style.transform = `translate(${x + 14}px, ${y - 22}px)`;
    const found = o.target(document.elementFromPoint(x, y), x, y);
    if (found?.el !== current?.el || found?.mark !== current?.mark) {
      unmark();
      if (found) found.el.classList.add(found.mark);
      current = found;
    }
  };
  const scrollTick = () => {
    if (state !== 'drag') return;
    const s = o.scroller;
    if (s) {
      const r = s.getBoundingClientRect();
      const up = y - r.top < EDGE ? -(EDGE - (y - r.top)) : 0;
      const down = r.bottom - y < EDGE ? EDGE - (r.bottom - y) : 0;
      const step = Math.round((up || down) / 4);
      if (step) {
        s.scrollTop += step;
        place();
      }
    }
    frame = requestAnimationFrame(scrollTick);
  };
  const begin = () => {
    if (state !== 'pending') return;
    state = 'drag';
    active = true;
    navigator.vibrate?.(10);
    ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.textContent = o.label;
    document.body.appendChild(ghost);
    document.body.classList.add('dragging');
    o.source?.classList.add('drag-source');
    window.getSelection()?.removeAllRanges();
    place();
    frame = requestAnimationFrame(scrollTick);
  };
  const end = (dropIt: boolean) => {
    const was = state;
    state = 'done';
    active = false;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('touchmove', onTouchMove);
    window.removeEventListener('contextmenu', onMenu, true);
    if (was !== 'drag') return;
    const target = current;
    unmark();
    ghost?.remove();
    document.body.classList.remove('dragging');
    o.source?.classList.remove('drag-source');
    // The click that follows the drag's pointerup is not a tap.
    const swallow = (ev: Event) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    if (dropIt && target) o.drop(target.el, target.mark);
  };
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    x = ev.clientX;
    y = ev.clientY;
    const moved = Math.hypot(x - x0, y - y0);
    if (state === 'pending') {
      if (!touch && moved > MOUSE_START) begin();
      else if (touch && moved > SLOP && o.hold > 0) end(false); // a swipe: let the page scroll
      return;
    }
    if (state === 'drag') place();
  };
  const onUp = (ev: PointerEvent) => ev.pointerId === id && end(true);
  const onCancel = (ev: PointerEvent) => ev.pointerId === id && end(false);
  // Keeps the finger from scrolling the page while dragging (needs passive: false).
  const onTouchMove = (ev: TouchEvent) => {
    if (state === 'drag') ev.preventDefault();
  };
  // A long press would otherwise open the browser's menu.
  const onMenu = (ev: Event) => {
    if (state !== 'done') ev.preventDefault();
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('touchmove', onTouchMove, { passive: false });
  window.addEventListener('contextmenu', onMenu, true);
  if (touch) {
    if (o.hold > 0) timer = window.setTimeout(begin, o.hold);
    else begin();
  }
}

/** Before or after an element, by which half of it the point is in (left/right half when side by side). */
export function beforeOrAfter(el: Element, x: number, y: number, sideways = false): 'drop-before' | 'drop-after' {
  const r = el.getBoundingClientRect();
  if (sideways) return x < r.left + r.width / 2 ? 'drop-before' : 'drop-after';
  return y < r.top + r.height / 2 ? 'drop-before' : 'drop-after';
}
