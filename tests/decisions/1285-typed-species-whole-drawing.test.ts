// Decision (follow-up of #1285, the maintainer 2026-12-20): every whole-drawing path (Copy as
// SMILES and Copy as Molfile Text with nothing selected, Save As MOL, Batch Convert, Office alt
// text, an SI compound, a spreadsheet cell) counts a typed species (a text box read as chemistry)
// by one rule: set to Chemical by hand (always), grouped with a structure (Format > Group), or an
// ion that balances the drawn charge, nearest first (a 2:1 salt drawn with one of each ion is
// balanced). A typed neutral reagent beside a structure (DMAP) does not count; a canvas selection
// still counts what was selected.
// Pyridinium: PubChem CID 4282 (pyridinium chloride); sulfate SO4 2-, as IUPAC names it.
import { describe, expect, it, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../../src/model';
import { addMolfile, drawingSpecies } from '../../src/io/chem-formats';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 60000);
const drawn = (smi: string) => {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  const doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  return doc;
};
const typed = (doc: Doc, text: string, more: { chem?: boolean; grp?: number } = {}) => {
  const a = [...doc.atoms.values()][0];
  doc.bulk(() => doc.addCaption({ x: a.x + 80, y: a.y, runs: [{ text }], justify: 'left', ...more }));
};

describe('decision: one rule for the typed species a whole drawing counts', () => {
  it('leaves out a typed neutral reagent beside a structure, unless grouped or set to Chemical', () => {
    const doc = drawn('CCO');
    typed(doc, 'DMAP');
    expect(drawingSpecies(doc)).toEqual([]);
    const forced = drawn('CCO');
    typed(forced, 'DMAP', { chem: true });
    expect(drawingSpecies(forced).map((s) => s.text)).toEqual(['DMAP']);
    const grouped = drawn('CCO');
    grouped.bulk(() => { for (const a of grouped.atoms.values()) grouped.updateAtom(a.id, { grp: 3 }); });
    typed(grouped, 'DMAP', { grp: 3 });
    expect(drawingSpecies(grouped).map((s) => s.text)).toEqual(['DMAP']);
  });
  it('counts a typed ion that balances the drawn charge, a 2:1 salt drawn once too', () => {
    const salt = drawn('c1cc[nH+]cc1');
    typed(salt, 'SO4 2-');
    expect(drawingSpecies(salt)).toHaveLength(1);
  });
});
