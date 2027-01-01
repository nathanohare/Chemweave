// The coefficients written beside the atoms of a π orbital (PiTag.coef): on the atoms it draws nothing on, so that
// a small coefficient is not taken for none, or on every atom. They look like the predicted NMR shifts on
// the drawing (ui/nmr-panel.ts), but are parts of the orbital's object, saved and printed with it.

import type { Atom, Doc, OrbitalTag, Pin, Shape } from '../model';
import type { Rect, Vec } from '../geom';
import { carbonCharge } from '../render/carbon-charge';
import { arialWidth } from '../text-metrics';
import { ringsAmong } from './aromatic';
import { labelGap, labelRects, shapeCentre } from './orbitals';
import { lobeRects, roomOf } from './lobe-room';
import { flatten, isPathId, pathDef } from '../design/geo';
import { SHEET_EDGES } from './pi-surface';

/** The gray of the numbers. */
export const COEF_INK = '#555555';
/** Their size for a label size: 5.5 pt beside 10 pt labels, smaller than an atom number, so that they stay in the background. */
export const coefSize = (labelSize: number): number => Math.round(0.55 * labelSize * 100) / 100;

/** A coefficient as it is written: two decimals, with a real minus sign, and no sign on a zero. */
export const coefText = (c: number): string => { const t = Math.abs(c).toFixed(2); return c < 0 && Number(t) ? `−${t}` : t; };

/** The text of a number, all its runs. */
export const markText = (s: Pick<Shape, 'text'>): string => s.text?.runs.map((r) => r.text).join('') ?? '';

/** Whether a number is where it was moved to by hand, not where it was put (PiTag.at). */
export function movedByHand(s: Pick<Shape, 'orb' | 'pin'>): boolean {
  const at = s.orb?.pi?.at, now = s.pin?.at;
  return !!at && !!now && Math.hypot(at[0] - now.x, at[1] - now.y) > 0.02;
}
/** A number's tag, saying that it was put where its pin holds it. */
export const putThere = (orb: OrbitalTag, pin: Pin): OrbitalTag => ({ ...orb, pi: { ...orb.pi!, at: [Math.round(pin.at.x * 1e4) / 1e4, Math.round(pin.at.y * 1e4) / 1e4] } });

/** What a number is made of, for its text: in the font, size and color of `like`, another one, where given. */
export const coefShape = (doc: Doc, text: string, like?: Pick<Shape, 'text'>): CoefShape => {
  const { text: _, ...own } = like?.text?.runs.find((r) => r.text) ?? { text, size: coefSize(doc.style.labelSize), color: COEF_INK };
  return coefBox(doc, { runs: [{ ...own, text }], ...(like?.text?.paras ? { paras: like.text.paras } : {}) });
};
type CoefShape = Omit<Shape, 'id'> & { text: NonNullable<Shape['text']> };

/** The shape round a number's text, about (0, 0): with no line and no fill. */
export function coefBox(doc: Doc, text: NonNullable<Shape['text']>): CoefShape {
  const { w, h } = textSize(doc, text);
  // (a shape's text keeps 6% off each side, and the font may be a little wider than Arial)
  const x = (w * 1.12 + 1) / 0.88 / 2, y = (h * 1.7) / 0.88 / 2;
  return { kind: 'geo', geo: 'rect', x1: -x, y1: -y, x2: x, y2: y, filled: false, lineWidth: 0, text };
}

function textSize(doc: Doc, text: NonNullable<Shape['text']>): { w: number; h: number } {
  let w = 0, h = 0;
  for (const r of text.runs) { const size = r.size ?? doc.style.captionSize; w += arialWidth(r.text, size, r.bold); h = Math.max(h, 0.72 * size); }
  return { w, h };
}

/**
 * Whether a shape is the outline of a blended surface that is drawn: a sheet's silhouette (its other
 * edges are the light on it, within that outline), not hidden, and with a fill or a line of its own.
 */
export const showsSheet = (s: Pick<Shape, 'kind' | 'orb' | 'hidden' | 'filled' | 'lineWidth'>): boolean =>
  s.kind === 'geo' && !s.hidden && s.orb?.pi?.sheet !== undefined && s.orb.pi.sheet % SHEET_EDGES === 0 && (!!s.filled || s.lineWidth !== 0);

/**
 * A blended surface drawn on the page, as the polygons it fills: nothing for a shape that isn’t one
 * of several closed curves. Mirrored and turned as the shape is, as a drawing of one turned by hand.
 */
export function sheetOutlines(s: Pick<Shape, 'geo' | 'x1' | 'y1' | 'x2' | 'y2' | 'rot' | 'flipH' | 'flipV'>): Vec[][] {
  const w = s.x2 - s.x1, h = s.y2 - s.y1;
  if (!isPathId(s.geo) || !(w > 0) || !(h > 0)) return [];
  const mid = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }, a = ((s.rot ?? 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const at = (p: Vec): Vec => {
    const x = (s.flipH ? s.x2 - p.x : s.x1 + p.x) - mid.x, y = (s.flipV ? s.y2 - p.y : s.y1 + p.y) - mid.y;
    return a ? { x: mid.x + x * cos - y * sin, y: mid.y + x * sin + y * cos } : { x: mid.x + x, y: mid.y + y };
  };
  return flatten(pathDef(s.geo).draw(w, h).body, 6).filter((l) => l.length > 2).map((l) => l.map(at));
}

/** One number to place: its atom, its shape about (0, 0), and where it was from its atom, if it was there; `fixed`: put there by hand. */
export interface CoefLabel { atom: number; shape: Pick<Shape, 'text'>; was?: Vec; fixed?: boolean }

/** How far off its atom a number may start, clear of the atom's label, in bond lengths. */
const ROOMS = [0.2, 0.45, 0.75, 1.1, 1.5, 2, 2.6, 3.3];

/**
 * Where each number's middle goes: where it was, unless a bond, a label or a lobe is there now that wasn't put under it by hand; else beside its
 * atom, in the widest space round it, outside its rings and away from the middle of the system. `surfaces`: the outlines of a blended one.
 * The lobes and numbers of the drawing's other orbitals are kept clear of too; `own`: this one's number.
 */
export function placeCoefs(doc: Doc, labels: CoefLabel[], atoms: readonly number[], lobes: readonly (Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2' | 'rot'> & { on?: number })[], surfaces: readonly Vec[][] = [], own?: number): Vec[] {
  if (!labels.length) return [];
  const others = [...doc.shapes.values()].filter((s) => s.orb && s.orb.id !== own && s.kind === 'geo' && !s.hidden && s.orb.pi?.sheet === undefined);
  lobes = [...lobes, ...others.filter((s) => !s.orb!.pi?.mark && (s.filled || s.lineWidth !== 0)).map((s) => ({ ...s, on: s.pin?.on === 'atom' ? s.pin.ref[0] : undefined }))];
  const L = doc.style.bondLength, pad = 1.2 * Math.max(1, doc.style.lineWidth), taken: Rect[] = [];
  const mid = atoms.map((id) => doc.atoms.get(id)!).reduce((t, a) => ({ x: t.x + a.x / atoms.length, y: t.y + a.y / atoms.length }), { x: 0, y: 0 });
  const label = new Map<number, Rect[]>(), labelOf = (a: Atom) => { let l = label.get(a.id); if (!l) label.set(a.id, (l = [...labelRects(doc, a, roomOf(doc, a, lobes)), ...(a.charge && !a.hideCharge && a.z === 6 && !a.label ? [signBox(carbonCharge(doc, a))] : [])])); return l; };
  // (the blended surfaces of the drawing's other orbitals count as this one's do: a number on one can't be read)
  const theirSheets = [...doc.shapes.values()].filter((s) => s.orb && s.orb.id !== own && showsSheet(s));
  const over = [...surfaces, ...theirSheets.flatMap(sheetOutlines)].map((l) => ({ l, x1: Math.min(...l.map((p) => p.x)), y1: Math.min(...l.map((p) => p.y)), x2: Math.max(...l.map((p) => p.x)), y2: Math.max(...l.map((p) => p.y)) }));
  const signs = [...doc.shapes.values()].filter((s) => s.kind === 'symbol').map(shapeCentre);
  const solid = lobes.flatMap((s) => { const a = (s.on === undefined ? undefined : doc.atoms.get(s.on)) ?? shapeCentre(s); return lobeRects(s, a).map((r): Rect => ({ x1: r.x1 + a.x - 1, y1: r.y1 + a.y - 1, x2: r.x2 + a.x + 1, y2: r.y2 + a.y + 1 })).reduce<{ all: Rect; parts: Rect[] }[]>((l, r, i) => { if (!i) return [{ all: { ...r }, parts: [r] }]; const { all, parts } = l[0]; all.x1 = Math.min(all.x1, r.x1); all.y1 = Math.min(all.y1, r.y1); all.x2 = Math.max(all.x2, r.x2); all.y2 = Math.max(all.y2, r.y2); parts.push(r); return l; }, []); });
  for (const s of others) if (s.orb!.pi?.mark && markText(s)) { const c = shapeCentre(s), { w, h } = textSize(doc, s.text!); taken.push({ x1: c.x - w / 2, y1: c.y - h / 2, x2: c.x + w / 2, y2: c.y + h / 2 }); }
  const boxOf = (l: CoefLabel): ((at: Vec) => Rect) => { const { w, h } = textSize(doc, l.shape.text!); return (at) => ({ x1: at.x - w / 2, y1: at.y - h / 2, x2: at.x + w / 2, y2: at.y + h / 2 }); };
  /** What there is within `far` of a point, and how much of it is under a number there: each thing counts once. */
  const near = (c0: Vec, far: number): { atoms: Vec[]; under: (b: Rect) => number } => {
    const close = doc.atomsNear(c0, far + 2 * L), lines = [...new Set(close.flatMap((a) => doc.adj.get(a.id) ?? []))].map((id) => { const b = doc.bonds.get(id)!; return [doc.atoms.get(b.a1)!, doc.atoms.get(b.a2)!] as const; });
    const labels = close.flatMap(labelOf), round = solid.filter(({ all }) => all.x1 < c0.x + far && all.x2 > c0.x - far && all.y1 < c0.y + far && all.y2 > c0.y - far);
    return { atoms: close, under: (b) => {
      const within = (p: Vec, room: number) => p.x > b.x1 - room && p.x < b.x2 + room && p.y > b.y1 - room && p.y < b.y2 + room;
      let n = taken.filter((t) => t.x1 < b.x2 + 1 && t.x2 > b.x1 - 1 && t.y1 < b.y2 + 1 && t.y2 > b.y1 - 1).length + signs.filter((p) => within(p, 2)).length;
      for (const r of labels) if (r.x1 < b.x2 + 1 && r.x2 > b.x1 - 1 && r.y1 < b.y2 + 1 && r.y2 > b.y1 - 1) n++;
      for (const [p, q] of lines) if (crosses(p, q, b, pad)) n++;
      const hits = (r: Rect) => r.x1 < b.x2 && r.x2 > b.x1 && r.y1 < b.y2 && r.y2 > b.y1;
      for (const s of round) if (hits(s.all) && s.parts.some(hits)) n++;
      // (a shaded surface counts as a lobe does, its own orbital's and another's alike: a number on one is hard to read)
      for (const s of over) if (s.x1 < b.x2 && s.x2 > b.x1 && s.y1 < b.y2 && s.y2 > b.y1 && [b.x1, (b.x1 + b.x2) / 2, b.x2].some((x) => [b.y1, b.y2].some((y) => inside({ x, y }, s.l)))) { n++; break; }
      return n;
    } };
  };
  const out: Vec[] = Array(labels.length), todo: number[] = [];
  // (first those put somewhere by hand, which stay, so the others keep clear of them)
  for (const i of [...labels.keys()].sort((p, q) => Number(!labels[p].fixed) - Number(!labels[q].fixed) || p - q)) {
    const l = labels[i], a = doc.atoms.get(l.atom)!, at = l.was && { x: a.x + l.was.x, y: a.y + l.was.y }, box = at && boxOf(l)(at);
    if (!at || !box || (!l.fixed && near(at, box.x2 - at.x).under(box))) { todo.push(i); continue; }
    out[i] = at;
    taken.push(box);
  }
  // (each atom's own bonds, not only the system's: a ring may be only partly in it)
  const around = [...new Set(todo.flatMap((i) => doc.adj.get(labels[i].atom) ?? []))], rings = around.length ? ringsAmong(doc, around).map((r) => r.map((id) => doc.atoms.get(id)!)) : [];
  for (const i of todo) {
    const l = labels[i], a = doc.atoms.get(l.atom)!, gap = labelGap(doc, l.atom), bonds = doc.neighbors(l.atom).map((n) => Math.atan2(n.y - a.y, n.x - a.x));
    const away = Math.hypot(a.x - mid.x, a.y - mid.y) > 0.05 * L ? Math.atan2(a.y - mid.y, a.x - mid.x) : -Math.PI / 2, box = boxOf(l), zero = box({ x: 0, y: 0 }), here = near(a, 4 * L + 2 * zero.x2);
    let best = a as Vec, least = Infinity;
    // (nearer its own atom than any other, or it would be read as that one's; from its first bond on, so that the same drawing rotated has them in the same places)
    for (let k = 0; k < 24; k++) {
      const t = (bonds[0] ?? away) + (k * Math.PI) / 12, cos = Math.cos(t), sin = Math.sin(t), open = Math.min(Math.PI, ...bonds.map((u) => Math.abs(Math.atan2(Math.sin(t - u), Math.cos(t - u)))));
      const reach = Math.min(Math.abs(cos) > 1e-6 ? zero.x2 / Math.abs(cos) : Infinity, Math.abs(sin) > 1e-6 ? zero.y2 / Math.abs(sin) : Infinity);
      for (const room of ROOMS) {
        const d = gap({ x: cos, y: sin }) + room * L + reach, at = { x: a.x + cos * d, y: a.y + sin * d };
        const own = Math.hypot(at.x - a.x, at.y - a.y);
        let cost = 3 * room + 0.5 * (1 - Math.cos(t - away)) + 1.5 * Math.max(0, 1 - open / (Math.PI / 3));
        // (farther out is no better)
        if (cost >= least - 1e-6) break;
        if (rings.some((r) => inside(at, r))) cost += 4;
        if (here.atoms.some((o) => o !== a && Math.hypot(at.x - o.x, at.y - o.y) < own)) cost += 8;
        if (cost < least - 1e-6) cost += 30 * here.under(box(at));
        if (cost < least - 1e-6) { least = cost; best = at; }
      }
    }
    out[i] = best;
    taken.push(box(best));
  }
  return out;
}

const signBox = ({ at, size }: { at: Vec; size: number }): Rect => ({ x1: at.x - 0.35 * size, y1: at.y - 0.35 * size, x2: at.x + 0.35 * size, y2: at.y + 0.35 * size });

/**
 * The line from a number to its atom, for one that is not right beside it: moved by hand, or put where there was room.
 * From the edge of the number to the atom's bonds or label; null where the number is beside its atom.
 */
export function coefLeader(doc: Doc, s: Shape): [Vec, Vec] | null {
  const a = s.orb?.pi?.mark && s.text && s.pin?.on === 'atom' ? doc.atoms.get(s.pin.ref[0]) : undefined;
  if (!a) return null;
  const c = shapeCentre(s), d = Math.hypot(c.x - a.x, c.y - a.y), u = { x: (c.x - a.x) / (d || 1), y: (c.y - a.y) / (d || 1) }, { w, h } = textSize(doc, s.text!);
  const from = labelGap(doc, a.id)(u), to = d - Math.min(Math.abs(u.x) > 1e-6 ? w / 2 / Math.abs(u.x) : Infinity, Math.abs(u.y) > 1e-6 ? h / 2 / Math.abs(u.y) : Infinity) - 1;
  return to - from > 0.35 * doc.style.bondLength ? [{ x: a.x + u.x * to, y: a.y + u.y * to }, { x: a.x + u.x * from, y: a.y + u.y * from }] : null;
}

/** Whether a line comes within `pad` of a box (the part of it inside the box's sides: Liang and Barsky's clipping). */
function crosses(p: Vec, q: Vec, b: Rect, pad: number): boolean {
  let from = 0, to = 1;
  for (const [at, d, lo, hi] of [[p.x, q.x - p.x, b.x1 - pad, b.x2 + pad], [p.y, q.y - p.y, b.y1 - pad, b.y2 + pad]]) {
    if (Math.abs(d) < 1e-9) { if (at < lo || at > hi) return false; continue; }
    const u = (lo - at) / d, v = (hi - at) / d;
    from = Math.max(from, Math.min(u, v));
    to = Math.min(to, Math.max(u, v));
  }
  return from <= to;
}

const inside = (p: Vec, ring: readonly Vec[]): boolean => {
  let odd = false;
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; if (a.y > p.y !== b.y > p.y && p.x < a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y)) odd = !odd; });
  return odd;
};
