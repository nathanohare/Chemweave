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
import { graphOf } from '../src/chem/engine-guard';
import { smilesMolblock } from '../src/chem/smiles-molfile';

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
    // Methanol (PubChem CID 887) embedded in an SD data field (BIOVIA CTfile Formats).
    expect(is3D(v3(0) + '>  <Example>\n' + v3(0.9) + '\n$$$$\n')).toBe(false);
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

describe('enhanced stereo in a 3-D molfile', () => {
  // (S)-alanine as in alanine() above, written as V3000 (BIOVIA CTfile Formats, V3000 CTAB) with the H
  // first, so the stereocentre is atom 2 in the file and atom 1 once the hydrogens are left out, and its
  // centre in an enhanced stereo collection: MDLV30/STERAC1 (and1, racemic) or MDLV30/STEREL1 (or1,
  // one enantiomer, not known which). The collection block comes after the bonds, inside the CTAB.
  const v3 = (tag: string) => {
    const atoms: [string, number, number, number][] = [
      ['H', 0, 0, -1.09], ['C', 0, 0, 0], ['N', 0, 1.45, 0.5], ['C', -1.3, -0.75, 0.5], ['O', -2.5, -0.3, 0.6], ['O', -1.2, -2.0, 0.4], ['C', 1.3, -0.75, 0.5],
    ];
    const bonds: [number, number, number][] = [[1, 2, 1], [1, 2, 3], [1, 2, 4], [2, 4, 5], [1, 4, 6], [1, 2, 7]];
    return ['alanine', '  test              3D', '', '  0  0  0     0  0            999 V3000',
      'M  V30 BEGIN CTAB', `M  V30 COUNTS ${atoms.length} ${bonds.length} 0 0 0`,
      'M  V30 BEGIN ATOM', ...atoms.map(([el, x, y, z], i) => `M  V30 ${i + 1} ${el} ${x} ${y} ${z} 0`), 'M  V30 END ATOM',
      'M  V30 BEGIN BOND', ...bonds.map(([ord, a, b], i) => `M  V30 ${i + 1} ${ord} ${a} ${b}`), 'M  V30 END BOND',
      'M  V30 BEGIN COLLECTION', `M  V30 MDLV30/${tag} ATOMS=(1 2)`, 'M  V30 END COLLECTION',
      'M  V30 END CTAB', 'M  END', ''].join('\n');
  };
  for (const [tag, type, cx] of [['STERAC1', 'and', '&1'], ['STEREL1', 'or', 'o1']] as const) {
    it(`keeps an ${type}1 group (${tag}) on the stereocentre through the flat layout`, async () => {
      const mol = v3(tag);
      expect(is3D(mol)).toBe(true);
      const r = await flatten3D(mol, engine);
      expect(r).toMatchObject({ flattened: true, failed: false });
      // the flattened file still has the group, on the centre (atom 1 without the H, the C bonded to N)
      expect(r.molblock.split('\n')).toContain(`M  V30 MDLV30/${tag} ATOMS=(1 1)`);
      expect(r.molblock).toMatch(/^M {2}V30 1 C /m);
      expect(r.molblock).toMatch(/^M {2}V30 \d+ 1 1 2(?: |$)/m);
      // the engine reads the group back from it, on the same atom, with L-alanine's configuration
      // (PubChem CID 5950, C[C@@H](C(=O)O)N)
      const back = RDKit.get_mol(r.molblock);
      try { expect(back.get_cxsmiles()).toContain(`${cx}:1`); } finally { back.delete(); }
      expect(drawnSmiles(r.molblock)).toBe(canon('C[C@@H](C(=O)O)N'));
      // and the drawing made from it marks the centre with the group
      const doc = sceneToDoc(readScene('mol', r.molblock)!, new Doc().style, null, { fromFile: true }).doc;
      const marked = [...doc.atoms.values()].filter((a) => a.enhStereo);
      expect(marked.map((a) => [a.z, a.enhStereo])).toEqual([[6, { type, group: 1 }]]);
    });
  }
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
  it('lays out a complete SD record whose data field contains an S-group line', async () => {
    // L-alanine: PubChem CID 5950, isomeric SMILES C[C@@H](C(=O)O)N.
    const molblock = alanine(1).replace(/\n/g, '\r\n');
    const tail = '>  <Example>\r\nM  STY  1   1 SUP\r\n\r\n$$$$\r\n';
    const got = await flatten3D(molblock + tail, engine);
    expect(got).toMatchObject({ flattened: true, failed: false });
    expect(got.molblock.endsWith(tail)).toBe(true);
    expect(drawnSmiles(got.molblock)).toBe(canon('C[C@@H](C(=O)O)N'));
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

describe('outside reviews of #920', () => {
  // a V3000 molfile (BIOVIA CTfile Formats, V3000 CTAB) from atom rows "el x y z" and bond rows "type a b [CFG=n]"
  const v3 = (atoms: string[], bonds: string[], dim = '') => ['x', `  test${dim ? '              ' + dim : ''}`, '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB',
    `M  V30 COUNTS ${atoms.length} ${bonds.length} 0 0 0`, 'M  V30 BEGIN ATOM', ...atoms.map((a, i) => `M  V30 ${i + 1} ${a} 0`), 'M  V30 END ATOM',
    'M  V30 BEGIN BOND', ...bonds.map((b, i) => `M  V30 ${i + 1} ${b}`), 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END', ''].join('\n');
  // the tetrahedral C(CH3)(OH)F above, with its H left out (0.48 in z), beside a flat 2-butene
  const centre = ['C 0 0 0', 'C 1.45 0 0.48', 'O -0.72 1.25 0.48', 'F -0.72 -1.25 0.48', 'C 5 0 0', 'C 6.34 0 0', 'C 4.25 1.2 0', 'C 7.09 1.2 0'];
  const bonds = (cfg: string) => ['1 1 2', '1 1 3', '1 1 4', `2 5 6${cfg}`, '1 5 7', '1 6 8'];

  it('a crossed "either" double bond (CFG=2 on a double bond) is not a wedge, so the 3-D centre beside it is still read', async () => {
    const mol = v3(centre, bonds(' CFG=2'));
    expect(is3D(mol)).toBe(true);
    const r = await flatten3D(mol, engine);
    expect(r.flattened).toBe(true);
    const doc = sceneToDoc(readScene('mol', r.molblock)!, new Doc().style, null, { fromFile: true }).doc;
    expect([...doc.bonds.values()].some((b) => b.display === 'wedge' || b.display === 'hashWedge')).toBe(true);
    // a wavy single bond (CFG=2 on a single bond, V2000's stereo 4) is still a drawing's own mark
    expect(is3D(v3(centre, ['1 1 2 CFG=2', '1 1 3', '1 1 4', '2 5 6', '1 5 7', '1 6 8']))).toBe(false);
  });

  it('reads z from a V3000 atom line continued on the next line (a line ending in "-")', () => {
    const mol = v3(centre.slice(0, 4), bonds('').slice(0, 3)).replace(/^(M {2}V30 \d+ [A-Z][a-z]? \S+ \S+) (\S+ 0)$/gm, '$1 -\nM  V30 $2');
    expect(mol).toContain('-\nM  V30 0.48 0');
    expect(is3D(mol)).toBe(true);
  });

  it('flattens a molfile with old Mac line ends (CR alone)', async () => {
    const r = await flattenFile(alanine(1).replace(/\n/g, '\r'), 'mol', (m) => flatten3D(m, engine));
    expect(r).toMatchObject({ flattened: 1, failed: 0 });
    // L-alanine: PubChem CID 5950, isomeric SMILES C[C@@H](C(=O)O)N
    expect(drawnSmiles(r.text)).toBe(canon('C[C@@H](C(=O)O)N'));
  });

  it('trusts no count larger than the file: a damaged counts line is read quickly', () => {
    const bad = alanine(1).split('\n');
    bad[3] = '1e8' + bad[3].slice(3);
    const t = performance.now();
    expect(is3D(bad.join('\n'))).toBe(false);
    expect(performance.now() - t).toBeLessThan(500);
  });

  it('keeps a hydrogen with an atom-map number', async () => {
    const mapped = alanine(1).split('\n');
    // (the H's atom-atom mapping number, columns 61-63 of its atom line: CTfile Formats, V2000 atom block)
    mapped[5] = mapped[5].slice(0, 60) + '  7' + mapped[5].slice(63);
    const r = await flatten3D(mapped.join('\n'), engine);
    expect(r.flattened).toBe(true);
    const back = RDKit.get_mol(r.molblock);
    try { expect(back.get_smiles()).toContain(':7]'); } finally { back.delete(); }
  });

  // the engine, with its CoordGen layout failing: by throwing, or by saying it failed and leaving the 3-D coordinates
  const failingCoordGen = (how: 'throw' | 'false') => ({
    get_mol: (s: string) => {
      const m = RDKit.get_mol(s);
      const own = m.set_new_coords.bind(m);
      m.set_new_coords = (coordGen: boolean) => { if (!coordGen) return own(false); if (how === 'throw') throw new Error('CoordGen failed'); return false; };
      return m;
    },
  });
  for (const how of ['throw', 'false'] as const) {
    it(`tries the other layout when CoordGen ${how === 'throw' ? 'throws' : 'fails'}`, async () => {
      const r = (respond(failingCoordGen(how), { type: 'flatten3D', id: 1, molblock: alanine(1) }) as { molblock: string | null }).molblock;
      expect(r).not.toBeNull();
      // (laid out flat: the header says 2D, not the conformer's 3D)
      expect(r!.split('\n')[1].slice(20, 22)).toBe('2D');
      expect(drawnSmiles(r!)).toBe(canon('C[C@@H](C(=O)O)N'));
    });
  }
});

describe('second reviews of the #920 fixes', () => {
  const L = () => canon('C[C@@H](C(=O)O)N'); // L-alanine: PubChem CID 5950

  it('lays out a CR-only molfile on every path, not only when a file is opened', async () => {
    const cr = alanine(1).replace(/\n/g, '\r');
    // paste, the command line and Batch Convert hand the molfile to flatten3D itself
    const r = await flatten3D(cr, engine);
    expect(r).toMatchObject({ flattened: true, failed: false });
    expect(drawnSmiles(r.molblock)).toBe(L());
    const deps = { style: new Doc().style, smilesToMol: async () => null, molToSmiles: async () => null, flatten3D: engine.flatten3D };
    const { items } = await readBatchFile('l.mol', new TextEncoder().encode(cr), deps);
    expect(canon(canon(molfileToSave(items[0].doc, [...items[0].doc.atoms.keys()]).molblock))).toBe(L());
    // CR-only with one LF at the very end, through a file open
    const f = await flattenFile(alanine(1).trimEnd().replace(/\n/g, '\r') + '\n', 'mol', (m) => flatten3D(m, engine));
    expect(f).toMatchObject({ flattened: 1, failed: 0 });
    expect(drawnSmiles(f.text)).toBe(L());
  });

  it('the engine guard reads a CR-only molfile, and a V3000 bond continued on the next line', () => {
    const cr = alanine(1).replace(/\n/g, '\r');
    expect(graphOf(cr)).toEqual({ n: 7, edges: [[0, 1], [0, 2], [0, 3], [3, 4], [3, 5], [0, 6]] });
    const v3 = ['x', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', 'M  V30 COUNTS 2 1 0 0 0', 'M  V30 BEGIN ATOM',
      'M  V30 1 C 0 0 0 0', 'M  V30 2 O 1.3 0 0 0', 'M  V30 END ATOM', 'M  V30 BEGIN BOND', 'M  V30 1 1 1 -', 'M  V30 2', 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END', ''].join('\n');
    expect(graphOf(v3)).toEqual({ n: 2, edges: [[0, 1]] });
  });

  it('reads counts written to the left of their columns ("7  6  0 …")', () => {
    const left = alanine(1).split('\n');
    left[3] = '7  6 ' + left[3].slice(6);
    expect(left[3].slice(0, 6)).toBe('7  6  ');
    expect(is3D(left.join('\n'))).toBe(true);
  });

  it('keeps deuterium atoms ([2H]C([2H])O stays methanol-d2)', async () => {
    // methanol-d2 with its two D atoms off the plane (V2000 M  ISO: atoms 3 and 4 are mass 2)
    const mol = molfile('methanol-d2', [[0, 0, 0, 'C'], [1.43, 0, 0, 'O'], [-0.36, 1.03, 0, 'H'], [-0.36, -0.51, 0.89, 'H'], [-0.36, -0.51, -0.89, 'H']],
      [[1, 2, 1], [1, 3, 1], [1, 4, 1], [1, 5, 1]], { extra: ['M  ISO  2   4   2   5   2'] });
    const r = await flatten3D(mol, engine);
    expect(r.flattened).toBe(true);
    const back = RDKit.get_mol(r.molblock);
    try { expect(canon(back.get_smiles())).toBe(canon('[2H]C([2H])O')); } finally { back.delete(); }
  });

  // an engine whose CoordGen layout fails (says so, or throws), counting the molecules it frees
  const withCoordGen = (how: 'false' | 'throw') => {
    const freed = { n: 0 };
    const rdkit = {
      get_mol: (s: string, o?: string) => {
        const m = o === undefined ? RDKit.get_mol(s) : RDKit.get_mol(s, o);
        const own = m.set_new_coords.bind(m), del = m.delete.bind(m);
        m.set_new_coords = (coordGen: boolean) => { if (!coordGen) return own(false); if (how === 'throw') throw new Error('CoordGen failed'); return false; };
        m.delete = () => { freed.n++; del(); };
        return m;
      },
    };
    return { rdkit, freed };
  };

  it('Clean Up\'s layouts leave out a layout the engine says failed', () => {
    const { rdkit, freed } = withCoordGen('false');
    const r = respond(rdkit, { type: 'layouts', id: 1, molblock: alanine(1) } as never) as { coords: [number, number][][] };
    expect(r.coords).toHaveLength(1);
    expect(freed.n).toBe(1);
  });

  it('a SMILES is laid out by the classic layout when CoordGen throws', () => {
    const { rdkit, freed } = withCoordGen('throw');
    const mb = smilesMolblock(rdkit, 'C[C@@H](C(=O)O)N');
    expect(mb).toContain('M  END');
    expect(drawnSmiles(mb!)).toBe(L());
    expect(freed.n).toBe(1);
  });
});

