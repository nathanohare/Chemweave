// How the 3-D Model window looks and where it stands, kept with the settings.

export type Style3d = 'ball-stick' | 'sticks' | 'wire' | 'spacefill';
export type Background3d = 'gray' | 'white' | 'black';

export interface View3dPrefs {
  style: Style3d;
  /** Every hydrogen, only those on N, O, S and the like (not on carbon), or none. */
  hydrogens: 'all' | 'polar' | 'none';
  /** Element symbols: heteroatoms in Wire and none otherwise (auto), none, every atom but C and H, or every one shown. */
  labels: 'auto' | 'none' | 'hetero' | 'all';
  background: Background3d;
  /** The color carbons are drawn in. */
  carbon: string;
  /** Ring the atoms selected in the drawing. */
  mark: boolean;
  /** Show whatever is selected in the drawing, as the selection changes. */
  follow: boolean;
  /** The conformers and how they are found are unfolded. */
  conformers: boolean;
  /** The built-in 3-D engine optimizes and ranks the force field's conformers (off: the force field's own). */
  engine: boolean;
  /** Only the model and the buttons on it: the rows of controls under it are put away. */
  compact: boolean;
  /** Pinned to the right side of the window. */
  docked: boolean;
  /** The size it was left at (px). */
  w: number;
  h: number;
}

export const DEFAULT_VIEW3D_PREFS: View3dPrefs = {
  style: 'ball-stick', hydrogens: 'all', labels: 'auto', background: 'gray', carbon: '#909090', mark: true, follow: true, conformers: false, engine: true, compact: false, docked: false, w: 400, h: 400,
};

/** The smallest the window can be made. */
export const LEAST_W = 260, LEAST_H = 240;
/** The least height of the compact view: room for the buttons on the model. */
export const LEAST_COMPACT_H = 220;

/** The settings as saved, keeping only what makes sense. */
export function parseView3dPrefs(raw: unknown): View3dPrefs {
  const out = { ...DEFAULT_VIEW3D_PREFS };
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  const pick = <K extends 'style' | 'hydrogens' | 'labels' | 'background'>(k: K, of: readonly View3dPrefs[K][]) => { if (of.includes(r[k] as View3dPrefs[K])) out[k] = r[k] as View3dPrefs[K]; };
  pick('style', ['ball-stick', 'sticks', 'wire', 'spacefill']);
  pick('hydrogens', ['all', 'polar', 'none']);
  pick('labels', ['auto', 'none', 'hetero', 'all']);
  pick('background', ['gray', 'white', 'black']);
  if (typeof r.carbon === 'string' && /^#[0-9a-f]{6}$/i.test(r.carbon)) out.carbon = r.carbon;
  for (const k of ['mark', 'follow', 'conformers', 'engine', 'compact', 'docked'] as const) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean;
  const size = (v: unknown, least: number, was: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(least, Math.min(4000, v))) : was);
  out.w = size(r.w, LEAST_W, out.w);
  out.h = size(r.h, out.compact ? LEAST_COMPACT_H : LEAST_H, out.h);
  return out;
}
