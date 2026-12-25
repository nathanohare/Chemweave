// The edge between a pane and the page beside it: dragged with the pointer, moved with the arrow
// keys, and double-clicked for the usual width. The Reviewing Pane, the chart pane and the Live
// Preview all have one (si-review.ts, chart-editor.ts, si-mode.ts): they differ in what they do
// with the width and where they keep it, so each gives this its own `width` and `set`.

import { dragPress } from './drag-press';

/** How much an arrow key moves the edge, and how much Page Up and Page Down do. */
export const EDGE_STEP = 16;
export const EDGE_PAGE = 64;

export interface PaneEdge {
  /** The edge itself: a narrow strip along the pane's side. */
  grip: HTMLElement;
  /** The pane, for the right-hand side a drag measures from. */
  pane: HTMLElement;
  /** What the pane is called, for what the edge says it does ("Width of the Reviewing Pane"). */
  name: string;
  /** The width now, in points on the screen (null: the usual one, which the style sheet says). */
  width(): number | null;
  /** The width this one would be: held to what there is room for. */
  held(px: number): number;
  /** Show it. `keep`: also keep it on this computer (a drag that is still going does not). */
  set(px: number | null, keep: boolean): void;
  /** Whether the edge can be moved at all now (the pane is folded, or has all the width). */
  isFixed?(): boolean;
}

/**
 * Set up such an edge. The keyboard moves it as well as the pointer, since a pane whose width can
 * only be dragged can't be sized by someone who doesn't use a mouse (docs/ui-style.md, S41).
 */
export function paneEdge(it: PaneEdge): void {
  const { grip, pane } = it;
  grip.setAttribute('role', 'separator');
  grip.setAttribute('aria-orientation', 'vertical');
  grip.setAttribute('aria-label', `Width of the ${it.name}`);
  grip.tabIndex = 0;
  grip.title = `Drag or use the arrow keys to change the ${it.name.toLowerCase()}’s width (double-click: the usual width)`;
  const isFixed = (): boolean => !!it.isFixed?.();
  grip.addEventListener('dblclick', () => { if (!isFixed()) it.set(null, true); });
  grip.addEventListener('keydown', (e) => {
    if (isFixed() || e.altKey || e.ctrlKey || e.metaKey) return;
    const by = e.key === 'ArrowLeft' ? -EDGE_STEP : e.key === 'ArrowRight' ? EDGE_STEP : e.key === 'PageUp' ? -EDGE_PAGE : e.key === 'PageDown' ? EDGE_PAGE : 0;
    // (the pane is to the right of its edge, so the left arrow makes it wider)
    if (by) { e.preventDefault(); it.set(it.held((it.width() ?? pane.getBoundingClientRect().width) - by), true); return; }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); it.set(e.key === 'Home' ? null : it.held(Number.MAX_SAFE_INTEGER), true); }
  });
  grip.addEventListener('pointerdown', (e) => {
    if (isFixed() || !dragPress(e)) return;
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    const right = pane.getBoundingClientRect().right, was = it.width();
    const move = (ev: PointerEvent): void => it.set(it.held(right - ev.clientX), false);
    const up = (ev: PointerEvent): void => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
      // (a drag the browser called off leaves the width as it was: nothing is kept)
      if (ev.type === 'pointercancel') it.set(was, false); else it.set(it.width(), true);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });
}
