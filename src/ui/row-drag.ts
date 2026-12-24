// Dragging a row up or down a list by its grip (Settings ▸ Analysis, the Analysis panel's
// customize mode): the pointer is followed with a line where the row would go, and letting go
// moves it there. Pointer events rather than the browser's drag and drop, which the desktop app
// takes for dropping files.

import { dragPress } from './drag-press';

/**
 * Start dragging `row`, one of `rows()` (in order down the page), from a press on its grip. On
 * letting go, `drop(from, to)` gets its old place and the place it goes (both in that list, `to`
 * counted before the row is taken out); a press that doesn't move does nothing.
 */
export function dragRow(e: PointerEvent, row: HTMLElement, rows: () => HTMLElement[], drop: (from: number, to: number) => void, /** Across, for columns. */ axis: 'x' | 'y' = 'y'): void {
  // (the main button only: Control-click on a Mac is its right-click)
  if (!dragPress(e)) return;
  e.preventDefault();
  const grip = e.currentTarget as HTMLElement | null;
  grip?.setPointerCapture?.(e.pointerId);
  const all = rows();
  const from = all.indexOf(row);
  if (from < 0) return;
  const along = (ev: PointerEvent) => (axis === 'x' ? ev.clientX : ev.clientY), y0 = along(e);
  const [before, after] = axis === 'x' ? ['col-drop-before', 'col-drop-after'] : ['row-drop-before', 'row-drop-after'];
  let moved = false;
  let to = from;
  const mark = (at: number) => {
    for (const r of all) r.classList.remove(before, after);
    if (at === from || at === from + 1) return;
    if (at < all.length) all[at].classList.add(before);
    else all[all.length - 1].classList.add(after);
  };
  const move = (ev: PointerEvent) => {
    if (!moved && Math.abs(along(ev) - y0) < 4) return;
    moved = true;
    row.classList.add('row-dragging');
    to = all.length;
    for (let i = 0; i < all.length; i++) {
      const b = all[i].getBoundingClientRect();
      if (axis === 'x' ? ev.clientX < b.left + b.width / 2 : ev.clientY < b.top + b.height / 2) { to = i; break; }
    }
    mark(to);
    // (a list longer than its box scrolls along)
    all[Math.min(to, all.length - 1)].scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  };
  const end = () => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', cancel, true);
    row.classList.remove('row-dragging');
    mark(from);
  };
  const up = () => {
    end();
    if (moved && to !== from && to !== from + 1) drop(from, to);
  };
  // a drag the browser took over (a touch gesture, a lost capture) is dropped, not carried out where it was last
  const cancel = () => end();
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', cancel, true);
}

/** `list` with the item at `from` moved to before place `to` (as dragRow gives them). */
export function moved<T>(list: T[], from: number, to: number): T[] {
  const out = list.slice();
  const [x] = out.splice(from, 1);
  out.splice(to > from ? to - 1 : to, 0, x);
  return out;
}
