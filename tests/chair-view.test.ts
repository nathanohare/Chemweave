// @vitest-environment jsdom
//
// Chairs seen as Newman projections and put on the drawing. What is gauche and what is anti is geometry any
// textbook gives: an axial group is gauche to the ring down both bonds beside it and an equatorial one is anti;
// trans-1,2 groups are anti when diaxial and gauche when diequatorial, cis-1,2 ones gauche in both chairs.

import { beforeAll, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { Doc } from '../src/model';
import { addMolfile } from '../src/io/chem-formats';
import { chairRings, chairWork, isAxial, readChair, type ChairRing } from '../src/chem/chair-energy';
import { across, firstBond, joints, pairsDown, seenDown, viewOf } from '../src/chem/chair-view';
import { chairsDrawing } from '../src/chem/chair-insert';
import { chairsWithNewman, drawDownBond, drawWholeRing } from '../src/design/chair-newman';
import { DEFAULT_CHAIR_PREFS, parseChairPrefs } from '../src/chem/chair-prefs';
import { DEFAULT_NEWMAN_PREFS } from '../src/design/newman-prefs';
import { chairSvg, firstChair } from '../src/ui/chair-svg';
import type { Measure } from '../src/editor/arrange';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);

function drawn(smi: string): Doc {
  const m = RDKit.get_mol(smi);
  m.set_new_coords(true);
  const doc = new Doc();
  doc.bulk(() => addMolfile(doc, m.get_molblock(), 200, 200));
  m.delete();
  return doc;
}
function chairOf(doc: Doc, atoms: ReadonlySet<number> = new Set(doc.atoms.keys())): ChairRing {
  const got = readChair(doc, chairRings(doc, atoms)[0]);
  if ('why' in got) throw new Error(got.why);
  return got.chair;
}
// a measure that says each letter is 6 wide
const measure = { captionBox: (c: { x: number; y: number; runs: { text: string }[]; justify?: string }) => { const w = 6 * c.runs.reduce((s, r) => s + r.text.length, 0), x = c.justify === 'center' ? c.x - w / 2 : c.x; return { x1: x, y1: c.y - 8, x2: x + w, y2: c.y + 2 }; } } as unknown as Measure;

const T12 = 'C[C@@H]1CCCC[C@H]1C', C12 = 'C[C@H]1CCCC[C@H]1C', C13 = 'C[C@H]1CCC[C@@H](C)C1';
const EVERY = [0, 1, 2, 3, 4, 5].flatMap((f) => [1, 5].map((d) => ({ f, b: (f + d) % 6 })));

describe('a chair down one of its bonds', () => {
  it('is staggered down every bond, each carbon’s bonds 120° apart, the axial ones upright and opposite', () => {
    const r = chairOf(drawn(T12));
    for (const chair of [0, 1]) for (const v of EVERY) {
      const s = seenDown(r, chair, v), sorted = (x: typeof s.front) => x.map((g) => g.angle).sort((p, q) => p - q);
      expect([sorted(s.front), sorted(s.back)].sort((p, q) => p[0] - q[0])).toEqual([[0, 120, 240], [60, 180, 300]]);
      expect(s.front.concat(s.back).filter((g) => g.kind === 'ax').map((g) => g.angle).sort((p, q) => p - q)).toEqual([0, 180]);
      // the rest of the ring: gauche (60° apart), as every ring torsion of a chair is
      const [p, q] = [s.front, s.back].map((x) => x.find((g) => g.kind === 'ring')!.angle);
      expect(Math.min((p - q + 360) % 360, (q - p + 360) % 360)).toBe(60);
    }
  });

  it('trans-1,2-dimethyl is anti diaxial and gauche diequatorial; cis is gauche in both', () => {
    for (const [smi, want] of [[T12, ['anti', 'gauche']], [C12, ['gauche', 'gauche']]] as const) {
      const r = chairOf(drawn(smi)), v = firstBond(r);
      const names = [0, 1].map((c) => pairsDown(r, c, v)[0].name).sort();
      expect(names).toEqual(want);
    }
  });

  it('an axial group is gauche to the ring down both bonds beside it, an equatorial one anti', () => {
    const r = chairOf(drawn('CC1CCCCC1')), [row] = chairWork(r).rows;
    for (const chair of [0, 1]) for (const again of [false, true]) {
      const g = r.groups[0], [pair] = pairsDown(r, chair, viewOf(r, row, again));
      expect(pair.name).toBe(isAxial(chair, g.pos, g.up) ? 'gauche' : 'anti');
      expect(pair.back.kind).toBe('ring');
    }
    expect(viewOf(r, row).b).not.toBe(viewOf(r, row, true).b);
  });

  it('keeps the handedness: Cl, ring, H run clockwise seen from C1 of a (1R)-1-chloro-2-methyl ring', () => {
    // By the CIP rules at C1: Cl > C2 (C,C,H) > C6 (C,H,H) > H (IUPAC 2013, P-92). R is clockwise 1, 2, 3 with 4
    // away; with C2 (priority 2) away instead, that is the same as 1, 3, 4 clockwise: Cl, C6, H.
    for (const smi of ['Cl[C@@H]1CCCC[C@H]1C', 'Cl[C@H]1CCCC[C@H]1C']) {
      const m = RDKit.get_mol(smi), cip = JSON.parse(m.get_stereo_tags()).CIP_atoms.find(([i]: [number, string]) => i === 1)[1];
      m.delete();
      const r = chairOf(drawn(smi)), cl = r.groups.find((g) => g.label === 'Cl')!, me = r.groups.find((g) => g.label === 'CH3')!;
      for (const chair of [0, 1]) {
        const { front } = seenDown(r, chair, { f: cl.pos, b: me.pos });
        const at = front.find((s) => s.group !== undefined)!.angle, ring = front.find((s) => s.kind === 'ring')!.angle;
        expect((ring - at + 360) % 360, `${smi} chair ${chair}`).toBe(cip === '(R)' ? 120 : 240);
      }
    }
  });

  it('a 1,3-diaxial cost looks down the two parallel bonds the groups are in front of', () => {
    const r = chairOf(drawn(C13)), row = chairWork(r).rows.find((x) => x.kind === 'diaxial')!, v = viewOf(r, row), w = across(v);
    expect(v.whole).toBe(true);
    expect([v.f, w.f].sort()).toEqual(row.of.map((i) => r.groups[i].pos).sort());
    expect(new Set([v.f, v.b, w.f, w.b, joints(v).front, joints(v).back]).size).toBe(6);
    for (const x of EVERY) expect(across(across(x))).toEqual(x);
    // both axial groups on the same side in the diaxial chair
    const c = row.cost[0] ? 0 : 1, up = [v, w].map((x) => seenDown(r, c, x).front.find((s) => s.kind === 'ax')!);
    expect(up.map((s) => s.group !== undefined)).toEqual([true, true]);
    expect(up[0].angle).toBe(up[1].angle);
  });

  it('the pictures say what they show: number labels, one circle or two, and an arc only for gauche', () => {
    const r = chairOf(drawn(T12)), v = firstBond(r);
    for (const chair of [0, 1]) {
      const one = new Doc(), two = new Doc(), [pair] = pairsDown(r, chair, v);
      one.edit('x', () => drawDownBond(one, measure, r, chair, v, undefined, pair));
      two.edit('x', () => drawWholeRing(two, measure, r, chair, v));
      const texts = (d: Doc) => [...d.captions.values()].map((c) => c.runs.map((x) => x.text).join('')).filter((t) => /^C\d$/.test(t)).sort();
      expect(texts(one)).toEqual(['C3', 'C6']);
      expect(texts(two)).toEqual(['C3', 'C6']);
      expect([one, two].map((d) => [...d.shapes.values()].filter((s) => s.kind === 'oval').length)).toEqual([1, 2]);
      expect(one.arrows.size).toBe(pair.name === 'gauche' ? 2 : 1);
    }
  });
});

describe('chairs put on the drawing', () => {
  it('are the same compound: every group on the face it was on, one chair each', () => {
    for (const smi of [T12, C12, C13, 'Cl[C@@H]1CCCC[C@H]1C', 'CC1CCCCC1', 'CC(C)(C)[C@H]1CC[C@@H](O)CC1']) {
      const doc = drawn(smi), r = chairOf(doc), got = chairsDrawing(doc, r, [0, 1], measure);
      expect(got, smi).not.toBeNull();
      const canon = (d: Doc, ring: ChairRing) => ring.groups.map((g) => `${g.loc}${g.key}${g.up === ring.groups[0].up}`).join(' ');
      const read = got!.ids.map((ids) => chairOf(got!.doc, new Set(ids.values())));
      for (const x of read) expect(canon(got!.doc, x), smi).toBe(canon(doc, r));
      const upright = (x: ChairRing) => x.groups.filter((g) => isAxial(x.drawn!, g.pos, g.up)).map((g) => g.label).join();
      expect(read.map(upright), smi).toEqual([0, 1].map((c) => r.groups.filter((g) => isAxial(c, g.pos, g.up)).map((g) => g.label).join()));
    }
  });

  it('come with their projections, ones the Newman tool can restyle', () => {
    const doc = drawn(T12), r = chairOf(doc);
    const got = chairsWithNewman(doc, r, [0, 1], { ...firstBond(r), whole: false }, DEFAULT_NEWMAN_PREFS, measure)!;
    const made = [...got.shapes.values()].flatMap((s) => (s.newman ? [s.newman] : []));
    expect(made).toHaveLength(2);
    expect(made.every((d) => d.link === undefined && d.front.length === 3 && d.back.length === 3)).toBe(true);
    expect(chairsWithNewman(doc, r, [0, 1], { ...firstBond(r), whole: true }, DEFAULT_NEWMAN_PREFS, measure)).not.toBeNull();
  });

  it('keep R and S as read from the ring, whichever style they are turned into', () => {
    // (the ring cut open for a sawhorse ranks its ends differently, so they must not be read again)
    const doc = drawn(T12), r = chairOf(doc), v = firstBond(r);
    const centres = (rs?: (atom: number) => string | undefined) => [...chairsWithNewman(doc, r, [0, 1], { ...v, whole: false }, DEFAULT_NEWMAN_PREFS, measure, rs)!.shapes.values()].flatMap((s) => (s.newman ? [s.newman.centres!.map((c) => c.rs)] : []));
    expect(centres((id) => (id === r.atoms[v.f] ? 'R' : 'S'))).toEqual([['R', 'S'], ['R', 'S']]);
    expect(centres()).toEqual([[undefined, undefined], [undefined, undefined]]);
  });

  it('leave room for two whole rings side by side', () => {
    for (const smi of ['C[C@H]1CCC[C@@H](C)[C@H]1O', 'CCCCCCCC[C@H]1CC[C@@H](CCCCCCCC)CC1']) for (const v of EVERY) {
      const doc = drawn(smi), r = chairOf(doc);
      const got = chairsWithNewman(doc, r, [0, 1], { ...v, whole: true }, DEFAULT_NEWMAN_PREFS, measure)!;
      const caps = [...got.captions.values()], boxes = caps.map((c) => measure.captionBox(c)), names = boxes.filter((_, i) => caps[i].runs.some((x) => x.text.includes('→'))), mid = names.reduce((s, b) => s + b.x1 + b.x2, 0) / 4;
      expect(names).toHaveLength(2);
      const left = Math.max(...boxes.filter((b) => b.x1 + b.x2 < 2 * mid).map((b) => b.x2)), right = Math.min(...boxes.filter((b) => b.x1 + b.x2 >= 2 * mid).map((b) => b.x1));
      expect(right - left, JSON.stringify(v)).toBeGreaterThan(0);
    }
  });
});

describe('the pictures and settings of the Chairs tab', () => {
  it('draws the eye and the bonds to click only when asked, and both bonds for the whole ring', () => {
    const r = chairOf(drawn(T12)), look = { axialH: true, contacts: true, numbers: true }, v = firstBond(r);
    const count = (svg: string, what: string) => svg.split(what).length - 1;
    expect(count(chairSvg(r, 0, look, ''), 'cc-eye"')).toBe(0);
    for (const chair of [firstChair(r), 1 - firstChair(r)]) for (const x of EVERY) {
      const svg = chairSvg(r, chair, { ...look, seen: { ...x, whole: false }, pick: true }, '');
      expect(count(svg, 'cc-eye"')).toBe(1);
      expect(count(svg, 'cc-seen')).toBe(1);
      expect(count(svg, 'cc-pick')).toBe(12);
      expect(svg).not.toMatch(/NaN|undefined|Infinity/);
    }
    expect(count(chairSvg(r, 0, { ...look, seen: { ...v, whole: true } }, ''), 'cc-seen')).toBe(2);
  });

  it('keeps the values typed and drops what makes no sense', () => {
    const own = { 'a:CH3': 1.8, 'gauche:CH3|CH3': 0.9, 'x:y': 3, 'a:OH': 99, 'a:F': 'no' };
    expect(parseChairPrefs({ open: true, celsius: 4000, costs: 'yes', own })).toEqual({ ...DEFAULT_CHAIR_PREFS, open: true, own: { 'a:CH3': 1.8, 'gauche:CH3|CH3': 0.9 } });
    expect(parseChairPrefs(null)).toEqual(DEFAULT_CHAIR_PREFS);
  });
});
