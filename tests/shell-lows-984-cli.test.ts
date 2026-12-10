// Batch 984: the command line's structure facts for a structure with a wildcard atom (*), which
// stands for any atom, so it has no one molecular weight or exact mass (as the app's Analysis panel
// gives none). Ethane, C2H6, MW 30.07: PubChem CID 6324 (computed properties).
import { describe, expect, it } from 'vitest';
import { drawingOfMany, structures, smilesLines } from '../src/cli/ops';

describe('the command line ▸ a structure with a wildcard atom', () => {
  it('gives its formula with no masses, and says why', async () => {
    const d = await drawingOfMany([{ text: '*CC' }]);
    const [s] = await structures(d.doc);
    expect(s.mw).toBeNull();
    expect(s.exactMass).toBeNull();
    expect(s.note).toMatch(/wildcard atom/);
    // (the SMILES export has nothing to say about masses)
    const lines = await smilesLines([{ ...d, name: 'x' } as never]);
    expect(lines.notes.join(' ')).not.toMatch(/wildcard/);
  }, 30000);

  it('still gives the masses of a structure without one', async () => {
    const d = await drawingOfMany([{ text: 'CC' }]);
    const [s] = await structures(d.doc);
    expect(s.mw).toBeCloseTo(30.07, 2);
    expect(s.note).toBeUndefined();
  }, 30000);
});
