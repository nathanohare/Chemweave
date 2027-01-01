// @vitest-environment jsdom
// What goes with the typed reagents over an arrow when they move: a circle drawn with the pen, a note typed in their box, a
// box when the arrow is fitted to its text, and a + between two of them with no box round them.
// no source needed: no chemistry values, the structures (ethane) are drawn for their shape alone

import { describe, expect, it } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { inkId } from '../src/design/geo';
import { fitArrowToText, lineUpText } from '../src/chem/arrow-text';
import { plainMeasure } from '../src/chem/reaction';
import { applySchemePlan, planCleanUp } from '../src/chem/scheme-layout';
import { arrangeSmart, formatSmart, makeSmart, refitSmart } from '../src/chem/smart-scheme';

const LINE = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
const ethane = (doc: Doc, x: number, y = 0): number => { const a = doc.addAtom(x - 7.2, y).id; doc.addBond(a, doc.addAtom(x + 7.2, y).id); return a; };
const set = (ids: Iterable<number> = []) => new Set(ids);

/** Typed texts on one line over the arrow of a step from ethane to ethane (a + is no reagent of the step); `smart`: a Smart Scheme, with `n` species. */
const step = (texts: [string, number][], { smart = false, n = 2, manual = true, drawn = false } = {}) => {
  const doc = new Doc(), m = plainMeasure(doc);
  let ids: number[] = [], id = 0, species: number[] = [], arrow = 0, reagent = 0;
  doc.edit('make', () => {
    species = Array.from({ length: n }, (_, i) => ethane(doc, 230 * i, 5 * i));
    ids = texts.map(([t, x]) => doc.addCaption({ x, y: -8, runs: [{ text: t, size: 8 }], justify: 'left' }).id);
    const own = ids.filter((_, i) => texts[i][0] !== '+');
    // (`drawn`: a structure over the arrow too, left of the texts)
    if (drawn) reagent = ethane(doc, 60, -11);
    const arrows = species.slice(1).map((to, i) => doc.addArrow({ ...LINE, tail: { x: 230 * i + 25, y: 0 }, head: { x: 230 * i + 205, y: 0 }, step: { reactants: ['a' + species[i]], products: ['a' + to], above: i ? [] : [...(drawn ? ['a' + reagent] : []), ...own.map((c) => 'c' + c)], below: [], ...(manual ? { manual: true } : {}) } } as Omit<Arrow, 'id'>).id);
    arrow = arrows[0];
    if (smart) id = makeSmart(doc, m, { bonds: set(), shapes: set(), atoms: set(doc.atoms.keys()), captions: set(own), arrows: set(arrows) }, { layout: 'line' })!;
  });
  if (smart) doc.beforeCommit = (before) => refitSmart(doc, before, m);
  const box = (i: number) => m.captionBox(doc.captions.get(ids[i])!);
  const drag = () => doc.edit('drag', () => { for (const i of doc.fragmentOf(species[1])) { const p = doc.atoms.get(i)!; doc.updateAtom(i, { x: p.x + 40, y: p.y + 60 }); } });
  /** A shape round all the texts, `pad` past them. */
  const rect = (pad = 4) => { const b = ids.map((_, i) => box(i)); return doc.edit('box', () => doc.addShape({ kind: 'rect', x1: Math.min(...b.map((r) => r.x1)) - pad, y1: Math.min(...b.map((r) => r.y1)) - pad, x2: Math.max(...b.map((r) => r.x2)) + pad, y2: Math.max(...b.map((r) => r.y2)) + pad }).id); };
  /** Where a shape's corner is from text `i`. */
  const off = (shape: number, i = 0) => { const s = doc.shapes.get(shape)!, b = box(i); return [s.x1 - b.x1, s.y1 - b.y1].map((v) => Math.round(v * 10) / 10); };
  return { doc, m, ids, id, reagent: () => doc.atoms.get(reagent)!, arrow: () => doc.arrows.get(arrow)!, box, drag, rect, off };
};
/** A pen line round the text, or `part` of the way. */
const pen = (s: ReturnType<typeof step>, part = 1): number => {
  const b = s.box(0), c = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }, pts = Array.from({ length: 41 }, (_, i) => { const t = (2 * Math.PI * part * i) / 40; return { x: c.x + 18 * Math.cos(t), y: c.y + 9 * Math.sin(t) }; });
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y), at = { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
  return s.doc.edit('pen', () => s.doc.addShape({ kind: 'geo', geo: inkId(1, pts, at), ...at }).id);
};

describe('a circle drawn with the pen round a typed reagent', () => {
  it('goes with it in a Smart Scheme and in Clean Up Reaction', () => {
    const s = step([['Pd/C', 90]], { smart: true }), c = pen(s), was = s.off(c), y = s.box(0).y1;
    s.drag();
    expect(Math.abs(s.box(0).y1 - y)).toBeGreaterThan(5);
    expect(s.off(c)).toEqual(was);
    const t = step([['Pd/C', 70]]), d = pen(t), at = t.off(d), x = t.box(0).x1;
    applySchemePlan(t.doc, t.m, planCleanUp(t.doc, t.m)!);
    expect(Math.abs(t.box(0).x1 - x)).toBeGreaterThan(1);
    expect(t.off(d)).toEqual(at);
  });
  it('stays when it is only a curve beside it', () => {
    const s = step([['Pd/C', 90]], { smart: true }), c = pen(s, 0.4), was = { ...s.doc.shapes.get(c)! };
    s.drag();
    expect(s.doc.shapes.get(c)).toEqual(was);
  });
});

describe('a box round a typed reagent and a note', () => {
  it('goes with the reagent, and the note with it', () => {
    const s = step([['Pd/C', 90]], { smart: true });
    const note = s.doc.edit('note', () => s.doc.addCaption({ x: s.box(0).x1, y: s.box(0).y1 - 3, runs: [{ text: 'see page two', size: 6 }], justify: 'left' }).id), b = s.box(0), n = s.m.captionBox(s.doc.captions.get(note)!);
    const box = s.doc.edit('box', () => s.doc.addShape({ kind: 'rect', x1: b.x1 - 4, y1: n.y1 - 3, x2: Math.max(b.x2, n.x2) + 4, y2: b.y2 + 3 }).id);
    const from = () => { const c = s.doc.captions.get(note)!, r = s.box(0); return [c.x - r.x1, c.y - r.y1].map((v) => Math.round(v * 10) / 10); }, was = from(), at = s.off(box);
    s.drag();
    expect(Math.abs(s.box(0).y1 - b.y1)).toBeGreaterThan(5);
    expect(s.off(box)).toEqual(at);
    expect(from()).toEqual(was);
  });
});

describe('a box round a typed reagent and a note in a scheme made from a drawing', () => {
  it('goes with the reagent, and the note with it', () => {
    // (no roles set by hand: Convert to Smart Scheme reads them from the page)
    const s = step([['Pd/C', 90]], { smart: true, manual: false });
    expect(s.arrow().step!.manual).toBeFalsy();
    const note = s.doc.edit('note', () => s.doc.addCaption({ x: s.box(0).x1, y: s.box(0).y1 - 3, runs: [{ text: 'see page two', size: 6 }], justify: 'left' }).id), b = s.box(0), n = s.m.captionBox(s.doc.captions.get(note)!);
    const box = s.doc.edit('box', () => s.doc.addShape({ kind: 'rect', x1: b.x1 - 4, y1: n.y1 - 3, x2: Math.max(b.x2, n.x2) + 4, y2: b.y2 + 3 }).id), at = s.off(box), from = s.doc.captions.get(note)!.y - b.y1;
    s.drag();
    expect(Math.abs(s.box(0).y1 - b.y1)).toBeGreaterThan(5);
    expect(s.off(box)).toEqual(at);
    expect(s.doc.captions.get(note)!.y - s.box(0).y1).toBeCloseTo(from, 1);
  });
});

describe("a box that also holds another arrow's text", () => {
  it('leaves that text where it is', () => {
    const s = step([['Pd/C', 90]], { smart: true }), b = s.box(0);
    const other = s.doc.edit('other', () => {
      const from = ethane(s.doc, 0, -45), to = ethane(s.doc, 230, -45), c = s.doc.addCaption({ x: b.x1, y: b.y1 - 6, runs: [{ text: 'rt, 2 h', size: 8 }], justify: 'left' }).id;
      s.doc.addArrow({ ...LINE, tail: { x: 25, y: -45 }, head: { x: 205, y: -45 }, step: { reactants: ['a' + from], products: ['a' + to], above: [], below: ['c' + c], manual: true } } as Omit<Arrow, 'id'>);
      s.doc.addShape({ kind: 'rect', x1: b.x1 - 4, y1: b.y1 - 16, x2: b.x2 + 16, y2: b.y2 + 3 });
      return c;
    }), was = { ...s.doc.captions.get(other)! };
    s.drag();
    expect(s.box(0).y1).not.toBe(b.y1);
    expect(s.doc.captions.get(other)).toEqual(was);
  });
});

describe('a box round the text of an arrow', () => {
  it('goes with it when the arrow is fitted to its text or the text is lined up', () => {
    for (const tidy of [fitArrowToText, lineUpText]) {
      const s = step([['Pd/C', 60]]), b = s.rect(), was = s.off(b), x = s.box(0).x1;
      s.doc.edit('fit', () => tidy(s.doc, s.m, s.arrow()));
      expect(Math.abs(s.box(0).x1 - x)).toBeGreaterThan(1);
      expect(s.off(b)).toEqual(was);
    }
  });
});

describe('a + between two typed reagents of a Smart Scheme, with no box', () => {
  const between = (s: ReturnType<typeof step>) => [s.box(1).x1 - s.box(0).x2, s.box(1).y1 - s.box(0).y1].map((v) => Math.round(v * 10) / 10);
  it('goes with them when a species is dragged', () => {
    const s = step([['Zn', 70], ['+', 90], ['HCl', 103]], { smart: true }), was = between(s), y = s.box(0).y1;
    s.drag();
    expect(Math.abs(s.box(0).y1 - y)).toBeGreaterThan(5);
    expect(between(s)).toEqual(was);
  });
  it('goes with them round a cycle', () => {
    const s = step([['Zn', 70], ['+', 90], ['HCl', 103]], { smart: true, n: 4 }), was = between(s);
    s.doc.edit('lay out', () => arrangeSmart(s.doc, s.m, s.id, { layout: 'cycle' }));
    // (laid out on one line, as it was typed, and still so when a species is dragged)
    expect(between(s)).toEqual(was);
    const y = s.box(0).y1;
    s.drag();
    expect(Math.abs(s.box(0).y1 - y)).toBeGreaterThan(1);
    expect(between(s)).toEqual(was);
    // (and laid out again round the middle it had)
    const x = s.box(0).x1;
    s.doc.edit('spacing', () => formatSmart(s.doc, s.m, s.id, { structGap: 30 }));
    expect(Math.abs(s.box(0).x1 - x)).toBeGreaterThan(1);
    expect(between(s)).toEqual(was);
  });
  it('moves once where it is beside the box of a drawn reagent', () => {
    for (const gap of [4, 12]) {
      const s = step([['+', 90], ['HCl', 103]], { smart: true, drawn: true });
      const at = s.reagent(), box = s.doc.edit('box', () => s.doc.addShape({ kind: 'rect', x1: at.x - 6, y1: at.y - 6, x2: s.box(0).x1 - gap, y2: at.y + 6 }).id);
      const from = () => { const r = s.reagent(), b = s.doc.shapes.get(box)!; return [s.box(0).x1 - r.x, s.box(0).y1 - r.y, s.box(1).x1 - r.x, s.box(1).y1 - r.y, b.x1 - r.x, b.y1 - r.y].map((v) => Math.round(v * 10) / 10); }, was = from(), y = at.y;
      s.drag();
      expect(Math.abs(s.reagent().y - y), String(gap)).toBeGreaterThan(5);
      expect(from(), String(gap)).toEqual(was);
    }
  });
});
