// @vitest-environment jsdom
//
// Arrows at atoms typed as labels: a radical's dot (Br•) and an ion's charge (RO−, OPPh3+, CO2−) go with the electrons that move.

import { expect, it } from 'vitest';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { Doc } from '../src/model';

/** A radical written as this label adds to ethylene (three fishhooks): its label and the unpaired electrons of it and of the far carbon after. */
function added(label: string): { label?: string | null; radical?: string; far?: string } {
  const doc = new Doc(), L = doc.style.bondLength;
  const [x, c1, c2] = doc.edit('build', () => {
    const ids = [doc.addAtom(100, 100, /Br/.test(label) ? 35 : /O/.test(label) ? 8 : /Cl/.test(label) ? 17 : 6, { label }).id, doc.addAtom(100 + 2 * L, 100, 6).id, doc.addAtom(100 + 2.87 * L, 100 + 0.5 * L, 6).id];
    doc.addBond(ids[1], ids[2], 2);
    return ids;
  });
  const m = plainMeasure(doc), pi: PushEnd = { kind: 'bond', id: doc.bondBetween(c1, c2)!.id }, gap: PushEnd = { kind: 'gap', a1: x, a2: c1 };
  for (const [from, to] of [[{ kind: 'atom', id: x }, gap], [pi, gap], [pi, { kind: 'atom', id: c2 }]] as [PushEnd, PushEnd][]) {
    const p = pushArrow(doc, m, from, to)!;
    doc.edit('arrow', () => doc.addArrow({ tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), headStyle: 'halfLeft', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }));
  }
  const reading = readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys()));
  expect(reading.issues.filter((i) => i.level === 'error'), label).toEqual([]);
  const out = productDrawing(doc, reading)!;
  expect(out.bondBetween(x, c1)?.order, label).toBe(1);
  return { label: out.atoms.get(x)!.label, radical: out.atoms.get(x)!.radical, far: out.atoms.get(c2)!.radical };
}

it('a radical typed with its dot, or as the formula of one, has none once it is bonded', () => {
  // (Br• and HO• add to an alkene to give a carbon radical: Clayden, Organic Chemistry, 2nd ed., chapter 37)
  for (const [label, after] of [['Br•', 'Br'], ['•Br', 'Br'], ['Cl·', 'Cl'], ['HO•', 'HO'], ['tBuO•', 'tBuO'], ['R•', 'R'], ['Br', 'Br'], ['HO', 'HO'], ['CF3', 'CF3'], ['CH3', 'CH3']]) {
    expect(added(label), label).toEqual({ label: after, radical: undefined, far: 'doublet' });
  }
});

it('O2, with an even number of electrons, keeps an unpaired one on its label', () => {
  // (autoxidation, R• + O2 → ROO•: Clayden, Organic Chemistry, 2nd ed., chapter 37)
  expect(added('O2')).toEqual({ label: 'O2', radical: 'doublet', far: 'doublet' });
});

/** Labels and charges after the arrows `from` > `to` on CH3–`on` beside `nu`: an arrow end is an atom (0 `nu`, 1 the carbon, 2 `on`) or the bond 1–2. */
function moved(nu: string, on: string, arrows: [number | 'bond', number][]): (string | number)[] {
  const doc = new Doc(), L = doc.style.bondLength, z = (l: string) => (/^O/.test(l) || l === 'RO−' ? 8 : /^Br/.test(l) ? 35 : 6);
  const ids = doc.edit('build', () => {
    const at = [doc.addAtom(100, 100, z(nu), { label: nu }).id, doc.addAtom(100 + 2 * L, 100, 6).id, doc.addAtom(100 + 3 * L, 100, z(on), { label: on }).id];
    doc.addBond(at[1], at[2], 1);
    return at;
  });
  const m = plainMeasure(doc), end = (e: number | 'bond'): PushEnd => (e === 'bond' ? { kind: 'bond', id: doc.bondBetween(ids[1], ids[2])!.id } : { kind: 'atom', id: ids[e] });
  for (const [from, to] of arrows) {
    const p = pushArrow(doc, m, end(from), end(to))!;
    doc.edit('arrow', () => doc.addArrow({ tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }));
  }
  const out = productDrawing(doc, readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys())))!;
  return ids.flatMap((id) => { const a = out.atoms.get(id); return a ? [a.label ?? 'C', a.charge] : []; });
}

it('the charge typed in a label is gone once an arrow has used it', () => {
  // (an alkoxide RO− and cyanide NC− each give a neutral ether and nitrile by SN2: Clayden, 2nd ed., chapter 15)
  for (const nu of ['RO−', 'NC−']) expect(moved(nu, 'Br', [[0, 1], ['bond', 2]]), nu).toEqual([nu.slice(0, 2), 0, 'C', 0, 'Br', -1]);
  // (triphenylphosphine oxide leaves in a Mitsunobu reaction: Clayden, 2nd ed., chapter 15)
  expect(moved('RO−', 'OPPh3+', [[0, 1], ['bond', 2]])).toEqual(['RO', 0, 'C', 0, 'OPPh3', 0]);
  // (a carboxylate loses carbon dioxide; no source needed: the charges add up)
  expect(moved('RO−', 'CO2−', [['bond', 1]]).slice(-4)).toEqual(['C', -1, 'CO2', 0]);
  // (a charge elsewhere in the group stays: choline leaves as its zwitterion, and an ylide of nitrogen has both)
  for (const on of ['OCH2CH2NMe3+', 'CH2NMe3+', 'OCH2CH2NH3+']) expect(moved('RO−', on, [[0, 1], ['bond', 2]]), on).toEqual(['RO', 0, 'C', 0, on, -1]);
});

it('a radical typed with its dot has one electron to give, not a pair', () => {
  const doc = new Doc(), [a, b] = doc.edit('build', () => [doc.addAtom(100, 100, 6, { label: 'CH3•' }).id, doc.addAtom(140, 100, 6, { charge: 1 }).id]), m = plainMeasure(doc);
  const p = pushArrow(doc, m, { kind: 'atom', id: a }, { kind: 'atom', id: b })!;
  doc.edit('arrow', () => doc.addArrow({ tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }));
  expect(readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys())).issues.map((i) => i.text).join()).toContain('one unpaired electron, not a pair');
});
