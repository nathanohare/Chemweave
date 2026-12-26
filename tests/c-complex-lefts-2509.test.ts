// @vitest-environment jsdom

// Older faults in the labels of complexes, coordinators #2509. One describe for each line of changes/c-complex-lefts-2509.md, in its order.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { expandWithMolblock } from '../src/chem/expand';
import { countElectrons } from '../src/chem/electrons';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

function typed(label: string) { const doc = new Doc(); return { doc, id: doc.edit('Draw', () => doc.addAtom(0, 0, 6, { label }).id) }; }
const all = async (doc: Doc) => await structures(doc) as unknown as { formula: string; smiles: string }[];
const read = async (label: string) => (await all(typed(label).doc))[0];
const count = (label: string) => { const { doc, id } = typed(label), [c] = countElectrons(doc, id); return c && { state: c.oxidation, electrons: c.electrons, types: c.ligands.map((l) => `${l.count}${l.type}`).join(' ') }; };
/** A label with a single bond to each of these elements. */
function joined(label: string, others: number[]) {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, 6, { label });
    others.forEach((z, i) => doc.addBond(doc.addAtom(i ? 14 : -14, 0, z).id, a.id));
    return a.id;
  });
  return { doc, id };
}

describe('a counterion with no brackets after a complex', () => {
  it('is an ion beside it', async () => {
    // no source needed: the same compounds as the labels with brackets, [CpRu(MeCN)3]PF6, whose anions are PF6−, ClO4−, BF4−, NO3−, I3− and CF3SO3−
    for (const [bare, boxed] of [['CpRu(MeCN)3PF6', '[CpRu(MeCN)3]PF6'], ['CpRu(MeCN)3ClO4', '[CpRu(MeCN)3]ClO4'], ['CpRu(MeCN)3NO3', '[CpRu(MeCN)3]NO3'], ['CpRu(MeCN)3OTf', '[CpRu(MeCN)3]OTf'], ['Cp2FeI3', '[Cp2Fe]I3'], ['Cp2FePF6', '[Cp2Fe]PF6'], ['Cu(MeCN)4ClO4', '[Cu(MeCN)4]ClO4'], ['Rh(cod)2BF4', '[Rh(cod)2]BF4'], ['Co(en)2Cl2NO3', '[Co(en)2Cl2]NO3'], ['Co(en)3NO3', '[Co(en)3]NO3'], ['Fe(bpy)3NO3', '[Fe(bpy)3]NO3']]) {
      const [a, b] = [await read(bare), await read(boxed)];
      expect([a.formula, a.smiles], bare).toEqual([b.formula, b.smiles]);
      expect(a.smiles, bare).toContain('+');
      expect(count(bare), bare).toEqual(count(boxed));
    }
    // ferrocenium, 17 electrons: Connelly and Geiger, Chem. Rev. 1996, 96, 877; [Cu(MeCN)4]PF6, copper(I): Kubas, Inorg. Synth. 1979, 19, 90 (d10 and four pairs, 18)
    expect(count('Cp2FePF6')).toMatchObject({ state: 3, electrons: 17 });
    expect(count('Cu(MeCN)4PF6')).toMatchObject({ state: 1, electrons: 18 });
  });
  it('is a ligand where a metal often holds it, and so are halides', async () => {
    // no source needed: a triflate on a palladium with two phosphines or on a zirconocene, three iodides on iron
    expect((await read('Pd(PPh3)2OTf')).smiles).toContain('[Pd]');
    expect((await read('Cp2ZrOTf')).smiles).not.toContain('+');
    expect((await read('Fe(CO)3I3')).smiles).toContain('[I][Fe]([I])[I]');
    expect(count('Rh(PPh3)3OTf')!.types).toBe('3L 1X');
  });
  it('is not read so on a label with a bond or a charge beside it, which keeps its warning', () => {
    // (on its own it has none)
    for (const label of ['CpRu(MeCN)3PF6', 'CpRu(MeCN)3NO3']) { const own = typed(label); expect(atomWarnings(own.doc, own.doc.atoms.get(own.id)!), label).toEqual([]); }
    const { doc, id } = joined('Cp2FePF6', [6]);
    expect([atomWarnings(doc, doc.atoms.get(id)!).length, countElectrons(doc, id).filter((c) => c.metal === id).length]).toEqual([1, 0]);
  });
  it('of nitrate on the metal has no hydrogens', async () => {
    // no source needed: silver with two NH3 and one NO3
    expect((await read('Ag(NH3)2NO3')).formula).toBe('AgH6N3O3');
    // (nor after halides, or alone: cobalt with two ethylenediamines, C2H8N2)
    expect((await read('Co(en)2Cl2NO3')).formula).toBe('C4H16Cl2CoN5O3');
    expect((await read('PdNO3')).formula).toBe('NO3Pd');
    for (const [label, formula] of [['VClNO3', 'ClNO3V'], ['PdOAcNO3', 'C2H3NO5Pd'], ['PdMeNO3', 'CH3NO3Pd']]) expect((await read(label)).formula, label).toBe(formula);
    // (one more ligand on a metal with places left is on it: six are taken with it)
    expect((await read('Ru(bpy)2ClNO3')).smiles).toContain('[O][Ru]');
  });
});

describe('silyl, germyl and stannyl groups in Electron Count', () => {
  it('are one X each', () => {
    // no source needed: a silyl, stannyl or silylmethyl group has one bond to the metal, an X ligand
    for (const label of ['PdSi(OEt)3', 'PdCH2Si(OMe)3', 'PdCH2SiMe2(t-Bu)', 'PdSnCl3', 'PdSn(CH2CH3)3']) expect(count(label), label).toEqual({ state: 1, electrons: 11, types: '1X' });
    expect(count('PtCl2(SnCl3)2')!.types).toBe('2X 2X');
  });
});

describe('a silyloxide with a dash, and OCH3 on titanium', () => {
  it('is on the metal by its oxygen', async () => {
    // no source needed: each is the same compound as the label with brackets
    for (const [label, same] of [['PdOSi(i-Pr)3', 'Pd(OSi(iPr)3)'], ['ZrOSiMe3', 'Zr(OSiMe3)'], ['TiOCH3Cl3', 'TiCl3(OMe)'], ['PdOSiMe2(t-Bu)', 'Pd(OSiMe2tBu)'], ['TiOCH2CH3', 'TiOEt']]) {
      const [a, b] = [await read(label), await read(same)];
      expect(a.formula, label).toBe(b.formula);
      expect(a.smiles, label).not.toContain('=');
    }
    // (an oxide stays one)
    expect((await read('TiOCl2')).smiles).toContain('=');
  });
});

describe('a main-group metal on a cyclopentadienyl', () => {
  it('has no hydrogens the label doesn\'t show', async () => {
    // no source needed: C5H5 and one metal atom
    for (const [label, formula] of [['CpAl', 'C5H5Al'], ['CpAl+', 'C5H5Al+'], ['CpGa', 'C5H5Ga'], ['CpSn', 'C5H5Sn'], ['CpPb', 'C5H5Pb']]) expect((await read(label)).formula.replace(/\s/g, ''), label).toBe(formula);
    // (the + beside the label is the metal's too)
    const { doc, id } = typed('CpSn');
    doc.edit('Charge', () => doc.updateAtom(id, { charge: 1 }));
    expect((await all(doc))[0].formula.replace(/\s/g, '')).toBe('C5H5Sn+');
    // (and once its label is drawn out: molfile atom lines name the elements in order)
    const drawn = doc.edit('Expand Label', () => expandWithMolblock(doc, id, '\n\n\n  6  6  0  0  0  0            999 V2000\n' + ['C', 'C', 'C', 'C', 'C', 'Sn'].map((el, i) => `${(i * 1.5).toFixed(4).padStart(10)}    0.0000    0.0000 ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0\n`).join('') + [[1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 2], [5, 1, 1], [1, 6, 1]].map((b) => b.map((n) => String(n).padStart(3)).join('') + '  0\n').join('') + 'M  END\n'));
    expect(drawn.length).toBeGreaterThan(5);
    expect([...doc.atoms.values()].filter((a) => a.charge).map((a) => [a.z, a.charge])).toEqual([[50, 1]]);
    // (the hydrogens it does show)
    expect((await read('CpAlH2')).formula).toBe('C5H7Al');
  });
});

describe('C5H10NH and C4H8NH on one atom', () => {
  it('are piperidine and pyrrolidine', async () => {
    for (const label of ['C5H10NH', 'C4H8NH']) {
      const { doc, id } = joined(label, [6]);
      expect((await all(doc))[0].smiles, label).toMatch(/1.*1/);
      expect(atomWarnings(doc, doc.atoms.get(id)!).length, label).toBe(1);
    }
  });
});

describe('carboxylates in a metal\'s label', () => {
  it('are joined by one oxygen', async () => {
    // no source needed: tin with four formates HCO2, tributyltin with propionate, dibutyltin with acetate and chloride, boron with three formates
    for (const [label, formula] of [['Sn(O2CH)4', 'C4H4O8Sn'], ['Bu3SnO2CC2H5', 'C15H32O2Sn'], ['Bu3SnO2CH', 'C13H28O2Sn'], ['Bu2SnO2CMeCl', 'C10H21ClO2Sn'], ['B(O2CH)3', 'C3H3BO6'], ['PdO2CH', 'CHO2Pd'], ['PdO2CC2H5', 'C3H5O2Pd'], ['PdO2CCH2CH2CH3', 'C4H7O2Pd'], ['PdO2CtBu', 'C5H9O2Pd'], ['PdO2C(t-Bu)', 'C5H9O2Pd'], ['PdO2CC(CH3)3', 'C5H9O2Pd'], ['PdO2CnBu', 'C5H9O2Pd'], ['PdO2CsBu', 'C5H9O2Pd'], ['PdO2C(CH3)', 'C2H3O2Pd'], ['PdClO2CMe', 'C2H3ClO2Pd'], ['Cp2ZrO2CH', 'C11H11O2Zr'], ['Bu2SnO2CMeO2CMe', 'C12H24O4Sn'], ['PdO2CHO2CH', 'C2H2O4Pd'], ['PdO2CMeOAc', 'C4H6O4Pd'], ['PdO2CMeOMe', 'C3H6O3Pd']]) {
      const { formula: found, smiles } = await read(label);
      expect(found, label).toBe(formula);
      expect(smiles, label).not.toMatch(/OO|O\]O|O\[O|\]=\[O/);
    }
    // (cesium with no carboxylate before it is cesium)
    expect((await read('CsBu')).smiles).toContain('[Cs+]');
    // (one X each in Electron Count)
    for (const label of ['PdO2CHCl', 'PdO2CC2H5Cl', 'PdO2CMeOTf']) expect(count(label), label).toEqual({ state: 2, electrons: 12, types: '1X 1X' });
  });
});

describe('H2OPtCH2 bonded by its CH2', () => {
  it('has a water on the platinum', async () => {
    // no source needed: water, H2O, beside CH3–CH2–Pt
    for (const label of ['H2OPtCH2', 'CH2PtOH2', 'CH2Pt(OH2)']) expect((await read(label)).formula, label).toBe('CH4OPt');
    for (const label of ['H2OPtCH2', 'CH2PtOH2']) expect((await all(joined(label, [6]).doc))[0].smiles.split('.').sort(), label).toEqual(['C[CH2][Pt]', 'O']);
  });
});

describe('a pyridine or an amine on two metals', () => {
  it('has a warning', () => {
    const warned = (label: string, others: number[]) => { const { doc, id } = joined(label, others); return atomWarnings(doc, doc.atoms.get(id)!).some((w) => w.includes('one lone pair')); };
    for (const label of ['py', 'NHC5H10', 'NMe3', 'H2NPh', 'HNMe2']) expect([warned(label, [46, 46]), warned(label, [46])], label).toEqual([true, false]);
    // (an amide has a bond and a pair, water has two pairs, and ethylenediamine two nitrogens)
    for (const label of ['NMe2', 'HNPh', 'NMe4', 'H2O', 'en']) expect(warned(label, [46, 46]), label).toBe(false);
  });
});
