// @vitest-environment jsdom
// The boxes round the text over an arrow when that text is typed again or lined up, and a line of reagents with a +
// between them when a Smart Scheme's text is made larger.
// no source needed: no chemistry values, the structures (ethane) are drawn for their shape alone

import { describe, expect, it } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { arrowFrame, inFrame, plainMeasure, rolesOf, schemeItems } from '../src/chem/reaction';
import type { Measure } from '../src/editor/arrange';
import * as shapes from '../src/chem/scheme-shapes';
import { fitArrowToText, lineUpText, setSideText } from '../src/chem/arrow-text';
import { DEFAULT_SCHEME_PREFS, withSchemePrefs } from '../src/chem/scheme-layout';
import { arrangeSmart, formatSmart, makeSmart, refitSmart } from '../src/chem/smart-scheme';

const LINE = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
const ethane = (doc: Doc, x: number, y = 0): number => { const a = doc.addAtom(x - 7.2, y).id; doc.addBond(a, doc.addAtom(x + 7.2, y).id); return a; };
type Box = { x1: number; y1: number; x2: number; y2: number };
/** What the drawing's one arrow is read with. */
const interpretOf = (doc: Doc, m: Measure) => rolesOf([...doc.arrows.values()][0], schemeItems(doc, m), doc.style.bondLength, doc);
const r1 = (v: number) => Math.round(v * 10) / 10 + 0;

/** Ethane, an arrow with typed texts ([text, x, y]) over it, ethane; `ends`: with the two structures. */
const step = (texts: [string, number, number][], ends = true, smart = false) => {
  const doc = new Doc(), m = plainMeasure(doc);
  let ids: number[] = [], arrow = 0, id = 0, to = 0;
  doc.edit('make', () => {
    const from = ends ? ethane(doc, 0) : 0;
    to = ends ? ethane(doc, 230) : 0;
    ids = texts.map(([text, x, y]) => doc.addCaption({ x, y, runs: [{ text, size: 8 }], justify: 'left' }).id);
    const own = ids.filter((_, i) => texts[i][0] !== '+');
    const roles = ends ? { step: { reactants: ['a' + from], products: ['a' + to], above: own.map((c) => 'c' + c), below: [], manual: true } } : {};
    arrow = doc.addArrow({ ...LINE, tail: { x: 25, y: 0 }, head: { x: 205, y: 0 }, ...roles } as Omit<Arrow, 'id'>).id;
    if (smart) id = makeSmart(doc, m, { bonds: new Set(), shapes: new Set(), atoms: new Set(doc.atoms.keys()), captions: new Set(own), arrows: new Set([arrow]) }, { layout: 'line' })!;
  });
  if (smart) doc.beforeCommit = (before) => refitSmart(doc, before, m);
  const box = (i: number): Box => m.captionBox(doc.captions.get(ids[i])!);
  /** A rectangle `pad` past text `i` on every side. */
  const rect = (i = 0, pad = 4): number => { const b = box(i); return doc.edit('box', () => doc.addShape({ kind: 'rect', x1: b.x1 - pad, y1: b.y1 - pad, x2: b.x2 + pad, y2: b.y2 + pad }).id); };
  const shape = (s: number): Box => doc.shapes.get(s)!;
  /** How far past text `i` a shape reaches, on the left, top, right and bottom. */
  const past = (s: number, i = 0) => { const q = shape(s), b = box(i); return [b.x1 - q.x1, b.y1 - q.y1, q.x2 - b.x2, q.y2 - b.y2].map(r1); };
  return { doc, m, ids, id, to, arrow: () => doc.arrows.get(arrow)!, box, rect, shape, past };
};

describe('a box round the text over an arrow', () => {
  it('goes round the text as it is typed again in the side panel', () => {
    for (const [from, to] of [['Pd/C', 'Pd/C, H2, MeOH, rt'], ['Pd/C, H2, MeOH', 'Zn']]) for (const fit of [true, false]) {
      const s = step([[from, 90, -8]]), b = s.rect(), width = s.box(0).x2 - s.box(0).x1;
      withSchemePrefs({ ...DEFAULT_SCHEME_PREFS, fit }, () => s.doc.edit('type', () => setSideText(s.doc, s.m, s.arrow(), 'above', to)));
      expect(Math.abs(s.box(0).x2 - s.box(0).x1 - width), to).toBeGreaterThan(5);
      expect(s.past(b), `${to} ${fit}`).toEqual([4, 4, 4, 4]);
      s.doc.undo();
      expect(s.past(b), `${to} ${fit}`).toEqual([4, 4, 4, 4]);
    }
  });
  it('moves with the text that is left when the other text in it is taken away', () => {
    const s = step([['Pd/C', 90, -12], ['MeOH, rt', 90, -22]]), a = s.box(0), b = s.box(1);
    const box = s.doc.edit('box', () => s.doc.addShape({ kind: 'rect', x1: b.x1 - 4, y1: b.y1 - 4, x2: b.x2 + 4, y2: a.y2 + 4 }).id), was = s.past(box, 1);
    s.doc.edit('clear', () => setSideText(s.doc, s.m, s.arrow(), 'above', ''));
    expect(s.doc.captions.has(s.ids[0])).toBe(false);
    expect(s.past(box, 1)).toEqual(was);
  });
  it('keeps its size when it is over part of the text only', () => {
    const s = step([['Pd/C, H2, MeOH, rt, 12 h', 40, -8]]), b = s.box(0);
    const box = s.doc.edit('box', () => s.doc.addShape({ kind: 'rect', x1: b.x1 - 2, y1: b.y1 - 2, x2: b.x1 + 0.65 * (b.x2 - b.x1), y2: b.y2 + 2 }).id), wide = () => r1(s.shape(box).x2 - s.shape(box).x1), was = wide();
    for (const text of ['Pd/C, H2', 'Zn']) { s.doc.edit('type', () => setSideText(s.doc, s.m, s.arrow(), 'above', text)); expect(wide(), text).toBe(was); }
  });
  it('goes on holding a drawn reagent when the text beside it is typed longer and shorter again', () => {
    const s = step([['Pd/C', 60, -12]]), b = s.box(0);
    const reagent = s.doc.edit('draw', () => { const a = ethane(s.doc, 106, -14), r = s.arrow(); s.doc.updateArrow(r.id, { step: { ...r.step!, above: ['a' + a, ...r.step!.above] } }); return a; });
    const box = s.doc.edit('box', () => s.doc.addShape({ kind: 'rect', x1: b.x1 - 4, y1: -26, x2: 122, y2: b.y2 + 3 }).id);
    for (const text of ['Pd/C, H2, MeOH, rt, 12 h', 'Pd/C']) {
      s.doc.edit('type', () => setSideText(s.doc, s.m, s.arrow(), 'above', text));
      const q = s.shape(box);
      for (const i of s.doc.fragmentOf(reagent)) { const p = s.doc.atoms.get(i)!; expect(p.x > q.x1 && p.x < q.x2 && p.y > q.y1 && p.y < q.y2, text).toBe(true); }
    }
  });
  it('stays round the arrow where it was drawn round that too', () => {
    const s = step([['Pd/C', 90, -4]]), b = s.box(0), box = s.doc.edit('box', () => s.doc.addShape({ kind: 'rect', x1: b.x1 - 4, y1: b.y1 - 4, x2: b.x2 + 4, y2: 5 }).id);
    s.doc.edit('type', () => setSideText(s.doc, s.m, s.arrow(), 'above', 'Zn'));
    expect(s.shape(box).y2).toBeGreaterThan(3);
  });
  it('goes with it on an arrow with no structures at its ends', () => {
    for (const tidy of [fitArrowToText, lineUpText]) {
      const s = step([['Pd/C', 60, -12]], false), b = s.rect(), x = s.box(0).x1;
      s.doc.edit('fit', () => tidy(s.doc, s.m, s.arrow()));
      expect(Math.abs(s.box(0).x1 - x)).toBeGreaterThan(1);
      expect(s.past(b)).toEqual([4, 4, 4, 4]);
    }
  });
  it('is kept clear of the arrow and of the box round the next line', () => {
    const s = step([['Pd/C', 90, -12], ['MeOH', 90, -32]]), a = s.rect(0), b = s.rect(1);
    s.doc.edit('line up', () => lineUpText(s.doc, s.m, s.arrow()));
    expect([s.past(a, 0), s.past(b, 1)]).toEqual([[4, 4, 4, 4], [4, 4, 4, 4]]);
    const f = arrowFrame(s.arrow()), lower = inFrame(f, s.shape(a)), upper = inFrame(f, s.shape(b));
    expect(lower.s1).toBeGreaterThan(0);
    expect(upper.s1).toBeGreaterThan(lower.s2);
  });
});

describe('a note in two boxes, one round the other', () => {
  it('moves once with the reagent it is boxed with', () => {
    for (const smart of [false, true]) {
      const s = step([['Pd/C', 90, -8]], true, smart), b = s.box(0);
      const note = s.doc.edit('note', () => s.doc.addCaption({ x: b.x1, y: b.y1 - 3, runs: [{ text: 'see page two', size: 6 }], justify: 'left' }).id), n = s.m.captionBox(s.doc.captions.get(note)!);
      s.doc.edit('boxes', () => { for (const pad of [3, 6]) s.doc.addShape({ kind: 'rect', x1: b.x1 - pad, y1: n.y1 - pad, x2: Math.max(b.x2, n.x2) + pad, y2: b.y2 + pad }); });
      const off = () => { const c = s.doc.captions.get(note)!, t = s.box(0); return [c.x - t.x1, c.y - t.y1].map(r1); }, was = off();
      s.doc.edit('move', () => {
        if (!smart) { lineUpText(s.doc, s.m, s.arrow()); return; }
        for (const i of s.doc.fragmentOf(s.to)) { const p = s.doc.atoms.get(i)!; s.doc.updateAtom(i, { x: p.x + 40, y: p.y + 60 }); }
      });
      expect(Math.hypot(s.box(0).x1 - b.x1, s.box(0).y1 - b.y1), String(smart)).toBeGreaterThan(1);
      expect(off(), String(smart)).toEqual(was);
    }
  });
});

describe('a note in two boxes, the inner one round a reagent that stays', () => {
  it('moves with the outer one', () => {
    for (const order of [[0, 1], [1, 0]]) {
      const s = step([['Zn', 90, -8], ['HCl', 130, -8]]), b = s.box(0), note = s.doc.edit('note', () => s.doc.addCaption({ x: b.x1, y: b.y1 - 3, runs: [{ text: 'dry', size: 6 }], justify: 'left' }).id), at = s.doc.captions.get(note)!.x;
      const ids = s.doc.edit('boxes', () => order.map((k) => s.doc.addShape({ kind: 'rect', x1: b.x1 - 3 - k, y1: b.y1 - 14, x2: k ? s.box(1).x2 + 4 : b.x2 + 6, y2: b.y2 + 3 + k }).id));
      const boxes = ids.map((id, i) => ({ id, holds: s.ids.slice(0, order[i] + 1).map((c) => 'c' + c), texts: [note], lines: [] }));
      s.doc.edit('move', () => { const items = schemeItems(s.doc, s.m); shapes.boxMover(s.doc, items, boxes)(new Map([['c' + s.ids[1], { x: 10, y: 0 }]])); });
      expect(s.doc.captions.get(note)!.x - at).toBeCloseTo(5);
    }
  });
});

describe('reagents on one line with a + between them in a Smart Scheme', () => {
  it('stay on it, as far apart, when the text is made larger or smaller', () => {
    for (const textSize of [14, 5]) {
      const s = step([['NaBH4', 70, -8], ['+', 97, -8], ['MeOH', 107, -8]], true, true);
      const gaps = () => [s.box(1).x1 - s.box(0).x2, s.box(2).x1 - s.box(1).x2].map(r1), was = gaps();
      s.doc.edit('format', () => formatSmart(s.doc, s.m, s.id, { textSize }));
      expect(s.doc.captions.get(s.ids[0])!.runs[0].size).toBe(textSize);
      expect(s.doc.captions.get(s.ids[1])!.runs[0].size).toBe(textSize);
      expect(gaps(), String(textSize)).toEqual(was);
      const ys = [0, 1, 2].map((i) => (s.box(i).y1 + s.box(i).y2) / 2);
      expect(Math.max(...ys) - Math.min(...ys), String(textSize)).toBeLessThan(1);
    }
  });
  it('stay the step\'s when the text is made so large that they reach past the arrow', () => {
    const s = step([['NaBH4', 58, -8], ['+', 88, -8], ['THF/MeOH, reflux, overnight', 98, -8]], true, false);
    s.doc.edit('read', () => s.doc.updateArrow(s.arrow().id, { step: undefined }));
    const id = s.doc.edit('convert', () => makeSmart(s.doc, s.m, { bonds: new Set(), shapes: new Set(), atoms: new Set(s.doc.atoms.keys()), captions: new Set([s.ids[0], s.ids[2]]), arrows: new Set([s.arrow().id]) }, { layout: 'line' }))!;
    const held = () => interpretOf(s.doc, s.m).above;
    expect(held()).toEqual(['c' + s.ids[0], 'c' + s.ids[2]]);
    s.doc.edit('format', () => formatSmart(s.doc, s.m, id, { textSize: 20 }));
    expect(held()).toEqual(['c' + s.ids[0], 'c' + s.ids[2]]);
    s.doc.undo();
    expect(s.arrow().step).toBeUndefined();
  });
  it('go with the step a cycle loses when it is made a line', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    let id = 0;
    doc.edit('make', () => {
      const at = [[0, 0], [150, 0], [75, 130]].map(([x, y]) => ethane(doc, x, y));
      const own: number[] = [], arrows = at.map((a, k) => {
        const b = at[(k + 1) % 3], p = doc.atoms.get(a)!, q = doc.atoms.get(b)!, x = (p.x + q.x) / 2, y = (p.y + q.y) / 2;
        const caps = ['HCl', '+', 'H2O'].map((text, i) => doc.addCaption({ x: x - 20 + 18 * i, y: y - 8, runs: [{ text, size: 8 }], justify: 'left' }).id);
        own.push(caps[0], caps[2]);
        const way = { x: (q.x - p.x) * 0.25, y: (q.y - p.y) * 0.25 };
        return doc.addArrow({ ...LINE, tail: { x: p.x + way.x, y: p.y + way.y }, head: { x: q.x - way.x, y: q.y - way.y }, step: { reactants: ['a' + a], products: ['a' + b], above: ['c' + caps[0], 'c' + caps[2]], below: [], manual: true } } as Omit<Arrow, 'id'>).id;
      });
      id = makeSmart(doc, m, { bonds: new Set(), shapes: new Set(), atoms: new Set(doc.atoms.keys()), captions: new Set(own), arrows: new Set(arrows) }, { layout: 'cycle' })!;
    });
    expect(doc.arrows.size).toBe(3);
    doc.edit('line', () => arrangeSmart(doc, m, id, { layout: 'line' }));
    expect(doc.arrows.size).toBe(2);
    expect(doc.shapes.get(id)!.smart!.layout).toBe('line');
  });
});

describe('a roomy box round the text over an arrow', () => {
  it('moves the text no further out than it is read as the arrow\'s', () => {
    for (const pad of [10, 16, 19]) {
      const s = step([['Pd/C', 100, -40]]);
      s.doc.edit('read', () => s.doc.updateArrow(s.arrow().id, { step: undefined }));
      const c = s.doc.captions.get(s.ids[0])!;
      s.doc.edit('near', () => s.doc.updateCaption(c.id, { y: c.y - 20 - s.box(0).y2 }));
      s.rect(0, pad);
      s.doc.edit('line up', () => lineUpText(s.doc, s.m, s.arrow()));
      expect(interpretOf(s.doc, s.m).above, String(pad)).toEqual(['c' + s.ids[0]]);
    }
  });
});
