// @vitest-environment jsdom
//
// Small faults left in reading, drawing and editing (coordinators #2659, #2668). One test for each Fixed line of
// changes/b-chem-5-2659.md, in its order, then the slow paths. Every drawing is made here.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { Doc, type Arrow, type Entity, type Shape } from '../src/model';
import { emptyTable } from '../src/table';
import { applyCharge, Editor } from '../src/editor/editor';
import { POINTS } from '../src/editor/arrange';
import { tableContents } from '../src/editor/table-figs';
import { withTiedText } from '../src/editor/attached';
import { plainMeasure, schemeItems } from '../src/chem/reaction';
import { shapesRound } from '../src/chem/scheme-shapes';
import { fillHoldersDrawn, makeSmart, slotToHolder } from '../src/chem/smart-scheme';
import { addChiralFlag, isChiralFlag } from '../src/chem/chiral-flag';
import { arrowHit } from '../src/objects';
import { inkShape } from '../src/design/ink';
import { NEWMAN_LOOK, putMark, remarked, type NewmanData } from '../src/design/newman';
import { sureCharges } from '../src/text/charge-digits';
import { chemWord } from '../src/recognise/scheme-extras';
import { arialWidth } from '../src/text-metrics';
import { Renderer, withMeasure } from '../src/render/renderer';
import { sceneOf } from '../src/morph/scene';
import { resolve } from '../src/morph/mapping';
import { Deck } from '../src/deck/deck';
import * as Zoom from '../src/deck/zoom';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
let RDKit: Any;
beforeAll(async () => {
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }) : k === 'getTransform' ? () => new DOMMatrix() : k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop: () => undefined }) : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  window.requestAnimationFrame = () => 0;
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
});
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

const Z: Record<string, number> = { C: 6, O: 8, N: 7, Cl: 17, S: 16 };
/**
 * Which molecule of `to` each atom of each molecule of `from` goes to in Animate Reaction (its numbers in the list, one for
 * each place). Each list is drawn left to right in its order: a molecule and its place, or its place alone where it isn't the next.
 */
function goes(from: string[], to: string[]): number[][] {
  return withMeasure((t, s) => arialWidth(t, s), () => {
    const doc = new Doc();
    const draw = (smiles: string[], x0: number) => smiles.map((s, n) => {
      const mol = RDKit.get_mol(s), lines = mol.get_molblock().split('\n');
      mol.delete();
      const na = parseInt(lines[3].slice(0, 3)), nb = parseInt(lines[3].slice(3, 6)), ids: number[] = [];
      for (let i = 0; i < na; i++) ids.push(doc.addAtom(x0 + n * 120 + parseFloat(lines[4 + i].slice(0, 10)) * 9.6, parseFloat(lines[4 + i].slice(10, 20)) * 9.6, Z[lines[4 + i].slice(31, 34).trim()]).id);
      for (let i = 0; i < nb; i++) { const l = lines[4 + na + i]; doc.addBond(ids[parseInt(l.slice(0, 3)) - 1], ids[parseInt(l.slice(3, 6)) - 1], parseInt(l.slice(6, 9)) as 1 | 2); }
      return ids;
    });
    let a: number[][] = [], b: number[][] = [];
    doc.edit('Draw', () => { a = draw(from, 0); b = draw(to, 1000); });
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    const map = resolve({}, sceneOf(doc, a.flat(), r), sceneOf(doc, b.flat(), r)).nmap;
    return a.map((ids) => [...new Set(ids.map((id) => b.findIndex((m) => m.includes(Number(map.get(String(id)))))))]);
  });
}


function editorOf(doc: Doc): Any {
  const scene = document.createElement('canvas'), over = document.createElement('canvas'), host = document.createElement('div');
  host.append(scene, over);
  document.body.append(host);
  return new Editor(doc, new Renderer(scene, over), host);
}
const none = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
/** A label typed on a lone atom, with marks on its letters. */
function labeled(text: string, marks?: string) {
  const doc = new Doc(), ed = editorOf(doc);
  let id = 0;
  doc.edit('Draw', () => { id = doc.addAtom(0, 0, 6).id; });
  doc.edit('Label', () => ed.applyTypedLabel(id, text, marks));
  return doc.atoms.get(id)!;
}
const ARROW = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 5 } as const;
const quick = (f: () => void) => { const t = performance.now(); f(); return performance.now() - t; };

describe('small faults in drawing and editing', () => {
  it('a pen stroke past a structure is not drawn round it, and one that goes round it is', () => {
    const round = (pts: [number, number][], tool = 'pen') => {
      const doc = new Doc();
      let ink = 0;
      doc.edit('Draw', () => {
        doc.addBond(doc.addAtom(100, 100).id, doc.addAtom(114, 100).id, 1);
        ink = doc.addShape(inkShape({ tool, width: tool === 'pen' ? 1 : 12, color: '#000000', pts: pts.map(([x, y]) => ({ x, y, p: 0.5 })) } as never)!).id;
      });
      return [...shapesRound(doc, schemeItems(doc, plainMeasure(doc))).values()].flat().includes(ink);
    };
    // (an L over and beside it, then a loop)
    expect(round([[90, 85], [105, 85], [125, 85], [125, 100], [125, 115]])).toBe(false);
    expect(round([[90, 85], [107, 82], [125, 85], [125, 115], [107, 118], [90, 115], [90, 88]])).toBe(true);
    // (a circle of 300, 360, 420 and 720 degrees round it, then half of one)
    const arc = (deg: number) => Array.from({ length: 61 }, (_, k): [number, number] => [107 + 25 * Math.cos((k * deg * Math.PI) / 10800), 100 + 25 * Math.sin((k * deg * Math.PI) / 10800)]);
    expect([300, 360, 420, 720, 180].map((deg) => round(arc(deg)))).toEqual([true, true, true, true, false]);
    // (a highlighter over it, one beside it, and a pen line across it)
    expect([round([[90, 101], [107, 99], [125, 101]], 'highlighter'), round([[90, 85], [125, 85], [125, 115]], 'highlighter'), round([[90, 104], [125, 98]])]).toEqual([true, false, false]);
  });
  it('a long stroke round many atoms is looked at quickly', () => {
    const doc = new Doc();
    let ink = 0;
    doc.edit('Draw', () => {
      const ids = Array.from({ length: 5000 }, (_, k) => doc.addAtom((k % 70) * 14, Math.floor(k / 70) * 14).id);
      for (let k = 1; k < 5000; k++) doc.addBond(ids[k - 1], ids[k], 1);
      ink = doc.addShape(inkShape({ tool: 'pen', width: 1, color: '#000000', pts: Array.from({ length: 40000 }, (_, k) => ({ x: 483 + 700 * Math.cos((k * Math.PI) / 20000), y: 500 + 720 * Math.sin((k * Math.PI) / 20000) })) } as never)!).id;
    });
    const items = schemeItems(doc, plainMeasure(doc));
    let got: number[] = [];
    expect(quick(() => { got = [...shapesRound(doc, items).values()].flat(); })).toBeLessThan(3000);
    expect(got).toEqual([ink]);
  });
  it('a label with a mass number and a charge is that isotope\'s ion, argon\'s and praseodymium\'s too', () => {
    // (mass numbers of the only stable praseodymium and the most abundant argon: IUPAC, Isotopic Compositions of the Elements 2009, Pure Appl. Chem. 2011, 83, 397)
    for (const [t, z, mass] of [['⁴⁰Ar⁺', 18, 40], ['¹⁴¹Pr⁺', 59, 141]] as const) {
      const a = labeled(t);
      expect([a.z, a.isotope, a.charge, a.label], t).toEqual([z, mass, 1, null]);
    }
    // (with a look of its own too, and over a circled minus, which takes the new charge)
    const pr = labeled('¹⁴¹Pr⁺', '.../..');
    expect([pr.z, pr.isotope, pr.charge, pr.label]).toEqual([59, 141, 1, null]);
    const doc = new Doc(), ed = editorOf(doc);
    let id = 0;
    doc.edit('Draw', () => { id = doc.addAtom(0, 0, 8).id; applyCharge(doc, id, -1, true, () => ({ x: 8, y: -8 })); });
    doc.edit('Label', () => ed.applyTypedLabel(id, '⁴⁰Ar⁺'));
    expect([doc.atoms.get(id)!.charge, [...doc.shapes.values()].map((s) => s.symbol)]).toEqual([1, ['CirclePlus']]);
    // (typed with no mass, the aryl group as before)
    expect(labeled('Ar').label).toBe('Ar');
  });
  it('the letters of a label keep their own italics when its mass number goes to the atom', () => {
    const plain = labeled('CH₃', '/..'), heavy = labeled('¹³CH₃', '../..');
    expect(heavy.label).toBe('CH3');
    expect(heavy.isotope).toBe(13);
    expect(plain.labelMarks).toBe('/..');
    expect(heavy.labelMarks).toBe('/..');
    expect(labeled(' ¹³CH₃', ' ../..').labelMarks).toBe('/..');
  });
  it('the lasso leaves a turned rectangle whose side comes out of the loop', () => {
    const doc = new Doc(), ed = editorOf(doc);
    let id = 0;
    doc.edit('Draw', () => { id = doc.addShape({ kind: 'rect', x1: -50, y1: -20, x2: 50, y2: 20, rot: 45 } as never).id; });
    // (round it, and the same with a dent across the middle of its long side)
    const turn = (x: number, y: number) => ({ x: (x - y) * Math.SQRT1_2, y: (x + y) * Math.SQRT1_2 });
    const loop = (dent: number) => [turn(-60, -30), turn(-5, -30), turn(0, dent), turn(5, -30), turn(60, -30), turn(60, 30), turn(-60, 30)];
    ed.selectLasso(loop(-30), false);
    expect([...ed.sel.shapes]).toEqual([id]);
    ed.selectLasso(loop(0), false);
    expect([...ed.sel.shapes]).toEqual([]);
  });
  it('the lasso leaves an arrow and an ink line that come out of the loop between their ends', () => {
    const doc = new Doc(), ed = editorOf(doc);
    let ids: number[] = [];
    doc.edit('Draw', () => { ids = [doc.addArrow({ ...ARROW, tail: { x: 0, y: 0 }, head: { x: 300, y: 0 } }).id, doc.addShape(inkShape({ tool: 'pen', width: 1, color: '#000000', pts: [{ x: 0, y: 5 }, { x: 300, y: 5 }] } as never)!).id]; });
    const loop = (dent: number) => [{ x: -20, y: -20 }, { x: 142, y: -20 }, { x: 143, y: dent }, { x: 144, y: -20 }, { x: 320, y: -20 }, { x: 320, y: 20 }, { x: -20, y: 20 }];
    for (const [dent, took] of [[-20, ids], [10, []]] as const) {
      ed.selectLasso(loop(dent), false);
      expect([...ed.sel.arrows, ...ed.sel.shapes]).toEqual(took);
    }
  });
  it('a structure drawn past the corner of a turned dashed box leaves the box', () => {
    const left = (rot: number) => {
      const doc = new Doc(), m = plainMeasure(doc), sel = none();
      const box = doc.edit('make', () => {
        const [a, b] = ['A', 'B'].map((text, i) => doc.addCaption({ x: i * 120, y: 0, runs: [{ text }], justify: 'center' }).id);
        const r = doc.addArrow({ ...ARROW, tail: { x: 35, y: 0 }, head: { x: 85, y: 0 }, step: { reactants: [`c${a}`], products: [`c${b}`], above: [], below: [], manual: true } });
        sel.captions.add(a).add(b);
        sel.arrows.add(r.id);
        return slotToHolder(doc, m, makeSmart(doc, m, sel)!, 1)!;
      });
      const s = doc.shapes.get(box)!, c = { x: (s.x1 + s.x2) / 2, y: (s.y1 + s.y2) / 2 };
      doc.edit('Turn', () => doc.updateShape(box, { x1: c.x - 50, x2: c.x + 50, y1: c.y - 10, y2: c.y + 10, rot }));
      doc.beforeCommit = (before: ReadonlyMap<string, Entity | null>) => fillHoldersDrawn(doc, before, m);
      doc.edit('Draw', () => { doc.addAtom(c.x, c.y + 35); });
      const kept = doc.shapes.has(box);
      doc.edit('Draw', () => { doc.addAtom(c.x + 20, c.y + (rot ? 20 : 0)); });
      return [kept, doc.shapes.has(box)];
    };
    expect(left(0), 'upright').toEqual([true, false]);
    expect(left(45)).toEqual([true, false]);
  });
  it('the barbs of an equilibrium arrow can be clicked', () => {
    const r = { ...ARROW, id: 1, equilibrium: true, tail: { x: 0, y: 0 }, head: { x: 60, y: 0 } } as Arrow;
    // (each barb goes 5 past its shaft, 1.5 from the middle, back from the tip: at the head on one side, at the tail on the other)
    for (const line of ['solid', 'wavy'] as const) {
      expect([arrowHit({ ...r, line }, { x: 54, y: -6.5 }, 1) || arrowHit({ ...r, line }, { x: 54, y: 6.5 }, 1), arrowHit({ ...r, line }, { x: 30, y: 6.5 }, 1)], line).toEqual([true, false]);
      expect(arrowHit({ ...r, line }, { x: 54, y: -6.5 }, 1)).toBe(arrowHit({ ...r, line }, { x: 6, y: 6.5 }, 1));
    }
  });
  it('a viewing arrow hidden by itself stays hidden with another eye, and the eye shown', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('Draw', () => { ids = [0, 1, 2, 3].map((i) => doc.addAtom(i * 12, (i % 2) * 7, 6).id); ids.slice(1).forEach((q, i) => doc.addBond(ids[i], q)); });
    const g = (label: string, angle: number) => ({ label, angle }) as NewmanData['front'][number];
    const d: NewmanData = { kind: 'newman', front: [g('H', 0), g('H', 120), g('H', 240)], back: [g('H', 60), g('H', 180), g('H', 300)], turn: 0, conformer: 0, source: 'stable', look: structuredClone(NEWMAN_LOOK), link: { atoms: ids, front: ids[1], back: ids[2], key: '' } };
    for (const [first, rest] of [[true, false], [false, true], [true, true]]) for (const eye of ['lashes', 'pupil', 'almond'] as const) {
      let now!: NewmanData;
      doc.edit('Newman', () => {
        d.mark = putMark(doc, d, '#1a56db');
        d.mark!.arrows.forEach((x, i) => doc.updateArrow(x, { hidden: i ? rest : first }));
        now = remarked(doc, { ...d, look: { ...d.look, eye } });
      });
      expect(now.mark!.arrows.map((x) => !!doc.arrows.get(x)!.hidden), eye).toEqual(now.mark!.arrows.map((_, i) => (i ? rest : first)));
    }
  });
  it('a hexamethylbenzene written C6(CH3)6 is no six methyls on the metal', () => {
    // (the dimer of a ruthenium arene, [RuCl2(C6Me6)]2: Bennett, Huang, Matheson and Smith, Inorg. Synth. 1982, 21, 74)
    for (const t of ['[RuCl2C6(CH3)6]2-(BINAP)', '[RuCl2C6Me6]2-(BINAP)']) expect([...sureCharges(t)], t).toEqual([]);
  });
  it('a comma read for a lowered 2 is put right after an isopropoxy or tert-butoxy on phosphorus', () => {
    for (const r of ['Ph', 'Et', 'iPr', 'tBu', 'nBu']) expect(chemWord(`PO${r},Cl`), r).toBe(`PO${r}2Cl`);
    // (three groups on silicon and one oxygen: two reagents)
    expect(chemWord('Me3SiOiPr,THF')).toBe('Me3SiOiPr,THF');
    for (const two of ['Ph2POiPr,CuI', 'Ph2POiPr,THF', 'ClPOiPr,Et3N']) expect(chemWord(two)).toBe(two);
  });
});

describe('slides and copies', () => {
  it('one slide asks only for the slides its zooms show', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setLayout('blank');
    for (let i = 0; i < 4; i++) d.addSlide('blank');
    const src = 'data:image/png;base64,AA==';
    for (const [on, to] of [[0, 1], [1, 2], [3, 4]]) d.docOf(on).edit('Zoom', () => { d.docOf(on).addShape({ kind: 'picture', x1: 0, y1: 0, x2: 10, y2: 10, src, link: `#slide=${d.slides[to].id}`, zoom: {} } as never); });
    expect(Zoom.zoomedSlides(d, [0])).toEqual([1, 2]);
    expect(Zoom.zoomedSlides(d, [4])).toEqual([]);
    expect(Zoom.zoomedSlides(d)).toEqual([1, 2, 4]);
  });
  it('a ring copied with one bond clicked out, in a table or with Ctrl+drag, leaves the chiral flag', () => {
    const doc = new Doc(), ed = editorOf(doc);
    let ids: number[] = [], tid = 0;
    doc.edit('Draw', () => {
      const t = emptyTable(3, 3, 60), lay = ed.r.tableLayout(t);
      tid = doc.addShape({ kind: 'table', x1: 0, y1: 0, x2: lay.width, y2: lay.height, table: t }).id;
      const x = (lay.xs[1] + lay.xs[2]) / 2, y = (lay.ys[1] + lay.ys[2]) / 2;
      ids = Array.from({ length: 6 }, (_, k) => doc.addAtom(x + 14 * Math.cos((k * Math.PI) / 3), y + 14 * Math.sin((k * Math.PI) / 3), 6).id);
      ids.forEach((id, k) => doc.addBond(id, ids[(k + 1) % 6], 1, k ? undefined : 'wedge'));
      addChiralFlag(doc, ids, 'Absolute');
    });
    expect(tableContents(doc, doc.shapes.get(tid)!, (t) => ed.r.tableLayout(t))).toHaveLength(6);
    const bonds = [...doc.bonds.keys()], flags = (s: { shapes: Set<number> }) => [...s.shapes].filter((x) => isChiralFlag(doc.shapes.get(x)!)).length;
    for (const table of [false, true]) for (const out of [false, true]) {
      ed.selectWithNotes({ ...none(), atoms: new Set(ids), bonds: new Set(out ? bonds.slice(1) : bonds), shapes: new Set(table ? [tid] : []) }, { own: new Set(), out: new Set(out ? [bonds[0]] : []) });
      expect(flags(ed.copyTargets(ed.copySelection())), `${table} ${out}`).toBe(out ? 0 : 1);
    }
    // (and dragged with Ctrl, which copies it: one flag more with the whole ring, none with the open one)
    const over = ed.r.overlay as HTMLCanvasElement, all = () => [...doc.shapes.values()].filter(isChiralFlag).length;
    over.setPointerCapture = () => undefined;
    ed.setTool('select');
    for (const out of [true, false]) {
      const had = all(), atoms = doc.atoms.size, from = doc.atoms.get(ids[3])!;
      ed.selectWithNotes({ ...none(), atoms: new Set(ids), bonds: new Set(out ? bonds.slice(1) : bonds) }, { own: new Set(), out: new Set(out ? [bonds[0]] : []) });
      const ev = (type: string, dx: number, more = {}) => {
        const at = ed.r.toScreen({ x: from.x + dx, y: from.y + dx });
        over.dispatchEvent(new PointerEvent(type, { clientX: at.x, clientY: at.y, bubbles: true, pointerType: 'mouse', ctrlKey: true, altKey: true, ...more }));
      };
      ev('pointermove', 0);
      ev('pointerdown', 0, { button: 0, buttons: 1 });
      for (const d of [100, 200, 300]) ev('pointermove', d, { buttons: 1 });
      ev('pointerup', 300, { button: 0 });
      expect([doc.atoms.size - atoms, all() - had], String(out)).toEqual([6, out ? 0 : 1]);
    }
  });
});

describe('Animate Reaction', () => {
  // (no source needed: drawn input, not a chemistry answer)
  it('takes no longer for the ions beside an acetal as they grow in number', () => {
    const many = Array.from({ length: 100 }, () => 'CC=O');
    let got: number[][] = [];
    expect(quick(() => { got = goes([...many, 'OCCO'], ['CC1OCCO1', 'O', ...many.slice(1)]); })).toBeLessThan(10000);
    expect(got[100]).toEqual([0]);
  }, 20000);
  it('has the leaving group the same however its atoms were made', () => {
    const got = goes(['CC(=O)OCC', 'CN'], ['CNC(C)=O', 'CCO', 'CC=O']);
    expect(got[0]).toEqual([0, 1]);
  });
});

describe('large drawings', () => {
  it('copy a structure with a lone pair on every atom quickly', () => {
    const doc = new Doc(), ids: number[] = [];
    doc.edit('Draw', () => {
      for (let k = 0; k < 4000; k++) { ids.push(doc.addAtom(k * 14, 0, 8).id); if (k) doc.addBond(ids[k - 1], ids[k], 1); }
      for (const id of ids) doc.addShape({ kind: 'symbol', symbol: 'lonepair', x1: 0, y1: 0, x2: 3, y2: 3, pin: { on: 'atom', ref: [id], at: { x: 0, y: 1 }, hand: 0, was: { x: 1.5, y: 1.5 } } } as unknown as Shape);
    });
    let n = 0;
    expect(quick(() => { n = withTiedText(doc, { ...none(), atoms: new Set(ids) }).shapes.size; })).toBeLessThan(1000);
    expect(n).toBe(4000);
    expect(withTiedText(doc, { ...none(), atoms: new Set(ids.slice(1)) }).shapes.size).toBe(0);
  });
});
