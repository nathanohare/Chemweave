// @vitest-environment jsdom
//
// Labels that were read, saved and counted as another structure (coordinators #2611, #2612, #2637), each with nothing said about it.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { countElectrons } from '../src/chem/electrons';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { addNicknames, labelGraph, removeNickname } from '../src/chem/labels';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { molfileToSave } from '../src/io/chem-formats';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label on its own, or on so many atoms of element z. */
function drawn(label: string, z = 0, bonds = 1, charge = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label, charge }).id;
    if (z) for (let k = 0; k < bonds; k++) doc.addBond(l, doc.addAtom(k ? -20 : 20, 3, z).id, 1);
    return l;
  });
  return { doc, id };
}
const saved = ({ doc }: { doc: Doc }): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);
const warned = ({ doc, id }: { doc: Doc; id: number }): string => atomWarnings(doc, doc.atoms.get(id)!).join(' ');
const reads = (label: string, smiles: string, z = 0): void => { const d = drawn(label, z); expect([saved(d), warned(d)], label).toEqual([canonical(smiles), '']); };
const count = (label: string) => { const { doc, id } = drawn(label), [c] = countElectrons(doc, id); return { electrons: c.electrons, oxidation: c.oxidation, ligands: c.ligands.map((l) => `${l.count} ${l.name}`).join(', ') }; };

const CF3SO2 = 'S(=O)(=O)C(F)(F)F', PCY3 = 'C1CCCCC1P(C1CCCCC1)C1CCCCC1';

describe('a sulfonate written out after a ligand in brackets', () => {
  // no source needed: triflate CF3SO3−, tosylate and mesylate, each held by an oxygen
  it.each([
    ['Pd(Cl)OSO2CF3', `Cl[Pd]O${CF3SO2}`], ['Pd(OAc)OSO2CF3', `CC(=O)O[Pd]O${CF3SO2}`], ['PdClOSO2CF3', `Cl[Pd]O${CF3SO2}`], ['Pd(OSO2CF3)OSO2CF3', `FC(F)(F)S(=O)(=O)O[Pd]O${CF3SO2}`],
    ['Pd(Me)OSO2C6H4Me', 'C[Pd]OS(=O)(=O)c1ccc(C)cc1'], ['Pd(Cl)OSO2Me', 'Cl[Pd]OS(C)(=O)=O'],
  ])('%s is on the metal by its oxygen, and the metal has no oxide', reads);
});

describe('dihydrogen', () => {
  // W(CO)3(H2)(PCy3)2: Kubas et al., J. Am. Chem. Soc. 1984, 106, 451, an intact H2 on 18-electron tungsten(0)
  it('in brackets on a metal is the whole molecule, first or last, and two hydrides are not', () => {
    for (const label of ['W(H2)(CO)3(PCy3)2', '(H2)W(CO)3(PCy3)2']) {
      reads(label, `[H][H].[C-]#[O+].[C-]#[O+].[C-]#[O+].[W].${PCY3}.${PCY3}`);
      expect(count(label), label).toMatchObject({ electrons: 18, oxidation: 0 });
    }
    expect(saved(drawn('W(H)2(CO)3(PCy3)2'))).not.toContain('[H][H]');
  });
});

describe('organic groups', () => {
  // no source needed: each written out from its label
  it('a nitro compound keeps the count and the charge of its last oxygen', () => {
    reads('NO2CH2CH2(O)-', '[O-]CC[N+](=O)[O-]');
    const d = drawn('NO2CH2CH2(O)2');
    expect(saved(d) === canonical('[O]CC[N+](=O)[O-]') && !warned(d)).toBe(false);
  });
  it.each([['EtMeCHO', 'COC(C)CC'], ['MeEtCHO', 'COC(C)CC'], ['Me2CHO', 'COC(C)C'], ['N2CH2CH3', 'CN=NCC'], ['N2CHMe2', 'CN=NC(C)C']])('%s on a methyl', (label, smiles) => reads(label, smiles, 6));
  it('an aldehyde with a ring between its methyl and CHO is still flagged on a bond, and a diazo carbon beside an azo group is still one', () => {
    expect(warned(drawn('4-MeC6H4CHO', 6))).not.toBe('');
    reads('N2CHN2Ph', '[N-]=[N+]=CN=Nc1ccccc1');
  });
});

describe('ligands of a metal', () => {
  // no source needed: diethyl ether beside two halides in brackets, as in PdCl2(OEt2); thiocyanates and cyanates of group 2, one − each
  it.each([
    ['Pd(Cl)2OEt2', 'Cl[Pd]Cl.CCOCC'], ['Mg(Br)2OEt2', 'Br[Mg]Br.CCOCC'], ['CaSCN2', 'N#CS[Ca]SC#N'], ['MgNCS2', 'S=C=N[Mg]N=C=S'],
    // (tert-butylphosphines with a benzyl or an adamantyl)
    ['ClAuPtBu2Bn', 'Cl[Au].CC(C)(C)P(Cc1ccccc1)C(C)(C)C'], ['ClAuPtBu2(Bn)', 'Cl[Au].CC(C)(C)P(Cc1ccccc1)C(C)(C)C'], ['PdPtBu2Bn', '[Pd].CC(C)(C)P(Cc1ccccc1)C(C)(C)C'],
    // (the aminophosphine, before its metal or after it, and dimethyl sulfide on tin)
    ['PdCl2(PtBu2NMe2)2', 'Cl[Pd]Cl.CN(C)P(C(C)(C)C)C(C)(C)C.CN(C)P(C(C)(C)C)C(C)(C)C'], ['(PtBu2NMe2)2PdCl2', 'Cl[Pd]Cl.CN(C)P(C(C)(C)C)C(C)(C)C.CN(C)P(C(C)(C)C)C(C)(C)C'], ['SnCl4Me2S', 'Cl[Sn](Cl)(Cl)Cl.CSC'],
    // (ethylene-d4 and tetrafluoroethylene, held by the double bond as ethylene is)
    ['Pt(C2D4)Cl2', 'Cl[Pt]Cl.[2H]C([2H])=C([2H])[2H]'], ['PdCl2(C2F4)', 'Cl[Pd]Cl.FC(F)=C(F)F'],
  ])('%s', reads);
  it('a butyl platinum hydride keeps its platinum, and the phosphine HPtBu2 has none', () => {
    expect(saved(drawn('HPtBu(PMe3)2'))).toContain('Pt');
    expect(saved(drawn('HPtBu2'))).not.toContain('Pt');
  });
  it('a nitrosyl after a cyclopentadienyl written out', () => {
    // CpNiNO and Cp*NiNO have 18 electrons (Elschenbroich, Organometallics, 3rd ed., 2006, chapter 15): 10 + 5 + 3
    for (const label of ['NiC5Me5NO', 'Ni(C5Me5)NO', 'NiCp*NO']) expect(count(label).electrons, label).toBe(18);
    // (an acetate after a pyridine is no nitrosyl)
    expect(count('PdC5H5NOAc').ligands).toBe('1 C5H5N, 1 OAc');
  });
  it('the count names each anion as it is typed', () => {
    expect(count('Pd(OAc)OCOCF3').ligands).toBe('1 OAc, 1 OCOCF3');
    expect(count('PdCl2(CH3OH)2').ligands).toBe('2 Cl, 2 CH3OH');
  });
});

describe('an oxyanion drawn on a metal', () => {
  // The anions by name in the IUPAC Red Book 2005, table IX; each holds a metal by an oxygen (kappa-O)
  const IONS: [string[], string][] = [
    [['SO42-', 'SO4²⁻', 'SO₄²⁻', 'SO4 2-', 'SO4(2-)'], 'O=S(=O)([O-])[O-]->[Cu]'], [['SeO42-', 'SeO4^2-'], 'O=[Se](=O)([O-])[O-]->[Cu]'], [['PO43-', 'PO4³⁻'], 'O=P([O-])([O-])[O-]->[Cu]'],
    [['CO32-', 'CO3²⁻'], 'O=C([O-])[O-]->[Cu]'], [['NO3-', 'NO₃⁻'], 'O=[N+]([O-])[O-]->[Cu]'], [['ClO4-', 'ClO₄⁻'], 'O=Cl(=O)(=O)[O-]->[Cu]'], [['HSO4-'], 'O=S(=O)(O)[O-]->[Cu]'], [['HCO3-'], 'O=C(O)[O-]->[Cu]'],
  ];
  it('is held by an oxygen, however its charge is typed', () => {
    for (const [labels, smiles] of IONS) for (const label of labels) reads(label, smiles, 29);
    reads('NO3', 'O=[N+]([O-])O[Cu]', 29);
    const beside = drawn('SO4', 29, 1, -2);
    expect(saved(beside)).toBe(canonical('O=S(=O)([O-])[O-]->[Cu]'));
  });
  it('so in the files that write the label as a group, which keep its name', () => {
    for (const [labels, smiles] of IONS) {
      const { doc, id } = drawn(labels[0], 29);
      expect(canonical(molfileToSave(doc, [...doc.atoms.keys()]).molblock), labels[0]).toBe(canonical(smiles));
      const again = readCdxml(writeCdxml(doc)).doc;
      // (its charge may come back beside the text: SO4 with 2−)
      expect([...again.atoms.values()].some((a) => a.label?.startsWith(doc.atoms.get(id)!.label!.replace(/[23]?-$/, ''))), labels[0]).toBe(true);
      expect(saved({ doc: again, id }), labels[0]).toBe(canonical(smiles));
    }
  });
  it('has a warning, in its own words, where a bond is left over or two metals share it', () => {
    for (const [label, bonds] of [['SO4', 1], ['SeO4', 1], ['CO3', 1], ['SO4', 2], ['SeO42-', 2], ['PO43-', 2]] as const) expect(warned(drawn(label, 29, bonds)), label).toContain(`“${label}” may be read wrongly`);
  });
  it('on a carbon is as it was', () => {
    expect(warned(drawn('SO42-', 6))).toContain('SO42-');
    expect(warned(drawn('NO3', 6))).not.toBe('');
  });
});

describe('from the review of these fixes', () => {
  // no source needed: each group is written out in the label itself (a methoxide is OCH3, joined by its O)
  it.each([
    ['AlEt2OCH3', 'CC[Al](CC)OC'], ['AlEt2OCHMe2', 'CC[Al](CC)OC(C)C'], ['AlEt2OCH2Ph', 'CC[Al](CC)OCc1ccccc1'], ['Pd(Cl)OCH3', 'Cl[Pd]OC'], ['Pd(Cl)OC(O)CF3', 'Cl[Pd]OC(=O)C(F)(F)F'],
  ])('an alkoxide or carboxylate written out after a ligand: %s', reads);
  it.each([
    ['Pd(Cl)OSO2F', 'Cl[Pd]OS(=O)(=O)F'], ['Pd(Cl)OS(O)2CF3', `Cl[Pd]O${CF3SO2}`], ['Pd(Cl)OSO2CH2CF3', 'Cl[Pd]OS(=O)(=O)CC(F)(F)F'], ['Pd(Cl)OSO2NMe2', 'Cl[Pd]OS(=O)(=O)N(C)C'],
  ])('more sulfonates: %s', reads);
  const PPH3 = 'c1ccccc1P(c1ccccc1)c1ccccc1';
  // no source needed: PPh3 is P(C6H5)3 beside the metal, which holds the methyl, C6F5, SCN, N3 or ONO2
  it.each([
    ['AuPPh3CH3', `C[Au].${PPH3}`], ['AuPPh3C6F5', `Fc1c(F)c(F)c([Au])c(F)c1F.${PPH3}`], ['PdPPh3SCN', `N#CS[Pd].${PPH3}`], ['PdPPh3N3', `[N-]=[N+]=N[Pd].${PPH3}`], ['PdPPh3ONO2', `O=[N+]([O-])O[Pd].${PPH3}`],
  ])('an anion after a phosphine is on the metal, not on the phosphorus: %s', reads);
  // no source needed: PtBu3 is P(C(CH3)3)3 and PtBu2Me P(C(CH3)3)2CH3, beside the metal and its chloride
  it.each([
    ['AuClPtBu3', 'Cl[Au].CC(C)(C)P(C(C)(C)C)C(C)(C)C'], ['PdPtBu32', '[Pd].CC(C)(C)P(C(C)(C)C)C(C)(C)C.CC(C)(C)P(C(C)(C)C)C(C)(C)C'], ['AuClPtBu2Me', 'Cl[Au].CP(C(C)(C)C)C(C)(C)C'],
  ])('a tert-butylphosphine after a halide is no platinum: %s', reads);
  // no source needed: a phenylacetylide is C6H5C≡C−
  it.each([['NaC2Ph', '[Na+].[C-]#Cc1ccccc1'], ['LiC2SiMe3', '[Li+].[C-]#C[Si](C)(C)C']])('an acetylide by its formula: %s', reads);
  // no source needed: each is written out in its label
  it('a chain or a phosphinite in brackets or without keeps its ether', () => {
    reads('Pd(CH2)2OCH3', '[Pd]CCOC');
    reads('PdPPh2OCH3', '[Pd].COP(c1ccccc1)c1ccccc1');
    reads('NaC2H5', '[Na+].[CH2-]C');
  });
  // no source needed: ethyl diazoacetate is EtO2C–CH=N2, whose carbon loses its H
  it('a diazo anion on a metal is held by its carbon', () => {
    reads('EtO2CCN2-', 'CCOC(=O)C([Pd])=[N+]=[N-]', 46);
    reads('CHN2-', '[Pd]C=[N+]=[N-]', 46);
  });
  // no source needed: ethyl isocyanoacetate is C≡N–CH2–CO2Et
  it('warnings: kept for a cyanamide typed short and a sulfate on aluminum, none for an isocyanide with a CH2', () => {
    for (const label of ['NCN2-', 'H2CN-']) expect(warned(drawn(label)), label).toContain('may be read wrongly');
    for (const label of ['SO42-', 'CO32-']) expect(warned(drawn(label, 13)), label).toContain('may be read wrongly');
    expect(warned(drawn('BF3(THF)', 29))).toContain('5 bonds');
    reads('AuCl(CNCH2CO2Et)', 'Cl[Au].[C-]#[N+]CC(=O)OCC');
    expect(warned(drawn('FeSCN2+'))).toBe('');
  });
});

describe('from the outside review', () => {
  // the iron(III) thiocyanate complex is Fe(SCN) 2+: Frank and Oswalt, J. Am. Chem. Soc. 1947, 69, 1321
  it.each([['FeSCN2+', 'N#CS[Fe+2]'], ['FeCN2+', 'N#C[Fe+2]'], ['CoSCN2+', 'N#CS[Co+2]'], ['Fe(SCN)2+', 'N#CS[Fe+]SC#N']])('one thiocyanate and the charge of its complex: %s', reads);
  // no source needed: each ligand is written out in its label
  it.each([
    ['W(CO)5(H2)+', '[H][H].[W+].[C-]#[O+].[C-]#[O+].[C-]#[O+].[C-]#[O+].[C-]#[O+]'], ['PdCl2Et2SO', 'Cl[Pd]Cl.CCS(=O)CC'], ['AuClPtBu2Ad', 'Cl[Au].CC(C)(C)P(C(C)(C)C)C12CC3CC(CC(C3)C1)C2'], ['AuClPtBu2Tol', 'Cl[Au].Cc1ccc(P(C(C)(C)C)C(C)(C)C)cc1'],
  ])('a whole ligand stays whole: %s', reads);
  it('an adduct with a respelled donor gives a metal nothing', () => {
    for (const label of ['BF3(MeOH)', 'BF3(Me2CO)', 'SbCl5(Et2SO)']) expect(warned(drawn(label, 29)), label).toMatch(/has [57] bonds/);
  });
  it('a metal with too many nitro groups or an alkali metal on a solvent with no pair to give is said, a nitrosyl not', () => {
    expect(warned(drawn('Zn(NO2)3'))).toContain('higher oxidation state');
    expect(warned(drawn('Co(CO)3(NO)'))).toBe('');
    for (const label of ['Li(CH2Cl2)+', 'Na(CHCl3)+']) expect(warned(drawn(label)), label).toContain("can't be read");
  });
  it('unpaired brackets and a sulfate on aluminum with its charge set beside it are said', () => {
    for (const label of ['SO4)', 'SO4(2-']) expect(warned(drawn(label, 29)), label).toContain("don't pair up");
    expect(warned(drawn('SO4', 13, 1, -2))).not.toBe('');
  });
  it('a diazo anion counts the same however its digits are typed, and keeps its charge where it gives a pair', () => {
    const on = (label: string, dative = false) => {
      const { doc, id } = drawn(label, 46);
      if (dative) doc.edit('Bond', () => { for (const b of doc.bonds.values()) doc.updateBond(b.id, { display: 'dative' }); });
      const metal = [...doc.atoms.values()].find((a) => a.z === 46)!.id;
      return { count: countElectrons(doc, metal).map((c) => [c.electrons, c.oxidation]), smiles: saved({ doc, id }) };
    };
    expect(on('EtO2CCN2-').count).toEqual(on('EtO₂CCN₂⁻').count);
    expect(on('EtO2CCN2-').count[0][1]).toBe(1);
    expect(on('Me3SiCN2-', true).smiles).not.toBe(on('Me3SiCN2-').smiles);
  });
  it('one alkoxide with a numbered group keeps the number', () => {
    expect(labelGraph('TiOR1')!.atoms.find((a) => a.dummy)!.generic).toBe('R1');
    expect(labelGraph('TiOR4')!.atoms.filter((a) => a.dummy).map((a) => a.generic)).toEqual(['R', 'R', 'R', 'R']);
  });
  it("the person's own abbreviation is what they say, in a complex too", () => {
    addNicknames({ acetone: 'O=C([2H])[2H]' });
    try { expect(saved(drawn('PdCl2(acetone)2'))).toContain('[2H]'); } finally { removeNickname('acetone'); }
    // no source needed: acetone is CH3COCH3
    reads('PdCl2(acetone)2', 'Cl[Pd]Cl.CC(C)=O.CC(C)=O');
  });
});
