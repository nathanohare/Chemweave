// Square planar complexes whose SMILES says nothing of cis and trans: those with an azide or an N-bound thiocyanate, and those
// with one chelate ring, which have one isomer however they are drawn.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import * as tags from '../src/chem/left-out-stereo';
import { drawnOutMolfile } from '../src/chem/molfile';

const { differentIsomers, isomerShown, leftOutStereo, tellsIsomer } = tags;

type Chain = [element: number, order: number, charge?: number][];
/** Platinum with these ligands round it in order, each a chain of [element, order of the bond before it]; `ring`: the last atoms of the first two are bonded; `crooked`: the third ligand is off its corner. */
function platinum(ligands: Chain[], { ring = false, crooked = false } = {}): string {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const metal = doc.addAtom(0, 0, 78).id, ends = [[-1, -1], [1, -1], crooked ? [0.4, 1.2] : [1, 1], [-1, 1]].map(([x, y], i) => {
      let last = metal;
      ligands[i].forEach(([el, order, charge = 0], k) => { const a = doc.addAtom((ring && k ? x * 0.5 : x * (k + 1)) * 14, y * 14 * (k + 1), el, { charge }).id; doc.addBond(last, a, order); last = a; });
      return last;
    });
    if (ring) doc.addBond(ends[0], ends[1], 1);
  });
  return leftOutStereo(drawnOutMolfile(doc, doc.atoms.keys(), { coordination: true }).molblock);
}
const AMMINE: Chain = [[7, 1]], CHLORIDE: Chain = [[17, 1]];

describe('cis and trans square planar complexes with azide or thiocyanate', () => {
  // (both are pseudohalides, ions of one minus as a halide is: IUPAC Gold Book, "pseudohalogens". So two of them and two
  // ammines make platinum(II), d8 and square planar: Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., §10.6)
  it('are told apart', () => {
    for (const x of [[[7, 1], [6, 2], [16, 2]], [[7, 1], [7, 2, 1], [7, 2, -1]], [[7, 1, -1], [7, 1, 1], [7, 3]]] as Chain[]) {
      const cis = platinum([x, x, AMMINE, AMMINE]), trans = platinum([x, AMMINE, x, AMMINE]);
      expect(cis).not.toBe('');
      expect(differentIsomers(cis, trans)).toBe(true);
    }
  });
  it('but an imine is no such ligand: Pt(N=CH2)2(NH3)2 as drawn is not taken for Pt(II)', () => {
    // no source needed: an imine HN=CH2 is neutral and gives a pair, and its hydrogen needn't be drawn
    const imine: Chain = [[7, 1], [6, 2]];
    expect(platinum([imine, imine, AMMINE, AMMINE])).toBe('');
    expect(platinum([imine, imine, CHLORIDE, CHLORIDE])).not.toBe('');
  });
  it('nor is a diazoalkane, which gives a pair', () => {
    // no source needed: H2C=N⁺=N is neutral, so two of them and two chlorides leave platinum(II)
    const diazo: Chain = [[7, 1], [7, 2, 1], [6, 2, -1]];
    expect(platinum([diazo, diazo, AMMINE, AMMINE])).toBe('');
  });
});

describe('a bis-chelate with hydrogen bonds between its ligands', () => {
  it('still has cis and trans', () => {
    // no source needed: two N–C–O chelates with unlike ends, joined to each other by hydrogen bonds alone
    const tag = (order: number[]) => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const metal = doc.addAtom(0, 0, 78).id, at = [[-14, -14], [14, -14], [14, 14], [-14, 14]].map(([x, y], i) => doc.addAtom(x, y, order[i]).id);
        at.forEach((id) => doc.addBond(metal, id, 1));
        const side = (i: number, j: number, y: number) => { const c = doc.addAtom(0, y, 6).id; doc.addBond(at[i], c, 1); doc.addBond(c, at[j], 1); };
        side(0, 1, -24); side(2, 3, 24);
        doc.addBond(at[1], at[2], 1, 'hydrogen'); doc.addBond(at[3], at[0], 1, 'hydrogen');
      });
      return leftOutStereo(drawnOutMolfile(doc, doc.atoms.keys(), { coordination: true, files: true }).molblock);
    };
    expect(differentIsomers(tag([7, 8, 7, 8]), tag([7, 8, 8, 7]))).toBe(true);
  });
});

describe('PtCl2(en)', () => {
  // (ethylenediamine's two nitrogens reach only neighboring corners, so there is one isomer: Miessler, Fischer and Tarr, §9.3)
  it('is one compound however it is drawn, and cisplatin still says which isomer it is', () => {
    const en: Chain = [[7, 1], [6, 1]], square = platinum([en, en, CHLORIDE, CHLORIDE], { ring: true }), crooked = platinum([en, en, CHLORIDE, CHLORIDE], { ring: true, crooked: true });
    expect(isomerShown(square)).toBe(isomerShown(crooked));
    expect(isomerShown(platinum([AMMINE, AMMINE, CHLORIDE, CHLORIDE]))).not.toBe('');
  });

  // (a ligand that can bind through either of two atoms makes linkage isomers: IUPAC Gold Book, "ambidentate"; DMSO binds through S or O)
  it('with a ligand bound through another atom is another compound: S-bound and O-bound DMSO', () => {
    const en: Chain = [[7, 1], [6, 1]], dmso = (bound: 'S' | 'O', crooked: boolean) => {
      const doc = new Doc();
      doc.edit('Draw', () => {
        const metal = doc.addAtom(0, 0, 78, { charge: 1 }).id, n1 = doc.addAtom(-14, -14, 7).id, n2 = doc.addAtom(14, -14, 7).id, c1 = doc.addAtom(-7, -28, 6).id, c2 = doc.addAtom(7, -28, 6).id;
        for (const n of [n1, n2]) doc.addBond(n, metal, 1, 'dative');
        doc.addBond(n1, c1, 1); doc.addBond(c1, c2, 1); doc.addBond(c2, n2, 1);
        doc.addBond(metal, doc.addAtom(-14, 14, 17).id, 1);
        const s = doc.addAtom(bound === 'S' ? (crooked ? 4 : 14) : 28, bound === 'S' ? 14 : 28, 16).id, o = doc.addAtom(bound === 'S' ? 28 : crooked ? 4 : 14, bound === 'S' ? 28 : 14, 8).id;
        doc.addBond(s, o, 2); doc.addBond(s, doc.addAtom(40, 20, 6).id, 1); doc.addBond(s, doc.addAtom(30, 44, 6).id, 1);
        doc.addBond(bound === 'S' ? s : o, metal, 1, 'dative');
      });
      return isomerShown(leftOutStereo(drawnOutMolfile(doc, doc.atoms.keys(), { coordination: true, files: true }).molblock));
    };
    expect(dmso('S', false)).not.toBe(dmso('O', false));
    expect(dmso('S', true)).toBe(dmso('S', false));
    expect(dmso('O', true)).toBe(dmso('O', false));
    // and PtCl2(en) itself has no other isomer to tell of
    expect(tellsIsomer(platinum([en, en, CHLORIDE, CHLORIDE], { ring: true }))).toBe(false);
    expect(tellsIsomer(platinum([AMMINE, AMMINE, CHLORIDE, CHLORIDE]))).toBe(true);
  });
});
