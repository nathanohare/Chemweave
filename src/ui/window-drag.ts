// Moving a window that floats beside the work (the User Guide, What's New) by its title bar.

import { dragPress } from './drag-press';
import { placeAboveFoot } from './float-box';

/** How much of a window's width stays on the screen, in pixels, to drag it back by. */
const LEAST_W = 80;

/**
 * Put `el` where all of it that can be is on the screen and above the status bar again, once the app
 * has been made smaller. `least` is the height it keeps above the bar.
 */
export function keepOnScreen(el: HTMLElement, least: number): void {
  const r = el.getBoundingClientRect();
  // (one never dragged is held by its right edge, and follows by itself)
  if (el.style.left) el.style.left = `${Math.max(0, Math.min(r.left, innerWidth - LEAST_W, Math.max(0, innerWidth - r.width)))}px`;
  placeAboveFoot(el, r.top, least);
}

/** Drag `el` by `head`, keeping `least` pixels of its height above the status bar. */
export function dragByHead(head: HTMLElement, el: HTMLElement, least: number): void {
  head.addEventListener('pointerdown', (e) => {
    // (the main button only: a right-click, or Control-click on a Mac, doesn't carry the window along)
    if (!dragPress(e) || (e.target as HTMLElement).closest('button, input')) return;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    head.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => {
      el.style.left = `${Math.max(0, Math.min(innerWidth - LEAST_W, m.clientX - dx))}px`;
      placeAboveFoot(el, m.clientY - dy, least);
      el.style.right = 'auto';
    };
    // (a drag the browser takes over, as a touch gesture, ends in pointercancel and not pointerup)
    const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); };
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', up);
    head.addEventListener('pointercancel', up);
  });
}

/** With less than this, in pixels, a guide window's list of contents is a row over its page, and the Settings window's list is narrow. */
export const NARROW = 620;

/** Marks a window with a list of pages (its width is changed from its corner) `narrow` while there is little room beside the list. */
export function listByRoom(el: HTMLElement): void {
  if (typeof ResizeObserver === 'undefined') return;
  new ResizeObserver(() => { if (el.clientWidth) el.classList.toggle('narrow', el.clientWidth < NARROW); }).observe(el);
}
