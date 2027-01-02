// An orbital's own settings as a file or the clipboard has them (Shape.orb), made sound.

import { MAX_PI_ATOMS } from '../chem/huckel';
import { MOST_SHEETS } from '../chem/pi-surface';
import type { OrbitalTag, Pin, PiTag } from '../model';
import { MAX_OBJECT_ID } from './xml';

/** A direction in space as a file has it: three numbers of a vector of length one, or nothing. */
const unitAxis = (a: unknown): number[] | undefined => (Array.isArray(a) && a.length === 3 && a.every((n) => typeof n === 'number' && Math.abs(n) <= 1.001) && Math.abs(Math.hypot(a[0], a[1], a[2]) - 1) < 0.01 ? [a[0], a[1], a[2]] : undefined);

/** The directions in space a pin holds an orbital in, where a file has sound ones. */
export function pinAxes(p: { dir3?: unknown; right3?: unknown }): Pick<Pin, 'dir3' | 'right3'> {
  const dir3 = unitAxis(p.dir3), right3 = dir3 && unitAxis(p.right3);
  return { ...(dir3 ? { dir3 } : {}), ...(right3 ? { right3 } : {}) };
}

/** An orbital part's tag made sound (whatever a file or script put in it): undefined when it isn't one. */
export function soundOrbitalTag(value: unknown): OrbitalTag | undefined {
  const v = value as Partial<OrbitalTag> | null;
  if (typeof v?.kind !== 'string' || typeof v.look !== 'string' || typeof v.part !== 'number' || !Number.isInteger(v.part) || v.part < 0) return undefined;
  const colours = Array.isArray(v.colours) && v.colours.length === 2 && v.colours.every((c) => typeof c === 'string') ? { colours: v.colours as [string, string] } : {};
  // (an orbital's number is held to the size a file's ids have: a larger or non-integer one is left off, the part read by its order)
  const id = typeof v.id === 'number' && Number.isInteger(v.id) && v.id > 0 && v.id <= MAX_OBJECT_ID ? { id: v.id } : {};
  const up = unitAxis(v.up), right = unitAxis(v.right), pi = soundPiTag(v.pi);
  // (a π system's part with nothing sound about the system is no orbital any more)
  if (v.kind === 'pi' && !pi) return undefined;
  return { kind: v.kind, look: v.look, ...(v.style === 'matte' || v.style === '3d' || (v.style === 'mo' && v.kind === 'pi') ? { style: v.style } : {}), ...(v.flip === true ? { flip: true } : {}), ...colours, part: v.part, ...id, ...(up ? { up } : {}), ...(up && right ? { right } : {}), ...(v.fixed === true ? { fixed: true } : {}), ...(v.front === true ? { front: true } : {}), ...(v.veil === true ? { veil: true } : {}), ...(v.behind === true ? { behind: true } : {}), ...(v.face === true ? { face: true } : {}), ...(typeof v.gap === 'number' && v.gap >= 0 && v.gap <= 1e4 ? { gap: v.gap } : {}), ...(pi ? { pi } : {}) };
}

/** What a π system's part keeps, made sound: undefined without an energy level or a coefficient. */
export function soundPiTag(value: unknown): PiTag | undefined {
  const v = value as Partial<PiTag> | null | undefined;
  const num = (n: unknown, lo: number, hi: number): n is number => typeof n === 'number' && n >= lo && n <= hi, whole = (n: unknown, lo: number, hi: number): n is number => num(n, lo, hi) && Number.isInteger(n);
  if (!v || typeof v !== 'object' || !whole(v.level, -1, MAX_PI_ATOMS) || !num(v.c, -1.001, 1.001)) return undefined;
  const k = Array.isArray(v.k) ? v.k.slice(0, 4 * MAX_PI_ATOMS).filter((b) => Array.isArray(b) && b.length === 3 && whole(b[0], 0, MAX_PI_ATOMS) && whole(b[1], 0, MAX_PI_ATOMS) && num(b[2], -20, 20)) : [];
  return {
    level: v.level, c: v.c, ...(v.side === true ? { side: true } : {}), ...(v.equal === true ? { equal: true } : {}), ...(Array.isArray(v.tone) && v.tone.length === 2 && num(v.tone[0], 0, 1.001) && num(v.tone[1], v.tone[0], 1.001) ? { tone: [v.tone[0], v.tone[1]], ...(v.rel === true ? { rel: true } : {}), ...(num(v.top, 0.05, 1) ? { top: v.top } : {}), ...(Array.isArray(v.ends) && v.ends.length === 4 && v.ends.every((n, i) => num(n, 0, i % 2 ? 0.95 : 1)) ? { ends: v.ends.slice() } : {}) } : {}), ...(v.center === true ? { center: true } : {}), ...(whole(v.rank, 0, 2 * MAX_PI_ATOMS) ? { rank: v.rank } : {}), ...(num(v.cut, 0, 0.9) ? { cut: v.cut } : {}), ...(v.coef === 'none' || v.coef === 'left' || v.coef === 'all' ? { coef: v.coef } : {}), ...(v.mark === true ? { mark: true } : {}), ...(Array.isArray(v.at) && v.at.length === 2 && num(v.at[0], -1e4, 1e4) && num(v.at[1], -1e4, 1e4) ? { at: [v.at[0], v.at[1]] } : {}), ...(v.part === true ? { part: true } : {}), ...(v.off === true ? { off: true } : {}), ...(v.near === true ? { near: true } : {}), ...(Array.isArray(v.scale) && v.scale.length === 2 && num(v.scale[0], 0.5, 1.5) && num(v.scale[1], v.scale[0], 1.5) ? { scale: [v.scale[0], v.scale[1]] } : {}), ...(num(v.all, 0.5, 1.5) ? { all: v.all } : {}), ...(v.sigma === true ? { sigma: true } : {}), ...(num(v.clear, 0, 0.95) ? { clear: v.clear } : {}), ...(num(v.d, -1, 1) ? { d: v.d } : {}),
    ...(whole(v.sheet, 0, MOST_SHEETS - 1) ? { sheet: v.sheet, ...(num(v.size, 0.01, 1e5) && num(v.w, 0.01, 1e6) ? { size: v.size, w: v.w } : {}) } : {}),
    ...(whole(v.e, 0, 2) ? { e: v.e } : {}), ...(num(v.h, -20, 20) ? { h: v.h } : {}), ...(k.length ? { k } : {}), ...(whole(v.electrons, 0, 2 * MAX_PI_ATOMS) ? { electrons: v.electrons } : {}), ...(v.set === 'streitwieser' ? { set: v.set } : {}),
  };
}
