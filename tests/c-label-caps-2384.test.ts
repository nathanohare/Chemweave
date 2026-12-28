// @vitest-environment jsdom
// Labels that read as another compound (coordinators #2384) and the size of what labels are written out to (#2392).
//
// Chemistry used:
// - Ammonium acetate, benzoate and formate are salts, NH4+ and a carboxylate (PubChem, under these names), and so are
//   ammonium iron(II) sulfate (Mohr's salt), cerium(IV) ammonium nitrate and ammonium tetrachloropalladate, whose metal is in the
//   anion (Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., chapters 25, 30 and 27).
// - Methyl thiocyanate is CH3–S–C≡N (PubChem, Methyl thiocyanate), trimethylsilyl isothiocyanate and isocyanate are Me3Si–N=C=S and
//   Me3Si–N=C=O (PubChem, Trimethylsilyl isothiocyanate and Trimethylsilyl isocyanate), and cyanogen azide is N≡C–N=N+=N− (PubChem, Cyanogen azide).
// - Diazomethane is CH2=N+=N− (PubChem, Diazomethane).
// - [Cp*RhCl2]2, [Rh(CO)2Cl]2 and [Rh(C2H4)2Cl]2 are dimers of two equal halves (Elschenbroich, Organometallics, 3rd ed.).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { labelGraph } from '../src/chem/labels';
import { readSpecies } from '../src/chem/species';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => {
  const m = RDKit.get_mol(text);
  if (!m) return 'not read';
  try { return m.get_smiles() as string; } finally { m.delete(); }
};
/** The SMILES of a label alone, or on one bond to a carbon. */
const read = (label: string, bonded = false): string => {
  const doc = new Doc();
  doc.edit('draw', () => {
    const a = doc.addAtom(100, 100, 6, { label });
    if (bonded) doc.addBond(doc.addAtom(80, 100, 6).id, a.id, 1);
  });
  return canonical(toMolfile(doc, [...doc.atoms.keys()]).molblock);
};
/** Each label with what it reads as, and with what it is. */
const all = (rows: [string, string][], bonded = false) => {
  for (const [label, smiles] of rows) expect([label, read(label, bonded)]).toEqual([label, canonical(smiles)]);
};
/** The elements and hydrogens of a label's molfile with metals in it, by its species' formula. */
const counts = (label: string): Record<number, number> => {
  const out: Record<number, number> = {};
  for (const a of labelGraph(label, 0)?.atoms ?? []) out[a.z] = (out[a.z] ?? 0) + 1;
  return out;
};

describe('Labels read as what they say', () => {
  it('an ammonium salt with its ammonium last is a salt, not a hydroxylamine', () => {
    all([['CH3CO2NH4', 'CC(=O)[O-].[NH4+]'], ['PhCO2NH4', 'O=C([O-])c1ccccc1.[NH4+]'], ['HCO2NH4', 'O=C[O-].[NH4+]'], ['HCOONH4', 'O=C[O-].[NH4+]'],
      ['AcONH4', 'CC(=O)[O-].[NH4+]'], ['PhSO3NH4', 'O=S(=O)([O-])c1ccccc1.[NH4+]'], ['NCCH2CO2NH4', 'N#CCC(=O)[O-].[NH4+]']]);
    all([['CO2NH4', 'CC(=O)[O-].[NH4+]'], ['CH2CO2NH4', 'CCC(=O)[O-].[NH4+]'], ['OSO3NH4', 'COS(=O)(=O)[O-].[NH4+]']], true);
    // (and one that isn't a salt stays as it was)
    all([['CH3CONH2', 'CC(N)=O'], ['NH4Cl', '[NH4+].[Cl-]'], ['(NH4)2SO4', '[NH4+].[NH4+].[O-]S(=O)(=O)[O-]']]);
  });
  it('the ammonium of a complex salt is beside its anion, not an amide on the metal', () => {
    for (const [label, n] of [['(NH4)2Fe(SO4)2', 2], ['(NH4)2Ce(NO3)6', 2], ['(NH4)2MoO4', 2], ['(NH4)2PdCl4', 2], ['NH4VO3', 1], ['NH4ReO4', 1], ['(NH4)2S', 2]] as const) {
      const g = labelGraph(label, 0)!, cations = g.atoms.flatMap((a, k) => (a.z === 7 && a.charge === 1 && a.hCount === 4 ? [k] : []));
      expect([label, cations.length, g.bonds.some((b) => cations.includes(b.a) || cations.includes(b.b)), g.atoms.reduce((t, a) => t + a.charge, 0)]).toEqual([label, n, false, 0]);
    }
  });
  it('a metal dimer in brackets is two of what is in them, whichever way its ligands are written', () => {
    for (const label of ['((CO)2RhCl)2', '[(CO)2RhCl]2', '(Rh(CO)2Cl)2', '[Rh(CO)2Cl]2']) expect([label, counts(label)]).toEqual([label, { 6: 4, 8: 4, 17: 2, 45: 2 }]);
    for (const label of ['(Cp*RhCl2)2', '[Cp*RhCl2]2', '[RhCp*Cl2]2']) expect([label, counts(label)]).toEqual([label, { 6: 20, 17: 4, 45: 2 }]);
    all([['((C2H4)2RhCl)2', 'C=C.C=C.C=C.C=C.[Cl][Rh].[Cl][Rh]'], ['[Rh(C2H4)2Cl]2', 'C=C.C=C.C=C.C=C.[Cl][Rh].[Cl][Rh]']]);
    // (two halves of 17 electrons are held by a bond between their metals)
    for (const [label, z] of [['((CO)4Co)2', 27], ['(Co(CO)4)2', 27], ['(Mn(CO)5)2', 25], ['(CpFe(CO)2)2', 26], ['(CpMo(CO)3)2', 42]] as const) {
      const g = labelGraph(label, 0)!, metals = g.atoms.flatMap((a, k) => (a.z === z ? [k] : []));
      expect([label, metals.length, g.bonds.filter((b) => metals.includes(b.a) && metals.includes(b.b)).map((b) => b.order)]).toEqual([label, 2, [1]]);
    }
    // (calomel and dichromium tetraacetate keep the bond they had)
    for (const [label, z] of [['(HgCl)2', 80], ['(Cr(OAc)2)2', 24]] as const) {
      const g = labelGraph(label, 0)!, metals = g.atoms.flatMap((a, k) => (a.z === z ? [k] : []));
      expect([label, g.bonds.some((b) => metals.includes(b.a) && metals.includes(b.b))]).toEqual([label, true]);
    }
    // (a complex ion short of its sign is no dimer)
    for (const label of ['[Ru(bpy)3]2', '[Fe(CN)6]2', '[PdCl4]2', '[PtCl6]2', '[Fe(CO)4]2']) expect([label, labelGraph(label, 0)]).toEqual([label, null]);
  });
  it('a phosphine or carbene with no brackets before an anion is a ligand of the metal', () => {
    const salts: [string, string][] = [['AuPPh3SbF6', 'Au(PPh3)SbF6'], ['AgPPh3BF4', 'Ag(PPh3)BF4'], ['AuPPh3ClO4', 'Au(PPh3)ClO4'], ['AgPPh3NO3', 'Ag(PPh3)NO3'], ['AuPPh3N3', 'Au(PPh3)N3'], ['AuPPh3SCN', 'Au(PPh3)SCN'], ['AuIPrSbF6', 'Au(IPr)SbF6'], ['AuIPrOTf', 'Au(IPr)OTf']];
    for (const [label, same] of salts) { expect(read(same)).not.toBe('not read'); expect([label, read(label)]).toEqual([label, read(same)]); }
  });
  it('the N of a diisopropylaminoethyl is no nickel', () => {
    for (const label of ['(C2H4)NiPr2', '(C2H4)PtBu2', '(C2H4)NiPrMe']) { expect(read(label, true)).not.toMatch(/Ni|Pt|\*|not read/); expect(labelGraph(label, 1)?.atoms.some((a) => a.z === (label[6] === 'N' ? 7 : 15))).toBe(true); }
  });
  it('a thiocyanate from its nitrogen, and a silyl isothiocyanate and isocyanate', () => {
    all([['NCSCH3', 'CSC#N'], ['NCSMe', 'CSC#N'], ['NCSPh', 'N#CSc1ccccc1'], ['NCSSiMe3', 'C[Si](C)(C)N=C=S'], ['NCOSiMe3', 'C[Si](C)(C)N=C=O'], ['NCS', read('NCS')]]);
    // (on a carbon NCSMe is a thioamide's, by its nitrogen)
    all([['NCSMe', 'CNC(C)=S']], true);
  });
  it('cyanogen azide, an azide on lead, two cyanides on zinc, diazomethane with deuterium and a nitrite', () => {
    all([['N3CN', 'N#CN=[N+]=[N-]'], ['CD2N2', '[2H]C([2H])=[N+]=[N-]'], ['NO2Na', '[Na+].[O-]N=O'], ['NO2K', '[K+].[O-]N=O']]);
    expect(counts('NCZnCN')).toEqual({ 6: 2, 7: 2, 30: 1 });
    expect(labelGraph('NCZnCN', 0)!.bonds.filter((b) => b.order === 3)).toHaveLength(2);
    expect(read('N3PbPh3')).toBe(read('Ph3PbN3'));
  });
  it('typing O2CNa on the way to a longer label does not stop with an error', () => {
    for (const label of ['O2CNa', 'O2CK', 'O2CLi', 'O2CNa2', 'O2CNH4']) for (const ext of [0, 1, 2]) expect(() => labelGraph(label, ext)).not.toThrow();
    expect(() => readSpecies('O2CNa')).not.toThrow();
    expect([labelGraph('O2CNa', 0), labelGraph('O2CNa', 1)]).toEqual([null, null]);
  });
  it('a dimer of any metal is read in every spelling, and in a file its halides hold both metals', () => {
    const file = (label: string) => {
      const doc = new Doc();
      doc.edit('draw', () => { doc.addAtom(100, 100, 6, { label }); });
      const out = toMolfile(doc, [...doc.atoms.keys()], undefined, { files: true });
      // (the pieces with a metal in them: a cyclooctadiene stays beside its metal)
      return { unread: out.unknownLabels, pieces: canonical(out.molblock).split('.').filter((x) => /Rh|Ir/.test(x)).length };
    };
    for (const label of ['(RhCl(COD))2', '[RhCl(COD)]2', '[Rh(COD)Cl]2', '[Rh(cod)Cl]2', '[Rh(CO)2Cl]2', '[Cp*RhCl2]2', '[Cp*IrCl2]2']) expect([label, file(label)]).toEqual([label, { unread: [], pieces: 1 }]);
    for (const [label, z] of [['[CpFe(CO)2]2', 26], ['[Fe(Cp)(CO)2]2', 26], ['[(CO)2FeCp]2', 26], ['[CpMo(CO)3]2', 42]] as const) {
      const g = labelGraph(label, 0)!, metals = g?.atoms.flatMap((a, k) => (a.z === z ? [k] : []));
      expect([label, metals?.length, g?.bonds.some((b) => metals.includes(b.a) && metals.includes(b.b))]).toEqual([label, 2, true]);
    }
    // (carbonyl halide anions short of their sign are no dimers; Ru(CO)3Cl2 is one, as tricarbonyldichlororuthenium(II) dimer)
    // (and [Rh(CO)2I2]−, the rhodium catalyst of the carbonylation of methanol: Forster, J. Am. Chem. Soc. 1976, 98, 846)
    for (const label of ['[Ru(CO)Cl5]2', '[Os(CO)Cl5]2', '[Re(CO)3Br3]2', '[Rh(CO)2I2]2', '[Rh(CO)2Cl2]2', '[Ir(CO)2I2]2', '[Rh(CO)2(I)2]2']) expect([label, labelGraph(label, 0)]).toEqual([label, null]);
    expect(counts('[Ru(CO)3Cl2]2')).toEqual({ 6: 6, 8: 6, 17: 4, 44: 2 });
    // (a fluorine or iodine of a ligand is no halide on the metal)
    expect(counts('[Rh(CO)2(SC6F5)]2')).toEqual({ 6: 16, 8: 4, 9: 10, 16: 2, 45: 2 });
    expect(counts('[Rh(CO)Cl(PF3)]2')).toEqual({ 6: 2, 8: 2, 9: 6, 15: 2, 17: 2, 45: 2 });
    expect(labelGraph('[Ru(CO)2Cl2(IPr)]2', 0)).not.toBeNull();
  });
  it('sodium and lithium carboxylates written from the oxygen are read, and the salts of saturated carbenes', () => {
    all([['O2CPhNa', 'PhCO2Na'], ['O2CMeNa', 'MeCO2Na'], ['O2CCF3Na', 'CF3CO2Na']].map(([a, b]) => [a, read(b)] as [string, string]));
    for (const [label, same] of [['AuSIPrSbF6', 'Au(SIPr)SbF6'], ['AgSIMesBF4', 'Ag(SIMes)BF4']]) { expect(read(same)).not.toBe('not read'); expect([label, read(label)]).toEqual([label, read(same)]); }
    for (const label of ['O2CCH2K', 'O2CCH2CH2Na']) expect(() => labelGraph(label, 0)).not.toThrow();
  });
  it('NO2Ag is an ion pair, and a dithiocyanate or half a label is not a silyl isothiocyanate', () => {
    expect(read('NO2Ag')).toBe(read('AgNO2'));
    expect(read('NCSCH2')).not.toMatch(/N=C=S/);
  });
});

describe('Labels in a molfile', () => {
  it('a double bond to a label with nothing drawn on its other side has no E or Z', () => {
    const alkene = (label: string, y: number, far = 9) => {
      const doc = new Doc();
      doc.edit('draw', () => {
        const a = doc.addAtom(100, 100, 6), b = doc.addAtom(126, y, 6, { label });
        doc.addBond(a.id, b.id, 2);
        doc.addBond(a.id, doc.addAtom(87, 77, 6).id, 1);
        doc.addBond(a.id, doc.addAtom(87, 123, far).id, 1);
      });
      return toMolfile(doc, [...doc.atoms.keys()], undefined, { files: true }).molblock;
    };
    for (const y of [85, 115]) for (const [label, smiles] of [['CHMe', 'CC=C(C)F'], ['CHPh', 'CC(F)=Cc1ccccc1'], ['NOH', 'CC(F)=NO'], ['NOMe', 'CC(F)=NOC'], ['CMeEt', 'CCC(C)=C(C)F']]) expect([label, y, canonical(alkene(label, y))]).toEqual([label, y, canonical(smiles)]);
    // (R groups by their names and atoms by their isotopes: two different groups on the carbon)
    const two = (a1: object, a2: object, files: boolean) => {
      const doc = new Doc();
      doc.edit('draw', () => { const a = doc.addAtom(100, 100, 6); doc.addBond(a.id, doc.addAtom(126, 85, 6, { label: 'NOH' }).id, 2); doc.addBond(a.id, doc.addAtom(87, 77, 6, a1).id, 1); doc.addBond(a.id, doc.addAtom(87, 123, 6, a2).id, 1); });
      return canonical(toMolfile(doc, [...doc.atoms.keys()], undefined, { files }).molblock);
    };
    for (const files of [true, false]) expect([two({ label: 'R1' }, { label: 'R2' }, files), two({}, { isotope: 13 }, files)].filter((s) => /[\\/]/.test(s) || s === 'not read')).toEqual([]);
    // (and with no E or Z to leave open the bond is a plain one)
    const marked = (mb: string) => mb.split('\n').some((l) => /^ *\d+ +\d+ +2 +3\b/.test(l) || /CFG=2/.test(l));
    expect([marked(alkene('CHMe', 115)), marked(alkene('CMe2', 115)), marked(alkene('CHMe', 115, 6)), marked(alkene('CH2', 115))]).toEqual([true, false, false, false]);
  });
  it('thousands of labels of thousands of atoms each are not all written out', () => {
    const doc = new Doc();
    doc.edit('draw', () => { for (let i = 0; i < 120; i++) doc.addAtom((i % 20) * 40, Math.floor(i / 20) * 40, 6, { label: '(CH2)1900' }); });
    const { molblock, unknownLabels } = toMolfile(doc, [...doc.atoms.keys()]);
    expect(unknownLabels.length).toBeGreaterThan(50);
    expect(molblock.length).toBeLessThan(10_000_000);
  }, 60_000);
  it('text boxes and lone ions count against the most atoms written, and one not written is named', () => {
    const doc = new Doc();
    doc.edit('draw', () => { for (let i = 0; i < 120; i++) doc.addAtom((i % 20) * 40, Math.floor(i / 20) * 40, 6, { label: '(CH2)1900NH3', charge: 1 }); });
    expect(toMolfile(doc, [...doc.atoms.keys()]).unknownLabels.length).toBeGreaterThan(50);
    const graph = readSpecies('CH3(CH2)1800CH3')!.graph;
    const out = toMolfile(new Doc(), [], undefined, { species: Array.from({ length: 120 }, (_, i) => ({ graph, x: i * 40, y: 0, text: 'CH3(CH2)1800CH3' })) });
    expect(out.unknownLabels.length).toBeGreaterThan(50);
    expect(out.molblock.length).toBeLessThan(10_000_000);
  }, 60_000);
});
