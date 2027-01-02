// Resonance structures and partial copies (coordinators #2080).

import { describe, expect, it } from 'vitest';
import { resonanceOf, type Resonance } from '../src/chem/resonance';
import { checkAttempt, checkRedrawn } from '../src/chem/resonance-check';
import { Doc } from '../src/model';

const L = new Doc().style.bondLength;

/** Benzene with a nitro group (drawn N⁺, one O⁻) on each of these ring atoms. */
function nitrobenzene(on: number[]): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const at = (k: number, r: number, turn = 0) => { const a = (k * 60 + 30) * Math.PI / 180, x = r * Math.cos(a), y = r * Math.sin(a), t = a + turn; return [200 + (x + Math.cos(t) * (turn ? 1 : 0)) * L, 200 + (y + Math.sin(t) * (turn ? 1 : 0)) * L] as const; };
    const ring = Array.from({ length: 6 }, (_, k) => doc.addAtom(...at(k, 1)).id);
    ring.forEach((id, k) => doc.addBond(id, ring[(k + 1) % 6], k % 2 ? 1 : 2));
    for (const k of on) {
      const n = doc.addAtom(...at(k, 2), 7, { charge: 1 }).id;
      doc.addBond(ring[k], n, 1);
      doc.addBond(n, doc.addAtom(...at(k, 2, Math.PI / 3), 8).id, 2);
      doc.addBond(n, doc.addAtom(...at(k, 2, -Math.PI / 3), 8, { charge: -1 }).id, 1);
    }
  });
  return doc;
}

describe('the number of equivalent structures', () => {
  // Two for each nitro group and two for the benzene ring (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., Oxford
  // 2012, chapter 7), independent of each other: 2 × 2 = 4, 2 × 2 × 2 = 8, 2 × 2 × 2 × 2 = 16
  it('counts every one of them, also those not listed', () => {
    for (const [on, count] of [[[0], 4], [[0, 2], 8], [[0, 2, 4], 16]] as const) {
      const r = resonanceOf(nitrobenzene([...on]), nitrobenzene([...on]).atoms.keys());
      if (typeof r === 'string') throw new Error(r);
      expect(r.list[0].why, `${on.length} nitro`).toContain(`one of ${count} equivalent`);
    }
  });
});

type At = [x: number, y: number, z?: number, more?: object];
/** Atoms in bond lengths; bonds by the atoms' places in the list. */
function build(atoms: At[], bonds: [number, number, (1 | 2 | 3)?, 'wavy'?][]): Doc {
  const doc = new Doc();
  doc.edit('Draw', () => {
    const ids = atoms.map(([x, y, z = 6, more = {}]) => doc.addAtom(200 + x * L, 200 + y * L, z, more).id);
    for (const [a, b, order = 1, display = 'solid'] of bonds) doc.addBond(ids[a], ids[b], order, display as 'solid');
  });
  return doc;
}
const minus = { charge: -1 };
const res = (doc: Doc): Resonance => { const r = resonanceOf(doc, doc.atoms.keys()); if (typeof r === 'string') throw new Error(r); return r; };
const check = (from: Doc, to: Doc) => checkAttempt(res(from), to, new Map([...from.atoms.keys()].map((id, k) => [id, [...to.atoms.keys()][k]])));

describe('structures that are not alike', () => {
  it('are not called equivalent: a vinyl and an ethynyl group at the ends', () => {
    // CH2=CH–CH2–CH=CH–CH(+)–CH2–C≡CH: the charge beside one chain or the other
    const r = res(build([[0, 0], [1, 0.5], [2, 0], [3, 0.5], [4, 0], [5, 0.5, 6, { charge: 1 }], [6, 0], [7, 0.5], [8, 1]], [[0, 1, 2], [1, 2], [2, 3], [3, 4, 2], [4, 5], [5, 6], [6, 7], [7, 8, 3]]));
    expect(r.list.map((c) => c.why).join()).not.toContain('equivalent');
  });
});

describe('where there are very many', () => {
  /** p-Polyphenyl with this many rings: two for each. */
  const rings = (n: number) => build(Array.from({ length: n }, (_, k) => Array.from({ length: 6 }, (_x, i): At => [3 * k + Math.cos(i * Math.PI / 3), Math.sin(i * Math.PI / 3)])).flat(),
    Array.from({ length: n }, (_, k) => [...Array.from({ length: 6 }, (_x, i): [number, number, 1 | 2] => [6 * k + i, 6 * k + (i + 1) % 6, i % 2 ? 1 : 2]), ...(k ? [[6 * k - 6, 6 * k + 3, 1] as [number, number, 1]] : [])]).flat());
  it('says how many while all were found, and else that there are many', () => {
    expect(res(rings(9)).list[0].why).toContain('one of 512 equivalent');
    expect(res(rings(11)).list[0].why).toContain('one of many equivalent');
    expect(res(nitrobenzene([0, 1, 3, 4])).list.map((c) => c.why).join()).not.toMatch(/listed/);
  });
});

describe('Practice', () => {
  /** A sulfonate with this many S=O; the sulfur keeps an octet with none. */
  const sulfonate = (doubles: number) => build([[0, 0, 16, { charge: 2 - doubles }], [-1, 0], [1, 0, 8, minus], [0, 1, 8, doubles > 0 ? {} : minus], [0, -1, 8, doubles > 1 ? {} : minus]],
    [[0, 1], [0, 2], [0, 3, doubles > 0 ? 2 : 1], [0, 4, doubles > 1 ? 2 : 1]]);
  // S=O and S⁺–O⁻ are two drawings of one bond: IUPAC, Graphical Representation Standards for Chemical Structure Diagrams,
  // Pure Appl. Chem. 2008, 80, 277, GR-8
  it('takes a sulfonate drawn with S²⁺ for one drawn with S=O, and the other way', () => {
    for (const [a, b] of [[2, 0], [1, 0], [0, 2], [0, 1], [2, 1]]) expect(check(sulfonate(a), sulfonate(b)), `${a} to ${b}`).toMatchObject({ ok: true });
  });
  it('takes S²⁺ on both sulfurs of a disulfonate, and beside an azide', () => {
    /** –O3S–CH2–CH2–SO3–, each sulfur with this many S=O. */
    const two = (p: number, q: number) => build([[0, 0], [1, 0], ...[[-1, p], [2, q]].flatMap(([x, d]): At[] => [[x, 0, 16, { charge: 2 - d }], [x, 1, 8, d > 0 ? {} : minus], [x, -1, 8, d > 1 ? {} : minus], [x < 0 ? x - 1 : x + 1, 0, 8, minus]])],
      [[0, 1], [0, 2], [1, 6], ...([[2, p], [6, q]] as const).flatMap(([at, d]): [number, number, (1 | 2)?][] => [[at, at + 1, d > 0 ? 2 : 1], [at, at + 2, d > 1 ? 2 : 1], [at, at + 3]])]);
    for (const [a, b] of [[[2, 2], [0, 0]], [[2, 0], [0, 2]], [[2, 2], [2, 0]], [[0, 0], [2, 2]]] as const) expect(check(two(...a), two(...b)), `${a} to ${b}`).toMatchObject({ ok: true });
    expect(check(two(0, 0), two(2, 2)).text).not.toContain('less important');
    // (a double bond to the sulfur doesn't hide a minus charge gone from an oxygen to a carbon)
    const enolate = (moved: boolean) => build([[0, 0, 16, { charge: moved ? 0 : 2 }], [0, 1, 8, moved ? {} : minus], [0, -1, 8, moved ? {} : minus], [-1, 0, 8, minus], [1, 0], [2, 0], [2.5, 0.87, 8, moved ? {} : minus], [2.5, -0.87, 6, moved ? minus : {}]],
      [[0, 1, moved ? 2 : 1], [0, 2, moved ? 2 : 1], [0, 3], [0, 4], [4, 5], [5, 6, moved ? 2 : 1], [5, 7, moved ? 1 : 2]]);
    expect(check(enolate(false), enolate(true)).text).toContain('less important');
    const azide = (d: number) => build([[0, 0, 16, { charge: 2 - d }], [0, 1, 8, d ? {} : minus], [0, -1, 8, d ? {} : minus], [-1, 0, 8, minus], [1, 0], [2, 0], [3, 0, 7], [4, 0, 7, { charge: 1 }], [5, 0, 7, minus]],
      [[0, 1, d ? 2 : 1], [0, 2, d ? 2 : 1], [0, 3], [0, 4], [4, 5], [5, 6], [6, 7, 2], [7, 8, 2]]);
    expect(check(azide(2), azide(0))).toMatchObject({ ok: true });
  });

  /** An acetate (or another carboxylate) with this label for its methyl group; `turned`: the other oxygen has the charge. */
  const acetate = (label: string, turned = false) => build([[0, 0, 6, { label }], [0.87, 0.5], [0.87, 1.5, 8, turned ? minus : {}], [1.73, 0, 8, turned ? {} : minus]], [[0, 1], [1, 2, turned ? 1 : 2], [1, 3, turned ? 2 : 1]]);
  // Isotopically substituted molecules differ in composition: IUPAC Recommendations 2013, P-80
  it('tells the hydrogens of a label: CD3 is not CH3, and CH2 is not CH3', () => {
    expect(check(acetate('CH3'), acetate('CH3', true)).ok).toBe(true);
    expect(check(acetate('CD3'), acetate('CD3', true)).ok).toBe(true);
    expect(check(acetate('CD3'), acetate('CH3', true))).toMatchObject({ ok: false });
    expect(check(acetate('CH3'), acetate('CD3', true)).text).toContain('other atoms');
    const fewer = check(acetate('CH3'), acetate('CH2', true));
    expect(fewer.ok).toBe(false);
    expect(fewer.text).not.toMatch(/-\d|−\d/);
    // (its hydrogen gone to the oxygen: a tautomer, with no number for the label's)
    const enol = acetate('CH2', true);
    enol.edit('H', () => { enol.updateAtom([...enol.atoms.keys()][2], { charge: 0 }); });
    expect(check(acetate('CH3'), enol).ok).toBe(false);
    expect(check(acetate('CH3'), enol).text).not.toContain('0 hydrogens');
  });

  /** But-2-enoate, E or Z; `turned`: the other oxygen has the charge. */
  const butenoate = (z: boolean, turned = false, wavy = false) => build(
    [[-0.5, z ? 0.87 : -0.87], [0, 0], [1, 0], [1.5, 0.87], [1, 1.73, 8, turned ? minus : {}], [2.5, 0.87, 8, turned ? {} : minus]],
    [[0, 1, 1, ...(wavy ? ['wavy' as const] : [])], [1, 2, 2], [2, 3], [3, 4, turned ? 1 : 2], [3, 5, turned ? 2 : 1]]);
  // Resonance structures differ only in the positions of electrons (IUPAC Gold Book, "resonance"); E and Z are two compounds (P-93.4)
  it('tells E from Z', () => {
    for (const z of [false, true]) {
      expect(check(butenoate(z), butenoate(z, true)).ok, `${z}`).toBe(true);
      const other = check(butenoate(z), butenoate(!z, true));
      expect(other).toMatchObject({ ok: false });
      expect(other.text).toContain('double bond');
    }
    // (a wavy bond says neither, so the answer says less than the structure it came from, which is
    // another molecule's drawing: taken before, refused since coordinators #2975)
    const said = check(butenoate(false), butenoate(true, true, true));
    expect(said.ok).toBe(false);
    expect(said.text).toContain('which side the groups');
    // (drawn from nothing beside it, and turned over as a whole)
    const own = butenoate(false, true), wrong = butenoate(true, true);
    for (const d of [own, wrong]) d.edit('Flip', () => { for (const a of d.atoms.values()) d.updateAtom(a.id, { y: 600 - a.y }); });
    expect(checkRedrawn(res(butenoate(false)), own, own)?.ok).toBe(true);
    expect(checkRedrawn(res(butenoate(false)), wrong, wrong)?.ok).toBe(false);
  });
  it('tells E from Z also where the double bond has moved, and nothing where there is no E or Z', () => {
    /** The hexadienyl cation CH3–CH=CH–CH=CH–CH2⁺, or with its double bonds moved; `z`: the methyl on the other side of its bond. */
    const cation = (moved: boolean, z = false) => build([[-0.5, z ? 0.87 : -0.87], [0, 0, 6, moved ? { charge: 1 } : {}], [1, 0], [1.5, 0.87], [2.5, 0.87], [3, 1.73, 6, moved ? {} : { charge: 1 }]],
      [[0, 1], [1, 2, moved ? 1 : 2], [2, 3, moved ? 2 : 1], [3, 4, moved ? 1 : 2], [4, 5, moved ? 2 : 1]]);
    expect(check(cation(false), cation(true)).ok).toBe(true);
    expect(check(cation(false), cation(true, true)).text).toContain('double bond');
    // (3-methylbut-2-enoate with its two methyls in each other's places)
    const senecioate = (swapped: boolean) => build([[-0.5, swapped ? -0.87 : 0.87], [-0.5, swapped ? 0.87 : -0.87], [0, 0], [1, 0], [1.5, 0.87], [1, 1.73, 8, swapped ? minus : {}], [2.5, 0.87, 8, swapped ? {} : minus]],
      [[0, 2], [1, 2], [2, 3, 2], [3, 4], [4, 5, swapped ? 1 : 2], [4, 6, swapped ? 2 : 1]]);
    expect(check(senecioate(false), senecioate(true)).ok).toBe(true);
    // (propenoate with one hydrogen of its =CH2 drawn, on either side)
    const propenoate = (up: boolean) => build([[-0.5, up ? 0.87 : -0.87, 1], [0, 0], [1, 0], [1.5, 0.87], [1, 1.73, 8, up ? minus : {}], [2.5, 0.87, 8, up ? {} : minus]],
      [[0, 1], [1, 2, 2], [2, 3], [3, 4, up ? 1 : 2], [3, 5, up ? 2 : 1]]);
    expect(check(propenoate(false), propenoate(true)).ok).toBe(true);
    // (an allene drawn bent has no E or Z)
    const allene = (up: boolean) => build([[-0.5, up ? 0.87 : -0.87], [0, 0], [1, 0], [2, 0.1], [2.5, 0.97], [2, 1.83, 8, up ? minus : {}], [3.5, 0.97, 8, up ? {} : minus]],
      [[0, 1], [1, 2, 2], [2, 3, 2], [3, 4], [4, 5, up ? 1 : 2], [4, 6, up ? 2 : 1]]);
    expect(check(allene(false), allene(true)).ok).toBe(true);
  });
});
