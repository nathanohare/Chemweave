// @vitest-environment jsdom
//
// Draw Next Intermediate with an alkene on a metal, from the outside review of merged work (coordinators #2939). A made-up skeleton, so no source
// is needed: the arrows say where each pair goes.

import { describe, expect, it } from 'vitest';
import { bondHapto } from '../src/chem/hapto';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { Doc, type Arrow, type Atom } from '../src/model';

const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 1, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };

type Goal = 'a' | 'b' | 'metal' | 'gap a' | 'gap b';
/** Hydroxide (the first arrow, to carbon a or into the gap beside it) on an alkene a=b that a palladium at height `y` holds by its middle or by a line to each end, and the double bond's pair to `goal`. */
const step = (hapto: boolean, attack: 'atom' | 'gap' | 'bond' | 'both', goal: Goal, y: number, methyls = false) => {
  const doc = new Doc();
  const [o, a, b, m, cc, o2] = doc.edit('Draw', () => {
    const ids = [doc.addAtom(80, 100, 8, { charge: -1 } as Partial<Atom>).id, doc.addAtom(100, 100, 6).id, doc.addAtom(100, 114, 6).id, doc.addAtom(130, y, 46).id];
    const bond = doc.addBond(ids[1], ids[2], 2).id;
    if (methyls) for (const [on, dx, dy] of [[1, -5, -14], [1, 8, -13], [2, -5, 14], [2, 8, 13]]) { const at = doc.atoms.get(ids[on])!; doc.addBond(ids[on], doc.addAtom(at.x + dx, at.y + dy, 6).id); }
    if (hapto) bondHapto(doc, ids[3], [ids[1], ids[2]]);
    else for (const id of [ids[1], ids[2]]) doc.addBond(id, ids[3]);
    if (attack === 'bond') doc.addBond(ids[0], ids[1]);
    if (attack === 'both') ids.push(doc.addAtom(80, 114, 8, { charge: -1 } as Partial<Atom>).id);
    return [...ids.slice(0, 4), bond, ...ids.slice(4)];
  });
  const goals: Record<Goal, PushEnd> = { a: { kind: 'atom', id: a }, b: { kind: 'atom', id: b }, metal: { kind: 'atom', id: m }, 'gap a': { kind: 'gap', a1: a, a2: m }, 'gap b': { kind: 'gap', a1: b, a2: m } };
  doc.edit('Arrows', () => {
    for (const [from, to] of [[{ kind: 'atom', id: o }, attack === 'gap' ? { kind: 'gap', a1: o, a2: a } : attack === 'bond' ? { kind: 'bond', id: doc.bondBetween(o, a)!.id } : goals.a], ...(attack === 'both' ? [[{ kind: 'atom', id: o2 }, goals.b]] : []), [{ kind: 'bond', id: cc }, goals[goal]]] as [PushEnd, PushEnd][]) {
      const p = pushArrow(doc, plainMeasure(doc), from, to, { addPair: true })!;
      doc.addArrow({ ...ARROW, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) });
    }
  });
  const reading = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())), out = productDrawing(doc, reading) ?? new Doc();
  const bond = (p: number, q: number) => out.bondBetween(p, q)?.order ?? 0;
  return { said: reading.issues.filter((x) => x.level === 'error').map((x) => x.text), errors: reading.issues.filter((x) => x.level === 'error').length, warnings: reading.issues.filter((x) => x.level === 'warning').map((x) => x.text), bonds: { OA: bond(o, a), AB: bond(a, b), AM: bond(a, m), BM: bond(b, m) }, charges: [a, b].map((id) => out.atoms.get(id)?.charge) };
};

describe('Draw Next Intermediate of an attack on an alkene that a metal holds', () => {
  it('is the same when the attacking arrow ends in the gap beside the carbon as when it ends on it, wherever the metal is', () => {
    // (the metal nearer the attacked carbon, level with both, and nearer the other)
    for (const hapto of [true, false]) for (const attack of ['atom', 'gap'] as const) for (const goal of ['metal', 'gap b'] as const) for (const y of [102, 107, 112]) {
      const got = step(hapto, attack, goal, y);
      expect([hapto, attack, goal, y, got.errors, got.bonds, got.charges]).toEqual([hapto, attack, goal, y, 0, { OA: 1, AB: 1, AM: 0, BM: 1 }, [0, 0]]);
    }
  });
  it('and when it ends on the bond to the carbon, a lone pair of an enol ether’s oxygen', () => {
    for (const hapto of [true, false]) for (const goal of ['metal', 'gap b'] as const) for (const y of [102, 107, 112]) {
      const got = step(hapto, 'bond', goal, y);
      expect([hapto, goal, y, got.errors, got.bonds]).toEqual([hapto, goal, y, 0, { OA: 2, AB: 1, AM: 0, BM: 1 }]);
    }
  });
  it('is an error when both carbons are attacked, as neither can take the pair to the metal', () => {
    for (const hapto of [true, false]) for (const y of [102, 107, 112]) expect(step(hapto, 'both', 'metal', y).said, `${hapto} ${y}`).toEqual(expect.arrayContaining([expect.stringContaining('both ends of this double bond')]));
  });
  it('and when the arrow to the metal ends in the gap beside either carbon', () => {
    for (const hapto of [true, false]) for (const goal of ['gap a', 'gap b'] as const) for (const y of [102, 107, 112]) expect(step(hapto, 'both', goal, y).said.filter((x) => x.includes('both ends of this double bond')), `${hapto} ${goal} ${y}`).toHaveLength(1);
  });
  it('is an error when both pairs go to the same carbon', () => {
    for (const hapto of [true, false]) for (const attack of ['atom', 'gap', 'bond'] as const) for (const y of [102, 107, 112]) expect([hapto, attack, y, step(hapto, attack, 'gap a', y).errors]).toEqual([hapto, attack, y, 1]);
  });
  it('says that an alkene drawn with a line from each carbon shows one hydrogen too few', () => {
    for (const goal of ['metal', 'gap b'] as const) {
      expect(step(false, 'atom', goal, 107).warnings, goal).toEqual([expect.stringContaining('too few H')]);
      // (its two bonds deleted first: Add Hapto Bond with them there reads a metallacyclopropene, and makes an alkyne)
      expect(step(false, 'atom', goal, 107).warnings[0], goal).toMatch(/Delete those two bonds, then .*Add Hapto Bond/);
      expect(step(true, 'atom', goal, 107).warnings, goal).toEqual([]);
      // (nor one with no hydrogens to count)
      expect(step(false, 'atom', goal, 107, true).warnings, goal).toEqual([]);
    }
  });
});
