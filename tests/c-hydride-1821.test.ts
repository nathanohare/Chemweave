// @vitest-environment jsdom
//
// Mechanism arrows from reagents typed as one label (coordinators #1821). A borohydride or aluminum hydride gives the pair
// of its B–H or Al–H bond (J. Clayden, N. Greeves, S. Warren, Organic Chemistry, 2nd ed., 2012, chapter 6); which atom
// carries the hydride in the reagents known by name is in L. A. Paquette, ed., Encyclopedia of Reagents for Organic Synthesis.

import { describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

const L = new Doc().style.bondLength;
const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 1, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };
const atom = (id: number): PushEnd => ({ kind: 'atom', id });
const push = (doc: Doc, from: PushEnd, to: PushEnd) => {
  const p = pushArrow(doc, plainMeasure(doc), from, to, { addPair: true, fishhook: false })!;
  doc.edit('arrow', () => doc.addArrow({ ...ARROW, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p) }));
};
const next = (doc: Doc) => { const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())); return { out: productDrawing(doc, r)!, errors: r.issues.filter((i) => i.level === 'error').map((i) => i.text) }; };

/** What is said when an arrow goes from this label to the carbon of formaldehyde. `on`: an element drawn on the label. */
const attack = (label: string, z: number, on?: number, display?: 'dative' | 'hydrogen' | 'ionic'): string[] => {
  const doc = new Doc();
  const [a, c, o] = doc.edit('x', () => {
    const p = doc.addAtom(100, 100, z, { label }).id, q = doc.addAtom(100 + 4 * L, 100, 6).id, r = doc.addAtom(100 + 5 * L, 100, 8).id;
    doc.addBond(q, r, 2);
    if (on) doc.addBond(p, doc.addAtom(100 - L, 100, on).id, 1, display);
    return [p, q, r];
  });
  push(doc, atom(a), atom(c));
  push(doc, { kind: 'bond', id: doc.bondBetween(c, o)!.id }, atom(o));
  return next(doc).errors;
};
const said = (label: string, bond: string, how: string) => [`The electrons ${label} gives are in ${bond} bond. ${how}, then start the arrow at that bond.`];
const DRAW = 'Draw the reagent with that bond', EXPAND = 'Use Expand Label on it';

describe('a hydride reagent typed as one label', () => {
  it('known by name is said to give the pair of its B–H or Al–H bond', () => {
    // (a listed reagent is drawn by Expand Label as that reagent: tests/b-label-charges-2249)
    for (const label of ['DIBAL-H', 'DIBAL', 'DIBALH']) expect(attack(label, 66)).toEqual(said(label, 'an Al–H', EXPAND));
    for (const [label, z] of [['Red-Al', 75], ['LTBA', 3]] as const) expect(attack(label, z)).toEqual(said(label, 'an Al–H', DRAW));
    for (const [label, z] of [['Super-Hydride', 16], ['K-Selectride', 19], ['L-Selectride', 6], ['Li-Selectride', 3], ['9-BBN', 5]] as const) expect(attack(label, z)).toEqual(said(label, 'a B–H', DRAW));
    for (const label of ['DIBAL-D', 'dibal-d', 'lad']) expect(attack(label, 66).join()).toMatch(/gives are in an Al–D bond/);
    expect(attack('Me4NBH(OAc)3', 7).join()).toMatch(/gives are in a B–H bond/);
    expect(attack('Bu4NBH4', 7).join()).toMatch(/gives are in a B–H bond/);
    expect(attack('LAH', 57)).toEqual(said('LAH', 'an Al–H', EXPAND));
    expect(attack('iBu2AlH', 13)).toEqual(said('iBu2AlH', 'an Al–H', EXPAND));
    // (a base or an organolithium known by name is no hydride)
    for (const [label, z] of [['KHMDS', 19], ['BuLi', 3], ['NaOMe', 11], ['BHT', 5]] as const) expect(attack(label, z).join()).not.toMatch(/The electrons/);
  });

  it('with its deuterium written last, or with a bond drawn on it, is said to give that pair', () => {
    for (const [label, z, bond] of [['NaB(OAc)3D', 11, 'a B–D'], ['NaB(CN)D3', 11, 'a B–D'], ['LiAl(OtBu)3D', 3, 'an Al–D']] as const) expect(attack(label, z)).toEqual(said(label, bond, EXPAND));
    for (const [label, z, bond] of [['NaB(OAc)3(D)', 11, 'a B–D'], ['NaB(D)(OAc)3', 11, 'a B–D'], ['iBu2AlD', 13, 'an Al–D']] as const) expect(attack(label, z)).toEqual(said(label, bond, EXPAND));
    for (const [label, z, bond] of [['NaBH3CN', 11, 'a B–H'], ['LiBHEt3', 3, 'a B–H'], ['LiAl(OtBu)3H', 3, 'an Al–H'], ['NaBD4', 11, 'a B–D']] as const) expect(attack(label, z, 6)).toEqual(said(label, bond, DRAW));
    // (9-BBN on a carbon has no B–H)
    expect(attack('9-BBN', 5, 6).join()).not.toMatch(/The electrons/);
  });

  it('is not sent to Expand Label where that draws another structure', () => {
    for (const [label, z] of [['Me4NBH(OAc)3', 7]] as const) expect(attack(label, z)).toEqual(said(label, 'a B–H', DRAW));
    expect(attack('Li(OtBu)3AlH', 3)).toEqual(said('Li(OtBu)3AlH', 'an Al–H', EXPAND));
    for (const [label, z] of [['Na(AcO)3BH', 11], ['LiEt3BH', 3], ['Na(OAc)3BH', 11], ['NaBH3CN', 11], ['NaCNBH3', 11], ['KCNBH3', 19], ['Na(CN)BH3', 11], ['Bu4NBH4', 7]] as const) expect(attack(label, z)).toEqual(said(label, 'a B–H', EXPAND));
  });
});

describe('a typed amine', () => {
  it('bound to boron or a metal has no lone pair to give', () => {
    const none = (label: string) => [`“${label}” has no lone pair to give: its nitrogen's pair is in the bond drawn on it.`];
    expect(attack('NMe3', 7, 5)).toEqual(none('NMe3'));
    expect(attack('NEt3', 7, 30)).toEqual(none('NEt3'));
    expect(attack('NMe3', 7, 5, 'dative')).toEqual(none('NMe3'));
    // (and an arrow that takes the pair the other way, to the boron, gives it none)
    const doc = new Doc();
    const [n, b, c] = doc.edit('x', () => { const p = doc.addAtom(100, 100, 7, { label: 'NMe3' }).id, q = doc.addAtom(100, 100 + L, 5).id, r = doc.addAtom(100 + 4 * L, 100, 6).id; doc.addBond(p, q, 1); return [p, q, r]; });
    push(doc, { kind: 'bond', id: doc.bondBetween(n, b)!.id }, atom(b));
    push(doc, atom(n), atom(c));
    expect(readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())).issues.map((i) => i.text)).toEqual(expect.arrayContaining(none('NMe3')));
    // (one on its own has a pair, and so has an amino group on a carbon)
    expect(attack('NMe3', 7)).toEqual([]);
    expect(attack('NMe2', 7, 6)).toEqual([]);
    // (a hydrogen or ionic bond leaves it the pair)
    expect(attack('NEt3', 7, 8, 'hydrogen')).toEqual([]);
    expect(attack('NEt3', 7, 11, 'ionic')).toEqual([]);
  });
});

describe('a leaving group whose charge is typed in its label', () => {
  it('has no charge left when water leaves a C–OH2+', () => {
    // (the sign alone comes off, never the 2 of N2+, which counts atoms)
    for (const [label, charge, z, left] of [['OH2+', 0, 8, 'OH2'], ['OH2', 1, 8, 'OH2'], ['OH2+', 1, 8, 'OH2'], ['NMe3+', 0, 7, 'NMe3'], ['NH3+', 0, 7, 'NH3']] as const) {
      const doc = new Doc();
      const [c, w] = doc.edit('x', () => { const p = doc.addAtom(100, 100, 6).id, q = doc.addAtom(100 + L, 100, z, { label, charge }).id; doc.addBond(p, q, 1); return [p, q]; });
      push(doc, { kind: 'bond', id: doc.bondBetween(c, w)!.id }, atom(w));
      const { out, errors } = next(doc), x = out.atoms.get(w)!;
      expect(errors).toEqual([]);
      expect([x.label, x.charge, out.atoms.get(c)!.charge]).toEqual([left, 0, 1]);
    }
  });
  it('keeps all its atoms: N3− attacking a carbon, N2 leaving one', () => {
    const doc = new Doc();
    const [n, c, o] = doc.edit('x', () => { const p = doc.addAtom(100, 100, 7, { label: 'N3-' }).id, q = doc.addAtom(100 + 4 * L, 100, 6).id, r = doc.addAtom(100 + 5 * L, 100, 8).id; doc.addBond(q, r, 2); return [p, q, r]; });
    push(doc, atom(n), atom(c));
    push(doc, { kind: 'bond', id: doc.bondBetween(c, o)!.id }, atom(o));
    expect(next(doc).out.atoms.get(n)).toMatchObject({ label: 'N3', charge: 0 });
    const salt = new Doc();
    const [k, d] = salt.edit('x', () => { const p = salt.addAtom(100, 100, 6).id, q = salt.addAtom(100 + L, 100, 7, { label: 'N2+' }).id; salt.addBond(p, q, 1); return [p, q]; });
    push(salt, { kind: 'bond', id: salt.bondBetween(k, d)!.id }, atom(d));
    expect(next(salt).out.atoms.get(d)).toMatchObject({ label: 'N2', charge: 0 });
    // (and with its charge typed as two signs: O2−− attacking a carbon is O2−)
    const oxide = new Doc();
    const [x, y, z] = oxide.edit('x', () => { const p = oxide.addAtom(100, 100, 8, { label: 'O2--' }).id, q = oxide.addAtom(100 + 4 * L, 100, 6).id, r = oxide.addAtom(100 + 5 * L, 100, 8).id; oxide.addBond(q, r, 2); return [p, q, r]; });
    push(oxide, atom(x), atom(y));
    push(oxide, { kind: 'bond', id: oxide.bondBetween(y, z)!.id }, atom(z));
    expect(next(oxide).out.atoms.get(x)).toMatchObject({ label: 'O2', charge: -1 });
  });
});
