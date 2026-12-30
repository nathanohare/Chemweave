// @vitest-environment jsdom
//
// Make Editable on what a small damaged file says was read in its picture (coordinators #2893): however it is made up, it stops
// after a set amount of work and keeps the picture. Made-up readings only, no chemistry values.
import { describe, expect, it } from 'vitest';
import { STYLE_PRESETS } from '../src/drawing-styles';
import { editableFromParts, type PartRead } from '../src/recognise/editable';
import type { Pixels } from '../src/recognise/picture';
import { ACS_1996 } from '../src/style';

/** A picture `w` × `h`, white, or with `ink` drawn in it. */
function picture(w: number, h: number, ink: (x: number, y: number) => boolean): Pixels {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink(x, y)) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3);
  return { width: w, height: h, data };
}
function read(symbols: string[], coords: [number, number][], bonds: [number, number, number][], p: Pixels): PartRead {
  const edges: number[][] = symbols.map(() => []);
  for (const [a, b, t] of bonds) { edges[a][b] = t; edges[b][a] = t; }
  return { frame: { x: 0, y: 0, w: p.width, h: p.height }, graph: { smiles: '', symbols, coords, edges, atomScores: symbols.map(() => 1), confidence: 1 } };
}
const ONE = '\n  x\n\n  1  0  0  0  0  0            999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n';
const TOO_MUCH = 'A structure has too much in it to measure and is kept as a picture.';
const make = (parts: PartRead[], p: Pixels, texts?: Parameters<typeof editableFromParts>[6]) => { const t0 = performance.now(), e = editableFromParts(parts, p, 0.36, 'match', ACS_1996, STYLE_PRESETS, texts); return { e, ms: performance.now() - t0 }; };
const many = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));

describe('Make Editable on a reading that asks for much work', () => {
  it('finds the letters beside one long bond and some of no length in a moment, or keeps the picture', () => {
    const beside = (n: number, p: Pixels) => read(['C', 'C', 'C', 'C', ...many(n, () => 'O')], [[0, 0], [1, 1], [0.5, 0.5], [0.5, 0.5], ...many(n, (i): [number, number] => [0.5, (i + 0.5) / n])], [[0, 1, 1], [2, 3, 1]], p);
    const dark = picture(2000, 2000, (x, y) => (x + y) % 7 < 5);
    expect(make([beside(80, dark)], dark).ms).toBeLessThan(14_000);
    // (nothing near the letters: each is searched for as far as a share of the bond's length)
    const pale = picture(2000, 2000, (x, y) => x < 3 && y < 3), { e, ms } = make([beside(300, pale)], pale);
    expect([e.contents.atoms.length, e.problems, !!e.rest]).toEqual([0, [TOO_MUCH], true]);
    expect(ms).toBeLessThan(14_000);
  }, 90_000);
  it('makes no more than so many parts and atoms', () => {
    const p = picture(400, 400, (x, y) => y === 200 && x > 50 && x < 350);
    const small = make(many(10_000, () => ({ molblock: ONE, box: { x: 10, y: 10, w: 20, h: 20 } })), p);
    expect(small.e.contents.atoms).toHaveLength(400);
    expect(small.e.problems).toContain(TOO_MUCH);
    expect(small.ms).toBeLessThan(8000);
    const large = make(many(160, () => read(many(2000, () => 'C'), many(2000, (i): [number, number] => [(i % 50) / 50, Math.floor(i / 50) / 40]), [], p)), p);
    expect(large.e.contents.atoms.length).toBeLessThanOrEqual(10_000);
    expect(large.e.problems).toContain(TOO_MUCH);
    expect(large.ms).toBeLessThan(8000);
  }, 60_000);
  it('keeps the picture for thousands of bonds between a few atoms, or over a dark picture', () => {
    const p = picture(2000, 2000, () => true), n = 1200;
    const at = many(n, (i): [number, number] => [(i % 40) / 40, Math.floor(i / 40) / 30]);
    const dense = make([read(many(n, () => 'c'), at, many(n, (i) => many(30, (j): [number, number, number] => [i, (i + j + 1) % n, 4])).flat(), p)], p);
    expect([dense.e.contents.atoms.length, dense.e.problems]).toEqual([0, [TOO_MUCH]]);
    expect(dense.ms).toBeLessThan(8000);
    // (nor is a small picture gone through first where it is known to be too much; its atoms with no label and no bond cost nothing)
    const small = picture(300, 300, (x, y) => (x + y) % 3 === 0);
    const long = make([read(many(2000, () => 'C'), many(2000, (i): [number, number] => [(i % 50) / 50, Math.floor(i / 50) / 40]), many(8000, (i): [number, number, number] => [i % 2000, (i + 997 * (Math.floor(i / 2000) + 1)) % 2000, 1]), small)], small);
    expect(long.e.problems).toEqual([TOO_MUCH]);
    expect(long.ms).toBeLessThan(2000);
    const wide = picture(1200, 1200, () => true), loose = make(many(5, () => read(many(2000, () => 'C'), many(2000, (i): [number, number] => [(i % 50) / 50, Math.floor(i / 50) / 40]), [], wide)), wide);
    expect(loose.ms).toBeLessThan(5000);
    // (labels have no places to try, so this one is measured, and is too much only as its ink is rubbed out)
    const dark = make([read(many(n, () => 'N'), at, many(n - 1, (i): [number, number, number] => [i, i + 1, 2]), p)], p);
    expect([dark.e.contents.atoms.length, dark.e.problems]).toEqual([0, [TOO_MUCH]]);
    expect(dark.ms).toBeLessThan(12_000);
  }, 60_000);
  it('still makes a page-wide drawing of 800 atoms', () => {
    // (squares side by side: 40 × 20 corners)
    const p = picture(2000, 1000, (x, y) => x >= 25 && y >= 25 && x <= 1977 && y <= 977 && ((x - 25) % 50 < 3 || (y - 25) % 50 < 3));
    const at = many(800, (i): [number, number] => [(26 + 50 * (i % 40)) / 2000, (26 + 50 * Math.floor(i / 40)) / 1000]);
    const bonds = many(800, (i): [number, number, number][] => [...(i % 40 < 39 ? [[i, i + 1, i % 3 ? 1 : 2] as [number, number, number]] : []), ...(i < 760 ? [[i, i + 40, 1] as [number, number, number]] : [])]).flat();
    const { e, ms } = make([read(many(800, (i) => (i % 5 ? 'C' : 'N')), at, bonds, p)], p);
    expect(e.contents.atoms).toHaveLength(800);
    expect(e.problems).not.toContain(TOO_MUCH);
    expect(ms).toBeLessThan(20_000);
  }, 60_000);
});
