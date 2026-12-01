// @vitest-environment jsdom
//
// Outside review, batch C: Make Editable (Document mode) reads the picture as it is stored, but
// the page may show it turned or flipped (Arrange > Rotate and Flip). The structure made must be
// the one on the page: turned the same way, and, for a picture shown mirrored, the mirror image
// that is seen there (a flipped picture of L-alanine shows D-alanine). L-alanine is PubChem CID
// 5950 and D-alanine PubChem CID 71080 (isomeric SMILES as PubChem lists them).

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { toMolfile } from '../src/chem/molfile';
import { madeFrom, type Reading } from '../src/ui/doc-make-editable';
import type { DocObject } from '../src/document/document';
import { ACS_1996 } from '../src/style';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

const L_ALANINE = 'C[C@@H](C(=O)O)N';
const D_ALANINE = 'C[C@H](C(=O)O)N';
const canonical = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles(); } finally { m.delete(); } };
type Picture = Extract<DocObject, { kind: 'picture' }>;

/** A reading of a picture of L-alanine (as the AI model gives one: a molfile), on a blank picture. */
function reading(): Reading {
  const m = RDKit.get_mol(L_ALANINE);
  m.set_new_coords(true);
  const molblock = m.get_molblock();
  m.delete();
  const p = { width: 200, height: 200, data: new Uint8ClampedArray(200 * 200 * 4).fill(255) };
  return { p, ptPerPx: 0.5, parts: [{ molblock }], problems: [] };
}
const picture = (turn: Partial<Picture>): Picture => ({ kind: 'picture', src: 'data:image/png;base64,', w: 100, h: 100, ...turn });
const made = (turn: Partial<Picture>) => {
  const d = madeFrom(picture(turn), reading(), 'default', ACS_1996).drawing;
  if (d.kind !== 'drawing') throw new Error('not a drawing');
  const doc = new Doc();
  doc.restoreContents(d.contents);
  const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock);
  try { return { smiles: m.get_smiles() as string, doc }; } finally { m.delete(); }
};
const nitrogen = (doc: Doc) => [...doc.atoms.values()].find((a) => a.z === 7)!;

describe('Make Editable takes the picture as the page shows it', () => {
  it('as stored: L-alanine', () => {
    expect(made({}).smiles).toBe(canonical(L_ALANINE));
  });
  it('flipped across: the mirror image shown on the page (D-alanine)', () => {
    expect(made({ flipH: true }).smiles).toBe(canonical(D_ALANINE));
  });
  it('flipped up and down: the mirror image shown on the page (D-alanine)', () => {
    expect(made({ flipV: true }).smiles).toBe(canonical(D_ALANINE));
  });
  it('flipped both ways (a half turn): still L-alanine, turned', () => {
    const plain = made({}), both = made({ flipH: true, flipV: true });
    expect(both.smiles).toBe(canonical(L_ALANINE));
    expect(nitrogen(both.doc).x).not.toBeCloseTo(nitrogen(plain.doc).x, 1);
  });
  it('turned 90° clockwise: L-alanine, its atoms turned with the picture', () => {
    const plain = made({}), turned = made({ rot: 90 });
    expect(turned.smiles).toBe(canonical(L_ALANINE));
    // about the picture's middle, clockwise with y down: (x, y) from the middle goes to (−y, x)
    const ids = [...plain.doc.atoms.keys()];
    const mid = (d: Doc) => { const as = ids.map((id) => d.atoms.get(id)!); return { x: as.reduce((t, a) => t + a.x, 0) / as.length, y: as.reduce((t, a) => t + a.y, 0) / as.length }; };
    const c0 = mid(plain.doc), c1 = mid(turned.doc);
    for (const id of ids) {
      const a = plain.doc.atoms.get(id)!, b = turned.doc.atoms.get(id)!;
      expect(b.x - c1.x).toBeCloseTo(-(a.y - c0.y), 3);
      expect(b.y - c1.y).toBeCloseTo(a.x - c0.x, 3);
    }
  });
});
