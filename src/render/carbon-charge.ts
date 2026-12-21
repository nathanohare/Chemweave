// The charge of a carbon drawn without a label, kept apart from the renderer so arrows can be drawn clear of it.

import type { Atom, Doc } from '../model';
import type { Vec } from '../geom';
import { len, norm, sub } from '../geom';

/** Where a carbon drawn without a label shows its charge: its text and size, and the sign's middle (away from its bonds). */
export function carbonCharge(doc: Doc, a: Atom): { text: string; size: number; at: Vec } {
  let sx = 0, sy = 0;
  for (const n of doc.neighbors(a.id)) { const d = norm(sub(n, a)); sx += d.x; sy += d.y; }
  const away = len({ x: sx, y: sy }) > 0.1 ? norm({ x: -sx, y: -sy }) : { x: 0.7, y: -0.7 };
  // (at the atom's own size, as its label and radical dots are, for a resized structure)
  const size = doc.style.labelSize * 0.8 * (a.s ?? 1);
  const text = (Math.abs(a.charge) > 1 ? String(Math.abs(a.charge)) : '') + (a.charge > 0 ? '+' : '−');
  return { text, size, at: { x: a.x + away.x * size * 0.8, y: a.y + away.y * size * 0.8 } };
}
