// The one rule for a double bond in a ring: up to seven atoms it can only be cis, from eight it is E or
// Z, (E)-cyclooctene. Used by the molfile and other chemistry writers and by Contract Label
// (which also takes a ring through an atom with a label for a group, and through a metal not on both its carbons).

import { isMetalAtom, outsideValence, type Bond, type Doc } from '../model';
import { elementNumber } from './elements';

/** Is the bond between atoms a and b in a ring of up to seven atoms? `next`: the atoms a ring may go on to from one (never by the bond itself). */
export function inCisRing(a: number, b: number, next: (at: number) => Iterable<number>): boolean {
  const seen = new Set([b]);
  let front = [b];
  for (let depth = 1; depth < 7 && front.length; depth++) {
    const out: number[] = [];
    for (const x of front) for (const o of next(x)) {
      if (o === a) return true;
      if (seen.has(o)) continue;
      seen.add(o);
      out.push(o);
    }
    front = out;
  }
  return false;
}

/**
 * inCisRing for a drawn bond: the ring goes round bonds that count in the valence, through atoms of
 * `within` that are one atom each: not a metal, as an η² alkene drawn with
 * a bond from each carbon, nor a label for a group (an element with its hydrogens, NH, is one atom).
 */
export function drawnCisRing(doc: Doc, b: Bond, within: ReadonlySet<number>): boolean {
  const place = (id: number): boolean => {
    const a = doc.atoms.get(id);
    return !!a && within.has(id) && !isMetalAtom(a) && (!a.label || elementNumber(a.label.replace(/H\d*$/, '')) !== undefined);
  };
  if (outsideValence(b) || !place(b.a1) || !place(b.a2)) return false;
  return inCisRing(b.a1, b.a2, (x) => (doc.adj.get(x) ?? []).flatMap((bid) => {
    const e = doc.bonds.get(bid)!, o = e.a1 === x ? e.a2 : e.a1;
    return bid !== b.id && !outsideValence(e) && place(o) ? [o] : [];
  }));
}
