// @vitest-environment jsdom
//
// An acyl group's label with two bonds, COPh or PhCO: its carbon has no bond left for its C=O, so it is marked, not saved as an ether.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { inPlaceSmiles } from '../src/chem/expand';
import { toMolfile } from '../src/chem/molfile';
import { atomWarnings } from '../src/chem/warnings';
import { Doc } from '../src/model';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const canonical = (text: string): string => { const m = RDKit.get_mol(text); if (!m) return 'refused'; try { return m.get_smiles(); } finally { m.delete(); } };
/** A label with methyls on it. */
function drawn(label: string, bonds: number, charge = 0, metal?: 1 | 2): { doc: Doc; id: number } {
  const doc = new Doc();
  const at = [[-20, 0], [20, 0], [0, 20]];
  const id = doc.edit('Draw', () => {
    const l = doc.addAtom(0, 0, 6, { label, charge }).id;
    for (let k = 0; k < bonds; k++) doc.addBond(doc.addAtom(at[k][0], at[k][1], 6).id, l);
    if (metal) doc.addBond(doc.addAtom(0, -20, 46).id, l).order = metal;
    return l;
  });
  return { doc, id };
}
const warned = ({ doc, id }: { doc: Doc; id: number }): string => atomWarnings(doc, doc.atoms.get(id)!).join(' ');
const saved = ({ doc }: { doc: Doc }): string => canonical(toMolfile(doc, doc.atoms.keys()).molblock);

describe('an acyl label with more bonds than it has', () => {
  it.each(['COPh', 'PhCO', 'C6H5CO', 'C6D5CO', 'COCH3', 'COEt', 'tBuCO', 'COCF3', 'COCl', 'CON', 'CSPh', 'CSNH2'])('%s with two bonds is marked', (label) => {
    expect(warned(drawn(label, 2))).toContain('has 5 bonds');
    // no source needed: an acyl or thioacyl carbon with two more bonds has five, which is no structure
    expect(saved(drawn(label, 2))).toBe('refused');
  });
  it('CON with three bonds is an amide with too many on its carbon, not C(ON)', () => {
    expect(warned(drawn('CON', 3))).toContain('has 6 bonds');
  });
  it('it is marked with a charge beside it, and with a metal on it too', () => {
    for (const charge of [1, -1]) expect(warned(drawn('COPh', 2, charge)), String(charge)).toContain('has 5 bonds');
    expect(warned(drawn('COPh', 2, 0, 1))).toContain('has 5 bonds');
    expect(warned(drawn('COPh', 0, 0, 2))).toContain('has 5 bonds');
    expect(warned(drawn('CO', 0, 0, 2))).toBe('');
    expect(warned(drawn('COPh', 0, 0, 1))).toBe('');
  });
  it('one on a double and a single bond is still drawn out as the ether', () => {
    const doc = new Doc();
    const id = doc.edit('Draw', () => {
      const l = doc.addAtom(0, 0, 6, { label: 'COPh' }).id;
      doc.addBond(doc.addAtom(-20, 0, 6).id, l).order = 2;
      doc.addBond(doc.addAtom(20, 0, 6).id, l);
      return l;
    });
    // no source needed: 2-phenoxypropene, and the methyl phenyl ether the label is drawn from
    expect(saved({ doc })).toBe(canonical('C=C(C)Oc1ccccc1'));
    expect(canonical(inPlaceSmiles(doc, doc.atoms.get(id)!) ?? '')).toBe(canonical('COc1ccccc1'));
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
