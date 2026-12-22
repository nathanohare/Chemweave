// @vitest-environment jsdom
// A hydride label on a main-group metal with PPh3 labels, saved to a file: the chemistry engine
// (RDKit) has a highest valence for a few of these metals and refuses a file that passes it.
import { describe, expect, it } from 'vitest';
import initRDKit from '@rdkit/rdkit';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { formulaFromJson } from '../src/chem/formula';
import { readScene, sceneToDoc } from '../src/io/chem-formats';

const RDKit = await initRDKit();

describe('a file of a main-group hydride with PPh3 labels', () => {
  const drawn = (z: number, label: string, donors: number): Doc => {
    const doc = new Doc();
    doc.edit('d', () => {
      const m = doc.addAtom(0, 0, z, { label });
      for (let k = 0; k < donors; k++) doc.addBond(m.id, doc.addAtom(k ? -20 : 20, 0, 15, { label: 'PPh3' }).id);
    });
    return doc;
  };
  const file = (doc: Doc) => toMolfile(doc, [...doc.atoms.keys()], '', { files: true }).molblock;
  const formula = (mb: string): string | null => { const m = RDKit.get_mol(mb); if (!m) return null; try { return formulaFromJson(m.get_json()).formula; } finally { m.delete(); } };

  // (these were files RDKit refused; a hydrogen it can't hold beside the coordination bond may be missing there)
  it.each([[4, 'BeH2', 1], [4, 'BeH2', 2], [13, 'AlH3', 1], [13, 'AlH3', 2], [31, 'GaH3', 1], [49, 'InH3', 1], [55, 'CsH', 1], [82, 'PbH4', 1]] as const)('is one RDKit reads: element %i, %s with %i', (z, label, n) => {
    expect(formula(file(drawn(z, label, n)))?.startsWith(`C${18 * n}H`)).toBe(true);
  });
  // PPh3 is C18H15P (PubChem CID 11776); each formula is that many of it with the label's own atoms
  it.each([
    [3, 'LiH', 1, 'C18H16LiP'], [12, 'MgH2', 2, 'C36H32MgP2'], [13, 'AlH', 1, 'C18H16AlP'], [13, 'AlH2', 1, 'C18H17AlP'],
    [31, 'GaH', 2, 'C36H31GaP2'], [82, 'PbH2', 1, 'C18H17PPb'], [83, 'BiH3', 1, 'C18H18BiP'], [30, 'ZnH2', 2, 'C36H32P2Zn'],
  ] as const)('has the hydrogens of the label where RDKit can hold them: element %i, %s with %i', (z, label, n, want) => {
    const mb = file(drawn(z, label, n));
    expect(formula(mb)).toBe(want);
    // (and this program reads the label back)
    const back = sceneToDoc(readScene('mol', mb)!, new Doc().style).doc;
    expect([...back.atoms.values()].map((a) => a.label).sort()).toEqual([label, ...Array(n).fill('PPh3')].sort());
  });
});
