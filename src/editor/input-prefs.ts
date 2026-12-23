// Settings ▸ Canvas Page and Navigation ▸ Mouse wheel and arrow keys: what the wheel does over a drawing, and how far
// the arrow keys move what is selected.

export interface NudgePrefs {
  /** An arrow key's step, in points. */
  small: number;
  /** Shift and an arrow key's step, in points. */
  large: number;
}

export const DEFAULT_NUDGE: NudgePrefs = { small: 1, large: 10 };
export const NUDGE_MIN = 0.01, NUDGE_MAX = 500;

/** A nudge distance as typed or saved, to a hundredth of a point and within its range; `usual` for anything that is no distance. */
export function nudgeStep(v: unknown, usual: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return n > 0 && isFinite(n) ? Math.round(Math.min(NUDGE_MAX, Math.max(NUDGE_MIN, n)) * 100) / 100 : usual;
}

export function parseNudge(raw: unknown): NudgePrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { small: nudgeStep(r.small, DEFAULT_NUDGE.small), large: nudgeStep(r.large, DEFAULT_NUDGE.large) };
}

/** What the wheel does on its own over a drawing; Ctrl (⌘ on a Mac) with it does the other. */
export type WheelDoes = 'scroll' | 'zoom';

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
