// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { chemMap } from '../src/morph/atom-map';
import * as kind from '../src/morph/kind';
import { sceneOf } from '../src/morph/scene';

vi.mock('../src/morph/kind', async (actual) => {
  const real = await actual<typeof import('../src/morph/kind')>();
  return { ...real, samePairing: vi.fn(real.samePairing) };
});

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const arial = (fn: () => void) => () => withMeasure((t, s) => arialWidth(t, s), fn);

type AtomSpec = { z: number; label?: string };

function mapSingles(left: AtomSpec[], right: AtomSpec[], paired = 0) {
  const doc = new Doc();
  const A: number[] = [], B: number[] = [];
  doc.edit('Build', () => {
    left.forEach(({ z, label }, i) => A.push(doc.addAtom(i * 30, 0, z, { label }).id));
    right.forEach(({ z, label }, i) => B.push(doc.addAtom(3000 + i * 30, 0, z, { label }).id));
  });
  const r = new Renderer(noCanvas, noCanvas);
  const a = sceneOf(doc, A, r), b = sceneOf(doc, B, r);
  const forced = new Map(A.slice(0, paired).map((id, i) => [String(id), String(B[i + 1])]));
  const calls = vi.mocked(kind.samePairing);
  calls.mockClear();
  const m = chemMap(doc, a, b, new Map(), forced);
  return { A: A.map(String), B: B.map(String), m, compared: calls.mock.calls.length };
}

describe('Map Atoms: partners among atoms of the same kind only', () => {
  it('skips unrelated group labels that attach through the same element', arial(() => {
    // PubChem CIDs 887 (methanol) and 702 (ethanol) show the parent alcohols of OMe
    // and OEt. Both groups attach through oxygen (Z = 8, IUPAC Periodic Table).
    const n = 32;
    const left = Array.from({ length: n }, () => ({ z: 8, label: 'OMe' }));
    const right = Array.from({ length: n }, () => ({ z: 8, label: 'OEt' }));
    const { m, compared } = mapSingles(left, right);
    expect(m.size).toBe(0);
    expect(compared).toBeLessThan(n);
  }));

  it('avoids comparing product atoms that already have partners', arial(() => {
    // IUPAC Periodic Table of the Elements, oxygen (Z = 8).
    const n = 24;
    const oxygen = { z: 8 };
    const { A, B, m, compared } = mapSingles(
      Array.from({ length: 2 * n }, () => oxygen),
      Array.from({ length: n }, () => oxygen),
      n - 1,
    );
    expect(m.get(A[n - 1])).toBe(B[0]);
    expect(m.size).toBe(n);
    expect(compared).toBeLessThan(n);
  }));

  it('pairs leftover groups by skeleton when the match is unique on both sides', arial(() => {
    // PubChem CIDs 241 (benzene) and 8078 (cyclohexane) show the parent rings of Ph and Cy.
    const phenyl = { z: 6, label: 'Ph' }, cyclohexyl = { z: 6, label: 'Cy' };
    const { A, B, m } = mapSingles([phenyl], [cyclohexyl]);
    expect(m.get(A[0])).toBe(B[0]);
    expect(mapSingles([phenyl], [cyclohexyl, cyclohexyl]).m.size).toBe(0);
  }));
});
