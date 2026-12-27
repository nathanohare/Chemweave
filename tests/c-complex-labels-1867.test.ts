// @vitest-environment jsdom

// Labels of complexes and Electron Count: what the outside review of #1867 found. One describe for each line of
// changes/c-complex-labels-1867.md, in its order, then what that pull request had changed itself.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons, countSaltElectrons } from '../src/chem/electrons';
import { labelTipBonds } from '../src/chem/label-tip';
import { Doc } from '../src/model';

function typed(label: string) { const doc = new Doc(); return { doc, id: doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id) }; }
const read = async (label: string) => (await structures(typed(label).doc) as unknown as { formula: string; smiles: string }[])[0];
const ligands = (label: string) => { const { doc, id } = typed(label); return countElectrons(doc, id).flatMap((c) => c.ligands.map((l) => l.type)); };

/** A ring of atoms drawn with aromatic bonds, each `[element, label]`, with palladium on the first; `more` adds to it. */
function ringOn(ring: [number, string?][], more: (doc: Doc, ids: number[]) => void = () => {}): string[] {
  const doc = new Doc(), pd = doc.edit('Draw', () => {
    const turn = (i: number) => (i * 2 * Math.PI) / ring.length;
    const ids = ring.map(([z, label], i) => doc.addAtom(14 * Math.cos(turn(i)), 14 * Math.sin(turn(i)), z, label ? { label } : {}).id);
    ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % ids.length], 1.5));
    const m = doc.addAtom(40, 0, 46).id;
    doc.addBond(m, ids[0], 1);
    more(doc, ids);
    return m;
  });
  return countElectrons(doc, pd)[0].ligands.map((l) => l.type);
}

describe('ketones, aldehydes, amides, phosphine oxides, pyridine and THF in a complex\'s label', () => {
  it('are whole ligands', async () => {
    // no source needed: PdCl2 with acetone C3H6O, benzaldehyde C7H6O, trimethylphosphine oxide C3H9OP and pyridine C5H5N; TiCl4 with two THF C4H8O
    for (const [label, formula] of [['PdCl2(OCMe2)', 'C3H6Cl2OPd'], ['PdCl2(OCHPh)', 'C7H6Cl2OPd'], ['PdCl2(OPMe3)', 'C3H9Cl2OPPd'], ['PdCl2(C5H5N)', 'C5H5Cl2NPd'], ['PdCl2(NC5H5)', 'C5H5Cl2NPd'], ['TiCl4(OC4H8)2', 'C8H16Cl4O2Ti']]) expect((await read(label)).formula, label).toBe(formula);
    expect(ligands('PdCl2(OCMe2)').sort()).toEqual(['L', 'X']);
  });
});

describe('a silyloxide or OCH3 straight after a metal', () => {
  it('is on the metal by its oxygen', async () => {
    for (const [label, same] of [['PdOSiMe3', 'Pd(OSiMe3)'], ['PdOCH3', 'PdOMe'], ['PdOSiMe3Cl', 'PdCl(OSiMe3)']]) expect((await read(label)).smiles.split('').sort().join(''), label).toBe((await read(same)).smiles.split('').sort().join(''));
    expect((await read('PdOSiMe3')).smiles).not.toContain('=');
  });
});

describe('CpPtBu2 and CpNiPr2', () => {
  it('are a phosphine and an amine, with no metal', async () => {
    // no source needed: C5H5 with P and two C4H9, and with N and two C3H7
    expect((await read('CpPtBu2')).formula).toBe('C13H23P');
    expect((await read('CpNiPr2')).formula).toBe('C11H19N');
    // (platinum where it is one)
    expect((await read('(cod)PtMe2')).formula).toBe('C10H18Pt');
  });
});

describe('the phosphorus of a phosphole with a hydrogen, drawn with a circle', () => {
  it('gives the metal its lone pair', () => {
    // no source needed: the neutral phosphole C4H4PH is a phosphine
    expect(ringOn([[15], [6], [6], [6], [6]], (doc, ids) => { doc.addBond(ids[0], doc.addAtom(20, 20, 1).id, 1); })).toEqual(['L']);
  });
});

describe('a tritium in a label\'s formula', () => {
  it('is T', async () => {
    const { groupFormula } = await import('../src/chem/group-formula'), { labelGraph } = await import('../src/chem/labels');
    // no source needed: benzoic acid C7H6O2 with its acid hydrogen as D or T
    expect(groupFormula(labelGraph('TO2CPh', 0)!, 0)).toBe('C7H5O2T');
    expect(groupFormula(labelGraph('DO2CPh', 0)!, 0)).toBe('C7H5DO2');
  });
});

describe('an ethylene written (C2H4) in a complex\'s label', () => {
  it('is a ligand of its own', async () => {
    // no source needed: each C2H4 is H2C=CH2 beside the metal, whose other ligands stay on it (Zeise's anion is [PtCl3(C2H4)]−)
    for (const [label, count, formula] of [['CpRh(C2H4)2', 2, 'C9H13Rh'], ['CpCo(C2H4)2', 2, 'C9H13Co'], ['CpRh(CO)(C2H4)', 1, 'C8H9ORh'], ['Rh(C2H4)2Cl', 2, 'C4H8ClRh'], ['CpCo(P(OMe)3)(C2H4)', 1, 'C10H18CoO3P'], ['CpFe(CO)2(C2H4)+', 1, 'C9H9FeO2+'], ['[PtCl3(C2H4)]-', 1, 'C2H4Cl3Pt−']] as const) {
      const { smiles, formula: got } = await read(label);
      expect([smiles.split('.').filter((x) => x === 'C=C').length, got], label).toEqual([count, formula]);
    }
    expect((await read('CpRh(C2H4)2')).smiles).toMatch(/\[Rh\]\[CH\]1C=CC=C1|C1=C\[CH\]\(\[Rh\]\)C=C1/);
    expect(ligands('Rh(C2H4)2Cl').sort()).toEqual(['L', 'X']);
    // (a chain's CH2CH2 still)
    expect((await read('HO(C2H4)3OH')).formula).toBe('C6H14O2');
    expect((await read('Pd(C2H4OMe)Cl')).formula).toBe('C3H7ClOPd');
  });
});

describe('what the change had made worse', () => {
  it('keeps the chain of sulfur, selenium or tellurium atoms on a titanocene', async () => {
    // no source needed: Cp2TiS5 is two C5H5, Ti and five S, with no hydrogen on the chain
    for (const [label, formula] of [['Cp2TiS5', 'C10H10S5Ti'], ['Cp2MoS4', 'C10H10MoS4'], ['Cp2TiSe5', 'C10H10Se5Ti'], ['Cp2TiTe5', 'C10H10Te5Ti']]) expect((await read(label)).formula, label).toBe(formula);
  });
  it('counts a ring nitrogen whose ring has another with a group, or one shared by two rings, as L', () => {
    // no source needed: N-methylimidazole and imidazo[1,2-a]pyridine are neutral donors, pyrrolide an anion
    for (const label of ['NMe', 'NPh', 'NH', 'MeN']) expect(ringOn([[7], [6], [7, label], [6], [6]]), label).toEqual(['L']);
    expect(ringOn([[7], [6], [6], [7], [6]], (doc, ids) => {
      const chain = [ids[3], ...[0, 1, 2, 3].map((i) => doc.addAtom(-30 - i, 10 * i, 6).id), ids[4]];
      for (let i = 0; i + 1 < chain.length; i++) doc.addBond(chain[i], chain[i + 1], 1.5);
    })).toEqual(['L']);
    expect(ringOn([[7], [6], [6], [6], [6]])).toEqual(['X']);
  });
  it('counts an imidazolide between two metals the same however it was drawn, a dative bond too', () => {
    const count = (turned: boolean, dative = false) => {
      const doc = new Doc(), pd: number[] = [], spots = [[10, 0], [0, 10], [-10, 0], [-6, -10], [6, -10]], ids: number[] = [];
      doc.edit('Draw', () => {
        for (const i of turned ? [2, 1, 0, 4, 3] : [0, 1, 2, 3, 4]) ids[i] = doc.addAtom(spots[i][0], spots[i][1], i === 0 || i === 2 ? 7 : 6).id;
        for (let i = 0; i < 5; i++) doc.addBond(ids[i], ids[(i + 1) % 5], 1.5);
        for (const [x, n] of [[30, 0], [-30, 2]]) { const m = doc.addAtom(x, 0, 46).id; pd.push(m); const b = doc.addBond(ids[n], m, 1)!; if (dative && !n) doc.updateBond(b.id, { display: 'dative' }); }
      });
      const all = countElectrons(doc, pd[0]);
      return pd.map((m) => all.find((c) => c.metal === m)!.ligands.map((l) => l.type).join());
    };
    expect(count(true)).toEqual(count(false));
    expect(count(false).sort()).toEqual(['L', 'X']);
    for (const turned of [false, true]) expect(count(turned, true)).toEqual(['L', 'X']);
  });
  it('gives two metals with one charged chelate between them the same charge', () => {
    // no source needed: two Cu2+ with one acac− between them are the same by symmetry
    const doc = new Doc(), cu: number[] = [];
    doc.edit('Draw', () => {
      const acac = doc.addAtom(0, 0, 8, { label: 'acac', charge: -1 }).id;
      for (const x of [-30, 30]) { const m = doc.addAtom(x, 0, 29, { charge: 2 }).id; cu.push(m); doc.addBond(m, acac, 1); }
    });
    const all = countElectrons(doc, cu[0]);
    expect(all.map((c) => [c.charge, c.oxidation])).toEqual([[1, 2], [1, 2]]);
    expect(all.flatMap((c) => c.notes).join()).not.toContain('away from the metal');
  });
  it('takes no nitrosyl from an N with an O-alkyl or O-acyl, and one with a hydride after other ligands', () => {
    for (const label of ['PdNOiPr', 'PdNOtBu', 'PdNOAc', 'PdNOC2H5', 'PdNOH']) expect(ligands(label), label).toEqual([]);
    for (const label of ['Ru(PPh3)3NOH', 'Fe(CO)3NOH']) expect(ligands(label), label).toEqual(['L', 'LX', 'X']);
  });
  it('shows a metal that a nitrosyl gives nothing, and picks the three by where they are drawn', () => {
    const over = (order: number[]) => {
      const doc = new Doc(), at: number[] = [];
      doc.edit('Draw', () => { const n = doc.addAtom(0, 40, 7, { label: 'NO' }).id; for (let i = 0; i < 4; i++) at.push(doc.addAtom(i * 30, 0, 44).id); for (const i of order) doc.addBond(at[i], n, 1); });
      const all = countSaltElectrons(doc, new Set(at));
      return at.map((m) => all.find((c) => c.metal === m)?.notes.some((x) => x.includes('none here')));
    };
    expect(over([0, 1, 2, 3])).toEqual([false, false, false, true]);
    expect(over([3, 2, 1, 0])).toEqual([false, false, false, true]);
  });
  it('reads a ketone or phosphine oxide typed from its O whole in its tooltip', () => {
    for (const label of ['OCMe2', 'OSMe2', 'OPMe3']) { const { doc, id } = typed(label); expect(labelTipBonds(doc, doc.atoms.get(id)!), label).toEqual([]); }
    for (const label of ['OCHMe2', 'OMe']) { const { doc, id } = typed(label); expect(labelTipBonds(doc, doc.atoms.get(id)!), label).toEqual([1]); }
  });
});
