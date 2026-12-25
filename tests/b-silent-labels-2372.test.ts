// @vitest-environment jsdom
//
// Labels that were saved as another structure with no warning: a nitrile, azide, nitro or isothiocyanate written first, a metal
// after its ligands, phosphonium salts, and a wedge that starts at a label between two bonds.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { expandBetween } from '../src/chem/expand-bridge';
import { labelTip } from '../src/chem/label-tip';
import { stereoJobOf } from '../src/chem/live-stereo';
import { toMolfile } from '../src/chem/molfile';
import { stereoTags } from '../src/chem/stereo';
import { atomWarnings } from '../src/chem/warnings';
import { Doc, type BondDisplay } from '../src/model';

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
const saved = ({ doc }: { doc: Doc }, files = false): string => canonical(toMolfile(doc, doc.atoms.keys(), '', { files }).molblock);
const formula = (label: string): string | undefined => labelTip(label, [])?.formula;

describe('a nitrile, azide, nitro or isothiocyanate written first', () => {
  // Structures by name in PubChem: cyanoacetic acid, methyl cyanoacetate, trimethylsilyl cyanide, trimethylsilyl azide, tributyltin cyanide,
  // benzyl azide, nitromethane, nitroacetic acid, nitrobenzene, tosyl cyanide, 4-bromobenzonitrile, cyanamide, acrylonitrile, methyl cyanoformate, phenyl isothiocyanate, phenyl isocyanate, 1-bromo-4-nitrobenzene, tosyl azide
  it.each([
    ['NCCH2CO2H', 'N#CCC(=O)O'], ['NCCH2CO2Me', 'N#CCC(=O)OC'], ['NCCH2CO2SiMe3', 'N#CCC(=O)O[Si](C)(C)C'], ['NCSiMe3', 'N#C[Si](C)(C)C'], ['NCTMS', 'N#C[Si](C)(C)C'], ['NCTs', 'Cc1ccc(S(=O)(=O)C#N)cc1'],
    ['N3SiMe3', '[N-]=[N+]=N[Si](C)(C)C'], ['NCSnBu3', 'N#C[Sn](CCCC)(CCCC)CCCC'], ['N3CH2Ph', '[N-]=[N+]=NCc1ccccc1'], ['NCC6H4Br', 'N#Cc1ccc(Br)cc1'],
    ['NCNH2', 'N#CN'], ['NCCH=CH2', 'N#CC=C'], ['NCCO2Me', 'N#CC(=O)OC'], ['SCNPh', 'S=C=Nc1ccccc1'], ['OCNPh', 'O=C=Nc1ccccc1'],
    // (by name in PubChem, as above)
    ['O2NC6H4Br', 'O=[N+]([O-])c1ccc(Br)cc1'], ['NO2CH3', 'C[N+](=O)[O-]'], ['NO2CH2CO2H', 'O=C(O)C[N+](=O)[O-]'], ['NO2Ph', 'O=[N+]([O-])c1ccccc1'], ['N3SO2C6H4CH3', '[N-]=[N+]=NS(=O)(=O)c1ccc(C)cc1'], ['NCC6H5', 'N#Cc1ccccc1'],
  ])('%s on its own is that molecule', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
  });
  it('an aryl group of any kind keeps its room for a bond', () => { expect(warned(drawn('O2NAr', 1))).toBe(''); });
  it.each(['NCCH2CO2H', 'NCCH2CO2Me', 'NCCH2CO2SiMe3', 'NCSiMe3', 'N3SiMe3', 'NCSnBu3', 'N3CH2Ph', 'NCNMe2', 'SCNPh'])('%s on a bond is marked, as it has no bond to give', (label) => {
    expect(warned(drawn(label, 1))).toMatch(/has [45] bonds/);
  });
  it.each([
    // no source needed: the bonds the label writes, joined by the atom with room for the bond
    ['NCCH2', 'CCC#N'], ['NCCH2CH2', 'CCCC#N'], ['N3CH2CH2O', 'COCCN=[N+]=[N-]'], ['NCCH2SiMe2', 'C[Si](C)(C)CC#N'], ['N3SiMe2', 'C[Si](C)(C)N=[N+]=[N-]'],
    // no source needed: an acyl or a sulfonyl last, joined by its C or S
    ['NCCH2CO', 'CC(=O)CC#N'], ['N3CH2CO', 'CC(=O)CN=[N+]=[N-]'], ['O2NC6H4CO', 'CC(=O)c1ccc([N+](=O)[O-])cc1'], ['NO2C6H4SO2', 'CS(=O)(=O)c1ccc([N+](=O)[O-])cc1'], ['NCC6H4SO', 'CS(=O)c1ccc(C#N)cc1'], ['NCCH2S(O)', 'CS(=O)CC#N'], ['NCCH2P(O)', 'C[PH](=O)CC#N'], ['NO2C6H4C(O)', 'CC(=O)c1ccc([N+](=O)[O-])cc1'], ['NCCH2CONH', 'CNC(=O)CC#N'],
    // no source needed: an amine's N first, with the bond on it, stays one
    ['NCH2CO2H', 'CNCC(=O)O'], ['NCOMe', 'CNC(C)=O'], ['NCMe2OH', 'CNC(C)(C)O'],
  ])('%s with room for a bond is joined by its own atom', (label, smiles) => {
    expect(saved(drawn(label, 1))).toBe(canonical(smiles));
    // (an N or P given a hydrogen the label doesn't show says so)
    const gains = ['NCH2CO2H', 'NCOMe', 'NCMe2OH', 'NCCH2P(O)'].includes(label);
    expect(warned(drawn(label, 1))).toMatch(gains ? /given hydrogens/ : /^$/);
  });
  it.each([
    // no source needed: the bonds the label writes, on the metal
    ['NCCH2ZnBr', 'N#C[CH2][Zn][Br]'], ['NCPdCl', 'N#[C][Pd][Cl]'], ['NCCH2PdCl', 'N#C[CH2][Pd][Cl]'], ['NCSPd', 'N#C[S][Pd]'], ['SCNPd', 'S=C=[N][Pd]'], ['OCHPd', 'O=[CH][Pd]'], ['CHOPd', 'O=[CH][Pd]'], ['NCCu', 'N#[C][Cu]'],
  ])('%s has the group on its metal', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
  });
  it('and takes a bond by the metal', () => {
    // no source needed: the bonds the label writes and the methyl's
    expect(saved(drawn('NCCH2PdCl', 1))).toBe(canonical('[CH3][Pd]([Cl])[CH2]C#N'));
    expect(saved(drawn('OCHPd', 1))).toBe(canonical('[CH3][Pd][CH]=O'));
  });
});

describe('a metal written after its ligands, or with a phosphine without brackets', () => {
  it.each([
    ['(HPPh2)2PdCl2', 'PdCl2(HPPh2)2'], ['(Ph2PH)2PdCl2', 'PdCl2(HPPh2)2'], ['(HPtBu2)2PdCl2', 'PdCl2(HPtBu2)2'], ['ClPd(Me3P)2', 'PdCl(PMe3)2'], ['ClPd(MePPh2)2', 'PdCl(PPh2Me)2'], ['PdCl2(PhPMe2)2', 'PdCl2(PMe2Ph)2'], ['(tBuPPh2)2PdCl2', 'PdCl2(PPh2tBu)2'], ['PdCl2(tBu2PPh)2', 'PdCl2(PtBu2Ph)2'], ['PdCl2(n-Bu2Pi-Pr)2', 'PdCl2(PnBu2iPr)2'], ['ClPd(OC)2', 'PdCl(CO)2'], ['(CO)4Fe', 'Fe(CO)4'],
    // no source needed: the same complex written both ways round
    ['(CO)5MnBr', 'Mn(CO)5Br'], ['Cl2(PPh3)2Pd', 'PdCl2(PPh3)2'], ['ClPdPPh3Cl', 'PdCl2(PPh3)'], ['PdPPh3Cl2', 'PdCl2(PPh3)'], ['PdPPh3(OAc)2', 'Pd(OAc)2(PPh3)'], ['AuPPh3Cl', 'AuCl(PPh3)'], ['(CO)8Co2', 'Co2(CO)8'],
  ])('%s is %s', (label, same) => {
    for (const bonds of [0, 1]) expect(saved(drawn(label, bonds)), String(bonds)).toBe(saved(drawn(same, bonds)));
    expect(formula(label)).toBe(formula(same));
    expect(warned(drawn(label))).toBe('');
  });
  it('counts one metal with its charge past six waters, and with halides among the ligands', () => {
    expect(formula('Cl(H2O)6Fe3+')).toBe('ClFeH12O6 3+');
    // no source needed: the formulas add up what the labels write
    expect(formula('(CO)4Fe')).toBe('C4FeO4');
    expect(formula('(H2O)8Ca2+')).toBe('CaH16O8 2+');
    expect(formula('(H2O)9Nd3+')).toBe('H18NdO9 3+');
    expect(formula('Cl2(PPh3)2Pd2+')).toBe('C36H30Cl2P2Pd 2+');
  });
  // no source needed: each ligand is written out from its name (di-tert-butyl(p-tolyl)phosphine, dimethyl sulfide and so on)
  it.each([
    ['PdCl2(tBu2PTol)2', '[Pd]', 'CC(C)(C)P(C(C)(C)C)c1ccc(C)cc1'], ['PdCl2(TolPtBu2)2', '[Pd]', 'CC(C)(C)P(C(C)(C)C)c1ccc(C)cc1'],
    ['PdCl2(PtBu2Tol)2', '[Pd]', 'CC(C)(C)P(C(C)(C)C)c1ccc(C)cc1'], ['(PtBu2Tol)2PdCl2', '[Pd]', 'CC(C)(C)P(C(C)(C)C)c1ccc(C)cc1'],
    ['PdCl2(tBu2Pt-Bu)2', '[Pd]', 'CC(C)(C)P(C(C)(C)C)C(C)(C)C'], ['PdCl2(PtBuBu2)2', '[Pd]', 'CCCCP(CCCC)C(C)(C)C'],
    ['PdCl2(MesPPh2)2', '[Pd]', 'Cc1cc(C)cc(C)c1P(c1ccccc1)c1ccccc1'],
    ['PtCl2(Me2S)2', '[Pt]', 'CSC'], ['Cl2(Me2S)2Pt', '[Pt]', 'CSC'], ['(Me2S)2PtCl2', '[Pt]', 'CSC'], ['PtCl2(i-Pr2S)2', '[Pt]', 'CC(C)SC(C)C'],
  ])('%s has its two ligands, each whole', (label, metal, ligand) => {
    expect(saved(drawn(label))).toBe(canonical(`Cl${metal}Cl.${ligand}.${ligand}`));
  });
  it('reads PtBu2iPr on a metal as a phosphine, whichever group is first', () => {
    // no source needed: the ligand's own structure, di-tert-butyl(isopropyl)phosphine, beside PdCl2
    const both = canonical('Cl[Pd]Cl.CC(C)P(C(C)(C)C)C(C)(C)C.CC(C)P(C(C)(C)C)C(C)(C)C');
    for (const label of ['PdCl2(tBu2PiPr)2', 'PdCl2(PtBu2iPr)2', '(tBu2PiPr)2PdCl2']) expect(saved(drawn(label)), label).toBe(both);
  });
  it('does not split a phosphine before a count', () => {
    expect(formula('PdPPh2Me2Cl')).not.toBe(formula('Pd(PPh2Me)2Cl'));
  });
  it('gives tin and lead no hydrogens the label does not write', () => {
    // no source needed: the formulas add up what the labels write
    expect(formula('(PPh3)2Sn')).toBe('C36H30P2Sn');
    expect(formula('(THF)2SnCl2')).toBe('C8H16Cl2O2Sn');
    for (const label of ['(PPh3)2Pb', '(THF)2Pb', '(THF)3Al']) expect(saved(drawn(label)), label).not.toMatch(/\[(?:Al|Pb)H/);
    for (const label of ['(PPh3)2SnCl2', '(PPh3)2Pb']) expect(saved(drawn(label, 1)), label).not.toMatch(/\[(?:Sn|Pb)H/);
  });
});

describe('a phosphonium or ammonium salt written as one formula', () => {
  // Structures by name in PubChem: methyltriphenylphosphonium bromide, tricyclohexylphosphonium tetrafluoroborate, tri-tert-butylphosphonium chloride, trimethylamine hydrochloride
  it.each([
    ['MePPh3Br', 'C[P+](c1ccccc1)(c1ccccc1)c1ccccc1.[Br-]'], ['HPCy3BF4', 'C1CCCCC1[PH+](C1CCCCC1)C1CCCCC1.F[B-](F)(F)F'], ['[HPCy3]BF4', 'C1CCCCC1[PH+](C1CCCCC1)C1CCCCC1.F[B-](F)(F)F'],
    ['HPtBu3Cl', 'CC(C)(C)[PH+](C(C)(C)C)C(C)(C)C.[Cl-]'], ['HNMe3Cl', 'C[NH+](C)C.[Cl-]'], ['Me4PI', 'C[P+](C)(C)C.[I-]'], ['Bu4PBr', 'CCCC[P+](CCCC)(CCCC)CCCC.[Br-]'], ['Ph4AsCl', 'c1ccc([As+](c2ccccc2)(c2ccccc2)c2ccccc2)cc1.[Cl-]'],
  ])('%s is its two ions', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
    expect(warned(drawn(label, 1))).toContain("can't be read");
  });
  it('the cation without its plus is marked, and an amine salt on a chain is not one of these', () => {
    for (const label of ['Me3PtBu', '[PtBu2Me2]']) for (const bonds of [0, 1]) expect(() => warned(drawn(label, bonds)), label).not.toThrow();
    for (const label of ['HPtBu3', 'HPCy3', 'PPh3H', 'H2PPh2']) for (const bonds of [0, 1]) expect(warned(drawn(label, bonds)), label).toContain(`has ${4 + bonds} bonds`);
    expect(warned(drawn('HPPh2', 1))).toBe('');
    expect(warned(drawn('PPh2', 1))).toBe('');
  });
});

describe('a salt of an acid whose label starts with a nitrile, azide or nitro group', () => {
  // Structures by name in PubChem: sodium cyanoacetate, sodium azidoacetate, sodium nitroacetate, sodium 4-nitrobenzoate, lithium 3-cyanopropanoate
  it.each([
    ['NCCH2CO2Na', 'N#CCC(=O)[O-].[Na+]'], ['NCCH2COOK', 'N#CCC(=O)[O-].[K+]'], ['N3CH2CO2Na', '[N-]=[N+]=NCC(=O)[O-].[Na+]'], ['NO2CH2CO2Na', 'O=[N+]([O-])CC(=O)[O-].[Na+]'], ['O2NCH2CO2Na', 'O=[N+]([O-])CC(=O)[O-].[Na+]'],
    ['O2NC6H4CO2Na', 'O=[N+]([O-])c1ccc(C(=O)[O-])cc1.[Na+]'], ['NCCH2CH2CO2Li', 'N#CCCC(=O)[O-].[Li+]'], ['NCCH(Na)CO2Et', 'N#CC([Na])C(=O)OCC'],
  ])('%s keeps the group, and is flagged on a bond', (label, smiles) => {
    expect(saved(drawn(label))).toBe(canonical(smiles));
    expect(warned(drawn(label))).toBe('');
    expect(warned(drawn(label, 1))).not.toBe('');
  });
  it('an amine or ordinary acid keeps its own', () => {
    // no source needed: sodium glycinate as its label writes it
    expect(saved(drawn('H2NCH2CO2Na'))).toBe(canonical('NCC(=O)[O-].[Na+]'));
  });
});

describe('a wedge that starts at a label between two bonds', () => {
  // (away from the page's corner, on each side of it: a label's place on the page must not matter)
  let off = { x: 0, y: 0 };
  const at = (doc: Doc, deg: number, x: number, y: number, z: number, more = {}) => { const c = Math.cos(deg * Math.PI / 180), s = Math.sin(deg * Math.PI / 180); return doc.addAtom(x * c - y * s + off.x, x * s + y * c + off.y, z, more).id; };
  /** HOCH2–label–CH2NH2 in a zigzag turned by `deg`, with the wedge on one of its bonds; `z`: the label's group drawn out, pointing away from both. */
  function chain(label: string, deg: number, second: boolean, display: BondDisplay, z?: number, flip = 1): { doc: Doc; id: number } {
    const doc = new Doc();
    const id = doc.edit('Draw', () => {
      const a = at(doc, deg, 0, 0, 6, z ? {} : { label }), l = at(doc, deg, -17, 10 * flip, 6), r = at(doc, deg, 17, 10 * flip, 6);
      doc.addBond(l, at(doc, deg, -34, 0, 8)); doc.addBond(r, at(doc, deg, 34, 0, 7));
      if (z) doc.addBond(a, at(doc, deg, 0, -20 * flip, z));
      doc.addBond(a, l, 1, second ? 'solid' : display); doc.addBond(a, r, 1, second ? display : 'solid');
      return a;
    });
    return { doc, id };
  }
  const turns = [0, 40, 115, 200, 290];
  const each = (fn: (deg: number, second: boolean, display: BondDisplay) => void) => { for (const deg of turns) for (const second of [false, true]) for (const display of ['wedge', 'hashWedge', 'bold', 'hash'] as const) fn(deg, second, display); };
  it.each([['CHMe', 6], ['CHOH', 8], ['CHCl', 17]])('%s reads as its group drawn out does, however the drawing is turned', (label, z) => {
    each((deg, second, display) => {
      const out = saved(chain(label, deg, second, display, z)), told = chain(label, deg, second, display);
      expect(out).toMatch(/@/);
      expect([saved(told), saved(told, true)], `${deg} ${second} ${display}`).toEqual([out, out]);
    });
  });
  it.each(['CH(OH)CH2', 'CH2CH(OH)', 'CHMeO', 'CMe(OH)CH2', 'CH2CMe(OH)', 'CH(OH)CO'])('%s says the same after Expand Label', (label) => {
    let centers = 0;
    each((deg, second, display) => {
      const { doc, id } = chain(label, deg, second, display), before = saved({ doc }), file = saved({ doc }, true);
      doc.edit('Expand Label', () => { expandBetween(doc, id); });
      expect(doc.atoms.get(id)!.label).toBeNull();
      expect([before, file], `${deg} ${second} ${display}`).toEqual([saved({ doc }), saved({ doc })]);
      if (before.includes('@')) centers++;
    });
    expect(centers).toBeGreaterThan(0);
  });
  it.each(['CHMe', 'CH(OH)CH2', 'CHMeO', 'CMe(OH)CH2'])('%s flipped over with its wedge kept is the mirror image', (label) => {
    for (const files of [false, true]) {
      const one = saved(chain(label, 0, false, 'wedge'), files), other = saved(chain(label, 0, false, 'wedge', undefined, -1), files);
      expect(one).toMatch(/@/);
      for (const place of [{ x: 300, y: 200 }, { x: -300, y: -200 }, { x: 0, y: 500 }]) {
        off = place;
        try { expect([saved(chain(label, 0, false, 'wedge'), files), saved(chain(label, 0, false, 'wedge', undefined, -1), files)], JSON.stringify(place)).toEqual([one, other]); } finally { off = { x: 0, y: 0 }; }
      }
      expect(other).toBe(canonical(one.replace(/@+/g, (m) => (m === '@' ? '@@' : '@'))));
    }
  });
  it('a plain bold or hashed bond read for the atom beside the label still is after Expand Label', () => {
    for (const display of ['bold', 'hash'] as const) {
      const { doc, id } = chain('CH(OH)CH2', 0, false, display);
      doc.edit('Draw', () => { doc.addBond(doc.neighbors(id)[0].id, doc.addAtom(-17, 30, 9).id); });
      const before = saved({ doc });
      expect(before).toMatch(/@/);
      doc.edit('Expand Label', () => { expandBetween(doc, id); });
      expect(saved({ doc })).toBe(before);
    }
  });
  /** The R, S, E and Z shown on the drawing, with the atoms and bonds they are on. */
  const shown = (doc: Doc): string[] => {
    const q = stereoJobOf(doc, new Set(doc.atoms.keys()))!, tags = stereoTags(RDKit, q.job.molblock, q.job.skip, undefined, q.job.generic);
    return [...tags.atoms.map(([k, l]) => `${q.map[k]} ${l}`), ...tags.bonds.map(([i, j, l]) => `${[q.map[i], q.map[j]].sort().join('=')} ${l}`)];
  };
  it('shows the R or S on the label, as on its group drawn out', () => {
    for (const [label, z] of [['CHMe', 6], ['CHOH', 8], ['CHCl', 17]] as const) each((deg, second, display) => {
      const one = chain(label, deg, second, display, z), told = chain(label, deg, second, display);
      expect(shown(told.doc), `${label} ${deg} ${second} ${display}`).toEqual([`${told.id} ${shown(one.doc)[0].split(' ')[1]}`]);
    });
  });
  it('shows it wherever the label is in the drawing', () => {
    for (const deg of turns) {
      const make = (z?: number) => {
        const { doc, id } = chain('CHMe', deg, false, 'wedge', z), copy = new Doc(), at = new Map<number, number>();
        copy.edit('Draw', () => {
          for (const a of [...doc.atoms.values()].reverse()) at.set(a.id, copy.addAtom(a.x + 70, a.y - 30, a.z, { label: a.label }).id);
          for (const b of doc.bonds.values()) copy.addBond(at.get(b.a1)!, at.get(b.a2)!, b.order, b.display);
        });
        return { doc: copy, id: at.get(id)! };
      };
      const out = make(6), told = make();
      expect(shown(out.doc)).toHaveLength(1);
      expect(shown(told.doc), String(deg)).toEqual([`${told.id} ${shown(out.doc)[0].split(' ')[1]}`]);
    }
  });
  it('shows none where the drawing does not say which side the group is on: two bonds in a line', () => {
    for (const deg of turns) for (const [label, order] of [['CHMe', 1], ['CMe', 2]] as const) {
      const doc = new Doc();
      doc.edit('Draw', () => {
        // (drawn after another atom, so that the label is not where the structure is measured from)
        const x = at(doc, deg, 34, 20, 7), a = at(doc, deg, 0, 0, 6, { label }), l = at(doc, deg, -20, 0, 6), r = at(doc, deg, 20, 0, 6);
        doc.addBond(l, at(doc, deg, -34, 20, 8)); doc.addBond(r, x);
        doc.addBond(a, l, 1, order === 1 ? 'wedge' : 'solid'); doc.addBond(a, r, order);
      });
      expect(shown(doc), `${label} ${deg}`).toEqual([]);
    }
  });
  it('shows none on an atom with two groups of the label: the text gives them no sides', () => {
    for (const label of ['CMe(OH)', 'C(OH)Me', 'P(=O)Me', 'CMe(OH)CH2']) for (const flip of [1, -1]) for (const display of ['wedge', 'hashWedge'] as const) {
      const { doc, id } = chain(label, 0, false, display, undefined, flip);
      expect(shown(doc).filter((t) => t.startsWith(`${id} `)), `${label} ${flip}`).toEqual([]);
    }
  });
  it('=CMe– has the E or Z its group drawn out has', () => {
    // the double bond at 90°, the other bond at 210° and the CH3 at 330°, and turned
    for (const deg of turns) for (const flip of [1, -1]) {
      const make = (label: boolean): Doc => {
        const doc = new Doc();
        doc.edit('Draw', () => {
          const a = at(doc, deg, 0, 0, 6, label ? { label: 'CMe' } : {}), d = at(doc, deg, 0, -20, 6), n = at(doc, deg, -17 * flip, 10, 6);
          doc.addBond(a, d, 2); doc.addBond(d, at(doc, deg, 17, -30, 17)); doc.addBond(a, n); doc.addBond(n, at(doc, deg, -34 * flip, 0, 7));
          if (!label) doc.addBond(a, at(doc, deg, 17 * flip, 10, 6));
        });
        return doc;
      };
      const out = saved({ doc: make(false) });
      expect(out).toMatch(/[/\\]/);
      expect([saved({ doc: make(true) }), saved({ doc: make(true) }, true)], `${deg} ${flip}`).toEqual([out, out]);
      expect(shown(make(false)), `${deg} ${flip}`).toHaveLength(1);
      expect(shown(make(true)), `${deg} ${flip}`).toEqual(shown(make(false)));
    }
  });
  it('Expand Label leaves the wedge a wedge where one more group is on its atom', () => {
    const { doc, id } = chain('CH(OH)CH2', 0, false, 'wedge');
    doc.edit('Expand Label', () => { expandBetween(doc, id); });
    expect([...doc.bonds.values()].filter((b) => b.display !== 'solid').map((b) => b.display)).toEqual(['wedge']);
  });
});
