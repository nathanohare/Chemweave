// A right-click menu over text (a document's page, a text box being typed in), put at the point
// clicked: over everything, inside the window and scrolling when it is taller than the window, and
// with the arrow keys moving through its items (laptop bench: in a short window the menu was cut
// off at the bottom of the document area, out of reach).

import { keyForWindowOver } from './window-drop';

/**
 * Show `menu` at (x, y) in its window; Escape calls `close`. Returns what to call when the menu
 * closes. The keys stay in `field`, the text being typed in: the arrows go through the items, Enter runs
 * the one they are at, and any other key (Shift+Enter too) goes to the text as before.
 */
export function placeTextMenu(menu: HTMLElement, x: number, y: number, field: HTMLElement, doc: Document = document, close?: () => void): () => void {
  const win = doc.defaultView ?? window;
  menu.classList.add('at-point');
  // (the field names the menu, so that a screen reader says the item the arrow keys are at)
  menu.id ||= 'text-menu';
  field.setAttribute('aria-controls', menu.id);
  doc.body.append(menu);
  // kept inside the window, now and when the window changes size (Interface Size zooms it)
  const place = () => {
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = `${Math.max(4, Math.min(x, win.innerWidth - w - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, win.innerHeight - h - 4))}px`;
  };
  place();
  let at: HTMLButtonElement | null = null;
  /** The item the pointer was moved to last: the arrow keys go on from there. */
  let over: HTMLButtonElement | null = null;
  const unmark = () => {
    at?.classList.remove('at');
    at?.removeAttribute('id');
    at = null;
    menu.classList.remove('by-keys');
    field.removeAttribute('aria-activedescendant');
  };
  // one item is marked: the one the pointer is moved to, or the one the arrow keys are at. (The browser also says that the
  // pointer moved when the menu scrolls under it: then it is where it was)
  let seen = { x, y };
  menu.addEventListener('pointermove', (e) => {
    if (e.clientX === seen.x && e.clientY === seen.y) return;
    seen = { x: e.clientX, y: e.clientY };
    unmark();
    over = (e.target as Element).closest<HTMLButtonElement>('button:not(:disabled)');
  });
  const keys = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    if (keyForWindowOver(e, menu, doc)) return;
    if (e.key === 'Escape' && close) {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Enter' && at && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      at.click();
      return;
    }
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const list = [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    if (!list.length) return;
    e.preventDefault();
    e.stopPropagation();
    const from = at ?? over, i = from ? list.indexOf(from) : -1;
    const down = e.key === 'ArrowDown';
    const next = i < 0 ? (down ? 0 : list.length - 1) : (i + (down ? 1 : -1) + list.length) % list.length;
    unmark();
    at = list[next];
    at.classList.add('at');
    menu.classList.add('by-keys');
    at.id = 'text-menu-item';
    field.setAttribute('aria-activedescendant', at.id);
    at.scrollIntoView?.({ block: 'nearest' });
  };
  doc.addEventListener('keydown', keys, true);
  win.addEventListener('resize', place);
  return () => { field.removeAttribute('aria-activedescendant'); field.removeAttribute('aria-controls'); doc.removeEventListener('keydown', keys, true); win.removeEventListener('resize', place); };
}
