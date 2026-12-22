// @vitest-environment jsdom
//
// Where a label's charge goes: the acid's oxygen of a label with an alcohol too, a metal's oxo ions on
// their own, and single charged inorganic ions. Every structure is compared by the chemistry engine
// (RDKit) with a SMILES written out by hand: the ions from their formulas in the IUPAC Red Book 2005,
// table IX (tetraoxidochromate(2−), μ-oxido-bis(trioxidochromate)(2−), tetraoxidomanganate(1−) and (2−)…),
// the acids as drawn in any textbook, a carboxylic, sulfonic or phosphonic acid giving its proton before an
// alcohol or a phenol does.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { toMolfile } from '../src/chem/molfile';
import { expandInPlace, expandSmiles, expandWithMolblock, inPlaceSmiles, oneBondSmiles } from '../src/chem/expand';
import { readSpecies } from '../src/chem/species';
import { atomWarnings } from '../src/chem/warnings';
import { readScene, sceneToDoc, writeCmlFile, writeMolFile } from '../src/io/chem-formats';
import { readCdxml } from '../src/io/cdxml';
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
const engine = (doc: Doc) => { const w = toMolfile(doc, [...doc.atoms.keys()]); return w.unknownLabels.length ? 'unread' : canon(w.molblock); };
/** A label, alone or on a methyl carbon, with a charge beside it. */
function drawn(label: string, charge: number, alone = false) {
  const doc = new Doc();
  let lab = 0;
  doc.edit('d', () => {
    lab = doc.addAtom(20, 0, 6, { label, charge }).id;
    if (!alone) doc.addBond(doc.addAtom(0, 0, 6).id, lab, 1, 'solid');
  });
  return { doc, lab };
}
const labels = (doc: Doc) => [...doc.atoms.values()].filter((a) => a.label).map((a) => [a.label, a.charge]);
/** What each path makes of it: the engine's molfile, a saved molfile and CDXML opened again, and Expand Label. */
function paths(label: string, charge: number, alone = false) {
  const { doc, lab } = drawn(label, charge, alone), a = doc.atoms.get(lab)!;
  const back = sceneToDoc(readScene('mol', writeMolFile(doc).text)!, doc.style).doc;
  const at = { engine: engine(doc), file: engine(back), label: labels(back), cdxml: engine(readCdxml(writeCdxml(doc)).doc), warnings: atomWarnings(doc, a) };
  const mb = RDKit.get_mol(expandSmiles(doc, lab, oneBondSmiles(doc, a)!))?.get_molblock();
  if (mb) doc.edit('Expand Label', () => { expandWithMolblock(doc, lab, mb); });
  return { ...at, expanded: mb ? engine(doc) : null };
}
const all = (label: string, charge: number, smiles: string) => {
  const s = canon(smiles);
  if (!s) throw new Error(smiles);
  return { engine: s, file: s, label: [[label, charge]], cdxml: s, expanded: s, warnings: [] };
};

describe('a − beside a label with an acid and an alcohol', () => {
  // (no source needed: the label's own atoms on a methyl, the acid's O or S having given its hydrogen)
  it.each([
    ['CH(OH)CO2', 'CC(O)C(=O)[O-]'], ['CH(OH)CO2H', 'CC(O)C(=O)[O-]'], ['CH(OH)COOH', 'CC(O)C(=O)[O-]'], ['CH(OH)CH2CO2H', 'CC(O)CC(=O)[O-]'],
    ['CH(OH)CH2SO3H', 'CC(O)CS(=O)(=O)[O-]'], ['CH(OH)CH2SO3', 'CC(O)CS(=O)(=O)[O-]'], ['CH(OH)PO3H2', 'CC(O)P(=O)(O)[O-]'],
    ['CH(OH)CH(OH)CO2H', 'CC(O)C(O)C(=O)[O-]'], ['C(OH)(CO2H)CH3', 'CC(O)(C)C(=O)[O-]'], ['CH(CH2OH)CO2H', 'CC(CO)C(=O)[O-]'],
    ['CH(NH2)CO2H', 'CC(N)C(=O)[O-]'], ['CH(OH)CH2SH', 'CC(O)C[S-]'], ['CH(OH)COSH', 'CC(O)C(=O)[S-]'],
    ['CH(OH)C6H4OH', 'CC(O)c1ccc([O-])cc1'],
  ])('%s has it on the acid', (label, smiles) => {
    expect(paths(label, -1)).toEqual(all(label, -1, smiles));
  });
  it('a label with one acid keeps it there', () => {
    // (textbook acids: acetate, sulfonate, an alkoxide, a thiolate)
    for (const [label, smiles] of [['CH2CO2H', 'CCC(=O)[O-]'], ['SO3H', 'CS(=O)(=O)[O-]'], ['CH2OH', 'CC[O-]'], ['CH2SH', 'CC[S-]']]) expect(paths(label, -1)).toEqual(all(label, -1, smiles));
  });
});

describe("a metal's oxo ion on its own", () => {
  // (Red Book 2005, table IX, by formula; the thiomolybdate and thiotungstate as their oxo ions)
  const IONS: [string, number, string][] = [
    ['CrO4', -2, '[O-][Cr](=O)(=O)[O-]'], ['Cr2O7', -2, '[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]'], ['HCrO4', -1, 'O[Cr](=O)(=O)[O-]'], ['CrO3Cl', -1, 'Cl[Cr](=O)(=O)[O-]'],
    ['MnO4', -1, '[O-][Mn](=O)(=O)=O'], ['MnO4', -2, '[O-][Mn](=O)(=O)[O-]'], ['MnO4', -3, '[O-][Mn](=O)([O-])[O-]'], ['ReO4', -1, '[O-][Re](=O)(=O)=O'], ['TcO4', -1, '[O-][Tc](=O)(=O)=O'],
    ['MoO4', -2, '[O-][Mo](=O)(=O)[O-]'], ['WO4', -2, '[O-][W](=O)(=O)[O-]'], ['FeO4', -2, '[O-][Fe](=O)(=O)[O-]'], ['RuO4', -1, '[O-][Ru](=O)(=O)=O'],
    ['VO4', -3, '[O-][V](=O)([O-])[O-]'], ['VO3', -1, '[O-][V](=O)=O'], ['V2O7', -4, '[O-][V](=O)([O-])O[V](=O)([O-])[O-]'], ['MoS4', -2, '[S-][Mo](=S)(=S)[S-]'], ['WS4', -2, '[S-][W](=S)(=S)[S-]'],
    ['SnO3', -2, '[O-][Sn](=O)[O-]'], ['ZnO2', -2, '[O-][Zn][O-]'], ['UO2', 2, 'O=[U+2]=O'], ['VO', 2, 'O=[V+2]'], ['VO2', 1, 'O=[V+]=O'], ['TiO', 2, 'O=[Ti+2]'], ['BiO', 1, 'O=[Bi+]'],
  ];
  it.each(IONS)('%s with %i beside it has no added hydrogens, in each place', (label, q, smiles) => {
    expect(paths(label, q, true)).toEqual(all(label, q, smiles));
  });
  it('and with the charge typed in the label or a text box', () => {
    for (const [label, q, smiles] of IONS) {
      const typed = label + (q > 0 ? '+' : '-').repeat(Math.abs(q));
      expect([typed, engine(drawn(typed, 0, true).doc), readSpecies(typed)?.charge]).toEqual([typed, canon(smiles), q]);
    }
  });
  it("a charge the metal can't have is said and left out, not made hydroxides", () => {
    // (chromium has no oxidation state 7, manganese no 9: Greenwood and Earnshaw, ch. 23 and 24)
    for (const [label, q] of [['CrO4', -1], ['MnO4', 1], ['Cr2O7', -1], ['Mo7O24', -4], ['CrO4-', 0]] as const) {
      const { doc, lab } = drawn(label, q, true);
      expect([label, engine(doc), atomWarnings(doc, doc.atoms.get(lab)!)]).toEqual([label, 'unread', [`“${label}” can't be read as chemistry, so it's excluded from the formula and mass.`]]);
    }
  });
  it('oxygens on a metal in a bonded label are oxo, not hydroxides', () => {
    // (methyltrioxorhenium, CH3ReO3: Herrmann and Kühn, Acc. Chem. Res. 1997, 30, 169; a chromate ester's anion,
    // ROCrO3 −, as sulfate esters are, and a perrhenate and permanganate ester)
    for (const [label, q, smiles] of [['ReO3', 0, 'C[Re](=O)(=O)=O'], ['OCrO3', -1, 'CO[Cr](=O)(=O)[O-]'], ['OCrO3-', 0, 'CO[Cr](=O)(=O)[O-]'], ['OCrO3H', 0, 'CO[Cr](=O)(=O)O'], ['OReO3', 0, 'CO[Re](=O)(=O)=O'], ['OMnO3', 0, 'CO[Mn](=O)(=O)=O']] as const) {
      expect(paths(label, q)).toEqual(all(label, q, smiles));
    }
  });
});

describe('a singly charged inorganic ion given as a label', () => {
  // (IUPAC Red Book 2005, ISBN 0-85404-438-8, table IX, by formula; no source needed: each formula's atoms, with one −)
  it.each([
    ['ClO4', '[O-][Cl+3]([O-])([O-])[O-]'], ['ClO3', '[O-][Cl+2]([O-])[O-]'], ['BrO3', '[O-][Br+2]([O-])[O-]'], ['IO4', '[O-][I+3]([O-])([O-])[O-]'],
    ['NO3', '[O-][N+](=O)[O-]'], ['NO2', 'O=N[O-]'], ['HSO4', 'OS(=O)(=O)[O-]'], ['H2PO4', 'OP(O)(=O)[O-]'], ['PF6', 'F[P-](F)(F)(F)(F)F'], ['SbF6', 'F[Sb-](F)(F)(F)(F)F'],
  ])('%s − is the same ion drawn out by Expand Label, with no warning', (label, smiles) => {
    expect(paths(label, -1, true)).toEqual(all(label, -1, smiles));
  });
  it('sulfate with its 2− has no valence warning', () => {
    // (no source needed: SO4 with two −)
    expect(paths('SO4', -2, true)).toEqual(all('SO4', -2, '[O-]S(=O)(=O)[O-]'));
  });
  it('S2, O2 and O3 with a − and the electron drawn too have one unpaired electron', () => {
    // (dioxide(•1−), trioxide(•1−) and disulfide(•1−): table IX)
    for (const [label, smiles] of [['S2', '[S-][S]'], ['O2', '[O-][O]'], ['O3', '[O-]O[O]']]) {
      const { doc, lab } = drawn(label, -1, true);
      doc.edit('Radical Anion', () => { doc.updateAtom(lab, { radical: 'doublet' }); });
      expect([label, engine(doc)]).toEqual([label, canon(smiles)]);
    }
  });
});

it('Expand Label on a CBF3 with two bonds and a − keeps one minus', () => {
  // (no source needed: a trifluoroborate has one −, on its boron, R–B⁻F3)
  const doc = new Doc();
  let lab = 0;
  doc.edit('d', () => {
    lab = doc.addAtom(20, 0, 6, { label: 'CBF3', charge: -1 }).id;
    doc.addBond(doc.addAtom(0, 0, 6).id, lab, 1, 'solid');
    doc.addBond(lab, doc.addAtom(40, 0, 6).id, 2, 'solid');
  });
  const before = engine(doc);
  // (no source needed: as drawn, its one − on boron)
  expect(before).toBe(canon('CC(=C)[B-](F)(F)F'));
  const mb = RDKit.get_mol(inPlaceSmiles(doc, doc.atoms.get(lab)!)!).get_molblock();
  doc.edit('Expand Label', () => { expandInPlace(doc, lab, mb); });
  expect(engine(doc)).toBe(before);
});

describe('a phosphate with its 2− beside it in a numbered repeat', () => {
  for (const [name, write, fmt] of [['MOL', (d: Doc) => writeMolFile(d).text, 'mol'], ['CML', (d: Doc) => writeCmlFile(d).text, 'cml']] as const) {
    it(`keeps its three units when a ${name} file is opened and saved again`, () => {
      // (no source needed: CH3-[CH2-CH(OPO3 2−)]3-CH3 is one molecule with three phosphates)
      const doc = new Doc();
      doc.edit('d', () => {
        const [a, b, c, d] = [[0, 0], [12.5, -7], [25, 0], [37.5, -7]].map(([x, y]) => doc.addAtom(x, y, 6).id);
        const p = doc.addAtom(25, 14, 8, { label: 'OPO3', charge: -2 }).id;
        doc.addBond(a, b, 1); doc.addBond(b, c, 1); doc.addBond(c, d, 1); doc.addBond(c, p, 1);
        const [l, r] = bracketsAround({ x1: 6, y1: -16, x2: 31, y2: 24 }, 'square');
        doc.addShape(l); doc.addShape({ ...r, repeat: '3' });
      });
      // (no source needed: the repeat unit three times)
      const want = canon('CCC(OP(=O)([O-])[O-])CC(OP(=O)([O-])[O-])CC(OP(=O)([O-])[O-])C');
      expect(canon(writeMolFile(doc).text)).toBe(want);
      const again = sceneToDoc(readScene(fmt, write(doc))!, doc.style, null, { fromFile: true }).doc;
      // (no source needed: the label and charge as drawn)
      if (fmt === 'mol') expect(labels(again)).toEqual([['OPO3', -2]]);
      expect(canon(writeMolFile(again).text)).toBe(want);
    });
  }
});
