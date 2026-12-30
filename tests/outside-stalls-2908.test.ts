// @vitest-environment jsdom
//
// Drawings that froze Chemweave or used up its memory, found by the outside reviews of earlier fixes (coordinators #2908): in a file of their own,
// since on the code before the fix they never end. Structures are made-up skeletons, so no source is needed for them.
import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { expandInPlace, inPlaceSmiles } from '../src/chem/expand';
import { readCdxml } from '../src/io/cdxml';
import { buildSteps, planOf } from '../src/morph/clip';
import { Doc } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let R: any;
beforeAll(async () => { R = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30_000);
const seconds = (f: () => void): number => { const t = performance.now(); f(); return (performance.now() - t) / 1000; };

describe('Expand Label', () => {
  it('of a label too small to see ends', () => {
    const label = 'Si((CH2)19CH3)2';
    for (const size of ['3.6e-15', '3e-15', '1e-15', '1e-30']) {
      const { doc } = readCdxml('<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="14.40" LabelSize="10"><page id="9"><fragment id="8"><n id="1" p="50 50"/>'
        + `<n id="2" p="62.47 57.2" NodeType="Fragment" LabelSize="${size}"><t p="60 60"><s size="${size}">${label}</s></t></n><n id="3" p="74.94 50"/><b id="4" B="1" E="2"/><b id="5" B="2" E="3"/></fragment></page></CDXML>`);
      const a = [...doc.atoms.values()].find((x) => x.label)!;
      expect(a.label).toBe(label);
      const m = R.get_mol(inPlaceSmiles(doc, a)!);
      m.set_new_coords(true);
      const block = m.get_molblock();
      m.delete();
      let ids: number[] = [];
      expect(seconds(() => { ids = doc.edit('Expand', () => expandInPlace(doc, a.id, block)); })).toBeLessThan(5);
      expect(ids.length).toBeGreaterThan(38);
    }
  }, 60_000);
});

describe('Animate Reaction', () => {
  const none = { getContext: () => null } as unknown as HTMLCanvasElement;
  const measured = (f: () => void) => () => withMeasure((t, s) => arialWidth(t, s), f);
  const drawn = (f: (d: Doc) => void) => { const d = new Doc(); d.bulk(() => { f(d); d.addArrow({ tail: { x: 800, y: 260 }, head: { x: 1150, y: 260 }, kind: 'reaction' } as never); }); return d; };
  /** A row of atoms bonded one to the next. */
  const chain = (d: Doc, n: number, at: (i: number) => [number, number], order: (i: number) => 1 | 2 = () => 1): number[] => {
    const ids: number[] = [];
    for (let i = 0; i < n; i++) { ids.push(d.addAtom(...at(i), 6).id); if (i) d.addBond(ids[i - 1], ids[i], order(i)); }
    return ids;
  };
  const row = (x0: number) => (i: number): [number, number] => [x0 + (i % 60) * 12.5, Math.floor(i / 60) * 40 + (i % 2) * 7];
  it('opens on atoms all bonded to one another', measured(() => {
    const d = drawn((x) => {
      const ids = Array.from({ length: 40 }, (_, i) => x.addAtom(400 + 60 * Math.cos(i), 260 + 60 * Math.sin(i), 6).id);
      ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => x.addBond(a, b)));
      chain(x, 2, row(1200));
    });
    expect(seconds(() => { expect(buildSteps(d, planOf(d), new Renderer(none, none))).toHaveLength(1); })).toBeLessThan(10);
  }), 120_000);
  it('opens on atoms all bonded to one another by single and double bonds', measured(() => {
    const clique = (d: Doc, x0: number) => {
      const ids = Array.from({ length: 24 }, (_, i) => d.addAtom(x0 + 60 * Math.cos(i), 260 + 60 * Math.sin(i), 6).id);
      ids.forEach((a, i) => ids.slice(i + 1).forEach((b, j) => d.addBond(a, b, (i + j) % 2 ? 2 : 1)));
    };
    const d = drawn((x) => { clique(x, 400); clique(x, 1400); });
    expect(seconds(() => { expect(buildSteps(d, planOf(d), new Renderer(none, none))).toHaveLength(1); })).toBeLessThan(15);
  }), 240_000);
  it('opens on a chain of 6,000 atoms that becomes a short one', measured(() => {
    const d = drawn((x) => { chain(x, 6000, row(0)); chain(x, 20, row(1200)); });
    expect(buildSteps(d, planOf(d), new Renderer(none, none))).toHaveLength(1);
  }), 240_000);
  it('opens on thousands of bonds drawn over one another', measured(() => {
    const d = drawn((x) => { chain(x, 6000, (i) => [(i % 2) * 43 + 700, (i % 2) * 43 + 240 + (i % 7) * 0.1]); chain(x, 200, row(1200)); });
    expect(seconds(() => { expect(buildSteps(d, planOf(d), new Renderer(none, none))).toHaveLength(1); })).toBeLessThan(60);
  }), 240_000);
});
