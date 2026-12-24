// @vitest-environment jsdom

// Labels typed in unusual ways (coordinators #2277, #2299, #2300, #2310), read by the real chemistry engine. One describe for
// each line of changes/c-labels-2277.md, in its order. Each label is compared with the same substance typed or drawn the usual way.

import { describe, expect, it } from 'vitest';
import { structures } from '../src/cli/ops';
import { countElectrons } from '../src/chem/electrons';
import { labelGraph } from '../src/chem/labels';
import { labelTip } from '../src/chem/label-tip';
import { StructureChecks } from '../src/chem/warnings';
import { bracketCharge, dimerUnit, sureCharges } from '../src/text/charge-digits';
import { Doc } from '../src/model';

/** A label on its own (`on` 0) or on an atom of element `on`; its element `z`. */
function labeled(label: string, z: number, on = 0) {
  const doc = new Doc();
  let metal = 0;
  doc.edit('Draw', () => {
    const a = doc.addAtom(0, 0, z, { label }).id;
    if (on) { metal = doc.addAtom(20, 0, on).id; doc.addBond(a, metal, 1); }
  });
  return { doc, metal };
}
const smiles = async (doc: Doc) => (await structures(doc) as unknown as { smiles: string | null }[]).map((s) => s.smiles).join('.');
const read = (label: string, z: number, on = 0) => smiles(labeled(label, z, on).doc);
const warnings = (doc: Doc) => { const c = new StructureChecks(doc); c.update(); return [...c.atoms.values()].flat(); };
/** L and X of a platinum with this label on it. */
const lx = (label: string, z: number) => { const { doc, metal } = labeled(label, z, 78); return countElectrons(doc, metal).map((c) => [c.l, c.x])[0]; };

describe('lowered digits as characters', () => {
  it('are the counts of a label on a structure', async () => {
    for (const [label, plain, z] of [['CF₃', 'CF3', 6], ['CO₂⁻', 'CO2-', 6], ['NH₃⁺', 'NH3+', 7], ['NO₂', 'NO2', 7], ['C₆H₅', 'C6H5', 6], ['CO₂CH₃', 'CO2CH3', 6], ['OC₂H₅', 'OC2H5', 8]] as const) {
      const got = await read(label, z, 6);
      expect(got, label).toBe(await read(plain, z, 6));
      expect(got, label).not.toBe('');
      expect(warnings(labeled(label, z, 6).doc), label).toEqual([]);
    }
  });
  it('but the 2 of F₂⁻ is not its charge', () => expect(labelGraph('F₂⁻', 0)).toBeNull());
});

describe('a ketone and the like written from its O', () => {
  // (acetone, dimethyl sulfoxide, dimethylformamide, benzaldehyde and trimethylphosphine oxide: PubChem CID 180, 679, 6228, 240 and 69680)
  const names = [['OCMe2', 'CC(C)=O'], ['OC(CH3)2', 'CC(C)=O'], ['OSMe2', 'CS(C)=O'], ['OCHNMe2', 'CN(C)C=O'], ['OCHPh', 'O=Cc1ccccc1'], ['OPMe3', 'CP(C)(C)=O']] as const;
  it('is that molecule on its own', async () => {
    for (const [label, want] of names) expect(await read(label, 8), label).toBe(want);
  });
  it('gives a metal its lone pair', async () => {
    // no source needed: a neutral ligand is one L, and has the same hydrogens on the metal as on its own
    for (const [label] of names) expect(lx(label, 8), label).toEqual([1, 0]);
    expect(await read('OCMe2', 8, 78)).toBe('CC(C)=[O]->[Pt]');
    expect(await read('OCMe2', 8, 13)).toContain('CC(C)=[O+]');
  });
  it('but is an ether or alkoxide on a carbon or with its hydrogen', async () => {
    // no source needed: 2-methoxypropane from OCHMe2, and its group read as before with the H left out
    expect(await read('OCHMe2', 8, 6)).toBe(await read('OCMe2', 8, 6));
    expect(lx('OCHMe2', 8)).toEqual([0, 1]);
    expect(lx('OMe', 8)).toEqual([0, 1]);
  });
});

describe('a molecule typed as its formula', () => {
  it('is that molecule, joined to a metal by its N or O', async () => {
    // (hydrogen cyanide, pyridine, piperidine, pyrrolidine and tetrahydrofuran: PubChem CID 768, 1049, 8082, 31268 and 8028)
    for (const [label, want, z] of [['HCN', 'C#N', 7], ['C5H5N', 'c1ccncc1', 7], ['NC5H5', 'c1ccncc1', 7], ['C5H10NH', 'C1CCNCC1', 7], ['HNC5H10', 'C1CCNCC1', 7], ['HNC4H8', 'C1CCNC1', 7], ['OC4H8', 'C1CCOC1', 8]] as const) {
      expect(await read(label, z), label).toBe(want);
      expect(lx(label, z), label).toEqual([1, 0]);
      expect(await read(label, z, 78), label).toMatch(/<-|->/);
      expect(warnings(labeled(label, z, 78).doc), label).toEqual([]);
    }
  });
});

describe('an acetate written O2CMe inside a label', () => {
  it('is the acetate OAc is', async () => {
    for (const [label, same, z] of [['PhI(O2CMe)2', 'PhI(OAc)2', 53], ['B(O2CMe)3', 'B(OAc)3', 5], ['Si(O2CCH3)4', 'Si(OAc)4', 14], ['Bu3SnO2CMe', 'Bu3SnOAc', 50], ['NH4O2CMe', 'NH4OAc', 7], ['PhI(O2CCF3)2', 'PhI(OCOCF3)2', 53]] as const) {
      expect(await read(label, z), label).toBe(await read(same, z));
      expect(warnings(labeled(label, z).doc), label).toEqual([]);
    }
  });
});

describe('an acid written with its D or a dash', () => {
  it('is that acid', async () => {
    // benzoic acid, PubChem CID 243, and its O-deuterated form
    for (const label of ['DO2CPh', 'DOOCPh']) expect(await read(label, 6), label).toBe('[2H]OC(=O)c1ccccc1');
    expect(await read('HO2C-Ph', 6)).toBe('O=C(O)c1ccccc1');
  });
});

describe('an acid, ester, amide or aldehyde written from its other end on a metal', () => {
  it('is joined by its C=O oxygen', async () => {
    // no source needed: the oxygen with the double bond has the pair, and the ligand its hydrogens
    for (const [label, want] of [['HO2CMe', 'CC(O)=[O]->[Pt]'], ['H2NOCMe', 'CC(N)=[O]->[Pt]'], ['MeO2CMe', 'COC(C)=[O]->[Pt]'], ['OHCPh', '[Pt]<-[O]=Cc1ccccc1']] as const) {
      expect(await read(label, 6, 78), label).toBe(want);
      expect(lx(label, 6), label).toEqual([1, 0]);
    }
  });
});

describe('the tooltip of OHCH', () => {
  // formaldehyde, PubChem CID 712
  it('is formaldehyde', () => expect(labelTip('OHCH', [])?.formula).toBe('CH2O'));
});

describe('the charge of a complex with acetates', () => {
  it('is raised however they are written', () => {
    // no source needed: two halides and two carboxylates on palladium(II) leave 2−
    for (const acid of ['AcO', 'CH3CO2', 'CH3COO', 'CF3CO2', 'HCO2', 'O2CH', 'OAc', 'TFA']) { const t = `[PdCl2(${acid})2]2-`; expect(bracketCharge(t, t.length - 1), acid).toBe(1); }
    expect([...sureCharges('[PdCl2(TFA)2]2-')]).toEqual([13, 14]);
  });
  it('but the count of a dimer is not', () => {
    for (const f of ['[PdCl2(HOAc)]2', '[PdCl2(HOAc)2]2', '[PdCl2(EtOAc)2]2', '[Pd(OAc)2]2']) expect(dimerUnit(f), f).toBe(true);
    expect([...sureCharges('TS23-')]).toEqual([]);
  });
});
