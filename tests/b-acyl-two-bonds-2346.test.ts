// @vitest-environment jsdom
//
// An acyl group's label with two bonds, COPh or PhCO: its carbon has no bond left for its C=O, so it is marked, not saved as an ether.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label with methyls on it. */
function drawn(label: string, bonds: number): { doc: Doc; id: number } {
  const doc = new Doc();
  const at = [[-20, 0], [20, 0], [0, 20]];
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label }).id;
    for (let k = 0; k < bonds; k++) doc.addBond(doc.addAtom(at[k][0], at[k][1], 6).id, l);
    return l;
  });
  return { doc, id };
}
const warned = ({ doc, id }: { doc: Doc; id: number }): string => atomWarnings(doc, doc.atoms.get(id)!).join(' ');
const saved = ({ doc }: { doc: Doc }): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);

describe('an acyl label with more bonds than it has', () => {
  it.each(['COPh', 'PhCO', 'C6H5CO', 'C6D5CO', 'COCH3', 'COEt', 'tBuCO', 'COCF3', 'COCl', 'CON'])('%s with two bonds is marked', (label) => {
    expect(warned(drawn(label, 2))).toContain('has 5 bonds');
    // no source needed: an acyl carbon with two more bonds has five, which is no structure
    expect(saved(drawn(label, 2))).toBe('refused');
  });
  it('CON with three bonds is an amide with too many on its carbon, not C(ON)', () => {
    expect(warned(drawn('CON', 3))).toContain('has 6 bonds');
  });
  // no source needed: acetophenone, N-methylacetamide, methyl acetate, butanone, 2-methoxypropane, propan-2-ol and tert-butyl phenyl ether
  it.each([
    ['COPh', 1, 'CC(=O)c1ccccc1'], ['CONH', 2, 'CNC(C)=O'], ['CO2', 2, 'COC(C)=O'], ['COCH2', 2, 'CCC(C)=O'], ['C(OMe)', 2, 'COC(C)C'],
    ['COH', 2, 'CC(C)O'], ['C(OPh)', 3, 'CC(C)(C)Oc1ccccc1'], ['COPh', 3, 'CC(C)(C)Oc1ccccc1'],
  ] as const)('%s with %d still reads as it did', (label, bonds, smiles) => {
    expect(saved(drawn(label, bonds))).toBe(canonical(smiles));
    expect(warned(drawn(label, bonds))).toBe('');
  });
});
