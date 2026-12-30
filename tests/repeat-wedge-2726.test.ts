// @vitest-environment jsdom
//
// A wedge on a bond that crosses a numbered repeat bracket, in the structure drawn out in full (coordinators #2726).
// (no source needed for any structure here: one made-up compound is drawn two ways, with its wedges on the bonds that cross the brackets and on the others)

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type BondDisplay } from '../src/model';
import { smilesMolfile } from '../src/chem/molfile';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smiles = (doc: Doc): string => { const m = RDKit.get_mol(smilesMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles(); } finally { m.delete(); } };

type Mark = [from: number, to: number, display: BondDisplay];
/** A chain of carbons drawn zigzag, a halogen on some of them, its marks (each at its first atom), and brackets round the carbons from `first` to `last`. */
function chain(length: number, halogens: Record<number, number>, marks: Mark[], brackets?: { first: number; last: number; repeat: string }): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const at = Array.from({ length }, (_, i) => doc.addAtom(i * 17, (i % 2) * 10, 6).id), on: Record<number, number> = {};
    for (const [i, z] of Object.entries(halogens)) on[+i] = doc.addAtom(+i * 17, (+i % 2) * 10 + (+i % 2 ? 20 : -20), z).id;
    const bond = (a: number, b: number, i: number, j: number) => {
      // (a halogen is numbered 100 more than its carbon)
      const m = marks.find(([p, q]) => (p === i && q === j) || (p === j && q === i));
      if (m && m[0] === j) doc.addBond(b, a, 1, m[2]); else doc.addBond(a, b, 1, m?.[2] ?? 'solid');
    };
    for (let i = 1; i < length; i++) bond(at[i - 1], at[i], i - 1, i);
    for (const [i, id] of Object.entries(on)) bond(at[+i], id, +i, +i + 100);
    if (brackets) for (const [x, repeat] of [[brackets.first * 17 - 8], [brackets.last * 17 + 8, brackets.repeat]] as [number, string?][]) {
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: x, y1: repeat ? -40 : 50, x2: x, y2: repeat ? 50 : -40, ...(repeat ? { repeat } : {}) } as never);
    }
  });
  return doc;
}
const F = 9, Cl = 17;

describe('a wedge on a bond that crosses a numbered bracket', () => {
  /** The marks at these carbons drawn on their halogens instead, the way that gives the same compound with no brackets. */
  function onHalogens(length: number, halogens: Record<number, number>, marks: Mark[], at: number[]): Mark[] {
    const want = smiles(chain(length, halogens, marks));
    for (let n = 0; n < 2 ** at.length; n++) {
      const other = at.map((i, k): Mark => [i, i + 100, n >> k & 1 ? 'wedge' : 'hashWedge']);
      if (smiles(chain(length, halogens, other)) === want) return other;
    }
    throw new Error('none is the same');
  }

  it('is there in every unit, at either end of it or at both', () => {
    for (const [what, halogens, sets] of [
      ['first', { 1: F }, [[1, 0]]], ['last', { 2: F }, [[2, 3]]], ['both', { 1: F, 2: Cl }, [[1, 0], [2, 3]]],
    ] as [string, Record<number, number>, [number, number][]][]) for (const a of ['wedge', 'hashWedge'] as const) for (const b of ['wedge', 'hashWedge'] as const) for (const repeat of ['2', '3']) {
      // (CH3 and CH2CH2Br, so no unit's two ends look alike)
      const all = { ...halogens, 5: 35 }, marks = sets.map(([i, j], k): Mark => [i, j, k ? b : a]), brackets = { first: 1, last: 2, repeat };
      const want = smiles(chain(6, all, onHalogens(6, all, marks, sets.map(([i]) => i)), brackets));
      expect(want.match(/\[C@+H\]/g), what).toHaveLength(sets.length * +repeat);
      expect(smiles(chain(6, all, marks, brackets)), `${what} ${a} ${b} ${repeat}`).toBe(want);
    }
  });

  it('is there with one atom in the brackets, its wedge on either bond or on both', () => {
    const halogens = { 2: F, 5: 35 }, brackets = { first: 2, last: 2, repeat: '3' };
    for (const marks of [[[2, 1, 'wedge']], [[2, 3, 'wedge']], [[2, 1, 'hashWedge']], [[2, 1, 'wedge'], [2, 3, 'wedge']]] as Mark[][]) {
      const want = smiles(chain(6, halogens, onHalogens(6, halogens, marks, [2]), brackets));
      expect(want.match(/\[C@+H\]/g)).toHaveLength(3);
      expect(smiles(chain(6, halogens, marks, brackets)), JSON.stringify(marks)).toBe(want);
    }
  });

  it('stays the outside atom’s where that is its narrow end, and says nothing of the units', () => {
    for (const marks of [[[3, 2, 'wedge']], [[0, 1, 'wedge']]] as Mark[][]) {
      const doc = chain(6, { 0: Cl, 1: F, 2: F, 3: Cl, 5: 35 }, marks, { first: 1, last: 2, repeat: '3' });
      // (only C4, with Cl: the CH2Cl is no stereocenter)
      expect(smiles(doc).match(/\[C@+H\]/g) ?? []).toHaveLength(marks[0][0] === 3 ? 1 : 0);
    }
  });

  it('says in each unit what two marks on one atom say in the drawn one', () => {
    const halogens = { 2: F, 5: 35 };
    for (const [first, last] of [[2, 2], [1, 2], [2, 3]]) for (const a of ['wedge', 'hashWedge'] as const) for (const b of ['wedge', 'hashWedge'] as const) for (const far of [1, 3]) for (const repeat of ['2', '3']) {
      const marks: Mark[] = [[2, 102, a], [2, far, b]], brackets = { first, last, repeat }, what = JSON.stringify([marks, brackets]);
      if (!/@/.test(smiles(chain(6, halogens, marks)))) {
        // (a wedge and a hash that contradict each other: no hand as drawn, and none in a copy)
        expect(smiles(chain(6, halogens, marks, brackets)), what).not.toMatch(/@/);
        continue;
      }
      const want = smiles(chain(6, halogens, onHalogens(6, halogens, marks, [2]), brackets));
      expect(want.match(/\[C@+H\]/g), what).toHaveLength(+repeat);
      expect(smiles(chain(6, halogens, marks, brackets)), what).toBe(want);
    }
  });

  const labels = (doc: Doc): string[] => { const m = RDKit.get_mol(smilesMolfile(doc, doc.atoms.keys()).molblock); try { return JSON.parse(m.get_stereo_tags()).CIP_atoms.map(([, l]: [number, string]) => l); } finally { m.delete(); } };

  it('is the same hand in each copy of a branch, which stands on another side of the atom it is on', () => {
    // (no source needed: a group drawn once and marked 2 is two of the same, so R twice or S twice, never one of each)
    for (const mark of ['wedge', 'hashWedge'] as const) {
      const [once, twice] = ['1', '2'].map((repeat) => {
        const doc = new Doc();
        doc.edit('Draw', () => {
          const [o, c, x, f, me] = ([[0, 10, 8], [15, 0, 6], [30, -9, 6], [38, -23, F], [38, 6, 6]] as const).map(([px, py, z]) => doc.addAtom(px, py, z).id);
          doc.addBond(o, c); doc.addBond(c, x); doc.addBond(x, f, 1, mark); doc.addBond(x, me);
          doc.addShape({ kind: 'bracket', bracket: 'square', x1: 22, y1: 30, x2: 22, y2: -40 } as never);
          doc.addShape({ kind: 'bracket', bracket: 'square', x1: 52, y1: -40, x2: 52, y2: 30, repeat } as never);
        });
        return labels(doc);
      });
      expect(once).toHaveLength(1);
      expect(twice).toEqual([once[0], once[0]]);
    }
  });

  it('leaves an atom beside the brackets its hand where the group is in a ring', () => {
    for (const mark of ['wedge', 'hashWedge'] as const) for (const repeat of ['2', '3']) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const at = Array.from({ length: 12 }, (_, i) => doc.addAtom(i < 6 ? i * 17 : (11 - i) * 17, i < 6 ? (i % 2 ? -30 : -20) : i % 2 ? 20 : 30, 6).id);
        at.forEach((id, i) => doc.addBond(id, at[(i + 1) % 12]));
        doc.addBond(at[1], doc.addAtom(17, -46, Cl).id, 1, mark);
        doc.addBond(at[8], doc.addAtom(51, 46, F).id);
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 25.5, y1: 0, x2: 25.5, y2: -60 } as never);
        doc.addShape({ kind: 'bracket', bracket: 'square', x1: 59.5, y1: -60, x2: 59.5, y2: 0, repeat } as never);
      });
      expect(smiles(doc), `${mark} ${repeat}`).toMatch(/\[C@+H\]/);
    }
  });
});
