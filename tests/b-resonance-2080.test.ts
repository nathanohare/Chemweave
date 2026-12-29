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

describe('Practice', () => {
  /** A sulfonate with this many S=O; the sulfur keeps an octet with none. */
  const sulfonate = (doubles: number) => build([[0, 0, 16, { charge: 2 - doubles }], [-1, 0], [1, 0, 8, minus], [0, 1, 8, doubles > 0 ? {} : minus], [0, -1, 8, doubles > 1 ? {} : minus]],
    [[0, 1], [0, 2], [0, 3, doubles > 0 ? 2 : 1], [0, 4, doubles > 1 ? 2 : 1]]);
  // S=O and S⁺–O⁻ are two drawings of one bond: IUPAC, Graphical Representation Standards for Chemical Structure Diagrams,
  // Pure Appl. Chem. 2008, 80, 277, GR-8
  it('takes a sulfonate drawn with S²⁺ for one drawn with S=O, and the other way', () => {
    for (const [a, b] of [[2, 0], [1, 0], [0, 2], [0, 1], [2, 1]]) expect(check(sulfonate(a), sulfonate(b)), `${a} to ${b}`).toMatchObject({ ok: true });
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
    // (a wavy bond says neither)
    expect(check(butenoate(false), butenoate(true, true, true)).ok).toBe(true);
    // (drawn from nothing beside it, and turned over as a whole)
    const own = butenoate(false, true), wrong = butenoate(true, true);
    for (const d of [own, wrong]) d.edit('Flip', () => { for (const a of d.atoms.values()) d.updateAtom(a.id, { y: 600 - a.y }); });
    expect(checkRedrawn(res(butenoate(false)), own, own)?.ok).toBe(true);
    expect(checkRedrawn(res(butenoate(false)), wrong, wrong)?.ok).toBe(false);
  });
});
