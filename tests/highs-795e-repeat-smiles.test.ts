// @vitest-environment jsdom
//
// Every SMILES made of a drawing (Copy as SMILES, a SMILES list, the reaction SMILES on the
// clipboard), a spreadsheet structure cell's formula, weight and SMILES, and a structure taken into
// an SI project from a file draw numbered repeat groups out first, as the Analysis panel does: a
// SMILES or a formula can't hold brackets, so CH3–[CH2CH2]3–CH3 is n-octane there, never the n-butane
// its drawn atoms alone are. A group too large to draw out gives no SMILES or formula, with a reason.
//
// Sources: n-octane, SMILES CCCCCCCC (PubChem CID 356); n-butane, SMILES CCCC (PubChem CID 7843).

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { bracketsAround } from '../src/objects';
import { REPEAT_ATOM_CAP } from '../src/chem/polymer';
import { smilesMolfile } from '../src/chem/molfile';
import { structureMolfile } from '../src/sheet/structure-doc';
import { writeCdxml } from '../src/io/cdxml-write';
import { cdxmlMolfile, loadCdxmlReader } from '../src/si/ms-read';
import { ACS_1996 } from '../src/style';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); await loadCdxmlReader(); }, 30000);
const smilesOfMol = (mb: string) => { const m = RDKit.get_mol(mb); try { return m.get_smiles() as string; } finally { m.delete(); } };

/** CH3–[CH2–CH2]–CH3 with brackets round the middle two carbons, labelled `label`. */
function butane(label: string): Doc {
  const doc = new Doc();
  doc.edit('d', () => {
    const a = [0, 1, 2, 3].map((i) => doc.addAtom(312 + i * 12.47, i % 2 ? 92.8 : 100));
    for (let i = 0; i < 3; i++) doc.addBond(a[i].id, a[i + 1].id, 1);
    const [l, r] = bracketsAround({ x1: 318, y1: 84, x2: 343, y2: 108 }, 'square');
    doc.addShape(l);
    doc.addShape({ ...r, repeat: label });
  });
  return doc;
}

describe('SMILES and spreadsheet structures draw numbered repeat groups out', () => {
  it('Copy as SMILES and every SMILES export: CH3-[CH2CH2]3-CH3 is n-octane', () => {
    const doc = butane('3');
    // n-octane: PubChem CID 356
    expect(smilesOfMol(smilesMolfile(doc, doc.atoms.keys()).molblock)).toBe('CCCCCCCC');
    // (the drawing is not changed)
    expect(doc.atoms.size).toBe(4);
  });

  it('a spreadsheet structure cell is weighed and given SMILES as n-octane', () => {
    const m = structureMolfile(butane('3').contents(), ACS_1996);
    // n-octane: PubChem CID 356
    expect(smilesOfMol(m.molblock!)).toBe('CCCCCCCC');
  });

  it('a structure taken into an SI project from a CDXML drawing is n-octane', () => {
    const mb = cdxmlMolfile(writeCdxml(butane('3'), { name: 'Test.cdxml' }));
    // n-octane: PubChem CID 356
    expect(smilesOfMol(mb!)).toBe('CCCCCCCC');
  });

  it('a group too large to draw out gives no SMILES or cell answer, with a reason; a count of 1 is the unit', () => {
    const big = butane(String(REPEAT_ATOM_CAP));
    expect(smilesMolfile(big, big.atoms.keys()).repeatLeft).toBe(true);
    const cell = structureMolfile(big.contents(), ACS_1996);
    expect(cell.molblock).toBeNull();
    expect(cell.problem).toMatch(/too large to draw out/);
    // n-butane, PubChem CID 7843
    const one = butane('1');
    expect(smilesOfMol(smilesMolfile(one, one.atoms.keys()).molblock)).toBe('CCCC');
    expect(smilesMolfile(one, one.atoms.keys()).repeatLeft).toBeUndefined();
  });
});
