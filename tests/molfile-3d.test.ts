// A molfile whose stereochemistry is given only by 3-D coordinates (#329): the app lays it out flat
// with the configuration kept, as the command line does (#170), for a molfile and each SD record.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { is3D, flatten3D, flattenFile, type FlattenEngine } from '../src/io/molfile-3d';
import { respond } from '../src/worker/chem-respond';
import { readScene, sceneToDoc, molfileToSave } from '../src/io/chem-formats';
import { Doc } from '../src/model';

function molfile(title: string, atoms: [number, number, number, string][], bonds: [number, number, number][], extra: string[] = []): string {
  const f = (v: number) => v.toFixed(4).padStart(10);
  return [title, '  test', '',
    `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([x, y, z, s]) => `${f(x)}${f(y)}${f(z)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, o]) => `${String(a).padStart(3)}${String(b).padStart(3)}${String(o).padStart(3)}  0`),
    ...extra, 'M  END', ''].join('\n');
}

// Bromochlorofluoromethane at the corners of a tetrahedron, no wedges: which enantiomer it is lies
// only in the sign of z (the mirror image has z reversed).
const tetra = (z: number) => molfile('CHFClBr', [[0, 0, 0, 'C'], [0.9, 0.9, 0.9 * z, 'Br'], [-0.9, -0.9, 0.9 * z, 'Cl'], [0.9, -0.9, -0.9 * z, 'F'], [-0.9, 0.9, -0.9 * z, 'H']], [[1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 5, 1]]);
const flat = molfile('methanol', [[0, 0, 0, 'C'], [1.3, 0, 0, 'O']], [[1, 2, 1]]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
let engine: FlattenEngine;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  // the app's chemistry worker, answered here directly
  engine = {
    molToSmiles: async (molblock) => (respond(RDKit, { type: 'molToSmiles', id: 1, molblock }) as { smiles: string | null }).smiles,
    smilesToMol: async (smiles) => (respond(RDKit, { type: 'smilesToMol', id: 1, smiles }) as { molblock: string | null }).molblock,
  };
}, 30000);

/** The SMILES of a drawing read from a molfile the way the app opens one (stereo from wedges and 2-D). */
const drawnSmiles = (mol: string, fromFile: boolean) => {
  const doc = sceneToDoc(readScene('mol', mol)!, new Doc().style, null, { fromFile }).doc;
  const m = RDKit.get_mol(molblockOf(doc));
  try { return m.get_smiles() as string; } finally { m.delete(); }
};
const molblockOf = (doc: Doc) => molfileToSave(doc, [...doc.atoms.keys()]).molblock;

describe('3-D molfiles', () => {
  it('tells a 3-D molfile from a flat one', () => {
    expect(is3D(tetra(1))).toBe(true);
    expect(is3D(flat)).toBe(false);
  });

  it('keeps the configuration the geometry gives, and the mirror image is the other one', async () => {
    const out: string[] = [];
    for (const z of [1, -1]) {
      const r = await flatten3D(tetra(z), engine);
      expect(r.flattened).toBe(true);
      const s = drawnSmiles(r.molblock, false);
      expect(s).toMatch(/@/);
      out.push(s);
    }
    // (@ and @@ are the two senses of a center: the same atoms, opposite)
    expect(out[0].replace(/@@?/, '@')).toBe(out[1].replace(/@@?/, '@'));
    expect(out[0]).not.toBe(out[1]);
    // without the step the drawing has no configuration at all (the bug)
    expect(drawnSmiles(tetra(1), true)).not.toMatch(/@/);
  });

  it('leaves a flat molfile, and one with labels a SMILES can\'t carry, as they are', async () => {
    expect(await flatten3D(flat, engine)).toEqual({ molblock: flat, flattened: false });
    const sup = tetra(1).replace('M  END', 'M  STY  1   1 SUP\nM  SAL   1  1   2\nM  SMT   1 Br\nM  END');
    expect((await flatten3D(sup, engine)).flattened).toBe(false);
  });

  it('flattens each 3-D record of an SD file and keeps its data fields', async () => {
    const sd = tetra(1) + '>  <ID>\nA-1\n\n$$$$\n' + flat + '>  <ID>\nA-2\n\n$$$$\n';
    const r = await flattenFile(sd, 'sdf', (m) => flatten3D(m, engine));
    // the flat record is unchanged, so not every structure is the engine's
    expect(r.flattened).toBe(false);
    const recs = r.text.split(/^\$\$\$\$\s*$/m).filter((x) => x.trim());
    expect(recs).toHaveLength(2);
    expect(recs[0]).toContain('>  <ID>\nA-1');
    expect(is3D(recs[0])).toBe(false);
    expect(recs[1]).toContain('>  <ID>\nA-2');
    expect(recs[1].trimStart()).toBe((flat + '>  <ID>\nA-2\n\n').trimStart());
  });

  it('flattens a single molfile through the same path', async () => {
    const r = await flattenFile(tetra(-1), 'mol', (m) => flatten3D(m, engine));
    expect(r.flattened).toBe(true);
    expect(drawnSmiles(r.text, false)).toMatch(/@/);
  });
});
