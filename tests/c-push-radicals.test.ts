// @vitest-environment jsdom
//
// Arrows at atoms typed as labels: a radical's dot (Br•) and an ion's charge (RO−, OPPh3+, CO2−) go with the electrons that move.

import { expect, it } from 'vitest';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import { makePin } from '../src/chem/pins';
import { Doc } from '../src/model';

/** An arrow added to a drawing, a fishhook unless `headStyle` says otherwise. */
function fishhook(doc: Doc, from: PushEnd, to: PushEnd, headStyle = 'halfLeft'): void {
  const p = pushArrow(doc, plainMeasure(doc), from, to)!;
  doc.edit('arrow', () => doc.addArrow({ tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), headStyle, tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6 } as never));
}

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
  for (const [label, after] of [['Br•', 'Br'], ['•Br', 'Br'], ['Cl·', 'Cl'], ['HO•', 'OH'], ['tBuO•', 'OtBu'], ['R•', 'R'], ['Br', 'Br'], ['HO', 'OH'], ['CF3', 'CF3'], ['CH3', 'CH3']]) {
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
  for (const [nu, label] of [['RO−', 'OR'], ['NC−', 'CN']]) expect(moved(nu, 'Br', [[0, 1], ['bond', 2]]), nu).toEqual([label, 0, 'C', 0, 'Br', -1]);
  // (triphenylphosphine oxide leaves in a Mitsunobu reaction: Clayden, 2nd ed., chapter 15)
  expect(moved('RO−', 'OPPh3+', [[0, 1], ['bond', 2]])).toEqual(['OR', 0, 'C', 0, 'OPPh3', 0]);
  // (a carboxylate loses carbon dioxide; no source needed: the charges add up)
  expect(moved('RO−', 'CO2−', [['bond', 1]]).slice(-4)).toEqual(['C', -1, 'CO2', 0]);
  // (a charge elsewhere in the group stays: choline leaves as its zwitterion, and an ylide of nitrogen has both)
  for (const on of ['OCH2CH2NMe3+', 'CH2NMe3+', 'OCH2CH2NH3+']) expect(moved('RO−', on, [[0, 1], ['bond', 2]]), on).toEqual(['OR', 0, 'C', 0, on, -1]);
});

it('a radical typed with its dot has one electron to give, not a pair', () => {
  const doc = new Doc(), [a, b] = doc.edit('build', () => [doc.addAtom(100, 100, 6, { label: 'CH3•' }).id, doc.addAtom(140, 100, 6, { charge: 1 }).id]), m = plainMeasure(doc);
  const p = pushArrow(doc, m, { kind: 'atom', id: a }, { kind: 'atom', id: b })!;
  doc.edit('arrow', () => doc.addArrow({ tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, headLength: 6, headWidth: 1.5 }));
  expect(readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys())).issues.map((i) => i.text).join()).toContain('one unpaired electron, not a pair');
});

it('a label that starts with CH3 is written from the atom that had the dot or the charge, and a dot typed first says which element it is', () => {
  // (methoxide and ethoxide give ethers, and a thiolate a sulfide, by SN2: Clayden, Organic Chemistry, 2nd ed., chapters 15 and 17)
  for (const [nu, label] of [['CH3O−', 'OCH3'], ['CH3CH2O−', 'OCH2CH3'], ['CH3S−', 'SCH3'], ['PhCO2−', 'O2CPh']]) expect(moved(nu, 'Br', [[0, 1], ['bond', 2]]), nu).toEqual([label, 0, 'C', 0, 'Br', -1]);
  // (no source needed: a carbanion or phenoxide with a nitrile or nitro group is joined by the atom with its minus)
  for (const [nu, label] of [['NCCH2−', 'CH2CN'], ['O2NCH2−', 'CH2NO2'], ['O2NC6H4O−', 'OC6H4NO2'], ['O2NC6H4S−', 'SC6H4NO2'], ['HC≡C−', 'HC≡C']]) expect(moved(nu, 'Br', [[0, 1], ['bond', 2]]), nu).toEqual([label, 0, 'C', 0, 'Br', -1]);
  // (an alkoxyl radical bonds by its oxygen: Clayden, 2nd ed., chapter 37)
  expect([added('CH3O•').label, added('CH3S•').label, added('C2H5O•').label]).toEqual(['OCH3', 'SCH3', 'OC2H5']);
  const doc = new Doc(), [x, c] = doc.edit('build', () => [doc.addAtom(100, 100, 6, { label: '•Br' }).id, doc.addAtom(140, 100, 6, { label: 'CH3•' }).id]), m = plainMeasure(doc);
  for (const id of [x, c]) fishhook(doc, { kind: 'atom', id }, { kind: 'gap', a1: x, a2: c });
  const out = productDrawing(doc, readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys())))!;
  // (no source needed: 35 is bromine)
  expect([out.atoms.get(x)!.label, out.atoms.get(x)!.z]).toEqual(['Br', 35]);
});

it('a phosphonium or sulfonium CH2 that loses a proton is the ylide, with both charges', () => {
  // (phosphonium and sulfonium ylides: Clayden, 2nd ed., chapter 27)
  for (const on of ['CH2PPh3+', 'CH2SMe2+']) {
    const doc = new Doc(), [b, h, c] = doc.edit('build', () => { const at = [doc.addAtom(60, 100, 8, { label: 'RO−' }).id, doc.addAtom(100, 100, 1, { label: 'H' }).id, doc.addAtom(115, 100, 6, { label: on }).id]; doc.addBond(at[1], at[2], 1); return at; }), m = plainMeasure(doc);
    fishhook(doc, { kind: 'atom', id: b }, { kind: 'atom', id: h }, 'full');
    fishhook(doc, { kind: 'bond', id: doc.bondBetween(h, c)!.id }, { kind: 'atom', id: c }, 'full');
    const a = productDrawing(doc, readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys())))!.atoms.get(c)!;
    expect([a.label, a.charge]).toEqual([on, -1]);
  }
});

it('a bromine radical typed with its dot keeps its three lone pairs once bonded', () => {
  const doc = new Doc(), [x, c] = doc.edit('build', () => {
    const at = [doc.addAtom(100, 100, 35, { label: 'Br•' }).id, doc.addAtom(140, 100, 6, { label: 'CH3•' }).id];
    for (const [dx, dy] of [[-9, 0], [0, -9], [0, 9]]) doc.addShape({ kind: 'symbol', symbol: 'LonePair', x1: 99 + dx, y1: 100 + dy, x2: 101 + dx, y2: 100 + dy, pin: makePin(doc, 'atom', [at[0]], { x: 100 + dx, y: 100 + dy })! } as never);
    return at;
  }), m = plainMeasure(doc);
  for (const id of [x, c]) fishhook(doc, { kind: 'atom', id }, { kind: 'gap', a1: x, a2: c });
  const out = productDrawing(doc, readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys())))!;
  expect([...out.shapes.values()].filter((s) => s.symbol === 'LonePair')).toHaveLength(3);
});

it('a labeled methoxide keeps its mass number on the atom that had it', () => {
  // (no source needed: an arrow moves electrons, not nuclei)
  for (const [z, isotope] of [[6, 13], [8, 18]]) {
    const doc = new Doc(), [x, c] = doc.edit('build', () => [doc.addAtom(100, 100, z, { label: 'CH3O−', isotope }).id, doc.addAtom(140, 100, 6, { charge: 1 }).id]), m = plainMeasure(doc);
    fishhook(doc, { kind: 'atom', id: x }, { kind: 'atom', id: c }, 'full');
    const a = productDrawing(doc, readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys())))!.atoms.get(x)!;
    // (the mass number is drawn on the C of H3CO, as for a label typed so)
    expect([a.label, a.z, a.isotope]).toEqual([z === 6 ? 'H3CO' : 'OCH3', z, isotope]);
  }
});

it('a label that can’t be turned safely is joined by its charged atom and written as it was typed', () => {
  // (no source needed: the group stays the same one, no peroxide and no reversed ester)
  for (const [nu, label] of [['CH3O(CH2)2O−', 'H3CO(CH2)2O'], ['CH3CH2CO2CH2CH2O−', 'H3CCH2CO2CH2CH2O'], ['PhOCOC6H4O−', 'PhOCOC6H4O'], ['CH3OCH2CH2O−', 'OCH2CH2OCH3']]) expect(moved(nu, 'Br', [[0, 1], ['bond', 2]]), nu).toEqual([label, 0, 'C', 0, 'Br', -1]);
});

/** The product of `label` and a second atom typed `other` by one fishhook from each, or what is said where none is drawn. */
function joinedTo(label: string, other: string, bonded = false, isotope?: number): string {
  const doc = new Doc(), [x, y] = doc.edit('build', () => {
    const at = [doc.addAtom(100, 100, 6, { label, ...(isotope ? { isotope } : {}) }).id, doc.addAtom(160, 100, 6, { label: other }).id];
    if (bonded) doc.addBond(doc.addAtom(60, 100, 6).id, at[0], 1);
    return at;
  }), m = plainMeasure(doc);
  for (const id of [x, y]) fishhook(doc, { kind: 'atom', id }, { kind: 'gap', a1: x, a2: y });
  const reading = readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys())), out = productDrawing(doc, reading);
  return out ? out.atoms.get(x)!.label! : reading.issues.filter((i) => i.level === 'error').map((i) => i.text).join();
}

it('no product is drawn where the atom a label joins by can’t be told', () => {
  // (no source needed: a name read letter by letter, a second bond the CH2 has no room for, and a mass number on one of two carbons)
  expect([joinedTo('TEMPO•', 'CH3•'), joinedTo('DPPH•', 'CH3•'), joinedTo('CH2O•', 'CH3•', true), joinedTo('CH3CH2O•', 'CH3•', false, 13)].map((t) => /^It can't be told which atom of “[^”]+” has the new bond/.test(t))).toEqual([true, true, true, true]);
  expect([joinedTo('CH2•', 'CH3•', true), joinedTo('CH3CH2O•', 'CH3•')]).toEqual(['CH2', 'OCH2CH3']);
});

it('an ion typed C2H5O− or CHCl2− has a pair to give', () => {
  // (ethoxide and ethanethiolate are nucleophiles in SN2: Clayden, Organic Chemistry, 2nd ed., chapter 15)
  for (const label of ['C2H5O−', 'C2H5S−', 'C3H7O−', 'CHCl2−', 'CH3CH2−']) {
    const doc = new Doc(), [x, c] = doc.edit('build', () => [doc.addAtom(100, 100, 6, { label }).id, doc.addAtom(140, 100, 6, { charge: 1 }).id]), m = plainMeasure(doc);
    fishhook(doc, { kind: 'atom', id: x }, { kind: 'atom', id: c }, 'full');
    const reading = readPushes(doc, m, pushArrowsOf(doc, doc.arrows.keys()));
    productDrawing(doc, reading);
    expect(reading.issues.filter((i) => i.level === 'error'), label).toEqual([]);
  }
});
