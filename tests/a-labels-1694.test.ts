// @vitest-environment jsdom
//
// Small inorganic ions given as a label with a charge. Every structure is compared by the chemistry engine
// (RDKit) with a SMILES written out by hand from the ions' formulas in the IUPAC Red Book 2005, table IX:
// dioxide(•1−) and dioxide(2−), trioxide(•1−), disulfide(2−) and (•1−), tetrasulfide(2−), trisulfide(•1−),
// diselenide(2−), acetylide, dimercury(2+) and nitrosonium (oxidonitrogen(+)).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { addNicknames } from '../src/chem/labels';
import { toMolfile } from '../src/chem/molfile';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { labelTip, labelTipBonds } from '../src/chem/label-tip';
import { atomWarnings } from '../src/chem/warnings';
import { readScene, sceneToDoc, writeMolFile } from '../src/io/chem-formats';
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
const engine = (doc: Doc) => canon(toMolfile(doc, [...doc.atoms.keys()]).molblock);
const label = (text: string, charge: number) => {
  const doc = new Doc();
  let id = 0;
  doc.edit('d', () => { id = doc.addAtom(0, 0, 6, { label: text, charge }).id; });
  return { doc, id };
};
const smiles = ({ doc, id }: ReturnType<typeof label>) => oneBondSmiles(doc, doc.atoms.get(id)!);
/** Expand Label, as the editor does it. */
function expanded(text: string, charge: number): string | null {
  const d = label(text, charge), s = smiles(d);
  if (!s) return null;
  const mb = RDKit.get_mol(expandSmiles(d.doc, d.id, s)).get_molblock();
  d.doc.edit('Expand Label', () => { expandWithMolblock(d.doc, d.id, mb); });
  return engine(d.doc);
}
/** The engine's structure, a saved molfile and CDXML opened again, and Expand Label. */
function paths(text: string, charge: number) {
  const { doc } = label(text, charge), scene = readScene('mol', writeMolFile(doc).text);
  return { engine: engine(doc), file: engine(sceneToDoc(scene!, doc.style).doc), cdxml: engine(readCdxml(writeCdxml(doc)).doc), expanded: expanded(text, charge) };
}
const all = (s: string) => { const c = canon(s); return { engine: c, file: c, cdxml: c, expanded: c }; };

describe('a charge beside a small inorganic label', () => {
  // (IUPAC Red Book 2005, table IX: each ion's formula)
  it.each([
    ['S2', -2, '[S-][S-]'], ['S2', -1, '[S-][S]'], ['Se2', -2, '[Se-][Se-]'], ['S4', -2, '[S-]SS[S-]'], ['S3', -1, '[S-]S[S]'], ['O3', -1, '[O-]O[O]'],
  ])('%s with %i is a chain ion with no hydrogens', (text, charge, s) => {
    expect(paths(text, charge)).toEqual(all(s));
  });
  it.each([['C2', -2, '[C-]#[C-]'], ['Hg2', 2, '[Hg+][Hg+]'], ['NO', 1, 'N#[O+]']])('%s with %i has its charges where the ion has them', (text, charge, s) => {
    expect(paths(text, charge)).toEqual(all(s));
  });
  it('a dihalogen with a − is not read as a hydrogen halide', () => {
    for (const [text, charge] of [['Cl2', -1], ['Br2', -1], ['I2', -1], ['Cl2-', 0], ['Cl2-', -1]] as const) {
      const d = label(text, charge);
      expect(toMolfile(d.doc, [d.id]).unknownLabels, text).toEqual([text]);
      expect(atomWarnings(d.doc, d.doc.atoms.get(d.id)!).join(), text).toMatch(/can\'t be read as chemistry/);
      expect(smiles(d), text).toBeNull();
    }
  });
  it('with another charge beside a typed one, or an abbreviation of that name, is not taken for the ion', () => {
    // (S2− with a 1+ beside it is one sulfur, not two)
    for (const charge of [1, 2]) expect(toMolfile(label('S2-', charge).doc, [label('S2-', charge).id]).map).toHaveLength(1);
    addNicknames({ Te7: 'CCCC' });
    expect(engine(label('Te7', -1).doc)).not.toContain('Te');
  });
  it('the tooltip has the ion\'s formula, and none for one that isn\'t read', () => {
    const tip = (text: string, charge: number) => { const { doc, id } = label(text, charge); return labelTip(text, labelTipBonds(doc, doc.atoms.get(id)!), undefined, undefined, charge)?.formula ?? null; };
    expect([tip('S2', -2), tip('C2', -2), tip('NO', 1), tip('O3', -1), tip('Cl2', -1)]).toEqual(['S2 2−', 'C2 2−', 'NO+', 'O3−', null]);
  });
  it('typed S2−, a triiodide and a label on a bond keep their reading', () => {
    expect(engine(label('S2-', 0).doc)).toBe('[S-2]');
    // (IUPAC Red Book 2005, table IX: triiodide(1−), a chain of three iodines)
    expect(engine(label('I3', -1).doc)).toBe(canon('I[I-]I'));
  });
  it('a − beside a bonded disulfide or thioglycolate label is on its last sulfur or its acid oxygen', () => {
    const { doc, id } = label('S2', -1);
    doc.edit('b', () => { doc.addBond(doc.addAtom(-20, 0, 6).id, id, 1, 'solid'); });
    // (IUPAC 2013 recommendations, a book: methyl disulfanide, CH3–S–S−, and (methylthio)acetate, CH3–S–CH2–CO2−, as their names say)
    expect(engine(doc)).toBe(canon('CS[S-]'));
    doc.edit('c', () => { doc.updateAtom(id, { label: 'SCH2CO2' }); });
    expect(engine(doc)).toBe(canon('CSCC(=O)[O-]'));
    // (a 2− has no one place there: still a structure the engine reads)
    doc.edit('c', () => { doc.updateAtom(id, { charge: -2 }); });
    expect(engine(doc)).not.toBeNull();
    // (IUPAC 2013 recommendations, a book: methyl diselenide's anion, CH3–Se–Se−; an amine keeps its hydrogens)
    doc.edit('c', () => { doc.updateAtom(id, { label: 'Se2', charge: -1 }); });
    expect(engine(doc)).toBe(canon('C[Se][Se-]'));
    doc.edit('c', () => { doc.updateAtom(id, { label: 'SCH2CH2NH2', charge: -1 }); });
    expect(engine(doc)).not.toContain('[NH-]');
  });
});

describe('Expand Label on a small inorganic label', () => {
  // (IUPAC Red Book 2005, table IX: each salt is its ions, K+ or Na+ with superoxide O2•− or peroxide O2 2−, and ozone O=O+–O−)
  // (O2- typed on the line is oxide, O2−, in a label as in a text box: the maintainer's decision, 2026-12-23, coordinators #1753; superoxide has its 2 lowered)
  it.each([
    ['KO2', 0, '[K+].[O-][O]'], ['NaO2', 0, '[Na+].[O-][O]'], ['O2', -1, '[O-][O]'], ['O2-', 0, '[O-2]'], ['O2', -2, '[O-][O-]'], ['Na2O2', 0, '[Na+].[Na+].[O-][O-]'],
    ['O3', 0, '[O-][O+]=O'], ['Cl2', 0, 'ClCl'],
  ])('%s with %i is drawn as it is read', (text, charge, s) => {
    expect(paths(text, charge)).toEqual(all(s));
  });
  it('superoxide with its electron or an isotope drawn, and Cl2 − on a dative bond, expand as they are read', () => {
    for (const marks of [{ radical: 'doublet' as const }, { isotope: 18 }]) {
      const d = label('O2', -1);
      d.doc.edit('m', () => { d.doc.updateAtom(d.id, marks); });
      const before = toMolfile(d.doc, [d.id]).molblock.match(/M {2}RAD.*/g), mb = RDKit.get_mol(expandSmiles(d.doc, d.id, smiles(d)!)).get_molblock();
      d.doc.edit('Expand Label', () => { expandWithMolblock(d.doc, d.id, mb); });
      expect(engine(d.doc)).toContain('[O]');
      expect(toMolfile(d.doc, [...d.doc.atoms.keys()]).molblock.match(/M {2}RAD.*/g)?.length).toBe(before?.length);
    }
    const d = label('Cl2', -1);
    d.doc.edit('b', () => { d.doc.addBond(d.id, d.doc.addAtom(20, 0, 27).id, 1, 'dative', { display: 'dative' }); });
    expect(smiles(d)).toBeNull();
  });
  it('superoxide on a dative bond is drawn, and shown in the tooltip, as superoxide', () => {
    const { doc, id } = label('O2', -1);
    doc.edit('b', () => { doc.addBond(id, doc.addAtom(20, 0, 27).id, 1, 'dative', { display: 'dative' }); });
    const before = engine(doc), mb = RDKit.get_mol(expandSmiles(doc, id, oneBondSmiles(doc, doc.atoms.get(id)!)!)).get_molblock();
    expect(before).toContain(canon('[O-][O]'));
    doc.edit('Expand Label', () => { expandWithMolblock(doc, id, mb); });
    expect(engine(doc)).toBe(before);
    expect(labelTip('O2', [0], undefined, undefined, -1)?.formula).toBe('O2−');
  });
});
