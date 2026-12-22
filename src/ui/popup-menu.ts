// A small menu at a point (a sheet's or document's right-click menus, a gallery card's menu).

import { popupHost } from './popup-host';
import { keyForWindowOver } from './window-drop';

/** Takes the menu showing now away, with everything it listens to. */
let dismissShown: (() => void) | null = null;

/** Takes the pop-up menu showing now away, with the keys and resizes it listens to (for a gallery that opens in its place). */
export function dismissPopupMenu(): void {
  dismissShown?.();
  document.querySelector('.popup-menu')?.remove();
}

/**
 * A pop-up of the caller's own (a color gallery, a filter's list) goes away at a click outside it or Escape, which goes no
 * further: it doesn't also reach the cells or page underneath, and the keys go back where they were. Called before
 * the pop-up takes the focus. Returns what stops listening, for a pop-up taken away another way.
 */
export function closeOutside(m: HTMLElement): () => void {
  const back = document.activeElement;
  const off = () => {
    document.removeEventListener('pointerdown', close, true);
    document.removeEventListener('keydown', close, true);
  };
  const close = (e: Event) => {
    // (one of its buttons took it away already: this Escape or click is for something else)
    if (!m.isConnected) { off(); return; }
    if (e instanceof KeyboardEvent && (e.key !== 'Escape' || keyForWindowOver(e, m))) return;
    if (e instanceof PointerEvent && m.contains(e.target as Node)) return;
    const inside = m.contains(document.activeElement);
    off();
    m.remove();
    if (!(e instanceof KeyboardEvent)) return;
    e.preventDefault();
    e.stopPropagation();
    if (inside && back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
  };
  setTimeout(() => { if (!m.isConnected) return; document.addEventListener('pointerdown', close, true); document.addEventListener('keydown', close, true); });
  return off;
}

/** A small menu at a point: [label, action, enabled?] items, null for a line. */
export function popupMenu(x: number, y: number, items: ([string, () => void, boolean?, string?] | null)[], opts: { asTyped?: boolean } = {}): HTMLDivElement {
  dismissPopupMenu();
  // where the keys went before (a document's caret, a sheet's cell): Escape goes back there
  const back = document.activeElement;
  const m = document.createElement('div');
  m.className = 'menu popup-menu';
  m.setAttribute('role', 'menu');
  // (an item whose words start with a tick is a checked item, its tick in the column every item of the
  // menu then leaves free, so their words line up; not beside pictures, which have that place)
  // (`asTyped`: the words are the person's own, such as a list's entries, where a tick is part of them)
  const pics = !!opts.asTyped || items.some((it) => it?.[3]);
  for (const it of items) {
    if (!it) { m.append(document.createElement('hr')); continue; }
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    if (!pics && it[0].startsWith('✓ ')) {
      b.setAttribute('role', 'menuitemcheckbox');
      b.setAttribute('aria-checked', 'true');
      const name = document.createElement('span');
      name.textContent = it[0].slice(2);
      b.append(name);
    } else b.textContent = it[0];
    if (it[3]) { const ic = document.createElement('span'); ic.className = 'pm-ic'; ic.innerHTML = it[3]; b.prepend(ic); }
    b.disabled = it[2] === false;
    b.addEventListener('click', () => { dismiss(); it[1](); });
    m.append(b);
  }
  // inside a window open over the page (the top layer), so it shows over that window
  popupHost().append(m);
  // kept inside the window, now and when the window changes size (Interface Size zooms it)
  const place = () => {
    if (!m.isConnected) { removeEventListener('resize', place); return; }
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
    m.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
  };
  place();
  addEventListener('resize', place);
  // (however the menu goes away, it stops listening: a later Escape belongs to whatever the item opened)
  function dismiss(): void {
    m.remove();
    document.removeEventListener('pointerdown', close, true);
    document.removeEventListener('keydown', close, true);
    removeEventListener('resize', place);
    if (dismissShown === dismiss) dismissShown = null;
  }
  dismissShown = dismiss;
  function close(e: Event): void {
    if (e instanceof KeyboardEvent && (e.key !== 'Escape' || keyForWindowOver(e, m))) return;
    if (e instanceof PointerEvent && m.contains(e.target as Node)) return;
    dismiss();
    if (e instanceof KeyboardEvent) {
      // Escape only closes the menu: it doesn't also reach the page underneath
      e.preventDefault();
      e.stopPropagation();
      if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
    }
  }
  setTimeout(() => {
    if (!m.isConnected) return;
    document.addEventListener('pointerdown', close, true);
    document.addEventListener('keydown', close, true);
  });
  m.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  m.addEventListener('keydown', (e) => {
    const list = [...m.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
  });
  return m;
}
