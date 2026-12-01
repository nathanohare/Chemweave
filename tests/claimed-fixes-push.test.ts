// @vitest-environment jsdom
//
// Claimed curved-arrow fixes (workstream W3): an arrow can't start in a gap between unbonded
// atoms (no electrons are there); a carbene's singlet or triplet mark goes once it bonds (:CCl2 +
// Cl⁻ gives CCl3⁻, a carbanion: Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., 2012,
// chapter 38 on carbenes); an arrow into a ring drawn with a circle (1.5 bonds) is reported once,
// without a made-up octet error from the bond it couldn't read; a catalytic cycle's curved step
// arrows are not electron pushes.

import { describe, expect, it } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { pushArrow, pushEndAt, pushPins, type PushEnd } from '../src/chem/mechanism';
import { isPushArrow, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { makePin } from '../src/chem/pins';

const L = new Doc().style.bondLength;
const look = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 } as const;

function push(doc: Doc, from: PushEnd, to: PushEnd): number {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  expect(p).not.toBeNull();
  return doc.edit('arrow', () => doc.addArrow({ ...look, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) }).id);
}
const read = (doc: Doc) => readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys()));
const errors = (doc: Doc) => read(doc).issues.filter((i) => i.level === 'error').map((i) => i.text);

describe('reading curved arrows', () => {
  it('an end between two bonds goes on the nearer one, whichever was drawn first', () => {
    const doc = new Doc();
    const { near, far } = doc.edit('build', () => {
      const a = doc.addAtom(100 - L / 2, 100, 6).id, b = doc.addAtom(100 + L / 2, 100, 6).id;
      const c = doc.addAtom(100 - L / 2, 100 + 0.4 * L, 6).id, d = doc.addAtom(100 + L / 2, 100 + 0.4 * L, 6).id;
      return { near: doc.addBond(a, b, 1).id, far: doc.addBond(c, d, 1).id };
    });
    expect(pushEndAt(doc, plainMeasure(doc), { x: 100, y: 100 + 0.15 * L })).toEqual({ kind: 'bond', id: near });
    expect(pushEndAt(doc, plainMeasure(doc), { x: 100, y: 100 + 0.28 * L })).toEqual({ kind: 'bond', id: far });
  });

  it('rejects an arrow whose tail is in the gap between two unbonded atoms', () => {
    const doc = new Doc();
    const { o, c, br } = doc.edit('build', () => {
      const o = doc.addAtom(100, 100, 8, { charge: -1 }).id;
      const c = doc.addAtom(100 + 2 * L, 100, 6).id;
      const br = doc.addAtom(100 + 3 * L, 100, 35).id;
      doc.addBond(c, br, 1);
      return { o, c, br };
    });
    doc.edit('arrow', () => doc.addArrow({ ...look, tail: { x: 100 + L, y: 100 }, head: { x: 100 + 3 * L, y: 100 }, sweep: 1,
      pin: { tail: makePin(doc, 'gap', [o, c], { x: 100 + L, y: 100 })!, head: makePin(doc, 'atom', [br], { x: 100 + 3 * L, y: 100 })! } }));
    const errs = errors(doc);
    expect(errs.length).toBe(1);
    expect(errs[0]).toMatch(/gap/);
  });

  it('a singlet carbene that takes a chloride is a carbanion, no longer a carbene', () => {
    const doc = new Doc();
    const { c, cl } = doc.edit('build', () => {
      const c = doc.addAtom(100, 100, 6, { radical: 'singlet' }).id;
      doc.addBond(c, doc.addAtom(100 - 0.87 * L, 100 + 0.5 * L, 17).id, 1);
      doc.addBond(c, doc.addAtom(100 + 0.87 * L, 100 + 0.5 * L, 17).id, 1);
      const cl = doc.addAtom(100, 100 - 2 * L, 17, { charge: -1 }).id;
      return { c, cl };
    });
    push(doc, { kind: 'atom', id: cl }, { kind: 'atom', id: c });
    const r = read(doc);
    expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(r.after.get(c)).toMatchObject({ charge: -1, radical: undefined });
  });

  it('an arrow into a circled ring\'s bond gives the ring error alone, no octet error', () => {
    // the cyclopentadienyl anion drawn with 1.5 bonds, a pair pushed from C1 into the ring
    const doc = new Doc();
    const ids = doc.edit('build', () => {
      const ids = Array.from({ length: 5 }, (_, k) => doc.addAtom(200 + 0.85 * L * Math.cos((2 * Math.PI * k) / 5), 200 + 0.85 * L * Math.sin((2 * Math.PI * k) / 5), 6, k ? {} : { charge: -1 }).id);
      ids.forEach((id, k) => doc.addBond(id, ids[(k + 1) % 5], 1.5));
      return ids;
    });
    push(doc, { kind: 'atom', id: ids[0] }, { kind: 'bond', id: doc.bondBetween(ids[0], ids[1])!.id });
    const errs = errors(doc);
    expect(errs.some((t) => /aromatic ring/.test(t))).toBe(true);
    expect(errs.filter((t) => /octet/.test(t))).toEqual([]);
  });

  it('a catalytic cycle\'s curved step arrow is not an electron push', () => {
    const cycleStep = { ...look, tail: { x: 0, y: 0 }, head: { x: 50, y: 0 }, sweep: 0.8, step: { reactants: [], products: [], agents: [] } } as unknown as Arrow;
    expect(isPushArrow(cycleStep)).toBe(false);
    const push2 = { ...look, tail: { x: 0, y: 0 }, head: { x: 50, y: 0 }, sweep: 0.8 } as unknown as Arrow;
    expect(isPushArrow(push2)).toBe(true);
  });
});
