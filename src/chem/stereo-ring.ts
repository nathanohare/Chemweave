import { isMetalAtom, outsideValence, type Bond, type Doc } from '../model';
import { elementNumber } from './elements';

// A ring double bond can have E/Z geometry from cyclooctene onward.
// The caller supplies the neighbors excluding the bond being tested.
export function inStereoRing(a: number, b: number, neighbors: (x: number) => number[], limit = 7): boolean {
  const seen = new Set([a]);
  let front = [a];
  for (let depth = 1; depth < limit && front.length; depth++) {
    const next: number[] = [];
    for (const x of front) for (const y of neighbors(x)) {
      if (y === b) return true;
      if (seen.has(y)) continue;
      seen.add(y);
      next.push(y);
    }
    front = next;
  }
  return false;
}

/** A small ring through saved atoms, excluding metals, multicenter points and group labels. */
export function drawnSmallRing(doc: Doc, b: Bond, saved?: ReadonlySet<number>): boolean {
  const place = (id: number) => {
    const a = doc.atoms.get(id);
    return !!a && !a.multi && (!saved || saved.has(id)) && !isMetalAtom(a)
      && (!a.label || elementNumber(a.label.replace(/H\d*$/, '')) !== undefined);
  };
  if (outsideValence(b) || !place(b.a1) || !place(b.a2)) return false;
  return inStereoRing(b.a1, b.a2, (x) => (doc.adj.get(x) ?? []).flatMap((bid) => {
    const e = doc.bonds.get(bid)!;
    const y = e.a1 === x ? e.a2 : e.a1;
    return bid !== b.id && !outsideValence(e) && place(y) ? [y] : [];
  }));
}
