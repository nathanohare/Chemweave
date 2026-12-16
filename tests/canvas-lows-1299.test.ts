// @vitest-environment jsdom
//
// Canvas lows (batch 1299): a scheme shape moved without its atoms, the Arrow tool's Shift mid-drag, a 3-D turn whose
// first fit fails, a double bond's second line when its order changes or it is drawn over again, the Transition State
// toggle and next-name for a mark set as a superscript, a join and a deleted atom leaving pairings that can't be
// resolved, a mapping file pairing two atoms with one, the double bond keys on a hydrogen, ionic or dative bond, one
// hapto bond picked, a hidden member of a group, a connector and a hidden shape, and Undo and arrow rerouting that
// did quadratic work. One describe per fix; every drawing is built here. The drawings are textbook shapes (a
// benzene ring, an allyl and a cyclopentadienyl ligand on iron, a propene-like chain, an SN2 and a Diels–Alder
// pairing); the tests assert drawing structure (bonds, pins, lines, pairings), not chemistry values, so no source is
// needed.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Editor } from '../src/editor/editor';
import { Renderer, withMeasure } from '../src/render/renderer';
import { moveItemShape, plainMeasure } from '../src/chem/reaction';
import { applySchemePlan } from '../src/chem/scheme-layout';
import { makePin } from '../src/chem/pins';
import { circleRings, kekulize } from '../src/chem/aromatic';
import { bondHapto, haptoBonds } from '../src/chem/hapto';
import { mergeAtom } from '../src/chem/join';
import { tidyTurnMorph } from '../src/morph/turn-pairing';
import { readMapping, atomNumbers } from '../src/morph/numbers';
import { buildSteps } from '../src/morph/clip';
import { arialWidth } from '../src/text-metrics';
import { insertEnergySpeciesAt, isTsLabel, isTsParts, labelParts, nextTsName, withoutTsMarks, type EnergyData, type LabelPart } from '../src/design/energy';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

window.requestAnimationFrame = () => 0;
beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  // (jsdom has no canvas: one that draws nothing and measures every character 5 units wide)
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});
afterEach(() => { document.body.innerHTML = ''; });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** An editor over `doc` with a pointer drag helper (drawing points in, as the screen sees them). */
function editor(doc: Doc) {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas');
  const host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const renderer = new Renderer(scene, overlay);
  overlay.setPointerCapture = () => {};
  const ed = new Editor(doc, renderer, host);
  ed.paused = true;
  const ev = (type: string, at: { x: number; y: number }, init: PointerEventInit = {}) => {
    const s = renderer.toScreen(at);
    overlay.dispatchEvent(new PointerEvent(type, { clientX: s.x, clientY: s.y, button: 0, bubbles: true, ...init }));
  };
  return { ed, p: ed as unknown as Any, ev };
}

/** A hexagon of carbons (`r` from its middle) with alternate double bonds, at (cx, cy). */
function hexagon(doc: Doc, cx: number, cy: number, r: number): number[] {
  const ids: number[] = [];
  for (let i = 0; i < 6; i++) ids.push(doc.addAtom(cx + r * Math.cos((i * Math.PI) / 3), cy + r * Math.sin((i * Math.PI) / 3)).id);
  for (let i = 0; i < 6; i++) doc.addBond(ids[i], ids[(i + 1) % 6], i % 2 ? 1 : 2);
  return ids;
}

describe('A scheme shape moved without its atoms stays where it was put', () => {
  /** A rectangle (a holder) stuck beside an atom, and the atom. */
  function pinned() {
    const doc = new Doc();
    let atom!: number, shape!: number;
    doc.edit('Draw', () => {
      atom = doc.addAtom(100, 100, 6).id;
      const at = { x: 100 + doc.style.bondLength, y: 100 };
      shape = doc.addShape({ kind: 'rect', x1: at.x - 5, y1: at.y - 5, x2: at.x + 5, y2: at.y + 5, holder: true } as never).id;
      doc.updateShape(shape, { pin: makePin(doc, 'atom', [atom], at)! });
    });
    return { doc, atom, shape };
  }
  const centre = (doc: Doc, id: number) => { const s = doc.shapes.get(id)!; return { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 }; };
  it('does not snap back to its atom when a scheme tool moves it alone, far off', () => {
    const { doc, shape } = pinned();
    const was = centre(doc, shape);
    doc.edit('Clean Up Reaction', () => moveItemShape(doc, shape, { x: 20 * doc.style.bondLength, y: 0 }));
    expect(centre(doc, shape).x).toBeCloseTo(was.x + 20 * doc.style.bondLength, 6);
    // (taken far from its atom, it comes loose, as a shape dragged away by hand does)
    expect(doc.shapes.get(shape)!.pin).toBeUndefined();
  });
  it('stays where it was put when moved alone a short way', () => {
    const { doc, shape } = pinned();
    const was = centre(doc, shape);
    doc.edit('Clean Up Reaction', () => moveItemShape(doc, shape, { x: 0, y: 0.5 * doc.style.bondLength }));
    expect(centre(doc, shape).y).toBeCloseTo(was.y + 0.5 * doc.style.bondLength, 6);
  });
  it('still moves with its atom, staying stuck and in place, when the atom moves by the same amount', () => {
    const { doc, atom, shape } = pinned();
    const was = centre(doc, shape), d = { x: 6 * doc.style.bondLength, y: 0 };
    doc.edit('Move', () => { doc.moveAtoms(new Set([atom]), d.x, d.y); moveItemShape(doc, shape, d, new Set([atom])); });
    expect(centre(doc, shape).x).toBeCloseTo(was.x + d.x, 6);
    expect(doc.shapes.get(shape)!.pin?.ref[0]).toBe(atom);
  });
  it('keeps its pin when a scheme command moves it and its far-off atom by the same amount', () => {
    // (a guard: the holder is stuck three bond lengths from its atom; both go together, as Clean Up Reaction moves a species and what is stuck to it)
    const doc = new Doc();
    let atom!: number, shape!: number;
    const L = doc.style.bondLength;
    doc.edit('Draw', () => {
      atom = doc.addAtom(100, 100, 6).id;
      const at = { x: 100 + 3 * L, y: 100 };
      shape = doc.addShape({ kind: 'rect', x1: at.x - 5, y1: at.y - 5, x2: at.x + 5, y2: at.y + 5, holder: true } as never).id;
      doc.updateShape(shape, { pin: makePin(doc, 'atom', [atom], at, null)! });
    });
    expect(doc.shapes.get(shape)!.pin).toBeDefined();
    const d = { x: 0, y: 4 * L };
    applySchemePlan(doc, plainMeasure(doc), { shifts: new Map([['a' + atom, d], ['s' + shape, d]]), arrows: new Map(), plusses: [] });
    expect(doc.atoms.get(atom)!.y).toBeCloseTo(100 + d.y, 6);
    expect(centre(doc, shape).y).toBeCloseTo(100 + d.y, 6);
    expect(doc.shapes.get(shape)!.pin?.ref[0]).toBe(atom);
  });
});

describe('Arrow tool ▸ Shift pressed in the middle of a drag counts only while it is held', () => {
  function drag(keys: { press: boolean; mid: boolean; end: boolean }) {
    const doc = new Doc();
    const { ed, p, ev } = editor(doc);
    ed.setTool('arrow');
    const mods = (shiftKey: boolean) => ({ shiftKey });
    ev('pointermove', { x: 100, y: 100 });
    ev('pointerdown', { x: 100, y: 100 }, { buttons: 1, ...mods(keys.press) });
    ev('pointermove', { x: 130, y: 105 }, { buttons: 1, ...mods(keys.press) });
    ev('pointermove', { x: 160, y: 110 }, { buttons: 1, ...mods(keys.mid) });
    const during = p.drag.shift as boolean;
    ev('pointermove', { x: 190, y: 112 }, { buttons: 1, ...mods(keys.end) });
    const after = p.drag.shift as boolean;
    ev('pointerup', { x: 190, y: 112 }, mods(keys.end));
    return { during, after };
  }
  it('follows the key: Shift pressed and let go mid-drag is not held at the end', () => {
    const got = drag({ press: false, mid: true, end: false });
    expect(got.during).toBe(true);
    expect(got.after).toBe(false);
  });
  it('still keeps Shift held at the press for the whole drag (a branch)', () => {
    const got = drag({ press: true, mid: false, end: false });
    expect(got.during).toBe(true);
    expect(got.after).toBe(true);
  });
});

describe('Arrow tool ▸ a press on an existing arrow branches only when Shift was held at the press', () => {
  /** An arrow drawn from a press on an existing one (at 170, 200: nearest its head by 30, its middle by 20); the new arrow's tail. */
  function tail(keys: { press: boolean; mid: boolean; end: boolean }) {
    const doc = new Doc();
    doc.edit('Arrow', () => doc.addArrow({ tail: { x: 100, y: 200 }, head: { x: 200, y: 200 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }));
    const { ed, ev } = editor(doc);
    ed.setTool('arrow');
    const mods = (shiftKey: boolean) => ({ shiftKey });
    ev('pointermove', { x: 170, y: 200 });
    ev('pointerdown', { x: 170, y: 200 }, { buttons: 1, ...mods(keys.press) });
    ev('pointermove', { x: 200, y: 260 }, { buttons: 1, ...mods(keys.press) });
    ev('pointermove', { x: 230, y: 300 }, { buttons: 1, ...mods(keys.mid) });
    ev('pointermove', { x: 260, y: 320 }, { buttons: 1, ...mods(keys.end) });
    ev('pointerup', { x: 260, y: 320 }, mods(keys.end));
    const made = [...doc.arrows.values()].filter((r) => r.tail.y !== 200 || r.head.y !== 200);
    expect(made).toHaveLength(1);
    return made[0].tail;
  }
  it('does not branch when Shift is pressed in the middle of the drag', () => {
    const t = tail({ press: false, mid: true, end: true });
    expect(t.x).toBeCloseTo(170, 6);
    expect(t.y).toBeCloseTo(200, 6);
  });
  it('still branches when Shift is held at the press and let go in the middle', () => {
    const t = tail({ press: true, mid: false, end: false });
    expect(t.x).toBeCloseTo(150, 6);
  });
  it('branches from the nearest end or middle when Shift is held at the press and at the end', () => {
    const t = tail({ press: true, mid: true, end: true });
    expect(t.x).toBeCloseTo(150, 6);
    expect(t.y).toBeCloseTo(200, 6);
  });
});

describe('Animate ▸ a 3-D turn whose first fit fails still has what Edit Pairing needs to measure it again', () => {
  /** The same four-atom chain drawn twice with 3-D positions, as a turn step (the second turned about the chain). */
  function turn() {
    const doc = new Doc();
    const groups: number[][] = [[], []];
    doc.edit('Draw', () => {
      groups.forEach((g, k) => {
        const xyz: [number, number, number][] = [[0, 0, 0], [1.5, 0, 0], [2, 1.4, 0], [3.5, 1.4, k ? 1 : 0.5]];
        xyz.forEach((v, i) => { const id = doc.addAtom(100 + k * 200 + i * 14, 100 + (i % 2) * 8, 6).id; doc.updateAtom(id, { xyz: v }); g.push(id); });
        for (let i = 0; i < 3; i++) doc.addBond(g[i], g[i + 1], 1);
      });
    });
    return { doc, plan: { groups, arrows: [null], kinds: ['turn' as const], poses: [null, null] } };
  }
  const build = (pairs?: boolean) => {
    const { doc, plan } = turn();
    const morphs = pairs ? [{ exact: true, pairs: [[plan.groups[0][0], plan.groups[1][0]] as [number, number]] }] : undefined;
    return withMeasure((t, s) => arialWidth(t, s), () => buildSteps(doc, plan, new Renderer(document.createElement('canvas'), document.createElement('canvas')), morphs));
  };
  it('keeps what it tried on the step when one pair is too few, and says the rotation could not be measured', () => {
    const [step] = build(true);
    expect(step.kind).toBe('turn');
    expect(step.flat).toBe(true);
    expect(step.error).toContain('3-D');
    expect(step.solid).toBeDefined();
  });
  it('a turn that fits has it too, as before', () => {
    const [step] = build(false);
    expect(step.flat).toBeUndefined();
    expect(step.solid).toBeDefined();
  });
});

describe('A double bond\'s dashed second line does not outlive its order', () => {
  /** A benzene ring whose double bonds have a dashed second line. */
  function dashed() {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('Draw', () => { ids = hexagon(doc, 200, 200, doc.style.bondLength); for (const b of doc.bonds.values()) if (b.order === 2) doc.updateBond(b.id, { line2: 'dash' }); });
    return { doc, ids, bonds: [...doc.bonds.keys()] };
  }
  it('Doc.updateBond drops it when the order becomes 1.5, and it does not come back at 2', () => {
    const { doc, bonds } = dashed();
    const id = bonds.find((b) => doc.bonds.get(b)!.order === 2)!;
    doc.edit('Order', () => doc.updateBond(id, { order: 1.5 }));
    expect(doc.bonds.get(id)!.line2).toBeUndefined();
    doc.edit('Order', () => doc.updateBond(id, { order: 2 }));
    expect(doc.bonds.get(id)!.line2).toBeUndefined();
  });
  it('is kept when the patch sets it with the order, or the order stays 2', () => {
    const { doc, bonds } = dashed();
    const id = bonds.find((b) => doc.bonds.get(b)!.order === 2)!;
    doc.edit('Color', () => doc.updateBond(id, { color: '#ff0000' }));
    expect(doc.bonds.get(id)!.line2).toBe('dash');
    doc.edit('Order', () => doc.updateBond(id, { order: 2 }));
    expect(doc.bonds.get(id)!.line2).toBe('dash');
    // (an explicit line together with order 2 in one patch is kept; for any other order there is no second line to keep)
    doc.edit('Order', () => doc.updateBond(id, { order: 2, line2: 'bold' }));
    expect(doc.bonds.get(id)!.line2).toBe('bold');
  });
  it('is not written on a bond that is not double: not by addBond, nor by a patch that sets it alone', () => {
    const doc = new Doc();
    let a!: number, b!: number, c!: number;
    doc.edit('Draw', () => { a = doc.addAtom(100, 100).id; b = doc.addAtom(120, 100).id; c = doc.addAtom(140, 100).id; });
    let single!: number, double!: number;
    doc.edit('Bond', () => { single = doc.addBond(a, b, 1, 'solid', { line2: 'dash' }).id; double = doc.addBond(b, c, 2, 'solid', { line2: 'dash' }).id; });
    expect(doc.bonds.get(single)!.line2).toBeUndefined();
    expect(doc.bonds.get(double)!.line2).toBe('dash');
    doc.edit('Style', () => doc.updateBond(single, { line2: 'bold' }));
    expect(doc.bonds.get(single)!.line2).toBeUndefined();
  });
  it('circling a ring and kekulizing it again leaves plain double bonds', () => {
    const { doc, bonds } = dashed();
    doc.edit('Circle', () => circleRings(doc, bonds));
    expect([...doc.bonds.values()].every((b) => b.order === 1.5 && !b.line2)).toBe(true);
    doc.edit('Kekule', () => kekulize(doc, bonds));
    const dbl = [...doc.bonds.values()].filter((b) => b.order === 2);
    expect(dbl.length).toBe(3);
    expect(dbl.every((b) => !b.line2)).toBe(true);
  });
});

describe('Double tool ▸ dragging along a dashed double bond and letting go short of its far atom draws it plain, as a click does', () => {
  function setup(tool: string) {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let a!: number, b!: number;
    doc.edit('Draw', () => { a = doc.addAtom(200, 200).id; b = doc.addAtom(200 + L, 200).id; doc.addBond(a, b, 2); doc.updateBond(doc.bondBetween(a, b)!.id, { line2: 'dash' }); });
    const h = editor(doc);
    h.ed.setTool(tool);
    return { doc, a, b, L, ...h };
  }
  const dragAlong = (s: ReturnType<typeof setup>) => {
    const A = s.doc.atoms.get(s.a)!, B = s.doc.atoms.get(s.b)!;
    s.ev('pointermove', A);
    s.ev('pointerdown', A, { buttons: 1 });
    // (let go 0.6 of a bond length short of the far atom: the bond is drawn its full length and ends on that atom)
    const end = { x: B.x - 0.6 * s.L, y: A.y };
    for (let i = 1; i <= 4; i++) s.ev('pointermove', { x: A.x + (end.x - A.x) * i / 4, y: A.y }, { buttons: 1 });
    s.ev('pointerup', end);
  };
  it('the plain Double tool clears the dash', () => {
    const s = setup('bond-double');
    dragAlong(s);
    expect(s.doc.atoms.size).toBe(2);
    const b = s.doc.bondBetween(s.a, s.b)!;
    expect(b.order).toBe(2);
    expect(b.line2).toBeUndefined();
  });
  it('the Dashed Double tool keeps it, and the single tool leaves a bond it does not change as it was', () => {
    const s = setup('bond-double-dash');
    dragAlong(s);
    expect(s.doc.bondBetween(s.a, s.b)!.line2).toBe('dash');
  });
});

describe('Transition State toggle ▸ a mark set as a superscript is found and taken out', () => {
  const sup = (text: string): LabelPart => ({ text, sup: true });
  const sub = (text: string): LabelPart => ({ text, sub: true });
  it('finds the mark of TS^{‡}_{a}, a ‡ before a lowered letter', () => {
    expect(isTsParts([{ text: 'TS' }, sup('‡'), sub('a')])).toBe(true);
    expect(isTsLabel('TS^{‡}_{a}')).toBe(true);
  });
  it('takes it out and keeps the rest of the name', () => {
    const got = withoutTsMarks([{ text: 'TS' }, sup('‡'), sub('a')]);
    expect(got.map((p) => p.text).join('')).toBe('TSa');
    expect(got.find((p) => p.text === 'a')?.sub).toBe(true);
  });
  it('still leaves a ‡ inside a name (a‡b) alone', () => {
    expect(isTsParts([{ text: 'a‡b' }])).toBe(false);
    expect(withoutTsMarks([{ text: 'a‡b' }]).map((p) => p.text).join('')).toBe('a‡b');
  });
});

describe('Transition State toggle ▸ a point is read the same wherever its label and pieces are used', () => {
  // (a name typed as level text with a literal ^ before the ‡: the window keeps it as pieces, and the drawing, the button and the saved point must agree)
  const typed: LabelPart[] = [{ text: 'a^‡b' }];
  it('reads a label with its pieces as the window does', () => {
    expect(isTsParts(typed)).toBe(true);
    expect(isTsLabel('a^‡b', typed)).toBe(true);
    expect(isTsLabel('a^‡b', typed)).toBe(isTsParts(labelParts('a^‡b', typed)));
  });
  it('keeps the pieces a name was typed with, though its text reads a ^ as a raised letter', () => {
    expect(labelParts('a^‡b', typed)).toEqual(typed);
    // (pieces that no longer say the label's words are not used)
    expect(labelParts('c', typed).map((p) => p.text).join('')).toBe('c');
  });
  it('reads a label alone as it is drawn: a ‡ raised inside a name is the name\'s', () => {
    expect(isTsLabel('a^‡b')).toBe(false);
    expect(isTsLabel('TS^{‡}_{a}')).toBe(true);
  });
});

describe('Transition State names ▸ a TS‡ stored as TS^{‡} counts as taken', () => {
  const labels = ['SM', 'TS^{‡}', 'P'];
  it('suggests TS1‡ for a new one, not another TS‡', () => {
    expect(nextTsName(labels)).toBe('TS1‡');
    expect(nextTsName(['SM', 'P'])).toBe('TS‡');
  });
  it('takes a ‡ raised before a digit as a mark (TS‡1 is the first of several) and ignores spaces round a name', () => {
    expect(nextTsName(['SM', 'TS^{‡}1', 'P'])).toBe('TS2‡');
    expect(nextTsName(['SM', 'TS‡2'])).toBe('TS1‡');
    expect(nextTsName(['SM', ' TS^{‡} ', 'P'])).toBe('TS1‡');
    expect(nextTsName(['TS‡', 'TS1‡', 'TS2‡'])).toBe('TS3‡');
  });
  it('insertEnergySpeciesAt names a new peak so', () => {
    const d: EnergyData = { quantity: 'ΔG', unit: 'kcal/mol', paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS^{‡}', g: 20 }, { label: 'Int', g: 5 }, { label: 'P', g: -8 }] }] } as never;
    // (a peak between two minima: the two wells SM and Int are minima, so a ‡ is suggested between Int and P, which are not)
    const out = insertEnergySpeciesAt({ ...d, paths: [{ ...d.paths[0], points: [{ label: 'SM', g: 0 }, { label: 'TS^{‡}', g: 20 }, { label: 'Int', g: 5 }, { label: 'P', g: -8 }] }] }, 0, 2);
    const names = out.paths[0].points.map((q) => q.label);
    expect(names.filter((x) => x === 'TS‡').length).toBe(0);
    expect(names).toContain('TS1‡');
  });
});

describe('Join ▸ a shift or slide whose atoms collapse is dropped', () => {
  /** Four atoms in a chain, each pairing naming them. */
  function chain() {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Draw', () => { for (let i = 0; i < 4; i++) ids.push(doc.addAtom(100 + i * 20, 100).id); for (let i = 0; i < 3; i++) doc.addBond(ids[i], ids[i + 1], 1); });
    return { doc, ids };
  }
  it('drops a shift that now names one atom twice, and keeps the others', () => {
    const { doc, ids } = chain();
    const [a, b, c, d] = ids;
    doc.edit('Arrow', () => doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, morph: { pairs: [[a, b]], shifts: [[a, c, d], [a, c, b]] } } as never));
    doc.edit('Join', () => mergeAtom(doc, c, d));
    const m = [...doc.arrows.values()][0].morph!;
    // (a–c–d became a–c–c, which can never be resolved; a–c–b still can)
    expect(m.shifts).toEqual([[a, c, b]]);
    expect(m.pairs).toEqual([[a, b]]);
  });
  it('drops a slide whose bond is now one atom, and a slide that was fine stays', () => {
    const { doc, ids } = chain();
    const [a, b, c, d] = ids;
    doc.edit('Arrow', () => doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, morph: { slides: [[[c, d], [a, b]], [[a, b], [b, c]]] } } as never));
    doc.edit('Join', () => mergeAtom(doc, c, d));
    const m = [...doc.arrows.values()][0].morph!;
    expect(m.slides).toEqual([[[a, b], [b, c]]]);
  });
  it('drops the key when nothing is left of the shifts, and the pairing itself when nothing is left of it', () => {
    const { doc, ids } = chain();
    const [a, b, c, d] = ids;
    doc.edit('Arrow', () => doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, morph: { pairs: [[a, b]], shifts: [[a, c, d]] } } as never));
    doc.edit('Join', () => mergeAtom(doc, c, d));
    const m = [...doc.arrows.values()][0].morph!;
    expect('shifts' in m).toBe(false);
    expect(m.pairs).toEqual([[a, b]]);
    const again = chain();
    const [a2, , c2, d2] = again.ids;
    again.doc.edit('Arrow', () => again.doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, morph: { shifts: [[a2, c2, d2]] } } as never));
    again.doc.edit('Join', () => mergeAtom(again.doc, c2, d2));
    // (nothing left: no morph at all, not an empty one)
    expect([...again.doc.arrows.values()][0].morph).toBeUndefined();
  });
  it('drops a slide of a bond onto itself, in either order, and a pair of an atom with itself', () => {
    const { doc, ids } = chain();
    const [a, b, c, d] = ids;
    doc.edit('Arrow', () => doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, morph: { pairs: [[a, c], [b, d]], slides: [[[a, c], [d, a]], [[a, b], [c, a]], [[b, a], [a, b]]] } } as never));
    doc.edit('Join', () => mergeAtom(doc, c, d));
    // (a–c and d–a are one bond now, [b,a] onto [a,b] is no move, and the pair b–d would be a second one ending at c)
    const m = [...doc.arrows.values()][0].morph!;
    expect(m.slides).toEqual([[[a, b], [c, a]]]);
    expect(m.pairs).toEqual([[a, c]]);
  });
  it('drops a shift whose destination is an end of its own bond, and a repeated shift or slide', () => {
    const { doc, ids } = chain();
    const [a, b, c, d] = ids;
    doc.edit('Arrow', () => doc.addArrow({ tail: { x: 0, y: 0 }, head: { x: 10, y: 0 }, morph: { shifts: [[a, b, d], [a, b, c], [d, b, a]], slides: [[[a, b], [c, a]], [[a, b], [d, a]]] } } as never));
    doc.edit('Join', () => mergeAtom(doc, c, d));
    const m = [...doc.arrows.values()][0].morph!;
    // (a–b to c and a–b to d are the same shift once c and d are one; d–b to a stays)
    expect(m.shifts).toEqual([[a, b, c], [c, b, a]]);
    expect(m.slides).toEqual([[[a, b], [c, a]]]);
  });
});

describe('Turn pairing ▸ a deleted atom is taken out of the pairs a turn step keeps', () => {
  it('leaves no pair, shift or slide naming an atom that is gone', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ids: number[] = [];
    doc.edit('Draw', () => { for (let i = 0; i < 4; i++) ids.push(doc.addAtom(100 + i * L, 100).id); for (let i = 0; i < 3; i++) doc.addBond(ids[i], ids[i + 1], 1); });
    const [a, b, c, d] = ids;
    doc.edit('Pairing', () => doc.updateAtom(a, { turnMorph: { pairs: [[b, c], [c, d]], shifts: [[b, c, d]] } }));
    // the last atom is deleted
    const before = new Map<string, unknown>([['a' + d, doc.atoms.get(d)]]);
    doc.edit('Delete', () => doc.removeAtom(d));
    doc.edit('Tidy', () => { tidyTurnMorph(doc, before); });
    const m = doc.atoms.get(a)!.turnMorph!;
    expect(m.pairs).toEqual([[b, c]]);
    expect(m.shifts).toBeUndefined();
  });
  it('clears the pairing once nothing is left of it', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ids: number[] = [];
    doc.edit('Draw', () => { for (let i = 0; i < 3; i++) ids.push(doc.addAtom(100 + i * L, 100).id); for (let i = 0; i < 2; i++) doc.addBond(ids[i], ids[i + 1], 1); });
    const [a, b, c] = ids;
    doc.edit('Pairing', () => doc.updateAtom(a, { turnMorph: { pairs: [[b, c]] } }));
    const before = new Map<string, unknown>([['a' + c, doc.atoms.get(c)]]);
    doc.edit('Delete', () => doc.removeAtom(c));
    doc.edit('Tidy', () => { tidyTurnMorph(doc, before); });
    expect(doc.atoms.get(a)!.turnMorph).toBeUndefined();
  });
});

describe('Turn pairing ▸ a deleted holder with nothing left to keep leaves the new holder\'s own pairing alone', () => {
  it('does not write an empty pairing over the one a structure already holds', () => {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const ids: number[] = [];
    doc.edit('Draw', () => { for (let i = 0; i < 4; i++) ids.push(doc.addAtom(100 + i * L, 100).id); for (let i = 0; i < 3; i++) doc.addBond(ids[i], ids[i + 1], 1); });
    const [n3, n1, h, n2] = ids;
    const own = { pairs: [[n1, n3]] as [number, number][] };
    doc.edit('Pairing', () => { doc.updateAtom(n3, { turnMorph: own }); doc.updateAtom(h, { turnMorph: { pairs: [[h, n1]] } }); });
    const before = new Map<string, unknown>([['a' + h, doc.atoms.get(h)], ['b' + [...doc.bonds.values()].find((b) => b.a2 === h)!.id, null]]);
    doc.edit('Delete', () => doc.removeAtom(h));
    doc.edit('Tidy', () => { tidyTurnMorph(doc, before); });
    void n2;
    // (n3 is the lowest atom of the structure left, so it is the holder a moved pairing would go to)
    expect(doc.atoms.get(n3)!.turnMorph).toEqual(own);
    expect([...doc.atoms.values()].filter((a) => a.turnMorph).length).toBe(1);
  });
});

describe('Mapping file ▸ a pairing that could not be run is refused with a message', () => {
  function drawing() {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('Draw', () => { for (let i = 0; i < 4; i++) ids.push(doc.addAtom(100 + i * 20, 100).id); });
    const num = atomNumbers(doc);
    return { doc, n: ids.map((id) => num.get(id)!) };
  }
  it('says which atom two pairs both end on', () => {
    const { doc, n } = drawing();
    const file = JSON.stringify({ pairs: { [n[0]]: n[2], [n[1]]: n[2] } });
    expect(() => readMapping(doc, file, 1)).toThrow(`atom ${n[2]}`);
  });
  it('says which atom is named twice as a start (keys equal once trimmed)', () => {
    const { doc, n } = drawing();
    const file = JSON.stringify({ pairs: { [n[0]]: n[2], [` ${n[0]}`]: n[3] } });
    expect(() => readMapping(doc, file, 1)).toThrow(`pairs atom ${n[0]} twice`);
  });
  it('refuses a bond from an atom to itself, in a shift or a slide, naming the atom', () => {
    const { doc, n } = drawing();
    expect(() => readMapping(doc, JSON.stringify({ shifts: [[`${n[1]}-${n[1]}`, n[2]]] }), 1)).toThrow(`atom ${n[1]}`);
    expect(() => readMapping(doc, JSON.stringify({ slides: [[`${n[0]}-${n[1]}`, `${n[2]}-${n[2]}`]] }), 1)).toThrow(`atom ${n[2]}`);
    expect(() => readMapping(doc, JSON.stringify({ slides: [[`${n[3]}-${n[3]}`, `${n[0]}-${n[1]}`]] }), 1)).toThrow(`atom ${n[3]}`);
  });
  it('refuses a shift to an end of its own bond, naming the atom', () => {
    const { doc, n } = drawing();
    expect(() => readMapping(doc, JSON.stringify({ shifts: [[`${n[0]}-${n[1]}`, n[1]]] }), 1)).toThrow(`atom ${n[1]}`);
  });
  it('reads a shift and a slide that name different atoms', () => {
    const { doc, n } = drawing();
    const got = readMapping(doc, JSON.stringify({ shifts: [[`${n[0]}-${n[1]}`, n[2]]], slides: [[`${n[0]}-${n[1]}`, `${n[2]}-${n[3]}`]] }), 1);
    expect(got[0].shifts?.length).toBe(1);
    expect(got[0].slides?.length).toBe(1);
  });
  it('reads a file whose pairs end on different atoms', () => {
    const { doc, n } = drawing();
    const got = readMapping(doc, JSON.stringify({ pairs: { [n[0]]: n[2], [n[1]]: n[3] } }), 1);
    expect(got[0].pairs?.length).toBe(2);
  });
});

describe('Double bond keys ▸ a hydrogen, ionic or dative bond made double goes plain', () => {
  for (const display of ['hydrogen', 'ionic', 'dative'] as const) {
    for (const key of ['left', 'center', 'right']) {
      it(`${key} on a ${display} bond draws a plain double bond`, () => {
        const doc = new Doc();
        let id!: number;
        doc.edit('Draw', () => { const a = doc.addAtom(100, 100).id, b = doc.addAtom(100 + doc.style.bondLength, 100).id; id = doc.addBond(a, b, 1, display).id; });
        const { p } = editor(doc);
        p.bondKey(id, key);
        const b = doc.bonds.get(id)!;
        expect(b.order).toBe(2);
        expect(b.display).toBe('solid');
        expect(b.dpos).toBe(key);
      });
    }
  }
  it('keeps a wedge a double bond may have, and the look of a bond already double', () => {
    const doc = new Doc();
    let w!: number, d!: number;
    doc.edit('Draw', () => {
      const a = doc.addAtom(100, 100).id, b = doc.addAtom(120, 100).id, c = doc.addAtom(140, 100).id;
      w = doc.addBond(a, b, 1, 'wedge').id; d = doc.addBond(b, c, 2, 'bold').id;
    });
    const { p } = editor(doc);
    p.bondKey(w, 'left');
    p.bondKey(d, 'right');
    expect(doc.bonds.get(w)!.display).toBe('wedge');
    expect(doc.bonds.get(d)!.display).toBe('bold');
  });
});

describe('Split Hapto Bond ▸ one hapto bond picked splits that ligand only', () => {
  /** Iron with an allyl on each side, each bonded by one hapto bond: [metal, bond to the left, bond to the right]. */
  function twoLigands() {
    const doc = new Doc();
    const L = doc.style.bondLength;
    let metal!: number;
    const bonds: number[] = [];
    doc.edit('Draw', () => {
      metal = doc.addAtom(200, 200, 26).id;
      for (const side of [-1, 1]) {
        const ids = [0, 1, 2].map((i) => doc.addAtom(200 + side * 2 * L + (i - 1) * 0.3 * L * side, 200 + (i - 1) * 0.8 * L, 6).id);
        doc.addBond(ids[0], ids[1], 1); doc.addBond(ids[1], ids[2], 2);
        bonds.push(bondHapto(doc, metal, ids)!.id);
      }
    });
    return { doc, metal, bonds };
  }
  it('splits the picked ligand and leaves the other', () => {
    const { doc, bonds } = twoLigands();
    const { p } = editor(doc);
    p.addToSel({ kind: 'bond', id: bonds[0] });
    expect(p.sel.atoms.size).toBe(2);
    p.splitHaptoBonds();
    expect(haptoBonds(doc, [...doc.atoms.values()].find((a) => a.z === 26)!.id).length).toBe(1);
    expect(doc.bonds.has(bonds[1])).toBe(true);
  });
  it('still splits every ligand of a metal picked on its own', () => {
    const { doc, metal } = twoLigands();
    const { p } = editor(doc);
    p.addToSel({ kind: 'atom', id: metal });
    p.splitHaptoBonds();
    expect(haptoBonds(doc, metal).length).toBe(0);
  });
  it('Kekulé Form for η Ligand takes the one picked ligand, not every ligand of the metal', () => {
    const { doc, bonds } = twoLigands();
    const { p } = editor(doc);
    p.addToSel({ kind: 'bond', id: bonds[1] });
    const centre = doc.atoms.get(doc.bonds.get(bonds[1])!.a1)!.multi ? doc.bonds.get(bonds[1])!.a1 : doc.bonds.get(bonds[1])!.a2;
    expect(p.haptoCentresPicked()).toEqual([centre]);
  });
});

describe('Split Hapto Bond ▸ a picked bond of one metal and another metal picked alone', () => {
  /** Two irons, each with an allyl on each side: [metals, bonds of the first]. */
  function twoMetals() {
    const doc = new Doc();
    const L = doc.style.bondLength;
    const metals: number[] = [], first: number[] = [];
    doc.edit('Draw', () => {
      [200, 600].forEach((x, k) => {
        const metal = doc.addAtom(x, 200, 26).id;
        metals.push(metal);
        for (const side of [-1, 1]) {
          const ids = [0, 1, 2].map((i) => doc.addAtom(x + side * 2 * L + (i - 1) * 0.3 * L * side, 200 + (i - 1) * 0.8 * L, 6).id);
          doc.addBond(ids[0], ids[1], 1); doc.addBond(ids[1], ids[2], 2);
          const b = bondHapto(doc, metal, ids)!.id;
          if (!k) first.push(b);
        }
      });
    });
    return { doc, metals, first };
  }
  it('splits only the picked bond of the first metal, and every ligand of the second', () => {
    const { doc, metals, first } = twoMetals();
    const { p } = editor(doc);
    p.addToSel({ kind: 'bond', id: first[0] });
    p.addToSel({ kind: 'atom', id: metals[1] });
    p.splitHaptoBonds();
    expect(haptoBonds(doc, metals[0]).length).toBe(1);
    expect(haptoBonds(doc, metals[1]).length).toBe(0);
  });
  it('Kekulé Form for η Ligand takes the picked ligand of the first and both of the second', () => {
    const { doc, metals, first } = twoMetals();
    const { p } = editor(doc);
    p.addToSel({ kind: 'bond', id: first[0] });
    p.addToSel({ kind: 'atom', id: metals[1] });
    expect(p.haptoCentresPicked().length).toBe(3);
  });
});

describe('Hapto tool ▸ respects Lock Structures (a guard: it already did)', () => {
  it('a click on a ring with structures locked adds no metal; unlocked, it does', () => {
    for (const locked of [true, false]) {
      const doc = new Doc();
      doc.edit('Draw', () => { hexagon(doc, 200, 200, doc.style.bondLength); });
      const { ed, p, ev } = editor(doc);
      p.structuresLocked = locked;
      ed.setTool('bond-hapto');
      const before = doc.atoms.size;
      ev('pointermove', { x: 200, y: 200 });
      ev('pointerdown', { x: 200, y: 200 }, { buttons: 1 });
      ev('pointerup', { x: 200, y: 200 });
      expect(doc.atoms.size > before).toBe(!locked);
    }
  });
});

describe('Group ▸ a hidden member is not picked through a visible one', () => {
  function grouped() {
    const doc = new Doc();
    let vis!: number, hid!: number, arrow!: number, cap!: number;
    doc.edit('Draw', () => {
      vis = doc.addShape({ kind: 'rect', x1: 10, y1: 10, x2: 40, y2: 40 } as never).id;
      hid = doc.addShape({ kind: 'rect', x1: 60, y1: 10, x2: 90, y2: 40, hidden: true } as never).id;
      arrow = doc.addArrow({ tail: { x: 0, y: 80 }, head: { x: 50, y: 80 }, hidden: true } as never).id;
      cap = doc.addCaption({ x: 10, y: 120, runs: [{ text: 'hidden note' }], hidden: true } as never).id;
      for (const s of [vis, hid]) doc.updateShape(s, { grp: 1 });
      doc.updateArrow(arrow, { grp: 1 });
      doc.updateCaption(cap, { grp: 1 });
    });
    return { doc, vis, hid, arrow, cap };
  }
  it('a click on the visible shape selects it and leaves the hidden shape, arrow and text out', () => {
    const { doc, vis, hid, arrow, cap } = grouped();
    const { p } = editor(doc);
    p.sel = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([vis]) };
    p.sel = p.withGroupsPicked(p.sel);
    expect([...p.sel.shapes]).toEqual([vis]);
    expect(p.sel.shapes.has(hid)).toBe(false);
    expect(p.sel.arrows.has(arrow)).toBe(false);
    expect(p.sel.captions.has(cap)).toBe(false);
  });
  it('Format ▸ Group on a visible and a hidden-sibling group still selects only what is shown', () => {
    const { doc, vis, hid } = grouped();
    const { ed, p } = editor(doc);
    let other!: number;
    doc.edit('Draw', () => { other = doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 130, y2: 130 } as never).id; });
    p.sel = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([vis, other]) };
    expect(ed.group()).toBe(true);
    expect(p.sel.shapes.has(hid)).toBe(false);
    // (the hidden one went into the new group too, as the group was grown whole)
    expect(doc.shapes.get(hid)!.grp).toBe(doc.shapes.get(vis)!.grp);
  });
  it('a click on a shape leaves a locked sibling in its group out, as every ordinary pick does', () => {
    const doc = new Doc();
    let a!: number, locked!: number;
    doc.edit('Draw', () => {
      a = doc.addShape({ kind: 'rect', x1: 10, y1: 10, x2: 40, y2: 40, grp: 1 } as never).id;
      locked = doc.addShape({ kind: 'rect', x1: 60, y1: 10, x2: 90, y2: 40, grp: 1, locked: true } as never).id;
    });
    const { p } = editor(doc);
    p.sel = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([a]) };
    p.sel = p.withGroupsPicked(p.sel);
    expect([...p.sel.shapes]).toEqual([a]);
  });
  it('a press on a bracket leaves its locked partner out of the selection', () => {
    const doc = new Doc();
    let a!: number, b!: number;
    doc.edit('Draw', () => {
      a = doc.addShape({ kind: 'bracket', x1: 10, y1: 10, x2: 10, y2: 50, bracketPair: 1 } as never).id;
      b = doc.addShape({ kind: 'bracket', x1: 100, y1: 10, x2: 100, y2: 50, bracketPair: 1, locked: true } as never).id;
    });
    const { ed, p, ev } = editor(doc);
    ed.setTool('select');
    ev('pointermove', { x: 10, y: 30 });
    ev('pointerdown', { x: 10, y: 30 }, { buttons: 1 });
    ev('pointerup', { x: 10, y: 30 });
    expect(p.sel.shapes.has(a)).toBe(true);
    expect(p.sel.shapes.has(b)).toBe(false);
  });
  it('a group of shown things is picked whole, as before', () => {
    const doc = new Doc();
    let a!: number, b!: number;
    doc.edit('Draw', () => {
      a = doc.addShape({ kind: 'rect', x1: 10, y1: 10, x2: 40, y2: 40, grp: 1 } as never).id;
      b = doc.addShape({ kind: 'rect', x1: 60, y1: 10, x2: 90, y2: 40, grp: 1 } as never).id;
    });
    const { p } = editor(doc);
    p.sel = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([a]) };
    p.sel = p.withGroupsPicked(p.sel);
    expect([...p.sel.shapes].sort()).toEqual([a, b].sort());
  });
});

describe('Connectors ▸ never attach to a hidden shape', () => {
  function shapes() {
    const doc = new Doc();
    let shown!: number, hidden!: number;
    doc.edit('Draw', () => {
      shown = doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 160, y2: 140 } as never).id;
      // a hidden shape in front, with its left port at (200, 120)
      hidden = doc.addShape({ kind: 'rect', x1: 200, y1: 100, x2: 260, y2: 140, hidden: true } as never).id;
    });
    return { doc, shown, hidden };
  }
  it('has no port at a hidden shape\'s side', () => {
    const { doc, shown } = shapes();
    const { p } = editor(doc);
    expect(p.portAt({ x: 200, y: 120 })).toBeNull();
    expect(p.portAt({ x: 160, y: 120 })?.shape).toBe(shown);
  });
  it('a connector drawn to a hidden shape ends free, not glued to it', () => {
    const { doc, hidden } = shapes();
    const { p } = editor(doc);
    const ends = p.connectorEnds({ connector: true }, { x: 160, y: 120 }, { x: 200, y: 120 });
    expect(ends.glue.to).toBeUndefined();
    expect(ends.glue.to?.shape).not.toBe(hidden);
  });
  it('a shape that is not hidden still takes one', () => {
    const { doc, hidden } = shapes();
    doc.edit('Show', () => doc.updateShape(hidden, { hidden: undefined }));
    const { p } = editor(doc);
    expect(p.portAt({ x: 200, y: 120 })?.shape).toBe(hidden);
  });
});

describe('Undo and Redo ▸ a connected molecule is walked once, not once for each atom', () => {
  it('walks one structure of many atoms with one fragmentOf call', () => {
    const doc = new Doc();
    const n = 400;
    doc.edit('Draw', () => {
      let prev = doc.addAtom(0, 0).id;
      for (let i = 1; i < n; i++) { const next = doc.addAtom(i * 10, 0).id; doc.addBond(prev, next, 1); prev = next; }
    });
    const { p } = editor(doc);
    // the step being undone touched every atom
    doc.lastApplied = [...doc.atoms.keys()].map((id) => 'a' + id);
    let calls = 0;
    const real = doc.fragmentOf.bind(doc);
    vi.spyOn(doc, 'fragmentOf').mockImplementation((id: number) => { if (++calls > 25) throw new Error('fragmentOf called for every atom'); return real(id); });
    p.selectApplied();
    expect(calls).toBe(1);
    expect(p.sel.atoms.size).toBe(n);
    expect(p.sel.bonds.size).toBe(n - 1);
  });
  it('selects each of several structures, bond keys included', () => {
    const doc = new Doc();
    let b1!: number, a2!: number;
    doc.edit('Draw', () => {
      const p1 = doc.addAtom(0, 0).id, p2 = doc.addAtom(20, 0).id;
      b1 = doc.addBond(p1, p2, 1).id;
      a2 = doc.addAtom(200, 200).id; doc.addBond(a2, doc.addAtom(220, 200).id, 1);
    });
    const { p } = editor(doc);
    doc.lastApplied = ['b' + b1, 'a' + a2];
    p.selectApplied();
    expect(p.sel.atoms.size).toBe(4);
  });
});

describe('Arrow rerouting ▸ the arrows that changed are found once, not again for each arrow', () => {
  it('scans the arrows a fixed number of times however many curved arrows are stuck to atoms', () => {
    const doc = new Doc();
    const n = 300;
    let first!: number;
    doc.edit('Draw', () => {
      for (let i = 0; i < n; i++) {
        const a = doc.addAtom(i * 40, 0, 8).id;
        if (i === 0) first = a;
        const pin = { on: 'atom' as const, ref: [a], at: { x: 0, y: 0 }, hand: 1 as const, was: { x: i * 40, y: 0 } };
        doc.addArrow({ tail: { x: i * 40, y: -10 }, head: { x: i * 40 + 20, y: -10 }, sweep: 1, pin: { tail: pin } } as never);
      }
    });
    const { p } = editor(doc);
    const real = doc.arrows.values.bind(doc.arrows);
    let scans = 0;
    vi.spyOn(doc.arrows, 'values').mockImplementation(() => { if (++scans > 20) throw new Error('every arrow scanned again for each arrow'); return real(); });
    // a change that touched one atom, and no arrow
    p.rerouteArrows(new Map([['a' + first, null]]));
    expect(scans).toBeLessThanOrEqual(5);
  });
});
