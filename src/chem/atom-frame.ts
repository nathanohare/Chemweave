// An atom's surroundings in space, for what is drawn on it in perspective (an orbital): the plane its
// bonds lie in, and a frame made by a few atoms that says which way something points on a structure
// however it is turned. In the drawing's own frame: x right, y down the page, z toward the reader
// (Atom.depth), in points.

import type { Doc, Pin } from '../model';
import { cross3, type V3 } from './perspective';

const minus = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** A vector of length one the same way; null for one with no length. */
export const unit3 = (a: V3): V3 | null => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-9 && Number.isFinite(l) ? [a[0] / l, a[1] / l, a[2] / l] : null; };
const place = (doc: Doc, id: number): V3 | null => { const a = doc.atoms.get(id); return a ? [a.x, a.y, a.depth ?? 0] : null; };

/**
 * Whether an atom or one bonded to it has a place in depth: it is on a structure turned in perspective. Not on one that
 * is all in one plane with the page, a flat molecule turned over (180°) with the Perspective tools, which is as flat as before.
 */
export function inPerspective(doc: Doc, id: number): boolean {
  const near = [doc.atoms.get(id), ...doc.neighbors(id)].flatMap((a) => (a ? [a] : []));
  if (!near.some((a) => a.depth !== undefined)) return false;
  const level = near[0].depth ?? 0, flat = LEVEL * doc.style.bondLength, off = (a: { depth?: number }) => Math.abs((a.depth ?? 0) - level) > flat;
  return near.some(off) || [...doc.fragmentOf(id)].some((x) => off(doc.atoms.get(x)!));
}
/** The most that two atoms of a flat molecule differ in depth, in bond lengths: rounding only. */
const LEVEL = 1e-3;

/** The frame a pin's atoms make in space (chem/pins.ts makes the same one on the page): along the first bond, across it toward the third atom, and square to both. */
function frame3(doc: Doc, ref: readonly number[]): [V3, V3, V3] | null {
  const o = place(doc, ref[0]), p = ref[1] === undefined ? null : place(doc, ref[1]);
  if (!o) return null;
  const u = p ? unit3(minus(p, o)) : [1, 0, 0] as V3;
  if (!u) return null;
  const q = ref[2] === undefined ? null : place(doc, ref[2]);
  let v: V3 | null = null;
  if (q) { const d = minus(q, o), k = dot3(d, u), side = minus(d, [u[0] * k, u[1] * k, u[2] * k]); if (Math.hypot(...side) > 1e-3 * Math.hypot(...d)) v = unit3(side); }
  v ??= unit3([-u[1], u[0], 0]) ?? [0, 1, 0];
  return [u, v, cross3(u, v)];
}

/** A direction on the page and out of it, in the terms of a pin's atoms. */
export function intoFrame(doc: Doc, pin: Pin, d: V3): number[] | null {
  const f = frame3(doc, pin.ref);
  return f && f.map((a) => Math.round(dot3(a, d) * 1e6) / 1e6 || 0);
}

/** Where such a direction points now. */
export function outOfFrame(doc: Doc, pin: Pin, l: readonly number[]): V3 | null {
  const f = frame3(doc, pin.ref);
  return f && l.length === 3 ? unit3([0, 1, 2].map((i) => f[0][i] * l[0] + f[1][i] * l[1] + f[2][i] * l[2]) as V3) : null;
}

/**
 * Square to the plane an atom's bonds lie in (the way its p orbital points), on either side; null
 * when nothing says. The end of a double bond takes the plane of the atom it is bonded to.
 */
export function atomNormal(doc: Doc, id: number): V3 | null {
  return planeOf(doc, id) ?? doc.neighbors(id).map((n) => planeOf(doc, n.id)).find((n) => n) ?? null;
}

function planeOf(doc: Doc, id: number): V3 | null {
  const o = place(doc, id);
  if (!o) return null;
  const d = doc.neighbors(id).map((n) => unit3(minus(place(doc, n.id)!, o))).filter((x): x is V3 => !!x);
  let sum: V3 = [0, 0, 0];
  for (let i = 0; i < d.length; i++) for (let j = i + 1; j < d.length; j++) {
    const c = cross3(d[i], d[j]), s = dot3(c, sum) < 0 ? -1 : 1;
    sum = [sum[0] + s * c[0], sum[1] + s * c[1], sum[2] + s * c[2]];
  }
  // (a straight chain, as at an alkyne, has no plane of its own)
  return Math.hypot(...sum) > 0.08 ? unit3(sum) : null;
}

/** Away from an atom's bonds, all of them taken together (the way its lone pair or hybrid points); null where they cancel out, as round a flat center. */
export function awayFromBonds(doc: Doc, id: number): V3 | null {
  const o = place(doc, id);
  if (!o) return null;
  const s: V3 = [0, 0, 0];
  for (const n of doc.neighbors(id)) { const u = unit3(minus(place(doc, n.id)!, o)); if (u) for (let i = 0; i < 3; i++) s[i] -= u[i]; }
  return Math.hypot(...s) > 0.1 ? unit3(s) : null;
}

/**
 * Square to an atom's bond, as near to facing the reader as can be: the way a p orbital points where
 * nothing tells the plane (ethylene, C≡O). Null with no bond, or one seen end-on.
 * (The multiple bond is the one it is square to where the atom has others, the hydrogens of an
 * ethylene drawn out: square to a C–H would lean the lobes over the double bond.)
 */
export function facingBond(doc: Doc, id: number): V3 | null {
  const near = [...(doc.adj.get(id) ?? [])].map((b) => doc.bonds.get(b)!).filter(Boolean);
  const pi = near.find((b) => b.order > 1), of = pi ? doc.atoms.get(pi.a1 === id ? pi.a2 : pi.a1) : undefined;
  const o = place(doc, id), n = of ?? doc.neighbors(id)[0], u = o && n && unit3(minus(place(doc, n.id)!, o));
  return u && Math.abs(u[2]) < 0.999 ? unit3([-u[2] * u[0], -u[2] * u[1], 1 - u[2] * u[2]]) : null;
}
