// The engine guard reads V2000 atom lines by their fixed columns and joins wrapped V3000
// records in one pass (outside-review findings for #993).
import { expect, it } from 'vitest';
import { DEEP_LIMIT, hasMacrocycle, joinV3000, molfileGraph, tooDeep } from '../src/chem/engine-guard';

// Record syntax and bond codes: BIOVIA CTfile Formats (2020), V2000 atom and bond blocks and V3000 general syntax.
// C is the symbol for carbon (IUPAC Periodic Table of the Elements). The coordinates and
// connectivity are synthetic parser inputs.
function v2000(counts: string, rows: string[]): string {
  return ['', '  test', '', `${counts}  0  0  0  0  0  0  0  0999 V2000`, ...rows, 'M  END', ''].join('\n');
}

function atom(x: number, y: number, z: number): string {
  return [x, y, z].map((value) => value.toFixed(4).padStart(10)).join('') + ' C   0  0';
}

it.each([[-1000, 0], [0, 10000]])('counts a V2000 ring with y = %i and z = %i', (y, z) => {
  const n = DEEP_LIMIT + 1;
  const atoms = Array.from({ length: n }, (_, i) => atom(i, y, z));
  const bonds = Array.from({ length: n }, (_, i) =>
    `${String(i + 1).padStart(3)}${String(((i + 1) % n) + 1).padStart(3)}  1  0`);
  const mol = v2000(`${n}${n}`, [...atoms, ...bonds]);
  const graph = molfileGraph(mol)!;
  expect(graph.n).toBe(n);
  expect(graph.edges).toHaveLength(n);
  expect(hasMacrocycle(graph)).toBe(true);
  expect(tooDeep(mol)).toBe(true);
});

it('reads a V2000 atom block with long digit runs without trying many ways to split them', () => {
  // (the atom lines' contents aren't checked: each stated atom with a line counts, the safe direction)
  const digits = '1'.repeat(50_000);
  const overlong = v2000('  1  0', [`${digits} 0 0 C`]);
  expect(molfileGraph(overlong)).toEqual({ n: 1, edges: [] });

  const damaged = v2000('  1  0', [`${digits}!`]);
  const start = performance.now();
  expect(molfileGraph(damaged)).toEqual({ n: 1, edges: [] });
  expect(performance.now() - start).toBeLessThan(1000);
});

it('joins a V3000 record with many continuations in one pass', () => {
  const piece = 'a'.repeat(72);
  const pieces = Array.from({ length: 24_000 }, () => `M  V30 ${piece}-`);
  const first = 'M  V30 1 SUP 0 LABEL="start';
  const last = 'end"';
  const lines = [`${first}- \t`, ...pieces, `M  V30 ${last}`];
  const start = performance.now();
  const joined = joinV3000(lines);
  expect(performance.now() - start).toBeLessThan(1500);
  expect(joined).toHaveLength(1);
  expect(joined[0] === first + piece.repeat(pieces.length) + last).toBe(true);
});

// A 600-atom chain (over DEEP_LIMIT, past the ~620-atom failures noted in engine-guard.ts) whose
// atom lines RDKit still reads although their coordinates aren't in the usual shape: the guard
// counts the atoms the counts line states (as far as the file has lines) and refuses the chain.
function chainWithFirstAtom(first: string, n = 600): string {
  const atoms = Array.from({ length: n }, (_, i) => (i === 0 ? first : atom(i * 1.5, 0, 0)));
  const bonds = Array.from({ length: n - 1 }, (_, i) => `${String(i + 1).padStart(3)}${String(i + 2).padStart(3)}  1  0`);
  return v2000(`${String(n).padStart(3)}${String(n - 1).padStart(3)}`, [...atoms, ...bonds]);
}

it.each([
  ['a blank z field', '    0.0000    0.0000          C   0  0'],
  ['a decimal comma', '    0,0000    0.0000    0.0000 C   0  0'],
  ['a letter in column 31', '    0.0000    0.0000    0.0000xC   0  0'],
  ['an 11-character coordinate', '  100001.5000    0.0000    0.0000 C   0  0'],
])('refuses a 600-atom chain whose first atom line has %s', (_, first) => {
  const mol = chainWithFirstAtom(first);
  expect(molfileGraph(mol)!.n).toBe(600);
  expect(tooDeep(mol)).toBe(true);
});

it('counts no more atoms than the file has lines before M  END', () => {
  expect(molfileGraph(v2000('999  0', [atom(0, 0, 0), atom(1, 0, 0)]))).toEqual({ n: 2, edges: [] });
});
