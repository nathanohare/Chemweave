// @vitest-environment jsdom

// Labels of metal complexes read wrongly: O2 on an iron porphyrin, phosphates on a metal, platinum hydrides, a written-out hydrogen sulfate.
// no source needed: each label is compared with the same compound written another way, but for the iron porphyrin's O2, whose source is beside its test

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { molfileToSave } from '../src/io/chem-formats';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { readBoilingPoint } from '../src/chem/boiling-point';
import { graftGroup } from '../src/chem/rgroup-draw';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

interface Mol { get_smiles(): string; delete(): void }
let rdkit: { get_mol(s: string): Mol | null };
beforeAll(async () => { rdkit = await createRequire(import.meta.url)('@rdkit/rdkit')() as typeof rdkit; }, 30000);

const smiles = (doc: Doc): string => {
  const m = rdkit.get_mol(molfileToSave(doc, doc.atoms.keys()).molblock), s = m?.get_smiles() ?? 'refused';
  m?.delete();
  return s;
};
const alone = (label: string): Doc => { const doc = new Doc(); doc.edit('Draw', () => { doc.addAtom(0, 0, 6, { label }); }); return doc; };
const saved = (label: string): string => smiles(alone(label));
/** A label on one single line from a metal. */
const onMetal = (z: number, label: string, charge = 0): Doc => {
  const doc = new Doc();
  doc.edit('Draw', () => { const a = doc.addAtom(0, 0, 6, { label, charge }), m = doc.addAtom(-14, 0, z); doc.addBond(m.id, a.id, 1); });
  return doc;
};
const warnings = (doc: Doc): string[] => [...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a));

describe('the O2 of an iron porphyrin or phthalocyanine', () => {
  // Held end-on and bent, Fe–O–O about 131° in Fe(PF)(1-MeIm)(O2): Bertini, Gray, Lippard and Valentine, Bioinorganic Chemistry, 1994, table 4.8.
  it.each(['Fe(TPP)O2', 'FeTPPO2', 'Fe(TPP)(O2)', 'Fe(Pc)O2', 'FePcO2', 'Fe(TPP)(O2)(py)', 'Fe(TPP)(1-MeIm)(O2)', 'Fe(py)(TPP)(O2)'])('%s is held by one oxygen', (label) => {
    expect(saved(label)).toMatch(/O=\[O\]->\[Fe\]|\[Fe\]\d?\d?\(?<-\[O\]=O/);
  });
  // A cobalt(II) one's is a superoxide on cobalt(III), Co–O–O•: R. D. Jones, D. A. Summerville and F. Basolo, Chem. Rev. 1979, 79, 139.
  it.each(['CoTPPO2', 'Co(TPP)(O2)', 'CoPcO2'])('%s is held by one oxygen, as a superoxide', (label) => expect(saved(label)).toMatch(/^\[O\]\[O\]\[Co\]/));
  it('agrees with its electron count, a neutral ligand on iron(II)', () => {
    const doc = alone('Fe(TPP)O2'), [c] = countElectrons(doc, [...doc.atoms.keys()][0]);
    expect(c.oxidation).toBe(2);
  });
  it.each(['Mn(TPP)O2', 'Pt(O2)(PPh3)2', 'Co(bpy)2(O2)', 'K[Fe(TPP)(O2)]', 'K[Co(TPP)O2]', 'K2[Fe(TPP)(O2)]', 'NBu4[Fe(TPP)(O2)]', '[Fe(TPP)(O2)]-', '[Fe(TPP)(O2)]+', 'NaFe(TPP)(O2)'])('%s keeps a peroxide held by both', (label) => expect(saved(label)).toMatch(/\[O\]\[O\]/));
  it('keeps a peroxide with its charge beside the label, as with it typed', () => {
    const doc = alone('Fe(TPP)(O2)');
    doc.edit('Charge', () => doc.updateAtom([...doc.atoms.keys()][0], { charge: -1 }));
    expect(smiles(doc)).toMatch(/\[O\]\d?\[O\]|\[O\]\d?\[Fe[^\]]*\]\S*\[O\]\d/);
    expect(smiles(doc)).not.toContain('=[O]->');
  });
  it.each([['Fe(TPP)O2H', 'FeTPPO2H'], ['FePcO2H', 'Fe(Pc)(O2H)'], ['Fe(TPP)O2CMe', 'FeTPPO2CMe']])('%s is read as %s is', (label, as) => {
    expect(saved(label)).toBe(saved(as));
    expect(saved(label)).not.toMatch(/=\[?Fe|\[Fe\]\d*\(=/);
  });
});

describe('a hydrogen phosphate on a metal', () => {
  it.each([['H2PO4-', 0], ['H2PO4−', 0], ['H2PO4', -1]])('%s with a charge of %i beside it is held by an oxygen', (label, charge) => {
    const doc = onMetal(29, label, charge);
    expect(smiles(doc)).toBe('O=P(O)(O)[O-]->[Cu]');
    expect(warnings(doc)).toEqual([]);
  });
  it.each([['HPO42-', 0], ['HPO4^2-', 0], ['HPO4', -2]])('%s with a charge of %i beside it has both its charges', (label, charge) => {
    const doc = onMetal(29, label, charge);
    expect(smiles(doc)).toBe('O=P([O-])(O)[O-]->[Cu]');
    expect(warnings(doc)).toEqual([]);
  });
});

describe('a hydrogen sulfate or a sulfate ester written from its oxygen', () => {
  it.each([['PdOSO3H', 'Pd(OSO3H)'], ['PdClOSO3H', 'PdCl(OSO3H)'], ['PdOSO3Me', 'Pd(OSO3Me)'], ['PdOSO3Ph', 'Pd(OSO3Ph)'], ['PdOSO3iPr', 'Pd(OSO3iPr)'], ['PdOSO3Bn', 'Pd(OSO3Bn)'], ['PdOSO3Tol', 'Pd(OSO3Tol)']])('%s is %s, no oxide', (label, as) => {
    expect(saved(label)).toBe(saved(as));
    expect(saved(label)).not.toMatch(/=\[Pd/);
  });
});

describe('platinum and gold with tert-butyls', () => {
  it.each(['XPhos', 'SPhos', 'BINAP', 'nbd', 'NH3', 'tBuXPhos', 'tBuDavePhos', 'CyJohnPhos', 'NH2Me', 'py', 'THF'])('HPtBu(%s) is a platinum hydride', (ligand) => {
    expect(saved(`HPtBu(${ligand})`)).toBe(saved(`PtH(Bu)(${ligand})`));
    expect(saved(`HPtBu(${ligand})`)).toMatch(/\[Pt/);
    expect(saved(`HPtBu(${ligand})`)).not.toMatch(/->?\[C\]|<-\[C\]/);
  });
  it.each(['HPtBu(Me)', 'HPtBu(Ph)'])('%s is still a phosphine', (label) => expect(saved(label)).not.toMatch(/Pt/));
  it.each([['AuPtBu2(Ph)Cl', 'AuCl(PtBu2Ph)'], ['AuPtBu2(Me)Cl', 'AuCl(PtBu2Me)'], ['AuPtBu2(Ad)Cl', 'AuCl(P(tBu)2(Ad))'], ['AuPtBu2(iPr)Cl', 'AuCl(P(tBu)2(iPr))']])('%s is %s', (label, as) => expect(saved(label)).toBe(saved(as)));
});

describe('aluminum with one group too many', () => {
  it.each(['AlEt3Cl', 'AlMe3Cl', 'GaMe3Cl'])('%s is said to be unlikely', (label) => expect(warnings(alone(label)).join()).toContain('higher oxidation state'));
  it.each(['AlEt2Cl', 'AlEtCl2', 'LiAlEt3Cl', 'AlEt2Cl(THF)', 'AlEt3Cl-', 'AlCl3', 'Me2AlCl2'])('%s is not', (label) => expect(warnings(alone(label)).join()).not.toContain('higher oxidation state'));
});

describe('a group put on a double bond', () => {
  const put = (label: string, charge = 0, order = 2, more: { on?: string; link?: boolean } = {}): boolean => {
    const drawing = new Doc();
    drawing.edit('Draw', () => { const p = drawing.addAtom(0, 0, 6, { attach: 'Wavy' }), a = drawing.addAtom(14, 0, 6, { label, charge }); drawing.addBond(p.id, a.id, 1); if (more.on) drawing.addBond(a.id, drawing.addAtom(28, 0, 6, { label: more.on }).id, 1); });
    const doc = new Doc();
    let r = 0;
    doc.edit('Draw', () => { const c = doc.addAtom(0, 0, 6); r = doc.addAtom(14, 0, 6, { label: 'R1' }).id; doc.addBond(c.id, r, order); if (more.link) doc.addBond(r, doc.addAtom(28, 0, 6).id, 1); });
    const { atoms, bonds } = drawing;
    let ok = false;
    doc.edit('Put', () => { ok = graftGroup(doc, r, { drawing: { atoms: [...atoms.values()], bonds: [...bonds.values()], captions: [], arrows: [], shapes: [] } }, ACS_1996.bondLength); });
    return ok;
  };
  it.each(['O2', 'S2', 'N=N', 'OCH2', 'NHCO', 'OC(O)', 'OSiMe2', 'SO2NH', 'O(CH2)2'])('%s links two atoms of the core by single bonds', (label) => expect(put(label, 0, 1, { link: true })).toBe(true));
  it.each([['SMe', 'Me'], ['PPh2', 'Ph']])('%s with a drawn %s has room for it', (label, on) => expect(put(label, 0, 2, { on })).toBe(true));
  it.each(['OMe', 'OH', 'NMe2', 'NO2', 'NH2', 'F', 'Cl', 'Br', 'SMe', 'SO2Me', 'SiMe3', 'PPh2'])('%s has no room for it', (label) => expect(put(label)).toBe(false));
  it.each(['O', 'NH', 'NMe', 'NOH', 'N2', 'CH2', 'CHMe', 'S', 'SMe2', 'S(O)Me2', 'PPh3', 'PPh', 'SiMe2'])('%s has', (label) => expect(put(label)).toBe(true));
  it.each([['NMe2', 1, 2], ['OMe', 1, 2], ['BMe2', -1, 2], ['NMe', 1, 3], ['N', 0, 3], ['N(=O)', 0, 3], ['OMe', 0, 1], ['Cl', 0, 1], ['SMe', 0, 1], ['SO2Me', 0, 1], ['PPh2', 0, 1]])('%s with a charge of %i has room for a bond of order %i', (label, charge, order) => expect(put(label, charge, order)).toBe(true));
});

describe('a boiling point given as a limit in words', () => {
  it.each(['greater than 200 °C (dec.)', '>200 °C (dec.)', 'above 200 °C (decomposes)', 'more than 200 °C (dec.)'])('%s is a limit', (text) => expect(readBoilingPoint([text])).toMatchObject({ c: 200, q: '>' }));
  it.each(['decomposes above 200 °C', 'Decomposes at 200 °C'])('%s says where that starts', (text) => expect(readBoilingPoint([text])?.q).toBeUndefined());
});
