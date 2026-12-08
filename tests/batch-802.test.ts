// @vitest-environment jsdom
// Coordinators batch #802 (chemistry file formats, 3 of 5).
// Molfiles follow BIOVIA CTfile Formats (2020): the header's second line gives "3D" in columns
// 21-22; "M  STY" starts a superatom (S-group) list, which flatten3D hands back unflattened.
import { describe, expect, it } from 'vitest';

const bytes = (t: string) => new TextEncoder().encode(t);
// ethanol's heavy atoms, C-C-O, off the plane (coordinates made up; only their spread matters)
const ethanol3D = (extra = '') => ['ethanol', '  test              3D', '', '  3  2  0  0  0  0  0  0  0  0999 V2000',
  '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    1.5200    0.0000    0.8000 C   0  0  0  0  0  0  0  0  0  0  0  0',
  '    2.0500    1.3500   -0.9000 O   0  0  0  0  0  0  0  0  0  0  0  0',
  '  1  2  1  0', '  2  3  1  0', ...(extra ? [extra] : []), 'M  END', ''].join('\n');

describe('command line: a 3-D structure the engine can\'t lay out flat (#644)', () => {
  it('says so, as the app does, rather than reading its x-y projection unsaid', async () => {
    const { readDrawings } = await import('../src/cli/ops');
    const mol = ethanol3D('M  STY  1   1 SUP\nM  SAL   1  1   3\nM  SMT   1 OH');
    const { notes } = await readDrawings('e.mol', bytes(mol));
    expect((notes ?? []).join(' ')).toMatch(/1 3-D structure could not be laid out flat/);
    const sd = await readDrawings('e.sdf', bytes(mol + '$$$$\n'));
    expect((sd.notes ?? []).join(' ')).toMatch(/1 3-D structure could not be laid out flat/);
  }, 30000);
});

describe('Batch Convert: a big SD file of 3-D records says how far it has got (#644)', () => {
  it('reports progress through the layout, as opening the file does', async () => {
    const { readBatchFile } = await import('../src/io/batch-convert');
    const { ACS_1996 } = await import('../src/style');
    const sd = Array.from({ length: 60 }, () => ethanol3D() + '$$$$\n').join('');
    const seen: [number, number][] = [];
    const got = await readBatchFile('big.sdf', bytes(sd), {
      style: { ...ACS_1996 }, smilesToMol: async () => null, molToSmiles: async () => null,
      flatten3D: async (mb) => mb.replace('3D', '2D'), progress: (d, t) => seen.push([d, t]),
    });
    expect(got.items).toHaveLength(60);
    expect(seen).toHaveLength(60);
    expect(seen.at(-1)).toEqual([60, 60]);
  });
});
