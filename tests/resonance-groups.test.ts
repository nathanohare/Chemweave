// @vitest-environment jsdom
//
// Resonance Structures: abbreviated groups that take part are drawn out by themselves, and the
// curved arrows that shift a ring's double bonds are all alike. The structures are built here.
//
// Which groups are conjugated with what they are on (nitro, ester, nitrile, amide) and which lone
// pairs are not (an alkoxy group's stay on its oxygen or go into the ring): J. Clayden, N. Greeves,
// S. Warren, Organic Chemistry, 2nd ed., Oxford 2012, ch. 7 and 21.

import { createRequire } from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { add, dist, type Vec } from '../src/geom';
import { arrowPath, arrowRules } from '../src/chem/mechanism';
import { plainMeasure } from '../src/chem/reaction';
import { resonanceOf, type Resonance } from '../src/chem/resonance';
import { resonanceWithGroups } from '../src/chem/resonance-groups';
import { addFlows, flowsTo } from '../src/chem/resonance-draw';
import { ringLoops } from '../src/chem/ring-arrows';
import { drawResonance, placePracticeCopy } from '../src/editor/resonance-place';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { DEFAULT_SETTINGS, parseSettings } from '../src/settings';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { window.requestAnimationFrame = () => 0; RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const layOut = async (smiles: string): Promise<string | null> => { const mol = RDKit.get_mol(smiles); try { return mol?.get_new_coords() ?? null; } finally { mol?.delete(); } };

const L = new Doc().style.bondLength;
type A = [x: number, y: number, z?: number, more?: object];
type B = [a: number, b: number, order?: 1 | 2 | 3];
function build(atoms: A[], bonds: B[]) {
  const doc = new Doc();
  const ids = doc.edit('build', () => {
    const at = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 - y * L, z, more).id);
    for (const [a, b, order = 1] of bonds) doc.addBond(at[a], at[b], order);
    return at;
  });
  return { doc, ids };
}
const hexagon: A[] = Array.from({ length: 6 }, (_, k): A => [Math.cos((k * 60 + 30) * Math.PI / 180), Math.sin((k * 60 + 30) * Math.PI / 180)]);
const kekule: B[] = [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0]];
const onRing = (label: string, z = 6) => build([...hexagon, [0, 2, z, { label }]], [...kekule, [1, 6]]);
const look = async (doc: Doc, ids: number[]): Promise<Resonance> => { const r = await resonanceWithGroups(doc, ids, layOut); if (typeof r === 'string') throw new Error(r); return r; };
const labels = (d: Doc) => [...d.atoms.values()].flatMap((a) => a.label ?? []);
const content = (d: Doc) => JSON.stringify([[...d.atoms.values()], [...d.bonds.values()], d.arrows.size, d.shapes.size]);

describe('abbreviated groups that take part', () => {
  it('draws out a nitro group, with as many structures as when it is drawn by hand', async () => {
    const { doc, ids } = onRing('NO2'), before = content(doc);
    const r = await look(doc, ids);
    const s = Math.sqrt(3) / 2;
    const hand = build([...hexagon, [0, 2, 7, { charge: 1 }], [-s, 2.5, 8], [s, 2.5, 8, { charge: -1 }]], [...kekule, [1, 6], [6, 7, 2], [6, 8]]);
    const h = resonanceOf(hand.doc, hand.ids);
    expect(typeof h === 'string' ? h : h.list.length).toBe(7);
    expect(r.list.length).toBe(7);
    expect(labels(r.base)).toEqual([]);
    // (looking changes nothing)
    expect(content(doc)).toBe(before);
  });
  it.each([['CO2Et', 6], ['CN', 6], ['NHAc', 7]])('draws out %s', async (label, z) => {
    const { doc, ids } = onRing(label, z);
    expect(labels((await look(doc, ids)).base)).toEqual([]);
  });
  it.each([['OMe', 8], ['OBn', 8], ['OTs', 8], ['CF3', 6], ['tBu', 6]])('leaves %s written', async (label, z) => {
    const { doc, ids } = onRing(label, z);
    const r = await look(doc, ids);
    expect(labels(r.base)).toEqual([label]);
    expect(r.opened).toBeUndefined();
  });
  it('draws out a nitro group on a ring with no double bonds, which has two structures of its own', async () => {
    const { doc, ids } = build([...hexagon, [0, 2, 6, { label: 'NO2' }]], [...kekule.map(([a, b]): B => [a, b]), [1, 6]]);
    expect((await look(doc, ids)).list.length).toBe(2);
  });
  it('draws out only the group that takes part', async () => {
    const { doc, ids } = build([...hexagon, [0, 2, 6, { label: 'NO2' }], [0, -2, 8, { label: 'OBn' }]], [...kekule, [1, 6], [4, 7]]);
    expect(labels((await look(doc, ids)).base)).toEqual(['OBn']);
  });
  it('leaves the group and says to expand it without the engine', async () => {
    const { doc, ids } = onRing('NO2');
    const r = await resonanceWithGroups(doc, ids, async () => null);
    expect(typeof r === 'string' ? r : r.notes.join(' ')).toMatch(/Expand NO₂/);
  });
  it('Draw draws the group out in the structure on the page too, and one undo puts it all back', async () => {
    const { doc, ids } = onRing('NO2'), before = content(doc);
    const r = await look(doc, ids);
    drawResonance(doc, r, r.list, {}, plainMeasure);
    expect(labels(doc)).toEqual([]);
    expect(doc.fragments().length).toBe(7);
    for (const id of r.base.atoms.keys()) expect(doc.atoms.has(id)).toBe(true);
    // (the first arrows are on the drawn structure's own oxygen)
    const own = new Set(r.base.atoms.keys());
    expect([...doc.arrows.values()].filter((a) => a.pin?.tail?.ref.every((x) => own.has(x))).length).toBe(2);
    // and the set is the same saved and opened again
    const back = readCdxml(writeCdxml(doc)).doc;
    expect([back.atoms.size, back.bonds.size, back.arrows.size]).toEqual([doc.atoms.size, doc.bonds.size, doc.arrows.size]);
    doc.undo();
    expect(content(doc)).toBe(before);
  });
  it('Draw puts the whole set elsewhere, and leaves the drawn structure as it is, where there is no room to draw the group out', async () => {
    const { doc, ids } = onRing('NO2');
    doc.edit('near', () => doc.addCaption({ x: 200 + 0.8 * L, y: 200 - 2.5 * L, runs: [{ text: 'here' }], justify: 'left' }));
    const r = await look(doc, ids);
    drawResonance(doc, r, r.list, {}, plainMeasure);
    expect(labels(doc)).toEqual(['NO2']);
    expect(doc.fragments().length).toBe(8);
  });
  it('Practice draws the group out in the start and in the copy, as one undo step', async () => {
    const { doc, ids } = onRing('NO2'), before = content(doc);
    const r = await look(doc, ids);
    const c = placePracticeCopy(doc, r, plainMeasure);
    expect(labels(doc)).toEqual([]);
    expect(c.map.size).toBe(9);
    const again = resonanceOf(doc, r.picked);
    expect(typeof again === 'string' ? again : again.list.length).toBe(7);
    doc.undo();
    expect(content(doc)).toBe(before);
  });
});

describe('arrows round a ring', () => {
  /** A benzene's three arrows, each as points, and its middle. */
  const arrows = (more: A[] = [], bonds: B[] = []) => {
    const { doc, ids } = build([...hexagon, ...more], [...kekule, ...bonds]);
    const r = resonanceOf(doc, ids);
    if (typeof r === 'string') throw new Error(r);
    const flows = flowsTo(r, r.list[0], r.list[1])!;
    expect(ringLoops(doc, flows).loops.length).toBe(1);
    doc.edit('arrows', () => addFlows(doc, flows, plainMeasure));
    return { lines: [...doc.arrows.values()].map((a) => arrowPath(a, 40)), mid: { x: 200, y: 200 } };
  };
  const turn = (p: Vec, c: Vec, deg: number): Vec => { const t = deg * Math.PI / 180, x = p.x - c.x, y = p.y - c.y; return add(c, { x: x * Math.cos(t) - y * Math.sin(t), y: x * Math.sin(t) + y * Math.cos(t) }); };
  const alike = ({ lines, mid }: ReturnType<typeof arrows>) => {
    expect(lines.length).toBe(3);
    for (const deg of [120, 240]) expect(lines.some((l) => l.every((p, i) => dist(p, turn(lines[0][i], mid, deg)) < 0.01 * L))).toBe(true);
    for (let i = 0; i < 3; i++) for (let j = 0; j < i; j++) expect(Math.min(...lines[i].flatMap((p) => lines[j].map((q) => dist(p, q))))).toBeGreaterThan(0.2 * L);
  };
  const reach = ({ lines, mid }: ReturnType<typeof arrows>) => lines.map((l) => dist(l[20], mid) / L);
  const outside = <T>(run: () => T): T => { arrowRules.ring = 'outside'; try { return run(); } finally { arrowRules.ring = 'inside'; } };

  it('are the same arrow turned, all inside the ring, and apart', () => {
    const a = arrows([[0, 2]], [[1, 6]]);
    alike(a);
    for (const d of reach(a)) expect(d).toBeLessThan(0.8);
  });
  it('are all outside it where Settings say so, clear of a substituent', () => {
    const a = outside(() => arrows([[0, 2]], [[1, 6]]));
    alike(a);
    for (const d of reach(a)) expect(d).toBeGreaterThan(1.1);
    for (const l of a.lines) for (const p of l) expect(Math.abs(p.x - 200) > 0.1 * L || p.y > 200).toBe(true);
  });
  it('go inside where substituents are in the way outside', () => {
    const a = outside(() => arrows([[0, 2], [2 * hexagon[0][0], 2 * hexagon[0][1]]], [[1, 6], [0, 7]]));
    alike(a);
    for (const d of reach(a)) expect(d).toBeLessThan(0.8);
  });
  it('are left alone where the double bonds don’t go round', () => {
    const { doc, ids } = build([[0, 0, 8, { charge: -1 }], [1, 0], [1.5, 0.87, 8]], [[0, 1], [1, 2, 2]]);
    const r = resonanceOf(doc, ids);
    if (typeof r === 'string') throw new Error(r);
    const flows = flowsTo(r, r.list[0], r.list[1])!, got = ringLoops(doc, flows);
    expect(got.loops).toEqual([]);
    expect(got.rest).toEqual(flows);
  });
  it('keep the place Settings give', () => {
    expect(DEFAULT_SETTINGS.ringArrows).toBe('inside');
    expect(parseSettings(JSON.stringify({ ...DEFAULT_SETTINGS, ringArrows: 'outside' })).ringArrows).toBe('outside');
  });
});
