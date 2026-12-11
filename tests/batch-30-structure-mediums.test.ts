import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import * as aromatic from '../src/chem/aromatic';
import * as labels from '../src/chem/labels';
import { rNumberDigits } from '../src/chem/r-numbers';
import { moleculeSignature } from '../src/chem/template-choices';
import type { Template } from '../src/chem/templates';

// A ring of n carbons drawn as a circled aromatic ring, at (cx, 0).
function circledRing(doc: Doc, n: number, cx: number): number[] {
  const ids: number[] = [];
  doc.edit('ring', () => {
    for (let i = 0; i < n; i++) ids.push(doc.addAtom(cx + 14 * Math.cos((2 * Math.PI * i) / n), 14 * Math.sin((2 * Math.PI * i) / n), 6).id);
    for (let i = 0; i < n; i++) doc.addBond(ids[i], ids[(i + 1) % n], 1.5, 'solid', { circle: true });
  });
  return ids;
}

describe('Aromatic Circles back to double bonds, one ring system at a time', () => {
  // Benzene has a Kekulé structure (two, alternating C=C); five neutral carbons in a ring have
  // none, since each C=C pairs two of them (Clayden, Organic Chemistry, 2nd ed., ch. 7).
  it('gives the benzene ring double bonds when another selected ring has no pattern', () => {
    const doc = new Doc();
    const six = circledRing(doc, 6, 0);
    const five = circledRing(doc, 5, 100);
    const failed = { rings: 0 };
    let n = 0;
    doc.edit('kekulize', () => { n = aromatic.kekulize(doc, [], failed); });
    expect(n).toBe(1);
    expect(failed.rings).toBe(1);
    const order = (ids: number[]) => ids.map((id, i) => [...doc.bonds.values()].find((b) => (b.a1 === id && b.a2 === ids[(i + 1) % ids.length]) || (b.a2 === id && b.a1 === ids[(i + 1) % ids.length]))!.order);
    expect(order(six).filter((o) => o === 2).length).toBe(3);
    expect(order(five).every((o) => o === 1.5)).toBe(true);
  });

  it('writes the benzene ring of a label graph with double bonds when another ring system has none', () => {
    const c = (): labels.MiniAtom => ({ z: 6, charge: 0, aromatic: true, dummy: false });
    const atoms = Array.from({ length: 11 }, c);
    const bonds: labels.MiniBond[] = [];
    for (let i = 0; i < 6; i++) bonds.push({ a: i, b: (i + 1) % 6, order: 1.5 });
    for (let i = 0; i < 5; i++) bonds.push({ a: 6 + i, b: 6 + ((i + 1) % 5), order: 1.5 });
    const out = labels.kekulize({ atoms, bonds });
    expect(out.slice(0, 6).filter((b) => b.order === 2).length).toBe(3);
    expect(out.slice(6).every((b) => b.order === 1.5)).toBe(true);
  });
});

describe('R numbers after a group written before the atom', () => {
  // A neutral N has three bonds (an amine), so in ArNHR2 the N already carries Ar and H and has
  // room for one R: the 2 numbers it, R², rather than counting two R groups.
  it('reads ArNHR2, PhNHR2 and HetNHR2 as R² and keeps ArPR2 a count', () => {
    expect(rNumberDigits('ArNHR2')).toEqual([5]);
    expect(rNumberDigits('PhNHR2')).toEqual([5]);
    expect(rNumberDigits('HetNHR2')).toEqual([6]);
    expect(rNumberDigits('NHR2')).toEqual([]);
    expect(rNumberDigits('ArPR2')).toEqual([]);
  });
});

describe('template choices tell rings of different sizes apart', () => {
  // Decalin (two fused six-membered rings) and bicyclopentyl (two five-membered rings joined by a
  // bond) are different C10H18 compounds; every atom has the same neighbour counts in both.
  const tpl = (bonds: [number, number][]): Template => ({ id: 'own-t', name: 't', group: 'own', attach: 0,
    atoms: Array.from({ length: 10 }, (_, i) => [i * 10, (i % 2) * 10, 'C'] as [number, number, string]), bonds: bonds.map(([a, b]) => [a, b, 1] as [number, number, number]) });
  const decalin = tpl([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [5, 6], [6, 7], [7, 8], [8, 9], [9, 0]]);
  const bicyclopentyl = tpl([[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [0, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 5]]);
  it('gives decalin and bicyclopentyl different molecule signatures', () => {
    const doc = new Doc();
    const choice = { pl: { origin: { x: 0, y: 0 }, scale: 14.4, angle: 0, mirror: false }, existing: new Map<number, number>() };
    expect(moleculeSignature(doc, decalin, choice)).not.toBe(moleculeSignature(doc, bicyclopentyl, choice));
  });
});
