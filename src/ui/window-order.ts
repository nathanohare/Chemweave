// Windows that stay open beside the work (the Periodic Table, the Knowledge Base, a sheet's tool
// windows, floating boxes) go in front of each other as they are opened or clicked, the newest on
// top. Modal windows are above the page anyway, and menus and pop-ups (from 60 up) stay above these.

import { onWindowOpen } from './window-open';

const WINDOWS = 'dialog, .float-box';
const LOWEST = 45, HIGHEST = 59;

/** The windows brought to the front, the last one in front. */
let order: HTMLElement[] = [];

const beside = (w: HTMLElement) => w.matches(WINDOWS) && !w.classList.contains('is-modal') && !w.classList.contains('embedded');

/** Put a window that stays open beside the work in front of the others. */
export function bringToFront(w: HTMLElement): void {
  if (!beside(w) || order[order.length - 1] === w) return;
  order = [...order.filter((x) => x !== w && x.isConnected), w];
  order.forEach((x, i) => { x.style.zIndex = String(Math.min(HIGHEST, LOWEST + i)); });
}

/** Keep the windows in order from now on (once, at start-up). */
export function watchWindowOrder(): void {
  onWindowOpen(bringToFront);
  for (const type of ['pointerdown', 'focusin'] as const) {
    document.addEventListener(type, (e) => {
      const w = e.target instanceof Element ? e.target.closest<HTMLElement>(WINDOWS) : null;
      if (w && !w.closest('.is-modal')) bringToFront(w);
    }, true);
  }
}
