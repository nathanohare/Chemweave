// The coefficients written beside the atoms of a π orbital (PiTag.coef): on the atoms it draws nothing on, so that
// a small coefficient is not taken for none, or on every atom. They look like the predicted NMR shifts on
// the drawing (ui/nmr-panel.ts), but are parts of the orbital's object, saved and printed with it.

import type { Doc, Shape } from '../model';
import type { Rect, Vec } from '../geom';
import { numberSize } from '../render/atom-marks';
import { arialWidth } from '../text-metrics';
import { ringsAmong } from './aromatic';
import { hasLabel, labelGap, shapeCentre } from './orbitals';

/** The gray of the numbers. */
export const COEF_INK = '#555555';

/** A coefficient as it is written: two decimals, with a real minus sign, and no sign on a zero. */
export const coefText = (c: number): string => { const t = Math.abs(c).toFixed(2); return c < 0 && Number(t) ? `−${t}` : t; };

/** What a number is made of, for its text; `was`: the one there before, whose font, size and color stay. */
export function coefShape(doc: Doc, text: string, was?: Pick<Shape, 'text'>): Omit<Shape, 'id'> & { text: NonNullable<Shape['text']> } {
  const { text: _, ...own } = was?.text?.runs.find((r) => r.text) ?? { text, size: Math.round(numberSize(doc.style.labelSize) * 100) / 100, color: COEF_INK };
  const { w, h } = textSize(doc, text, own.size, own.bold);
  // (a shape's text keeps 6% off each side, and the font may be a little wider than Arial)
  const x = (w * 1.12 + 1) / 0.88 / 2, y = (h * 1.7) / 0.88 / 2;
  return { kind: 'geo', geo: 'rect', x1: -x, y1: -y, x2: x, y2: y, filled: false, lineWidth: 0, text: { runs: [{ ...own, text }], ...(was?.text?.paras ? { paras: was.text.paras } : {}) } };
}

const textSize = (doc: Doc, text: string, size = doc.style.captionSize, bold = false): { w: number; h: number } => ({ w: arialWidth(text, size, bold), h: 0.72 * size });

/** One number to place: its atom, its shape about (0, 0), and where it was from its atom, if it was there. */
export interface CoefLabel { atom: number; shape: Omit<Shape, 'id'>; was?: Vec }

/**
 * Where each number's middle goes: where it was, unless a bond, a label or a lobe is there now; else beside its atom, in the
 * widest space round it, outside its rings and away from the middle of the system.
 */
export function placeCoefs(doc: Doc, labels: CoefLabel[], atoms: readonly number[], lobes: readonly Pick<Shape, 'x1' | 'y1' | 'x2' | 'y2' | 'rot'>[]): Vec[] {
  if (!labels.length) return [];
  const L = doc.style.bondLength, pad = 1.2 * Math.max(1, doc.style.lineWidth), taken: Rect[] = [];
  const mid = atoms.map((id) => doc.atoms.get(id)!).reduce((t, a) => ({ x: t.x + a.x / atoms.length, y: t.y + a.y / atoms.length }), { x: 0, y: 0 });
  // (each atom's own bonds, not only the system's: a ring may be only partly in it)
  const around = [...new Set(labels.flatMap((l) => doc.adj.get(l.atom) ?? []))], rings = around.length ? ringsAmong(doc, around).map((r) => r.map((id) => doc.atoms.get(id)!)) : [];
  const signs = [...doc.shapes.values()].filter((s) => s.kind === 'symbol').map(shapeCentre);
  const boxAt = (l: CoefLabel, at: Vec): Rect => { const r = l.shape.text!.runs[0], { w, h } = textSize(doc, r.text, r.size, r.bold); return { x1: at.x - w / 2, y1: at.y - h / 2, x2: at.x + w / 2, y2: at.y + h / 2 }; };
  /** How much is under a number there: a line or another number makes it unreadable, a lobe less so. */
  const under = (b: Rect): number => {
    const within = (p: Vec, room: number) => p.x > b.x1 - room && p.x < b.x2 + room && p.y > b.y1 - room && p.y < b.y2 + room;
    let n = taken.filter((t) => t.x1 < b.x2 + 1 && t.x2 > b.x1 - 1 && t.y1 < b.y2 + 1 && t.y2 > b.y1 - 1).length + signs.filter((p) => within(p, 2)).length;
    const bonds = new Set<number>(), c = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
    for (const a of doc.atomsNear(c, 2 * L + (b.x2 - b.x1) / 2)) {
      if (hasLabel(doc, a) && within(a, 0.45 * doc.style.labelSize)) n++;
      for (const id of doc.adj.get(a.id) ?? []) bonds.add(id);
    }
    for (const id of bonds) {
      const { a1, a2 } = doc.bonds.get(id)!, p = doc.atoms.get(a1)!, q = doc.atoms.get(a2)!, steps = Math.min(200, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y)) || 1);
      for (let i = 0; i <= steps; i++) if (within({ x: p.x + ((q.x - p.x) * i) / steps, y: p.y + ((q.y - p.y) * i) / steps }, pad)) { n++; break; }
    }
    for (const s of lobes) {
      const m = shapeCentre(s), r = ((s.rot ?? 0) * Math.PI) / 180, wide = Math.abs(s.x2 - s.x1) / 2 + 1, long = Math.abs(s.y2 - s.y1) / 2 + 1;
      if ([0, 1, 2, 3, 4, 5, 6].map((k) => b.x1 + ((b.x2 - b.x1) * k) / 6).some((x) => [b.y1, c.y, b.y2].some((y) => { const dx = x - m.x, dy = y - m.y; return ((dx * Math.cos(r) + dy * Math.sin(r)) / wide) ** 2 + ((-dx * Math.sin(r) + dy * Math.cos(r)) / long) ** 2 < 1; }))) n += 0.5;
    }
    return n;
  };
  const out: Vec[] = Array(labels.length), todo: number[] = [];
  labels.forEach((l, i) => {
    const a = doc.atoms.get(l.atom)!, at = l.was && { x: a.x + l.was.x, y: a.y + l.was.y };
    if (!at || under(boxAt(l, at))) { todo.push(i); return; }
    out[i] = at;
    taken.push(boxAt(l, at));
  });
  for (const i of todo) {
    const l = labels[i], a = doc.atoms.get(l.atom)!, gap = labelGap(doc, l.atom), bonds = doc.neighbors(l.atom).map((n) => Math.atan2(n.y - a.y, n.x - a.x));
    const away = Math.hypot(a.x - mid.x, a.y - mid.y) > 0.05 * L ? Math.atan2(a.y - mid.y, a.x - mid.x) : -Math.PI / 2, zero = boxAt(l, { x: 0, y: 0 });
    let best = a as Vec, least = Infinity;
    // (nearer its own atom than any other of the system's, or it would be read as that one's; from its first bond on, so that the same drawing rotated has them in the same places)
    for (let k = 0; k < 24; k++) {
      const t = (bonds[0] ?? away) + (k * Math.PI) / 12, cos = Math.cos(t), sin = Math.sin(t), open = Math.min(Math.PI, ...bonds.map((u) => Math.abs(Math.atan2(Math.sin(t - u), Math.cos(t - u)))));
      const reach = Math.min(Math.abs(cos) > 1e-6 ? zero.x2 / Math.abs(cos) : Infinity, Math.abs(sin) > 1e-6 ? zero.y2 / Math.abs(sin) : Infinity);
      [0.2, 0.45, 0.75, 1.1, 1.5].forEach((room, far) => {
        const d = gap({ x: cos, y: sin }) + room * L + reach, at = { x: a.x + cos * d, y: a.y + sin * d };
        const cost = 10 * under(boxAt(l, at)) + (rings.some((r) => inside(at, r)) ? 4 : 0) + (atoms.some((id) => { const o = doc.atoms.get(id)!; return id !== l.atom && Math.hypot(at.x - o.x, at.y - o.y) < Math.hypot(at.x - a.x, at.y - a.y); }) ? 8 : 0) + 3 * room + 0.5 * (1 - Math.cos(t - away)) + 1.5 * Math.max(0, 1 - open / (Math.PI / 3));
        if (cost < least - 1e-6) { least = cost; best = at; }
      });
    }
    out[i] = best;
    taken.push(boxAt(l, best));
  }
  return out;
}

const inside = (p: Vec, ring: readonly Vec[]): boolean => {
  let odd = false;
  ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; if (a.y > p.y !== b.y > p.y && p.x < a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y)) odd = !odd; });
  return odd;
};
