// A molfile whose stereochemistry is given only by 3-D coordinates (#329): the app lays it out flat
// with the configuration kept, as the command line does (#170), on opening a molfile, for each
// record of an SD file opened as a sheet, and in Batch Convert.

import { describe, it, expect, beforeAll } from 'vitest';
import { createRequire } from 'node:module';
import { is3D, flatten3D, flattenFile, sdRecords, type FlattenEngine } from '../src/io/molfile-3d';
import { respond } from '../src/worker/chem-respond';
import { readScene, sceneToDoc, molfileToSave } from '../src/io/chem-formats';
import { readSheetFile } from '../src/io/sheet-files';
import { readBatchFile } from '../src/io/batch-convert';
import { Doc } from '../src/model';

function molfile(title: string, atoms: [number, number, number, string][], bonds: [number, number, number][], o: { dim?: string; extra?: string[] } = {}): string {
  const f = (v: number) => v.toFixed(4).padStart(10);
  // (header line 2: the dimensional code at columns 21-22)
  return [title, '  test'.padEnd(20) + (o.dim ?? '2D'), '',
    `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([x, y, z, s]) => `${f(x)}${f(y)}${f(z)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, ord]) => `${String(a).padStart(3)}${String(b).padStart(3)}${String(ord).padStart(3)}  0`),
    ...(o.extra ?? []), 'M  END', ''].join('\n');
}

// (S)-alanine (L-alanine) with its centre at the origin and its H pointing away (-z): seen from +z,
// N → COOH → CH3 runs counterclockwise, which is S (CIP). z reversed gives (R)-alanine.
const alanine = (z: number) => molfile('alanine', [
  [0, 0, 0, 'C'], [0, 0, -1.09 * z, 'H'], [0, 1.45, 0.5 * z, 'N'],
  [-1.3, -0.75, 0.5 * z, 'C'], [-2.5, -0.3, 0.6 * z, 'O'], [-1.2, -2.0, 0.4 * z, 'O'],
  [1.3, -0.75, 0.5 * z, 'C'],
], [[1, 2, 1], [1, 3, 1], [1, 4, 1], [4, 5, 2], [4, 6, 1], [1, 7, 1]]);
// (E)- and (Z)-2-butene on a plane tilted out of the page
const butene = (trans: boolean) => {
  const t = (x: number, y: number): [number, number, number] => [x, y * 0.8, y * 0.6];
  return molfile('2-butene', [[...t(0, 0), 'C'], [...t(1.34, 0), 'C'], [...t(-0.75, 1.2), 'C'], [...t(2.09, trans ? -1.2 : 1.2), 'C']], [[1, 2, 2], [1, 3, 1], [2, 4, 1]]);
};
const flat = molfile('methanol', [[0, 0, 0, 'C'], [1.3, 0, 0, 'O']], [[1, 2, 1]]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
let engine: FlattenEngine;
const canon = (smi: string) => { const m = RDKit.get_mol(smi); try { return m.get_smiles() as string; } finally { m.delete(); } };
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  // the app's chemistry worker, answered here directly
  engine = { flatten3D: async (molblock) => (respond(RDKit, { type: 'flatten3D', id: 1, molblock }) as { molblock: string | null }).molblock };
}, 30000);

/** The SMILES of a drawing read from a molfile the way the app opens one (stereo from its wedges and 2-D layout). */
const drawnSmiles = (mol: string) => {
  const doc = sceneToDoc(readScene('mol', mol)!, new Doc().style, null, { fromFile: true }).doc;
  // (twice: the molfile's explicit H atoms are kept in its SMILES, and reading that SMILES drops them)
  return canon(canon(molfileToSave(doc, [...doc.atoms.keys()]).molblock));
};

describe('telling a 3-D molfile', () => {
  it('by its spread in z, or a header that says 3D', () => {
    expect(is3D(alanine(1))).toBe(true);
    expect(is3D(flat)).toBe(false);
    const tilted = molfile('x', [[0, 0, 0, 'C'], [1.3, 0, 0.2, 'O']], [[1, 2, 1]]);
    expect(is3D(tilted)).toBe(false);
    expect(is3D(molfile('x', [[0, 0, 0, 'C'], [1.3, 0, 0.2, 'O']], [[1, 2, 1]], { dim: '3D' }))).toBe(true);
  });
  it('leaves a 2-D drawing with wedges and a little noise in z as drawn', () => {
    const wedged = molfile('x', [[0, 0, 0, 'C'], [1.3, 0, 0.6, 'Br'], [-0.6, 1.1, 0, 'Cl'], [-0.6, -1.1, 0, 'F']], [[1, 2, 1], [1, 3, 1], [1, 4, 1]]).replace(/^( {2}1 {2}2 {2}1) {2}0/m, '$1  1');
    expect(is3D(wedged)).toBe(false);
  });
  it('keeps wedges even when the header says 3D, unless the atoms spread a bond or more', () => {
    const wedged = molfile('x', [[0, 0, 0, 'C'], [1.3, 0, 0.6, 'Br'], [-0.6, 1.1, 0, 'Cl'], [-0.6, -1.1, 0, 'F']], [[1, 2, 1], [1, 3, 1], [1, 4, 1]], { dim: '3D' }).replace(/^( {2}1 {2}2 {2}1) {2}0/m, '$1  1');
    expect(is3D(wedged)).toBe(false);
  });
  it('takes a stereocentre drawn without its hydrogen, whose neighbours spread about a third of a bond', () => {
    // ideal tetrahedral C(CH3)(OH)F with the H left out: the three neighbours span 0.48 in z
    const c = molfile('x', [[0, 0, 0, 'C'], [1.45, 0, 0.48, 'C'], [-0.72, 1.25, 0.48, 'O'], [-0.72, -1.25, 0.48, 'F']], [[1, 2, 1], [1, 3, 1], [1, 4, 1]]);
    expect(is3D(c)).toBe(true);
  });
  it('reads a V3000 molfile\'s z', () => {
    const v3 = (z: number) => ['', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 1 0 0 0', 'M  V30 BEGIN ATOM',
      `M  V30 1 C 0 0 0 0`, `M  V30 2 O 1.3 0 ${z} 0`, 'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 1 2', 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END', ''].join('\n');
    expect(is3D(v3(0.9))).toBe(true);
    expect(is3D(v3(0))).toBe(false);
  });
});

describe('laying a 3-D structure out flat', () => {
  it('keeps the configuration: (S)-alanine is L-alanine, and its mirror image is D', async () => {
    // L-alanine: PubChem CID 5950, isomeric SMILES C[C@@H](C(=O)O)N; D-alanine: CID 71080, C[C@H](C(=O)O)N
    const l = await flatten3D(alanine(1), engine), d = await flatten3D(alanine(-1), engine);
    expect(l.flattened && d.flattened).toBe(true);
    expect(drawnSmiles(l.molblock)).toBe(canon('C[C@@H](C(=O)O)N'));
    expect(drawnSmiles(d.molblock)).toBe(canon('C[C@H](C(=O)O)N'));
    // without the step the drawing has no configuration at all (the bug)
    expect(drawnSmiles(alanine(1))).toBe(canon('CC(N)C(=O)O'));
  });
  it('keeps E and Z', async () => {
    expect(drawnSmiles((await flatten3D(butene(true), engine)).molblock)).toBe(canon('C/C=C/C'));
    expect(drawnSmiles((await flatten3D(butene(false), engine)).molblock)).toBe(canon('C/C=C\\C'));
  });
  it('keeps the title, sets the chiral flag (a geometry is one enantiomer) and leaves out the hydrogens', async () => {
    const r = (await flatten3D(alanine(1), engine)).molblock.split('\n');
    expect(r[0]).toBe('alanine');
    expect(r[3].slice(12, 15)).toBe('  1');
    // alanine's six heavy atoms: the file's H on the centre is drawn implied
    expect(Number(r[3].slice(0, 3))).toBe(6);
  });
  it('leaves a flat molfile as it is, and one with S-groups (saying so)', async () => {
    expect(await flatten3D(flat, engine)).toEqual({ molblock: flat, flattened: false, failed: false });
    const sup = alanine(1).replace('M  END', 'M  STY  1   1 SUP\nM  SAL   1  1   3\nM  SMT   1 NH2\nM  END');
    expect(await flatten3D(sup, engine)).toMatchObject({ flattened: false, failed: true });
  });
});

describe('SD files', () => {
  const sd = alanine(1) + '>  <ID>\nA-1\n\n$$$$\n' + flat + '>  <ID>\nA-2\n\n$$$$\n' + molfile('M  END in a title', [[0, 0, 0, 'C'], [1.3, 0, 0, 'O']], [[1, 2, 1]]) + '$$$$\n';
  it('splits records, flattens the 3-D ones and keeps every data field', async () => {
    expect(sdRecords(sd)).toHaveLength(3);
    const r = await flattenFile(sd, 'sdf', (m) => flatten3D(m, engine));
    expect(r).toMatchObject({ flattened: 1, failed: 0 });
    const recs = sdRecords(r.text);
    expect(recs).toHaveLength(3);
    expect(recs[0]).toContain('>  <ID>\nA-1');
    expect(is3D(recs[0])).toBe(false);
    expect(recs[1]).toBe(flat + '>  <ID>\nA-2\n\n$$$$\n');
    expect(recs[2]).toContain('M  END in a title');
  });
  it('opened as a sheet: the 3-D record is drawn with its configuration, and kept as the file had it', async () => {
    const deps = { settled: async () => {}, flattenMolfile: (m: string) => flatten3D(m, engine) } as unknown as Parameters<typeof readSheetFile>[2];
    const { book } = await readSheetFile(new TextEncoder().encode(sd), 'set.sdf', deps);
    const cell = book.sheets[0].cell(1, 0)!.structure!;
    expect(cell.contents.bonds.some((b) => b.display === 'wedge' || b.display === 'hashWedge')).toBe(true);
    expect(cell.source?.molblock.trim()).toBe(alanine(1).trim());
  });
  it('in Batch Convert, a 3-D molfile and SD record come out with their configuration', async () => {
    const deps = { style: new Doc().style, smilesToMol: async () => null, molToSmiles: async () => null, flatten3D: engine.flatten3D };
    for (const [file, text] of [['l.mol', alanine(1)], ['l.sdf', alanine(1) + '$$$$\n']]) {
      const { items } = await readBatchFile(file, new TextEncoder().encode(text), deps);
      const doc = items[0].doc;
      expect(canon(canon(molfileToSave(doc, [...doc.atoms.keys()]).molblock))).toBe(canon('C[C@@H](C(=O)O)N'));
    }
  });
});
