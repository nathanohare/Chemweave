// The charge of a carbon drawn without a label, kept apart from the renderer so arrows can be drawn clear of it.

import type { Atom, Doc } from '../model';
import type { Rect, Vec } from '../geom';
import { distToSegment, inPolygon, len, norm, passParam, sub } from '../geom';
import { arialWidth } from '../text-metrics';
import { chargePrefs, labelBonds } from '../chem/labels';
import { lobesOn } from '../chem/lobe-room';

/**
 * Where a carbon drawn without a label shows its charge: its text and size, and the sign's middle. Away
 * from its bonds; where they cancel (three at 120°), up to the right, or as near that as is off the bonds.
 * Settings ▸ Structure Drawing keeps it off the bonds, or outside the atom's rings, everywhere (chargePrefs).
 */
export function carbonCharge(doc: Doc, a: Atom): { text: string; size: number; at: Vec } {
  let sx = 0, sy = 0;
  for (const n of doc.neighbors(a.id)) { const d = norm(sub(n, a)); sx += d.x; sy += d.y; }
  const cancel = len({ x: sx, y: sy }) <= 0.1;
  const away = cancel ? { x: 0.7, y: -0.7 } : norm({ x: -sx, y: -sy });
  // (at the atom's own size, as its label and radical dots are, for a resized structure)
  const size = doc.style.labelSize * 0.8 * (a.s ?? 1);
  const text = (Math.abs(a.charge) > 1 ? String(Math.abs(a.charge)) : '') + (a.charge > 0 ? '+' : '−');
  const spot = (u: Vec, r = 0.8) => ({ x: a.x + u.x * size * r, y: a.y + u.y * size * r });
  // (nor on a lobe, which stays where it is: one on it, and any other as far as there is a place)
  const { own, near } = lobesOn(doc, a), bonds = cancel || own.length || near.length || chargePrefs.clear || chargePrefs.outside ? labelBonds(doc, a) : [];
  const rings = chargePrefs.outside ? bonds.flatMap((b) => b.rings ?? []) : [];
  // (a number with its sign, 2+, is a box; a sign alone is small and round)
  const w = text.length > 1 ? arialWidth(text, size) / 2 : 0, h = 0.36 * size;
  const clear = (p: Vec, rings: Vec[][], lobes: Rect[]) => {
    const m = { x: p.x - a.x, y: p.y - a.y };
    const on = 0.3 * size;
    return !lobes.some((r) => m.x > r.x1 - on - w && m.x < r.x2 + on + w && m.y > r.y1 - on && m.y < r.y2 + on) && !rings.some((r) => inPolygon(m, r)) && bonds.every((b) => {
      if (!b.len) return true;
      const q = { x: b.x * b.len, y: b.y * b.len }, g = (b.spread ?? 0) + 0.04 * size;
      if (w) return passParam({ x: 0, y: 0 }, q, { x1: m.x - w - g, y1: m.y - h - g, x2: m.x + w + g, y2: m.y + h + g }) <= 0;
      return distToSegment(m, { x: 0, y: 0 }, q) > 0.35 * size + (b.spread ?? 0);
    });
  };
  let at = spot(away);
  if (bonds.length && !clear(at, rings, [...own, ...near])) {
    // the nearest way round that is clear, a little further out where the bonds are close together
    const from = Math.atan2(away.y, away.x);
    // (with rings on every side, off the bonds is all there is; never into a ring to get off another atom's lobe)
    search: for (const out of rings.length ? [rings, []] : [[]]) for (const lobes of near.length ? [[...own, ...near], own] : [own]) for (const r of [0.8, 1, 1.2]) for (let i = 1; i <= 36; i++) for (const side of [i, -i]) {
      const t = from + (side * Math.PI) / 36, p = spot({ x: Math.cos(t), y: Math.sin(t) }, r);
      if (clear(p, out, lobes)) { at = p; break search; }
    }
  }
  return { text, size, at };
}
