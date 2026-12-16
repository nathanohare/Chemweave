// @vitest-environment jsdom
//
// Batch 1164: Canvas low-severity fixes (Energy Diagram paste, a Smart Scheme frame when a bond is
// erased, Paste into a text box after a refused copy, grouped orbitals copied in part, two pathways'
// structures in an energy diagram). One describe per fix. Drawings and clipboard text are built here.
// The numbers pasted are text to be split, not chemistry answers (no source needed: they stand for
// whatever a table holds).

import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { numberText, splitPasteLine } from '../src/ui/energy-dialog';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';
import { orbitalParts, putOrbital, type OrbitalSpec } from '../src/chem/orbitals';
import { extractDrawing, insertDrawing } from '../src/io/clipboard';
import { writeCdxml } from '../src/io/cdxml-write';
import { orbitalTag, readCdxml } from '../src/io/cdxml';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { ENERGY_DEFAULTS, putEnergy, type EnergyData } from '../src/design/energy';
import { plainMeasure } from '../src/chem/reaction';

beforeAll(() => {
  // (a canvas that draws nothing: the clipboard's picture of a drawing is made on one)
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});

/** Atoms in a row, bonded in a chain: their ids. */
function chain(doc: Doc, n: number, x0 = 0, y = 0): number[] {
  const ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push(doc.addAtom(x0 + i * 14.4, y, 6).id);
  for (let i = 0; i + 1 < n; i++) doc.addBond(ids[i], ids[i + 1], 1);
  return ids;
}
const bondBetween = (doc: Doc, p: number, q: number): number => [...doc.bonds.values()].find((b) => (b.a1 === p && b.a2 === q) || (b.a1 === q && b.a2 === p))!.id;
const smartFrame = (doc: Doc, atoms: number[]): number => doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 80, y2: 10, smart: { species: [] }, frame: { atoms, captions: [], arrows: [], shapes: [], padX: 6, padY: 6, fit: true } } as never).id;

describe('Energy Diagram paste ▸ a decimal comma beside thousands marks, units, and cells split at a comma and a space', () => {
  it('keeps "1.234,5" and "1 234,5" as one number, with a unit or without', () => {
    expect(splitPasteLine('1.234,5')).toEqual(['1.234,5']);
    expect(splitPasteLine('1 234,5')).toEqual(['1 234,5']);
    expect(splitPasteLine('1.234,5 Eh')).toEqual(['1.234,5 Eh']);
    expect(splitPasteLine('-1.234,5 kcal/mol*')).toEqual(['-1.234,5 kcal/mol*']);
  });
  it('keeps a number with a unit the window does not know as one value', () => {
    expect(splitPasteLine('0,1 kJ')).toEqual(['0,1 kJ']);
    expect(splitPasteLine('0,1 kJ/mol')).toEqual(['0,1 kJ/mol']);
  });
  it('splits a name and a value, and two values, at a comma and a space', () => {
    expect(splitPasteLine('TS1, 0,1 Eh')).toEqual(['TS1', '0,1 Eh']);
    expect(splitPasteLine('SM, 1,0 kcal/mol')).toEqual(['SM', '1,0 kcal/mol']);
    expect(splitPasteLine('0,1 Eh, 0,2 Eh')).toEqual(['0,1 Eh', '0,2 Eh']);
    expect(splitPasteLine('1.234,5 Eh, 2,5 Eh')).toEqual(['1.234,5 Eh', '2,5 Eh']);
  });
  it('splits a name from a value whose own comma is a decimal comma', () => {
    expect(splitPasteLine('TS1,0,1 Eh')).toEqual(['TS1', '0,1 Eh']);
    expect(splitPasteLine('SM,1,0 kcal/mol')).toEqual(['SM', '1,0 kcal/mol']);
  });
  it('still splits a name from a value as before', () => {
    expect(splitPasteLine('A1,5')).toEqual(['A1', '5']);
    expect(splitPasteLine('TS1, 12.5 kcal/mol')).toEqual(['TS1', '12.5 kcal/mol']);
    expect(splitPasteLine('1,234.5')).toEqual(['1', '234.5']);
    expect(splitPasteLine('1,5')).toEqual(['1,5']);
  });
  it('splits a name and two unitless numbers into three cells, as before (review)', () => {
    expect(splitPasteLine('TS,12,15')).toEqual(['TS', '12', '15']);
    expect(splitPasteLine('SM,0,0')).toEqual(['SM', '0', '0']);
    expect(splitPasteLine('INT1,-3,7')).toEqual(['INT1', '-3', '7']);
    expect(splitPasteLine('TS1,0,1')).toEqual(['TS1', '0', '1']);
    expect(splitPasteLine('SM,,5')).toEqual(['SM', '', '5']);
    expect(splitPasteLine(',5')).toEqual(['', '5']);
    expect(splitPasteLine('5,')).toEqual(['5', '']);
  });
  it('reads a decimal comma beside a unit only with a digit on both sides', () => {
    expect(splitPasteLine('SM,,5 Eh')).toEqual(['SM', '', '5 Eh']);
    expect(splitPasteLine('SM,5, Eh')).toEqual(['SM', '5', 'Eh']);
  });
});

describe('Energy Diagram paste ▸ a long line is read at once', () => {
  it('strips marks from the end of a long run of spaces without stalling', () => {
    // (a regular expression for trailing marks took time in the square of the length)
    const line = '1,' + ' '.repeat(40_000) + 'x';
    const t0 = performance.now();
    splitPasteLine(line);
    numberText('1' + ' '.repeat(40_000) + 'x');
    numberText('1.5' + ' '.repeat(40_000) + '*');
    expect(performance.now() - t0).toBeLessThan(500);
    expect(numberText('-1,5 kcal/mol **')).toEqual({ text: '-1,5', unit: 'kcal/mol' });
    expect(numberText('12.5 *')).toEqual({ text: '12.5' });
  });
});

describe('Erase a bond ▸ the piece it cuts off stays in a Smart Scheme species frame', () => {
  it('keeps both pieces when a bond alone is erased', () => {
    const doc = new Doc();
    let a: number[] = [], frame = 0;
    doc.edit('build', () => { a = chain(doc, 4); frame = smartFrame(doc, [a[0]]); });
    doc.edit('Erase', () => { doc.removeBond(bondBetween(doc, a[1], a[2])); });
    expect(doc.shapes.get(frame)!.frame!.atoms).toEqual([a[0], a[2]]);
    // one Undo puts the frame back as it was
    doc.undo();
    expect(doc.shapes.get(frame)!.frame!.atoms).toEqual([a[0]]);
  });
  it('keeps every piece when several bonds are erased, one beyond another', () => {
    const doc = new Doc();
    let a: number[] = [], frame = 0;
    doc.edit('build', () => { a = chain(doc, 5); frame = smartFrame(doc, [a[0]]); });
    doc.edit('Erase', () => { doc.removeBond(bondBetween(doc, a[1], a[2])); doc.removeBond(bondBetween(doc, a[3], a[4])); });
    expect([...doc.shapes.get(frame)!.frame!.atoms].sort((x, y) => x - y)).toEqual([a[0], a[2], a[4]]);
  });
  it('keeps the piece beyond a bond erased in the same change as an atom (the Eraser over both)', () => {
    const doc = new Doc();
    let a: number[] = [], frame = 0;
    doc.edit('build', () => { a = chain(doc, 4); frame = smartFrame(doc, [a[0]]); });
    // A-B-C-D: B goes, and the bond C-D between two atoms that stay
    doc.edit('Erase', () => { doc.removeAtom(a[1]); doc.removeBond(bondBetween(doc, a[2], a[3])); });
    expect([...doc.shapes.get(frame)!.frame!.atoms].sort((x, y) => x - y)).toEqual([a[0], a[2], a[3]]);
  });
  it('leaves a ring whole when one of its bonds is erased', () => {
    const doc = new Doc();
    let a: number[] = [], frame = 0;
    doc.edit('build', () => { a = chain(doc, 4); doc.addBond(a[3], a[0], 1); frame = smartFrame(doc, [a[0]]); });
    doc.edit('Erase', () => { doc.removeBond(bondBetween(doc, a[1], a[2])); });
    expect(doc.shapes.get(frame)!.frame!.atoms).toEqual([a[0]]);
  });
});

describe('Erase a bond ▸ Smart Scheme frames do not take each other\'s structures, nor pieces that are still joined', () => {
  it('leaves each frame its own species when the bond between two species held by two frames is erased', () => {
    const doc = new Doc();
    let a: number[] = [], f1 = 0, f2 = 0;
    doc.edit('build', () => { a = chain(doc, 4); f1 = smartFrame(doc, [a[0]]); f2 = smartFrame(doc, [a[3]]); });
    doc.edit('Erase', () => { doc.removeBond(bondBetween(doc, a[1], a[2])); });
    expect(doc.shapes.get(f1)!.frame!.atoms).toEqual([a[0]]);
    expect(doc.shapes.get(f2)!.frame!.atoms).toEqual([a[3]]);
  });
  it('adds no piece when a bond is taken out and another made between the same structures', () => {
    const doc = new Doc();
    let a: number[] = [], frame = 0;
    doc.edit('build', () => { a = chain(doc, 3); frame = smartFrame(doc, [a[0]]); });
    // A-B-C: B-C goes and A-C is made: still one structure
    doc.edit('Replace', () => { doc.removeBond(bondBetween(doc, a[1], a[2])); doc.addBond(a[0], a[2], 1); });
    expect(doc.shapes.get(frame)!.frame!.atoms).toEqual([a[0]]);
    // and a bond taken out and put back in the same change
    const doc2 = new Doc();
    let b: number[] = [], frame2 = 0;
    doc2.edit('build', () => { b = chain(doc2, 3); frame2 = smartFrame(doc2, [b[0]]); });
    doc2.edit('Again', () => { doc2.removeBond(bondBetween(doc2, b[1], b[2])); doc2.addBond(b[1], b[2], 1); });
    expect(doc2.shapes.get(frame2)!.frame!.atoms).toEqual([b[0]]);
  });
  it('walks thousands of erased bonds of three frames at once (not in the square of their number)', () => {
    const doc = new Doc();
    const n = 3000;
    let bonds: number[] = [];
    const frames: number[] = [];
    doc.edit('build', () => {
      const ids = chain(doc, n + 1);
      // (the last bond first: one piece joins the frame in each round of a walk that goes round again)
      bonds = ids.slice(0, n).map((x, i) => bondBetween(doc, x, ids[i + 1])).reverse();
      for (let f = 0; f < 3; f++) frames.push(smartFrame(doc, [ids[0]]));
    });
    const t0 = performance.now();
    doc.edit('Erase', () => { for (const b of bonds) doc.removeBond(b); });
    const took = performance.now() - t0;
    for (const f of frames) expect(doc.shapes.get(f)!.frame!.atoms.length).toBe(n + 1);
    // (a walk in the square of the number took about three seconds here; this one a few hundredths of one)
    expect(took).toBeLessThan(1000);
  });
});

describe('Paste into a text box ▸ after a drawing the browser would not put on the clipboard', () => {
  const nav = navigator as unknown as { clipboard?: unknown };
  const realClip = nav.clipboard;
  const g = globalThis as unknown as { ClipboardItem?: unknown; Path2D?: unknown };
  const realItem = g.ClipboardItem;
  afterEach(async () => {
    (await import('../src/io/clipboard')).forgetCopy();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: realClip });
    g.ClipboardItem = realItem;
    document.body.replaceChildren();
  });

  /** A paste event carrying `text` as the clipboard's text. */
  function pasteOf(text: string): Event {
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { getData: (t: string) => (t === 'text/plain' ? text : '') } });
    return e;
  }
  function open(said: string[]) {
    const host = document.createElement('div');
    document.body.replaceChildren(host);
    const h = { host, view: { scale: 1 }, toScreen: (p: { x: number; y: number }) => p, measure: (t: string, size: number) => t.length * size * 0.5, defaultSize: 10, redraw: () => {}, refused: (m: string) => { said.push(m); } } as EditorHost;
    const ed = new CaptionEditor(h, { x: 0, y: 0 }, { runs: [{ text: 'ab' }] }, {}, () => {});
    return { ed, ta: host.querySelector('textarea')! };
  }
  const textOf = (ed: CaptionEditor) => ed.ed.t.runs.map((r) => r.text).join('');

  it('says there is no text to paste, and leaves the older text on the clipboard out', async () => {
    const clip = await import('../src/io/clipboard');
    g.ClipboardItem = class { static supports() { return false; } constructor(public items: Record<string, unknown>) {} };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => { throw new Error('NotAllowedError'); } } });
    g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
    const d = new Doc();
    d.edit('Draw', () => { const a = d.addAtom(100, 100).id, b = d.addAtom(112.5, 92.8).id; d.addBond(a, b); });
    await clip.copyDrawing(d, null);
    expect(clip.copyWasRefused()).toBe(true);
    const said: string[] = [];
    const { ed, ta } = open(said);
    const e = pasteOf('older text');
    ta.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(textOf(ed)).toBe('ab');
    expect(said).toEqual(['There is no text to paste: the drawing copied last has none.']);
    // with the copy forgotten, the clipboard's text goes in as usual
    clip.forgetCopy();
    ta.dispatchEvent(pasteOf('older text'));
    expect(textOf(ed)).toContain('older text');
  });
});

describe('Orbitals grouped together ▸ copying only some parts of two of the same kind', () => {
  const spec = (angle: number): OrbitalSpec => ({ kind: 'p', look: 'shaded', angle, size: 30 });
  /** Two p orbitals grouped (parts 0 and 1 each): the first's ids, the second's. */
  function pair() {
    const doc = new Doc();
    let a: number[] = [], b: number[] = [];
    doc.edit('Orbitals', () => { a = putOrbital(doc, spec(0), { x: 0, y: 0 }, undefined, 7); b = putOrbital(doc, spec(90), { x: 80, y: 0 }, undefined, 7); });
    return { doc, a, b };
  }

  it('reads two grouped orbitals as two, with every part there', () => {
    const { doc, a, b } = pair();
    expect(orbitalParts(doc, a[0]).map((s) => s.id)).toEqual(a);
    expect(orbitalParts(doc, b[1]).map((s) => s.id).sort((x, y) => x - y)).toEqual(b);
  });
  it('keeps the first part of one and the second part of the other apart after the others are taken out', () => {
    const { doc, a, b } = pair();
    doc.edit('Delete', () => { doc.removeShape(a[1]); doc.removeShape(b[0]); });
    expect(orbitalParts(doc, a[0]).map((s) => s.id)).toEqual([a[0]]);
    expect(orbitalParts(doc, b[1]).map((s) => s.id)).toEqual([b[1]]);
  });
  it('keeps them apart when pasted into a drawing (each pasted part is its own orbital)', () => {
    const { doc, a, b } = pair();
    const src = extractDrawing(doc, { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([a[0], b[1]]) });
    const into = new Doc();
    const sel = insertDrawing(into, src, { x: 0, y: 0 });
    const pasted = [...sel.shapes];
    expect(pasted.length).toBe(2);
    for (const id of pasted) expect(orbitalParts(into, id).map((s) => s.id)).toEqual([id]);
    // and a second paste into the same drawing is not read with the first
    const again = [...insertDrawing(into, src, { x: 0, y: 60 }).shapes];
    for (const id of again) expect(orbitalParts(into, id).map((s) => s.id)).toEqual([id]);
  });
  it('keeps them apart through a CDXML save and open', () => {
    const { doc, a, b } = pair();
    const back = readCdxml(writeCdxml(doc, { name: 'orbitals.cdxml', textMeasure: (t, s) => t.length * s * 0.5 })).doc;
    // the shapes come back in the order they were saved: the parts of the first orbital, then the second's
    const ids = [...back.shapes.values()].filter((s) => s.orb).map((s) => s.id);
    expect(ids.length).toBe(a.length + b.length);
    back.edit('Delete', () => { back.removeShape(ids[1]); back.removeShape(ids[2]); });
    expect(orbitalParts(back, ids[0]).map((s) => s.id)).toEqual([ids[0]]);
    expect(orbitalParts(back, ids[3]).map((s) => s.id)).toEqual([ids[3]]);
  });
  it('numbers the parts of an older file as it is copied, so a copy of one part of each stays two orbitals', () => {
    const { doc, a, b } = pair();
    doc.edit('Old file', () => { for (const id of [...a, ...b]) { const o = doc.shapes.get(id)!.orb!; const { id: _gone, ...rest } = o; doc.updateShape(id, { orb: rest }); } });
    const src = extractDrawing(doc, { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([a[0], b[1]]) });
    const into = new Doc();
    const pasted = [...insertDrawing(into, src, { x: 0, y: 0 }).shapes];
    expect(pasted.length).toBe(2);
    for (const id of pasted) expect(orbitalParts(into, id).map((s) => s.id)).toEqual([id]);
    // whole orbitals copied are still read as the two they were
    const whole = extractDrawing(doc, { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([...a, ...b]) });
    const all = [...insertDrawing(new Doc(), whole, { x: 0, y: 0 }).shapes];
    expect(all.length).toBe(a.length + b.length);
  });
  it('drops an orbital number that is not a whole number of the size a file\'s ids have (CDXML)', () => {
    const tag = (id: unknown) => orbitalTag(JSON.stringify({ kind: 'p', look: 'shaded', part: 0, id }));
    expect(tag(5)?.id).toBe(5);
    expect(tag(2 ** 32 - 1)?.id).toBe(2 ** 32 - 1);
    for (const bad of [1e300, 2 ** 32, 1.5, 0, -3, '7', null]) {
      const t = tag(bad);
      expect(t).toBeDefined();
      expect(t!.id).toBeUndefined();
    }
  });
  it('drops an orbital number of that kind from a PowerPoint file too', async () => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const opts: PptxOptions = {
      async picture() { return { svg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', png: PNG, box: { x1: 0, y1: 0, x2: 10, y2: 10 } }; },
      async svgToPng() { return PNG; },
    };
    const readBack = async (ids: unknown[]) => {
      const host = new Doc();
      const deck = Deck.blank(host);
      deck.attach();
      deck.addSlide('blank');
      host.edit('Draw', () => {
        const made = putOrbital(host, { kind: 'sp3', look: 'shaded', angle: 300, size: 20 }, { x: 300, y: 300 }, undefined, 3);
        made.forEach((sid, i) => host.updateShape(sid, { orb: { ...host.shapes.get(sid)!.orb!, id: ids[i % ids.length] as number } }));
      });
      const bytes = await writePptx({ size: deck.size, master: deck.master, slides: deck.slides.map((sl, i) => ({ layout: sl.layout, doc: deck.docOf(i), notes: sl.notes })) }, opts);
      return readPptx(bytes).slides[1].contents.shapes.filter((x) => x.orb).map((x) => x.orb!.id);
    };
    expect(await readBack([9])).toEqual([9, 9]);
    expect(await readBack([1e300])).toEqual([undefined, undefined]);
    expect(await readBack([2 ** 32])).toEqual([undefined, undefined]);
    expect(await readBack([1.5])).toEqual([undefined, undefined]);
  });
  it('still reads the parts of a file that kept no orbital numbers by their order', () => {
    const { doc, a, b } = pair();
    doc.edit('Old file', () => { for (const id of [...a, ...b]) { const o = doc.shapes.get(id)!.orb!; const { id: _gone, ...rest } = o; doc.updateShape(id, { orb: rest }); } });
    expect(orbitalParts(doc, a[0]).map((s) => s.id)).toEqual(a);
    expect(orbitalParts(doc, b[1]).map((s) => s.id).sort((x, y) => x - y)).toEqual(b);
  });
});

describe('Energy diagram ▸ two pathways that drew different structures for one species', () => {
  /** A drawn structure: a chain of `n` bare carbons. */
  const drawnChain = (n: number) => {
    const d = new Doc();
    d.edit('draw', () => { chain(d, n); });
    return d.contents();
  };
  const data = (drawnA: ReturnType<typeof drawnChain>, drawnB: ReturnType<typeof drawnChain>): EnergyData => ({
    ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 200, h: 120,
    paths: [
      { name: 'A', color: '#000000', points: [{ label: 'SM', g: 0, drawn: drawnA }, { label: 'P', g: -5 }] },
      { name: 'B', color: '#ff0000', points: [{ label: 'SM', g: 0, drawn: drawnB }, { label: 'P', g: -8 }] },
    ],
  });

  it('draws each structure, and again after a redraw, without a copy left behind', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    const two = drawnChain(2), three = drawnChain(3);
    doc.edit('Energy', () => { id = putEnergy(doc, m, data(two, three), { x: 0, y: 0 }); });
    // both species structures (2 + 3 atoms)
    expect(doc.atoms.size).toBe(5);
    doc.edit('Redraw', () => { putEnergy(doc, m, data(two, three), { x: 0, y: 0 }, id); });
    expect(doc.atoms.size).toBe(5);
    expect(doc.shapes.get(id)!.frame!.atoms.length).toBe(5);
  });
  it('draws a species one pathway drew by hand and another has only file geometry for once', () => {
    const two = drawnChain(2);
    // (two carbons 1.5 angstroms apart: a skeleton or balls are drawn for them when no structure was drawn)
    const geom = [{ el: 'C', x: 0, y: 0, z: 0 }, { el: 'C', x: 1.5, y: 0, z: 0 }];
    const make = (second: EnergyData['paths'][number]['points'][number]): EnergyData => ({
      ...ENERGY_DEFAULTS, quantity: 'ΔG', unit: 'kcal/mol', w: 200, h: 120, structures: '2d',
      paths: [
        { name: 'A', color: '#000000', points: [{ label: 'SM', g: 0, drawn: two }, { label: 'P', g: -5 }] },
        { name: 'B', color: '#ff0000', points: [second, { label: 'P', g: -8 }] },
      ],
    });
    const count = (d: EnergyData) => {
      const dc = new Doc();
      dc.edit('Energy', () => { putEnergy(dc, plainMeasure(dc), d, { x: 0, y: 0 }); });
      return { atoms: dc.atoms.size, shapes: dc.shapes.size };
    };
    const alone = count(make({ label: 'SM', g: 0 }));
    const both = count(make({ label: 'SM', g: 0, geom }));
    expect(both).toEqual(alone);
    expect(alone.atoms).toBe(2);
  });
  it('still draws a species the pathways share once', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const two = drawnChain(2);
    doc.edit('Energy', () => { putEnergy(doc, m, data(two, two), { x: 0, y: 0 }); });
    expect(doc.atoms.size).toBe(2);
  });
});
