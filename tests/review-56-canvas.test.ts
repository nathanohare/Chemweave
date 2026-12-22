// @vitest-environment jsdom
//
// Structures moved with their repeat brackets, from the Opus/Sonnet 5.6 review of the Canvas editor,
// diagrams and schemes. A repeat group is the atoms its brackets enclose, so every command that moves a
// whole structure must take its brackets, or the compound changes. Checked by the formula and SMILES the
// app itself reads back, and by the brackets' place against the atoms.
//
// CH3-[CH2]4-CH3 is hexane: C6H14, SMILES CCCCCC (PubChem CID 8058). With the CH2 out of its brackets the
// drawing reads as propane, C3H8.

import { describe, expect, it, onTestFinished } from 'vitest';
import { Doc, type Entity, type Shape, type TableData } from '../src/model';
import { bracketsAround } from '../src/objects';
import { plainMeasure } from '../src/chem/reaction';
import { repeatGroups } from '../src/chem/polymer';
import { savedMolfile } from '../src/chem/molfile';
import { structures } from '../src/cli/ops';
import { setSideText } from '../src/chem/arrow-text';
import { applyArrange, planArrange } from '../src/chem/scheme-arrange';
import { cleanUpCycle, makeSmart, readSmart, refitSmart, resizeSmart } from '../src/chem/smart-scheme';
import { applyStyle } from '../src/drawing-styles';
import { ACS_1996 } from '../src/style';
import { emptyTable, layoutTable } from '../src/table';
import { refitTableFigures } from '../src/editor/table-figs';
import { newDiagram, putDiagram, refitDiagrams, refitDiagramStructures } from '../src/design/diagrams';
import { POINTS } from '../src/editor/arrange';
import { arialWidth } from '../src/text-metrics';
import { Renderer } from '../src/render/renderer';
import { Editor } from '../src/editor/editor';
import { addMolfileRow, pastedRecords } from '../src/io/sd-paste';

const L = 14.4;
interface Drawn { atoms: number[]; brackets: number[] }

/** CH3-[CH2]n-CH3 drawn flat, its CH3 at (x, y), brackets round the CH2. Call inside an edit. */
function chain(doc: Doc, x: number, y: number, label = '4', o: Partial<Shape> = {}): Drawn {
  const a = [0, 1, 2].map((i) => doc.addAtom(x + i * L, y, 6).id);
  doc.addBond(a[0], a[1], 1); doc.addBond(a[1], a[2], 1);
  const [l, r] = bracketsAround({ x1: x + L - 5, y1: y - 6, x2: x + L + 5, y2: y + 6 }, 'square');
  return { atoms: a, brackets: [doc.addShape({ ...l, ...o }).id, doc.addShape({ ...r, repeat: label, ...o }).id] };
}
/** Where the brackets sit from the atom they enclose: unchanged when they moved with it. */
const offsets = (doc: Doc, d: Drawn) => d.brackets.map((id) => { const s = doc.shapes.get(id)!, a = doc.atoms.get(d.atoms[1])!; return [s.x1 - a.x, s.y1 - a.y, s.x2 - a.x, s.y2 - a.y].map((v) => Math.round(v * 100) / 100 + 0); });
const read = async (doc: Doc) => (await structures(doc)).map((s) => `${s.formula} ${s.smiles}`);
// (PubChem CID 8058)
const HEXANE = 'C6H14 CCCCCC';
const places = (doc: Doc) => JSON.stringify([[...doc.atoms.values()].map((a) => [a.id, a.x, a.y]), [...doc.shapes.values()].map((s) => [s.id, s.x1, s.y1, s.x2, s.y2]), [...doc.arrows.values()].map((r) => [r.tail, r.head])]);

/** Runs a command: the structures move, their brackets with them, the compounds stay, and one Undo puts everything back. */
async function keeps(doc: Doc, ds: Drawn[], run: () => void, o: { turned?: boolean } = {}): Promise<void> {
  const was = await read(doc), before = places(doc), at = ds.map((d) => offsets(doc, d));
  const from = ds.map((d) => { const a = doc.atoms.get(d.atoms[0])!; return { x: a.x, y: a.y }; });
  expect(was.filter((s) => s === HEXANE)).toHaveLength(ds.length);
  run();
  expect(ds.some((d, i) => { const a = doc.atoms.get(d.atoms[0])!; return Math.hypot(a.x - from[i].x, a.y - from[i].y) > 1; })).toBe(true);
  if (!o.turned) expect(ds.map((d) => offsets(doc, d))).toEqual(at);
  expect((await read(doc)).sort()).toEqual([...was].sort());
  doc.undo();
  expect(places(doc)).toBe(before);
}

const look = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;
const none = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), shapes: new Set<number>(), arrows: new Set<number>() });

/** A small scheme: ethane, an arrow, hexane drawn with its repeat group. */
function step(label?: string) {
  const doc = new Doc();
  let arrow = 0, d!: Drawn, eth = 0;
  doc.edit('build', () => {
    eth = doc.addAtom(0, 0, 6).id;
    doc.addBond(eth, doc.addAtom(L, 0, 6).id, 1);
    d = chain(doc, 100, 0, label);
    arrow = doc.addArrow({ ...look, tail: { x: 30, y: 0 }, head: { x: 85, y: 0 } }).id;
  });
  return { doc, m: plainMeasure(doc), arrow, d, eth };
}

function editor(): { doc: Doc; ed: any } {
  const noop = () => undefined;
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => new DOMMatrix()
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : noop),
    set: () => true,
  });
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: () => unknown };
  const was = proto.getContext;
  proto.getContext = () => ctx;
  window.requestAnimationFrame = () => 0;
  const doc = new Doc();
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, overlay);
  document.body.append(host);
  onTestFinished(() => { proto.getContext = was; host.remove(); });
  return { doc, ed: new Editor(doc, new Renderer(scene, overlay), host) };
}

describe('text typed on a reaction arrow (V01-02)', () => {
  it('moves the product with its repeat brackets', async () => {
    const { doc, m, arrow, d } = step();
    await keeps(doc, [d], () => doc.edit('Text', () => {
      setSideText(doc, m, doc.arrows.get(arrow)!, 'above', 'a long line of reagents and conditions');
    }));
  });
});

describe('Arrange Scheme and Smart Schemes (V01-15)', () => {
  it.each(['down', 'line', 'rows', 'cycle'])('Arrange Scheme (%s) moves each structure with its repeat brackets', async (kind) => {
    const doc = new Doc(), m = plainMeasure(doc);
    let ds: Drawn[] = [];
    doc.edit('build', () => {
      ds = [0, 1, 2].map((i) => chain(doc, i * 130, i * 21));
      for (let i = 0; i < 2; i++) doc.addArrow({ ...look, tail: { x: i * 130 + 45, y: i * 21 + 5 }, head: { x: i * 130 + 115, y: i * 21 + 15 } });
    });
    await keeps(doc, ds, () => { applyArrange(doc, m, planArrange(doc, m, none(), { kind } as never)!); });
  });

  /** Hexanes joined by steps in a Smart Scheme: three in a line, or five in a loop. */
  function smart(loop: boolean) {
    const doc = new Doc(), m = plainMeasure(doc), s = none();
    let id = 0, ds: Drawn[] = [];
    doc.edit('make', () => {
      const at = loop ? [[150, 0], [293, 104], [238, 271], [62, 271], [7, 104]] : [[0, 0], [130, 0], [260, 0]];
      ds = at.map(([x, y]) => chain(doc, x, y));
      for (const d of ds) for (const a of d.atoms) s.atoms.add(a);
      for (let i = 0; i < (loop ? 5 : 2); i++) {
        const a = at[i], b = at[(i + 1) % at.length], p = (t: number) => ({ x: a[0] + L + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t });
        s.arrows.add(doc.addArrow({ ...look, tail: p(0.35), head: p(0.65), step: { reactants: ['a' + ds[i].atoms[0]], products: ['a' + ds[(i + 1) % at.length].atoms[0]], above: [], below: [], manual: true } }).id);
      }
      id = makeSmart(doc, m, s, loop ? { layout: 'cycle' } : undefined)!;
    });
    return { doc, m, id, ds };
  }
  it('Clean Up on a cycle puts each species back on the loop with its repeat brackets', async () => {
    const { doc, m, id, ds } = smart(true);
    doc.edit('Pull one off', () => {
      doc.moveAtoms(ds[1].atoms, 40, -30);
      for (const b of ds[1].brackets) { const s = doc.shapes.get(b)!; doc.updateShape(b, { x1: s.x1 + 40, x2: s.x2 + 40, y1: s.y1 - 30, y2: s.y2 - 30 }); }
    });
    await keeps(doc, ds, () => doc.edit('Clean Up', () => { expect(cleanUpCycle(doc, m, id)).toBe(true); }));
  });
  it('a reagent structure moves with its arrow and its repeat brackets when a species is dragged', async () => {
    const { doc, m, id, ds } = smart(false);
    let r!: Drawn;
    doc.edit('Reagent', () => {
      r = chain(doc, 75, -30);
      const l = readSmart(doc, m, id)!.links[0].arrow;
      doc.updateArrow(l.id, { step: { ...l.step!, above: ['a' + r.atoms[0]] } });
      const f = doc.shapes.get(id)!;
      doc.updateShape(id, { frame: { ...f.frame!, atoms: [...f.frame!.atoms, ...r.atoms] } });
    });
    expect(readSmart(doc, m, id)!.links[0].above).toHaveLength(1);
    doc.beforeCommit = (before) => refitSmart(doc, before, m);
    // (the first species dragged down and left, its brackets with it: the step's arrow and what is on it follow)
    await keeps(doc, [r, ...ds], () => doc.edit('Drag', () => {
      doc.moveAtoms(ds[0].atoms, -60, 40);
      for (const b of ds[0].brackets) { const s = doc.shapes.get(b)!; doc.updateShape(b, { x1: s.x1 - 60, x2: s.x2 - 60, y1: s.y1 + 40, y2: s.y2 + 40 }); }
    }));
  });
  it('a Smart Scheme resized keeps each repeat group', async () => {
    const { doc, m, id, ds } = smart(false);
    const s = doc.shapes.get(id)!;
    await keeps(doc, ds, () => doc.edit('Resize', () => { resizeSmart(doc, m, id, (s.x2 - s.x1) * 1.6, (s.y2 - s.y1) * 1.6); }), { turned: true });
  });
});

describe('other commands that move whole structures', () => {
  function two() {
    const { doc, ed } = editor();
    let a!: Drawn, b!: Drawn, c!: Drawn;
    doc.edit('build', () => { a = chain(doc, 100, 100); b = chain(doc, 220, 160); c = chain(doc, 300, 290); });
    Object.assign(ed, { measure: () => plainMeasure(doc), fullMeasure: () => plainMeasure(doc) });
    // (only the atoms picked, as a click on a structure picks them)
    ed.sel.atoms = new Set([...a.atoms, ...b.atoms, ...c.atoms]);
    return { doc, ed, ds: [a, b, c] };
  }
  it.each<[string, (ed: any) => void, boolean]>([
    ['Align Top', (ed) => ed.align('top'), false],
    ['Distribute Horizontally', (ed) => ed.distribute('h'), false],
    ['the arrow keys', (ed) => ed.nudge(20, 5), false],
    ['Flip Horizontal', (ed) => ed.flip('h'), true],
    ['Format ▸ Scale', (ed) => ed.scaleSelection(1.7), true],
  ])('%s takes the repeat brackets', async (_name, run, turned) => {
    const { doc, ed, ds } = two();
    await keeps(doc, ds, () => run(ed), { turned });
  });
  it('a structure put down in the clear of a box takes its brackets, which are no more in its way than its atoms', async () => {
    const { doc, ed, ds } = two();
    ed.sel.atoms = new Set(ds[0].atoms);
    await keeps(doc, [ds[0], ds[1], ds[2]], () => doc.edit('Move clear', () => {
      doc.addShape({ kind: 'rect', x1: 95, y1: 104, x2: 135, y2: 125 });
      ed.placeClear();
    }));
  });
  it('changing the drawing style with the drawing scaled scales the brackets with the structure', async () => {
    const { doc, ds } = two();
    const at = offsets(doc, ds[0]);
    await keeps(doc, ds, () => doc.edit('Style', () => {
      applyStyle(doc, { ...ACS_1996, bondLength: doc.style.bondLength * 3 }, 'restyle');
      offsets(doc, ds[0]).forEach((v, i) => v.forEach((q, k) => expect(q).toBeCloseTo(at[i][k] * 3, 1)));
    }), { turned: true });
  });
  it('a structure in a table cell moves with its brackets when the table moves', async () => {
    const doc = new Doc();
    const layoutOf = (t: TableData) => layoutTable(t, 10, (s, size) => arialWidth(s, size));
    const t = emptyTable(2, 2, 10), lay = layoutOf(t);
    let tid = 0, d!: Drawn;
    const change = (f: () => void) => doc.edit('change', () => {
      f();
      refitTableFigures(doc, new Map<string, Entity | null>((doc as unknown as { tx: { before: Map<string, Entity | null> } }).tx.before), plainMeasure(doc), layoutOf);
    });
    doc.edit('build', () => { tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id; });
    change(() => { d = chain(doc, (lay.xs[1] + lay.xs[2]) / 2 - L, (lay.ys[1] + lay.ys[2]) / 2); });
    await keeps(doc, [d], () => change(() => { const s = doc.shapes.get(tid)!; doc.updateShape(tid, { x1: s.x1 + 50, x2: s.x2 + 50, y1: s.y1 + 30, y2: s.y2 + 30 }); }));
  });
  it('a structure held in a diagram item moves with its brackets when it is centered there', () => {
    const doc = new Doc();
    let d!: Drawn;
    doc.edit('d', () => { putDiagram(doc, POINTS, newDiagram('process', 'Start\nMiddle\nEnd'), { x: 50, y: 40 }); });
    doc.beforeCommit = (b) => { refitDiagrams(doc, b, POINTS); refitDiagramStructures(doc, b, POINTS); };
    const item = [...doc.shapes.values()].find((s) => s.name === 'Item 2')!;
    // (structures() leaves out a diagram's own atoms: the group is read from the brackets here)
    const inner = () => repeatGroups(doc).map((g) => g.inner);
    // (drawn off the item's middle, across and down: centered in it in the same step)
    const x = (item.x1 + item.x2) / 2 - 20;
    let at: number[][] = [];
    doc.edit('Draw', () => { d = chain(doc, x, (item.y1 + item.y2) / 2 - 3); at = offsets(doc, d); });
    expect(Math.abs(doc.atoms.get(d.atoms[0])!.x - x)).toBeGreaterThan(2);
    expect(offsets(doc, d)).toEqual(at);
    // (structures() leaves out a diagram's own atoms: the group is read from the brackets here)
    expect(repeatGroups(doc).map((g) => g.inner)).toEqual([[d.atoms[1]]]);
    doc.undo();
    expect(doc.atoms.size).toBe(0);
  });
  it('Orient Like turns each structure with its brackets', async () => {
    const { doc, ed, ds } = two();
    // (a quarter turn of the first two about points of their own)
    const turn = (d: Drawn) => { const c = { ...doc.atoms.get(d.atoms[2])! }; return { atoms: d.atoms, f: (p: { x: number; y: number }) => ({ x: c.x + (p.y - c.y), y: c.y - (p.x - c.x) }), mirror: false }; };
    await keeps(doc, ds, () => ed.reorient([turn(ds[0]), turn(ds[1])]), { turned: true });
  });
});

describe('brackets that must stay', () => {
  it('stay when only part of the structure moves, and when the atoms outside them do not', () => {
    const { doc, ed } = editor();
    let d!: Drawn;
    doc.edit('build', () => { d = chain(doc, 100, 100); });
    const was = d.brackets.map((id) => ({ ...doc.shapes.get(id)! }));
    for (const pick of [[d.atoms[0]], [d.atoms[1]], [d.atoms[0], d.atoms[1]]]) {
      ed.sel.atoms = new Set(pick);
      ed.nudge(3, 0);
      expect(d.brackets.map((id) => ({ ...doc.shapes.get(id)! }))).toEqual(was);
    }
  });
  it('but go along once the other structure in them was deleted, though the same atoms were moved just before', () => {
    const { doc, ed } = editor();
    let d!: Drawn, ion = 0;
    // (a chloride inside the pair, off the chain: the brackets are round both)
    doc.edit('build', () => { d = chain(doc, 100, 100); ion = doc.addAtom(100 + L, 104, 17, { charge: -1 }).id; });
    ed.sel.atoms = new Set(d.atoms);
    ed.nudge(1, 0);
    ed.nudge(-1, 0);
    const at = offsets(doc, d);
    doc.edit('Delete', () => doc.removeAtom(ion));
    ed.sel.atoms = new Set(d.atoms);
    ed.nudge(20, 0);
    expect(offsets(doc, d)).toEqual(at);
  });
  it('go once, with both parts, when one pair is round two structures that move together', () => {
    const doc = new Doc(), m = plainMeasure(doc);
    // (two separate atoms in one pair of brackets, both the product of the step: pure geometry)
    let d!: Drawn, arrow = 0;
    doc.edit('build', () => {
      const s = doc.addAtom(0, 0, 6).id, a = doc.addAtom(100, 0, 6).id, b = doc.addAtom(118, 0, 6).id;
      const [l, r] = bracketsAround({ x1: 92, y1: -8, x2: 126, y2: 8 }, 'square');
      d = { atoms: [a, a, b], brackets: [doc.addShape(l).id, doc.addShape({ ...r, repeat: 'n' }).id] };
      arrow = doc.addArrow({ ...look, tail: { x: 15, y: 0 }, head: { x: 80, y: 0 }, step: { reactants: ['a' + s], products: ['a' + a, 'a' + b], above: [], below: [], manual: true } }).id;
    });
    const at = offsets(doc, d), inner = () => repeatGroups(doc)[0]?.inner.length;
    expect(inner()).toBe(2);
    doc.edit('Text', () => { setSideText(doc, m, doc.arrows.get(arrow)!, 'above', 'a long line of reagents and conditions'); });
    expect(doc.atoms.get(d.atoms[0])!.x).toBeGreaterThan(110);
    expect(offsets(doc, d)).toEqual(at);
    expect(inner()).toBe(2);
  });
});

/** CH3-[CH2]4-CH3 as this program's own molfile, its repeat group and brackets in it (Copy as Molfile Text). */
function hexaneMolfile(): string {
  const doc = new Doc();
  let d!: Drawn;
  doc.edit('build', () => { d = chain(doc, 0, 0); });
  return savedMolfile(doc, d.atoms, 'Hexane').molblock;
}

describe('pasting several SD records (V01-26)', () => {
  it('moves each record\'s repeat brackets into the row with it', async () => {
    const doc = new Doc();
    const mb = hexaneMolfile().trimEnd();
    const recs = pastedRecords(`${mb}\n$$$$\n${mb}\n$$$$\n${mb}\n$$$$\n`).records;
    expect(recs).toHaveLength(3);
    const shapes: number[] = [];
    doc.edit('Paste', () => { addMolfileRow(doc, recs, 100, 100, { shapes }); });
    expect(await read(doc)).toEqual([HEXANE, HEXANE, HEXANE]);
    expect([...shapes].sort((a, b) => a - b)).toEqual([...doc.shapes.keys()].sort((a, b) => a - b));
    expect(shapes).toHaveLength(6);
    doc.undo();
    expect(doc.atoms.size + doc.shapes.size).toBe(0);
  });
});
