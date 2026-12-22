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
import { headBend } from '../src/objects';
import { plainMeasure } from '../src/chem/reaction';
import { endAt, startAt } from '../src/chem/arrow-ends';
import { pushArrow } from '../src/chem/mechanism';
import { arrowsBetween, chargeOf, drawLewis, resonanceOf, type NoResonance, type Resonance } from '../src/chem/resonance';
import { checkAttempt, hintFor, matchAtoms } from '../src/chem/resonance-check';
import { contributorDrawing, hybridDrawing } from '../src/chem/resonance-draw';
import { drawHint, drawResonance, placePracticeCopy } from '../src/editor/resonance-place';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';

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

  it('the hybrid has partial bonds and δ signs where the structures differ', () => {
    const r = res(acetate().doc), d = hybridDrawing(r, r.list);
    const text = [...d.shapes.values()].filter((s) => s.kind === 'symbol').length + d.captions.size;
    expect(text).toBe(2);
    expect([...d.atoms.values()].every((a) => !a.charge)).toBe(true);
  });

  // (the nitrogen of an amide and the oxygens of an ester are negative overall, their carbon positive: K. B. Wiberg and
  // K. E. Laidig, J. Am. Chem. Soc. 1987, 109, 5935)
  it('puts δ+ on the carbon a neutral molecule’s N or O shares its lone pair with, and δ− on an enol’s or enolate’s α carbon', () => {
    /** Each atom with a δ sign: the nearest one to each sign, by its place in the list built. */
    const signed = (x: { doc: Doc; ids: number[] }) => {
      const r = res(x.doc), d = hybridDrawing(r, r.list), m = plainMeasure(d);
      return [...d.captions.values()].map((c) => {
        const b = m.captionBox(c), at = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 };
        const near = x.ids.map((id, i) => ({ i, off: dist(d.atoms.get(id)!, at) })).sort((p, q) => p.off - q.off)[0];
        return `${near.i}${c.runs[1].text}`;
      }).sort();
    };
    // CH3–C(=O)–NH2, CH3–C(=O)–OCH3 cut to the ester's core, N–CH=CH2, HO–C(CH3)=CH2 and its enolate
    const acyl = (z: number, charge = 0, o = 8): { doc: Doc; ids: number[] } => build([[-C30, -0.5], [0, 0], [0, 1, o], [C30, -0.5, z, { charge }]], [[0, 1], [1, 2, 2], [1, 3]]);
    expect(signed(acyl(7))).toEqual(['1+', '2−']);
    expect(signed(acyl(8))).toEqual(['1+', '2−']);
    expect(signed(acyl(17))).toEqual(['1+', '2−']);
    expect(signed(acyl(7, 0, 6))).toEqual(['1+', '2−']);
    expect(signed(acyl(8, 0, 6))).toEqual(['1+', '2−']);
    expect(signed(acyl(8, -1, 6))).toEqual(['2−', '3−']);
    // a cation's N and O stay the negative end too (guanidinium's C +0.26 and each N −0.22, an oxocarbenium ion's C +0.23 and
    // O −0.08: GFN2-xTB charges, tblite 0.4, on MMFF geometries)
    expect(signed(build([[0, 0], [C30, 0.5, 7, { charge: 1 }], [2 * C30, 0]], [[0, 1, 2], [1, 2]]))).toEqual(['0+', '1−']);
    expect(signed(build([[0, 0], [-C30, 0.5, 7], [C30, 0.5, 7], [0, -1, 7, { charge: 1 }]], [[0, 1], [0, 2], [0, 3, 2]]))).toEqual(['0+', '1−', '2−', '3−']);
    expect(signed(build([[0, 0], [1, 0], [2, 0, 8, { charge: 1 }]], [[0, 1], [1, 2, 3]]))).toEqual(['1+', '2−']);
    // a cation of carbon alone is δ+ at both ends
    expect(signed(build([[0, 0], [C30, 0.5], [2 * C30, 0, 6, { charge: 1 }]], [[0, 1, 2], [1, 2]]))).toEqual(['0+', '2+']);
    // phenol and phenoxide: ortho and para δ−, the carbons between them δ+ (P. H. Scudder, Electron Flow in Organic Chemistry,
    // 2nd ed., 2013: a donor puts its electrons ortho and para)
    const ring = (charge: number) => build([[0, 1], [C30, 0.5], [C30, -0.5], [0, -1], [-C30, -0.5], [-C30, 0.5], [0, 2, 8, { charge }]], [[0, 1, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, 2], [5, 0], [0, 6]]);
    expect(signed(ring(0))).toEqual(['0+', '1−', '2+', '3−', '4+', '5−']);
    expect(signed(ring(-1))).toEqual(['0+', '1−', '2+', '3−', '4+', '5−', '6−']);
  });

  /** For each dashed line of a hybrid, which way it lies from its bond: the angle on the page, in whole degrees. */
  const dashes = (d: Doc) => [...d.bonds.values()].filter((b) => b.order === 1.5 || b.line2).map((b) => {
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
    expect([b(1, 2).order, b(2, 3).order, b(2, 3).line2]).toEqual([1.5, 3, 'dash']);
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
    expect(drawHint(doc, flows, plainMeasure)).toHaveLength(2);
    expect(doc.arrows.size).toBe(n + 2);
  });
});
