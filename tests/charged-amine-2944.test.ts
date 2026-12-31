// @vitest-environment jsdom
// An amine written with its group first and no brackets, the PhNH2 of PtCl3PhNH2−, is an amine or that group and an amide by the complex's charge:
// the structure and the electron count say the same one, wherever the charge is written.
import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { countElectrons, countSummary } from '../src/chem/electrons';
import { smilesMolfile } from '../src/chem/molfile';

let RDKit: { get_mol(s: string): { get_smiles(): string; delete(): void } };
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); });

/** The structure of a label with a charge beside it, and what Electron Count says of it. */
function read(label: string, charge = 0): { smiles: string; count: string } {
  const doc = new Doc(); let id = 0;
  doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6, { label, charge }).id; });
  const m = RDKit.get_mol(smilesMolfile(doc, doc.atoms.keys()).molblock);
  try { return { smiles: m.get_smiles(), count: countElectrons(doc, id).map(countSummary).join(' ') }; } finally { m.delete(); }
}

describe('an amine written with its group first at the end of a charged complex', () => {
  // (aniline complexes of platinum(II) and palladium(II), 16 and 14 electrons with one ligand fewer: an amine gives its pair, L; IUPAC Red Book 2005, IR-7 and IR-9)
  it('is that amine in the structure and in the count, with the charge typed, beside the label, or left by counterions', () => {
    for (const [label, charge, written] of [
      ['PtCl3PhNH2', -1, 'PtCl3(H2NPh)'], ['[PtCl3PhNH2]', -1, '[PtCl3(H2NPh)]'], ['[PtCl3PhNH2]-', 0, '[PtCl3(H2NPh)]-'],
      ['K[PtCl3PhNH2]', 0, 'K[PtCl3(H2NPh)]'], ['[Pd(PPh3)2PhNH2]2+', 0, '[Pd(PPh3)2(H2NPh)]2+'], ['[Pd(PPh3)2PhNH2]', 2, '[Pd(PPh3)2(H2NPh)]'],
      ['Pd(PPh3)2PhNH2', 2, 'Pd(PPh3)2(H2NPh)'], ['[Pd(PPh3)2PhNH2](BF4)2', 0, '[Pd(PPh3)2(H2NPh)](BF4)2'], ['[PtCl(PPh3)2PhNH2]Cl', 0, '[PtCl(PPh3)2(H2NPh)]Cl'],
      ['[Pd(PPh3)2PhNH2][BF4]2', 0, '[Pd(PPh3)2(H2NPh)](BF4)2'], ['[NBu4][PtCl3PhNH2]', 0, '[NBu4][PtCl3(H2NPh)]'], ['PPh4[PtCl3PhNH2]', 0, 'PPh4[PtCl3(H2NPh)]'],
    ] as const) expect(read(label, charge), `${label} ${charge}`).toEqual(read(written, charge));
  });
  it('is a phenyl and an amide where the charge leaves the metal its usual one with both', () => {
    const { smiles, count } = read('[Pd(PPh3)2PhNH2]');
    // (no source needed: the palladium's two bonds as the label has them, a phenyl and an amide)
    expect(smiles).toContain('[NH2][Pd][c]1ccccc1');
    expect(count).toBe(read('Pd(PPh3)2(Ph)(NH2)').count);
  });
});
