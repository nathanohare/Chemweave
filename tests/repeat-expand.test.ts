// A numbered repeat group (a Multiple Group, labelled 3) is drawn out in full for the Analysis
// panel and Attach Descriptors, so the molecule is the n-mer and its formula, mass and SMILES (and
// with them name, CAS number and NMR) are all of that one molecule.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { repeatGroups, expandNumbered, REPEAT_ATOM_CAP } from '../src/chem/polymer';
import { toMolfile } from '../src/chem/molfile';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

const smilesOf = (d: Doc, ids: Iterable<number>) => {
  const m = RDKit.get_mol(toMolfile(d, ids).molblock);
  try { return m.get_smiles() as string; } finally { m.delete(); }
};

/** CH3–[CH2–CH2]–CH3 with brackets round the middle two carbons, labelled `label`. */
function butane(label: string): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
    for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
    doc.addShape(l);
    doc.addShape({ ...r, repeat: label });
  });
  return doc;
}

describe('numbered repeat groups drawn out', () => {
  it('makes CH3-[CH2CH2]3-CH3 the eight-carbon chain, n-octane', () => {
    // n-octane: PubChem CID 356, SMILES CCCCCCCC
    const doc = butane('3');
    const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!;
    expect(x.left).toEqual([]);
    expect(x.copies.size).toBe(4);
    expect(smilesOf(x.doc, x.ids)).toBe('CCCCCCCC');
    // the drawing is not changed: still n-butane (PubChem CID 7843, SMILES CCCC)
    expect(doc.atoms.size).toBe(4);
    expect(smilesOf(doc, doc.atoms.keys())).toBe('CCCC');
  });

  it('keeps the unit once for a count of 1, and leaves a polymer\'s n alone', () => {
    for (const label of ['1', 'n', 'x']) {
      const doc = butane(label);
      const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc));
      expect(x).toBeNull();
    }
  });

  it('puts three copies on one atom for a group with one bond crossing its brackets', () => {
    // neopentane C(CH3)4: PubChem CID 10041, SMILES CC(C)(C)C. A carbon with one CH3 in brackets, labelled 4.
    const doc = new Doc();
    doc.edit('d', () => {
      const c = doc.addAtom(100, 100), me = doc.addAtom(112.47, 100);
      doc.addBond(c.id, me.id, 1);
      const [l, r] = bracketsAround({ x1: 106, y1: 90, x2: 120, y2: 110 }, 'square');
      doc.addShape(l);
      doc.addShape({ ...r, repeat: '4' });
    });
    const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!;
    expect(x.left).toEqual([]);
    expect(smilesOf(x.doc, x.ids)).toBe('CC(C)(C)C');
  });

  it('leaves a count too big to draw out, for the caller to count by mass', () => {
    const doc = butane(String(REPEAT_ATOM_CAP));
    const g = repeatGroups(doc);
    expect(expandNumbered(doc, doc.atoms.keys(), g)).toBeNull();
  });

  it('draws out a numbered group and lists a polymer\'s n beside it as left', () => {
    // a six-carbon chain with a ×3 bracket round its second carbon and an n bracket round its fourth
    const doc = new Doc();
    doc.edit('d', () => {
      const a = Array.from({ length: 6 }, (_, i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 5; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      const [l1, r1] = bracketsAround({ x1: 318, y1: 84, x2: 330, y2: 108 }, 'square');
      doc.addShape(l1);
      doc.addShape({ ...r1, repeat: '3' });
      const [l2, r2] = bracketsAround({ x1: 343, y1: 84, x2: 355, y2: 108 }, 'square');
      doc.addShape(l2);
      doc.addShape({ ...r2, repeat: 'n' });
    });
    const groups = repeatGroups(doc);
    expect(groups).toHaveLength(2);
    const x = expandNumbered(doc, doc.atoms.keys(), groups)!;
    expect(x.left.map((g) => g.text)).toEqual(['n']);
    // the second carbon three times in all: eight carbons (n-octane, PubChem CID 356)
    expect(smilesOf(x.doc, x.ids)).toBe('CCCCCCCC');
  });
});

describe('a numbered repeat group inside another (#734, coordinators #799)', () => {
  /** CH3–[CH2–[CH2]inner–CH2]outer–CH3: brackets round the middle three carbons, and round the centre one. */
  function nested(outer: string, inner: string, innerFirst = false): Doc {
    const doc = new Doc();
    doc.edit('d', () => {
      const a = [0, 1, 2, 3, 4].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i < 4; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      const put = (box: { x1: number; y1: number; x2: number; y2: number }, label: string) => {
        const [l, r] = bracketsAround(box, 'square');
        doc.addShape(l);
        doc.addShape({ ...r, repeat: label });
      };
      const o = () => put({ x1: 318, y1: 82, x2: 355, y2: 110 }, outer), n = () => put({ x1: 331, y1: 87, x2: 343, y2: 105 }, inner);
      if (innerFirst) { n(); o(); } else { o(); n(); }
    });
    return doc;
  }
  it('copies the inner group drawn out: outer 3 round inner 2 is fourteen carbons, n-tetradecane', () => {
    // n-tetradecane: PubChem CID 12389, SMILES CCCCCCCCCCCCCC (2 ends + 3 × (CH2 + 2 CH2 + CH2))
    for (const innerFirst of [false, true]) {
      const doc = nested('3', '2', innerFirst);
      const groups = repeatGroups(doc);
      expect(groups.length).toBe(2);
      const x = expandNumbered(doc, doc.atoms.keys(), groups)!;
      expect(x.left).toEqual([]);
      expect(smilesOf(x.doc, x.ids)).toBe('CCCCCCCCCCCCCC');
    }
  });
  /** A chain of `n` carbons with brackets (x1, x2, height top-bottom, label) round parts of it. */
  function chain(n: number, boxes: [number, number, number, number, string][]): Doc {
    const doc = new Doc();
    doc.edit('d', () => {
      const a = Array.from({ length: n }, (_, i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
      for (let i = 0; i + 1 < n; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
      for (const [x1, x2, y1, y2, label] of boxes) {
        const [l, r] = bracketsAround({ x1, y1, x2, y2 }, 'square');
        doc.addShape(l);
        doc.addShape({ ...r, repeat: label });
      }
    });
    return doc;
  }
  it('pairs brackets of the same height, one group inside the other, as a formula pairs them', () => {
    // n-tetradecane again (PubChem CID 12389): outer 3 round inner 2, all four brackets one height
    const doc = chain(5, [[318, 355, 82, 110, '3'], [331, 343, 82, 110, '2']]);
    const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!;
    expect(x.left).toEqual([]);
    expect(smilesOf(x.doc, x.ids)).toBe('CCCCCCCCCCCCCC');
  });
  it('draws out two groups inside one: outer 2 round two inner 3 is twenty carbons, n-icosane', () => {
    // n-icosane: PubChem CID 8222, SMILES of twenty C (2 ends + 2 × (CH2 + 3 CH2 + CH2 + 3 CH2 + CH2))
    const doc = chain(7, [[318, 380, 82, 110, '2'], [331, 343, 87, 105, '3'], [356, 368, 87, 105, '3']]);
    const x = expandNumbered(doc, doc.atoms.keys(), repeatGroups(doc))!;
    expect(x.left).toEqual([]);
    expect(smilesOf(x.doc, x.ids)).toBe('C'.repeat(20));
  });
});

describe('many repeat brackets in one line (outside review of PR #1080, GPT 6.2 Astra High and GPT 6.2 Sol High)', () => {
  it('pairs them without a pass over every bracket for each candidate', () => {
    // 1000 groups side by side along one line, [C]2 [C]2 …: each opening bracket faces every closing one ahead
    const doc = new Doc();
    const n = 1000;
    doc.edit('d', () => {
      for (let i = 0; i < n; i++) {
        doc.addAtom(312 + i * 40 + 12, 96);
        const [l, r] = bracketsAround({ x1: 312 + i * 40, y1: 84, x2: 312 + i * 40 + 25, y2: 108 }, 'square');
        doc.addShape(l);
        doc.addShape({ ...r, repeat: '2' });
      }
    });
    const t0 = performance.now();
    const g = repeatGroups(doc);
    const ms = performance.now() - t0;
    expect(g.length).toBe(n);
    expect(g.every((x) => x.inner.length === 1)).toBe(true);
    expect(ms).toBeLessThan(3000);
  });
});
