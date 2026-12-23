// @vitest-environment jsdom
//
// Coordinators #1851: ions typed as text, in labels, text boxes and over reaction arrows.
// Every structure is compared by the chemistry engine (RDKit) with a SMILES written out by hand from the ion's formula.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { countElectrons } from '../src/chem/electrons';
import { captionChemWarning, loneIon, readSpecies, speciesFormula, speciesSmiles } from '../src/chem/species';
import { textRuns } from '../src/chem/arrow-text';
import { writeCdxml } from '../src/io/cdxml-write';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const canon = (s: string): string | null => {
  const m = RDKit.get_mol(s);
  if (!m) return null;
  const out = m.get_smiles();
  m.delete();
  return out;
};
/** A label with its charge typed or beside it, on its own or joined to a methyl. */
function label(text: string, charge = 0, joined = false) {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => {
    id = doc.addAtom(0, 0, 6, { label: text, ...(charge ? { charge } : {}) }).id;
    if (joined) doc.addBond(doc.addAtom(-20, 0, 6).id, id, 1);
  });
  return { doc, id, atom: doc.atoms.get(id)! };
}
const engine = (doc: Doc) => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
const read = (text: string, charge = 0, joined = false) => { const d = label(text, charge, joined); return { smiles: engine(d.doc), warnings: atomWarnings(d.doc, d.atom) }; };
const good = (s: string) => ({ smiles: canon(s), warnings: [] });
const tip = (text: string) => { const { doc, atom } = label(text); return labelTip(text, labelTipBonds(doc, atom), undefined, undefined, 0)?.formula ?? null; };
/** Expand Label, as the editor does it. */
function expanded(text: string): string | null {
  const d = label(text), s = oneBondSmiles(d.doc, d.atom);
  if (!s) return null;
  const mb = RDKit.get_mol(expandSmiles(d.doc, d.id, s)).get_molblock();
  d.doc.edit('Expand Label', () => { expandWithMolblock(d.doc, d.id, mb); });
  return engine(d.doc);
}

/** Each ion typed, without its charge, its charge, and its structure (textbook formulas: Greenwood and Earnshaw, Chemistry of the Elements, 2nd ed., ch. 6, 8, 9, 12, 13, 15 and 16; tartrate and citrate, PubChem). */
const IONS: [string, string, number, string][] = [
  ['C2O42-', 'C2O4', -2, '[O-]C(=O)C(=O)[O-]'],
  ['S2O82-', 'S2O8', -2, '[O-]S(=O)(=O)OOS(=O)(=O)[O-]'],
  ['S2O42-', 'S2O4', -2, '[O-]S(=O)S(=O)[O-]'],
  ['S2O72-', 'S2O7', -2, '[O-]S(=O)(=O)OS(=O)(=O)[O-]'],
  ['S3O62-', 'S3O6', -2, '[O-]S(=O)(=O)SS(=O)(=O)[O-]'],
  ['IO65-', 'IO6', -5, '[O-]I(=O)([O-])([O-])([O-])[O-]'],
  ['HC2O4-', 'HC2O4', -1, 'OC(=O)C(=O)[O-]'],
  ['C6H5O73-', 'C6H5O7', -3, '[O-]C(=O)CC(O)(CC(=O)[O-])C(=O)[O-]'],
  ['S4O62-', 'S4O6', -2, '[O-]S(=O)(=O)SSS(=O)(=O)[O-]'],
  ['P2O74-', 'P2O7', -4, '[O-]P([O-])(=O)OP([O-])([O-])=O'],
  ['B4O72-', 'B4O7', -2, '[O-]B1OB2OB([O-])OB(O1)O2'],
  ['Si2O76-', 'Si2O7', -6, '[O-][Si]([O-])([O-])O[Si]([O-])([O-])[O-]'],
  ['PS43-', 'PS4', -3, '[S-]P([S-])([S-])=S'],
  ['C4H4O62-', 'C4H4O6', -2, '[O-]C(=O)C(O)C(O)C(=O)[O-]'],
];

describe('an ion of several atoms of one element, typed', () => {
  it.each(IONS)('%s is that ion as a label, with its charge typed or beside it, and in a text box', (typed, body, charge, s) => {
    expect(read(typed)).toEqual(good(s));
    expect(read(body, charge)).toEqual(good(s));
    const sp = readSpecies(typed)!;
    expect([sp.charge, sp.expected, canon(speciesSmiles(sp))]).toEqual([charge, undefined, canon(s)]);
    expect(expanded(typed)).toBe(canon(s));
  });
  it('TeCl62− is hexachlorotellurate, with no warning about its six bonds', () => {
    // (textbook: tellurium's six chlorides around it, the same book, ch. 16)
    expect(read('TeCl62-').warnings).toEqual([]);
    expect(speciesFormula(readSpecies('TeCl62-')!)).toBe('Cl6Te 2−');
  });
});

describe('a complex ion in a text box', () => {
  // (textbook: Greenwood and Earnshaw, 2nd ed., ch. 25 and 26: each complex's formula and charge)
  it.each([
    ['Fe(CN)63-', 'C6FeN6 3−', -3], ['[Fe(CN)6]4-', 'C6FeN6 4−', -4], ['Co(NH3)63+', 'CoH18N6 3+', 3],
    ['[Co(NH3)6]3+', 'CoH18N6 3+', 3], ['Cu(NH3)42+', 'CuH12N4 2+', 2], ['Zn(OH)42-', 'H4O4Zn 2−', -2], ['Al(OH)63-', 'AlH6O6 3−', -3], ['Co(en)33+', 'C6H24CoN6 3+', 3],
  ])('%s is counted in the formula with its charge', (text, formula, charge) => {
    const sp = readSpecies(text)!;
    expect([speciesFormula(sp), sp.charge]).toEqual([formula, charge]);
  });
  it('a salt with a charge it can\'t have is still text', () => {
    // (no source needed: a salt's charges add up to none)
    expect(readSpecies('Ca(OTf)22+')).toBeNull();
  });
});

describe('an ion of a metal\'s hydrides or atoms in a text box', () => {
  it('is not read with the count and the charge as one number', () => {
    // (textbook: ReH9 2−, PtH4 2−, Bi5 3+, Pb9 4− and Hg3 2+, the same book: none has 92 hydrogens or 53 atoms)
    for (const t of ['ReH92-', 'PtH42-', 'Bi53+', 'Pb94-', 'Hg32+']) expect(readSpecies(t), t).toBeNull();
    // (an ion listed with another charge keeps its message)
    expect(readSpecies('NO32-')?.expected).toBe(-1);
  });
});

describe('a salt with two or more of its metal and of an anion in brackets', () => {
  it('is its ions, with the metal\'s charge that balances them', () => {
    // (textbook: aluminum and iron(III) sulfate, cobalt(II) phosphate)
    const S = '[O-]S(=O)(=O)[O-]', P = '[O-]P([O-])([O-])=O';
    expect(read('Al2(SO4)3')).toEqual(good(`[Al+3].[Al+3].${S}.${S}.${S}`));
    expect(read('Fe2(SO4)3')).toEqual(good(`[Fe+3].[Fe+3].${S}.${S}.${S}`));
    expect(canon(speciesSmiles(readSpecies('Co3(PO4)2')!))).toBe(canon(`[Co+2].[Co+2].[Co+2].${P}.${P}`));
    // (a dimer's acetates are its ligands, Cu2(OAc)4)
    // (zinc has no 3+ and sodium no 2+: left as text)
    for (const t of ['Zn2(PO4)2', 'Na2(SO4)2', 'Al2(SO4)2', 'Cu2(P2O7)2']) expect(readSpecies(t), t).toBeNull();
    expect(readSpecies('Cu2(OAc)4')?.graph.atoms.some((a) => a.z === 29 && a.charge) ?? false).toBe(false);
  });
});

describe('a gold cluster with its thiolates counted', () => {
  it('Au38(SR)24− has 24 of them and one charge', () => {
    // (no source needed: the formula's own numbers)
    const { doc } = label('Au38(SR)24-'), m = toMolfile(doc, doc.atoms.keys()).molblock;
    expect((m.match(/ S  /g) ?? []).length).toBe(24);
    expect(/M  CHG(.*)/.exec(m)?.[1].trim().split(/\s+/).slice(2)).toEqual(['-1']);
  });
});

describe('an ion typed on a structure that has no bond to give', () => {
  it('is said not to be read, and takes no hydrogens nobody wrote', () => {
    // (textbook: U is at most +6 and Cr +6, all used by the oxygens; the same book's tables of oxidation states)
    for (const t of ['UO22+', 'CrO42-', 'Hg22+']) expect(read(t, 0, true).warnings.join(), t).toMatch(/can't be read as chemistry/);
    // (a chromate ester's end, CrO3−, is a group)
    expect(read('CrO3-', 0, true).warnings).toEqual([]);
  });
  it('is the ion as before on ionic bonds, and vanadyl keeps its waters on plain lines', () => {
    // (no source needed: the uranyl of its formula beside two chlorides; [VO(H2O)5]2+, Greenwood and Earnshaw, ch. 22)
    const doc = new Doc();
    doc.edit('d', () => { const u = doc.addAtom(0, 0, 6, { label: 'UO22+' }); for (const x of [-30, 30]) doc.addBond(u.id, doc.addAtom(x, 0, 17, { charge: -1 }).id, 1, 'ionic'); });
    expect(engine(doc)).toBe(canon('[O]=[U+2]=[O].[Cl-].[Cl-]'));
    const vo = new Doc();
    let v = 0;
    vo.edit('d', () => { v = vo.addAtom(0, 0, 6, { label: 'VO', charge: 2 }).id; for (let i = 0; i < 5; i++) vo.addBond(v, vo.addAtom(30 * Math.cos(i), 30 * Math.sin(i), 8, { label: 'OH2' }).id, 1); });
    expect(atomWarnings(vo, vo.atoms.get(v)!)).toEqual([]);
  });
});

describe('naphthyl labels beside the actinides\' oxo ions', () => {
  it('NpO− is naphtholate, not neptunium', () => {
    // (Np is the app\'s 1-naphthyl; 1-naphtholate by its formula, C10H7O−)
    expect(speciesFormula(readSpecies('NpO-')!)).toBe('C10H7O−');
  });
});

describe('an ion typed with a charge it can\'t have', () => {
  it('is said not to be read', () => {
    // (textbook: perchlorate, periodate and hexafluorophosphate have one charge, and InCl6 has three)
    for (const t of ['ClO42-', 'IO42-', 'PF62-', 'InCl62-']) expect(read(t).warnings.join(), t).toMatch(/can't be read as chemistry/);
  });
});

describe('an ion on its own typed with an en dash, a space at its end or in brackets', () => {
  it('is no longer said to be left out of the formula it is in', () => {
    // (textbook: sulfate and hexacyanoferrate(II))
    const S = '[O-]S(=O)(=O)[O-]';
    for (const t of ['SO42–', 'SO42- ', 'SO4 2-']) expect(read(t), t).toEqual(good(S));
    expect(read('[Fe(CN)6]4-').warnings).toEqual([]);
    expect(read('Xyz–').warnings.join()).toMatch(/can't be read as chemistry/);
    expect(loneIon('SO4––', 0)?.atoms).toHaveLength(5);
  });
  it('is said not to be read where it would have 92 hydrogens or 53 atoms, whichever dash is typed', () => {
    // (textbook: nonahydridorhenate(VII) and the Zintl ions, Greenwood and Earnshaw)
    for (const dash of ['-', '−', '–']) for (const t of ['ReH92', 'Bi53', 'Pb94', 'PtH42', 'Re2H82']) {
      expect(read(t + dash).warnings.join(), t + dash).toMatch(/can't be read as chemistry/);
      expect(readSpecies(t + dash), t + dash).toBeNull();
    }
    // (nor a salt of sulfate with a charge it doesn't have: the aluminum would be 4+. With two iron(II), Fe2(SO4)3 is 2−)
    expect(readSpecies('Al2(SO4)32+')).toBeNull();
    expect(readSpecies('Fe2(SO4)32-')!.charge).toBe(-2);
  });
});

describe('the oxo ion of plutonium', () => {
  it('PuO22+ has no hydrogens', () => {
    // (textbook: PuO2 2+, plutonium(VI), the same book, ch. 31)
    expect(read('PuO22+')).toEqual(good('[O]=[Pu+2]=[O]'));
  });
});

describe('the tooltip of an ion on its own with its charge typed', () => {
  it('shows the ion, not a group with hydrogens', () => {
    // (textbook formulas)
    expect([tip('CrO42-'), tip('S42-'), tip('UO22+'), tip('SO42–'), tip('HC2O4-')]).toEqual(['CrO4 2−', 'S4 2−', 'O2U 2+', 'O4S 2−', 'C2HO4−']);
  });
});

describe('an ion typed above or below a reaction arrow', () => {
  const marked = (t: string) => textRuns(t).map((r) => (r.sub ? `_${r.text}_` : r.sup ? `^${r.text}^` : r.text)).join('');
  it('has its charge raised, not lowered with the count', () => {
    // (IUPAC Red Book 2005, IR-4.3: the count is a subscript and the charge a superscript)
    expect(marked('CrO42-, H2O')).toBe('CrO_4_^2-^, H_2_O');
    expect(marked('Fe(CN)63−')).toBe('Fe(CN)_6_^3−^');
    expect([marked('CO32–'), marked('SO42-(aq)')]).toEqual(['CO_3_^2–^', 'SO_4_^2-^(aq)']);
    // (a cluster's oxygens are counted: heptamolybdate has 24)
    expect(marked('Mo7O24-')).toBe('Mo_7_O_24_-');
    expect(marked('K2CO3-')).toBe('K_2_CO_3_-');
    expect(marked('CrO42-mediated')).not.toContain('^');
  });
  it('is then read in the table as that ion', () => {
    const doc = new Doc();
    const c = doc.edit('t', () => doc.addCaption({ x: 0, y: 0, runs: textRuns('CrO42-'), justify: 'left' }));
    expect(captionChemWarning(doc, c)).toBeNull();
  });
});

describe('ethylenediamine written out on a metal', () => {
  it('gives both its nitrogens\' pairs to the electron count', () => {
    // (textbook: Co(en)3 3+ is cobalt(III), d6 with 18 electrons; Greenwood and Earnshaw, 2nd ed., ch. 26)
    const { doc, id } = label('Co(NH2CH2CH2NH2)33+'), en = label('Co(en)33+');
    const count = (d: Doc, a: number) => { const m = countElectrons(d, a)[0]; return [m.oxidation, m.dn, m.ligands.map((l) => `${l.count}${l.auto}`)]; };
    expect(count(doc, id)).toEqual(count(en.doc, en.id));
    expect(count(doc, id)).toEqual([3, 6, ['3L2']]);
  });
});

describe('SH-, SeH- or PH2- joined to a structure', () => {
  // (no source needed: methanethiolate CH3S−, methaneselenolate CH3Se−, methylphosphanide CH3PH−)
  it.each([['SH-', 0, 0], ['SH', -1, 0], ['SeH-', 0, 0], ['PH2-', 0, 1], ['PH2', -1, 1], ['PH2', 0, 2]] as const)('%s with %i is saved to a ChemDraw XML file with the hydrogens left', (text, charge, h) => {
    const nodes = [...writeCdxml(label(text, charge, true).doc).matchAll(/<n [^>]*Element="(?:15|16|34)"[^>]*>/g)].map((m) => /NumHydrogens="(\d)"/.exec(m[0])?.[1]);
    expect(nodes).toEqual([String(h)]);
  });
});

describe('an NHMe- joined to a structure', () => {
  it('has no hydrogen in its tooltip, nor drawn out', () => {
    // (no source needed: N-methylmethanamine less its N–H, CH3–N−–CH3)
    const { doc, atom } = label('NHMe-', 0, true);
    expect(labelTip('NHMe-', labelTipBonds(doc, atom))?.formula).toBe('CH3N−');
    expect(canon(`C${oneBondSmiles(doc, atom)}`)).toBe(canon('C[N-]C'));
  });
});
