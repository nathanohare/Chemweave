// @vitest-environment jsdom
// Map Atoms looks for an atom's partners only among the other side's atoms of its kind: with many
// different kinds on each side (here single carbons, each with its own mass number, so each its own
// kind) it no longer compares every atom with every atom on the other side.
import { describe, it, expect, vi } from 'vitest';
import { Doc } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { sceneOf } from '../src/morph/scene';
import { chemMap } from '../src/morph/atom-map';
import * as kind from '../src/morph/kind';

vi.mock('../src/morph/kind', async (actual) => {
  const real = await actual<typeof import('../src/morph/kind')>();
  return { ...real, samePairing: vi.fn(real.samePairing) };
});

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);

/** n single carbons on each side, with mass numbers a(i) and b(i); the map and how many pairs of atoms it compared. */
function mapCarbons(n: number, a: (i: number) => number, b: (i: number) => number) {
  const doc = new Doc();
  let A: number[] = [], B: number[] = [];
  doc.edit('Build', () => {
    A = Array.from({ length: n }, (_, i) => doc.addAtom((i % 30) * 30, Math.floor(i / 30) * 30, 6, { isotope: a(i) } as never).id);
    B = Array.from({ length: n }, (_, i) => doc.addAtom(3000 + (i % 30) * 30, Math.floor(i / 30) * 30, 6, { isotope: b(i) } as never).id);
  });
  const r = new Renderer(noCanvas, noCanvas);
  const sa = sceneOf(doc, A, r), sb = sceneOf(doc, B, r);
  const calls = vi.mocked(kind.samePairing);
  calls.mockClear();
  const m = chemMap(doc, sa, sb, new Map());
  return { A, B, m, compared: calls.mock.calls.length };
}

describe('Map Atoms: many different kinds of atom', () => {
  it('compares almost no atoms of different kinds when none pairs', arial(() => {
    // mass numbers 1000 + i on one side and 5000 + i on the other: nothing alike (300 × 300 = 90,000 comparisons before)
    const { m, compared } = mapCarbons(300, (i) => 1000 + i, (i) => 5000 + i);
    expect(m.size).toBe(0);
    expect(compared).toBeLessThan(300);
  }));

  it('still pairs each atom with the one atom of its kind on the other side', arial(() => {
    // the same mass numbers on both sides, the other side in reverse order
    const n = 300;
    const { A, B, m, compared } = mapCarbons(n, (i) => 1000 + i, (i) => 1000 + n - 1 - i);
    expect(m.size).toBe(n);
    for (let i = 0; i < n; i++) expect(m.get(String(A[i]))).toBe(String(B[n - 1 - i]));
    expect(compared).toBeLessThan(20 * n);
  }));
});
