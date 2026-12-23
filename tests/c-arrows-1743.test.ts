// @vitest-environment jsdom
//
// Mechanism arrows, lone pairs and undrawn hydrogens (coordinators #1743). Electrons are counted as formal charge =
// valence electrons − non-bonding electrons − bonds (P. H. Scudder, Electron Flow in Organic Chemistry, 2nd ed., 2013,
// chapter 1); an arrow bond's pair is its donor's, used in the bond.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { undrawnCount, undrawnWays, drawUndrawnH, originOf } from '../src/chem/undrawn-hydrogens';
import { startAt } from '../src/chem/arrow-ends';
import { arrowRules, bendSide, isLonePair, pairOwner, pushArrow, pushPins, type PushEnd } from '../src/chem/mechanism';
import { pairCount } from '../src/chem/lone-pairs';
import { atomWarnings } from '../src/chem/warnings';
import { productDrawing, pushArrowsOf, readPushes } from '../src/chem/push-electrons';
import { interpretArrow, plainMeasure, reactionSteps, schemeItems } from '../src/chem/reaction';
import { arrowEllipse } from '../src/objects';
import { readCdxml } from '../src/io/cdxml';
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
const undoOne = (s: ReturnType<typeof scene>, label: string | null) => {
  s.doc.undo();
  expect([s.doc.arrows.size, !!theH(s.doc), s.doc.atoms.get(s.a)!.label]).toEqual([0, false, label]);
};


const ARROW: Omit<Arrow, 'id'> = { tail: { x: 0, y: 0 }, head: { x: 1, y: 0 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };
const atomEnd = (id: number): PushEnd => ({ kind: 'atom', id });
/** Two atoms a bond apart, joined by a bond of this kind from the first to the second. */
const joined = (a: [z: number, charge: number], b: [z: number, charge: number], display: 'dative' | 'hydrogen') => {
  const doc = new Doc();
  const [x, y] = doc.edit('build', () => {
    const p = doc.addAtom(100, 100, a[0], { charge: a[1] }).id, q = doc.addAtom(100 + L, 100, b[0], { charge: b[1] }).id;
    doc.addBond(p, q, 1, display);
    return [p, q];
  });
  return { doc, x, y };
};
/** An arrow drawn between two ends, stuck to them. */
const push = (doc: Doc, from: PushEnd, to: PushEnd, fishhook = false) => {
  const p = pushArrow(doc, plainMeasure(doc), from, to, { addPair: true, fishhook })!;
  doc.edit('arrow', () => doc.addArrow({ ...ARROW, tail: p.tail, head: p.head, sweep: p.sweep, ...(p.bez ? { bez: p.bez } : {}), pin: pushPins(doc, p), headStyle: fishhook ? 'halfLeft' : 'full' }));
};
const next = (doc: Doc) => { const r = readPushes(doc, plainMeasure(doc), pushArrowsOf(doc, doc.arrows.keys())); return { out: productDrawing(doc, r)!, errors: r.issues.filter((i) => i.level === 'error') }; };
const pairsOf = (doc: Doc, id: number | null) => [...doc.shapes.values()].filter((s) => isLonePair(s) && pairOwner(doc, s) === id).length;
/** Lone pairs drawn on an atom with the Lone Pair tool, one for each click. */
const pairsBy = (doc: Doc, id: number, n: number) => { const s = open(doc); s.ed.setTool('sym-lonepair'); const a = doc.atoms.get(id)!, p = { x: a.x, y: a.y }; for (let i = 0; i < n; i++) { s.send('pointermove', p); s.send('pointerdown', p); s.send('pointerup', p); } return s; };

describe('the electrons of an atom', () => {
  it('with an arrow or hydrogen bond are counted: H3N→BH3 has no lone pair to give, a hydrogen-bonded water has two', () => {
    const { doc, x: n, y: b } = joined([7, 0], [5, 0], 'dative');
    expect(startAt(doc, atomEnd(n), 2)).toBeNull();
    expect(atomWarnings(doc, doc.atoms.get(n)!, 1).join()).toMatch(/room for none/);
    push(doc, { kind: 'atom', id: n }, { kind: 'gap', a1: n, a2: b });
    expect(next(doc).errors.map((i) => i.text).join()).toMatch(/no lone pair to give/);
    const w = joined([8, 0], [8, 0], 'hydrogen');
    expect(startAt(w.doc, atomEnd(w.x), 2)).toEqual(atomEnd(w.x));
    expect(atomWarnings(w.doc, w.doc.atoms.get(w.x)!, 2)).toEqual([]);
    expect(atomWarnings(w.doc, w.doc.atoms.get(w.x)!, 3).join()).toMatch(/room for 2/);
  });

  it('a circled minus on BH4− is no lone pair for an arrow to start from, one on hydroxide is', () => {
    arrowRules.fromMinus = true;
    try {
      for (const [z, label, ok] of [[5, null, false], [5, 'BH4', false], [5, 'BF4', false], [8, null, true]] as const) {
        const doc = new Doc();
        const s = doc.edit('x', () => { doc.addAtom(100, 100, z, { label, charge: -1, hideCharge: true }); return doc.addShape({ kind: 'symbol', symbol: 'CircleMinus', x1: 104, y1: 90, x2: 109, y2: 95 }).id; });
        expect(startAt(doc, { kind: 'pair', id: s }, 2)?.kind === 'pair').toBe(ok);
        // (none in a label's own boron or aluminum; a carboxylate's minus is its oxygen's)
        if (label === 'BF4') expect(startAt(doc, { kind: 'pair', id: s }, 2)).toBeNull();
        doc.edit('CO2', () => doc.updateAtom([...doc.atoms.keys()][0], { z: 6, label: 'CO2' }));
        expect(startAt(doc, { kind: 'pair', id: s }, 2)).not.toBeNull();
      }
    } finally { arrowRules.fromMinus = false; }
  });

  it('helium has one lone pair', () => {
    const doc = new Doc(), id = doc.edit('x', () => doc.addAtom(100, 100, 2).id);
    expect(pairCount(doc, id)).toBe(1);
    // (typed as a label too)
    const typed = new Doc(), t = typed.edit('x', () => typed.addAtom(100, 100, 2, { label: 'He' }).id);
    expect(pairCount(typed, t)).toBe(1);
  });

  it('a lone pair drawn on the boron of H3N→BH3 changes no hydrogens or charge there', () => {
    const { doc, y: b } = joined([7, 0], [5, 0], 'dative'), had = [doc.atoms.get(b)!.charge, undrawnCount(doc, b)];
    pairsBy(doc, b, 1);
    expect([doc.atoms.get(b)!.charge, undrawnCount(doc, b)]).toEqual(had);
  });

  it('a lone pair drawn on the boron of R2B+ gives it no hydrogens', () => {
    const doc = new Doc();
    const b = doc.edit('x', () => { const q = doc.addAtom(100, 100, 5, { charge: 1 }).id; for (const d of [-1, 1]) doc.addBond(q, doc.addAtom(100 + d * L, 100, 6).id, 1); return q; });
    const s = pairsBy(doc, b, 1);
    expect([pairsOf(doc, b), doc.atoms.get(b)!.charge, undrawnCount(doc, b)]).toEqual([1, 1, 0]);
    expect(s.said.join()).toMatch(/more lone pairs than it can hold/);
    // (a methyl cation still takes one, as the methyl anion)
    const c = new Doc(), id = c.edit('x', () => c.addAtom(100, 100, 6, { charge: 1 }).id);
    pairsBy(c, id, 1);
    expect([c.atoms.get(id)!.charge, undrawnCount(c, id)]).toEqual([-1, 3]);
  });
});

describe('Draw Next Intermediate', () => {
  it('keeps the lone pairs of a bromide in large type on it', () => {
    const doc = new Doc();
    doc.style.labelSize = 18;
    const [c, br] = doc.edit('x', () => { const p = doc.addAtom(100, 100, 6).id, q = doc.addAtom(100 + L, 100, 35).id; doc.addBond(p, q, 1); return [p, q]; });
    pairsBy(doc, br, 3);
    push(doc, { kind: 'bond', id: doc.bondBetween(c, br)!.id }, atomEnd(br));
    const { out, errors } = next(doc);
    expect(errors).toEqual([]);
    expect([...out.shapes.values()].filter(isLonePair).map((s) => s.pin?.ref)).toEqual([[br], [br], [br], [br]]);
    expect(pairsOf(out, br)).toBe(4);
  });

  it('keeps the lone pairs drawn on a methoxy radical that joins a methyl radical', () => {
    for (const n of [1, 2]) {
      const doc = new Doc();
      const [o, c] = doc.edit('x', () => {
        const p = doc.addAtom(100, 100, 8, { radical: 'doublet' }).id;
        doc.addBond(p, doc.addAtom(100 - L, 100, 6).id, 1);
        return [p, doc.addAtom(100 + 2.5 * L, 100, 6, { radical: 'doublet' }).id];
      });
      pairsBy(doc, o, n);
      const gap: PushEnd = { kind: 'gap', a1: o, a2: c };
      push(doc, atomEnd(o), gap, true); push(doc, atomEnd(c), gap, true);
      const { out, errors } = next(doc);
      expect(errors).toEqual([]);
      expect(out.bondBetween(o, c)?.order).toBe(1);
      expect(pairsOf(out, o)).toBe(n);
    }
  });
});

describe('a hydride reagent typed as one label', () => {
  // The pair a borohydride or aluminum hydride gives is that of its B–H or Al–H bond (J. Clayden, N. Greeves, S. Warren,
  // Organic Chemistry, 2nd ed., 2012, chapter 6).
  const attack = (label: string, z: number, charge = 0) => {
    const doc = new Doc();
    const [a, c, o] = doc.edit('x', () => {
      const p = doc.addAtom(100, 100, z, { label, charge }).id, q = doc.addAtom(100 + 4 * L, 100, 6).id, r = doc.addAtom(100 + 5 * L, 100, 8).id;
      doc.addBond(q, r, 2);
      return [p, q, r];
    });
    push(doc, atomEnd(a), atomEnd(c));
    push(doc, { kind: 'bond', id: doc.bondBetween(c, o)!.id }, atomEnd(o));
    return next(doc);
  };
  it('is said to give the pair of its B–H or Al–H bond, not one to its metal', () => {
    // (Expand Label draws NaCNBH3 and Na(AcO)3BH with their − on carbon, so they are to be drawn by hand)
    for (const [label, z, charge, bond] of [['NaBH3CN', 11, 0, 'a B–H'], ['NaBH(OAc)3', 11, 0, 'a B–H'], ['LiBHEt3', 3, 0, 'a B–H'], ['NaBH4', 11, 0, 'a B–H'], ['LiAlH4', 3, 0, 'an Al–H'], ['NaCNBH3', 11, 0, 'a B–H'], ['Na(AcO)3BH', 11, 0, 'a B–H'], ['Zn(BH4)2', 30, 0, 'a B–H'], ['LiAlD4', 3, 0, 'an Al–D'], ['BH3CN', 5, -1, 'a B–H']] as const) {
      expect(attack(label, z, charge).errors.map((i) => i.text), label).toEqual([`The electrons ${label} gives are in ${bond} bond. ${/^Na(?:CN|\(AcO)/.test(label) ? 'Draw the reagent with that bond' : 'Use Expand Label on it'}, then start the arrow at that bond.`]);
    }
    // (an alkoxide typed with its metal is no hydride, nor a borate with no B–H)
    for (const label of ['NaOMe', 'NaBPh4']) expect(attack(label, 11).errors.map((i) => i.text).join(), label).not.toMatch(/Expand Label/);
  });
});

describe('a curved arrow being drawn', () => {
  const click = (s: ReturnType<typeof scene>, p: Vec) => { s.send('pointermove', p); s.send('pointerdown', p); s.send('pointerup', p); };
  const key = (s: ReturnType<typeof scene>, c: string) => (s.ed as unknown as { routeKey(c: string): boolean }).routeKey(c);

  it('an S-shaped one made with one click and Enter starts at a lone pair of its atom', () => {
    const s = scene(8, null, -1);
    s.ed.setTool('arrow-s');
    click(s, s.at(s.a)); key(s, 'Enter');
    const r = theArrow(s.doc);
    expect(r.pin?.tail?.ref[0]).toBe(s.a);
    expect(r.bez).toHaveLength(2);
    expect(r.bez![0].y * r.bez![1].y).toBeLessThan(0);
    expect(pairsOf(s.doc, s.a)).toBe(1);
  });

  it('onto a hydrogen of a carbon rested on, it bends to the side the pointer swung out to on its way there', () => {
    for (const side of [1, -1]) {
      const s = scene(6, null, 0, [30, 330]), from = s.at(s.o);
      s.send('pointermove', from); s.send('pointerdown', from);
      for (let i = 1; i <= 10; i++) s.send('pointermove', { x: from.x + (3 * L * i) / 10, y: 100 - side * 1.2 * L * Math.sin((Math.PI * i) / 10) });
      vi.advanceTimersByTime(1000);
      s.send('pointermove', { x: 99.5, y: 100 });
      const way = (s.ed as unknown as { hydrogenKept: { ways: Vec[] } }).hydrogenKept.ways[0], to = { x: 100 + way.x * L, y: 100 + way.y * L };
      s.send('pointermove', to); s.send('pointerup', to);
      const r = theArrow(s.doc);
      expect(r.pin!.head!.ref[0]).toBe(theH(s.doc)!.id);
      // (perp of a line to the right points down the page, so an arrow bulging up has side −1)
      expect(bendSide(r)).toBe(-side);
    }
  });

  it('started at a B–H bond of BH4− and given up with Esc, it leaves what can be redone', () => {
    const s = scene(5, null, -1, [], [6, 1]);
    s.doc.edit('Label', () => s.doc.updateAtom(s.o, { label: 'CH3' }));
    s.doc.undo();
    click(s, s.at(s.a));
    expect(s.ed.route?.from.kind).toBe('bond');
    key(s, 'Escape');
    expect(s.doc.canRedo()).toBe(true);
    s.doc.redo();
    expect([s.doc.atoms.get(s.o)!.label, s.doc.atoms.size]).toEqual(['CH3', 2]);
  });

  it('started at a B–H bond of BH4−, with something else changed before Esc or its end, draws a hydrogen only with the arrow', () => {
    for (const end of [false, true]) {
      const s = scene(5, null, -1, [], [6, 1]);
      click(s, s.at(s.a));
      s.doc.edit('Label', () => { s.doc.updateAtom(s.o, { label: 'CH3' }); s.doc.addAtom(300, 300, 6); });
      if (end) click(s, s.at(s.o)); else key(s, 'Escape');
      expect([!!theH(s.doc), s.doc.arrows.size, s.doc.atoms.size]).toEqual(end ? [true, 1, 4] : [false, 0, 3]);
      if (!end) continue;
      expect(theArrow(s.doc).pin!.tail!.ref).toEqual(expect.arrayContaining([s.a, theH(s.doc)!.id]));
      s.doc.undo();
      expect([!!theH(s.doc), s.doc.arrows.size, s.doc.atoms.size]).toEqual([false, 0, 3]);
    }
  });
});

describe('an arrow through points from a B–H bond of BH4−', () => {
  const click = (s: ReturnType<typeof scene>, p: Vec) => { s.send('pointermove', p); s.send('pointerdown', p); s.send('pointerup', p); };
  const wayOf = (s: ReturnType<typeof scene>) => (s.ed.route as unknown as { fromH: { way: Vec } }).fromH.way;

  it('ends on the hydrogen shown in gray, or in the gap beside it, when that is clicked', () => {
    const s = scene(5, null, -1, [], [6, 1]);
    click(s, s.at(s.a));
    const w = wayOf(s), h = { x: 100 + w.x * L, y: 100 + w.y * L };
    click(s, h);
    expect(s.ed.route).toBeNull();
    expect(theArrow(s.doc).pin!.head!.ref[0]).toBe(theH(s.doc)!.id);
    undoOne(s, null);
  });

  it('turns to a free place when a bond is drawn where its hydrogen would go', () => {
    const s = scene(5, null, -1, [], [6, 1]);
    click(s, s.at(s.a));
    const w = wayOf(s);
    s.doc.edit('Bond', () => { const c = s.doc.addAtom(100 + w.x * L, 100 + w.y * L, 6); s.doc.addBond(s.a, c.id, 1); });
    click(s, s.at(s.o));
    const h = theH(s.doc)!;
    expect(Math.hypot(h.x - (100 + w.x * L), h.y - (100 + w.y * L))).toBeGreaterThan(0.6 * L);
    expect(theArrow(s.doc).pin!.tail!.ref).toEqual(expect.arrayContaining([s.a, h.id]));
  });
});

it('an arrow started at a B–H bond of BH4− is given up when its boron is deleted', () => {
  const s = scene(5, null, -1, [], [6, 1]), p = s.at(s.a);
  s.send('pointermove', p); s.send('pointerdown', p); s.send('pointerup', p);
  s.doc.edit('Delete', () => s.doc.removeAtom(s.a));
  s.send('pointermove', s.at(s.o));
  expect([s.ed.route, s.doc.arrows.size]).toEqual([null, 0]);
});

describe('the hydrogens of a molecule typed as one label', () => {
  /** What is left of a label with a carbon on it or not, once its hydrogen is drawn: the label, its element, and where its atom was. */
  const less = (z: number, label: string, charge = 0, bond = false) => {
    const doc = new Doc();
    const id = doc.edit('x', () => { const a = doc.addAtom(100, 100, z, { label, charge }).id; if (bond) doc.addBond(a, doc.addAtom(100, 100 + L, 6).id, 1); return a; });
    if (!undrawnCount(doc, id)) return null;
    const m = plainMeasure(doc);
    doc.edit('h', () => { drawUndrawnH(doc, m, { atom: id, way: undrawnWays(doc, m, id)[0] }); });
    const a = doc.atoms.get(id)!;
    return [a.label, a.z, a.charge];
  };

  // (no source needed: each label is the same formula with its acid hydrogen taken off)
  it('perchloric and sulfonic acids offer their acid hydrogen', () => {
    expect(less(17, 'HClO4')).toEqual(['OClO3', 8, 0]);
    expect(less(6, 'CH3SO3H')).toEqual(['OSO2CH3', 8, 0]);
    expect(less(6, 'CF3SO3H')).toEqual(['OSO2CF3', 8, 0]);
    // (written from the acid's end, it is read as a chain of three O or an S–H: none is offered rather than a wrong one)
    for (const label of ['HO3SCH3', 'HSO3CH3']) expect(less(1, label), label).toBeNull();
    const doc = new Doc(), id = doc.edit('x', () => doc.addAtom(100, 100, 6, { label: 'CH3SO3H' }).id), m = plainMeasure(doc), boxes = m.atomBoxes(doc.atoms.get(id)!);
    // (the O before the 3 and the H, the third piece from the end)
    expect(originOf(doc, m, id).x).toBeCloseTo((boxes[boxes.length - 3].x1 + boxes[boxes.length - 3].x2) / 2, 5);
  });

  // The acid's hydrogen is far more acidic than the alcohol's or thiol's: glycolic acid pKa 3.83, thioglycolic acid 3.6 and 10.55
  // (CRC Handbook of Chemistry and Physics, Dissociation Constants of Organic Acids and Bases).
  it('a hydroxy or mercapto acid offers the acid’s hydrogen, not its OH’s or SH’s', () => {
    expect(less(6, 'HOCH2CO2H')).toEqual(['OCOCH2OH', 8, 0]);
    expect(less(6, 'HSCH2CO2H')).toEqual(['OCOCH2SH', 8, 0]);
    // (an alcohol with no acid group still gives its own)
    expect(less(6, 'HOCH2CH3')).toEqual(['OCH2CH3', 8, 0]);
  });

  // (no source needed: each label is the same ion with one N–H hydrogen drawn as an atom)
  it('an ammonium ion with groups offers its hydrogen, its charge typed or kept as the atom’s', () => {
    expect(less(7, 'NHMe2', 1, true)).toEqual(['NMe2', 7, 1]);
    expect(less(7, 'NH2Me+', 0, true)).toEqual(['NHMe', 7, 1]);
    expect(less(7, 'NH2Me', 1, true)).toEqual(['NHMe', 7, 1]);
    expect(less(7, 'NHEt3+')).toEqual(['NEt3', 7, 1]);
    expect(less(6, 'Et3NH+')).toEqual(['NEt3', 7, 1]);
    // (one with no N–H gives the hydrogen of its OH, choline)
    expect(less(8, 'HOCH2CH2NMe3+')?.[1]).toBe(8);
    // (not one with a bond missing, nor an amine)
    expect(less(7, 'NHMe2+')).toBeNull();
    expect(less(7, 'NHMe2')).toBeNull();
  });
});

it('Reverse Direction keeps the ellipse of an arc arrow read from a ChemDraw file', () => {
  // an ellipse of half-axes 20 and 6 turned 70°, its points given to two decimals as a file has them
  const t = (70 * Math.PI) / 180, at = (deg: number) => { const c = 20 * Math.cos((deg * Math.PI) / 180), s = 6 * Math.sin((deg * Math.PI) / 180); return `${(60.123 + c * Math.cos(t) - s * Math.sin(t)).toFixed(2)} ${(60.777 + c * Math.sin(t) + s * Math.cos(t)).toFixed(2)} 0`; };
  let checked = 0;
  for (const from of [10, 100, 200, 310]) for (const size of [60, 90, 140, 200]) {
    const doc = readCdxml(`<?xml version="1.0" encoding="UTF-8" ?><CDXML LineWidth="1"><page id="1"><arrow id="5" ArrowheadHead="Full" ArrowheadType="Solid" HeadSize="1000" ArrowheadCenterSize="875" ArrowheadWidth="250" Head3D="${at(from + size)}" Tail3D="${at(from)}" Center3D="60.12 60.78 0" MajorAxisEnd3D="${at(0)}" MinorAxisEnd3D="${at(90)}" AngularSize="${-size}"/></page></CDXML>`).doc;
    if (!arrowEllipse(theArrow(doc))) continue;
    checked++;
    const { ed } = open(doc);
    ed.sel.arrows.add(theArrow(doc).id);
    expect(ed.reverseArrows()).toBe(1);
    expect(arrowEllipse(theArrow(doc))).not.toBeNull();
  }
  expect(checked).toBe(16);
});

it('hiding one scheme’s arrow leaves a stored step of another scheme listed', () => {
  const doc = new Doc();
  const row = (y: number, z: number) => { const p = doc.addAtom(60, y, z).id; doc.addAtom(220, y, z + 1); return { p, r: doc.addArrow({ ...ARROW, tail: { x: 90, y }, head: { x: 190, y } }).id }; };
  const [a, b] = doc.edit('x', () => [row(100, 7), row(400, 16)]);
  const items = () => schemeItems(doc, plainMeasure(doc)), listed = () => reactionSteps(doc, items()).map((s) => s.arrow.id);
  // (the first step is stored, and its starting material then moved out of line)
  doc.edit('store', () => doc.updateArrow(a.r, { step: interpretArrow(doc.arrows.get(a.r)!, items(), L) }));
  doc.edit('move', () => doc.updateAtom(a.p, { x: 600, y: 700 }));
  expect(listed()).toEqual([a.r, b.r]);
  doc.edit('hide', () => doc.updateArrow(b.r, { hidden: true }));
  expect(listed()).toEqual([a.r]);
});
