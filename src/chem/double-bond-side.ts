import { Doc, type Atom, type Bond } from '../model';
import { dot, norm, perp, sub } from '../geom';
import { asDrawn } from './hybrid';
import { ringsThroughBond } from './rings-through-bond';

/**
 * Which side of a double bond p–q outside rings its second line is on: 0 = centered, else ±1 along
 * the normal of p→q. Centered at the end of a chain with two bonds at one atom (a ketone) or none
 * (ethene), otherwise on the side with more substituents, and on the left if even.
 */
export function chainSide(doc: Doc, p: Atom, q: Atom): number {
  const n1 = doc.neighbors(p.id).filter((x) => x.id !== q.id);
  const n2 = doc.neighbors(q.id).filter((x) => x.id !== p.id);
  const others = [...n1, ...n2];
  if ((n1.length === 0 || n2.length === 0) && others.length !== 1) return 0;
  const nrm = perp(norm(sub(q, p)));
  let s = 0;
  for (const o of others) s += Math.sign(dot(sub(o, p), nrm));
  return s === 0 ? -1 : Math.sign(s);
}

/**
 * How far to the side of the line between its atoms each line of a multiple bond runs, along the normal
 * from atom `a`; none for a single bond, a circled one, or one between two rings (the drawing works that out).
 */
export function lineOffsets(doc: Doc, b: Bond, a: Atom, gap: number): number[] | undefined {
  b = asDrawn(b);
  if (b.order === 3) return [0, gap, -gap];
  if (b.order !== 2 && (b.order !== 1.5 || b.circle)) return undefined;
  const p = doc.atoms.get(b.a1)!, q = doc.atoms.get(b.a2)!;
  let side = b.dpos === 'right' ? 1 : b.dpos === 'left' ? -1 : 0;
  if (b.dpos === 'auto') {
    const rings = doc.degree(p.id) > 1 && doc.degree(q.id) > 1 ? ringsThroughBond(doc, b.id) : [];
    if (rings.length > 1) return undefined;
    if (rings.length) {
      const nrm = perp(norm(sub(q, p)));
      let s = 0;
      for (const id of rings[0]) s += dot(sub(doc.atoms.get(id)!, p), nrm);
      side = Math.sign(s);
    } else side = chainSide(doc, p, q);
  }
  return side ? [0, gap * side * (a === p ? 1 : -1)] : [gap / 2, -gap / 2];
}
