// @vitest-environment jsdom
//
// Resonance structures: which ones are found, how they are graded, the curved arrows between them,
// the set Draw places, and what practice mode says about a wrong one. The structures are built here.
//
// Which structures a molecule has, and the order of the rules that rank them (octets first, then
// charge separation, then where the charges sit), are those of organic chemistry textbooks:
// J. Clayden, N. Greeves, S. Warren, Organic Chemistry, 2nd ed., Oxford 2012, ch. 7 (allyl, amide,
// carboxylate, nitro group, benzene); IUPAC Gold Book, "resonance", R05326, and "contributing
// structure", C01309. Kekulé structure counts: S. J. Cyvin, I. Gutman, Kekulé Structures in
// Benzenoid Hydrocarbons, Springer 1988 (naphthalene 3, anthracene 4, phenanthrene 5, coronene 20).

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { dist } from '../src/geom';
import { implicitHydrogens } from '../src/chem/elements';
import { headBend } from '../src/objects';
import { plainMeasure } from '../src/chem/reaction';
import { endAt, startAt } from '../src/chem/arrow-ends';
import { pushArrow } from '../src/chem/mechanism';
import { arrowsBetween, chargeOf, drawLewis, gradeOne, resonanceOf, type NoResonance, type Resonance } from '../src/chem/resonance';
import { checkAttempt, hintFor, matchAtoms } from '../src/chem/resonance-check';
import { contributorDrawing, hybridDrawing } from '../src/chem/resonance-draw';
import { drawHint, drawResonance, placePracticeCopy } from '../src/editor/resonance-place';
import { snapshot, transform, type Selection } from '../src/editor/arrange';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { hybridsOnPage } from '../src/chem/hybrid';

// (hybrids on the page are not offered yet: chem/hybrid.ts; what they do there is tested all the same)
hybridsOnPage.allowed = true;

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
beforeAll(() => { window.requestAnimationFrame = () => 0; });

const L = new Doc().style.bondLength;
type A = [x: number, y: number, z?: number, more?: object];
type B = [a: number, b: number, order?: 1 | 2 | 3 | 1.5];
/** Atoms in bond lengths, y up; bonds by the atoms' places in the list. */
function build(atoms: A[], bonds: B[]) {
  const doc = new Doc();
  const ids = doc.edit('build', () => {
    const at = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 - y * L, z, more).id);
    for (const [a, b, order = 1] of bonds) doc.addBond(at[a], at[b], order);
    return at;
  });
  return { doc, ids };
}
const C30 = Math.sqrt(3) / 2;
const hexagon = (cx = 0, cy = 0): A[] => Array.from({ length: 6 }, (_, k): A => [cx + Math.cos((k * 60 + 30) * Math.PI / 180), cy + Math.sin((k * 60 + 30) * Math.PI / 180)]);
const kekule: B[] = [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0]];
const res = (doc: Doc, ids: number[] = [...doc.atoms.keys()]): Resonance => {
  const r = resonanceOf(doc, ids);
  if (typeof r === 'string') throw new Error(`no resonance structures: ${r}`);
  return r;
};
/** Each structure's charges as "O−1 C+1", by element, in the order of the list. */
const NAME: Record<number, string> = { 6: 'C', 7: 'N', 8: 'O', 16: 'S' };
const charges = (r: Resonance): string[] => r.list.map((c) => r.frame.sites.map((s, i) => [s.z, chargeOf(r.frame, c, i)]).filter(([, q]) => q).map(([z, q]) => `${NAME[z]}${q > 0 ? '+' : '−'}${Math.abs(q)}`).sort().join(' '));
const grades = (r: Resonance) => r.list.map((c) => c.grade);

const acetate = () => build([[0, 0], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 8, { charge: -1 }]], [[0, 1], [1, 2, 2], [1, 3]]);
const acetamide = () => build([[0, 0], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 7]], [[0, 1], [1, 2, 2], [1, 3]]);
const acrolein = () => build([[0, 0, 8], [C30, 0.5], [2 * C30, 0], [3 * C30, 0.5]], [[0, 1, 2], [1, 2], [2, 3, 2]]);

describe('which resonance structures a molecule has', () => {
  it('allyl cation: two equivalent, the charge on either end', () => {
    const r = res(build([[0, 0], [C30, 0.5], [2 * C30, 0, 6, { charge: 1 }]], [[0, 1, 2], [1, 2]]).doc);
    expect(grades(r)).toEqual(['equivalent', 'equivalent']);
    expect(charges(r)).toEqual(['C+1', 'C+1']);
  });

  it('an allyl radical moves one electron at a time, with fishhooks', () => {
    const r = res(build([[0, 0], [C30, 0.5], [2 * C30, 0, 6, { radical: 'doublet' }]], [[0, 1, 2], [1, 2]]).doc);
    expect(r.list).toHaveLength(2);
    const flows = arrowsBetween(r.frame, r.list[0], r.list[1])!;
    expect(flows).toHaveLength(3);
    expect(flows.every((f) => f.k === 1)).toBe(true);
    const drawn = contributorDrawing(r, r.list[0], r.list[1]);
    expect([...drawn.arrows.values()].every((a) => a.headStyle === 'halfLeft' || a.headStyle === 'halfRight')).toBe(true);
    // (the barb on the outside of the curve)
    expect([...drawn.arrows.values()].every((a) => (a.headStyle === 'halfLeft') === (headBend(a) >= 0))).toBe(true);
  });

  it('acetate: two equivalent structures and never a carbon with six electrons', () => {
    const r = res(acetate().doc);
    expect(grades(r)).toEqual(['equivalent', 'equivalent']);
    expect(charges(r)).toEqual(['O−1', 'O−1']);
  });

  it('an amide: the neutral structure major, C=N⁺ with O⁻ minor, and why', () => {
    const r = res(acetamide().doc);
    expect(grades(r)).toEqual(['major', 'minor']);
    expect(charges(r)).toEqual(['', 'N+1 O−1']);
    expect(r.list[1].why).toMatch(/charge separation/);
  });

  it('an enolate: the minus on O major, on C minor', () => {
    const r = res(build([[0, 0, 8, { charge: -1 }], [C30, 0.5], [2 * C30, 0]], [[0, 1], [1, 2, 2]]).doc);
    expect(charges(r)).toEqual(['O−1', 'C−1']);
    expect(grades(r)).toEqual(['major', 'minor']);
    expect(r.list[1].why).toBe('The negative charge is on carbon, which is less electronegative than oxygen.');
  });

  it('an enone has its plus on the carbonyl carbon and on the β carbon', () => {
    const { doc, ids } = acrolein(), r = res(doc);
    const plus = r.list.flatMap((c) => r.frame.sites.flatMap((s, i) => chargeOf(r.frame, c, i) > 0 ? [s.id] : []));
    expect(plus.sort()).toEqual([ids[1], ids[3]].sort());
    expect(grades(r)).toEqual(['major', 'minor', 'minor']);
  });

  it('phenol: O⁺ with the minus on both ortho carbons and the para carbon, never meta', () => {
    const { doc, ids } = build([...hexagon(), [2 * C30, 1, 8]], [...kekule, [0, 6]]), r = res(doc);
    const minus = new Set(r.list.flatMap((c) => r.frame.sites.flatMap((s, i) => chargeOf(r.frame, c, i) < 0 ? [s.id] : [])));
    expect(minus).toEqual(new Set([ids[1], ids[5], ids[3]]));
  });

  // The ranking rules, in order: octets, charge separation, where the charges are (R. B. Grossman, The Art of Writing
  // Reasonable Organic Reaction Mechanisms, 3rd ed., 2019, section 1.1.1; P. H. Scudder, Electron Flow in Organic
  // Chemistry, 2nd ed., 2013, section 1.3), then double bonds within the second row and aromatic rings (S. Hardinger,
  // Illustrated Glossary of Organic Chemistry, UCLA, "Resonance contributor preference rules").
  /** The charges of the major structures. */
  const major = (r: Resonance) => charges(r).filter((_q, k) => r.list[k].grade !== 'minor');

  it('octets come before charge separation: MeO–CH2+ and an aminoborane share the heteroatom’s pair', () => {
    expect(major(res(build([[0, 0], [C30, 0.5, 8], [2 * C30, 0, 6, { charge: 1 }]], [[0, 1], [1, 2]]).doc))).toEqual(['O+1']);
    const r = res(build([[0, 0], [C30, 0.5, 5], [C30, 1.5], [2 * C30, 0, 7], [2 * C30, -1], [3 * C30, 0.5]], [[0, 1], [1, 2], [1, 3], [3, 4], [3, 5]]).doc);
    const best = r.list.find((c) => c.grade === 'major')!;
    expect(best.drawn).toBeFalsy();
    expect(best.pi.reduce((t, n) => t + n, 0)).toBe(1);
  });

  it('boron trifluoride is best with six electrons on boron and no charges', () => {
    const r = res(build([[0, 0, 5], [0, 1, 9], [C30, -0.5, 9], [-C30, -0.5, 9]], [[0, 1], [0, 2], [0, 3]]).doc);
    expect(r.list.find((c) => c.drawn)!.grade).toBe('major');
    expect(r.list.filter((c) => c.grade === 'major')).toHaveLength(1);
  });

  it('a thiocarboxylate has its minus on sulfur and keeps C=O', () => {
    // (the larger atom carries a minus better: J. Ashenhurst, Master Organic Chemistry, "Evaluating Resonance Forms")
    const r = res(build([[0, 0], [C30, 0.5], [C30, 1.5, 8, { charge: -1 }], [2 * C30, 0, 16]], [[0, 1], [1, 2], [1, 3, 2]]).doc);
    expect(major(r)).toEqual(['S−1']);
    expect(charges(r)).toContain('O−1');
  });

  it('a phenoxyl radical keeps its benzene ring in the major structures', () => {
    const { doc, ids } = build([...hexagon(), [2 * C30, 1, 8, { radical: 'doublet' }]], [...kekule, [0, 6]]), r = res(doc);
    const o = r.frame.at.get(ids[6])!;
    for (const c of r.list) if (c.grade !== 'minor') expect(c.nb[o] % 2).toBe(1);
  });

  it('a minor structure that makes a ring aromatic says so: cyclopropenone, and not acrolein', () => {
    // (Hückel’s 4n + 2 rule, IUPAC Gold Book, https://goldbook.iupac.org/terms/view/H02867)
    const r = res(build([[0, 0, 8], [1, 0], [1 + C30, 0.5], [1 + C30, -0.5]], [[0, 1, 2], [1, 2], [2, 3, 2], [3, 1]]).doc);
    expect(r.list.filter((c) => c.grade === 'minor').length).toBeGreaterThan(0);
    for (const c of r.list) if (c.grade === 'minor') expect(c.why).toMatch(/makes a ring aromatic/);
    for (const c of res(acrolein().doc).list) expect(c.why).not.toMatch(/aromatic/);
  });

  it('nitrobenzene: the plus on ortho and para carbons', () => {
    const { doc, ids } = build([...hexagon(), [2 * C30, 1, 7, { charge: 1 }], [2 * C30, 2, 8], [3 * C30, 0.5, 8, { charge: -1 }]], [...kekule, [0, 6], [6, 7, 2], [6, 8]]), r = res(doc);
    const plus = new Set(r.list.flatMap((c) => r.frame.sites.flatMap((s, i) => s.z === 6 && chargeOf(r.frame, c, i) > 0 ? [s.id] : [])));
    expect(plus).toEqual(new Set([ids[1], ids[5], ids[3]]));
  });

  it('naphthalene has its three Kekulé structures, and coronene five of its twenty with a note', () => {
    const naph = build([...hexagon(), ...[[2, 0], [3, 0]].flatMap(() => [])], kekule);
    expect(res(naph.doc).list).toHaveLength(2); // (benzene)
    // naphthalene: rings side by side, sharing the bond of atoms 0 and 5
    const w = 2 * C30;
    const ten = build([...hexagon(), [w, 1], [w + C30, 0.5], [w + C30, -0.5], [w, -1]], [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0], [0, 6], [6, 7, 2], [7, 8], [8, 9, 2], [9, 5]]);
    expect(res(ten.doc).list).toHaveLength(3);
    const r = res(coronene());
    expect(r.list).toHaveLength(5);
    expect(r.notes.join(' ')).toContain('can alternate in 20 ways; 5 are shown');
  });

  it.each<[string, () => Doc, NoResonance]>([
    ['ethane', () => build([[0, 0], [1, 0]], [[0, 1]]).doc, 'none'],
    ['butadiene (its other structures have charges on carbon)', () => build([[0, 0], [C30, 0.5], [2 * C30, 0], [3 * C30, 0.5]], [[0, 1, 2], [1, 2], [2, 3, 2]]).doc, 'none'],
    ['a carbon with five bonds', () => build([[0, 0, 6, { charge: 0 }], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 8]], [[0, 1], [1, 2, 2], [1, 3, 2]]).doc, 'none'],
  ])('%s has none', (_name, make, why) => {
    const doc = make(), r = resonanceOf(doc, doc.atoms.keys());
    expect(typeof r).toBe('string');
    if (why !== 'none') expect(r).toBe(why);
  });

  it('never puts a double bond at a bridgehead (Bredt’s rule; F. S. Fawcett, Chem. Rev. 1950, 47, 219)', () => {
    // norbornan-2-one's enolate towards C1, the bridgehead: a carbanion there can't share with C=O
    const { doc } = build([[0, 0, 6, { charge: -1 }], [1, 0.5], [2, 0.5], [3, 0], [2, -0.7], [1, -0.7], [1.5, 1.2], [1, 1.5, 8]], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [0, 6], [6, 3], [1, 7, 2]]);
    const r = res(doc);
    expect(r.list).toHaveLength(2); // (the ketone's own C⁺–O⁻ only)
    expect(r.list.every((c) => c.nb[0] === 2)).toBe(true);
  });

  it('every arrow between two of them starts and ends where the curved arrow tool would let it', () => {
    // a lone pair, a π bond and an unpaired electron as sources; an empty orbital, an electronegative atom and a bond
    // next to them as sinks (Grossman, section 1.1.1, on drawing one resonance structure from another)
    const cation = build([[0, 0, 6, { charge: 1 }], [C30, 0.5], [2 * C30, 0]], [[0, 1], [1, 2, 2]]), radical = build([[0, 0, 6, { radical: 'doublet' }], [C30, 0.5], [2 * C30, 0]], [[0, 1], [1, 2, 2]]);
    const borane = build([[0, 0], [C30, 0.5, 5], [C30, 1.5], [2 * C30, 0, 7]], [[0, 1], [1, 2], [1, 3]]), anisole = build([...hexagon(), [2 * C30, 1, 8], [3 * C30, 0.5]], [...kekule, [0, 6], [6, 7]]);
    let checked = 0;
    for (const x of [cation, radical, borane, anisole, acetate(), acetamide(), acrolein()]) {
      const r = res(x.doc), m = plainMeasure(r.base);
      for (let k = 1; k < r.list.length; k++) {
        const from = drawLewis(r, r.list[k - 1]), flows = arrowsBetween(r.frame, r.list[k - 1], r.list[k]);
        expect(flows).not.toBeNull();
        for (const f of flows!) {
          const start = startAt(from, f.from, f.k);
          expect(start).not.toBeNull();
          expect(endAt(from, start!, f.to)).not.toBeNull();
          expect(pushArrow(from, m, f.from, f.to, { fishhook: f.k === 1 })).not.toBeNull();
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(12);
  });

  it('keeps every structure’s electrons, charge, atoms and single bonds', () => {
    for (const { doc } of [acetate(), acetamide(), acrolein()]) {
      const r = res(doc), sum = (c: { nb: number[]; pi: number[] }) => c.nb.reduce((t, n) => t + n, 0) + 2 * c.pi.reduce((t, n) => t + n, 0);
      for (const c of r.list) {
        expect(sum(c)).toBe(sum(r.list[0]));
        const d = drawLewis(r, c);
        expect(d.atoms.size).toBe(doc.atoms.size);
        expect([...d.bonds.values()].every((b) => b.order >= 1)).toBe(true);
        expect([...d.atoms.values()].reduce((t, a) => t + a.charge, 0)).toBe([...doc.atoms.values()].reduce((t, a) => t + a.charge, 0));
      }
    }
  });
});

/** Coronene: seven hexagons, one in the middle, its double bonds placed by matching. */
function coronene(): Doc {
  const pts: [number, number][] = [], links = new Set<string>();
  const at = (x: number, y: number) => { let k = pts.findIndex((p) => Math.hypot(p[0] - x, p[1] - y) < 0.1); if (k < 0) k = pts.push([x, y]) - 1; return k; };
  for (const [cx, cy] of [[0, 0], ...Array.from({ length: 6 }, (_, k) => [2 * C30 * Math.cos(k * Math.PI / 3), 2 * C30 * Math.sin(k * Math.PI / 3)])]) {
    const h = hexagon(cx, cy).map(([x, y]) => at(x, y));
    h.forEach((a, k) => { const b = h[(k + 1) % 6]; links.add(a < b ? `${a},${b}` : `${b},${a}`); });
  }
  const bonds = [...links].map((s) => s.split(',').map(Number)), mate = new Map<number, number>();
  const fill = (): boolean => {
    const a = pts.findIndex((_p, k) => !mate.has(k));
    if (a < 0) return true;
    for (const [p, q] of bonds) {
      const b = p === a ? q : q === a ? p : -1;
      if (b < 0 || mate.has(b)) continue;
      mate.set(a, b); mate.set(b, a);
      if (fill()) return true;
      mate.delete(a); mate.delete(b);
    }
    return false;
  };
  fill();
  return build(pts, bonds.map(([a, b]): B => [a, b, mate.get(a) === b ? 2 : 1])).doc;
}

describe('drawing the set', () => {
  it('adds the others with a double-headed arrow between, brackets and curved arrows, and one undo takes it all away', () => {
    const { doc, ids } = acetate(), r = res(doc);
    const sel = drawResonance(doc, r, r.list, {}, plainMeasure);
    expect(doc.fragments()).toHaveLength(2);
    expect([...doc.arrows.values()].filter((a) => a.headStyle === 'full' && a.tailStyle === 'full')).toHaveLength(1);
    expect([...doc.arrows.values()].filter((a) => a.tailStyle === 'none')).toHaveLength(2);
    expect([...doc.shapes.values()].filter((s) => s.kind === 'bracket').length).toBeGreaterThan(0);
    expect(ids.every((id) => sel.atoms.has(id))).toBe(true);
    doc.undo();
    expect(doc.atoms.size).toBe(4);
    expect([doc.arrows.size, doc.shapes.size, doc.captions.size]).toEqual([0, 0, 0]);
  });

  it('leaves out an unticked structure, and joins its neighbors with their own arrows', () => {
    const { doc } = acrolein(), r = res(doc);
    drawResonance(doc, r, [r.list[0], r.list[2]], { labels: true, hybrid: true }, plainMeasure);
    expect(doc.fragments()).toHaveLength(3); // (two structures and the hybrid)
    expect([...doc.captions.values()].map((c) => c.runs.map((x) => x.text).join('')).filter((t) => /Major|Minor|Hybrid/.test(t)).sort()).toEqual(['Hybrid', 'Major', 'Minor']);
  });

  it('moves a charge off the double bond it sits on (an azide, drawn level)', () => {
    const { doc, ids } = build([[0, 0, 7, { charge: -1 }], [1, 0, 7, { charge: 1 }], [2, 0, 7], [2.5, C30]], [[0, 1, 2], [1, 2, 2], [2, 3]]), r = res(doc);
    drawResonance(doc, r, r.list, {}, plainMeasure);
    const n = doc.atoms.get(ids[1])!;
    expect(n).toMatchObject({ charge: 1, hideCharge: true });
    const plus = [...doc.shapes.values()].find((s) => s.symbol === 'Plus' && s.pin?.ref[0] === n.id)!;
    expect(Math.abs((plus.y1 + plus.y2) / 2 - n.y)).toBeGreaterThan(0.25 * L);
    doc.undo();
    expect(doc.atoms.get(ids[1])!.hideCharge).toBeUndefined();
  });

  it('goes to a free place, whole, where something is in the way', () => {
    const { doc, ids } = acetate();
    doc.edit('wall', () => { for (let k = 0; k < 6; k++) doc.addAtom(200 + (4 + k) * L, 200, 7); });
    const before = ids.map((id) => ({ ...doc.atoms.get(id)! }));
    drawResonance(doc, res(doc, ids), res(doc, ids).list, {}, plainMeasure);
    expect(ids.map((id) => ({ ...doc.atoms.get(id)! }))).toEqual(before);
    expect(doc.fragments().filter((f) => f.size === 4)).toHaveLength(3);
  });

  it('comes back from CDXML as it was drawn', () => {
    const { doc } = acetamide(), r = res(doc);
    drawResonance(doc, r, r.list, { labels: true, hybrid: true }, plainMeasure);
    const back = readCdxml(writeCdxml(doc)).doc;
    const facts = (d: Doc) => ({
      atoms: [...d.atoms.values()].map((a) => `${a.z}${a.charge}`).sort(), orders: [...d.bonds.values()].map((b) => `${b.order}${b.display}`).sort(),
      heads: [...d.arrows.values()].map((a) => `${a.headStyle}/${a.tailStyle}`).sort(), captions: [...d.captions.values()].map((c) => c.runs.map((x) => x.text).join('')).sort(),
      shapes: [...d.shapes.values()].map((s) => s.kind).sort(),
    });
    expect(facts(back)).toEqual(facts(doc));
  });

  /** What a hybrid says in words, and how many brackets it has. */
  const says = (x: { doc: Doc }) => { const r = res(x.doc), d = hybridDrawing(r, r.list); return [[...d.captions.values()].map((c) => c.runs.map((t) => t.text).join('')).sort().join(' '), [...d.shapes.values()].filter((s) => s.kind === 'bracket').length, [...d.atoms.values()].filter((a) => a.charge && !a.hideCharge).length]; };

  it('the hybrid writes a charge its atoms share once, outside brackets, and no δ+ or δ−', () => {
    // (a delocalized charge is drawn apart from the atoms, at the top right: IUPAC, Graphical Representation Standards for
    // Chemical Structure Diagrams, GR-5.4, Pure Appl. Chem. 2008, 80, 277)
    expect(says(acetate())).toEqual(['−', 2, 0]);
    expect(says(build([[0, 0], [C30, 0.5], [2 * C30, 0, 6, { charge: 1 }]], [[0, 1, 2], [1, 2]]))).toEqual(['+', 2, 0]);
    // a neutral molecule's has nothing to write; a radical's says where its electron is
    expect(says(acetamide())).toEqual(['', 0, 0]);
    expect(says(build([[0, 0], [C30, 0.5], [2 * C30, 0, 6, { radical: 'doublet' }]], [[0, 1, 2], [1, 2]]))).toEqual(['δ• δ•', 0, 0]);
  });

  /** For each dashed line of a hybrid, which way it lies from its bond: the angle on the page, in whole degrees. */
  const dashes = (d: Doc) => [...d.bonds.values()].filter((b) => b.hybrid === 1.5 || b.hybrid === 3).map((b) => {
    const p = d.atoms.get(b.a1)!, q = d.atoms.get(b.a2)!, sd = b.dpos === 'right' ? 1 : -1;
    expect(['left', 'right']).toContain(b.dpos);
    return { b, n: { x: -(q.y - p.y) * sd, y: (q.x - p.x) * sd }, mid: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 } };
  });
  it('a carboxylate hybrid has both dashed lines in the angle between its C–O bonds', () => {
    const { doc, ids } = acetate(), r = res(doc), d = hybridDrawing(r, r.list), [me, c] = ids.map((id) => d.atoms.get(id)!);
    // (into that angle is away from the methyl)
    const list = dashes(d);
    expect(list).toHaveLength(2);
    for (const x of list) expect(x.n.x * (c.x - me.x) + x.n.y * (c.y - me.y)).toBeGreaterThan(0);
  });
  it('a chain’s hybrid has its dashed line on one side all along', () => {
    const { doc } = acrolein(), r = res(doc), list = dashes(hybridDrawing(r, r.list));
    expect(list).toHaveLength(3);
    // (the chain runs left to right, so one side is up or down for all three)
    expect(new Set(list.map((x) => Math.sign(x.n.y))).size).toBe(1);
  });
  it('three partial bonds round an atom have one dashed line in each angle', () => {
    const { doc, ids } = build([[0, 0], [-C30, 0.5, 7], [C30, 0.5, 7], [0, -1, 7, { charge: 1 }]], [[0, 1], [0, 2], [0, 3, 2]]);
    const r = res(doc), d = hybridDrawing(r, r.list);
    const turn = dashes(d).map(({ b }) => (b.a1 === ids[0]) === (b.dpos === 'right'));
    expect(turn).toHaveLength(3);
    expect(new Set(turn).size).toBe(1);
  });
  it('a bond between double and triple is a triple bond with a dashed third line, and CO₂ stays symmetrical', () => {
    // methyl azide's hybrid: N–N between single and double, N–N(end) between double and triple
    const az = build([[0, 0], [C30, 0.5, 7], [C30 + 1, 0.5, 7, { charge: 1 }], [C30 + 2, 0.5, 7, { charge: -1 }]], [[0, 1], [1, 2, 2], [2, 3, 2]]);
    const r = res(az.doc), d = hybridDrawing(r, r.list), b = (i: number, j: number) => d.bondBetween(az.ids[i], az.ids[j])!;
    expect([b(1, 2).hybrid, b(2, 3).hybrid]).toEqual([1.5, 3]);
    const co2 = build([[-1, 0, 8], [0, 0], [1, 0, 8]], [[0, 1, 2], [1, 2, 2]]), s = res(co2.doc), h = hybridDrawing(s, s.list);
    expect([...h.bonds.values()].map((x) => [x.order, x.line2])).toEqual([[2, undefined], [2, undefined]]);
    expect(h.captions.size).toBe(0);
  });
});

describe('practice', () => {
  const start = () => { const { doc, ids } = acetate(), r = res(doc); return { doc, ids, r, map: placePracticeCopy(doc, r, plainMeasure).map }; };
  const bondOf = (doc: Doc, a: number, b: number) => doc.bondBetween(a, b)!.id;

  it('knows the answer, the starting structure and five bonds on carbon', () => {
    const { doc, ids, r, map } = start(), [, c, o1, o2] = ids.map((id) => map.get(id)!);
    expect(checkAttempt(r, doc, map)).toMatchObject({ ok: false, text: expect.stringContaining('started from') });
    doc.edit('x', () => { doc.updateBond(bondOf(doc, c, o2), { order: 2 }); doc.updateAtom(o2, { charge: 0 }); });
    const five = checkAttempt(r, doc, map);
    expect(five).toMatchObject({ ok: false, atoms: [c] });
    expect(five.text).toContain('five bonds');
    doc.edit('x', () => { doc.updateBond(bondOf(doc, c, o1), { order: 1 }); doc.updateAtom(o1, { charge: -1 }); });
    expect(checkAttempt(r, doc, map)).toMatchObject({ ok: true, match: 1 });
  });

  it('tells a missing charge, a broken single bond and a missing atom apart', () => {
    const a = start(), [me, c, o1, o2] = a.ids.map((id) => a.map.get(id)!);
    a.doc.edit('x', () => { a.doc.updateBond(bondOf(a.doc, c, o1), { order: 1 }); a.doc.updateBond(bondOf(a.doc, c, o2), { order: 2 }); a.doc.updateAtom(o2, { charge: 0 }); });
    expect(checkAttempt(a.r, a.doc, a.map).text).toMatch(/Hydrogens stay put/);
    a.doc.undo();
    a.doc.edit('x', () => { a.doc.removeBond(bondOf(a.doc, me, c)); });
    expect(checkAttempt(a.r, a.doc, a.map).text).toMatch(/single bond is broken/);
    a.doc.undo();
    a.doc.edit('x', () => { a.doc.removeAtom(me); });
    expect(checkAttempt(a.r, a.doc, a.map).text).toMatch(/is missing/);
  });

  it('finds the same skeleton in a structure drawn from nothing', () => {
    const { r } = start(), other = acetate();
    expect(matchAtoms(r.base, other.doc)?.size).toBe(4);
    expect(matchAtoms(r.base, acetamide().doc)).toBeNull();
  });

  it('hints in words, then with the arrows', () => {
    const { doc, r } = start(), flows = arrowsBetween(r.frame, r.list[0], r.list[1])!;
    expect(hintFor(r, flows)).toMatch(/^Move a lone pair on oxygen into the (O–C|C–O) bond/);
    const n = doc.arrows.size;
    expect(drawHint(doc, flows, plainMeasure).arrows).toHaveLength(2);
    expect(doc.arrows.size).toBe(n + 2);
  });
});

describe('what the reviews found', () => {
  const text = (d: Doc) => [...d.captions.values()].map((c) => c.runs.map((x) => x.text).join(''));
  const brackets = (d: Doc) => [...d.shapes.values()].filter((s) => s.kind === 'bracket').length;
  const hybrid = (d: Doc) => { const r = res(d); return hybridDrawing(r, r.list); };
  const nitromethane = () => build([[0, 0], [C30, 0.5, 7, { charge: 1 }], [C30, 1.5, 8], [2 * C30, 0, 8, { charge: -1 }]], [[0, 1], [1, 2, 2], [1, 3]]).doc;
  /** Glycine as its zwitterion: the carboxylate's charge moves, the ammonium's stays. */
  const glycine = () => build([[0, 0, 7, { charge: 1 }], [C30, 0.5], [2 * C30, 0], [2 * C30, -1, 8], [3 * C30, 0.5, 8, { charge: -1 }]], [[0, 1], [1, 2], [2, 3, 2], [2, 4]]).doc;

  // no source needed: a neutral molecule has no charge to write, and a hybrid has the formula of its structures
  it('a hybrid of a neutral molecule has no brackets and no charge', () => {
    const d = hybrid(nitromethane());
    expect([brackets(d), text(d), [...d.atoms.values()].filter((a) => a.charge && !a.hideCharge).length]).toEqual([0, [], 0]);
  });

  it('a charge that stays keeps its atom, and the one that moves is written by its own part', () => {
    const doc = glycine(), d = hybrid(doc), n = [...d.atoms.values()].find((a) => a.z === 7)!;
    expect([n.charge, text(d)]).toEqual([1, ['−']]);
    const xs = [...d.shapes.values()].filter((s) => s.kind === 'bracket').flatMap((s) => [s.x1, s.x2]);
    expect(Math.min(...xs)).toBeGreaterThan(n.x);
  });

  it('a hybrid gives no atom a hydrogen: methyl isocyanide', () => {
    const doc = build([[0, 0], [1, 0, 7, { charge: 1 }], [2, 0, 6, { charge: -1 }]], [[0, 1], [1, 2, 3]]).doc, d = hybrid(doc);
    const c = [...d.atoms.values()].find((a) => d.neighbors(a.id).some((x) => x.z === 7) && a.x > 200 + L)!;
    // (written C, or the end of the line would read as CH)
    expect([c.showCarbon, implicitHydrogens(6, d.valenceSum(c.id), c.charge)]).toEqual([true, 0]);
  });

  /** An amide and a methyl ketone's enolate, drawn as its carbanion, in one chain. */
  const two = () => build([[0, 0, 7], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0], [3 * C30, 0.5], [4 * C30, 0, 6, { charge: -1 }], [5 * C30, 0.5], [5 * C30, 1.5, 8], [6 * C30, 0]],
    [[0, 1], [1, 2, 2], [1, 3], [3, 4], [4, 5], [5, 6], [6, 7, 2], [6, 8]]).doc;
  it('grades a structure by all its conjugated parts, the best one with every part at its best', () => {
    const r = res(two());
    expect(charges(r)[0]).toBe('C−1');
    expect(grades(r)[0]).toBe('minor');
    expect(r.list.filter((c) => c.grade === 'major').map((c) => charges({ ...r, list: [c] })[0])).toEqual(['O−1']);
    expect(charges(r).filter((q) => q.includes('N+1')).every((q) => q === 'N+1 O−1 O−1')).toBe(true);
  });

  it('shows 12 structures at most, and says so', () => {
    // four phenols on one carbon
    const atoms: A[] = [[0, 0]], bonds: B[] = [];
    for (const t of [0, 90, 180, 270]) {
      const at = atoms.length, u = [Math.cos(t * Math.PI / 180), Math.sin(t * Math.PI / 180)], p = (a: number, b: number, z = 6): A => [a * u[0] - b * u[1], a * u[1] + b * u[0], z];
      atoms.push(p(1, 0), p(1.5, C30), p(2.5, C30), p(3, 0), p(2.5, -C30), p(1.5, -C30), p(4, 0, 8));
      bonds.push([0, at], [at, at + 1, 2], [at + 1, at + 2], [at + 2, at + 3, 2], [at + 3, at + 4], [at + 4, at + 5, 2], [at + 5, at], [at + 3, at + 6]);
    }
    const r = res(build(atoms, bonds).doc);
    expect(r.list).toHaveLength(12);
    expect(r.notes.join(' ')).toMatch(/more structures are not shown/);
  });

  // The para-methoxybenzyl cation's structures put the plus on the benzylic, two ortho and one para carbon and on oxygen
  // (Clayden, Greeves, Warren, Organic Chemistry, 2nd ed., ch. 15, stable benzylic cations)
  it('p-methoxybenzyl cation: the plus on four carbons or the oxygen, with no extra pair of charges', () => {
    const at = (b: B[]): B[] => b;
    const r = res(build([...hexagon(), [0, 2, 6, { charge: 1 }], [0, -2, 8], [C30, -2.5]], at([...kekule, [1, 6], [4, 7], [7, 8]])).doc);
    expect(new Set(charges(r))).toEqual(new Set(['C+1', 'O+1']));
    const on = new Set(r.list.flatMap((c) => r.frame.sites.flatMap((_x, i) => chargeOf(r.frame, c, i) ? [i] : [])));
    expect(on.size).toBe(5);
  });

  it('phenoxyl radical: the electron on O and three ring carbons, no charges', () => {
    const r = res(build([...hexagon(), [0, 2, 8, { radical: 'doublet' }]], [...kekule, [1, 6]]).doc);
    expect(new Set(charges(r))).toEqual(new Set(['']));
  });

  it('refuses a five-bond carbon and a carboxylate on a metal, and asks for a label to be expanded', () => {
    const five = build([[0, 0], [C30, 0.5], [2 * C30, 0], [2 * C30, -1, 8], [3 * C30, 0.5], [2.6 * C30, -0.8]], [[0, 1, 2], [1, 2], [2, 3, 2], [2, 4], [2, 5]]);
    expect(resonanceOf(five.doc, five.ids)).toBe('valence');
    const salt = build([[0, 0], [C30, 0.5], [C30, 1.5, 8], [2 * C30, 0, 8], [3 * C30, 0.5, 11]], [[0, 1], [1, 2, 2], [1, 3], [3, 4]]);
    expect(resonanceOf(salt.doc, salt.ids)).toBe('metal');
    const folded = build([[0, 0], [C30, 0.5], [2 * C30, 0, 6, { label: 'CO2Et' }]], [[0, 1, 2], [1, 2]]);
    expect(resonanceOf(folded.doc, folded.ids)).toBe('folded');
  });

  it('practice takes a structure with the nitro group drawn from its other side as the one listed', () => {
    // p-nitroaniline, whose list has N⁺ and a ring C⁻ with one of the two ways to draw the nitro group
    const r = res(build([...hexagon(), [0, 2, 7], [0, -2, 7, { charge: 1 }], [C30, -2.5, 8], [-C30, -2.5, 8, { charge: -1 }]], [...kekule, [1, 6], [4, 7], [7, 8, 2], [7, 9]]).doc);
    const k = r.list.findIndex((_c, i) => charges(r)[i] === 'C−1 N+1 N+1 O−1'), c = r.list[k], nb = [...c.nb], pi = [...c.pi];
    expect(k).toBeGreaterThan(0);
    const o = r.frame.sites.flatMap((x, i) => x.z === 8 ? [i] : []), l = o.map((i) => r.frame.links.findIndex((x) => x.i === i || x.j === i));
    [nb[o[0]], nb[o[1]]] = [nb[o[1]], nb[o[0]]]; [pi[l[0]], pi[l[1]]] = [pi[l[1]], pi[l[0]]];
    const at = gradeOne(r, { nb, pi });
    expect('match' in at && charges({ ...r, list: [r.list[at.match!]] })[0]).toBe('C−1 N+1 N+1 O−1');
  });

  it('flipping a triple bond with a dashed line takes the line to the other side', () => {
    const { doc, ids } = build([[0, 0], [1, 0]], [[0, 1, 3]]), b = doc.bondBetween(ids[0], ids[1])!;
    doc.edit('t', () => { doc.updateBond(b.id, { line2: 'dash' }); });
    const all: Selection = { atoms: new Set(ids), bonds: new Set([b.id]), captions: new Set(), arrows: new Set(), shapes: new Set() };
    doc.edit('Flip', () => transform(doc, snapshot(doc, all, plainMeasure(doc)), (p) => ({ x: 400 - p.x, y: p.y }), true));
    // (it was above, on the left of a bond drawn to the right: still above, on the right of one that runs to the left)
    expect(doc.bonds.get(b.id)!.dpos).toBe('right');
  });

  it('takes under a second for a chain of 60 amides', () => {
    const atoms: A[] = [[0, 0]], bonds: B[] = [];
    for (let k = 0; k < 60; k++) { const n = atoms.length, x = 3 * k * C30; atoms.push([x + C30, 0.5], [x + C30, 1.5, 8], [x + 2 * C30, 0, 7], [x + 3 * C30, 0.5]); bonds.push([n - 1, n], [n, n + 1, 2], [n, n + 2], [n + 2, n + 3]); }
    const { doc, ids } = build(atoms, bonds), from = performance.now();
    expect(res(doc, ids).list).toHaveLength(12);
    expect(performance.now() - from).toBeLessThan(1000);
  });
});
