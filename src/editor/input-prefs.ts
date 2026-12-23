// Settings ▸ Canvas Page and Navigation ▸ Mouse wheel and arrow keys: what the wheel does over a drawing, and how far
// the arrow keys move what is selected.

export interface NudgePrefs {
  /** An arrow key's step, in points. */
  small: number;
  /** Shift and an arrow key's step, in points. */
  large: number;
  /** They move charts, pictures and shapes on a sheet and pen strokes on a page as well (off: 1 pixel, and 10 with Shift). */
  pages: boolean;
}

export const DEFAULT_NUDGE: NudgePrefs = { small: 1, large: 10, pages: false };
export const NUDGE_MIN = 0.1, NUDGE_MAX = 500;

/** A nudge distance as typed or saved, to a hundredth of a point and within its range; `usual` for anything that is no distance. */
export function nudgeStep(v: unknown, usual: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return n > 0 && isFinite(n) ? Math.round(Math.min(NUDGE_MAX, Math.max(NUDGE_MIN, n)) * 100) / 100 : usual;
}

export function parseNudge(raw: unknown): NudgePrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { small: nudgeStep(r.small, DEFAULT_NUDGE.small), large: nudgeStep(r.large, DEFAULT_NUDGE.large), pages: r.pages === true };
}

/**
 * What the wheel does on its own over a drawing; Ctrl (⌘ on a Mac) with it does the other. `zoom-all`: it zooms
 * documents and sheets as well.
 */
export type WheelDoes = 'scroll' | 'zoom' | 'zoom-all';
export const WHEEL_DOES: readonly WheelDoes[] = ['scroll', 'zoom', 'zoom-all'];

/**
 * Whether a turn of the wheel zooms. A pinch on a trackpad comes as a wheel with Ctrl that no key is held for: it always
 * zooms. Shift scrolls sideways either way, and so does a turn that is mostly sideways (a tilted wheel, two fingers across
 * a trackpad): it has no zoom in it.
 */
export function wheelZooms(does: WheelDoes, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; deltaX: number; deltaY: number }, ctrlHeld: boolean): boolean {
  const key = e.metaKey || (e.ctrlKey && ctrlHeld);
  if (does === 'scroll') return e.ctrlKey || e.metaKey;
  return (e.ctrlKey && !key) || (!key && !e.shiftKey && Math.abs(e.deltaX) <= Math.abs(e.deltaY));
}

/** What documents and sheets ask of these settings; the app sets it, and without it they are as they come. */
const pageInput: { nudge: () => NudgePrefs; wheel: () => WheelDoes } = { nudge: () => DEFAULT_NUDGE, wheel: () => 'scroll' };

/** The Ctrl key itself is down: a trackpad's pinch comes as a wheel with Ctrl, and no key. */
let ctrlHeld = false, tracking = false;
export function ctrlIsHeld(): boolean { return ctrlHeld; }

/** Follow the Ctrl key from now on (asked for once or often). */
export function trackCtrl(): void {
  if (tracking) return;
  tracking = true;
  // (seen before anything can take the key)
  for (const type of ['keydown', 'keyup'] as const) window.addEventListener(type, (e) => { ctrlHeld = e.ctrlKey || (e.key === 'Control' && type === 'keydown'); }, true);
  // (and one pressed or let go while another window had the keys)
  for (const type of ['pointermove', 'pointerdown'] as const) window.addEventListener(type, (e) => { ctrlHeld = e.ctrlKey; }, { capture: true, passive: true });
  window.addEventListener('blur', () => { ctrlHeld = false; });
}

/** Documents and sheets go by these settings from now on. */
export function setPageInput(nudge: () => NudgePrefs, wheel: () => WheelDoes): void {
  Object.assign(pageInput, { nudge, wheel });
  trackCtrl();
}

/** An arrow key's step on a sheet or a page, in pixels at 100% (0.75 pt each). */
export function pageNudge(shift: boolean): number {
  const n = pageInput.nudge();
  return n.pages ? ((shift ? n.large : n.small) * 96) / 72 : shift ? 10 : 1;
}

/**
 * What a turn of the wheel over a document or a sheet does: zoom, scroll it by hand (Ctrl held, which a browser would
 * zoom its own page for), or null to leave it to the browser. `follows` false for a view that keeps the scrolling wheel
 * whatever the setting: a preview, or pages the wheel turns.
 */
export function pageWheel(e: WheelEvent, follows = true): 'zoom' | 'scroll' | null {
  const key = e.ctrlKey || e.metaKey;
  if (!follows || pageInput.wheel() !== 'zoom-all') return key ? 'zoom' : null;
  return wheelZooms('zoom', e, ctrlHeld) ? 'zoom' : key ? 'scroll' : null;
}

/** Whether the wheel alone zooms documents and sheets. */
export const wheelZoomsPages = (): boolean => pageInput.wheel() === 'zoom-all';

/** How much bigger a turn of the wheel makes a document or a sheet: by how far it turned, a line of it as 16 pixels. */
export const wheelFactor = (e: WheelEvent): number => Math.exp(-e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1) * 0.0015);

/** How far a turn of the wheel scrolls an element, across and down, in pixels (Shift: across). */
export function wheelBy(e: WheelEvent, el: { clientWidth: number; clientHeight: number }): [number, number] {
  const kx = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1, ky = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1;
  return e.shiftKey ? [(Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX * kx : e.deltaY * kx), 0] : [e.deltaX * kx, e.deltaY * ky];
}
