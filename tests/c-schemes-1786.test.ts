// @vitest-environment jsdom
// Smart Schemes, Lock Structures, Clean Up, grouping and the energy table paste (coordinators #1786). Every drawing is built here
// from short carbon chains and sodium ions; the tests assert places, counts and how text is split, not chemistry values. The names
// pasted ("3,2'-bipyridine", "(E)-1,2-dichloroethene") are text to be split.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc, type Arrow } from '../src/model';
import { Editor } from '../src/editor/editor';
import { groupSelection } from '../src/editor/groups';
import { Renderer } from '../src/render/renderer';
import { plainMeasure, schemeItems } from '../src/chem/reaction';
import { applySchemePlan, planCleanUp } from '../src/chem/scheme-layout';
import { CYCLE_PRESETS, buildCycle } from '../src/chem/cycles';
import { makeSmart, readSmart } from '../src/chem/smart-scheme';
import { splitPasteLine } from '../src/ui/energy-dialog';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
window.requestAnimationFrame = () => 0;
beforeAll(() => {
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => new DOMMatrix() : noop), set: () => true });
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
});
afterEach(() => { document.body.innerHTML = ''; });

function editor(doc: Doc, locked = true): Editor {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  const ed = new Editor(doc, new Renderer(scene, overlay), host);
  ed.paused = true;
  ed.structuresLocked = locked;
  return ed;
}
type P = { x: number; y: number };
const arrow = (doc: Doc, tail: P, head: P, more: Partial<Arrow> = {}): number =>
  doc.addArrow({ tail, head, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, ...more } as never).id;
/** A chain of `n` carbons from (x, y). */
function chain(doc: Doc, x: number, y: number, n = 2): number[] {
  const L = doc.style.bondLength, ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push(doc.addAtom(x + i * L * 0.87, y, 6).id);
  for (let i = 1; i < n; i++) doc.addBond(ids[i - 1], ids[i], 1);
  return ids;
}
const text = (doc: Doc, t: string, x: number, y: number, more: object = {}): number => doc.addCaption({ x, y, runs: [{ text: t }], justify: 'center', ...more } as never).id;
const picked = (o: { atoms?: number[]; captions?: number[]; arrows?: number[] }) => ({ atoms: new Set(o.atoms), bonds: new Set<number>(), captions: new Set(o.captions), arrows: new Set(o.arrows), shapes: new Set<number>() });
const places = (doc: Doc) => JSON.stringify([...doc.atoms.values()].map((a) => [a.x, a.y]));
const boxOf = (doc: Doc, caption: number) => plainMeasure(doc).captionBox(doc.captions.get(caption)!);
const midOf = (b: { x1: number; y1: number; x2: number; y2: number }) => ({ x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 });

describe('Energy Diagram ▸ a pasted line of comma-separated values', () => {
  it('keeps each quoted cell its own beside a comma and a space', () => {
    expect(splitPasteLine('"SM","0",TS, 15')).toEqual(['SM', '0', 'TS', '15']);
    expect(splitPasteLine('"1,2-diol","0",1,2-dione, 15')).toEqual(['1,2-diol', '0', '1,2-dione', '15']);
    // (thousands of quoted cells: each is put back once)
    const many = Array.from({ length: 6000 }, (_, i) => `"n${i}"`);
    const t = performance.now();
    expect(splitPasteLine(many.join(','))).toHaveLength(6000);
    expect(performance.now() - t).toBeLessThan(2000);
  });
  it('keeps an energy with a decimal comma and an exponent whole in any column', () => {
    expect(splitPasteLine('1,2-diol,1,5e-3 a.u.,0.0')).toEqual(['1,2-diol', '1,5e-3 a.u.', '0.0']);
    expect(splitPasteLine('"1,2-diol",1,5e-3,2,5e-3')).toEqual(['1,2-diol', '1,5e-3', '2,5e-3']);
    // (commas between the cells: a 0 before the comma, or another number in the line that is not written so)
    expect(splitPasteLine('TS,0,5,1e-3')).toEqual(['TS', '0', '5', '1e-3']);
    expect(splitPasteLine('TS,12.5,1,5e-3')).toEqual(['TS', '12.5', '1', '5e-3']);
    expect(splitPasteLine('1,5e-3,0')).toEqual(['1', '5e-3', '0']);
    expect(splitPasteLine('TS,0,1e-3,2e-3')).toEqual(['TS', '0', '1e-3', '2e-3']);
  });
  it('keeps names with primed, bracketed and several sets of locants whole', () => {
    expect(splitPasteLine("3,2'-bipyridine,5")).toEqual(["3,2'-bipyridine", '5']);
    expect(splitPasteLine("SM,15,3,2'-bipyridine,5")).toEqual(['SM', '15', "3,2'-bipyridine", '5']);
    expect(splitPasteLine('(E)-1,2-dichloroethene,5')).toEqual(['(E)-1,2-dichloroethene', '5']);
    expect(splitPasteLine("N,N'-dimethyl-1,2-ethanediamine,5")).toEqual(["N,N'-dimethyl-1,2-ethanediamine", '5']);
    expect(splitPasteLine('4,7-dibromo-2,1,3-benzothiadiazole,0.0')).toEqual(['4,7-dibromo-2,1,3-benzothiadiazole', '0.0']);
    // (an energy, then a name that starts with one primed locant)
    expect(splitPasteLine("TS,12,2'-deoxyuridine,0")).toEqual(['TS', '12', "2'-deoxyuridine", '0']);
    expect(splitPasteLine('1,2-dibromo-4,5-dimethylbenzene,5')).toEqual(['1,2-dibromo-4,5-dimethylbenzene', '5']);
  });
  it('ends a name that ends in a number before an energy of 0', () => {
    expect(splitPasteLine('1,2-diol-1,0,2-propanol,5')).toEqual(['1,2-diol-1', '0', '2-propanol', '5']);
  });
});

describe('Group ▸ a structure whose atoms are in two groups', () => {
  it('brings along what else is in both', () => {
    const doc = new Doc();
    let a = 0, b = 0, c1 = 0, c2 = 0;
    doc.edit('Draw', () => {
      [a, b] = chain(doc, 0, 0);
      doc.updateAtom(a, { grp: 1 } as never);
      doc.updateAtom(b, { grp: 2 } as never);
      c1 = text(doc, 'Na+', -20, 0, { grp: 1 });
      c2 = text(doc, 'K+', 40, 0, { grp: 2 });
    });
    let made: number | null = null;
    doc.edit('Group', () => { made = groupSelection(doc, picked({ captions: [c1, text(doc, 'Cl-', -40, 0)] })); });
    expect(made).not.toBeNull();
    expect([doc.atoms.get(a)!.grp, doc.atoms.get(b)!.grp, doc.captions.get(c1)!.grp, doc.captions.get(c2)!.grp]).toEqual([made, made, made, made]);
  });
});

describe('Clean Up ▸ a scheme on several rows', () => {
  it('lays out the text of a second row with structures that stay', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let cond = 0, r2 = 0;
    doc.edit('Draw', () => {
      chain(doc, 100, 100);
      arrow(doc, { x: 100 + 2 * L, y: 100 }, { x: 100 + 5 * L, y: 100 });
      chain(doc, 100 + 6 * L, 100);
      r2 = arrow(doc, { x: 100, y: 100 + 4 * L }, { x: 100 + 5 * L, y: 100 + 4 * L });
      cond = text(doc, 'heat', 100, 100 + 4 * L - 6);
      chain(doc, 100 + 6 * L, 100 + 4 * L);
    });
    const m = plainMeasure(doc), before = places(doc);
    const plan = planCleanUp(doc, m, undefined, undefined, { fixStructures: true });
    expect(plan?.arrows.has(r2)).toBe(true);
    applySchemePlan(doc, m, plan!);
    const r = doc.arrows.get(r2)!;
    // (centered on the arrow's line, which ends where its head begins)
    expect(Math.abs(midOf(boxOf(doc, cond)).x - (r.tail.x + r.head.x) / 2)).toBeLessThan(L / 2);
    expect(r.tail.y).toBeCloseTo(100 + 4 * L, 0);
    expect(places(doc)).toBe(before);
  });
  it('keeps a second row under a first that is an arrow with a product only', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let r1 = 0, r2 = 0;
    doc.edit('Draw', () => {
      r1 = arrow(doc, { x: 100, y: 100 }, { x: 100 + 3 * L, y: 100 });
      chain(doc, 100 + 4 * L, 100);
      r2 = arrow(doc, { x: 100, y: 100 + 4 * L }, { x: 100 + 2.5 * L, y: 100 + 4 * L });
      chain(doc, 100 + 3.5 * L, 100 + 4 * L + 4);
    });
    const m = plainMeasure(doc), plan = planCleanUp(doc, m, [r2]);
    if (plan) applySchemePlan(doc, m, plan);
    expect(doc.arrows.get(r2)!.tail.y - doc.arrows.get(r1)!.tail.y).toBeGreaterThan(3 * L);
  });
});

describe('Erasing ▸ what names the things erased', () => {
  it('keeps both pieces of a structure a step names twice when the two atoms between them are erased', () => {
    const doc = new Doc();
    let a: number[] = [], r = 0;
    doc.edit('Draw', () => {
      a = chain(doc, 0, 0, 8);
      r = arrow(doc, { x: 150, y: 0 }, { x: 200, y: 0 }, { step: { reactants: ['a' + a[2], 'a' + a[7]], products: [], above: [], below: [], plusses: [] } });
    });
    doc.edit('Erase', () => { doc.removeAtom(a[2]); doc.removeAtom(a[3]); });
    expect([...doc.arrows.get(r)!.step!.reactants].sort()).toEqual(['a' + a[0], 'a' + a[7]].sort());
  });
});

describe('Lock Structures ▸ Smart Schemes', () => {
  it('leaves a drawn reagent where it is when a species is retyped', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let cap = 0, reagent: number[] = [];
    doc.edit('Draw', () => {
      cap = text(doc, 'ArBr', 100 - 1.5 * L, 104);
      const b = text(doc, 'ArPh', 100 + 10 * L, 104);
      reagent = chain(doc, 100 + 5 * L, 100 - 1.2 * L);
      const r = arrow(doc, { x: 100 + L, y: 100 }, { x: 100 + 9 * L, y: 100 }, { step: { reactants: ['c' + cap], products: ['c' + b], above: ['a' + reagent[0]], below: [], plusses: [] } });
      const id = makeSmart(doc, plainMeasure(doc), picked({ atoms: reagent, captions: [cap, b], arrows: [r] }), { layout: 'line' })!;
      // (moved by hand: not where laying the scheme out would put it)
      doc.updateCaption(b, { x: 100 + 12 * L, y: 90 });
      expect(readSmart(doc, plainMeasure(doc), id)!.links[0].above.some((it) => it.atoms.length)).toBe(true);
    });
    const ed = editor(doc), id = [...doc.shapes.values()].find((s) => s.smart)!.id, before = places(doc), tail = doc.arrows.values().next().value!.tail.x;
    ed.smartSlotText(id, 0, 'A much longer name');
    expect(doc.arrows.values().next().value!.tail.x).not.toBe(tail);
    expect(places(doc)).toBe(before);
  });
  it('puts new conditions beside the arrow whichever way it points', () => {
    // (as laying the scheme out puts them: above over the arrow, or on the right of an upright one, and below across from it)
    for (const [ux, uy, reversed] of [[0, 1], [0, -1], [1, 0], [-1, 0], [0, 1, true], [1, 0, true]] as [number, number, boolean?][]) {
      const doc = new Doc(), L = doc.style.bondLength, way = `${ux} ${uy} ${reversed}`;
      let r = 0;
      doc.edit('Draw', () => {
        const a = chain(doc, 300, 300), b = chain(doc, 300 + ux * 9 * L, 300 + uy * 8 * L), mx = 306;
        const p = { x: mx + ux * 2 * L, y: 300 + uy * 1.5 * L }, q = { x: mx + ux * 7 * L, y: 300 + uy * 6.5 * L };
        r = reversed ? arrow(doc, q, p, { headStyle: 'none', tailStyle: 'full' }) : arrow(doc, p, q);
        makeSmart(doc, plainMeasure(doc), picked({ atoms: [...a, ...b], arrows: [r] }), { layout: ux ? 'line' : 'down' });
      });
      const ed = editor(doc), id = [...doc.shapes.values()].find((s) => s.smart)!.id, before = places(doc);
      expect(ed.smartStepRuns(id, 0, 'above', [{ text: 'catalyst' }]), way).toBe(true);
      expect(ed.smartStepRuns(id, 0, 'below', [{ text: 'heat' }]), way).toBe(true);
      const at = midOf({ x1: doc.arrows.get(r)!.tail.x, y1: doc.arrows.get(r)!.tail.y, x2: doc.arrows.get(r)!.head.x, y2: doc.arrows.get(r)!.head.y });
      const [above, below] = [...doc.captions.values()].map((c) => ed.fullMeasure().captionBox(c));
      if (ux) { expect(above.y2, way).toBeLessThan(at.y); expect(below.y1, way).toBeGreaterThan(at.y); }
      else { expect(above.x1, way).toBeGreaterThan(at.x); expect(below.x2, way).toBeLessThan(at.x); }
      expect(places(doc), way).toBe(before);
    }
  });
  it('takes the small arrow of a cycle step with its conditions', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    let id = 0;
    doc.edit('cycle', () => {
      const made = buildCycle(doc, m, CYCLE_PRESETS.find((p) => p.id === 'suzuki')!.spec, { names: 'short', reagentArrows: true }, { x: 300, y: 300 });
      id = makeSmart(doc, m, picked({ captions: made.captions, arrows: made.arrows }), { layout: 'cycle', reagentArrows: true })!;
    });
    const read = readSmart(doc, m, id)!;
    const k = read.links.findIndex((l) => l.above.length === 1 && l.below.length === 1);
    expect(k).toBeGreaterThanOrEqual(0);
    const step = read.links[k].arrow.id, small = () => [...doc.arrows.values()].filter((x) => x.reagentFor === step);
    expect(small()).toHaveLength(2);
    // (a structure in the scheme, so the lock holds it)
    doc.edit('Structure', () => { const at = chain(doc, 600, 600); const s = doc.shapes.get(id)!; doc.updateShape(id, { frame: { ...s.frame!, atoms: [...s.frame!.atoms, at[0]] } }); });
    const ed = editor(doc);
    expect(ed.smartStepRuns(id, k, 'above', [])).toBe(true);
    expect(small()).toHaveLength(1);
    // (the one that goes out stays, with its head away from the step's arrow)
    expect(small()[0].headStyle).toBe('full');
    expect(doc.shapes.get(id)!.frame!.arrows.every((x) => doc.arrows.has(x))).toBe(true);
  });
  it('holds a scheme made from its arrow alone when the arrow joins structures', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let id = 0;
    doc.edit('Draw', () => {
      chain(doc, 100, 100);
      const r = arrow(doc, { x: 100 + 2 * L, y: 100 }, { x: 100 + 5 * L, y: 100 });
      chain(doc, 100 + 6 * L, 100);
      id = makeSmart(doc, plainMeasure(doc), picked({ arrows: [r] }), { layout: 'line' })!;
      const s = doc.shapes.get(id)!;
      doc.updateShape(id, { frame: { ...s.frame!, atoms: [] } });
    });
    expect(doc.shapes.get(id)!.frame!.atoms).toEqual([]);
    expect(editor(doc).smartHoldsStructures(id)).toBe(true);
  });
});

describe('Lock Structures ▸ Clean Up Reaction', () => {
  it('tidies a reaction of text with a cycle of structures elsewhere', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    let cond = 0;
    doc.edit('Draw', () => {
      text(doc, 'A', 100, 104);
      arrow(doc, { x: 100 + L, y: 100 }, { x: 100 + 8 * L, y: 100 });
      cond = text(doc, 'heat', 100 + 2 * L, 90);
      text(doc, 'B', 100 + 9 * L, 104);
      const p = chain(doc, 100, 500), q = chain(doc, 200, 500);
      arrow(doc, { x: 125, y: 495 }, { x: 195, y: 495 }, { sweep: 1.2, step: { reactants: ['a' + p[0]], products: ['a' + q[0]], above: [], below: [], plusses: [] } });
    });
    const ed = editor(doc), before = places(doc), at = doc.captions.get(cond)!.x;
    expect(ed.reactionHoldsStructures()).toBe(false);
    expect(ed.cleanUpReaction()).not.toBe(false);
    expect(doc.captions.get(cond)!.x).not.toBe(at);
    expect(places(doc)).toBe(before);
  });
  it('holds a structure over a resonance arrow', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    doc.edit('Draw', () => {
      text(doc, 'A', 100, 104);
      arrow(doc, { x: 100 + L, y: 100 }, { x: 100 + 8 * L, y: 100 }, { tailStyle: 'full' });
      chain(doc, 100 + 4 * L, 100 - 1.1 * L);
      text(doc, 'B', 100 + 9 * L, 104);
    });
    expect(schemeItems(doc, plainMeasure(doc)).some((it) => it.atoms.length)).toBe(true);
    const ed = editor(doc), before = places(doc);
    expect(ed.reactionHoldsStructures()).toBe(true);
    ed.cleanUpReaction();
    expect(places(doc)).toBe(before);
  });
});
