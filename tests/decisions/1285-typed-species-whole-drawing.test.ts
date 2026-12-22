// Decision (follow-up of #1285, the maintainer 2026-12-20): every whole-drawing path (Save As MOL,
// Export Molfile with nothing selected, Batch Convert, Office alt text, an SI compound, a
// spreadsheet cell or a document figure) counts the typed ions, balanced or grouped: a typed
// species (a text box read as chemistry) counts when set to Chemical by hand (always), when it is
// an ion grouped with a structure (Format > Group), or an ion that balances the drawn charge,
// nearest first. (Changed by the maintainer 2026-12-22: an ion is written once, as drawn, and never
// repeated to balance the charge: Mg2+ drawn with one Cl- is saved so, and the charge left over is
// flagged with a warning; tests/decisions/1609-ions-as-drawn.test.ts.) Typed neutral text (DMAP), beside a structure or grouped with it, does not count; a
// canvas selection still counts what was selected.
// Pyridinium: PubChem CID 4282 (pyridinium chloride).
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
  it('leaves out typed neutral text beside or grouped with a structure, unless set to Chemical', () => {
    const doc = drawn('CCO');
    typed(doc, 'DMAP');
    expect(drawingSpecies(doc)).toEqual([]);
    const forced = drawn('CCO');
    typed(forced, 'DMAP', { chem: true });
    expect(drawingSpecies(forced).map((s) => s.text)).toEqual(['DMAP']);
    const grouped = drawn('CCO');
    grouped.bulk(() => { for (const a of grouped.atoms.values()) grouped.updateAtom(a.id, { grp: 3 }); });
    typed(grouped, 'DMAP', { grp: 3 });
    expect(drawingSpecies(grouped)).toEqual([]);
  });
  it('counts a typed ion that balances the drawn charge, or grouped with it, written once', () => {
    const salt = drawn('c1cc[nH+]cc1');
    typed(salt, 'Cl-');
    expect(drawingSpecies(salt).map((s) => s.text)).toEqual(['Cl']);
    const grouped = drawn('c1cc[nH+]cc1');
    grouped.bulk(() => { for (const a of grouped.atoms.values()) grouped.updateAtom(a.id, { grp: 3 }); });
    typed(grouped, 'Cl-', { grp: 3 });
    expect(drawingSpecies(grouped).map((s) => s.text)).toEqual(['Cl']);
    const mg = drawn('[Mg+2]');
    typed(mg, 'Cl-');
    expect(drawingSpecies(mg).map((s) => s.text)).toEqual(['Cl']);
  });
});
