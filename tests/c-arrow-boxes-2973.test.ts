// @vitest-environment jsdom
// The boxes round the text over an arrow when that text is typed again or lined up, and a line of reagents with a +
// between them when a Smart Scheme's text is made larger.
// no source needed: no chemistry values, the structures (ethane) are drawn for their shape alone

import { describe, expect, it } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { arrowFrame, inFrame, plainMeasure } from '../src/chem/reaction';
import { fitArrowToText, lineUpText, setSideText } from '../src/chem/arrow-text';
import { DEFAULT_SCHEME_PREFS, withSchemePrefs } from '../src/chem/scheme-layout';
import { formatSmart, makeSmart, refitSmart } from '../src/chem/smart-scheme';

const LINE = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
const ethane = (doc: Doc, x: number, y = 0): number => { const a = doc.addAtom(x - 7.2, y).id; doc.addBond(a, doc.addAtom(x + 7.2, y).id); return a; };
type Box = { x1: number; y1: number; x2: number; y2: number };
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
});
