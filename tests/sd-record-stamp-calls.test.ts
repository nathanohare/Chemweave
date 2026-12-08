// @vitest-environment jsdom
//
// Command line: an SD record with data fields, read and written without needless work (outside review of #1060).
// Counts calls, not time, so it holds on a busy machine:
// - reading such a record writes no molfile (its stamp is worked out only when an SD file is written of a changed drawing);
// - a 3-D record is flattened once when read; its atoms with their hydrogens are flattened again only when an SD file is
//   written (batch #801, from the #1006 reviews: it was twice whatever the output);
// - carrying a chiral flag set on a record of several structures works out which structure owns each flag once for each
//   drawing, not once for each structure.
// Ethanol C2H6O, nine atoms (PubChem CID 702: 2 C, 6 H, 1 O); the data field values are made up.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const count = vi.hoisted(() => ({ mol: 0, owners: 0, flat: 0 }));
vi.mock('../src/cli/engine', async (orig) => {
  const m = await orig<typeof import('../src/cli/engine')>();
  return { ...m, flattenMol: (...a: Parameters<typeof m.flattenMol>) => { count.flat++; return m.flattenMol(...a); } };
});
vi.mock('../src/io/chem-formats', async (orig) => {
  const m = await orig<typeof import('../src/io/chem-formats')>();
  return { ...m, writeMolFile: (...a: Parameters<typeof m.writeMolFile>) => { count.mol++; return m.writeMolFile(...a); } };
});
vi.mock('../src/chem/chiral-flag', async (orig) => {
  const m = await orig<typeof import('../src/chem/chiral-flag')>();
  return {
    ...m,
    flagOwners: (...a: Parameters<typeof m.flagOwners>) => { count.owners++; return m.flagOwners(...a); },
    structureFlag: (...a: Parameters<typeof m.structureFlag>) => { count.owners++; return m.structureFlag(...a); },
  };
});

const ETHANOL_ATOMS: [number, number, number, string][] = [
  [2.6, 1.9, 0.3, 'H'], [2.05, 1.35, 0.2, 'O'], [1.52, 0, 0, 'C'], [0, 0, 0.1, 'C'],
  [1.9, -0.5, 0.9, 'H'], [1.9, -0.5, -0.9, 'H'], [-0.4, 1.0, 0.2, 'H'], [-0.4, -0.5, 0.9, 'H'], [-0.4, -0.5, -0.8, 'H'],
];
const ETHANOL_BONDS = [[1, 2], [2, 3], [3, 4], [3, 5], [3, 6], [4, 7], [4, 8], [4, 9]];
/** One 3-D SD record of `n` ethanol molecules side by side, with a data field. */
const ethanols = (n: number) => {
  const atoms = Array.from({ length: n }, (_, k) => ETHANOL_ATOMS.map(([x, y, z, s]) => [x + 8 * k, y, z, s] as const)).flat();
  const bonds = Array.from({ length: n }, (_, k) => ETHANOL_BONDS.map(([a, b]) => [a + 9 * k, b + 9 * k])).flat();
  return ['ethanols', '  test              3D', '', `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([x, y, z, s]) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}${z.toFixed(4).padStart(10)} ${s.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b]) => `${String(a).padStart(3)}${String(b).padStart(3)}  1  0`), 'M  END', '> <CAS>\n64-17-5\n', '$$$$', ''].join('\n');
};
const bytes = (t: string) => new TextEncoder().encode(t);

beforeEach(() => { count.mol = 0; count.owners = 0; count.flat = 0; });

describe('command line: an SD record with data fields, no needless work', () => {
  it('writes no molfile when reading the record, only when writing an SD file', async () => {
    const { readDrawings, writeDrawing } = await import('../src/cli/ops');
    const { drawings } = await readDrawings('e.sdf', bytes(ethanols(1)));
    expect(drawings[0].numbered ?? drawings[0].numbering).toBeTruthy();
    expect(count.mol).toBe(0);
    await writeDrawing(drawings[0], 'cdxml');
    expect(count.mol).toBe(0);
    // flattened once for the drawing, not again for a CDXML file
    expect(count.flat).toBe(1);
  // (the first test starts the chemistry engine, which takes a few seconds on a busy machine)
  }, 30000);

  it('works out the flags\' structures once for each drawing when carrying a flag set on each of several structures', async () => {
    const { readDrawings, sdFile } = await import('../src/cli/ops');
    const { setStereo } = await import('../src/cli/figures');
    const n = 4;
    const { drawings } = await readDrawings('e.sdf', bytes(ethanols(n)));
    for (let s = 1; s <= n; s++) await setStereo(drawings[0].doc, { structure: s, flag: 'abs' });
    count.owners = 0;
    const w = await sdFile(drawings, true);
    expect(w.notes).toEqual([]);
    // the flags carried onto the record's own atoms, its hydrogens kept: 9 atoms for each ethanol
    expect((w.data as string).split('\n')).toContain(`M  V30 COUNTS ${9 * n} ${8 * n} 0 0 1`);
    expect(count.owners).toBeLessThanOrEqual(2);
  }, 30000);
});

describe('command line: an SD record with data fields, copied once (outside review of #1078)', () => {
  it('takes one copy of each record\'s drawing as read, 2-D or 3-D', async () => {
    const { readDrawings } = await import('../src/cli/ops');
    const { Doc } = await import('../src/model');
    // the same ethanol laid flat (every z 0, a 2D header line), and as it is, in 3-D
    const flat = ethanols(1).replace('  test              3D', '  test              2D').replace(/^(\s*-?\d+\.\d{4}\s*-?\d+\.\d{4})\s*-?\d+\.\d{4}/gm, (_m, xy: string) => `${xy}${'0.0000'.padStart(10)}`);
    for (const text of [flat, ethanols(1)]) {
      const spy = vi.spyOn(Doc.prototype, 'contents');
      try {
        const { drawings } = await readDrawings('e.sdf', bytes(text));
        expect(drawings[0].numbered ?? drawings[0].numbering).toBeTruthy();
        expect(spy).toHaveBeenCalledTimes(1);
      } finally { spy.mockRestore(); }
    }
  }, 30000);
});
