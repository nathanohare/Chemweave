// @vitest-environment jsdom
//
// Labels saved as another structure with no warning (groups written first, salts, isocyanides, hypervalent iodine), circled rings that are not
// aromatic, and R/S beside labels, R groups and metals.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { circleRings } from '../src/chem/aromatic';
import { bondTo, ringDoubles } from '../src/chem/chemgeom';
import { atomLabelGraph, labelGraph } from '../src/chem/labels';
import { labelTip } from '../src/chem/label-tip';
import { toMolfile } from '../src/chem/molfile';
import { possibleStereocentres, stereoTags } from '../src/chem/stereo';
import { atomWarnings } from '../src/chem/warnings';
import { Doc, type BondDisplay } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
const saved = (doc: Doc): string => canonical(toMolfile(doc, doc.atoms.keys(), '', {}).molblock);
const warned = (doc: Doc): string => [...doc.atoms.values()].flatMap((a) => atomWarnings(doc, a)).join(' ');
type At = [x: number, y: number, z: number, more?: object];
type Line = [a: number, b: number, order?: number, display?: BondDisplay];
/** A drawing with atoms at these places (in bond lengths) and bonds between them. */
function drawing(atoms: At[], bonds: Line[]): { doc: Doc; ids: number[] } {
  const doc = new Doc();
  const ids = doc.edit('Draw', () => {
    const made = atoms.map(([x, y, z, more]) => doc.addAtom(x * 20, y * 20, z, more ?? {}).id);
    for (const [a, b, order, display] of bonds) doc.addBond(made[a], made[b], order ?? 1, display ?? 'solid');
    return made;
  });
  return { doc, ids };
}
/** A label on its own, or with one atom on it. */
const label = (text: string, on = 0, charge = 0): Doc => drawing([[0, 0, 6, { label: text, charge }], ...(on ? [[1, 0, on] as At] : [])], on ? [[0, 1]] : []).doc;
/** A ring of these atoms, with these bond orders from the first on. */
function ring(atoms: [number, object?][], orders: number[]): { doc: Doc; ids: number[] } {
  const n = atoms.length, r = 0.5 / Math.sin(Math.PI / n);
  return drawing(atoms.map(([z, more], i): At => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n), z, more]), orders.map((o, i): Line => [i, (i + 1) % n, o]));
}
const tags = (doc: Doc) => { const w = toMolfile(doc, doc.atoms.keys(), '', { stereo: true }); return { ...stereoTags(RDKit, w.molblock, w.inLabel, 'undecided', w.generic), map: w.map }; };
/** The R or S of an atom, '?' where it is left undecided, or '' for none. */
function letter(doc: Doc, id: number): string {
  const t = tags(doc);
  return t.atoms.find(([i]) => t.map[i] === id)?.[1] ?? (t.undecided?.some((i) => t.map[i] === id) ? '?' : '');
}

describe('a label with its groups written first', () => {
  // Structures by name in PubChem: hexamethyldisilazane, lithium bis(trimethylsilyl)amide, hexamethylphosphorous triamide, hexamethylphosphoramide,
  // hexamethyldisiloxane, tetramethylurea, acetone, isobutylene, dimethyl carbonate, trimethyl phosphate, trimethylphosphine oxide,
  // dimethyl sulfoxide, trimethylamine oxide, tetracyanoethylene, 1,1-diphenylethylene, tetrachloroethylene, tris(trimethylsilyl) phosphite
  it.each([
    ['(Me3Si)2NH', 'C[Si](C)(C)N[Si](C)(C)C'], ['(Me2N)3P', 'CN(C)P(N(C)C)N(C)C'], ['(Me2N)3PO', 'CN(C)P(=O)(N(C)C)N(C)C'],
    ['(Me2N)3P=O', 'CN(C)P(=O)(N(C)C)N(C)C'], ['(Me3Si)2O', 'C[Si](C)(C)O[Si](C)(C)C'], ['(Me2N)2C=O', 'CN(C)C(=O)N(C)C'], ['(Me2N)2CO', 'CN(C)C(=O)N(C)C'],
    ['Me2C=O', 'CC(C)=O'], ['Me2C=CH2', 'C=C(C)C'], ['(MeO)2C=O', 'COC(=O)OC'], ['(MeO)3P=O', 'COP(=O)(OC)OC'], ['Me3P=O', 'CP(C)(C)=O'], ['Me2S=O', 'CS(C)=O'],
    ['(NC)2C=C(CN)2', 'N#CC(C#N)=C(C#N)C#N'], ['Ph2C=CH2', 'C=C(c1ccccc1)c1ccccc1'], ['Cl2C=CCl2', 'ClC(Cl)=C(Cl)Cl'], ['(Me3SiO)3P', 'C[Si](C)(C)OP(O[Si](C)(C)C)O[Si](C)(C)C'],
  ])('%s on its own is that molecule', (text, smiles) => {
    expect(saved(label(text))).toBe(canonical(smiles));
    expect(warned(label(text))).toBe('');
  });
  it.each([
    // no source needed: the groups the label writes, each on the atom written after them, and that atom on the methyl drawn
    ['(Me3Si)2N', 'CN([Si](C)(C)C)[Si](C)(C)C'], ['(Me3Si)2CH', 'CC([Si](C)(C)C)[Si](C)(C)C'], ['(Me3Si)3Si', 'C[Si]([Si](C)(C)C)([Si](C)(C)C)[Si](C)(C)C'], ['(Ph2P)2N', 'CN(P(c1ccccc1)c1ccccc1)P(c1ccccc1)c1ccccc1'],
    ['(Me2N)2C=N', 'CN=C(N(C)C)N(C)C'], ['(Me2N)3P=N', 'CN=P(N(C)C)(N(C)C)N(C)C'], ['(EtO2C)2C=CH', 'CC=C(C(=O)OCC)C(=O)OCC'], ['(Me3Si)2NC≡C', 'CC#CN([Si](C)(C)C)[Si](C)(C)C'],
    ['(EtO2C)2CHCH=CH', 'CC=CC(C(=O)OCC)C(=O)OCC'], ['Me2C=CH', 'CC=C(C)C'], ['Me2C=CHCH2', 'CCC=C(C)C'], ['(MeO)2C=CH', 'CC=C(OC)OC'], ['Ph2C=N', 'CN=C(c1ccccc1)c1ccccc1'], ['F2C=CH', 'CC=C(F)F'],
    // (by the P, which has room for the bond, not its O)
    ['(Me2N)2P=O', 'CN(C)P(C)(=O)N(C)C'], ['(EtO)2P=O', 'CCOP(C)(=O)OCC'],
    ['(Me2CH)2N', 'CC(C)N(C)C(C)C'], ['(Me3SiO)2CH', 'CC(O[Si](C)(C)C)O[Si](C)(C)C'], ['CH(Me2N)2', 'CC(N(C)C)N(C)C'], ['(Me3SiCH2)2N', 'CN(C[Si](C)(C)C)C[Si](C)(C)C'], ['((CH3)3Si)2N', 'CN([Si](C)(C)C)[Si](C)(C)C'],
  ])('%s on a bond is joined by its last atom', (text, smiles) => {
    expect(saved(label(text, 6))).toBe(canonical(smiles));
    expect(warned(label(text, 6))).toBe('');
  });
  it.each(['(Me2N)3P', '(Me3Si)2S', '(Me2N)3PO', '(Me2N)2CO', '(Me2N)2C=O', '(Me3Si)2C=CH2', 'Me2C=O', '(MeO)3P=O'])('%s, a whole molecule, is flagged on a bond', (text) => {
    expect(warned(label(text, 6))).toContain('bonds');
  });
  it.each([['Ph2C=N', 7], ['Ph3P=N', 7], ['Ph2C=CH', 6], ['Ph3P=CH', 6], ['F2C=CH', 6], ['(Me2N)2C=N', 7]])('%s on palladium is joined by its last atom', (text, z) => {
    // no source needed: the atom the label writes last, z, has the bond to Pd, and no hydrogen is made up on it
    const block = toMolfile(label(text, 46), label(text, 46).atoms.keys(), '', {}).molblock, m = RDKit.get_mol(block), g = JSON.parse(m.get_json()).molecules[0];
    m.delete();
    const at = g.atoms.findIndex((x: { z?: number }) => x.z === 46), bond = g.bonds.find((b: { atoms: number[] }) => b.atoms.includes(at));
    expect(g.atoms[bond.atoms.find((k: number) => k !== at)].z ?? 6).toBe(z);
    expect(bond.bo ?? 1).toBe(1);
  });
  it('an oxidation number is not iodine', () => {
    for (const text of ['Co(III)', '[Fe(III)(CN)6]']) expect(warned(label(text)), text).not.toBe('');
  });
  it('a hydrogen sulfate or a carboxylate in brackets is still joined by its O', () => {
    // no source needed: HSO4 is O–SO2–OH and O2CCF3 is O–C(=O)–CF3; [bis(trifluoroacetoxy)iodo]benzene by name in PubChem
    expect(saved(label('Cu(HSO4)2'))).toBe(canonical('[Cu](OS(=O)(=O)O)OS(=O)(=O)O'));
    expect(saved(label('PhI(O2CCF3)2'))).toBe(canonical('FC(F)(F)C(=O)OI(OC(=O)C(F)(F)F)c1ccccc1'));
  });
  it('a group with a bond at each end stays a chain', () => {
    expect(saved(label('(H2NCH2)2CH2'))).toBe(canonical('NCCCN'));
    expect(labelTip('(Ph3P)2N+', [])?.formula).toMatch(/^C36H30N/); // no source needed: bis(triphenylphosphine)iminium's atoms as written
  });
});

describe('what follows a double bond in a label with its groups first', () => {
  it.each([
    // no source needed: the groups and bonds the label writes, with the acyl, ester, amide or sulfonyl after them, on the methyl drawn
    ['Me2C=CHCO', 'CC(=O)C=C(C)C'], ['Me2C=CHCOCH2', 'CCC(=O)C=C(C)C'], ['Me2C=CHCONH', 'CNC(=O)C=C(C)C'], ['Me2C=CHCOO', 'COC(=O)C=C(C)C'], ['Me2C=CHCO2', 'COC(=O)C=C(C)C'],
    ['Me2C=CHSO2', 'CS(=O)(=O)C=C(C)C'], ['Ph3P=CHCO', 'CC(=O)C=P(c1ccccc1)(c1ccccc1)c1ccccc1'], ['Me3SiC≡CCO', 'CC(=O)C#C[Si](C)(C)C'], ['Ph2C=NCH2CO', 'CC(=O)CN=C(c1ccccc1)c1ccccc1'],
    ['Me2NC=O', 'CN(C)C(C)=O'], ['Me2NC=NPh', 'CC(N(C)C)=Nc1ccccc1'], ['Ph2P=S', 'CP(=S)(c1ccccc1)c1ccccc1'],
  ])('%s on a bond', (text, smiles) => {
    expect(saved(label(text, 6))).toBe(canonical(smiles));
    expect(warned(label(text, 6))).toBe('');
  });
  const twice = (text: string, z: number): Doc => drawing([[0, 0, 6, { label: text }], [1, 0, z]], [[0, 1, 2]]).doc;
  it.each(['Ph2P=S', 'Ph3P=S', '(Me2N)2C=S', 'Me2C=CHCO'])('%s on a double bond is flagged', (text) => { expect(warned(twice(text, 6))).not.toBe(''); });
  it.each(['Ph2C=N', 'Me2C=N', '(EtO)2P=O', 'Me2NC=O', '(CH3)2C=CH'])('%s on a double bond to a metal is flagged', (text) => { expect(warned(twice(text, 46))).not.toBe(''); });
  it('gives a metal no lone pair its atoms do not have', () => {
    // no source needed: an acyl on the metal by its carbon, and a vinylidene by its last one
    expect(saved(label('Me2NC=O', 46))).toBe(canonical('CN(C)C(=O)[Pd]'));
    expect(saved(twice('Me2C=C', 46))).toBe(canonical('[Pd]=C=C(C)C'));
    expect(warned(label('Me2C=C', 46))).not.toBe('');
    expect(saved(label('PO3H2', 46, -1))).toBe(canonical('O=P([O-])(O)[Pd]'));
  });
  it.each(['Ph3P', 'Me2SO', '(CH3)2SO', 'Me2CO', '(MeO)2CO', '(MeO)3PO', 'PhSH'])('%s, a whole molecule, is flagged on a bond', (text) => { expect(warned(label(text, 6))).not.toBe(''); });
  it('reads one with a charge, or between two atoms, as before', () => {
    // no source needed: a phosphonium with its four groups, and –CMe2–O– between two methyls
    expect(saved(label('Ph3P', 6, 1))).toBe(canonical('C[P+](c1ccccc1)(c1ccccc1)c1ccccc1'));
    expect(warned(label('Ph3P', 6, 1))).toBe('');
    expect(saved(drawing([[0, 0, 6, { label: 'Me2CO' }], [-1, 0, 6], [1, 0, 6]], [[0, 1], [0, 2]]).doc)).toBe(canonical('CC(C)(C)OC'));
  });
  it('puts a − typed after a sulfonic acid alone on an oxygen, and flags any oxidation number', () => {
    // hydrogen sulfite: Red Book 2005, table IR-8.1
    expect(saved(label('SO3H−'))).toBe(canonical('O=S([O-])O'));
    for (const text of ['Pt(IV)Cl4', 'Mn(IV)O2', 'Mo(VI)O2']) expect(warned(label(text))).not.toBe('');
  });
});

describe('a salt or anion written as one label', () => {
  // Structures by name in PubChem: sodium benzenesulfinate, sodium benzenesulfonate, sodium methanesulfinate, potassium chlorate, sodium chlorite, potassium perrhenate,
  // sodium diethyldithiocarbamate, sodium hypophosphite, sodium ethanethiolate, sodium bis(trimethylsilyl)amide, sodium tungstate, sodium diethyl dithiophosphate
  it.each([
    ['KCNBH3', '[K+].[BH3-]C#N'], ['PhSO2Na', '[Na+].[O-]S(=O)c1ccccc1'], ['NaO2SPh', '[Na+].[O-]S(=O)c1ccccc1'], ['NaO3SPh', '[Na+].[O-]S(=O)(=O)c1ccccc1'], ['NaSO2Me', '[Na+].[O-]S(C)=O'],
    ['KClO3', '[K+].[O-][Cl+2]([O-])[O-]'], ['NaClO2', '[Na+].[O-][Cl+][O-]'], ['NaS2CNEt2', '[Na+].[S-]C(=S)N(CC)CC'], ['NaH2PO2', '[Na+].O=[PH2][O-]'],
    ['NaEtS', '[Na+].CC[S-]'], ['Na(Me3Si)2N', '[Na+].C[Si](C)(C)[N-][Si](C)(C)C'], ['(EtO)2PS2Na', '[Na+].CCOP(=S)([S-])OCC'],
  ])('%s is its two ions', (text, smiles) => {
    expect(saved(label(text))).toBe(canonical(smiles));
    expect(warned(label(text))).toBe('');
  });
  // Formulas by name in PubChem: sodium tungstate, sodium molybdate, potassium perrhenate, sodium hypophosphite
  it.each([['Na2WO4', 'Na2O4W'], ['Na2MoO4', 'MoNa2O4'], ['KReO4', 'KO4Re'], ['NaH2PO2', 'H2NaO2P']])('%s has the formula it writes', (text, formula) => { expect(labelTip(text, [])?.formula).toBe(formula); });
  it.each([
    // (by name in PubChem, as above)
    ['O2SPh', '[O-]S(=O)c1ccccc1'], ['O3SPh', '[O-]S(=O)(=O)c1ccccc1'], ['H2PO2', 'O=[PH2][O-]'], ['ClO3', '[O-][Cl+2]([O-])[O-]'],
  ])('%s is the same ion with its − typed or beside it', (text, smiles) => {
    expect([saved(label(`${text}−`)), saved(label(text, 0, -1))]).toEqual([canonical(smiles), canonical(smiles)]);
  });
  it.each([
    // by name in PubChem: hydrogen sulfite, hydrogen selenite, dihydrogen phosphite, benzenesulfinate, formate
    ['SO3H', 'OS(=O)[O-]'], ['HSO3', 'OS(=O)[O-]'], ['SeO3H', 'O[Se](=O)[O-]'], ['PO3H2', 'O[PH](=O)[O-]'], ['SO2Ph', '[O-]S(=O)c1ccccc1'], ['O2CH', '[O-]C=O'],
  ])('%s with a − beside it has it on an O', (text, smiles) => { expect(saved(label(text, 0, -1))).toBe(canonical(smiles)); });
});

describe('an isocyanide written from its alkyl', () => {
  // no source needed: the alkyl chain each label writes, on the N of an isocyanide that gives the metal its carbon's pair
  it.each([['CH3CH2NC', 3, 5], ['CH3CH2CH2NC', 4, 7], ['CH3(CH2)4NC', 6, 11], ['CH2=CHCH2NC', 4, 5]])('%s on palladium keeps its triple bond and gains no hydrogens', (text, carbons, hydrogens) => {
    const m = RDKit.get_mol(toMolfile(label(text, 46), label(text, 46).atoms.keys(), '', {}).molblock);
    const smiles: string = m.get_smiles();
    const all = JSON.parse(m.get_descriptors()) as { amw: number };
    m.delete();
    expect(smiles).toMatch(/#/);
    // (IUPAC 2021 atomic weights: C 12.011, H 1.008, N 14.007, Pd 106.42)
    expect(all.amw).toBeCloseTo(carbons * 12.011 + hydrogens * 1.008 + 14.007 + 106.42, 1);
  });
  it('CN(CH2)6NC is a diisocyanide', () => {
    // 1,6-diisocyanohexane, by name in PubChem
    expect(saved(label('CN(CH2)6NC'))).toBe(canonical('[C-]#[N+]CCCCCC[N+]#[C-]'));
  });
  it('an amine written from its CH3 stays one', () => { expect(saved(label('CH3HNC', 46))).not.toMatch(/#/); });
});

describe('circles in rings', () => {
  // no source needed: a ring atom with no pair to give (S of SO2 or SO, P of a phosphine oxide, the N of an ammonium) leaves four electrons, not Hückel's six
  it.each([[16, 'SO2'], [16, 'SO'], [15, 'POPh'], [7, 'NH2+'], [7, 'NMe2+'], [6, 'SO2']])('a five-membered ring with a z %i atom labeled %s gets none', (z, text) => {
    const { doc } = ring([[z, { label: text }], [6], [6], [6], [6]], [1, 2, 1, 2, 1]);
    doc.edit('Circle', () => circleRings(doc, doc.bonds.keys()));
    expect([...doc.bonds.values()].some((b) => b.order === 1.5)).toBe(false);
  });
  it('one with an NMe still does', () => {
    const { doc } = ring([[7, { label: 'NMe' }], [6], [6], [6], [6]], [1, 2, 1, 2, 1]);
    doc.edit('Circle', () => circleRings(doc, doc.bonds.keys()));
    expect([...doc.bonds.values()].every((b) => b.order === 1.5)).toBe(true);
  });
  it('2H-indene gets none in its six-membered ring', () => {
    // no source needed: 2H-indene's CH2 is between the two carbons that carry the double bonds out of its six-membered ring
    const { doc } = drawing([[0, 0.5, 6], [0, -0.5, 6], [-0.87, -1, 6], [-1.73, -0.5, 6], [-1.73, 0.5, 6], [-0.87, 1, 6], [0.95, 0.81, 6], [1.54, 0, 6], [0.95, -0.81, 6]],
      [[0, 1], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0], [0, 6, 2], [6, 7], [7, 8], [8, 1, 2]]);
    doc.edit('Circle', () => circleRings(doc, doc.bonds.keys()));
    expect([...doc.bonds.values()].some((b) => b.order === 1.5)).toBe(false);
  });
  // (thiazole by name in PubChem; 1-phenyl-1,3-azaphosphole: no source needed, the ring as drawn)
  it.each([['S', 'c1cscn1'], ['PhP', 'C1=CP(c2ccccc2)C=N1']])('%s in a circled ring with an N, read from a file as a carbon, gains no hydrogens', (text, smiles) => {
    expect(saved(ring([[6, { label: text }], [6], [7], [6], [6]], [1.5, 1.5, 1.5, 1.5, 1.5]).doc)).toBe(canonical(smiles));
  });
  it('SO2 and POPh between 1½ bonds take no OH', () => {
    // no source needed: thiophene 1,1-dioxide and 1-phenylphosphole 1-oxide as drawn
    expect(saved(ring([[16, { label: 'SO2' }], [6], [6], [6], [6]], [1.5, 1.5, 1.5, 1.5, 1.5]).doc)).toBe(canonical('O=S1(=O)C=CC=C1'));
    expect(saved(ring([[15, { label: 'POPh' }], [6], [6], [6], [6]], [1.5, 1.5, 1.5, 1.5, 1.5]).doc)).toBe(canonical('O=P1(c2ccccc2)C=CC=C1'));
  });
});

describe('R and S beside labels', () => {
  /** Three groups round a center with this label, at these angles and with these bonds. */
  const center = (text: string, angles: number[], displays: BondDisplay[]) => drawing([[0, 0, 6, { label: text }], ...angles.map((a, k): At => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180), [8, 7, 17][k]])], displays.map((d, k): Line => [0, k + 1, 1, d]));
  it('a label on a wedged center keeps its R or S', () => {
    const { doc, ids } = drawing([[0, 0, 6, { label: 'CHMe' }], [-0.87, 0.5, 8], [0.87, 0.5, 7]], [[0, 1], [0, 2, 1, 'wedge']]);
    expect(letter(doc, ids[0])).toMatch(/^[RS]$/);
  });
  it('one whose two bonds are in a straight line has none, as its group has no side of the page', () => {
    const { doc, ids } = drawing([[0, 0, 6, { label: 'CHMe' }], [-1, 0, 8], [1, 0, 7]], [[0, 1], [0, 2, 1, 'wedge']]);
    expect(letter(doc, ids[0])).toBe('');
  });
  it('CMe and CD with three bonds round them read as CH there, however the center is turned', () => {
    // no source needed: D ranks last as H does, and Me here too, below O, N and Cl
    let compared = 0;
    for (const turn of [0, 40, 115, 200, 290]) for (const angles of [[0, 120, 240], [0, 100, 230], [0, 130, 225]]) for (const at of [0, 1, 2]) for (const way of ['wedge', 'hashWedge'] as const) {
      const displays = [0, 1, 2].map((k): BondDisplay => (k === at ? way : 'solid')), turned = angles.map((a) => a + turn);
      const [h, d, me] = ['CH', 'CD', 'CMe'].map((text) => { const { doc, ids } = center(text, turned, displays); return letter(doc, ids[0]); });
      expect(h).toMatch(/^[RS]$/);
      expect([d, me]).toEqual([h, h]);
      compared++;
    }
    expect(compared).toBe(90);
  });
  it('CMe and CD with two or three wedges alike read as CH there, and a wedge beside a hash says nothing', () => {
    // no source needed: as above; a wedge and a hash next to a plain line contradict each other (IUPAC 2006 recommendations, ST-1.1.10)
    const W = 'wedge', H = 'hashWedge', o = 'solid';
    for (const turn of [0, 40, 115, 200]) for (const ways of [[W, W, o], [W, o, W], [o, H, H], [W, W, W], [H, H, H], [W, H, o], [o, H, W]] as const) {
      const [h, d, me] = ['CH', 'CD', 'CMe'].map((text) => { const { doc, ids } = center(text, [0, 110, 235].map((a) => a + turn), [...ways]); return letter(doc, ids[0]).replace('?', ''); });
      expect([d, me], `${turn} ${ways}`).toEqual([h, h]);
      expect(h !== '').toBe(!((ways as readonly string[]).includes(W) && (ways as readonly string[]).includes(H)));
    }
  });
  it('a hydrogen drawn out does not tell two groups alike apart', () => {
    const { doc, ids } = drawing([[0, 0, 6], [-1, 0, 6, { label: 'Et' }], [1, 0, 6], [2, 0, 6], [2, 1, 1], [1, 1, 1], [0, 1, 8], [0, -1, 7]], [[0, 1], [0, 2], [2, 3], [3, 4], [2, 5], [0, 6], [0, 7]]);
    expect(possibleStereocentres(doc, doc.atoms.keys()).has(ids[0])).toBe(false);
  });
  /** A center with a wedge to its last branch, each branch a row of atoms. */
  const branches = (rows: [number, object?][][]) => {
    const ways = [[-0.87, 0.5], [0.87, 0.5], [0, -1]], atoms: At[] = [[0, 0, 6]], bonds: Line[] = [];
    rows.forEach((row, k) => row.forEach(([z, more], i) => { atoms.push([ways[k][0] * (i + 1), ways[k][1] * (i + 1), z, more]); bonds.push([i ? atoms.length - 2 : 0, atoms.length - 1, 1, !i && k === 2 ? 'wedge' : 'solid']); }));
    const { doc, ids } = drawing(atoms, bonds);
    return letter(doc, ids[0]);
  };
  it('a CH2R that some R put between CH2CH2OH and CH2CH2CH3 leaves the center undecided', () => {
    // (CIP, IUPAC 2013 P-92.2: Ph (C,C,C) and Me (H,H,H) rank it on either side)
    const of = (text: string) => branches([[[6], [6], [8]], [[6], [6], [6]], [[6], [6, { label: text }]]]);
    expect(new Set([of('Ph'), of('Me')]).size).toBe(2);
    expect(of('R')).toBe('?');
  });
  it('and so it does in a structure of twelve elements, whatever order they were drawn in', () => {
    // (CIP, IUPAC 2013 P-92.2 as above: the center in the chain of N, O, Si, P, S, Se and halogens is the one drawn last)
    const of = (text: string) => {
      const chain: [number, object?][] = [[7], [8], [14], [15], [16], [34], [5]], atoms: At[] = chain.map(([z], i) => [i, 10, z]), bonds: Line[] = chain.slice(1).map((_, i): Line => [i, i + 1]);
      [9, 17, 35, 53].forEach((z, i) => { bonds.push([[2, 2, 3, 6][i], atoms.length]); atoms.push([[2, 2, 3, 6][i] + (i === 1 ? 0.3 : 0), i === 1 ? 9 : 11, z]); });
      const c = atoms.length;
      atoms.push([0, 0, 6], [-0.87, 0.5, 6], [-1.74, 1, 6], [-2.6, 1.5, 8], [0.87, 0.5, 6], [1.74, 1, 6], [2.6, 1.5, 6], [0, -1, 6], [0, -2, 6, { label: text }]);
      bonds.push([c, c + 1], [c + 1, c + 2], [c + 2, c + 3], [c, c + 4], [c + 4, c + 5], [c + 5, c + 6], [c, c + 7, 1, 'wedge'], [c + 7, c + 8], [c + 3, 0]);
      const { doc, ids } = drawing(atoms, bonds);
      return letter(doc, ids[c]);
    };
    expect(new Set([of('Ph'), of('Me')]).size).toBe(2);
    expect(of('R')).toBe('?');
  });
  it('so does an R that can be H beside a CD3', () => {
    const of = (text: string) => branches([[[8]], [[6, { label: 'CD3' }]], [[6], [6, { label: text }]]]);
    expect(new Set([of('Me'), branches([[[8]], [[6, { label: 'CD3' }]], [[6]]])]).size).toBe(2);
    expect(of('R')).toBe('?');
  });
  it('and a metal M with six bonds', () => {
    const of = (metal: [number, object?]) => {
      const { doc, ids } = drawing([[0, 0, 6], [-0.87, 0.5, 8], [0, -1, 6], [0, -2, 35], [0.87, 0.5, 6], [1.9, 0.5, ...metal] as At, ...[0, 1, 2, 3, 4].map((k): At => [1.9 + Math.cos(k * 0.7 - 1.4), 0.5 + Math.sin(k * 0.7 - 1.4), 17])],
        [[0, 1], [0, 2, 1, 'wedge'], [2, 3], [0, 4], [4, 5], ...[6, 7, 8, 9, 10].map((k): Line => [5, k])]);
      return letter(doc, ids[0]);
    };
    // (titanium, 22, ranks below bromine, 35, and tungsten, 74, above it)
    expect(new Set([of([22]), of([74])]).size).toBe(2);
    expect(of([6, { label: 'M' }])).toBe('?');
  });
  it.each([[7, 'NTs'], [6, 'NTs'], [6, 'TsN']])('a sulfilimine whose N is saved as z %i and labeled %s has a stereocenter at S', (z, text) => {
    // (IUPAC 2013, P-93.2.3: sulfur with a lone pair and three different groups)
    const { doc, ids } = drawing([[0, 0, 16], [-0.87, -0.5, 6], [0.87, -0.5, 6], [1.73, 0, 6], [0, 1, z, { label: text }]], [[0, 1], [0, 2], [2, 3], [0, 4, 2]]);
    expect(possibleStereocentres(doc, doc.atoms.keys()).has(ids[0])).toBe(true);
  });
  it('a circled biaryl keeps a bold bond in its ring next to the axis', () => {
    const r = (cx: number, s: number): At[] => [0, 1, 2, 3, 4, 5].map((k): At => [cx + s * Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3), 6]);
    const { doc } = drawing([...r(0, 1), ...r(3, -1), [1, 1.73, 35], [1, -1.73, 6], [2, 1.73, 35], [2, -1.73, 6]],
      [...[0, 1, 2, 3, 4, 5].flatMap((k): Line[] => [k ? [k, (k + 1) % 6, 1.5] : [1, 0, 1.5, 'bold'], [6 + k, 6 + ((k + 1) % 6), 1.5]]), [0, 6], [1, 12], [5, 13], [7, 14], [11, 15]]);
    const lines = toMolfile(doc, doc.atoms.keys(), '', {}).molblock.split('\n').slice(4 + 16, 4 + 16 + 17);
    expect(lines.filter((l) => Number(l.slice(9, 12)) > 0).length).toBe(1);
  });
});

describe('a T-shaped center', () => {
  it('has the same letter for CMe with several marks as CH with one, however it is turned', () => {
    // no source needed: compared with CH in the same place; the groups are F, Cl and Br
    for (let t = 0; t < 360; t += 45) {
      const at = (deg: number, z: number): At => [Math.cos(((deg + t) * Math.PI) / 180), Math.sin(((deg + t) * Math.PI) / 180), z];
      const draw = (text: string, marks: (BondDisplay | undefined)[]) => { const d = drawing([[0, 0, 6, { label: text }], at(0, 9), at(90, 17), at(270, 35)], marks.map((m, i): Line => [0, i + 1, 1, m])); return letter(d.doc, d.ids[0]); };
      const one = draw('CD', ['wedge', undefined, undefined]);
      expect(one, `${t}`).toMatch(/^[RS]$/);
      expect(draw('CH', ['wedge', undefined, undefined]), `${t}`).toBe(one);
      expect(draw('CD', ['wedge', 'hash', undefined]), `${t}`).toBe(one);
      expect(draw('CD', ['wedge', 'wedge', undefined]), `${t}`).toBe('');
    }
  });
});

describe('metals, iodine and bonds drawn over', () => {
  it('an N-heterocyclic carbene drawn on AlCl3 with a plain bond is a C⁺, no carbene', () => {
    const { doc } = drawing([[0, 0, 6], [-0.8, 0.6, 7], [-0.5, 1.5, 6], [0.5, 1.5, 6], [0.8, 0.6, 7], [0, -1, 13], [-1.5, 0.2, 6], [1.5, 0.2, 6], [-1, -1.3, 17], [1, -1.3, 17], [0, -2, 17]],
      [[0, 1], [1, 2], [2, 3, 2], [3, 4], [4, 0], [0, 5], [1, 6], [4, 7], [5, 8], [5, 9], [5, 10]]);
    // no source needed: the bonds drawn, with the charges of the pair the carbon gives
    expect(toMolfile(doc, doc.atoms.keys(), '', {}).molblock).not.toMatch(/M {2}RAD/);
    expect(saved(doc)).toBe(canonical('Cn1ccn(C)[c+]1[Al-](Cl)(Cl)Cl'));
  });
  it('an N-heterocyclic carbene on AlCl3 is saved to a file with its charges', () => {
    const { doc } = drawing([[0, 0, 6], [-0.8, 0.6, 7], [-0.5, 1.5, 6], [0.5, 1.5, 6], [0.8, 0.6, 7], [0, -1, 13], [-1.5, 0.2, 6], [1.5, 0.2, 6], [-1, -1.3, 17], [1, -1.3, 17], [0, -2, 17]],
      [[0, 1], [1, 2], [2, 3, 2], [3, 4], [4, 0], [0, 5], [1, 6], [4, 7], [5, 8], [5, 9], [5, 10]]);
    // no source needed: the bonds drawn, with the charges of the pair the carbon gives
    expect(canonical(toMolfile(doc, doc.atoms.keys(), '', { files: true }).molblock)).toBe(canonical('Cn1ccn(C)[c+]1[Al-](Cl)(Cl)Cl'));
  });
  // no source needed: the groups the label writes, both on its CH
  it.each([['CH(ICl2)Me', 'CC(C)I(Cl)Cl'], ['CH(I(OAc)2)Me', 'CC(C)I(OC(C)=O)OC(C)=O'], ['CH(IF2)CH3', 'CC(C)I(F)F']])('%s goes on from its C, not its I', (text, smiles) => {
    expect(saved(label(text, 6))).toBe(canonical(smiles));
  });
  it.each(['wedge', 'hashWedge', 'dative'] as const)('a %s drawn over a bond made the other way starts at the atom it is drawn from', (display) => {
    const { doc, ids } = drawing([[0, 0, 6], [1, 0, 6]], [[0, 1]]);
    doc.edit('Bond', () => bondTo(doc, doc.atoms.get(ids[1])!, { x: 0, y: 0 }, 1, display));
    const b = [...doc.bonds.values()][0];
    expect([b.a1, b.a2, b.display]).toEqual([ids[1], ids[0], display]);
  });
  it('a pyridine ring drawn on the N of Pd–N keeps its three double bonds', () => {
    const { doc, ids } = drawing([[0, 0, 7], [0, -1, 46]], [[0, 1]]);
    expect(ringDoubles(doc, [ids[0], undefined, undefined, undefined, undefined, undefined], { aromatic: true }).filter(Boolean).length).toBe(3);
  });
});

describe('long chains and labels', () => {
  it('a chain of 4,000 atoms is searched for stereocenters without a long wait', () => {
    const doc = new Doc();
    doc.edit('Draw', () => { let p = doc.addAtom(0, 0, 8).id; for (let i = 1; i < 4000; i++) { const a = doc.addAtom(i * 17, i % 2 ? 10 : 0, 6).id; doc.addBond(p, a); p = a; } });
    const start = performance.now();
    expect(possibleStereocentres(doc, doc.atoms.keys()).size).toBe(0);
    expect(performance.now() - start).toBeLessThan(3000);
  });
  it('a label of 600 repeated groups is read without a long wait', () => {
    const start = performance.now();
    for (const on of [1, 2]) labelGraph(`H3C${'SiMe2'.repeat(600)}`, on);
    expect(performance.now() - start).toBeLessThan(4000);
  });
  it("a contracted group of more atoms than a label can have, from a file, isn't read", () => {
    expect(atomLabelGraph({ label: 'Big', group: 'C'.repeat(100000) }, 1)).toBeNull();
    expect(atomLabelGraph({ label: 'Hex', group: 'CCCCCC' }, 1)?.atoms.length).toBe(6);
  });
});

describe('acids, salts and whole molecules read from another end', () => {
  // no source needed: each is what its text spells, a phosphinate or phosphonate joined by one of its oxygens, or a phosphoryl by its P
  it.each([
    ['EtO(Ph)PO2', 'COP(=O)(OCC)c1ccccc1', '[Pd]OP(=O)(OCC)c1ccccc1'], ['MeNH(Ph)PO2', 'COP(=O)(NC)c1ccccc1', '[Pd]OP(=O)(NC)c1ccccc1'],
    ['CH3CH2O(Ph)PO2', 'COP(=O)(OCC)c1ccccc1', '[Pd]OP(=O)(OCC)c1ccccc1'], ['MeOCH2(Ph)PO2', 'COP(=O)(COC)c1ccccc1', '[Pd]OP(=O)(COC)c1ccccc1'],
    ['EtO(Ph)P(O)', 'CP(=O)(OCC)c1ccccc1', '[Pd]P(=O)(OCC)c1ccccc1'], ['Ph(EtO)PO2', 'COP(=O)(OCC)c1ccccc1', '[Pd]OP(=O)(OCC)c1ccccc1'],
  ])('%s keeps each group on its phosphorus, on a carbon and on a metal', (text, carbon, metal) => {
    expect(saved(label(text, 6))).toBe(canonical(carbon));
    expect(saved(label(text, 46))).toBe(canonical(metal));
    expect(warned(label(text, 6))).toBe('');
  });
  it('MeOPO2, PhPO3 and NaO3SNH2, which leave an atom short of a bond or join its oxygens, are flagged', () => {
    for (const text of ['MeOPO2', 'EtOPO3', 'PhPO3', 'PhPO2', 'HOPO2']) expect(warned(label(text, 6)), text).not.toBe('');
    for (const text of ['NaO3SNH2', 'NaO3S(OH)', 'NaO3SF']) expect(warned(label(text)), text).not.toBe('');
  });
  // PubChem: disodium hydrogen phosphite, sodium dihydrogen phosphite, sodium bisulfite, 1,4-diisocyanobut-2-yne
  it.each([
    ['Na2HPO3', '[Na+].[Na+].[O-][PH](=O)[O-]'], ['SO3HNa', '[Na+].OS(=O)[O-]'], ['PO3H2Na', '[Na+].[O-][PH](=O)O'], ['NaH2PO3', '[Na+].[O-][PH](=O)O'], ['NaPO3H2', '[Na+].[O-][PH](=O)O'], ['PO3H2−', '[O-][PH](=O)O'],
    ['NaSO3H', '[Na+].OS(=O)[O-]'], ['KSO3H', '[K+].OS(=O)[O-]'], ['CNCH2C≡CCH2NC', '[C-]#[N+]CC#CC[N+]#[C-]'],
  ])('%s has its charges on the atoms that carry them', (text, smiles) => {
    expect(saved(label(text))).toBe(canonical(smiles));
    expect(warned(label(text))).toBe('');
  });
  it('a salt that can only be read as a peroxide is flagged, and a carbanion after its groups is read as NaCH(SiMe3)2 is', () => {
    // no source needed: the ions the label spells
    for (const text of ['Na(Me3Si)2CH', 'NaCH(SiMe3)2']) expect(saved(label(text)), text).toBe(canonical('[Na+].C[Si](C)(C)[CH-][Si](C)(C)C'));
    for (const text of ['NaO2S(C6H4Me)', 'NaO3S(CH2CH3)']) expect(warned(label(text)), text).not.toBe('');
  });
  // no source needed: joined by an oxygen, as a carboxylate, MeCO2, is
  it.each([['H2PO2', '[PH2]=O'], ['Me2PO2', 'P(C)(C)=O'], ['(EtO)2PO2', 'P(=O)(OCC)OCC']])('%s is joined by one of its oxygens', (text, rest) => {
    expect(saved(label(text, 6))).toBe(canonical(`CO${rest}`));
    expect(saved(label(text, 46))).toBe(canonical(`[Pd]O${rest}`));
  });
  it.each(['SMe2', 'Me2S', 'SPh2', 'SeMe2', 'Ph3PS', '(Me2N)2CS'])('%s, with no bond left, is flagged on a carbon', (text) => {
    expect(warned(label(text, 6))).not.toBe('');
    expect(warned(label(text, 46))).toBe('');
  });
});
