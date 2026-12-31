// @vitest-environment jsdom
//
// Resonance structures: which are listed for sulfates, carbonates and nitro groups, what practice
// takes and refuses, the hybrid of some of them, hints, labels and the tooltip. The structures are built here.
//
// Which structures an ion or molecule has: J. Clayden, N. Greeves, S. Warren, Organic Chemistry, 2nd ed., Oxford 2012,
// ch. 7 (carboxylate, amide, nitro group, benzene). The counts are of those: a nitro group's two forms with each of a
// benzene ring's two are four, and one minus fewer on any of a carbonate's three oxygens is three. S=O and S⁺–O⁻ as two drawings of one bond: IUPAC 2008
// recommendations on graphical representation, Pure Appl. Chem. 2008, 80, 277, GR-8.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { dist, type Vec } from '../src/geom';
import { Doc } from '../src/model';
import { arrowPath } from '../src/chem/mechanism';
import { plainMeasure } from '../src/chem/reaction';
import { addChiralFlag, isChiralFlag } from '../src/chem/chiral-flag';
import { arrowsBetween, chargeOf, drawLewis, resonanceOf, type Lewis, type Resonance } from '../src/chem/resonance';
import { checkAttempt } from '../src/chem/resonance-check';
import { hybridDrawing } from '../src/chem/resonance-draw';
import { snapshot, transform } from '../src/editor/arrange';
import * as place from '../src/editor/resonance-place';
import { ResonanceTip } from '../src/ui/resonance-card';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
beforeAll(() => { window.requestAnimationFrame = () => 0; (HTMLCanvasElement.prototype as unknown as { getContext: () => null }).getContext = () => null; });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

const L = new Doc().style.bondLength, C30 = Math.sqrt(3) / 2;
type A = [x: number, y: number, z?: number, more?: object];
type B = [a: number, b: number, order?: 1 | 2 | 3 | 1.5, display?: 'wedge' | 'hashWedge'];
/** Atoms in bond lengths, y up; bonds by the atoms' places in the list. */
function build(atoms: A[], bonds: B[]) {
  const doc = new Doc();
  const ids = doc.edit('build', () => {
    const at = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 - y * L, z, more).id);
    for (const [a, b, order = 1, display = 'solid'] of bonds) doc.addBond(at[a], at[b], order, display);
    return at;
  });
  return { doc, ids };
}
const minus = { charge: -1 }, plus = { charge: 1 };
const ring: A[] = Array.from({ length: 6 }, (_, k): A => [Math.cos((k * 60 + 30) * Math.PI / 180), Math.sin((k * 60 + 30) * Math.PI / 180)]);
const kekule: B[] = [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0]];
const res = (doc: Doc): Resonance => { const r = resonanceOf(doc, doc.atoms.keys()); if (typeof r === 'string') throw new Error(`no resonance structures: ${r}`); return r; };
const self = (d: Doc) => new Map([...d.atoms.keys()].map((id) => [id, id]));
/** An atom with ends round it. */
const star = (z: number, q: number, ends: A[], orders: (1 | 2)[]) => build([[0, 0, z, { charge: q }], ...ends], ends.map((_e, k): B => [0, k + 1, orders[k]]));
const acetate = () => build([[0, 0], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 8, minus]], [[0, 1], [1, 2, 2], [1, 3]]);
/** The other acetate structure, drawn over the first. */
function answer(doc: Doc, ids: number[]): void {
  doc.edit('answer', () => {
    doc.updateBond(doc.bondBetween(ids[1], ids[2])!.id, { order: 1 }); doc.updateBond(doc.bondBetween(ids[1], ids[3])!.id, { order: 2 });
    doc.updateAtom(ids[2], { charge: -1 }); doc.updateAtom(ids[3], { charge: 0 });
  });
}

describe('which structures are listed', () => {
  it('a sulfonate or sulfate drawn with single bonds and S²⁺ has its S=O structures', () => {
    const mesylate = res(star(16, 2, [[-1, 0], [1, 0, 8, minus], [0, 1, 8, minus], [0, -1, 8, minus]], [1, 1, 1, 1]).doc);
    const doubles = (r: Resonance) => r.list.map((c) => c.pi.reduce((t, n) => t + n, 0));
    expect(doubles(mesylate)).toEqual([0, 2, 2, 2]);
    expect(mesylate.list.every((c) => c.grade !== 'minor')).toBe(true);
    // (two S=O among four oxygens: six ways)
    expect(doubles(res(star(16, 2, [[-1, 0, 8, minus], [1, 0, 8, minus], [0, 1, 8, minus], [0, -1, 8, minus]], [1, 1, 1, 1]).doc))).toEqual([0, 2, 2, 2, 2, 2, 2]);
  });

  it('a carbonate drawn C⁺ with three O⁻ has all three C=O structures', () => {
    const r = res(star(6, 1, [[-1, 0, 8, minus], [0.5, C30, 8, minus], [0.5, -C30, 8, minus]], [1, 1, 1]).doc);
    expect(r.list.map((c) => c.grade)).toEqual(['minor', 'major', 'major', 'major']);
    expect(r.list[1].why).toContain('one of 3 equivalent');
  });

  it('nitrobenzene has both ring alternations with each way to draw the nitro group: four equivalent', () => {
    const r = res(build([...ring, [0, 2, 7, plus], [C30, 2.5, 8], [-C30, 2.5, 8, minus]], [...kekule, [1, 6], [6, 7, 2], [6, 8]]).doc);
    const major = r.list.filter((c) => c.grade === 'major');
    expect(major).toHaveLength(4);
    expect(major.every((c) => c.why.includes('one of 4 equivalent'))).toBe(true);
  });

  // no source needed: which of the listed structures fit in twelve; the ring's plus charge is why a nitro group directs meta
  it('several nitro groups don’t crowd out the structures with a plus on the ring', () => {
    const nitro = (at: number, n: number): [A[], B[]] => { const [x, y] = ring[at], u = (k: number, s: number, z: number, m: object): A => [k * x - s * y, k * y + s * x, z, m]; return [[u(2, 0, 7, plus), u(2.5, C30, 8, {}), u(2.5, -C30, 8, minus)], [[at, n], [n, n + 1, 2], [n, n + 2]]]; };
    const g = [nitro(0, 6), nitro(2, 9), nitro(4, 12)], r = res(build([...ring, ...g.flatMap((x) => x[0])], [...kekule, ...g.flatMap((x) => x[1])]).doc);
    const on = new Set(r.list.flatMap((c) => r.frame.sites.flatMap((s, i) => s.z === 6 && chargeOf(r.frame, c, i) > 0 ? [i] : [])));
    expect(on.size).toBe(3);
  });

  it('a sulfonamide drawn with S²⁺ has no S=N⁺ structure, as one drawn with S=O has none', () => {
    const r = res(star(16, 2, [[-1, 0], [1, 0, 8, minus], [0, 1, 8, minus], [0, -1, 7]], [1, 1, 1, 1]).doc);
    expect(r.list.some((c) => r.frame.sites.some((s, i) => s.z === 7 && chargeOf(r.frame, c, i) > 0))).toBe(false);
  });

  it('a urea with one N–D has the C=N structure of each nitrogen', () => {
    const urea = (d: boolean) => res(build([[0, 0], [0, 1, 8], [C30, -0.5, 7], [-C30, -0.5, 7], ...(d ? [[2 * C30, 0, 1, { isotope: 2 }] as A] : [])], [[0, 1, 2], [0, 2], [0, 3], ...(d ? [[2, 4] as B] : [])]).doc);
    const onN = (r: Resonance) => r.list.filter((c) => r.frame.sites.some((s, i) => s.z === 7 && chargeOf(r.frame, c, i) === 1)).length;
    expect([onN(urea(false)), onN(urea(true))]).toEqual([1, 2]);
    // (an ordinary hydrogen drawn out changes nothing)
    const shown = build([[0, 0], [0, 1, 8], [C30, -0.5, 7], [-C30, -0.5, 7], [2 * C30, 0, 1]], [[0, 1, 2], [0, 2], [0, 3], [2, 4]]).doc;
    expect(onN(res(shown))).toBe(1);
    // (nor with the label H, as a CDXML file gives it)
    shown.edit('label', () => { for (const a of shown.atoms.values()) if (a.z === 1) shown.updateAtom(a.id, { label: 'H' }); });
    expect(onN(res(shown))).toBe(1);
  });

  // no source needed: a bond of order 1½ with single bonds on both sides doesn't say whether it is single or double
  it('a six-membered ring with every other bond 1½ is not read as benzene', () => {
    const half = build(ring, [[0, 1, 1.5], [1, 2], [2, 3, 1.5], [3, 4], [4, 5, 1.5], [5, 0]]).doc;
    expect(resonanceOf(half, half.atoms.keys())).toBe('aromatic');
    const all = build(ring, [[0, 1, 1.5], [1, 2, 1.5], [2, 3, 1.5], [3, 4, 1.5], [4, 5, 1.5], [5, 0, 1.5]]).doc;
    expect(res(all).list).toHaveLength(2); // (benzene's two Kekulé structures: Clayden, as above)
    // nor is it taken for the right answer in Practice
    const { doc: benzene, ids } = build(ring, [[0, 1], [1, 2, 2], [2, 3], [3, 4, 2], [4, 5], [5, 0, 2]]), r = res(benzene);
    const answer = (orders: number[]) => { benzene.edit('answer', () => { orders.forEach((order, k) => benzene.updateBond(benzene.bondBetween(ids[k], ids[(k + 1) % 6])!.id, { order })); }); return checkAttempt(r, benzene, self(benzene)).ok; };
    expect(answer([1.5, 1, 1.5, 1, 1.5, 1])).toBe(false);
    expect(answer([2, 1, 2, 1, 2, 1])).toBe(true);
    // (one partial bond in a chain is read as before)
    const chain = build([[0, 0], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0]], [[0, 1], [1, 2, 1.5], [1, 3]]).doc;
    expect(res(chain).list).toHaveLength(2);
  });

  // no source needed: resonance structures are of one compound, whose configuration the flag states
  it('every structure keeps the chiral flag beside the first', () => {
    const { doc, ids } = build([[0, 0], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 8, minus], [-C30, 0.5, 9], [0, -1]], [[0, 1], [1, 2, 2], [1, 3], [0, 4, 1, 'wedge'], [0, 5]]);
    doc.edit('flag', () => { addChiralFlag(doc, ids, 'Absolute'); });
    const r = res(doc);
    expect(r.list.map((c) => [...drawLewis(r, c).shapes.values()].filter(isChiralFlag).length)).toEqual([1, 1]);
  });
});

describe('practice', () => {
  it('refuses the right electrons on other atoms: Et for the methyl, but not Me', () => {
    const { doc, ids } = acetate(), r = res(doc);
    answer(doc, ids);
    const said = (label: string | null) => { doc.edit('label', () => { doc.updateAtom(ids[0], { label }); }); return checkAttempt(r, doc, self(doc)); };
    expect(said(null).ok).toBe(true);
    expect(said('Me').ok).toBe(true);
    expect(said('CH3').ok).toBe(true);
    expect(said('Et')).toMatchObject({ ok: false, atoms: [ids[0]], text: expect.stringContaining('other atoms') });
  });

  it('tells labels with the same atoms joined another way apart, and takes one written another way', () => {
    const { doc, ids } = build([[0, 0, 6, { label: 'iPr' }], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 8, minus]], [[0, 1], [1, 2, 2], [1, 3]]), r = res(doc);
    answer(doc, ids);
    const said = (label: string) => { doc.edit('label', () => { doc.updateAtom(ids[0], { label }); }); return checkAttempt(r, doc, self(doc)).ok; };
    expect([said('iPr'), said('CHMe2'), said('nPr')]).toEqual([true, true, false]);
  });

  it('refuses a stereocenter turned over, and takes the same one drawn with the other wedge', () => {
    // (F, C and CO2 round the center; the hydrogen is not drawn)
    const { doc, ids } = build([[0, 0], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 8, minus], [-C30, 0.5, 9], [0, -1]], [[0, 1], [1, 2, 2], [1, 3], [0, 4, 1, 'wedge'], [0, 5]]), r = res(doc);
    answer(doc, ids);
    const f = doc.bondBetween(ids[0], ids[4])!.id, c = doc.bondBetween(ids[0], ids[5])!.id;
    const said = (onF: 'solid' | 'wedge' | 'hashWedge', onC: 'solid' | 'wedge' | 'hashWedge') => { doc.edit('wedge', () => { doc.updateBond(f, { display: onF }); doc.updateBond(c, { display: onC }); }); return checkAttempt(r, doc, self(doc)); };
    expect(said('wedge', 'solid').ok).toBe(true);
    expect(said('solid', 'wedge').ok).toBe(true);
    expect(said('hashWedge', 'solid')).toMatchObject({ ok: false, atoms: [ids[0]], text: expect.stringContaining('stereocenter') });
  });

  // no source needed: ten valence electrons, C≡O with charges or C=O with six on carbon
  it('takes the C=O form of carbon monoxide, its carbon written C or not', () => {
    const { doc, ids } = build([[0, 0, 6, minus], [1, 0, 8, plus]], [[0, 1, 3]]), r = res(doc);
    expect(checkAttempt(r, drawLewis(r, r.list[1]), self(doc))).toMatchObject({ ok: true, match: 1 });
    doc.edit('bare', () => { for (const id of ids) doc.updateAtom(id, { charge: 0 }); doc.updateBond(doc.bondBetween(ids[0], ids[1])!.id, { order: 2 }); });
    expect(checkAttempt(r, doc, self(doc))).toMatchObject({ ok: true, match: 1 });
    // (formaldehyde's own carbon keeps its two hydrogens)
    const h2co = build([[0, 0], [1, 0, 8]], [[0, 1, 2]]).doc;
    expect(res(h2co).list.map((c) => c.grade)).toEqual(['major', 'minor']);
  });

  it('refuses a sulfoxide turned over, its answer drawn with S=O', () => {
    const { doc, ids } = build([[0, 0, 16, plus], [0, 1, 8, minus], [-C30, -0.5], [C30, -0.5], [2 * C30, 0]], [[0, 1], [0, 2, 1, 'wedge'], [0, 3], [3, 4]]), r = res(doc);
    doc.edit('answer', () => { doc.updateBond(doc.bondBetween(ids[0], ids[1])!.id, { order: 2 }); for (const id of ids.slice(0, 2)) doc.updateAtom(id, { charge: 0 }); });
    expect(checkAttempt(r, doc, self(doc)).ok).toBe(true);
    doc.edit('turn', () => { doc.updateBond(doc.bondBetween(ids[0], ids[2])!.id, { display: 'hashWedge' }); });
    expect(checkAttempt(r, doc, self(doc))).toMatchObject({ ok: false, atoms: [ids[0]] });
  });

  it('does not call S⁺–O⁻ for one S=O of a sulfonate less important', () => {
    const { doc, ids } = star(16, 0, [[-1, 0], [1, 0, 8], [0, 1, 8], [0, -1, 8, minus]], [1, 2, 2, 1]), r = res(doc);
    doc.edit('answer', () => { doc.updateBond(doc.bondBetween(ids[0], ids[2])!.id, { order: 1 }); doc.updateAtom(ids[0], { charge: 1 }); doc.updateAtom(ids[2], { charge: -1 }); });
    const v = checkAttempt(r, doc, self(doc));
    expect(v.ok).toBe(true);
    expect(v.text).toContain('still argued about');
    expect(v.text).not.toContain('less important');
  });

  // no source needed: the arrows on the page are counted
  it('a second hint takes the place of the first, and leaves an arrow changed by hand', () => {
    const { doc } = acetate(), r = res(doc), flows = arrowsBetween(r.frame, r.list[0], r.list[1])!;
    const old: place.Hint[] = [], again = () => { const made = place.drawHint(doc, flows, plainMeasure, old); old.push(made); return made.arrows; };
    for (let k = 0; k < 3; k++) again();
    expect(doc.arrows.size).toBe(2);
    // (after Undo, and once the structure has moved)
    doc.undo();
    again();
    expect(doc.arrows.size).toBe(2);
    doc.edit('move', () => transform(doc, snapshot(doc, { atoms: new Set(doc.atoms.keys()), bonds: new Set(doc.bonds.keys()), captions: new Set(), arrows: new Set(doc.arrows.keys()), shapes: new Set(doc.shapes.keys()) }, plainMeasure(doc)), (p) => ({ x: p.x + 31, y: p.y - 7 })));
    const last = again();
    expect(doc.arrows.size).toBe(2);
    doc.edit('bend', () => { doc.updateArrow(last[0].id, { sweep: 33 }); });
    place.drawHint(doc, flows, plainMeasure, old);
    expect(doc.arrows.size).toBe(3);
    doc.undo();
    expect(doc.arrows.size).toBe(2);
  });

  it('a hint takes the lone pair the last one drew with it, but not one drawn by hand', () => {
    // (a guanidinium: each other structure has its arrow from another nitrogen's pair)
    const { doc } = star(6, 0, [[0, 1, 7, plus], [C30, -0.5, 7], [-C30, -0.5, 7]], [2, 1, 1]), r = res(doc);
    const pairs = () => [...doc.shapes.values()].filter((x) => x.symbol === 'LonePair').length;
    const old: place.Hint[] = [], to = (k: number) => { old.push(place.drawHint(doc, arrowsBetween(r.frame, r.list[0], r.list[k])!, plainMeasure, old)); };
    to(1);
    expect([doc.arrows.size, pairs()]).toEqual([2, 1]);
    to(2);
    expect([doc.arrows.size, pairs()]).toEqual([2, 1]);
    // (an arrow bent by hand stays, with its pair)
    doc.edit('bend', () => { for (const a of old[1].arrows) doc.updateArrow(a.id, { sweep: 33, bez: undefined }); });
    to(1);
    expect([doc.arrows.size, pairs()]).toEqual([4, 2]);
  });
});

describe('the card, Draw and the tooltip', () => {
  it('a guanidinium’s hybrid of two of its three structures has two partial bonds', () => {
    const r = res(star(6, 0, [[0, 1, 7, plus], [C30, -0.5, 7], [-C30, -0.5, 7]], [2, 1, 1]).doc);
    const partial = (of: Lewis[]) => [...hybridDrawing(r, of).bonds.values()].filter((b) => b.hybrid).length;
    expect(r.list).toHaveLength(3);
    expect([partial(r.list), partial(r.list.slice(0, 2))]).toEqual([3, 2]);
  });

  // no source needed: two pieces of text are apart where their boxes are
  it('labels under the structures keep clear of text already there', () => {
    const { doc } = acetate();
    const cap = doc.edit('caption', () => doc.addCaption({ x: 200 + 0.6 * L, y: 200 + 1.4 * L, runs: [{ text: '(a)' }], justify: 'left' }));
    const r = res(doc);
    place.drawResonance(doc, r, r.list, { labels: true }, plainMeasure);
    const m = plainMeasure(doc), a = m.captionBox(doc.captions.get(cap.id)!);
    const words = [...doc.captions.values()].filter((c) => c.id !== cap.id);
    expect(words).toHaveLength(2);
    for (const c of words) { const b = m.captionBox(c); expect(a.x2 > b.x1 && a.x1 < b.x2 && a.y2 > b.y1 && a.y1 < b.y2).toBe(false); }
  });

  // no source needed: the ring is symmetric, so its arrows are too
  it('the three arrows round a benzene ring are one arrow turned, and don’t touch', () => {
    const { doc } = build([...ring, [0, 2]], [...kekule, [1, 6]]), r = res(doc);
    place.drawResonance(doc, r, r.list, {}, plainMeasure);
    const lines = [...doc.arrows.values()].filter((a) => a.tailStyle === 'none').map((a) => arrowPath(a, 40));
    expect(lines).toHaveLength(3);
    // (the ring the arrows are on: their middle is its middle)
    const mean = (n: number[]) => n.reduce((t, x) => t + x, 0) / n.length;
    const c = { x: mean(lines.map((l) => l[20].x)), y: mean(lines.map((l) => l[20].y)) };
    const turned = (p: Vec, sin: number): Vec => ({ x: c.x - (p.x - c.x) / 2 - (p.y - c.y) * sin, y: c.y + (p.x - c.x) * sin - (p.y - c.y) / 2 });
    for (const sin of [C30, -C30]) expect(lines.some((l) => l.every((p, i) => dist(p, turned(lines[0][i], sin)) < 0.01 * L))).toBe(true);
    for (let i = 0; i < 3; i++) for (let j = 0; j < i; j++) expect(Math.min(...lines[i].flatMap((p) => lines[j].map((q) => dist(p, q))))).toBeGreaterThan(0.2 * L);
  });

  // no source needed: 8 structures are drawn and the rest counted
  it('the tooltip says how many structures it leaves out', async () => {
    vi.useFakeTimers();
    const shown = async (d: Doc): Promise<[string, number]> => {
      const r = res(d), tip = new ResonanceTip(async () => r, { measure: plainMeasure, paint: () => undefined });
      tip.enabled = true;
      tip.over({ atom: 1, key: 'a', x: 10, y: 10 });
      await vi.advanceTimersByTimeAsync(1000);
      return [[...document.querySelectorAll('.reso-tip')].pop()!.textContent!, r.list.length];
    };
    expect(await shown(acetate().doc)).toEqual(['', 2]);
    const dinitro = build([...ring, [0, 2, 7, plus], [C30, 2.5, 8], [-C30, 2.5, 8, minus], [0, -2, 7, plus], [C30, -2.5, 8], [-C30, -2.5, 8, minus]], [...kekule, [1, 6], [6, 7, 2], [6, 8], [4, 9], [9, 10, 2], [9, 11]]).doc;
    const [text, n] = await shown(dinitro);
    expect(n).toBeGreaterThan(8);
    expect(text.startsWith(`${n - 8} more structure`)).toBe(true);
  });

  // no source needed: what Lock Structures holds
  it('Lock Structures holds Draw and Practice, and lets the card show', () => {
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n'), at = main.indexOf('function lockedCommand(');
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    const locked = new Function('editor', 'doc', `${js}; return lockedCommand;`)({ sel: { atoms: new Set(), bonds: new Set() }, hasSelection: () => false, wholeDrawingFragments: () => [] }, { atoms: new Set([1]) }) as (n: string) => boolean;
    expect(['draw-resonance', 'practice-resonance', 'resonance-structures'].map(locked)).toEqual([true, true, false]);
    // (and the card's own buttons ask the same)
    const card = main.slice(main.indexOf('function previewResonance('), main.indexOf('function practiceResonance('));
    expect(card).toContain("held('draw-resonance')");
    expect(card).toContain("held('practice-resonance')");
    // (turning it on ends a Practice that is open)
    const lock = main.indexOf('function toggleStructureLock(');
    expect(main.slice(lock, main.indexOf('\n}\n', lock))).toContain('closeResonanceCard()');
  });
});
