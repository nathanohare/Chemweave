// @vitest-environment jsdom
//
// Labels that were read as another structure with no warning: alkoxides, thiolates, hydroxides and cyanides counted without brackets
// after a metal, phosphites and tert-butyl phosphines spelled P last, groups in brackets from their far end, and nitro aryls with an oxo.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { expandBetween } from '../src/chem/expand-bridge';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { labelBridge } from '../src/chem/diatomic-bridge';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { countElectrons } from '../src/chem/electrons';
import { molfileToSave, readMolfile } from '../src/io/chem-formats';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label with methyls on it. */
function drawn(label: string, bonds = 0): { doc: Doc; id: number } {
  const doc = new Doc();
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label }).id;
    for (let k = 0; k < bonds; k++) doc.addBond(doc.addAtom(k ? 20 : -20, 0, 6).id, l);
    return l;
  });
  return { doc, id };
}
const warned = ({ doc, id }: { doc: Doc; id: number }): string => atomWarnings(doc, doc.atoms.get(id)!).join(' ');
const saved = ({ doc }: { doc: Doc }): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);
/** The two labels are the same compound, whole and on a methyl, and neither has a warning. */
function same(label: string, bracketed: string, ons = [0, 1]): void {
  for (const on of ons) {
    const [a, b] = [drawn(label, on), drawn(bracketed, on)];
    expect(saved(b), bracketed).not.toMatch(/refused|^\*$/);
    expect([saved(a), warned(a)], `${label} on ${on}`).toEqual([saved(b), warned(b)]);
  }
}

describe('ligands counted after a metal without brackets', () => {
  // no source needed: each is compared with the same formula with its brackets; the states are the metals' ordinary ones (Greenwood and
  // Earnshaw, Chemistry of the Elements, 2nd ed., 1997: Ti(IV), V(V), Al(III), Pd(II), Cu(II), Zn(II))
  it.each([
    ['TiOiPr4', 'Ti(OiPr)4'], ['TiOMe4', 'Ti(OMe)4'], ['TiClOiPr3', 'TiCl(OiPr)3'], ['TiOiPr3Cl', 'Ti(OiPr)3Cl'], ['ZrOtBu4', 'Zr(OtBu)4'], ['VOOiPr3', 'VO(OiPr)3'], ['CpTiOiPr3', 'CpTi(OiPr)3'],
    ['AuSPh', 'Au(SPh)'], ['PdSMe', 'Pd(SMe)'], ['AuPPh3SPh', 'Au(PPh3)(SPh)'], ['PdPPh3OtBu', 'Pd(PPh3)(OtBu)'], ['PdOTFA', 'Pd(OCOCF3)'], ['PdOTFA2', 'Pd(OCOCF3)2'], ['PdPPh3OTFA', 'Pd(PPh3)(OCOCF3)'],
    ['FeOH3', 'Fe(OH)3'], ['PdCN2', 'Pd(CN)2'], ['NiCN2', 'Ni(CN)2'], ['PdPPh3CN2', 'Pd(PPh3)(CN)2'], ['CeCN3', 'Ce(CN)3'],
  ])('%s is %s', (label, bracketed) => same(label, bracketed));
  // no source needed: as above; with no bond, where the metal's state has room for both
  it.each([
    ['PdOMe2', 'Pd(OMe)2'], ['PdOEt2', 'Pd(OEt)2'], ['PdOiPr2', 'Pd(OiPr)2'], ['PdOPh2', 'Pd(OPh)2'], ['CuOMe2', 'Cu(OMe)2'], ['NiOEt2', 'Ni(OEt)2'], ['PdSPh2', 'Pd(SPh)2'], ['HgSPh2', 'Hg(SPh)2'],
    ['NiOH2', 'Ni(OH)2'], ['CuOH2', 'Cu(OH)2'], ['AlOMe3', 'Al(OMe)3'], ['TiCl2OiPr2', 'TiCl2(OiPr)2'], ['Cp2TiOMe2', 'Cp2Ti(OMe)2'], ['Cp2ZrSPh2', 'Cp2Zr(SPh)2'], ['Me2SnOMe2', 'Me2Sn(OMe)2'],
    ['PdPPh3OMe2', 'Pd(PPh3)(OMe)2'], ['PdPPh3OH2', 'Pd(PPh3)(OH2)'], ['PdOH2', 'Pd(OH2)'], ['PdOMe2PPh3', 'Pd(OMe)2(PPh3)'], ['NiCN42-', 'Ni(CN)42-'], ['FeCN64-', 'Fe(CN)64-'],
  ])('%s on its own is %s', (label, bracketed) => same(label, bracketed, [0]));
  // no source needed: as above; the metal has its charges already, so the last ligand is a whole ether, sulfide or water
  it.each([
    ['PdCl2OEt2', 'PdCl2(OEt2)'], ['ZnCl2OMe2', 'ZnCl2(OMe2)'], ['MgBr2OEt2', 'MgBr2(OEt2)'], ['AuClSMe2', 'AuCl(SMe2)'], ['CuBrSMe2', 'CuBr(SMe2)'], ['PdCl2SMe2', 'PdCl2(SMe2)'],
    ['PdOH2Cl2', 'Pd(OH2)Cl2'], ['ZnMe2OEt2', 'ZnMe2(OEt2)'], ['AgSMe2', 'Ag(SMe2)'], ['AuCl2SMe2PPh3', 'AuCl2(SMe2)(PPh3)'],
  ])('%s is %s, one neutral ligand', (label, bracketed) => same(label, bracketed));
  it('leaves an oxo, a peroxide and a phthalocyanine\'s oxo as they were', () => {
    for (const [label, count] of [['TiO2', 2], ['VOCl3', 1], ['MoO2Cl2', 2], ['VOPc', 1]] as const) expect(saved(drawn(label)).split('=[').length + saved(drawn(label)).split(']=[').length - 2, label).toBeGreaterThanOrEqual(count);
  });
  it('flags MCN2 of calcium, strontium, barium and lead, which is their cyanamide\'s formula', () => {
    for (const label of ['CaCN2', 'SrCN2', 'BaCN2', 'PbCN2']) for (const on of [0, 1]) expect(warned(drawn(label, on)), label).not.toBe('');
  });
  it('counts the metal\'s oxidation state from them', () => {
    // no source needed: two anionic ligands are palladium(II), four are titanium(IV)
    for (const [label, state] of [['PdOMe2', 2], ['PdCN2', 2], ['PdCl2OEt2', 2], ['AuClSMe2', 1], ['TiOiPr4', 4], ['PdPPh3OMe2', 2], ['VOOiPr3', 5], ['FeOH3', 3]] as const) { const { doc, id } = drawn(label); expect(countElectrons(doc, id)[0]?.oxidation, label).toBe(state); }
  });
});

describe('more ligands counted or joined without brackets', () => {
  // no source needed: each is compared with the same formula with its brackets
  it.each([
    ['PdCN2dppe', 'Pd(CN)2(dppe)'], ['PtCN2cod', 'Pt(CN)2(cod)'], ['PdCN2PPh3', 'Pd(CN)2(PPh3)'], ['Cp2TiCN2', 'Cp2Ti(CN)2'], ['PtMe2CN2', 'PtMe2(CN)2'], ['K4FeCN6', 'K4Fe(CN)6'], ['KAuCN2', 'KAu(CN)2'], ['PdCNCl', 'Pd(CN)Cl'], ['PdPPh3CNCl', 'Pd(PPh3)(CN)Cl'], ['HgSCN2', 'Hg(SCN)2'],
    ['MoO2OtBu2', 'MoO2(OtBu)2'], ['CrO2OtBu2', 'CrO2(OtBu)2'], ['TiOMe2OEt2', 'Ti(OMe)2(OEt)2'], ['TiOTMS4', 'Ti(OTMS)4'], ['Cp2MoSPh2', 'Cp2Mo(SPh)2'], ['CpNiSPh', 'CpNi(SPh)'], ['Rh2OAc4', 'Rh2(OAc)4'], ['AuPPh3SH', 'Au(PPh3)(SH)'], ['Rh2OAc4(H2O)2', 'Rh2(OAc)4(H2O)2'], ['VOCN2', 'VO(CN)2'], ['PdCl2(Ph2POCH2CH3)2', 'PdCl2(P(OEt)Ph2)2'],
  ])('%s is %s', (label, bracketed) => same(label, bracketed, [0]));
  // no source needed: as above; the halides of a metal's lower state take an ether or water (Greenwood and Earnshaw, chapters 10, 22 and 23)
  it.each([['SnCl2OH2', 'SnCl2(OH2)'], ['SnCl2OEt2', 'SnCl2(OEt2)'], ['VCl3OEt2', 'VCl3(OEt2)'], ['MoCl4OEt2', 'MoCl4(OEt2)'], ['UCl4OEt2', 'UCl4(OEt2)']])('%s is the adduct %s', (label, bracketed) => same(label, bracketed));
  // no source needed: sec-butoxides and trifluoroacetates written out
  it.each([['Al(OsBu)3', 'CCC(C)[O][Al]([O]C(C)CC)[O]C(C)CC'], ['AlOsBu3', 'CCC(C)[O][Al]([O]C(C)CC)[O]C(C)CC'], ['AlEt2OEt', 'CC[O][Al]([CH2]C)[CH2]C'], ['PhHgOTFA', 'O=C([O][Hg][c]1ccccc1)C(F)(F)F']])('%s is what it spells', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  it('CH2OTFA has one oxygen between its carbon and the acyl', () => {
    // no source needed: ethyl trifluoroacetate written out
    expect(saved(drawn('CH2OTFA', 1))).toBe(canonical('CCOC(=O)C(F)(F)F'));
  });
  it('osmium is still osmium', () => {
    // no source needed: osmium tetroxide and the chloride, written out
    expect(saved(drawn('OsO4'))).toBe(canonical('O=[Os](=O)(=O)=O'));
    expect(saved(drawn('OsCl3'))).toBe(canonical('Cl[Os](Cl)Cl'));
  });
});

describe('a borohydride with its boron after the groups', () => {
  // no source needed: each is compared with the same salt written boron first
  it.each([['LiEt3BH', 'LiBHEt3'], ['K(sBu)3BH', 'KBH(sBu)3'], ['LisBu3BH', 'LiBH(sBu)3'], ['Na(AcO)3BH', 'NaBH(OAc)3'], ['Li(OtBu)3AlH', 'LiAlH(OtBu)3']])('%s is %s', (label, other) => same(label, other, [0]));
});

describe('diazo compounds with their hydrogen or metal after the N2', () => {
  // Structures by name in PubChem: ethyl diazoacetate, phenyldiazomethane; no source needed for the others: the same group with tin or a chain
  it.each([
    ['EtO2CC(=N2)H', 'CCOC(=O)C=[N+]=[N-]'], ['PhC(N2)H', '[N-]=[N+]=Cc1ccccc1'], ['PhC(N2)SnBu3', 'CCCC[Sn](CCCC)(CCCC)C(=[N+]=[N-])c1ccccc1'], ['Bu3SnCHN2', 'CCCC[Sn](CCCC)(CCCC)C=[N+]=[N-]'], ['PhN2(CH2)2N2Ph', 'c1ccccc1N=NCCN=Nc1ccccc1'],
  ])('%s alone is that compound', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  it('on a structure, where the carbon has no bond left, they are flagged', () => {
    for (const label of ['EtO2CC(=N2)H', 'PhC(N2)H', 'EtO2CC(N2)Li']) expect(warned(drawn(label, 1)), label).not.toBe('');
  });
});

describe('the tooltip of a metal with counted ligands', () => {
  // no source needed: the formula of the same label with its brackets, whole
  it.each([['PdOMe2', 'C2H6O2Pd'], ['Cp2TiOMe2', 'C12H16O2Ti'], ['PdPPh3OMe2', 'C20H21O2PPd'], ['PdCl2OEt2', 'C4H10Cl2OPd']])('%s alone has the formula %s', (label, formula) => {
    const { doc, id } = drawn(label);
    expect(labelTip(label, labelTipBonds(doc, doc.atoms.get(id)!))?.formula).toBe(formula);
  });
});

describe('phosphorus and sulfur ligands spelled another way', () => {
  // no source needed: each is compared with the same ligand written P or S first
  it.each([
    ['(Me2SO)2PdCl2', 'PdCl2(DMSO)2'], ['(MeOPPh2)2PdCl2', 'PdCl2(P(OMe)Ph2)2'], ['PdCl2(Ph2POEt)2', 'PdCl2(P(OEt)Ph2)2'], ['PdCl2(MeOPtBu2)2', 'PdCl2(P(OMe)(tBu)2)2'], ['PdCl2((MeO)2PPh)2', 'PdCl2(P(OMe)2Ph)2'], ['PdCl2((o-Tol)3P)2', 'PdCl2(P(o-Tol)3)2'], ['PdCl2((o-Tol)PtBu2)2', 'PdCl2(P(tBu)2(o-Tol))2'], ['PdCl2((3,5-Xyl)2PtBu)2', 'PdCl2(P(tBu)(3,5-Xyl)2)2'],
    ['PdCl2((t-BuO)3P)2', 'PdCl2(P(OtBu)3)2'], ['PdCl2(t-BuOPPh2)2', 'PdCl2(P(OtBu)Ph2)2'], ['PdCl2(BnOPPh2)2', 'PdCl2(P(OBn)Ph2)2'], ['PdCl2(3,5-XylP(tBu)2)2', 'PdCl2(P(tBu)2(3,5-Xyl))2'], ['PdCl2((t-Bu)2PPh)2', 'PdCl2(P(tBu)2Ph)2'],
    ['MePd(Me2SO)2Cl', 'PdMe(DMSO)2Cl'], ['MePd(MeOPPh2)2Cl', 'PdMe(P(OMe)Ph2)2Cl'], ['MePd((MeO)3P)2Cl', 'PdMe(P(OMe)3)2Cl'], ['Cl2Pd(PhP(tBu)2)2', 'PdCl2(P(tBu)2Ph)2'],
  ])('%s is %s', (label, other) => same(label, other));
  it.each(['(o-Tol)PtBu2', 'tBu2Po-Tol', 'o-TolPtBu2'])('%s is the phosphine, not platinum or polonium', (label) => {
    // no source needed: di-tert-butyl(2-methylphenyl)phosphine as its name says
    expect(saved(drawn(label))).toBe(canonical('Cc1ccccc1P(C(C)(C)C)C(C)(C)C'));
    expect(warned(drawn(label))).toBe('');
  });
});

describe('a group in brackets from its far end', () => {
  // Structures by name in PubChem: dinitromethane, trinitromethane, decafluorobenzophenone, diphenylmethane, acetylacetone, dimethyl malonate, 1,3-dimethylurea, dimesylamine, diethyl malonate
  it.each([
    ['(O2N)2CH2', 'C([N+](=O)[O-])[N+](=O)[O-]'], ['(O2N)3CH', 'C([N+](=O)[O-])([N+](=O)[O-])[N+](=O)[O-]'], ['(F5C6)2CO', 'O=C(c1c(F)c(F)c(F)c(F)c1F)c1c(F)c(F)c(F)c(F)c1F'], ['(H5C6)2CH2', 'c1ccc(cc1)Cc1ccccc1'],
    ['(MeOC)2CH2', 'CC(=O)CC(C)=O'], ['(CH3O2C)2CH2', 'COC(=O)CC(=O)OC'], ['(CH3HN)2C=O', 'CNC(=O)NC'], ['(MeO2S)2NH', 'CS(=O)(=O)NS(C)(=O)=O'], ['(C2H5O2C)2CH2', 'CCOC(=O)CC(=O)OCC'],
  ])('%s on its own is that compound', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
    expect(warned(drawn(label, 1))).not.toBe('');
  });
});

describe('an aryl group with a nitro, nitrile or azide before it and an oxo after it', () => {
  // no source needed: the same label with its aryl a phenylene is the pattern
  it.each([['O2NArC(O)', 'O2NArCO'], ['NCArC(O)', 'NCArCO'], ['O2NAr(O)', 'O2NArO']])('%s is %s', (label, other) => same(label, other, [0, 1]));
  it('O2NArS(O) is a sulfinyl on a bond', () => {
    // no source needed: a methyl on the sulfur
    expect(saved(drawn('O2NArS(O)', 1))).toMatch(/S\(=O\)/);
    expect(saved(drawn('O2NArS(O)', 1))).toMatch(/\[N\+\]\(=O\)\[O-\]/);
  });
});

describe('a group between two bonds with a hydrogen or ionic bond as well', () => {
  /** A five-membered ring closed through a label, with a third bond to an acceptor or an ion. */
  function ring(label: string, extra?: 'hydrogen' | 'ionic'): { doc: Doc; id: number } {
    const doc = new Doc();
    const id = doc.edit('Draw', () => {
      const at = [90, 162, 234, 306, 18].map((d) => [20 * Math.cos((d * Math.PI) / 180), 20 * Math.sin((d * Math.PI) / 180)]);
      const atoms = at.map(([x, y], k) => doc.addAtom(x, y, 6, k ? {} : { label }).id);
      atoms.forEach((a, k) => { if (k < 4) doc.addBond(a, atoms[k + 1]); });
      doc.addBond(atoms[4], atoms[0]);
      if (extra) doc.addBond(atoms[0], doc.addAtom(0, 45, extra === 'ionic' ? 11 : 8).id, 1, extra);
      return atoms[0];
    });
    return { doc, id };
  }
  it.each(['CH2CH(OH)', 'CONH', 'CH2CH2'])('%s keeps a bond at each end', (label) => {
    const plain = saved(ring(label));
    for (const extra of ['hydrogen', 'ionic'] as const) {
      const r = ring(label, extra);
      expect(labelBridge(r.doc, r.doc.atoms.get(r.id)), extra).toEqual(labelBridge(ring(label).doc, ring(label).doc.atoms.get(ring(label).id)));
      expect(saved(r).split('.'), extra).toContain(plain);
      // (which of its atoms the third bond is on isn't said, so it isn't drawn out)
      expect(r.doc.edit('Expand Label', () => expandBetween(r.doc, r.id))).toEqual([]);
    }
  });
  /** A label between a carbon and a nitrogen, a wedge from it to one of them, with a hydrogen or ionic bond drawn before or after them. */
  function chain(label: string, wedgeOn: 0 | 1, extra?: { display: 'hydrogen' | 'ionic'; x: number; y: number; first: boolean }): { doc: Doc; id: number } {
    const doc = new Doc();
    const id = doc.edit('Draw', () => {
      const l = doc.addAtom(0, 0, 6, { label }).id, ends = [doc.addAtom(-17, 10, 6, { label: 'Et' }).id, doc.addAtom(17, 10, 7).id];
      const other = () => { if (extra) doc.addBond(l, doc.addAtom(extra.x, extra.y, extra.display === 'ionic' ? 11 : 8).id, 1, extra.display); };
      if (extra?.first) other();
      ends.forEach((e, k) => doc.addBond(l, e, 1, k === wedgeOn ? 'wedge' : undefined));
      if (extra && !extra.first) other();
      return l;
    });
    return { doc, id };
  }
  // no source needed: the same drawing without the third bond
  it.each(['CHMe', 'CH(OH)', 'CHMeCH2', 'CH2CHMe', 'CH(OH)CH2'])('%s keeps the R or S its wedge shows', (label) => {
    let marked = 0;
    for (const wedgeOn of [0, 1] as const) for (const files of [false, true]) {
      // (a file's hydrogen bond, V3000 type 10, left out: RDKit gives an atom with one no R or S)
      const save = (doc: Doc) => {
        const text = toMolfile(doc, doc.atoms.keys(), '', { files }).molblock, bare = text.replace(/^M {2}V30 \d+ 10 .*\n/m, '');
        return canonical(bare === text ? text : bare.replace(/(COUNTS \d+ )(\d+)/, (_m, a: string, n: string) => a + (Number(n) - 1)));
      };
      const plain = save(chain(label, wedgeOn).doc);
      marked += +plain.includes('@');
      for (const display of ['hydrogen', 'ionic'] as const) for (const first of [true, false]) for (const [x, y] of [[0, -20], [0, 20], [-17, -10]]) {
        const out = save(chain(label, wedgeOn, { display, x, y, first }).doc);
        expect(out.split('.'), `${label} ${wedgeOn} ${files} ${display} ${first} ${x},${y}`).toContain(plain);
      }
    }
    expect(marked).toBeGreaterThan(0);
  });
});

describe('a complex with its places taken', () => {
  it.each([
    ['Cr(CO)5OEt2', 'Cr(CO)5(OEt2)'], ['Mo(CO)5SMe2', 'Mo(CO)5(SMe2)'], ['W(CO)5OH2', 'W(CO)5(OH2)'], ['Fe(CO)4OMe2', 'Fe(CO)4(OMe2)'], ['Mn(CO)5OH2+', 'Mn(CO)5(OH2)+'], ['CpMn(CO)2SMe2', 'CpMn(CO)2(SMe2)'],
    ['PdCl2(Me2O)2', 'PdCl2(OMe2)2'], ['Ru(CO)2(PPh3)2SPh2', 'Ru(CO)2(PPh3)2(SPh)2'], ['Re(CO)3OMe2-', 'Re(CO)3(OMe)2-'], ['Co(NH3)5OH23+', '[Co(NH3)5(OH2)]3+'],
  ])('%s is %s', (label, bracketed) => same(label, bracketed, [0]));

  it('reads the same ligands wherever the charge is written', () => {
    // no source needed: aluminum(III), zirconium(IV) and palladium(II) with the ligands and the charge given
    const typed: [string, number, string][] = [['AlCl2OMe2', -1, 'AlCl2(OMe)2'], ['AlOMe2Cl2', -1, 'Al(OMe)2Cl2'], ['AlCl2OEt2', 1, 'AlCl2(OEt2)'], ['ZrCl3OMe2', -1, 'ZrCl3(OMe)2'], ['PdOMe2', 2, 'Pd(OMe2)'], ['PdClOH2', 1, 'PdCl(OH2)']];
    for (const [label, charge, bracketed] of typed) {
      const beside = (text: string) => { const r = drawn(text); r.doc.edit('Charge', () => { r.doc.atoms.get(r.id)!.charge = charge; }); return r; };
      const signs = (charge < 0 ? '-' : '+').repeat(Math.abs(charge));
      const count = ({ doc, id }: { doc: Doc; id: number }) => countElectrons(doc, id)[0].ligands.map((x) => `${x.name} ${x.count}`);
      const want = beside(bracketed);
      expect(saved(want), label).not.toMatch(/refused|^\*$/);
      for (const r of [beside(label), drawn(label + signs)]) {
        expect(saved(r), label).toBe(saved(want));
        expect(count(r), label).toEqual(count(want));
      }
      // and the label with its charge is back when its file is opened
      const { doc, id } = beside(label);
      expect(readMolfile(molfileToSave(doc, [id]).molblock)!.atoms.map((a) => [a.sym, a.charge])).toEqual([[label, charge]]);
    }
  });

  it('keeps the label of an ion with its charge typed in a saved file, and its tooltip has its ligands', () => {
    // no source needed: iron(III) and aluminum(III) with two hydroxides, zinc(II) and titanium(IV) with an ether, aluminum(III) with two methoxides; formulas by hand
    const typed: [string, number, string][] = [['FeOH2+', 0, 'FeH2O2+'], ['AlOH2+', 0, 'AlH2O2+'], ['ZnCl2OMe2-', 0, 'C2H6Cl2OZn−'], ['AlOMe2Cl2-', 0, 'C2H6AlCl2O2−'], ['TiOMe2Cl2+', 0, 'C2H6Cl2OTi+'],
      ['FeOH2', 1, 'FeH2O2+'], ['AlOH2', 1, 'AlH2O2+'], ['AlOH2', 2, 'AlH2O 2+'], ['AlCl2OMe2', -1, 'C2H6AlCl2O2−']];
    for (const [label, charge, formula] of typed) {
      const { doc, id } = drawn(label);
      if (charge) doc.edit('Charge', () => { doc.atoms.get(id)!.charge = charge; });
      const a = doc.atoms.get(id)!;
      expect(readMolfile(molfileToSave(doc, [id]).molblock)!.atoms.map((x) => [x.sym, x.charge]), label).toEqual([[label, charge || undefined]]);
      expect(labelTip(label, labelTipBonds(doc, a), a.group, undefined, charge)?.formula, `${label} ${charge}`).toBe(formula);
      expect(countElectrons(doc, id)[0].ligands.map((x) => `${x.name} ${x.count}`).length, label).toBeGreaterThan(0);
    }
  });

  it('a thiosemicarbazide or an amidrazone is no diazo compound', () => {
    // no source needed: H2N–NH–C(=S)–NH2 joined by its end nitrogen, as its formula writes it
    for (const label of ['N2HC(S)NH2', 'N2HC(=S)NH2']) expect(saved(drawn(label, 1)), label).toBe(canonical('CNNC(N)=S'));
    for (const label of ['N2HC(NH)NH2', 'N2HC(=NH)NH2', 'N2C(S)NH2']) expect(saved(drawn(label, 1)), label).not.toMatch(/\[N[-+]\]/);
    expect(saved(drawn('N2HC(CO2Et)'))).toBe(canonical('CCOC(=O)C=[N+]=[N-]'));
  });

  it('a second azo group and a stannyl after a diazo carbon are read, and germanium\'s sulfides flagged', () => {
    // no source needed: each group as its formula writes it
    expect(saved(drawn('EtO2CN2(CH2)2N2CO2Et'))).toBe(canonical('CCOC(=O)N=NCCN=NC(=O)OCC'));
    expect(saved(drawn('N2CHSnMe3'))).toBe(canonical('C[Sn](C)(C)C=[N+]=[N-]'));
    for (const label of ['(Me2S)2GeCl2', 'GeCl2(SMe2)2', 'Cl2Ge(iPr2S)2']) expect(warned(drawn(label)), label).not.toBe('');
  });
});
