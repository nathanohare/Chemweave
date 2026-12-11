// Descriptor signatures (coordinators #605): a descriptor attached to a structure keeps the
// signature of the structure it was worked out for, and is worked out again when that changes.
// The structures here are textbook hydrocarbons: decalin (bicyclo[4.4.0]decane) against 1,1'-bi(cyclopentyl), and 51- against
// 61-methylicosahectane (a methyl on a 120-carbon chain, more than 24 bonds from either end).
// Each pair has the same formula, and its atoms look alike from close by, so only how far apart
// the atoms are tells the two apart.

import { describe, it, expect } from 'vitest';
import { Doc, type Attachment } from '../src/model';
import { descriptorSig, descriptorSigNow } from '../src/editor/attached';

/** Carbons joined by single bonds, from a list of pairs. */
function graph(n: number, bonds: [number, number][]): { doc: Doc; atoms: Set<number> } {
  const doc = new Doc();
  const ids: number[] = [];
  doc.edit('g', () => {
    for (let i = 0; i < n; i++) ids.push(doc.addAtom(i * 20, (i % 3) * 15).id);
    for (const [a, b] of bonds) doc.addBond(ids[a], ids[b], 1);
  });
  return { doc, atoms: new Set(ids) };
}
const ring = (start: number, size: number): [number, number][] => Array.from({ length: size }, (_, i) => [start + i, start + ((i + 1) % size)]);
const sig = (g: { doc: Doc; atoms: Set<number> }) => descriptorSig(g.doc, g.atoms);

describe('descriptor signatures', () => {
  it('tell apart structures in which every atom looks alike from close by', () => {
    // (two cyclopropanes against a cyclohexane: two atom sets, not one attached fragment, but still told apart)
    expect(sig(graph(6, [...ring(0, 3), ...ring(3, 3)]))).not.toBe(sig(graph(6, ring(0, 6))));
    // decalin: two six-rings sharing the 0-5 bond; bicyclopentyl: two five-rings joined by a bond
    const decalin = graph(10, [...ring(0, 6), [5, 6], [6, 7], [7, 8], [8, 9], [9, 0]]);
    const bicyclopentyl = graph(10, [...ring(0, 5), ...ring(5, 5), [0, 5]]);
    expect(sig(decalin)).not.toBe(sig(bicyclopentyl));
    // two cages of eight carbons, three bonds to each, every atom with the same sum of distances:
    // a Möbius ladder (no three-ring) and one with a three-ring
    const ladder = graph(8, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7], [7, 0], [0, 4], [1, 5], [2, 6], [3, 7]]);
    const other = graph(8, [[7, 2], [2, 5], [0, 3], [1, 5], [6, 4], [0, 1], [5, 7], [7, 3], [0, 6], [4, 3], [2, 6], [4, 1]]);
    expect(sig(ladder)).not.toBe(sig(other));
  });

  it('tell apart a methyl moved along a long chain, far from both ends', () => {
    const chain: [number, number][] = Array.from({ length: 119 }, (_, i) => [i, i + 1]);
    expect(sig(graph(121, [...chain, [50, 120]]))).not.toBe(sig(graph(121, [...chain, [60, 120]])));
  });

  it('take a signature saved the older way as current while the structure is as it was', () => {
    const g = graph(6, ring(0, 6));
    const old = descriptorSig(g.doc, g.atoms, undefined, undefined, false, false, false, false);
    const a = { sig: old, role: 'descriptor', show: ['formula'] } as unknown as Attachment;
    expect(descriptorSigNow(g.doc, a, g.atoms).current).toBe(true);
    expect(a.sig).toBe(sig(g));
  });
});
