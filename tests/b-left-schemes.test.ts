// @vitest-environment jsdom
//
// Small faults left from earlier batches: boxes round the reagents of a Smart Scheme's step, a grouped value of an energy
// diagram with several pathways, the Analysis list, Align Conditions and Edit Pairing's note about too many atoms.
// no source needed: no chemistry values, the structures (ethane) are drawn for their shape alone and the energies are made up

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { applySchemePlan, planCleanUp } from '../src/chem/scheme-layout';
import { applyArrange, planArrange } from '../src/chem/scheme-arrange';
import { arrangeSmart, formatSmart, makeSmart, refitSmart } from '../src/chem/smart-scheme';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { groupSelection } from '../src/editor/groups';
import { Renderer, withMeasure } from '../src/render/renderer';
import { editorData } from '../src/si/scheme-edit';
import { arialWidth } from '../src/text-metrics';
import { AnimateDialog } from '../src/ui/animate-dialog';
import { AnalysisBox } from '../src/ui/canvas-ribbon-boxes';
import { SiSchemePage } from '../src/ui/si-scheme';
import { browserParts } from './c-si-helpers';
import { openProject } from './review-batch06-helpers';

beforeAll(browserParts);

const LINE = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
const ethane = (doc: Doc, x: number, y = 0): number => { const a = doc.addAtom(x - 7.2, y).id; doc.addBond(a, doc.addAtom(x + 7.2, y).id); return a; };
const none = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });

describe('a box round what a step of a Smart Scheme has over its arrow', () => {
  type Over = 'typed' | 'drawn' | 'both';
  /** Steps between ethanes, the first with these reagents over its arrow; `run`: how long the arrows are. */
  const scheme = (over: Over, { n = 2, cycle = false, run = 90 } = {}) => {
    const doc = new Doc(), m = plainMeasure(doc), far = run + 50;
    let id = 0, first: number[] = [], drawn = 0, typed = 0;
    doc.edit('make', () => {
      first = Array.from({ length: n }, (_, i) => ethane(doc, i * far));
      if (over !== 'typed') drawn = ethane(doc, far / 2, -20);
      if (over !== 'drawn') typed = doc.addCaption({ x: far / 2, y: over === 'both' ? -34 : -8, runs: [{ text: 'Pd/C', size: 8 }], justify: 'center' }).id;
      const above = [...(typed ? ['c' + typed] : []), ...(drawn ? ['a' + drawn] : [])];
      const arrows = first.slice(1).map((to, i) => doc.addArrow({ ...LINE, tail: { x: i * far + 25, y: 0 }, head: { x: i * far + 25 + run, y: 0 }, step: { reactants: ['a' + first[i]], products: ['a' + to], above: i ? [] : above, below: [], manual: true } } as Omit<Arrow, 'id'>).id);
      id = makeSmart(doc, m, { ...none(), atoms: new Set(doc.atoms.keys()), captions: new Set(typed ? [typed] : []), arrows: new Set(arrows) }, { layout: 'line' })!;
    });
    if (cycle) doc.edit('cycle', () => arrangeSmart(doc, m, id, { layout: 'cycle' }));
    const held = () => {
      const pts = [...(drawn ? [...doc.fragmentOf(drawn)].map((i) => doc.atoms.get(i)!) : [])].map(({ x, y }) => ({ x1: x, y1: y, x2: x, y2: y }));
      if (typed) pts.push(m.captionBox(doc.captions.get(typed)!));
      return { x1: Math.min(...pts.map((p) => p.x1)), y1: Math.min(...pts.map((p) => p.y1)), x2: Math.max(...pts.map((p) => p.x2)), y2: Math.max(...pts.map((p) => p.y2)) };
    };
    /** Draw a box round them, this much wider and taller. */
    const box = (padX = 4, padY = 3) => { const b = held(); return doc.edit('box', () => doc.addShape({ kind: 'rect', x1: b.x1 - padX, y1: b.y1 - padY, x2: b.x2 + padX, y2: b.y2 + padY }).id); };
    doc.beforeCommit = (before) => refitSmart(doc, before, m);
    const place = (b: number) => { const s = doc.shapes.get(b)!, h = held(); return [s.x1 - h.x1, s.y1 - h.y1, s.x2 - h.x2, s.y2 - h.y2].map((v) => Math.round(v * 10) / 10 + 0); };
    const drag = (k = 1, dx = 40, dy = 60) => doc.edit('drag', () => { for (const i of doc.fragmentOf(first[k])) { const p = doc.atoms.get(i)!; doc.updateAtom(i, { x: p.x + dx, y: p.y + dy }); } });
    return { doc, m, id, arrows: [...doc.arrows.keys()], held, box, place, drag, drawn, typed, first };
  };
  /** Whether the box is where it was round them after a species is dragged, and they went at all. */
  const goes = (s: ReturnType<typeof scheme>, b: number): boolean => {
    const was = s.place(b), x = s.held();
    s.drag();
    expect(Math.hypot(s.held().x1 - x.x1, s.held().y1 - x.y1)).toBeGreaterThan(5);
    return s.place(b).every((v, i) => Math.abs(v - was[i]) < 0.15);
  };

  it.each(['typed', 'both'] as const)('goes with them when a species is dragged (%s)', (over) => {
    const s = scheme(over), b = s.box(), at = s.place(b);
    expect(goes(s, b)).toBe(true);
    s.doc.undo();
    expect(s.place(b)).toEqual(at);
  });
  it('goes with a typed reagent round a cycle', () => {
    const s = scheme('typed', { n: 4, cycle: true });
    expect(goes(s, s.box())).toBe(true);
  });
  it('goes where it covers the whole of a short arrow', () => {
    const s = scheme('drawn', { run: 30 });
    expect(goes(s, s.box(10, 24))).toBe(true);
  });
  it('goes with the name it is grouped with', () => {
    const s = scheme('drawn'), b = s.box(6, 12), name = s.doc.edit('name', () => s.doc.addCaption({ x: s.held().x1, y: s.held().y1 - 3, runs: [{ text: 'x', size: 5 }], justify: 'left' }).id);
    s.doc.edit('group', () => groupSelection(s.doc, { ...none(), atoms: new Set(s.doc.fragmentOf(s.drawn)), captions: new Set([name]), shapes: new Set([b]) }));
    const off = () => { const c = s.doc.captions.get(name)!, h = s.held(); return [c.x - h.x1, c.y - h.y1].map((v) => Math.round(v * 10) / 10); }, was = off();
    expect(goes(s, b)).toBe(true);
    expect(off()).toEqual(was);
  });
  it('goes with a typed reagent when the scheme is laid out again', () => {
    for (const layout of [{ layout: 'cycle' }, { layout: 'line', perRow: 2 }] as const) {
      const s = scheme('typed', { n: 4 }), b = s.box(8, 6), was = s.place(b), x = s.held();
      s.doc.edit('lay out', () => arrangeSmart(s.doc, s.m, s.id, layout));
      expect(Math.hypot(s.held().x1 - x.x1, s.held().y1 - x.y1)).toBeGreaterThan(3);
      s.place(b).forEach((v, i) => expect(Math.abs(v - was[i])).toBeLessThan(0.15));
    }
  });
  it('goes with a typed reagent in Clean Up Reaction', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    let text = 0, box = 0;
    doc.edit('make', () => {
      ethane(doc, 0); ethane(doc, 230, 5);
      doc.addArrow({ ...LINE, tail: { x: 25, y: 0 }, head: { x: 205, y: 0 } } as Omit<Arrow, 'id'>);
      text = doc.addCaption({ x: 90, y: -8, runs: [{ text: 'Pd/C', size: 8 }], justify: 'left' }).id;
      const b = m.captionBox(doc.captions.get(text)!);
      box = doc.addShape({ kind: 'rect', x1: b.x1 - 4, y1: b.y1 - 3, x2: b.x2 + 4, y2: b.y2 + 3 }).id;
    });
    const off = () => { const s = doc.shapes.get(box)!, b = m.captionBox(doc.captions.get(text)!); return [s.x1 - b.x1, s.y1 - b.y1].map((v) => Math.round(v * 10) / 10); }, x = doc.captions.get(text)!.x;
    applySchemePlan(doc, m, planCleanUp(doc, m)!);
    expect(Math.abs(doc.captions.get(text)!.x - x)).toBeGreaterThan(1);
    expect(off()).toEqual([-4, -3]);
  });
  it('takes a line drawn in it along', () => {
    const s = scheme('typed'), b = s.box(4, 6), line = s.doc.edit('line', () => s.doc.addShape({ kind: 'line', x1: s.held().x1, y1: s.held().y2 + 2, x2: s.held().x2, y2: s.held().y2 + 2 }).id);
    const off = () => s.doc.shapes.get(line)!.x1 - s.doc.shapes.get(b)!.x1, was = off();
    expect(goes(s, b)).toBe(true);
    expect(off()).toBeCloseTo(was);
  });
  /** Two typed reagents over an arrow between ethanes, side by side, with a + between them if asked, and a box round both or round each. */
  const pair = ({ plus = true, each = false, smart = false } = {}) => {
    const doc = new Doc(), m = plainMeasure(doc), text = (x: number, t: string) => doc.addCaption({ x, y: -8, runs: [{ text: t, size: 8 }], justify: 'left' }).id;
    let ids: number[] = [], boxes: number[] = [], to = 0, id = 0;
    const bounds = (of = ids) => { const b = of.map((i) => m.captionBox(doc.captions.get(i)!)); return { x1: Math.min(...b.map((r) => r.x1)), y1: Math.min(...b.map((r) => r.y1)), x2: Math.max(...b.map((r) => r.x2)), y2: Math.max(...b.map((r) => r.y2)) }; };
    doc.edit('make', () => {
      const from = ethane(doc, 0);
      to = ethane(doc, 230, 5);
      const a = text(70, 'Zn'), b = text(103, 'HCl'), p = plus ? text(90, '+') : 0;
      ids = plus ? [a, p, b] : [a, b];
      const arrow = doc.addArrow({ ...LINE, tail: { x: 25, y: 0 }, head: { x: 205, y: 0 }, step: { reactants: ['a' + from], products: ['a' + to], above: ['c' + a, 'c' + b], below: [], manual: true } } as Omit<Arrow, 'id'>).id;
      if (smart) id = makeSmart(doc, m, { ...none(), atoms: new Set(doc.atoms.keys()), captions: new Set([a, b]), arrows: new Set([arrow]) }, { layout: 'line' })!;
      boxes = (each ? [[a], [b]] : [ids]).map((of) => { const r = bounds(of); return doc.addShape({ kind: 'rect', x1: r.x1 - 4, y1: r.y1 - 3, x2: r.x2 + 4, y2: r.y2 + 3 }).id; });
    });
    if (smart) doc.beforeCommit = (before) => refitSmart(doc, before, m);
    /** How far each box's sides are from the bounds of these texts. */
    const off = (k: number, of = ids) => { const s = doc.shapes.get(boxes[k])!, r = bounds(of); return [s.x1 - r.x1, s.y1 - r.y1, s.x2 - r.x2, s.y2 - r.y2].map((v) => Math.round(v * 10) / 10 + 0); };
    return { doc, m, ids, boxes, bounds, off, to, id };
  };
  const PAD = [-4, -3, 4, 3];
  it('goes with two reagents joined by a +, and the + with it', () => {
    const s = pair({ smart: true }), x = s.bounds().y1;
    s.doc.edit('drag', () => { for (const i of s.doc.fragmentOf(s.to)) { const p = s.doc.atoms.get(i)!; s.doc.updateAtom(i, { x: p.x + 40, y: p.y + 60 }); } });
    expect(Math.abs(s.bounds().y1 - x)).toBeGreaterThan(5);
    expect(s.off(0)).toEqual(PAD);
  });
  it('is laid out with two reagents joined by a +, which stay on one line', () => {
    const s = pair({ smart: true }), x = s.bounds();
    s.doc.edit('lay out', () => arrangeSmart(s.doc, s.m, s.id, { layout: 'cycle' }));
    s.doc.edit('lay out', () => arrangeSmart(s.doc, s.m, s.id, { layout: 'line' }));
    expect(s.bounds().y2 - s.bounds().y1).toBeCloseTo(x.y2 - x.y1);
    expect(s.off(0)).toEqual(PAD);
    const t = pair(), was = t.bounds();
    applySchemePlan(t.doc, t.m, planCleanUp(t.doc, t.m)!);
    expect(t.bounds().y2 - t.bounds().y1).toBeCloseTo(was.y2 - was.y1);
    expect(t.off(0)).toEqual(PAD);
  });
  it('stays round two reagents that Clean Up Reaction puts one over the other, or is one each, clear of the other and the arrow', () => {
    const one = pair({ plus: false });
    applySchemePlan(one.doc, one.m, planCleanUp(one.doc, one.m)!);
    expect(one.off(0)).toEqual(PAD);
    const each = pair({ plus: false, each: true });
    applySchemePlan(each.doc, each.m, planCleanUp(each.doc, each.m)!);
    const [a, b] = each.boxes.map((i) => each.doc.shapes.get(i)!).sort((p, q) => p.y1 - q.y1);
    expect(each.off(0, [each.ids[0]])).toEqual(PAD);
    expect(each.off(1, [each.ids[1]])).toEqual(PAD);
    expect(a.y2).toBeLessThanOrEqual(b.y1);
    for (const [s, k] of [[one, one.boxes[0]], [each, b.id]] as const) expect(s.doc.shapes.get(k)!.y2).toBeLessThan([...s.doc.arrows.values()][0].tail.y);
    // (tidy already: nothing more to do)
    for (const s of [one, each]) { const p = planCleanUp(s.doc, s.m); expect([...p?.shifts.values() ?? []].every((d) => Math.hypot(d.x, d.y) < 0.02)).toBe(true); }
  });
  it.each(['Clean Up Reaction', 'Arrange Scheme'])('goes once with a compound number grouped with it (%s)', (how) => {
    const doc = new Doc(), m = plainMeasure(doc);
    let first = 0, typed = 0, number = 0, box = 0;
    doc.edit('make', () => {
      const from = ethane(doc, 0), to = ethane(doc, 230, 5);
      first = ethane(doc, 100, -34);
      number = doc.addCaption({ x: 100, y: -22, runs: [{ text: '2', size: 8 }], justify: 'center' }).id;
      typed = doc.addCaption({ x: 130, y: -28, runs: [{ text: 'HCl', size: 8 }], justify: 'left' }).id;
      doc.addArrow({ ...LINE, tail: { x: 25, y: 0 }, head: { x: 205, y: 0 }, step: { reactants: ['a' + from], products: ['a' + to], above: ['a' + first, 'c' + typed], below: [], manual: true } } as Omit<Arrow, 'id'>);
      box = doc.addShape({ kind: 'rect', x1: 86, y1: -44, x2: 152, y2: -17 }).id;
      groupSelection(doc, { ...none(), atoms: new Set(doc.fragmentOf(first)), captions: new Set([number, typed]), shapes: new Set([box]) });
    });
    const off = () => { const a = doc.atoms.get(first)!, c = doc.captions.get(number)!; return [c.x - a.x, c.y - a.y].map((v) => Math.round(v * 10) / 10); }, was = off(), y = doc.atoms.get(first)!.y;
    if (how === 'Clean Up Reaction') applySchemePlan(doc, m, planCleanUp(doc, m)!);
    else applyArrange(doc, m, planArrange(doc, m, { ...none(), atoms: new Set(), captions: new Set(), shapes: new Set(), arrows: new Set() }, { kind: 'cycle', perRow: 3 })!);
    expect(Math.abs(doc.atoms.get(first)!.y - y)).toBeGreaterThan(1);
    expect(off()).toEqual(was);
    const c = m.captionBox(doc.captions.get(number)!), s = doc.shapes.get(box)!;
    expect(s.x1 < c.x1 && s.y1 < c.y1 && s.x2 > c.x2 && s.y2 > c.y2).toBe(true);
  });
  it('goes with its reagent when a species is dragged to where the reagent was', () => {
    for (const over of ['typed', 'both', 'drawn'] as const) {
      const s = scheme(over), b = s.box(), was = s.place(b), h = s.held();
      s.drag(1, (h.x1 + h.x2) / 2 - 140, (h.y1 + h.y2) / 2);
      expect(s.held()).not.toEqual(h);
      s.place(b).forEach((v, i) => expect(Math.abs(v - was[i])).toBeLessThan(0.15));
    }
    // (round a cycle too, where the steps after it move)
    const s = scheme('typed', { n: 4, cycle: true }), b = s.box(), was = s.place(b), h = s.held(), at = s.doc.atoms.get(s.first[1])!;
    s.drag(1, (h.x1 + h.x2) / 2 - at.x - 7.2, (h.y1 + h.y2) / 2 - at.y);
    s.place(b).forEach((v, i) => expect(Math.abs(v - was[i])).toBeLessThan(0.15));
  });
  it('goes with its reagent when a cycle is laid out again round the middle it had', () => {
    const s = scheme('typed', { n: 4, cycle: true }), b = s.box(), was = s.place(b);
    for (const gap of [30, 5]) {
      s.doc.edit('spacing', () => formatSmart(s.doc, s.m, s.id, { structGap: gap }));
      s.place(b).forEach((v, i) => expect(Math.abs(v - was[i])).toBeLessThan(0.15));
    }
  });
  it('goes with the name of a cycle\'s step, and once with a reagent two arrows share', () => {
    const s = scheme('typed', { n: 4, cycle: true }), r = s.doc.arrows.get(s.arrows[0])!;
    s.doc.edit('name', () => s.doc.updateArrow(r.id, { step: { ...r.step!, above: [], inside: r.step!.above } }));
    const b = s.box(), was = s.place(b), x = s.held();
    s.doc.edit('spacing', () => formatSmart(s.doc, s.m, s.id, { structGap: 30 }));
    expect(s.held()).not.toEqual(x);
    s.place(b).forEach((v, i) => expect(Math.abs(v - was[i])).toBeLessThan(0.15));
    const t = pair({ plus: false }), first = [...t.doc.arrows.values()][0];
    t.doc.edit('second', () => { const { id: _, ...rest } = first; t.doc.addArrow({ ...rest, tail: { x: 25, y: 4 }, head: { x: 205, y: 4 } }); });
    applySchemePlan(t.doc, t.m, planCleanUp(t.doc, t.m, [first.id])!);
    expect(t.off(0)).toEqual(PAD);
  });
  it('leaves a divider that runs on past it, or a hidden line, where it is', () => {
    for (const far of [true, false]) {
      const s = scheme('typed'), b = s.box(4, 6), h = s.held(), line = s.doc.edit('line', () => s.doc.addShape({ kind: 'line', x1: h.x1 - (far ? 60 : 0), y1: h.y2 + 2, x2: h.x2 + (far ? 60 : 0), y2: h.y2 + 2, ...(far ? {} : { hidden: true }) }).id), x = s.doc.shapes.get(line)!.x1;
      expect(goes(s, b)).toBe(true);
      expect(s.doc.shapes.get(line)!.x1).toBe(x);
    }
  });
  it('stays where it is round something else too, is locked, or is a panel behind the scheme', () => {
    const stays = (make: (s: ReturnType<typeof scheme>) => number) => { const s = scheme('typed'), b = make(s), was = { ...s.doc.shapes.get(b)! }; s.drag(); const now = s.doc.shapes.get(b)!; return now.x1 === was.x1 && now.y1 === was.y1; };
    expect(stays((s) => { const b = s.box(4, 20); s.doc.edit('other', () => ethane(s.doc, (s.held().x1 + s.held().x2) / 2, s.held().y1 - 12)); return b; })).toBe(true);
    expect(stays((s) => { const b = s.box(); s.doc.edit('lock', () => s.doc.updateShape(b, { locked: true })); return b; })).toBe(true);
    expect(stays((s) => s.box(200, 200))).toBe(true);
  });
});

it('a grouped value of an energy diagram with several pathways stays in its group when its number changes', () => {
  const words = (c: { runs: { text: string }[] }) => c.runs.map((r) => r.text).join('');
  const data = (a: number[], b: number[]): EnergyData => ({ ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', axis: false, w: 1000, h: 180, paths: [a, b].map((g) => ({ name: '', color: '#000000', points: g.map((v, k) => ({ label: 'ABC'[k], g: v })) })) } as EnergyData);
  /** The value 7.0 and a line in a group, then these values: the values in a group. */
  const after = (a: number[], b: number[]) => {
    const doc = new Doc(), m = plainMeasure(doc), id = doc.edit('Draw', () => putEnergy(doc, m, data([0, 5, 10], [0, 7, 12]), { x: 0, y: 0 }));
    const text = [...doc.captions.values()].find((c) => /7\.0/.test(words(c)))!, line = [...doc.shapes.values()].find((s) => s.kind === 'line')!;
    doc.edit('Group', () => groupSelection(doc, { ...none(), captions: new Set([text.id]), shapes: new Set([line.id]) }));
    doc.edit('Change', () => { const s = doc.shapes.get(id)!, e = structuredClone(s.energy!), mg = e.margins!; e.paths = data(a, b).paths; putEnergy(doc, m, e, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id); });
    return [...doc.captions.values()].filter((c) => c.grp !== undefined).map(words);
  };
  expect(after([0, 5, 10], [0, 8, 12])).toEqual(['8.0']);
  // (pathways that change places take their values with them)
  const swap = (() => {
    const doc = new Doc(), m = plainMeasure(doc), named = (d: EnergyData): EnergyData => ({ ...d, paths: d.paths.map((p, i) => ({ ...p, name: ['Catalyzed', 'Uncatalyzed'][i] })) }), first = named(data([0, 5, 10], [0, 7, 12])), id = doc.edit('Draw', () => putEnergy(doc, m, first, { x: 0, y: 0 }));
    const text = [...doc.captions.values()].find((c) => /7\.0/.test(words(c)))!, line = [...doc.shapes.values()].find((s) => s.kind === 'line')!;
    doc.edit('Group', () => groupSelection(doc, { ...none(), captions: new Set([text.id]), shapes: new Set([line.id]) }));
    doc.edit('Change', () => { const s = doc.shapes.get(id)!, e = structuredClone(s.energy!), mg = e.margins!; e.paths.reverse(); putEnergy(doc, m, e, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id); });
    return [...doc.captions.values()].filter((c) => c.grp !== undefined).map(words);
  })();
  expect(swap).toEqual(['7.0']);
  // (species named by numbers: a name written as a value is written isn't taken for it)
  const numbered = (() => {
    const doc = new Doc(), m = plainMeasure(doc), of = (a: number[], b: number[]): EnergyData => ({ ...data(a, b), digits: 0, paths: [a, b].map((g) => ({ name: '', color: '#000000', points: g.map((v, k) => ({ label: '123'[k], g: v })) })) } as EnergyData);
    const id = doc.edit('Draw', () => putEnergy(doc, m, of([0, 1, 5], [0, 3, 7]), { x: 0, y: 0 }));
    const text = [...doc.captions.values()].filter((c) => words(c) === '3').pop()!, line = [...doc.shapes.values()].find((s) => s.kind === 'line')!;
    doc.edit('Group', () => groupSelection(doc, { ...none(), captions: new Set([text.id]), shapes: new Set([line.id]) }));
    doc.edit('Change', () => { const s = doc.shapes.get(id)!, e = structuredClone(s.energy!), mg = e.margins!; e.paths = of([0, 1, 5], [0, 4, 7]).paths; putEnergy(doc, m, e, { x: s.x1 + mg.l, y: s.y1 + mg.t }, id); });
    return [...doc.captions.values()].filter((c) => c.grp !== undefined).map(words);
  })();
  expect(numbered).toEqual([]);
  // (two that trade numbers)
  expect(after([0, 7, 10], [0, 5, 12])).toEqual(['5.0']);
});

it('the Analysis list is placed again when it grows while it is open', () => {
  const grown: (() => void)[] = [];
  vi.stubGlobal('ResizeObserver', class { constructor(f: () => void) { grown.push(f); } observe() {} unobserve() {} disconnect() {} });
  const box = new AnalysisBox(document.createElement('div'));
  document.body.append(box.el);
  const low = { left: 10, right: 60, top: innerHeight - 60, bottom: innerHeight - 30 } as DOMRect;
  for (const el of [box.button, box.el]) vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(low);
  const tall = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(20);
  box.open();
  tall.mockReturnValue(150);
  for (const f of grown) f();
  expect(parseFloat(box.pop.style.top) + 150).toBeLessThanOrEqual(innerHeight);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('Align Conditions keeps a selection over several lines', async () => {
  const { p, j } = await openProject(), scheme = p.schemes.find((k) => editorData(k).steps.length)!, step = editorData(scheme).steps[0];
  step.top = 'first line\nsecond line';
  const x = new SiSchemePage({
    project: p, scheme, flash: () => {}, label: (r: string) => r, mentionable: () => [], contentsOf: () => null, molfileOf: () => ({ molblock: 'mol\n' }), pictureOf: () => null, drawingSvg: () => null, editStructure: () => {},
    readClipboard: async () => ({}), idOf: () => '1', chosen: () => {}, redraw: () => {}, openCompound: () => {}, step: (l: string, f: () => Promise<unknown>) => j.step(l, f),
  } as never);
  document.body.append(x.el);
  await x.paint();
  // (jsdom can't put the cursor in a box that is typed in)
  const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) { this.dispatchEvent(new FocusEvent('focus')); });
  const conds = () => (x as never as { conds: Map<string, { el: HTMLElement }> }).conds.get(`${step.id}:top`)!.el, box = conds();
  const texts: Text[] = [];
  for (let w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT), n = w.nextNode(); n; n = w.nextNode()) if (/line/.test(n.textContent ?? '')) texts.push(n as Text);
  expect(texts).toHaveLength(2);
  // (a space typed at the end of a line, which the browser keeps as a non-breaking one)
  texts[0].data += '\u00a0';
  getSelection()!.setBaseAndExtent(texts[0], 2, texts[1], 6);
  x.picked = { kind: 'step', id: step.id, which: 'top' };
  await x.command('align', 'center');
  await new Promise((r) => setTimeout(r, 40));
  focus.mockRestore();
  const s = getSelection()!;
  expect([conds() === box, conds().contains(s.anchorNode), s.anchorNode?.textContent?.trim(), s.anchorOffset, s.focusNode?.textContent, s.focusOffset]).toEqual([false, true, 'first line', 2, 'second line', 6]);
});

it('the note about too many atoms goes when only the pairs chosen are used', () => withMeasure((t, z) => arialWidth(t, z), () => {
  const doc = new Doc(), chains: number[][] = [];
  doc.edit('Draw', () => {
    for (const x0 of [0, 20000]) { const c: number[] = []; for (let i = 0; i < 1010; i++) { c.push(doc.addAtom(x0 + i * 12, i % 2 ? 7 : 0).id); if (i) doc.addBond(c[i - 1], c[i]); } chains.push(c); }
    doc.addArrow({ ...LINE, tail: { x: 1010 * 12 + 30, y: 0 }, head: { x: 19970, y: 0 }, morph: { pairs: [[chains[0][0], chains[1][0]]] } } as unknown as Omit<Arrow, 'id'>);
  });
  const none = { getContext: () => null } as unknown as HTMLCanvasElement;
  const dlg = new AnimateDialog({
    doc: () => doc, renderer: () => new Renderer(none, none), selectedAtoms: () => new Set<number>(), setMorph: () => {}, name: () => 'scheme', flash: () => undefined, onSlide: () => false, slide: () => null, putOnSlide: () => undefined,
  } as never);
  dlg.open();
  [...document.querySelectorAll('button')].find((b) => b.textContent === 'Edit Pairing…')!.click();
  const note = () => [...document.querySelectorAll<HTMLElement>('p.animate-error')].some((e) => !e.hidden && /too many atoms to be paired automatically\. Only the pairs you choose here/.test(e.textContent ?? ''));
  const exact = [...document.querySelectorAll('label')].find((l) => l.textContent?.startsWith('Use only my pairs'))!.querySelector('input')!, check = (on: boolean) => { exact.checked = on; exact.dispatchEvent(new Event('change')); return note(); };
  expect([note(), check(true), check(false)]).toEqual([true, false, true]);
  // (and while something typed can't be read)
  const shift = document.querySelector<HTMLInputElement>('input[aria-label="Group shifts"]')!;
  shift.value = 'zz'; shift.dispatchEvent(new Event('input')); shift.dispatchEvent(new Event('change'));
  expect([check(true), check(false)]).toEqual([false, true]);
  dlg.close();
}));
