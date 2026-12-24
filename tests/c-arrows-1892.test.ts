// @vitest-environment jsdom
//
// Mechanism arrows on ions and reagents typed as one label (coordinators #1892 and #1898). Facts used:
// - The N–H of an ammonium ion is far more acidic than an alcohol's O–H: ethanolamine's conjugate acid pKa 9.50 (CRC Handbook of
//   Chemistry and Physics, Dissociation Constants of Organic Acids and Bases), ethanol 15.5 (same table).
// - O2 2− is peroxide, O2 − superoxide, C2 2− acetylide, S2 2− disulfide(2−), I3 − triiodide and Hg2 2+ dimercury(2+): IUPAC Red
//   Book 2005, table IX.
// - Formal charge = valence electrons − non-bonding electrons − bonds: P. H. Scudder, Electron Flow in Organic Chemistry, 2nd ed., 2013, chapter 1.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Arrow } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { drawUndrawnH, undrawnCount, undrawnWays } from '../src/chem/undrawn-hydrogens';
import { endAt, startAt } from '../src/chem/arrow-ends';
import { arrowRules, pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { toMolfile } from '../src/chem/molfile';
import { makePin } from '../src/chem/pins';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { plainMeasure } from '../src/chem/reaction';
import type { Vec } from '../src/geom';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
beforeAll(() => {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});
beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ''; });

const L = new Doc().style.bondLength;
function open(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  document.body.append(host);
  host.append(scene, overlay);
  Object.assign(overlay, { setPointerCapture: () => undefined, releasePointerCapture: () => undefined, hasPointerCapture: () => false });
  const said: string[] = [], ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  ed.onNotice = (t: string) => { said.push(t); };
  const v = (ed as unknown as { r: { view: { scale: number; ox: number; oy: number } } }).r.view;
  v.scale = 4; v.ox = 0; v.oy = 0;
  const send = (type: string, p: Vec, alt = false, ctrl = false) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: p.x * v.scale, clientY: p.y * v.scale, button: 0, buttons: type === 'pointerup' ? 0 : 1, altKey: alt, ctrlKey: ctrl });
    Object.assign(e, { pointerId: 1, pointerType: 'mouse' });
    overlay.dispatchEvent(e);
  };
  const drag = (a: Vec, b: Vec, rest: { start?: boolean; end?: Vec; alt?: boolean } = {}) => {
    send('pointermove', a, rest.alt);
    if (rest.start) vi.advanceTimersByTime(1000);
    send('pointerdown', a, rest.alt);
    send('pointermove', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, rest.alt);
    if (rest.end) { send('pointermove', rest.end); vi.advanceTimersByTime(1000); }
    send('pointermove', b, rest.alt); send('pointerup', b, rest.alt);
  };
  return { ed, said, send, drag };
}
/** One atom at (100, 100) with carbons on it (angles, y down), and a hydroxide or a methyl cation two and a half bonds to its left. */
function scene(z: number, label: string | null, charge: number, on: number[] = [], other: [z: number, charge: number] = [8, -1]) {
  const doc = new Doc();
  const ids = doc.edit('build', () => {
    const a = doc.addAtom(100, 100, z, { label, charge });
    const cs = on.map((t) => { const c = doc.addAtom(100 + L * Math.cos((t * Math.PI) / 180), 100 + L * Math.sin((t * Math.PI) / 180), 6); doc.addBond(a.id, c.id, 1); return c.id; });
    return { a: a.id, cs, o: doc.addAtom(100 - 3 * L, 100, other[0], { charge: other[1] }).id };
  });
  const e = open(doc);
  e.ed.setTool('arrow-curved');
  return { doc, ...ids, ...e, at: (id: number): Vec => { const x = doc.atoms.get(id)!; return { x: x.x, y: x.y }; } };
}
const theArrow = (doc: Doc) => [...doc.arrows.values()][0];
const theH = (doc: Doc) => [...doc.atoms.values()].find((x) => x.z === 1 && !x.label);


const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 1, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };
const atomEnd = (id: number): PushEnd => ({ kind: 'atom', id });
/** An arrow drawn between two ends, stuck to them. */
const push = (doc: Doc, from: PushEnd, to: PushEnd, fishhook = false) => {
  const p = pushArrow(doc, plainMeasure(doc), from, to, { addPair: true, fishhook })!;
  doc.edit('arrow', () => doc.addArrow({ ...ARROW, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), headStyle: fishhook ? 'halfLeft' : 'full' }));
};
const next = (doc: Doc) => { const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())); return { out: productDrawing(doc, r)!, errors: r.issues.filter((i) => i.level === 'error') }; };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => { RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')(); }, 30000);
const smiles = (doc: Doc): string => { const m = RDKit.get_mol(toMolfile(doc, doc.atoms.keys()).molblock); try { return m.get_smiles() as string; } finally { m.delete(); } };

describe('the hydrogen offered on a cation typed as one label', () => {
  /** The label, its element and its charge once the hydrogen offered on it is drawn; null where none is. */
  const less = (z: number, label: string, bond = false) => {
    const doc = new Doc(), m = plainMeasure(doc);
    const id = doc.edit('x', () => { const a = doc.addAtom(100, 100, z, { label }).id; if (bond) doc.addBond(a, doc.addAtom(100, 100 + L, 6).id, 1); return a; });
    if (!undrawnCount(doc, id)) return null;
    doc.edit('h', () => { drawUndrawnH(doc, m, { atom: id, way: undrawnWays(doc, m, id)[0] }); });
    const a = doc.atoms.get(id)!;
    return [a.label, a.z, a.charge];
  };
  // no source needed: each label is the same ion with one N–H hydrogen drawn as an atom
  it('is the N–H of an ammonium ion with its carbons written out', () => {
    for (const [label, z, want] of [['CH3NH3+', 6, 'NH2CH3'], ['CH3CH2NH3+', 6, 'NH2CH2CH3'], ['PhCH2NH3+', 6, 'NH2CH2Ph'], ['H3NCH3+', 7, 'NH2CH3'], ['Et3HN+', 6, 'NEt3']] as const) expect(less(z, label), label).toEqual([want, 7, 1]);
    expect(less(7, 'NH2CH3+', true)).toEqual(['NHCH3', 7, 1]);
    // (nor is an atom's branch left behind when the label is turned round)
    for (const [label, want] of [['CH3CH(OH)CH2NH3+', 'NH2CH2CH(OH)CH3'], ['MeC(O)CH2NH3+', 'NH2CH2C(O)Me'], ['NH2COCH2CH2NH3+', 'NH2CH2CH2CONH2'], ['H2NC6H4NH3+', 'NH2C6H4NH2']] as const) expect(less(label.startsWith('N') || label.startsWith('H') ? 7 : 6, label), label).toEqual([want, 7, 1]);
    // (one with a bond missing has none to offer)
    expect(less(7, 'NHMe2+')).toBeNull();
  });
  it('is the N–H, not the O–H, of an amino alcohol’s ion', () => {
    expect(less(8, 'HOCH2CH2NH3+')).toEqual(['NH2CH2CH2OH', 7, 1]);
    // (none rather than the O–H where the ammonium is in the middle)
    expect(less(8, 'HOCH2CH2NHMe2+')).toBeNull();
    // (of two amines, the one written with the plus)
    expect(less(7, 'H2NCH2CH2NH3+')).toEqual(['NH2CH2CH2NH2', 7, 1]);
  });
  // no source needed: the same ion with one O–H hydrogen drawn as an atom
  it('is the O–H of an oxonium ion', () => {
    for (const [label, want] of [['CH3OH2+', 'OHCH3'], ['EtOH2+', 'OHEt'], ['Me2OH+', 'OMe2']] as const) expect(less(6, label), label).toEqual([want, 8, 1]);
  });
});

/** A label that attacks formaldehyde: its atom after the step, the product and the errors. */
const attack = (label: string, z: number) => {
  const doc = new Doc();
  const [a, c, o] = doc.edit('x', () => { const p = doc.addAtom(100, 100, z, { label }).id, q = doc.addAtom(100 + 4 * L, 100, 6).id, r = doc.addAtom(100 + 5 * L, 100, 8).id; doc.addBond(q, r, 2); return [p, q, r]; });
  push(doc, atomEnd(a), atomEnd(c));
  push(doc, { kind: 'bond', id: doc.bondBetween(c, o)!.id }, atomEnd(o));
  const { out, errors } = next(doc);
  return { atom: out?.atoms.get(a), out, errors: errors.map((i) => i.text) };
};

describe('an ion typed as one label', () => {
  // no source needed: the ion as typed, bonded to formaldehyde's carbon, whose oxygen takes the C=O pair
  it('with a space before its charge keeps its atoms and its charge in the product', () => {
    for (const label of ['O2 2-', 'O2 2−']) { const { atom, out, errors } = attack(label, 8); expect([atom!.label, atom!.charge, errors], label).toEqual(['O2', -1, []]); expect(smiles(out)).toBe('[O-]CO[O-]'); }
    expect(attack('Cl -', 17).atom).toMatchObject({ label: 'Cl', charge: 0 });
    // (dimercury(2+) that takes a pair from chloride)
    const doc = new Doc(), [hg, cl] = doc.edit('x', () => [doc.addAtom(100, 100, 80, { label: 'Hg2 2+' }).id, doc.addAtom(100 + 3 * L, 100, 17, { charge: -1 }).id]);
    push(doc, atomEnd(cl), atomEnd(hg));
    expect(next(doc).out.atoms.get(hg)).toMatchObject({ label: 'Hg2', charge: 1 });
  });
  // no source needed: the ion as typed, bonded to formaldehyde's carbon, whose oxygen takes the C=O pair
  it('of two atoms with two minus signs gains no hydrogens', () => {
    expect(smiles(attack('S2--', 16).out)).toBe('[O-]CS[S-]');
    expect(smiles(attack('C2--', 6).out)).toBe('[C-]#CC[O-]');
  });
  it('of several atoms with its charge on another is said to need drawing out', () => {
    for (const [label, z] of [['I3-', 53], ['I3 -', 53], ['SO4 2-', 16], ['NO3 -', 7], ['CO32-', 6], ['HCO3-', 6]] as const) expect(attack(label, z).errors, label).toEqual([`“${label}” can't show which of its atoms this arrow is at. Use Expand Label on it, then draw the arrow at that atom.`]);
    // (a carboxylate's label starts with its O)
    expect(attack('AcO -', 6).errors).toEqual([]);
  });
  it('that is superoxide is sent to Expand Label, for its unpaired electron', () => {
    for (const label of ['O2 -', 'O₂−', 'O₂⁻', 'O2⁻']) expect(attack(label, 8).errors.join(), label).toMatch(/read as superoxide.*Use Expand Label/);
    for (const label of ['O3-', 'O₃−']) expect(attack(label, 8).errors.join(), label).toMatch(/read as ozonide/);
    // (O2- typed plainly is oxide, O²⁻, as S2- is sulfide: it gives a pair and keeps one minus)
    for (const label of ['O2-', 'O2−']) { const { atom, errors } = attack(label, 8); expect([atom!.label, atom!.charge, errors], label).toEqual(['O', -1, []]); }
    // (a peroxide typed as an O2 label on a carbon is no superoxide)
    const doc = new Doc(), [c, o] = doc.edit('x', () => { const p = doc.addAtom(100, 100, 6).id, q = doc.addAtom(100 + L, 100, 8, { label: 'O2-' }).id, r = doc.addAtom(100 + 5 * L, 100, 6).id; doc.addBond(p, q, 1); return [r, q]; });
    push(doc, atomEnd(o), atomEnd(c));
    expect(next(doc).errors.map((i) => i.text).join()).not.toMatch(/superoxide/);
  });
});

describe('a reagent typed as one label', () => {
  it('with a plus and no lone pair gives no electrons', () => {
    for (const [label, z] of [['NH4+', 7], ['MeNH3+', 6]] as const) {
      const doc = new Doc(), id = doc.edit('x', () => doc.addAtom(100, 100, z, { label }).id);
      expect(startAt(doc, atomEnd(id), 2), label).toBeNull();
      expect(attack(label, z).errors.join(), label).toMatch(/has no lone pair to give/);
    }
    // (water's oxygen in H3O+ has a pair, choline's O and an amine or ethoxide beside the cation have theirs, and iron has its d electrons)
    for (const [label, z] of [['H3O+', 8], ['HOCH2CH2NMe3+', 8], ['Me2NCH2CH2NH3+', 7], ['EtO-Na+', 6], ['Fe2+', 26], ['Cp2Fe+', 6]] as const) {
      const doc = new Doc(), id = doc.edit('x', () => doc.addAtom(100, 100, z, { label }).id);
      expect(startAt(doc, atomEnd(id), 2), label).not.toBeNull();
    }
  });
  it('with a hydride on silicon, tin or a later boron is said to give the pair of that bond', () => {
    for (const [label, z, bond] of [['Et3SiH', 6, 'an Si–H'], ['HSiCl3', 14, 'an Si–H'], ['Bu3SnH', 6, 'an Sn–H'], ['pinBH', 6, 'a B–H'], ['NH3BH3', 7, 'a B–H'], ['H3NBH3', 7, 'a B–H']] as const) expect(attack(label, z).errors.join(), label).toContain(`gives are in ${bond} bond.`);
    for (const label of ['NaH', 'KH']) expect(attack(label, label === 'NaH' ? 11 : 19).errors, label).toEqual([`“${label}” gives the pair of its hydride. Draw the hydride as H⁻, then start the arrow at it.`]);
    // (a silanol's oxygen has pairs of its own)
    expect(attack('HOSiH3', 8).errors.join()).not.toMatch(/Si–H/);
  });
});

describe('an arrow', () => {
  /** An ion with its minus circled and drawn beside it. */
  const circled = (z: number, label: string | null) => {
    const s = scene(z, label, -1, [], [6, 1]), at = { x: 114.5, y: 88.5 };
    const sign = s.doc.edit('sign', () => {
      s.doc.updateAtom(s.a, { hideCharge: true });
      const g = s.doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 112, y1: 86, x2: 117, y2: 91 });
      s.doc.updateShape(g.id, { pin: makePin(s.doc, 'atom', [s.a], at, { x: 1, y: 0 }) ?? undefined });
      return g.id;
    });
    return { ...s, sign, signAt: at };
  };
  it('dragged from the circled minus of a borohydride starts at a B–H bond', () => {
    for (const [z, label] of [[5, 'BH4'], [5, null], [13, 'AlH4']] as const) {
      const s = circled(z, label);
      s.drag(s.signAt, s.at(s.o));
      expect(theArrow(s.doc).pin!.tail!.ref, String(label)).toEqual(expect.arrayContaining([s.a, theH(s.doc)!.id]));
    }
  });
  it('does not start at the minus of H4B, PF6 or SbF6', () => {
    arrowRules.fromMinus = true;
    try {
      for (const [z, label] of [[1, 'H4B'], [1, 'H4Al'], [15, 'PF6'], [51, 'SbF6']] as const) { const s = circled(z, label); expect(startAt(s.doc, { kind: 'pair', id: s.sign }, 2), label).toBeNull(); }
      const p = circled(15, 'PF2');
      expect(startAt(p.doc, { kind: 'pair', id: p.sign }, 2)).not.toBeNull();
    } finally { arrowRules.fromMinus = false; }
  });
  // Helium's shell is full with two electrons (Scudder, chapter 1).
  it('does not end on helium', () => {
    const s = scene(8, null, -1, [], [2, 0]);
    expect(endAt(s.doc, atomEnd(s.a), atomEnd(s.o))).toBeNull();
    for (const z of [10, 18]) { const t = scene(8, null, -1, [], [z, 0]); expect(endAt(t.doc, atomEnd(t.a), atomEnd(t.o))).toBeNull(); }
    push(s.doc, atomEnd(s.a), atomEnd(s.o));
    expect(next(s.doc).errors.map((i) => i.text).join()).toMatch(/helium has a full shell/);
    s.doc.edit('He+', () => s.doc.updateAtom(s.o, { charge: 1 }));
    expect(endAt(s.doc, atomEnd(s.a), atomEnd(s.o))).not.toBeNull();
  });
});
