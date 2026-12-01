// Stereo given only by 3-D coordinates, through the app's own entry points (#329): an SD file
// opened as a sheet, and Batch Convert. Only modules that existed before the fix are imported, so
// these run (and fail) on the code before it; the engine is the app's chemistry worker, answered
// here directly.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { respond } from '../src/worker/chem-respond';
import { molfileToSave } from '../src/io/chem-formats';
import { readSheetFile } from '../src/io/sheet-files';
import { readBatchFile } from '../src/io/batch-convert';
import { Doc } from '../src/model';

// (S)-alanine (L-alanine) with its centre at the origin and its H pointing away (-z): seen from +z,
// N → COOH → CH3 runs counterclockwise, which is S (CIP). No wedges: the configuration is only in z.
const ALANINE = ['alanine', '  test              3D', '',
  '  7  6  0  0  0  0  0  0  0  0999 V2000',
  ...([[0, 0, 0, 'C'], [0, 0, -1.09, 'H'], [0, 1.45, 0.5, 'N'], [-1.3, -0.75, 0.5, 'C'], [-2.5, -0.3, 0.6, 'O'], [-1.2, -2.0, 0.4, 'O'], [1.3, -0.75, 0.5, 'C']] as [number, number, number, string][])
    .map(([x, y, z, s]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}${z.toFixed(4).padStart(10)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
  '  1  2  1  0', '  1  3  1  0', '  1  4  1  0', '  4  5  2  0', '  4  6  1  0', '  1  7  1  0', 'M  END', ''].join('\n');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
const canon = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles() as string; } finally { m.delete(); } };
// (twice: a molfile's explicit H atoms stay in its SMILES, and reading that SMILES drops them)
const smilesOf = (doc: Doc) => canon(canon(molfileToSave(doc, [...doc.atoms.keys()]).molblock));
const flatten = async (molblock: string) => (respond(RDKit, { type: 'flatten3D', id: 1, molblock } as never) as { molblock?: string | null }).molblock ?? null;
// L-alanine: PubChem CID 5950, isomeric SMILES C[C@@H](C(=O)O)N
const L_ALANINE = () => canon('C[C@@H](C(=O)O)N');

beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
}, 30000);

describe('3-D stereo through the app', () => {
  it('Batch Convert keeps the configuration of a 3-D molfile and SD record', async () => {
    const deps = { style: new Doc().style, smilesToMol: async () => null, molToSmiles: async () => null, flatten3D: flatten };
    for (const [file, text] of [['l.mol', ALANINE], ['l.sdf', ALANINE + '$$$$\n']]) {
      const { items } = await readBatchFile(file, new TextEncoder().encode(text), deps as never);
      expect(smilesOf(items[0].doc)).toBe(L_ALANINE());
    }
  });
  it('an SD file opened as a sheet draws the record with its configuration and keeps the record', async () => {
    const deps = { settled: async () => {}, flattenMolfile: async (m: string) => { const f = await flatten(m); return { molblock: f ?? m, flattened: !!f, failed: !f }; } };
    const { book } = await readSheetFile(new TextEncoder().encode(ALANINE + '$$$$\n'), 'set.sdf', deps as never);
    const cell = book.sheets[0].cell(1, 0)!.structure!;
    expect(cell.contents.bonds.some((b) => b.display === 'wedge' || b.display === 'hashWedge')).toBe(true);
    expect(cell.source?.molblock.trim()).toBe(ALANINE.trim());
  });
});
