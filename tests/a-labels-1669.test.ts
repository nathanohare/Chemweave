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
const all = (smiles: string) => {
  const s = canon(smiles);
  return { engine: s, file: s, reopened: s, cdxml: s, expanded: s, warnings: [] };
};

describe('a phosphate label with its 2− beside it', () => {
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
    expect(paths('OPO3H', -1)).toEqual(all('COP(=O)(O)[O-]'));
    expect(paths('SO3', -1)).toEqual(all('CS(=O)(=O)[O-]'));
    expect(paths('CO2', -1)).toEqual(all('CC(=O)[O-]'));
  });
});

describe('a − typed after a halogen', () => {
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
