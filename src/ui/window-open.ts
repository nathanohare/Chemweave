// A window of the program has opened: a modal window (every showModal, src/ui/modal-guard.ts), a
// tool window (src/ui/tool-window.ts) or a floating box (src/ui/float-box.ts). What sits over the
// drawing and would be left under the window listens here: the welcome card is put away (not closed
// for good) when any window opens, instead of each window putting it away itself.

import { bringToFront } from './window-order';

const listeners = new Set<(w: HTMLElement) => void>();

/** Be told when a window opens. Returns a function that stops it. */
export function onWindowOpen(f: (w: HTMLElement) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Say a window has opened. One that stays open beside the work goes in front of the others. */
export function windowOpened(w: HTMLElement): void {
  bringToFront(w);
  for (const f of [...listeners]) {
    try { f(w); } catch { /* a listener's own problem stops no window opening */ }
  }
}
