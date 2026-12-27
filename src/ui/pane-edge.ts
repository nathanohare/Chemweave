// The edge between a pane and the page beside it: dragged with the pointer, moved with the arrow
// keys, and double-clicked for the usual width. The Reviewing Pane, the chart pane and the Live
// Preview all have one (si-review.ts, chart-editor.ts, si-mode.ts): they differ in what they do
// with the width and where they keep it, so each gives this its own `width`, `shown` and `set`.

import { dragPress } from './drag-press';

/** How far an arrow key moves the edge, and how far Page Up and Page Down do: a line and a card of text. */
export const EDGE_STEP = 16;
export const EDGE_PAGE = 64;
/** The keys that move the edge: the only ones whose keyup keeps a width. */
const EDGE_KEYS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'];

export interface PaneEdge {
  /** The edge itself: a narrow strip along the pane's side. */
  grip: HTMLElement;
  /** The pane, for the right-hand side a drag measures from. */
  pane: HTMLElement;
  /** What the pane is called, as the rest of the app calls it ("Reviewing Pane"). */
  name: string;
  /** The width it was given, in pixels (null: the usual one, which the style sheet says). */
  width(): number | null;
  /** How wide the pane is on the screen now, for the first key press after the usual width. */
  shown(): number;
  /** The width this one would be: held to what there is room for. */
  held(px: number): number;
  /**
   * Show it. `moving`: a drag or a held key that is still going; `ended`: it is settled, so it is kept on this
   * computer as well; `cancelled`: the browser called the drag off, so the width is as it was and nothing is kept.
   */
  set(px: number | null, how: 'moving' | 'ended' | 'cancelled'): void;
  /** Whether the edge can be moved at all now (the pane is folded, or has all the width). */
  isFixed?(): boolean;
}

/**
 * Set up such an edge. The keyboard moves it as well as the pointer: a pane whose width can only be
 * dragged can't be sized without a mouse (the keyboard walk of R10, docs/developers.md).
 */
export function paneEdge(it: PaneEdge): void {
  const { grip, pane } = it;
  grip.setAttribute('role', 'separator');
  grip.setAttribute('aria-orientation', 'vertical');
  grip.setAttribute('aria-label', `Width of the ${it.name}`);
  grip.tabIndex = 0;
  grip.dataset.key = 'grip';
  // (kept, so that a pane that puts its own words there while the edge can't be moved can put these back)
  grip.dataset.tip = `Drag, or use the arrow keys, Home and End, to change the width of the ${it.name} (double-click: the usual width)`;
  grip.title = grip.dataset.tip;
  const isFixed = (): boolean => !!it.isFixed?.();
  const told = (px: number | null, how: 'moving' | 'ended' | 'cancelled'): void => {
    it.set(px, how);
    grip.setAttribute('aria-valuenow', String(Math.round(it.width() ?? it.shown())));
    grip.setAttribute('aria-valuemin', String(Math.round(it.held(0))));
    grip.setAttribute('aria-valuemax', String(Math.round(it.held(Number.MAX_SAFE_INTEGER))));
  };
  const fixedNow = (): boolean => { if (!isFixed()) { grip.removeAttribute('aria-disabled'); return false; } grip.setAttribute('aria-disabled', 'true'); return true; };
  grip.addEventListener('dblclick', () => { if (!fixedNow()) told(null, 'ended'); });
  // (only the keys that move it: Tab onto the edge, or any other key, keeps nothing and so can't write
  // the width this window holds the pane to over the wider one this computer remembers)
  grip.addEventListener('keyup', (e) => { if (EDGE_KEYS.includes(e.key) && !isFixed()) told(it.width(), 'ended'); });
  grip.addEventListener('keydown', (e) => {
    if (fixedNow() || e.altKey || e.ctrlKey || e.metaKey) return;
    const by = e.key === 'ArrowLeft' ? -EDGE_STEP : e.key === 'ArrowRight' ? EDGE_STEP : e.key === 'PageUp' ? -EDGE_PAGE : e.key === 'PageDown' ? EDGE_PAGE : 0;
    // (the pane is to the right of its edge, so the left arrow makes it wider; a key held down is kept on this
    // computer when it is let go, as the end of a drag is, instead of at every repeat)
    if (by) { e.preventDefault(); told(it.held((it.width() ?? it.shown()) - by), e.repeat ? 'moving' : 'ended'); return; }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); told(e.key === 'Home' ? null : it.held(Number.MAX_SAFE_INTEGER), 'ended'); }
  });
  grip.addEventListener('pointerdown', (e) => {
    if (!dragPress(e)) return;
    e.preventDefault();
    if (fixedNow()) return;
    // (a drag leaves the edge ready for the arrow keys)
    grip.focus();
    grip.setPointerCapture(e.pointerId);
    const right = pane.getBoundingClientRect().right, was = it.width();
    const move = (ev: PointerEvent): void => told(it.held(right - ev.clientX), 'moving');
    const up = (ev: Event): void => {
      grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up); grip.removeEventListener('lostpointercapture', up);
      // (a drag the browser called off, or one whose edge was drawn again under the pointer, leaves the width as it was)
      if (ev.type === 'pointerup') told(it.width(), 'ended'); else told(was, 'cancelled');
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
    // (the pane drew itself again mid-drag, so the edge is another element now and the drag is over)
    grip.addEventListener('lostpointercapture', up);
  });
  told(it.width(), 'moving');
}
