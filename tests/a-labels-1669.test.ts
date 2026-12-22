// @vitest-environment jsdom
//
// A 2− beside a phosphate or phosphonate label, and a − typed after a trifluoroborate's or another
// halide's last halogen. Drawings are made up here in code; each structure is compared by the chemistry
// engine (RDKit) with a SMILES written out by hand: phosphate and phosphonate esters as P(=O)(O⁻)2 (IUPAC
// Recommendations 1999, class names of phosphorus compounds, P-67 in the 2013 rules), trifluoroborates
// as R–B⁻F3 (Molander and Ellis, Acc. Chem. Res. 2007, 40, 275).
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { expandSmiles, expandWithMolblock, oneBondSmiles } from '../src/chem/expand';
import { selectedGroup } from '../src/chem/group-smiles';
import { labelTip, labelTipBonds, labelTipJoins } from '../src/chem/label-tip';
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
const plain = (s: string | null) => canon((s ?? '').replace(/\*/g, 'C'));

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

/** What each path makes of it: the engine's molfile, a saved molfile and CDXML opened again, and Expand Label. */
function paths(label: string, charge: number, alone = false) {
  const { doc, lab } = drawn(label, charge, alone), a = doc.atoms.get(lab)!;
  const scene = readScene('mol', writeMolFile(doc).text);
  const at = { engine: engine(doc), file: canon(writeMolFile(doc).text), reopened: engine(sceneToDoc(scene!, doc.style).doc), cdxml: engine(readCdxml(writeCdxml(doc)).doc), warnings: atomWarnings(doc, a) };
  const mb = RDKit.get_mol(expandSmiles(doc, lab, oneBondSmiles(doc, a)!))?.get_molblock();
  if (mb) doc.edit('Expand Label', () => { expandWithMolblock(doc, lab, mb); });
  return { ...at, expanded: mb ? engine(doc) : null };
}
const drawnWarnings = (label: string, charge: number, alone: boolean) => { const { doc, lab } = drawn(label, charge, alone); return atomWarnings(doc, doc.atoms.get(lab)!); };
const all = (smiles: string) => {
  const s = canon(smiles);
  return { engine: s, file: s, reopened: s, cdxml: s, expanded: s, warnings: [] };
};

describe('a phosphate label with its 2− beside it', () => {
  // (phosphate and phosphonate esters: IUPAC 2013 recommendations, P-67)
  it.each([
    ['OPO3', 'COP(=O)([O-])[O-]'], ['PO3', 'CP(=O)([O-])[O-]'], ['CH2OPO3', 'CCOP(=O)([O-])[O-]'],
    ['CH2PO3', 'CCP(=O)([O-])[O-]'], ['AsO3', 'C[As](=O)([O-])[O-]'],
  ])('%s has one charge on each of two oxygens', (label, smiles) => {
    expect(paths(label, -2)).toEqual(all(smiles));
  });
  it('OPO3 alone is hydrogen phosphate', () => {
    expect(paths('OPO3', -2, true)).toEqual(all('OP(=O)([O-])[O-]'));
  });
  it('the label\'s tooltip and a contracted group have the same charges', () => {
    const { doc, lab } = drawn('OPO3', -2), a = doc.atoms.get(lab)!;
    expect(labelTip('OPO3', labelTipBonds(doc, a), undefined, labelTipJoins(doc, a), -2)?.smiles).toMatch(/^\*OP\(=O\)\(\[O-\]\)\[O-\]$/);
    const big = drawn('OPO3', -2);
    big.doc.edit('d', () => { big.doc.addBond([...big.doc.atoms.keys()].find((k) => k !== big.lab)!, big.doc.addAtom(-20, 0, 6).id, 1, 'solid'); });
    const ids = new Set([big.lab, [...big.doc.atoms.keys()].find((k) => k !== big.lab)!]);
    expect(plain(selectedGroup(big.doc, ids)!.smiles)).toMatch(/P\(=O\)\(\[O-\]\)\[O-\]/);
  });
  it('other charges stay where they were: OPO3H −, SO3 − and CO2 −', () => {
    // (monomethyl phosphate, methanesulfonate and acetate by their names; Clayden, as below, ch. 8)
    expect(paths('OPO3H', -1)).toEqual(all('COP(=O)(O)[O-]'));
    expect(paths('SO3', -1)).toEqual(all('CS(=O)(=O)[O-]'));
    expect(paths('CO2', -1)).toEqual(all('CC(=O)[O-]'));
  });
});

// The acid of each group is the one that is ionized: carboxylic, sulfonic, thiol and phosphoric OH or SH (Clayden,
// Organic Chemistry, 2nd ed., ch. 8, acidity); BH3 and AlH3 on a carbon with a − are alkylborohydride and alanate.
describe('a − beside a label whose first atom is full', () => {
  it.each([
    ['CH2CO2', 'CCC(=O)[O-]'], ['CH2CH2CO2', 'CCCC(=O)[O-]'], ['CH2SO3', 'CCS(=O)(=O)[O-]'], ['NHCO2', 'CNC(=O)[O-]'],
    ['NHSO3', 'CNS(=O)(=O)[O-]'], ['CH2SH', 'CC[S-]'], ['CH2CO2H', 'CCC(=O)[O-]'], ['C6H4OH', undefined], ['CH2BH3', 'CC[BH3-]'],
  ] as [string, string | undefined][])('%s has it on the acid, the same in every path, with no red box', (label, smiles) => {
    const got = paths(label, -1);
    expect(got.warnings).toEqual([]);
    if (smiles) expect(got).toEqual(all(smiles));
    else expect(got.engine).toContain('[O-]');
  });
  it('keeps the red box of a label that cannot take it, and gives none to an ion', () => {
    for (const label of ['CH2CH3', 'CMe3']) expect([label, drawnWarnings(label, -1, false)]).not.toEqual([label, []]);
    for (const [label, charge] of [['PO4', -3], ['PF6', -1]] as const) expect([label, drawnWarnings(label, charge, true)]).toEqual([label, []]);
    for (const label of ['OPO2S']) expect([label, drawnWarnings(label, -2, false)]).not.toEqual([label, []]);
  });
  it('a 2− beside two nitro groups is counted, their own charges cancelling', () => {
    const { doc } = drawn('C(NO2)2', -2);
    const m = toMolfile(doc, [...doc.atoms.keys()]).molblock.split('\n').filter((l) => l.startsWith('M  CHG')).flatMap((l) => l.trim().split(/ +/).slice(3).map(Number).filter((_, i) => i % 2));
    expect(m.reduce((a, b) => a + b, 0)).toBe(-2);
  });
});

describe('a − typed after a halogen', () => {
  it('stays off an atom that has no room for another ligand', () => {
    // no source needed: only that no boron, phosphorus or carbon gains a charge
    for (const [label, alone] of [['CH2Cl-', false], ['PO2F2-', true], ['BF3-', true]] as const) {
      const s = engine(drawn(label, 0, alone).doc);
      expect([label, /\[(CH?\d?|PH?|BH?)-\]/.test(s ?? '')]).toEqual([label, false]);
    }
  });
  // no source needed: the groups as their labels write them, four bonds on the boron (Molander and Ellis, as above)
  it.each([
    ['BF3-', 0, 'C[B-](F)(F)F'], ['BF3−', 0, 'C[B-](F)(F)F'], ['F3B-', 0, 'C[B-](F)(F)F'], ['CH2BF3-', 0, 'CC[B-](F)(F)F'],
    ['CH2BF3', -1, 'CC[B-](F)(F)F'], ['BF3', -1, 'C[B-](F)(F)F'], ['BCl3-', 0, 'C[B-](Cl)(Cl)Cl'],
  ])('%s (%i) on a carbon is a trihaloborate', (label, charge, smiles) => {
    expect(paths(label, charge)).toEqual(all(smiles));
  });
  it('alone, BF4−, PF6− and AlCl4− are the ions they were', () => {
    // no source needed: the ions as their names say them
    for (const [label, smiles] of [['BF4-', 'F[B-](F)(F)F'], ['PF6-', 'F[P-](F)(F)(F)(F)F'], ['AlCl4-', '[Cl][Al-]([Cl])([Cl])[Cl]']]) expect([label, engine(drawn(label, 0, true).doc)]).toEqual([label, canon(smiles)]);
  });
});
