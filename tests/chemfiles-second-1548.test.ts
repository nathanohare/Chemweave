// The drawing comparison (chemweave compare), the command line's figures and Word figures, and ChemDraw
// files: what was missed, lost or read wrongly. Every file is made up here from CDXML's documented
// attributes, with textbook molecules (ethane, ethene, butane). The expected places, angles and colors
// are the numbers given to the drawing (they are inputs, not chemistry data); red is #ff0000 and
// "#f00" is short for it (CSS Color Module Level 4, "Named Colors" and "The RGB Hexadecimal Notations").

import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Doc, type Arrow, type Shape } from '../src/model';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { compareObjects, drawnObjects } from '../src/cli/compare';
import { addFigure } from '../src/cli/figures';
import { installDom } from '../src/cli/engine';
import { readOffice } from '../src/cli/office';
import { FIGURE_TOOLS } from '../src/cli/figure-tools';
import { writeDrawing, type Drawing } from '../src/cli/ops';
import { run } from '../src/cli/main';
import { shapeBox } from '../src/objects';
import { makePin } from '../src/chem/pins';
import { pptxOptionsWith } from '../src/io/office-options';
import { emptyTable, insertColumn, insertRow } from '../src/table';

installDom();
const read = (xml: string) => readCdxml(xml).doc;
const again = (d: Doc) => read(writeCdxml(d));
const file = (inner: string) => `<?xml version="1.0" encoding="UTF-8" ?><CDXML BondLength="30" LineWidth="1" BoldWidth="2" LabelSize="10" LabelFont="3" LabelFace="96"><fonttable><font id="3" charset="iso-8859-1" name="Arial"/></fonttable><page id="1" BoundingBox="0 0 500 500">${inner}</page></CDXML>`;

const ARROW = { tail: { x: 100, y: 100 }, head: { x: 200, y: 100 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 10, headWidth: 3 };
const arrow = (o: Partial<Arrow> = {}) => { const d = new Doc(); d.edit('Arrow', () => d.addArrow({ ...ARROW, ...o } as Omit<Arrow, 'id'>)); return d; };
const shape = (o: Partial<Shape>) => { const d = new Doc(); d.edit('Shape', () => d.addShape({ x1: 100, y1: 100, x2: 150, y2: 140, ...o } as Omit<Shape, 'id'>)); return d; };
const compare = async (a: Doc, b: Doc) => compareObjects(await drawnObjects(a, false), await drawnObjects(b, false)).rows[0];

describe('comparing a drawing with a copy', () => {
  const S = [{ x: 0.3, y: 0.4 }, { x: 0.7, y: -0.4 }];
  it('an S-shaped arrow that came back straight or bent another way is changed', async () => {
    expect((await compare(arrow({ bez: S }), arrow())).status).toBe('changed');
    expect((await compare(arrow({ bez: S }), arrow({ bez: S.map((p) => ({ x: p.x, y: -p.y })) }))).status).toBe('changed');
    expect((await compare(arrow({ elbow: true, head: { x: 200, y: 160 } }), arrow({ head: { x: 200, y: 160 } }))).status).toBe('changed');
    // the same line, a hair away, or drawn from its other end
    expect((await compare(arrow({ bez: S }), arrow({ bez: S.map((p) => ({ x: p.x + 0.001, y: p.y })) }))).status).toBe('same');
    const back = arrow({ tail: ARROW.head, head: ARROW.tail, headStyle: 'none', tailStyle: 'full', bez: [{ x: 0.3, y: 0.4 }, { x: 0.7, y: -0.4 }] });
    expect((await compare(arrow({ bez: S }), back)).status).toBe('same');
    // control points along the arrow bend nothing
    expect((await compare(arrow({ bez: [{ x: 0.5, y: 0 }] }), arrow())).status).toBe('same');
    expect((await compare(arrow({ head: { x: 40, y: 30 } }), arrow({ head: { x: 40, y: 30 }, bez: [{ x: 0.3, y: 0 }, { x: 0.7, y: 0 }] }))).status).toBe('same');
    // its box holds the whole curve
    const [o] = await drawnObjects(arrow({ bez: S }), false);
    expect(o.box.y2 - o.box.y1).toBeGreaterThan(5);
  });

  it('an arc stored from its other end is the same, and one that bulges the other way is not', async () => {
    const one = arrow({ sweep: 1.2 });
    const turned = { tail: ARROW.head, head: ARROW.tail };
    expect((await compare(one, arrow({ ...turned, headStyle: 'none', tailStyle: 'full', sweep: -1.2 }))).status).toBe('same');
    expect((await compare(one, arrow({ ...turned, headStyle: 'none', tailStyle: 'full', sweep: 1.2 }))).status).toBe('changed');
    // with a head at both ends, level or not
    for (const head of [{ x: 200, y: 100 }, { x: 200, y: 100.02 }, { x: 200, y: 160 }]) {
      const two = { headStyle: 'full', tailStyle: 'full', head } as const;
      expect((await compare(arrow({ ...two, sweep: 1.2 }), arrow({ ...two, tail: head, head: ARROW.tail, sweep: -1.2 }))).status).toBe('same');
      expect((await compare(arrow({ ...two, sweep: 1.2 }), arrow({ ...two, tail: head, head: ARROW.tail, sweep: 1.2 }))).status).toBe('changed');
    }
  });

  it('a symbol, or a bracket, that became another one is changed', async () => {
    expect((await compare(shape({ kind: 'symbol', symbol: 'CirclePlus' }), shape({ kind: 'symbol', symbol: 'CircleMinus' }))).status).toBe('changed');
    const b = { kind: 'bracket', x2: 100, y2: 180 } as const;
    expect((await compare(shape({ ...b, bracket: 'square' }), shape({ ...b, bracket: 'round' }))).status).toBe('changed');
    expect((await compare(shape({ ...b, bracket: 'square' }), shape({ ...b, bracket: 'square', pair: true }))).status).toBe('changed');
  });

  it('a mirrored line, or a bracket that opens the other way, is changed', async () => {
    expect((await compare(shape({ kind: 'line' }), shape({ kind: 'line', y1: 140, y2: 100 }))).status).toBe('changed');
    expect((await compare(shape({ kind: 'line' }), shape({ kind: 'line', x1: 150, y1: 140, x2: 100, y2: 100 }))).status).toBe('same');
    expect((await compare(shape({ kind: 'line', y2: 100 }), shape({ kind: 'line', y2: 99.9 }))).status).toBe('same');
    // a lone pair, or a radical ion's dot and sign, along another line
    const two = { kind: 'symbol', x1: 100, y1: 100, x2: 110, y2: 110 } as const, other = { y1: 110, y2: 100 }, ends = { x1: 110, y1: 110, x2: 100, y2: 100 };
    for (const symbol of ['LonePair', 'RadicalCation'] as const) expect((await compare(shape({ ...two, symbol }), shape({ ...two, ...other, symbol }))).status).toBe('changed');
    expect((await compare(shape({ ...two, symbol: 'LonePair' }), shape({ ...two, ...ends, symbol: 'LonePair' }))).status).toBe('same');
    expect((await compare(shape({ ...two, symbol: 'RadicalCation' }), shape({ ...two, ...ends, symbol: 'RadicalCation' }))).status).toBe('changed');
    const b = { kind: 'bracket', bracket: 'square', x1: 100, x2: 100 } as const;
    expect((await compare(shape({ ...b, y1: 100, y2: 180 }), shape({ ...b, y1: 180, y2: 100 }))).status).toBe('changed');
  });

  it('a shape whose gradient, pattern or transparency was lost is changed', async () => {
    const star = { kind: 'geo', geo: 'star5', filled: true, fillColor: '#ff0000' } as const;
    for (const more of [{ transparency: 0.5 }, { pattern: 'hatch' }, { shadow: true }, { fill: 'faded', fade: 500 }] as const) expect((await compare(shape({ ...star, ...more }), shape(star))).status).toBe('changed');
    const fade = { ...star, fill: 'gradient', fill2: '#0000ff' } as const;
    expect((await compare(shape({ ...fade, gradAngle: 0 }), shape({ ...fade, gradAngle: 90 }))).status).toBe('changed');
    expect((await compare(shape(fade), shape({ ...fade, fill2: '#00ff00' }))).status).toBe('changed');
  });
});

describe('figures made on the command line', () => {
  let dir = '';
  const at = (name: string) => join((dir ||= mkdtempSync(join(tmpdir(), 'chemweave-second-'))), name);
  afterEach(() => { vi.restoreAllMocks(); if (dir) rmSync(dir, { recursive: true, force: true }); dir = ''; });

  it('an energy diagram\'s pathway takes a color by name or in short, and says what is none', async () => {
    const paths = (color: string) => ({ paths: [{ color, levels: [{ label: 'A', energy: 0 }, { label: 'B', energy: 20 }] }] });
    for (const c of ['red', '#f00', '#FF0000']) {
      const d = new Doc();
      await addFigure(d, 'energy', paths(c));
      const xml = writeCdxml(d);
      expect(xml).not.toContain('NaN');
      expect([...again(d).shapes.values()].find((s) => s.energy)!.energy!.paths[0].color).toBe('#ff0000');
    }
    await expect(addFigure(new Doc(), 'energy', paths('reddish'))).rejects.toThrow('is a color');
  });

  it('a Newman projection starts at the corner it is given, with its structure', async () => {
    const d = new Doc();
    await addFigure(d, 'newman', { smiles: 'CCCC', at: { x: 50, y: 200 } });
    const top = Math.min(...[...d.shapes.values()].map((s) => shapeBox(s).y1), ...[...d.atoms.values()].map((a) => a.y));
    expect(top).toBeCloseTo(200, 0);
  }, 60_000);

  it('a figure\'s structure added to a record is a second structure, not part of the record\'s compound', async () => {
    // (a salt: its ions stay one record, with its name)
    writeFileSync(at('x.smi'), '[Na+].CC(=O)[O-] sodium acetate\n');
    const add = FIGURE_TOOLS.find((t) => t.name === 'add_figure')!;
    const put = (input: string, output: string) => add.run({ type: 'newman', settings: { smiles: 'CCCC' }, input: at(input), output: at(output), preview: false });
    await put('x.smi', 'out.smi');
    const lines = readFileSync(at('out.smi'), 'utf8').trim().split('\n').map((l) => l.split('\t'));
    expect(lines.map((l) => l[1])).toEqual(['sodium acetate', 'Newman projection structure']);
    expect(lines[0][0].split('.')).toHaveLength(2);
    expect(lines[1][0]).toBe('CCCC');
    // (an SD record keeps its data fields, and the figure's structure gets none)
    const mol = 'ethane\n\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\n    1.5000    0.0000    0.0000 C   0  0\n  1  2  1  0\nM  END\n';
    writeFileSync(at('x.sdf'), `${mol}> <Note>\nkept\n\n$$$$\n`);
    await put('x.sdf', 'out.sdf');
    const records = readFileSync(at('out.sdf'), 'utf8').split('$$$$\n').filter(Boolean);
    expect(records).toHaveLength(2);
    expect(records[0]).toMatch(/^ethane\n[^]*> <Note>\nkept\n/);
    expect(records[1]).not.toContain('<Note>');
    // (its chiral flag, 1 on the counts line, stays the record's own, and its atoms keep their order; BIOVIA CTfile Formats)
    const flagged = 'bromochlorofluoromethanol\n\n\n  5  4  0  0  1  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\n    1.5000    0.0000    0.0000 O   0  0\n   -1.5000    0.0000    0.0000 F   0  0\n    0.0000    1.5000    0.0000 Cl  0  0\n    0.0000   -1.5000    0.0000 Br  0  0\n  1  2  1  1\n  1  3  1  0\n  1  4  1  0\n  1  5  1  0\nM  END\n';
    writeFileSync(at('flag.sdf'), `${flagged}> <Note>\nkept\n\n$$$$\n`);
    const said = JSON.stringify(await put('flag.sdf', 'flag-out.sdf'));
    expect(said).not.toContain('could not be kept');
    const two = readFileSync(at('flag-out.sdf'), 'utf8').split('$$$$\n').filter(Boolean).map((r) => r.split('\n'));
    expect(two[0].slice(4, 9).map((l) => l.trim().split(/\s+/)[3])).toEqual(['C', 'O', 'F', 'Cl', 'Br']);
    expect(two.map((r) => Number(r[3].slice(12, 15)))).toEqual([1, 0]);
  }, 60_000);

  it('draw does not write a binary file to a terminal', async () => {
    const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true), out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const was = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    try {
      expect(await run(['draw', 'CCO', '-o', '-', '--to', 'cdx'])).toBe(2);
      expect(out).not.toHaveBeenCalled();
      expect(err.mock.calls.join()).toContain('is not text');
    } finally { if (was) Object.defineProperty(process.stdout, 'isTTY', was); else delete (process.stdout as { isTTY?: boolean }).isTTY; }
  });

  it('looking at one slide draws only that slide\'s charts', async () => {
    const { writePptx } = await import('../src/io/pptx-write');
    const { defaultMaster, WIDE } = await import('../src/deck/deck');
    const chart = async () => { const d = new Doc(); await addFigure(d, 'chart', { kind: 'column', data: [['A', 'B'], ['x', 1]] }); return d; };
    const deck = { size: WIDE, master: defaultMaster(), slides: [{ layout: 'blank', doc: await chart(), notes: '' }, { layout: 'blank', doc: await chart(), notes: '' }] };
    const png = new Uint8Array([137, 80, 78, 71]);
    const bytes = await writePptx(deck, pptxOptionsWith({ png: async () => png, svgToPng: async () => png, chemdraw: () => false }));
    const pictures = async (wanted?: (k: number) => boolean) => (await readOffice('two.pptx', bytes, 'two', [], wanted)).map((d) => [...d!.doc.shapes.values()].find((s) => s.chart)!.src!.length);
    const all = await pictures(), second = await pictures((k) => k === 1);
    expect(second[1]).toBe(all[1]);
    expect(second[0]).toBeLessThan(all[0]); // (the blank picture the reader gives it)
  });

  it('a Word figure turned or flipped in Word says so when it is written as anything else', async () => {
    const d: Drawing = { name: 'a', doc: arrow(), figureTransform: { scale: 0.5, rot: 90, flipH: true } };
    for (const f of ['svg', 'cdxml', 'cdx', 'pdf'] as const) expect((await writeDrawing(d, f)).notes.join()).toContain('scaled to 50%, rotated by 90°, flipped horizontally');
    for (const still of [{ scale: 1, rot: 0 }, { rot: 0.01 }, { rot: -360 }]) expect((await writeDrawing({ ...d, figureTransform: still }, 'svg')).notes).toEqual([]);
    expect((await writeDrawing({ ...d, figureTransform: { rot: 450 } }, 'svg')).notes.join()).toContain('rotated by 90°');
    // a flip shows the mirror image of a stereocenter: a chemistry file has the one drawn
    const w = new Doc();
    w.edit('Draw', () => { const c = w.addAtom(0, 0).id; for (const [x, y, z, display] of [[20, 0, 9, 'wedge'], [-10, 17, 17, 'solid'], [-10, -17, 8, 'solid']] as const) w.addBond(c, w.addAtom(x, y, z).id, 1, display); });
    for (const f of ['mol', 'smi', 'ket'] as const) expect((await writeDrawing({ name: 'a', doc: w, figureTransform: { flipH: true } }, f)).notes.join()).toContain('not the mirror image');
  });
});

describe('a ChemDraw file', () => {
  it('keeps the color, dashes and weight a design shape was given in another program', () => {
    const star = shape({ kind: 'geo', geo: 'star5', filled: true, fillColor: '#ff0000', color: '#000000' });
    const xml = writeCdxml(star);
    // (untouched, it comes back as it was)
    expect([...read(xml).shapes.values()][0]).toMatchObject({ geo: 'star5', fillColor: '#ff0000' });
    const x = new DOMParser().parseFromString(xml, 'application/xml');
    const table = x.querySelector('colortable')!;
    const blue = x.createElement('color');
    for (const [k, v] of [['r', '0'], ['g', '0'], ['b', '1']]) blue.setAttribute(k, v);
    table.appendChild(blue);
    const index = String(table.children.length + 1);
    const [fill, line] = [...x.querySelectorAll('curve')];
    fill.setAttribute('color', index);
    line.setAttribute('CurveType', String(Number(line.getAttribute('CurveType')) | 2));
    line.setAttribute('LineWidth', '3');
    const s = [...read(new XMLSerializer().serializeToString(x)).shapes.values()][0];
    expect(s).toMatchObject({ geo: 'star5', fillColor: '#0000ff', dashed: true, lineWidth: 3 });
    // only its outline given the color: the fill, in the outline's color till now, stays
    const plain = new DOMParser().parseFromString(writeCdxml(shape({ kind: 'geo', geo: 'star5', filled: true, color: '#ff0000' })), 'application/xml');
    plain.querySelector('colortable')!.appendChild(plain.importNode(blue, true));
    plain.querySelectorAll('curve')[1].setAttribute('color', String(plain.querySelector('colortable')!.children.length + 1));
    expect([...read(new XMLSerializer().serializeToString(plain)).shapes.values()][0]).toMatchObject({ color: '#0000ff', fillColor: '#ff0000' });
  });

  it('keeps a design shape without its fill, or with its curves in another order, as another program left them', () => {
    const xml = writeCdxml(shape({ kind: 'geo', geo: 'star5', filled: true, fillColor: '#ff0000', color: '#000000', lineWidth: 3 }));
    const after = (change: (fill: Element, line: Element) => void) => {
      const x = new DOMParser().parseFromString(xml, 'application/xml');
      const [fill, line] = [...x.querySelectorAll('curve')];
      change(fill, line);
      return [...read(new XMLSerializer().serializeToString(x)).shapes.values()][0];
    };
    expect(after(() => {})).toMatchObject({ geo: 'star5', filled: true, fillColor: '#ff0000', lineWidth: 3 });
    expect(after((fill) => fill.remove())).toMatchObject({ geo: 'star5', filled: false, color: '#000000' });
    expect(after((fill) => { fill.removeAttribute('FillType'); fill.setAttribute('CurveType', '1'); })).toMatchObject({ geo: 'star5', filled: false, color: '#000000' });
    expect(after((fill, line) => { fill.before(line); })).toMatchObject({ filled: true, fillColor: '#ff0000', color: '#000000' });
    // (2 is the file's bold line, 1 its plain one)
    expect(after((_, line) => line.setAttribute('LineWidth', '2')).lineWidth).toBe(2);
    expect(after((_, line) => line.setAttribute('LineWidth', '1')).lineWidth ?? 1).toBe(1);
    expect(after((_, line) => line.removeAttribute('LineWidth')).lineWidth ?? 1).toBe(1);
    // (ChemDraw goes by FillType, whatever CurveType still says)
    expect(after((fill) => fill.setAttribute('FillType', 'None'))).toMatchObject({ filled: false });
  });

  it('keeps an arrow pinned to a structure in a table cell', () => {
    const d = new Doc();
    d.edit('Table', () => {
      d.addShape({ kind: 'table', x1: 20, y1: 20, x2: 20, y2: 20, table: emptyTable(2, 2, 100) } as Omit<Shape, 'id'>);
    });
    const t = [...d.shapes.values()][0];
    let a = 0;
    d.edit('Draw', () => { a = d.addAtom(t.x1 + 30, t.y1 + 12, 8).id; const b = d.addAtom(t.x1 + 50, t.y1 + 12, 6).id; d.addBond(a, b); const p = { x: t.x1 + 30, y: t.y1 + 12 }; d.addArrow({ ...ARROW, tail: p, pin: { tail: makePin(d, 'atom', [a], p)! } } as Omit<Arrow, 'id'>); });
    const xml = writeCdxml(d);
    expect(new DOMParser().parseFromString(xml, 'application/xml').querySelectorAll('table n').length).toBe(2);
    const back = read(xml);
    const pin = [...back.arrows.values()][0].pin;
    expect(pin?.tail && back.atoms.get(pin.tail.ref[0])?.z).toBe(8);
  });

  it('keeps a reaction set by hand the right way round when its structures trade table cells, or one leaves the table', () => {
    const d = new Doc();
    d.edit('Table', () => { d.addShape({ kind: 'table', x1: 20, y1: 20, x2: 20, y2: 20, table: emptyTable(2, 2, 100) } as Omit<Shape, 'id'>); });
    const t = [...d.shapes.values()][0];
    // (methanol and methylamine)
    const put = (col: number, z: number) => { const a = d.addAtom(t.x1 + 100 * col + 30, t.y1 + 12, z).id; d.addBond(a, d.addAtom(t.x1 + 100 * col + 50, t.y1 + 12, 6).id); return a; };
    d.edit('Draw', () => { const o = put(0, 8), n = put(1, 7); d.addArrow({ ...ARROW, tail: { x: 100, y: 200 }, head: { x: 200, y: 200 }, step: { reactants: [`a${o}`], products: [`a${n}`], above: [], below: [], manual: true } } as Omit<Arrow, 'id'>); });
    const roles = (doc: Doc) => { const s = [...doc.arrows.values()][0].step; const of = (l?: string[]) => (l ?? []).map((r) => [...doc.fragmentOf(Number(r.slice(1)))].map((i) => doc.atoms.get(i)!.z).find((z) => z !== 6)); return [of(s?.reactants), of(s?.products)]; };
    const one = (doc: Doc, z: number) => new Set(doc.fragmentOf([...doc.atoms.values()].find((a) => a.z === z)!.id));
    const saved = writeCdxml(d);
    expect(roles(read(saved))).toEqual([[8], [7]]);
    const swapped = read(saved);
    swapped.edit('Swap', () => { const o = one(swapped, 8), n = one(swapped, 7); swapped.moveAtoms(o, 100, 0); swapped.moveAtoms(n, -100, 0); });
    const once = again(swapped);
    expect(roles(once)).toEqual([[8], [7]]);
    expect([...one(once, 8)].every((i) => once.atoms.get(i)!.x > 110)).toBe(true);
    const out = read(saved);
    out.edit('Out', () => { out.moveAtoms(one(out, 8), 0, 150); });
    expect(roles(again(out))).toEqual([[8], [7]]);
  });

  it('keeps a reaction set by hand when a row or a column is added to the table its structures are in', () => {
    const d = new Doc();
    d.edit('Table', () => { d.addShape({ kind: 'table', x1: 20, y1: 20, x2: 20, y2: 20, table: emptyTable(2, 2, 100) } as Omit<Shape, 'id'>); });
    const t = [...d.shapes.values()][0];
    const put = (col: number, z: number) => { const a = d.addAtom(t.x1 + 100 * col + 30, t.y1 + 12, z).id; d.addBond(a, d.addAtom(t.x1 + 100 * col + 50, t.y1 + 12, 6).id); return a; };
    d.edit('Draw', () => { const o = put(0, 8), n = put(1, 7); d.addArrow({ ...ARROW, tail: { x: 100, y: 200 }, head: { x: 200, y: 200 }, step: { reactants: [`a${o}`], products: [`a${n}`], above: [], below: [], manual: true } } as Omit<Arrow, 'id'>); });
    const heads = (doc: Doc) => { const s = [...doc.arrows.values()][0].step!; return [s.reactants, s.products].map((l) => l.map((r) => [...doc.fragmentOf(Number(r.slice(1)))].map((i) => doc.atoms.get(i)!.z).find((z) => z !== 6))); };
    for (const add of [insertRow, insertColumn]) {
      const back = read(writeCdxml(d));
      back.edit('Insert', () => { const s = [...back.shapes.values()].find((x) => x.table)!; back.updateShape(s.id, { table: add(s.table!, 2) }); });
      expect(heads(again(back)), add.name).toEqual([[8], [7]]);
    }
  });

  it('names what a table reaction has above its arrow as the file did, also text with no id, and keeps the step\'s other arrows', () => {
    const cellFor = (id: number, col: number, frag: string) => `<page id="${id}" BoundingBox="${100 * col} 0 ${100 * col + 100} 40">${frag}</page>`;
    const label = (t: string) => `<fragment id="80"><n id="81" p="250 180" NodeType="Fragment" NeedsClean="yes"><t${t} p="240 184" BoundingBox="240 175 265 185"><s font="3" size="10" face="96">DMAP</s></t></n></fragment>`;
    for (const t of ['', ' id="82"']) for (const named of ['80', '81']) {
      const src = file(`<table id="60" BoundingBox="100 100 300 140">${cellFor(61, 0, '<fragment id="9"><n id="5" p="30 20" Element="8"/><n id="6" p="60 20"/><b id="7" B="5" E="6"/></fragment>')}${cellFor(62, 1, '<fragment id="20"><n id="21" p="130 20" Element="7"/><n id="22" p="160 20"/><b id="23" B="21" E="22"/></fragment>')}</table>${label(t)}<arrow id="30" Head3D="300 200 0" Tail3D="200 200 0" ArrowheadHead="Full"/><arrow id="90" Head3D="300 210 0" Tail3D="200 210 0" ArrowheadHead="Full"/><scheme id="50"><step id="51" ReactionStepReactants="9" ReactionStepProducts="20" ReactionStepArrows="30 90" ReactionStepObjectsAboveArrow="${named}"/></scheme>`);
      const d = read(src);
      const step = [...d.arrows.values()].find((r) => r.step)!.step!;
      expect(step.above).toHaveLength(1);
      d.edit('Type', () => { const s = [...d.shapes.values()].find((x) => x.table)!; d.updateShape(s.id, { x1: s.x1 + 1, x2: s.x2 + 1 }); });
      const st = new DOMParser().parseFromString(writeCdxml(d), 'application/xml').querySelector('step')!;
      expect([st.getAttribute('ReactionStepObjectsAboveArrow'), st.getAttribute('ReactionStepArrows')], `${t} ${named}`).toEqual([named, '30 90']);
      const back = [...again(d).arrows.values()].find((r) => r.step)!.step!;
      expect([back.reactants.length, back.products.length, back.above.length]).toEqual([1, 1, 1]);
      expect(back.above[0]).toMatch(/^c/);
    }
  });

  it('keeps the hidden structure of an abbreviation of its own when its charge is changed', () => {
    const src = file('<fragment id="2"><n id="5" p="100 100"/><n id="6" p="130 100" NodeType="Nickname" GenericNickname="MyLig"><fragment id="7"><n id="8" p="130 100"/><n id="9" p="160 100" Element="7"/><n id="10" p="100 100" NodeType="ExternalConnectionPoint"/><b id="11" B="8" E="9"/><b id="12" B="10" E="8"/></fragment><t p="126 104" BoundingBox="126 95 150 105"><s font="3" size="10" face="96">MyLig</s></t></n><b id="13" B="5" E="6"/></fragment>');
    const d = read(src);
    d.edit('Charge', () => { d.updateAtom([...d.atoms.values()].find((a) => a.label === 'MyLig')!.id, { charge: 1 }); });
    const n = new DOMParser().parseFromString(writeCdxml(d), 'application/xml').querySelector('n[id="6"]')!;
    expect(n.getAttribute('NodeType')).toBe('Nickname');
    expect(n.querySelectorAll('fragment n').length).toBe(3);
  });

  it('gives a new atom no id an attachment point names, and drops the point once its atoms are deleted', () => {
    const src = file('<fragment id="2"><n id="5" p="100 100"/><n id="6" p="130 100"/><n id="9" p="115 80" NodeType="MultiAttachment" Attachments="5 13"/><n id="10" p="115 50" Element="26"/><b id="11" B="5" E="6"/><b id="12" B="9" E="10"/></fragment>');
    const d = read(src);
    d.edit('Draw', () => { d.addAtom(200, 100, 8); });
    const ids = [...new DOMParser().parseFromString(writeCdxml(d), 'application/xml').querySelectorAll('[id]')].map((e) => e.getAttribute('id'));
    expect(ids).not.toContain('13');
    d.edit('Delete', () => { for (const id of [5, 10]) d.removeAtom(id); });
    const xml = writeCdxml(d);
    expect(xml).not.toContain('MultiAttachment');
    expect(xml).not.toMatch(/ (?:B|E)="(?:5|9|10)"/);
  });

  it('keeps an attachment point whose atoms it can\'t find', () => {
    const src = file('<fragment id="2"><n id="5" p="100 100"/><n id="6" p="130 100"/><n id="9" p="115 80" NodeType="MultiAttachment" Attachments="5"/><n id="10" p="115 50" Element="26"/><b id="11" B="5" E="6"/><b id="12" B="9" E="10"/></fragment>');
    const d = read(src);
    d.edit('Move', () => d.moveAtoms(new Set([5, 6]), 1, 0));
    const x = new DOMParser().parseFromString(writeCdxml(d), 'application/xml');
    expect(x.querySelector('n[id="9"]')).not.toBeNull();
    expect(x.querySelector('b[id="12"]')).not.toBeNull();
  });

  it('keeps reagent text saved as a lone label in its reaction step', () => {
    const src = file('<fragment id="2"><n id="5" p="50 100"/><n id="6" p="80 100"/><b id="7" B="5" E="6"/></fragment><fragment id="40"><n id="41" p="150 80" NodeType="Fragment" NeedsClean="yes"><t id="42" p="140 84" BoundingBox="140 75 165 85"><s font="3" size="10" face="96">DMAP</s></t></n></fragment><arrow id="30" Head3D="200 100 0" Tail3D="100 100 0" ArrowheadHead="Full"/><fragment id="20"><n id="21" p="230 100"/><n id="22" p="260 100"/><b id="23" B="21" E="22" Order="2"/></fragment><scheme id="50"><step id="51" ReactionStepReactants="2" ReactionStepProducts="20" ReactionStepArrows="30" ReactionStepObjectsAboveArrow="40"/></scheme>');
    const d = read(src);
    const text = [...d.captions.values()].find((c) => c.runs.map((r) => r.text).join('') === 'DMAP')!;
    expect([...d.arrows.values()][0].step!.above).toEqual([`c${text.id}`]);
    // (a step may name the label's node instead)
    const node = read(src.replace('AboveArrow="40"', 'AboveArrow="41"'));
    expect([...node.arrows.values()][0].step!.above).toEqual([`c${text.id}`]);
  });

  it('opens with a shape whose settings hold something that is no number', () => {
    const xml = writeCdxml(shape({ kind: 'geo', geo: 'star5', filled: true, fillColor: '#ff0000', color: '#000000' } as Partial<Shape>));
    const bad = xml.replace(/(&quot;line&quot;:\[\d+,&quot;#000000&quot;),\d+/, '$1,{&quot;toString&quot;:1,&quot;valueOf&quot;:1}');
    expect(bad).not.toBe(xml);
    expect(read(bad).shapes.size).toBe(1);
  });

  it('takes the outer line of an icon with holes for its outline', async () => {
    await (await import('../src/design/icons')).loadIcons();
    const xml = writeCdxml(shape({ kind: 'geo', geo: 'icon:alert-circle', filled: true, fillColor: '#ff0000', color: '#000000', lineWidth: 1.5 } as Partial<Shape>));
    const x = new DOMParser().parseFromString(xml, 'application/xml'), curves = [...x.querySelectorAll('curve')];
    const wide = (c: Element) => { const b = c.getAttribute('BoundingBox')!.split(' ').map(Number); return Math.abs(b[2] - b[0]); };
    const lines = curves.filter((c) => !c.hasAttribute('FillType')), outer = lines.reduce((m, c) => (wide(c) > wide(m) ? c : m));
    const table = x.querySelector('colortable')!, blue = x.createElement('color');
    for (const [k, v] of [['r', '0'], ['g', '0'], ['b', '1']]) blue.setAttribute(k, v);
    table.appendChild(blue);
    outer.setAttribute('color', String(table.children.length + 1));
    expect([...read(new XMLSerializer().serializeToString(x)).shapes.values()][0].color).toBe('#0000ff');
  });

  it('opens with a curved arrow whose settings are damaged', () => {
    for (const v of ['null', '3', '[]', '"x"']) {
      const src = file(`<curve id="30" CurveType="8" CurvePoints="100 100 100 100 120 80 180 120 200 100 200 100"><objecttag TagType="String" Name="Chem Illustrator arrow" Value="${v.replace(/"/g, '&quot;')}"/></curve>`);
      expect(read(src).arrows.size).toBe(1);
    }
  });
});
