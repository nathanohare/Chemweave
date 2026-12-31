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
import { makePin } from '../src/chem/pins';
import { ruleHydrogens } from '../src/chem/hydrogen-count';
import { add, dist, type Vec } from '../src/geom';
import { arrowPath, arrowRules, crossings } from '../src/chem/mechanism';
import { plainMeasure } from '../src/chem/reaction';
import { resonanceOf, type Resonance } from '../src/chem/resonance';
import { resonanceWithGroups } from '../src/chem/resonance-groups';
import { addFlows, flowsTo } from '../src/chem/resonance-draw';
import { ringArrows, ringLoops } from '../src/chem/ring-arrows';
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
  // (styrene's vinyl group moves no electrons in the ring's two forms; biphenyl's second ring has two forms of its own: Clayden ch. 7)
  it('says to expand a label only where that shows more', async () => {
    const vinyl = onRing('CH=CH2'), biphenyl = onRing('Ph');
    expect((await look(vinyl.doc, vinyl.ids)).notes).toEqual([]);
    expect((await look(biphenyl.doc, biphenyl.ids)).notes).toEqual(['Expand Ph to let it take part.']);
  });
  it('finds the group that takes part among many labels that don’t', async () => {
    const more = Array.from({ length: 41 }, (_, k): A => [-2 - k, 5]), oxy = more.map(([x]): A => [x, 6, 8, { label: 'OMe' }]);
    const { doc, ids } = build([...hexagon, ...more, ...oxy, [0, 2, 7, { label: 'NO2' }]], [...kekule, [2, 6], ...more.slice(1).map((_, k): B => [6 + k, 7 + k]), ...oxy.map((_, k): B => [6 + k, 47 + k]), [1, 88]]);
    expect((await look(doc, ids)).opened!.list.map((x) => doc.atoms.get(x.id)!.label)).toEqual(['NO2']);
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
  it('Draw draws the group out in place beside the structure’s own ring fill, ID label and brackets', async () => {
    const { doc, ids } = onRing('NO2');
    doc.edit('own', () => {
      doc.addShape({ kind: 'bracket', bracket: 'square', x1: 200 - 2.5 * L, y1: 200 - 3.5 * L, x2: 200 - 2.5 * L, y2: 200 + 1.5 * L } as never);
      doc.addCaption({ x: 200, y: 200 + 1.5 * L, runs: [{ text: '1' }], justify: 'left' });
    });
    const r = await look(doc, ids);
    drawResonance(doc, r, r.list, {}, plainMeasure);
    expect(labels(doc)).toEqual([]);
  });
  // (an amide's and an ester's two forms: Clayden ch. 7)
  it.each(['NHCO', 'OCO', 'CONH'])('draws out %s between two carbons', async (label) => {
    const { doc, ids } = build([[-1, 0], [0, 0.5, 6, { label }], [1, 0]], [[0, 1], [1, 2]]);
    const r = await look(doc, ids);
    expect(labels(r.base)).toEqual([]);
    expect(r.list.length).toBeGreaterThan(1);
  });
  it('still says a carbon with five bonds beside a group is wrong', async () => {
    const { doc, ids } = build([[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1, 6, { label: 'NO2' }]], [[0, 1, 2], [0, 2], [0, 3], [0, 4], [1, 5]]);
    expect(await resonanceWithGroups(doc, ids, layOut)).toBe('valence');
  });
  // (nitrogen dioxide has no hydrogen and one unpaired electron: Clayden ch. 7 for the nitro group's two forms)
  it('gives NO2 on its own no hydrogen', async () => {
    const { doc, ids } = build([[0, 0, 7, { label: 'NO2' }]], []);
    const r = await resonanceWithGroups(doc, ids, layOut);
    if (typeof r === 'string') throw new Error(r);
    const n = [...r.base.atoms.values()].map((a) => [a.z, a.radical, ruleHydrogens(a.z, r.base.bondOrderSum(a.id), a.charge, a.radical)]);
    expect(n).toEqual([[7, 'doublet', 0], [8, undefined, 0], [8, undefined, 0]]);
  });
  it('takes a label’s circled charge off once the new atom shows it', async () => {
    const { doc, ids } = build([[0, 0], [1, 0, 6, { label: 'CO2', charge: -1, hideCharge: true }]], [[0, 1]]);
    const at = doc.atoms.get(ids[1])!;
    doc.edit('sign', () => doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: at.x + 6, y1: at.y - 10, x2: at.x + 10, y2: at.y - 6, pin: makePin(doc, 'atom', [at.id], { x: at.x + 8, y: at.y - 8 }) } as never));
    const r = await look(doc, ids);
    expect(r.base.shapes.size).toBe(0);
    expect([...r.base.atoms.values()].filter((a) => a.charge && !a.hideCharge).map((a) => [a.z, a.charge])).toEqual([[8, -1]]);
  });
  it('takes a side’s signs along where it moves to make room', async () => {
    const { doc, ids } = build([...hexagon, [0, 2, 6, { label: 'CONH' }], [1, 2.5], [2, 2, 8, { charge: -1, hideCharge: true }]], [...kekule, [1, 6], [6, 7], [7, 8]]);
    const o = doc.atoms.get(ids[8])!;
    doc.edit('sign', () => doc.addShape({ kind: 'symbol', symbol: 'Minus', x1: o.x + 6, y1: o.y - 10, x2: o.x + 10, y2: o.y - 6, pin: makePin(doc, 'atom', [o.id], { x: o.x + 8, y: o.y - 8 }) } as never));
    const r = await look(doc, ids), now = r.base.atoms.get(ids[8])!, [sign] = [...r.base.shapes.values()];
    expect(dist(now, o)).toBeGreaterThan(0.5 * L);
    expect(dist({ x: (sign.x1 + sign.x2) / 2, y: (sign.y1 + sign.y2) / 2 }, now)).toBeCloseTo(8 * Math.SQRT2, 0);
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
  it.each([['1,3,5-triazine', [0, 2, 4]], ['pyridine', [0]], ['pyrimidine', [0, 2]], ['pyridazine', [0, 1]]])('are alike and apart in %s, whose letters are in the ring', (_, ns) => {
    const { doc, ids } = build(hexagon.map(([x, y], k): A => [x, y, (ns as number[]).includes(k) ? 7 : 6]), kekule);
    // (its ring's double bonds, one place along)
    const bond = (k: number) => ({ kind: 'bond' as const, id: doc.bondBetween(ids[k % 6], ids[(k + 1) % 6])!.id });
    doc.edit('arrows', () => addFlows(doc, [0, 2, 4].map((k) => ({ k: 2 as const, from: bond(k), to: bond(k + 1) })), plainMeasure));
    alike({ lines: [...doc.arrows.values()].map((a) => arrowPath(a, 40)), mid: { x: 200, y: 200 } });
  });
  it('cross no bond around the outline of two fused rings of phenanthrene', () => {
    // three fused hexagons, atoms by place: the ring in the middle shares a bond with each of the others
    const at = (x: number, y: number) => hexagon.map(([a, b]): A => [a + x, b + y]);
    const w = Math.sqrt(3), all: A[] = [], bonds = new Map<string, [number, number]>();
    for (const h of [at(0, 0), at(w, 0), at(1.5 * w, 1.5)]) {
      const own = h.map((p) => { const k = all.findIndex((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.01); return k >= 0 ? k : all.push(p) - 1; });
      own.forEach((a, i) => { const b = own[(i + 1) % 6]; bonds.set([a, b].sort().join(), [a, b]); });
    }
    const pairs = [...bonds.values()], doubles = new Set<number>(), taken = new Set<number>();
    const fill = (): boolean => { const a = all.findIndex((_, i) => !taken.has(i)); if (a < 0) return true; return pairs.some(([p, q], i) => { if ((p !== a && q !== a) || taken.has(p) || taken.has(q)) return false; taken.add(p).add(q); doubles.add(i); if (fill()) return true; taken.delete(p); taken.delete(q); doubles.delete(i); return false; }); };
    expect(all.length).toBe(14);
    expect(fill()).toBe(true);
    const mol = () => build(all, pairs.map(([p, q], i): B => [p, q, doubles.has(i) ? 2 : 1]));
    const r0 = mol(), r = resonanceOf(r0.doc, r0.ids);
    if (typeof r === 'string') throw new Error(r);
    expect(r.list.length).toBe(5); // (phenanthrene's five Kekulé structures: Clayden ch. 7)
    let wide = 0;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      const flows = i === j ? null : flowsTo(r, r.list[i], r.list[j]);
      if (!flows) continue;
      const doc = new Doc(); doc.loadFrom(r0.doc);
      const loops = ringLoops(doc, flows).loops;
      wide += loops.filter((l) => l.bonds.length > 6).length;
      const arrows = loops.flatMap((l) => ringArrows(doc, plainMeasure(doc), l));
      for (const a of arrows) expect(crossings(doc, new Set([a.start!, a.end!].flatMap((e) => { const b = doc.bonds.get((e as { id: number }).id)!; return [b.a1, b.a2]; })), arrowPath(a, 40))).toBe(0);
    }
    expect(wide).toBeGreaterThan(0);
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
