// @vitest-environment jsdom
//
// Repeat brackets that stay with their structure when it is copied, cut, deleted, laid out again or put in
// a diagram, from the second review of the Canvas review fixes. Checked by the formula and SMILES the app reads back.
//
// CH3-[CH2]4-CH3 is hexane: C6H14, SMILES CCCCCC (PubChem CID 8058). Without its brackets, or with the CH2
// out of them, the drawing reads as propane, C3H8.

import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { Doc, type Contents, type Shape } from '../src/model';
import { bracketsAround } from '../src/objects';
import { plainMeasure } from '../src/chem/reaction';
import { repeatGroups } from '../src/chem/polymer';
import { structures } from '../src/cli/ops';
import { applyStyle } from '../src/drawing-styles';
import { ACS_1996 } from '../src/style';
import { copiedDrawing } from '../src/io/clipboard';
import { applySchemePlan } from '../src/chem/scheme-layout';
import { holderToSlotText, makeSmart, readSmart, setStepStructure, stepHolderToText } from '../src/chem/smart-scheme';
import { applyDiagramStructures, newDiagram, putDiagram, readDiagramStructures, refitDiagrams, refitDiagramStructures, renderDiagramDoc } from '../src/design/diagrams';
import { ENERGY_DEFAULTS, plotFromBox, putEnergy, type EnergyData } from '../src/design/energy';
import { shapeBox } from '../src/objects';
import { POINTS } from '../src/editor/arrange';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';

const L = 14.4;
interface Drawn { atoms: number[]; brackets: number[] }

/** CH3-[CH2]n-CH3 drawn flat, its CH3 at (x, y), brackets round the CH2. Call inside an edit. */
function chain(doc: Doc, x: number, y: number, label = '4', o: Partial<Shape> = {}): Drawn {
  const a = [0, 1, 2].map((i) => doc.addAtom(x + i * L, y, 6).id);
  doc.addBond(a[0], a[1], 1); doc.addBond(a[1], a[2], 1);
  const [l, r] = bracketsAround({ x1: x + L - 5, y1: y - 6, x2: x + L + 5, y2: y + 6 }, 'square');
  return { atoms: a, brackets: [doc.addShape({ ...l, ...o }).id, doc.addShape({ ...r, repeat: label, ...o }).id] };
}
const read = async (doc: Doc) => (await structures(doc)).map((s) => `${s.formula} ${s.smiles}`);
const readContents = (c: Contents | null) => { const d = new Doc(); d.restoreContents(c!); return read(d); };
// (PubChem CID 8058)
const HEXANE = 'C6H14 CCCCCC';
const all = (doc: Doc) => JSON.stringify([[...doc.atoms.values()], [...doc.bonds.values()], [...doc.shapes.values()].map((s) => [s.id, s.x1, s.y1, s.x2, s.y2])]);
const none = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), shapes: new Set<number>(), arrows: new Set<number>() });
/** Where the brackets sit from the atom they enclose. */
const offsets = (doc: Doc, d: Drawn) => d.brackets.map((id) => { const s = doc.shapes.get(id)!, a = doc.atoms.get(d.atoms[1])!; return [s.x1 - a.x, s.y1 - a.y, s.x2 - a.x, s.y2 - a.y].map((v) => Math.round(v * 100) / 100 + 0); });

let proto: { getContext: () => unknown };
beforeAll(() => { proto = HTMLCanvasElement.prototype as never; });
function editor(): { doc: Doc; ed: any } {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  const was = proto.getContext;
  proto.getContext = () => ctx;
  window.requestAnimationFrame = () => 0;
  const doc = new Doc();
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  onTestFinished(() => { proto.getContext = was; host.remove(); });
  const ed = new Editor(doc, new Renderer(scene, overlay), host) as any;
  Object.assign(ed, { measure: () => plainMeasure(doc), fullMeasure: () => plainMeasure(doc) });
  return { doc, ed };
}
function one(o: Partial<Shape> = {}, label = '4') {
  const { doc, ed } = editor();
  let d!: Drawn;
  doc.edit('build', () => { d = chain(doc, 100, 100, label, o); });
  ed.sel.atoms = new Set(d.atoms);
  return { doc, ed, d };
}

describe('a structure picked by its atoms', () => {
  it.each([['', {}], [', its brackets locked', { locked: true }]])('is copied with its repeat brackets%s', async (_n, o) => {
    const { doc, ed } = one(o);
    expect(await read(copiedDrawing(doc, ed.sel))).toEqual([HEXANE]);
  });
  it('is copied without the brackets when an atom bonded to their group is not, as before', () => {
    const { doc, ed, d } = one();
    ed.sel.atoms = new Set(d.atoms.slice(0, 2));
    expect(copiedDrawing(doc, ed.sel).shapes.size).toBe(0);
  });
  it('picked by its bonds, is copied, cut and deleted with them', async () => {
    const { doc, ed, d } = one();
    ed.sel = { ...none(), bonds: new Set(doc.bonds.keys()) };
    expect(await read(copiedDrawing(doc, ed.sel))).toEqual([HEXANE]);
    expect([...ed.cutTargets().took.shapes].sort()).toEqual([...d.brackets].sort());
    ed.deleteSelection();
    expect(doc.atoms.size + doc.shapes.size).toBe(0);
  });
  it.each([['', {}], [', locked ones too', { locked: true }]])('is cut and deleted with its repeat brackets%s, in one step of Undo', (_n, o) => {
    const { doc, ed, d } = one(o);
    const was = all(doc);
    const { took } = ed.cutTargets();
    expect([...took.shapes].sort()).toEqual([...d.brackets].sort());
    ed.deleteSelection();
    expect(doc.atoms.size + doc.shapes.size).toBe(0);
    doc.undo();
    expect(all(doc)).toBe(was);
    ed.selectWithNotes(took, null);
    ed.deleteSelection({ asIs: true, whole: true });
    expect(doc.atoms.size + doc.shapes.size).toBe(0);
  });
  it('leaves the brackets when only part of the group is deleted, or cut', () => {
    const { doc, ed, d } = one();
    ed.sel.atoms = new Set([d.atoms[0]]);
    expect(ed.cutTargets().took.shapes.size).toBe(0);
    ed.deleteSelection();
    expect(doc.shapes.size).toBe(2);
  });
  it('gives its brackets to the Draw window (Use Selected)', async () => {
    const { doc, d } = one();
    const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
    const at = main.indexOf('function selectionContents(');
    const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 2), { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    // (the counterions grouped with a charged structure go with it: none here, #2590)
    const names = ['doc', 'copiedDrawing', 'docActive', 'sheetActive', 'chosenStructures', 'chemistryFrom', 'chemistryLeft', 'chargedWithRepeats', 'groupedIonFragments', 'repeatGroups', 'groupedIons', 'editor'];
    const deps = [doc, copiedDrawing, () => false, () => false, () => [new Set(d.atoms)], () => doc, (_: unknown, x: Set<number>[]) => x, () => false, () => [], () => [], () => [], { measure: () => null }];
    const f = new Function(...names, `${js}; return selectionContents;`)(...deps);
    expect(await readContents(f())).toEqual([HEXANE]);
  });
});

describe('locked repeat brackets', () => {
  it('go with the structure when it is moved, turned over or resized', async () => {
    for (const run of [(ed: any) => ed.nudge(9, 4), (ed: any) => ed.flip('h'), (ed: any) => ed.scaleSelection(1.6)]) {
      const { doc, ed } = one({ locked: true });
      const x = [...doc.shapes.values()].map((s) => s.x1);
      run(ed);
      expect([...doc.shapes.values()].map((s) => s.x1)).not.toEqual(x);
      expect(await read(doc)).toEqual([HEXANE]);
    }
  });
});

describe('Clean Up Structure on a structure with a repeat group', () => {
  /** A chain bent out of shape and its brackets round its middle atoms, `turn` degrees round. */
  function bent(points: [number, number][], box: [number, number, number, number], label: string, turn = 0) {
    const { doc, ed } = editor();
    let atoms: number[] = [];
    const t = (turn * Math.PI) / 180, at = (x: number, y: number) => ({ x: 200 + x * Math.cos(t) - y * Math.sin(t), y: 200 + x * Math.sin(t) + y * Math.cos(t) });
    doc.edit('build', () => {
      atoms = points.map(([x, y]) => { const p = at(x, y); return doc.addAtom(p.x, p.y, 6).id; });
      for (let i = 1; i < atoms.length; i++) doc.addBond(atoms[i - 1], atoms[i], 1);
      const [l, r] = bracketsAround({ x1: box[0], y1: box[1], x2: box[2], y2: box[3] }, 'square');
      const put = (s: Omit<Shape, 'id'>): Omit<Shape, 'id'> => { const p = at(s.x1, s.y1), q = at(s.x2, s.y2); return { ...s, x1: p.x, y1: p.y, x2: q.x, y2: q.y }; };
      doc.addShape(put(l));
      doc.addShape(put({ ...r, repeat: label }));
    });
    ed.sel.atoms = new Set(atoms);
    return { doc, ed, atoms };
  }
  const messy: [number, number][] = [[0, 0], [60, 4], [66, 70]];
  it.each([0, 40, 90, 200])('keeps the compound, drawn turned %i degrees, at every layout it steps through, each one step of Undo', async (turn) => {
    const { doc, ed, atoms } = bent(messy, [52, -4, 74, 12], '4', turn);
    expect(await read(doc)).toEqual([HEXANE]);
    const was = all(doc);
    const first = ed.cleanUp();
    expect(first.of).toBeGreaterThan(1);
    expect(all(doc)).not.toBe(was);
    for (let i = 0; i < first.of; i++) {
      expect(await read(doc)).toEqual([HEXANE]);
      expect(repeatGroups(doc)[0].inner).toEqual([atoms[1]]);
      const now = all(doc);
      if (i === 0) { doc.undo(); expect(all(doc)).toBe(was); doc.redo(); expect(all(doc)).toBe(now); }
      ed.cleanUp();
    }
  });
  it('keeps two atoms inside: CH3-[CH2CH2]3-CH3 is octane, C8H18 (PubChem CID 356)', async () => {
    const { doc, ed, atoms } = bent([[0, 0], [70, 9], [74, -28], [94, 1]], [60, -36, 84, 15], '3');
    expect(await read(doc)).toEqual(['C8H18 CCCCCCCC']);
    expect(ed.cleanUp()).toBeTruthy();
    expect(await read(doc)).toEqual(['C8H18 CCCCCCCC']);
    expect(repeatGroups(doc)[0].inner).toEqual([atoms[1], atoms[2]]);
  });
  it('keeps a group inside another round the same atoms: CH3-[CH2-[CH2]2]2-CH3 is octane', async () => {
    const { doc, ed, atoms } = bent([[0, 0], [66, 5], [84, -4], [102, 3]], [56, -20, 96, 20], '2');
    doc.edit('inner', () => {
      const [l, r] = bracketsAround({ x1: 200 + 76, y1: 200 - 12, x2: 200 + 91, y2: 200 + 6 }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: '2' });
    });
    // (a formula only: no SMILES is given for a group inside another)
    const formula = async () => (await structures(doc)).map((s) => s.formula);
    expect(await formula()).toEqual(['C8H18']);
    expect(ed.cleanUp()).toBeTruthy();
    expect(await formula()).toEqual(['C8H18']);
    expect(repeatGroups(doc).map((g) => g.inner).sort((a, b) => b.length - a.length)).toEqual([[atoms[1], atoms[2]], [atoms[2]]]);
  });
});

describe('a new layout no place of the brackets fits', () => {
  it('is left out, so the structure stays as drawn, and the rest are laid out', async () => {
    const { relaidWithBrackets } = await import(/* @vite-ignore */ `../src/chem/${'bracket-refit'}.ts`);
    const doc = new Doc();
    let a: number[] = [], b!: Drawn;
    doc.edit('build', () => {
      a = [0, 1, 2, 3].map((i) => doc.addAtom(i * L, 0, 6).id);
      for (let i = 0; i < 3; i++) doc.addBond(a[i], a[i + 1], 1);
      const [l, r] = bracketsAround({ x1: 7, y1: -9, x2: 36, y2: 9 }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: '3' });
      b = chain(doc, 0, 90);
    });
    const was = all(doc);
    // (an end atom put just between the two bracketed ones: no straight pair can leave it out)
    const crossed = { atoms: [[a[0], { x: 0, y: 0 }], [a[1], { x: -10, y: 0 }], [a[2], { x: 10, y: 0 }], [a[3], { x: 24, y: 0 }]], bonds: [] };
    const moved = { atoms: b.atoms.map((id, i) => [id, { x: 300, y: 90 + i * L }]), bonds: [] };
    const got = relaidWithBrackets(doc, [crossed, moved]);
    expect(got.left).toBe(1);
    expect(got.layouts).toEqual([moved]);
    expect([...got.brackets.keys()].sort()).toEqual([...b.brackets].sort());
    expect(relaidWithBrackets(doc, [crossed])).toMatchObject({ left: 1, layouts: [] });
    expect(all(doc)).toBe(was);
  });
});

describe('a pair of brackets round two structures', () => {
  /** Two separate atoms in one pair of brackets, and two chains: pure geometry. */
  function pair() {
    const { doc, ed } = editor();
    let a = 0, b = 0, c!: Drawn, e!: Drawn, brackets: number[] = [];
    doc.edit('build', () => {
      a = doc.addAtom(100, 100, 11).id; b = doc.addAtom(122, 109, 17).id;
      const [l, r] = bracketsAround({ x1: 90, y1: 88, x2: 132, y2: 122 }, 'square');
      brackets = [doc.addShape(l).id, doc.addShape({ ...r, repeat: 'n' }).id];
      c = chain(doc, 220, 160); e = chain(doc, 330, 290);
    });
    ed.sel.atoms = new Set([a, b, ...c.atoms, ...e.atoms]);
    const held = () => repeatGroups(doc).find((g) => g.text === 'n')?.inner.length;
    expect(held()).toBe(2);
    return { doc, ed, held, a, b, brackets };
  }
  it.each<[string, (ed: any) => void]>([
    ['Align Top', (ed) => ed.align('top')], ['Align Bottom', (ed) => ed.align('bottom')],
    ['Distribute Vertically', (ed) => ed.distribute('v')],
  ])('%s moves them as one with it', (_n, run) => {
    const { doc, ed, held, a, b } = pair();
    const was = all(doc), d = () => doc.atoms.get(b)!.y - doc.atoms.get(a)!.y;
    run(ed);
    expect(all(doc)).not.toBe(was);
    expect(held()).toBe(2);
    expect(d()).toBeCloseTo(9, 6);
    doc.undo();
    expect(all(doc)).toBe(was);
  });
  it('changing the drawing style with the drawing scaled resizes them as one with it', () => {
    const doc = new Doc();
    doc.edit('build', () => {
      const p = [0, 1].map((i) => doc.addAtom(100 + i * L, 100, 6).id), q = [0, 1].map((i) => doc.addAtom(100 + i * L, 130, 6).id);
      doc.addBond(p[0], p[1], 1); doc.addBond(q[0], q[1], 1);
      const [l, r] = bracketsAround({ x1: 90, y1: 90, x2: 124, y2: 140 }, 'square');
      doc.addShape(l); doc.addShape({ ...r, repeat: 'n' });
    });
    expect(repeatGroups(doc)[0].inner).toHaveLength(4);
    doc.edit('Style', () => applyStyle(doc, { ...ACS_1996, bondLength: doc.style.bondLength * 3 }, 'restyle'));
    expect(repeatGroups(doc)[0].inner).toHaveLength(4);
    const [l, r] = [...doc.shapes.values()];
    expect(r.x1 - l.x1).toBeCloseTo(34 * 3, 0);
  });
});

describe('the arrow keys taking one repeat group past another', () => {
  it.each([[false], [true]])('move the same brackets at every press, and none of the other group\'s (its brackets picked too: %s)', async (picked) => {
    const { doc, ed } = editor();
    let a!: Drawn, b!: Drawn;
    doc.edit('build', () => { a = chain(doc, 100, 100); b = chain(doc, 170, 102, '6'); });
    ed.sel.atoms = new Set(a.atoms);
    if (picked) ed.sel.shapes = new Set(a.brackets);
    const at = offsets(doc, a), other = offsets(doc, b), was = await read(doc);
    for (let i = 0; i < 48; i++) {
      ed.nudge(3, 0);
      expect(offsets(doc, a)).toEqual(at);
      expect(offsets(doc, b)).toEqual(other);
    }
    expect((await read(doc)).sort()).toEqual([...was].sort());
    // (and back after an Undo half way)
    for (let i = 0; i < 24; i++) doc.undo();
    for (let i = 0; i < 24; i++) ed.nudge(3, 0);
    expect(offsets(doc, a)).toEqual(at);
    expect(offsets(doc, b)).toEqual(other);
  });
});

const look = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
describe('a Smart Scheme species with a repeat group', () => {
  /** Three hexanes in a line, and one over the first arrow. */
  function smart() {
    const { doc, ed } = editor();
    const m = plainMeasure(doc), s = none();
    let id = 0, ds: Drawn[] = [], r!: Drawn;
    doc.edit('make', () => {
      ds = [0, 140, 280].map((x) => chain(doc, x, 0));
      r = chain(doc, 72, -26);
      for (const d of ds) for (const a of d.atoms) s.atoms.add(a);
      for (let i = 0; i < 2; i++) s.arrows.add(doc.addArrow({ ...look, tail: { x: i * 140 + 50, y: 0 }, head: { x: i * 140 + 120, y: 0 }, step: { reactants: ['a' + ds[i].atoms[0]], products: ['a' + ds[i + 1].atoms[0]], above: i ? [] : ['a' + r.atoms[0]], below: [], manual: true } }).id);
      for (const a of r.atoms) s.atoms.add(a);
      id = makeSmart(doc, m, s)!;
    });
    expect(readSmart(doc, m, id)!.slots).toHaveLength(3);
    expect(readSmart(doc, m, id)!.links[0].above).toHaveLength(1);
    return { doc, ed, m, id, ds, r };
  }
  it('is given to the Draw window with its brackets, as is a step\'s structure', async () => {
    const { ed, id } = smart();
    expect(await readContents(ed.smartSlotContents(id, 0))).toEqual([HEXANE]);
    expect(await readContents(ed.smartStepContents(id, 0, 'above'))).toEqual([HEXANE]);
  });
  const gone = (doc: Doc, d: Drawn) => expect(d.brackets.filter((b) => doc.shapes.has(b))).toEqual([]);
  it('takes its brackets with it when it is made text, or its species or step structure is replaced', async () => {
    { const { doc, m, id, ds } = smart(); doc.edit('t', () => { holderToSlotText(doc, m, id, 1); }); gone(doc, ds[1]); }
    { const { doc, m, id, r } = smart(); doc.edit('t', () => { expect(stepHolderToText(doc, m, id, 0, 'above')).toBe(true); }); gone(doc, r); }
    {
      const { doc, m, id, r } = smart();
      doc.edit('t', () => { const a = doc.addAtom(60, -80, 8).id; expect(setStepStructure(doc, m, id, 0, 'above', [a])).toBe(true); });
      gone(doc, r);
    }
  });
  it('drawn again in the Draw window, has the new brackets round the new structure and none of the old', async () => {
    const { doc, ed, id, ds } = smart();
    const next = new Doc();
    next.edit('d', () => { chain(next, 0, 0, '6'); });
    expect(ed.smartPutSlotStructure(id, 1, next)).toBe(true);
    gone(doc, ds[1]);
    // (CH3-[CH2]6-CH3 is octane, PubChem CID 356)
    expect((await read(doc)).sort()).toEqual([HEXANE, HEXANE, HEXANE, 'C8H18 CCCCCCCC']);
  });
});

describe('a structure with a repeat group in a diagram item', () => {
  const contents = (label = '4', x = 0): Contents => { const d = new Doc(); d.edit('d', () => { chain(d, x, 0, label); }); return d.contents(); };
  // (the drawing's own reading leaves out what a diagram holds: the structures are read on their own)
  const held = async (doc: Doc, id: number) => { const out: Record<string, string[]> = {}; for (const [k, c] of Object.entries(readDiagramStructures(doc, id))) out[k] = await readContents(c); return out; };
  it('keeps its brackets when it is put in, read back, kept, moved and replaced', async () => {
    const doc = new Doc();
    let id = 0;
    doc.edit('d', () => { id = putDiagram(doc, POINTS, newDiagram('process', 'Start\nMiddle\nEnd'), { x: 50, y: 40 }); });
    doc.beforeCommit = (b) => { refitDiagrams(doc, b, POINTS); refitDiagramStructures(doc, b, POINTS); };
    // (both drawn at the same place, as the Draw window gives them)
    applyDiagramStructures(doc, id, { 1: contents(), 3: contents('6') });
    const want = { 1: [HEXANE], 3: ['C8H18 CCCCCCCC'] };
    expect(await held(doc, id)).toEqual(want);
    expect(doc.shapes.size).toBeGreaterThan(4);
    // the same structures given back are kept, not drawn again
    const atoms = [...doc.atoms.keys()], brackets = () => [...doc.shapes.values()].filter((s) => s.kind === 'bracket').map((s) => s.id);
    const was = brackets();
    expect(was).toHaveLength(4);
    applyDiagramStructures(doc, id, readDiagramStructures(doc, id));
    expect([...doc.atoms.keys()]).toEqual(atoms);
    expect(brackets()).toEqual(was);
    expect(await held(doc, id)).toEqual(want);
    // a count changed in the window is a change, and the old brackets go
    const next = readDiagramStructures(doc, id);
    for (const s of next[1].shapes) if (s.repeat) s.repeat = '6';
    applyDiagramStructures(doc, id, next);
    expect(await held(doc, id)).toEqual({ 1: ['C8H18 CCCCCCCC'], 3: ['C8H18 CCCCCCCC'] });
    expect(brackets()).toHaveLength(4);
    // taken out, it takes its brackets
    applyDiagramStructures(doc, id, { 3: next[3] });
    expect(brackets()).toHaveLength(2);
    expect(await held(doc, id)).toEqual({ 3: ['C8H18 CCCCCCCC'] });
  });
  it('is drawn with its brackets in the window\'s preview', async () => {
    const d = renderDiagramDoc(newDiagram('process', 'Start\nMiddle\nEnd'), { 1: contents(), 2: contents('6') });
    const id = [...d.shapes.values()].find((s) => s.diagram)!.id;
    expect(await held(d, id)).toEqual({ 1: [HEXANE], 2: ['C8H18 CCCCCCCC'] });
  });
});

describe('a structure with a repeat group on an energy diagram', () => {
  function made(o: Partial<Shape> = {}) {
    const d = new Doc();
    d.edit('d', () => { chain(d, 0, 0, '4', o); });
    const data: EnergyData = { ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 260, h: 150, paths: [{ name: 'A', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 12, drawn: d.contents() }, { label: 'P', g: -5 }] }] };
    const doc = new Doc();
    let id = 0;
    doc.edit('Energy', () => { id = putEnergy(doc, POINTS, data, { x: 100, y: 100 }); });
    const again = (f: (e: EnergyData) => void = () => undefined) => doc.edit('Energy', () => {
      const s = doc.shapes.get(id)!, e = structuredClone(s.energy!);
      f(e);
      putEnergy(doc, POINTS, e, plotFromBox(shapeBox(s), s.energy!, doc.style.bondLength).at, id);
    });
    const brackets = () => [...doc.shapes.values()].filter((s) => s.kind === 'bracket');
    // (what a diagram holds isn't read as the drawing's own structure: copied on its own)
    const now = async () => read(copiedDrawing(doc, { ...none(), atoms: new Set(doc.atoms.keys()) }));
    const stored = () => readContents(doc.shapes.get(id)!.energy!.paths[0].points[1].drawn!);
    return { doc, id, again, brackets, now, stored };
  }
  it('is drawn with its brackets, once, each time the diagram is drawn again', async () => {
    const { doc, again, brackets, now, stored } = made();
    expect(await now()).toEqual([HEXANE]);
    again((e) => { e.paths[0].points[2].g = -7; });
    again((e) => { e.paths[0].points[1].g = 20; });
    expect(await now()).toEqual([HEXANE]);
    expect(await stored()).toEqual([HEXANE]);
    expect(brackets()).toHaveLength(2);
    expect(doc.atoms.size).toBe(3);
  });
  it('keeps a count changed on the diagram by hand, and brackets deleted there stay deleted', async () => {
    const { doc, again, brackets, now, stored } = made();
    doc.edit('Count', () => { doc.updateShape(brackets().find((s) => s.repeat)!.id, { repeat: '6' }); });
    again();
    expect(await now()).toEqual(['C8H18 CCCCCCCC']);
    expect(await stored()).toEqual(['C8H18 CCCCCCCC']);
    expect(brackets()).toHaveLength(2);
    doc.edit('Delete', () => { for (const s of brackets()) doc.removeShape(s.id); });
    again();
    expect(brackets()).toHaveLength(0);
    // (propane, PubChem CID 6334)
    expect(await stored()).toEqual(['C3H8 CCC']);
  });
  it('gets its brackets when a diagram from a version that left them out is drawn again', async () => {
    const { doc, id, again, brackets, now } = made();
    doc.edit('As it was', () => {
      const gone = new Set(brackets().map((s) => s.id));
      for (const b of gone) doc.removeShape(b);
      const f = doc.shapes.get(id)!.frame!;
      const { repeatsDrawn: _new, ...energy } = doc.shapes.get(id)!.energy! as EnergyData & { repeatsDrawn?: true };
      doc.updateShape(id, { energy, frame: { ...f, shapes: f.shapes.filter((s) => !gone.has(s)) } });
    });
    again();
    expect(await now()).toEqual([HEXANE]);
    expect(brackets()).toHaveLength(2);
  });
});

describe('moving many structures by a plan', () => {
  it('asks which atoms move together only for a structure in a repeat group', () => {
    const doc = new Doc();
    doc.edit('build', () => { for (let i = 0; i < 40; i++) { const a = doc.addAtom(i * 40, 0, 6).id; doc.addBond(a, doc.addAtom(i * 40 + L, 0, 6).id, 1); } });
    const shifts = new Map([...doc.fragments()].map((f, i) => ['a' + Math.min(...f), { x: 0, y: i + 1 }]));
    // (each pass over all the shifts reads every one of them: 1000 structures took over a second)
    let passes = 0;
    const own = shifts[Symbol.iterator].bind(shifts);
    (shifts as any)[Symbol.iterator] = () => { passes++; return own(); };
    applySchemePlan(doc, plainMeasure(doc), { shifts, arrows: new Map(), plusses: [] } as never);
    expect(passes).toBe(1);
    expect([...doc.atoms.values()].map((a) => a.y).slice(-1)[0]).toBe(40);
  });
});
