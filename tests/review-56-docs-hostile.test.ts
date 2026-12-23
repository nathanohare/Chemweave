// Made-up files that asked for far more work than their size: spreadsheets whose names use other names many
// times over (in many cells), and SVG pictures full of openings with no end. The work is counted, not only
// timed; and ordinary files must give what they gave before.

import { describe, it, expect, vi } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { keyOf } from '../src/sheet/refs';
import { keepFileValues, fileValues } from '../src/io/xlsx-cached';
import { Doc } from '../src/model';
import { drawingSvg } from '../src/io/clipboard';
import { withoutDrawing, svgWithDrawing, drawingInSvg } from '../src/io/picture-drawing';

// Formulas read (tokenize calls), counted; past `cap` a read fails at once, so slow code fails this test quickly.
const reads = vi.hoisted(() => ({ n: 0, cap: Infinity }));
vi.mock('../src/sheet/formula', async (orig) => {
  const real = await orig<typeof import('../src/sheet/formula')>();
  return { ...real, tokenize: (...a: Parameters<typeof real.tokenize>) => { if (++reads.n > reads.cap) throw new Error('too many formulas read'); return real.tokenize(...a); } };
});

/** A workbook whose cells B1, B2 … each use a name that uses the next `each` times over, `deep` names deep (the last is =S!$A$1). */
function nested(cells: number, each: number, deep: number) {
  // no source needed: spreadsheet formula text, not chemistry. LENB is a function Chemweave does not know,
  // so each cell's own result is an error and the value from the file is kept.
  const wb = new Workbook(['S']), s = wb.sheets[0];
  wb.build(() => { s.setInput(0, 0, '7'); for (let i = 0; i < cells; i++) s.setInput(i, 1, '=LENB(5)*Lvl_1'); });
  for (let d = 1; d < deep; d++) wb.names.push({ name: `Lvl_${d}`, formula: '=' + Array(each).fill(`Lvl_${d + 1}`).join('+') });
  wb.names.push({ name: `Lvl_${deep}`, formula: '=S!$A$1' });
  return { wb, s, values: new Map([[s, new Map(Array.from({ length: cells }, (_, i) => [keyOf(i, 1), { v: i + 1 }] as const))]]) };
}

describe('values kept from an Excel file whose names use other names', () => {
  it('keeps a limited number of readings for sheets that each have a name of their own', () => {
    // (400 sheets with a name of their own, and a name of the workbook that uses 1,000 others: 400,000 readings)
    const sheets = Array.from({ length: 400 }, (_, i) => `S${i + 1}`), wb = new Workbook(sheets);
    wb.build(() => wb.sheets.forEach((s) => { s.setInput(0, 0, '7'); s.setInput(0, 1, '=LENB(5)*Wide'); }));
    for (let i = 0; i < 1000; i++) wb.names.push({ name: `One_${i}`, formula: '=S1!A1' });
    wb.names.push({ name: 'Wide', formula: '=' + Array.from({ length: 1000 }, (_, i) => `One_${i}`).join('+') });
    for (const s of wb.sheets) wb.names.push({ name: 'Own', formula: '=S1!A1', sheet: s });
    keepFileValues(wb, new Map(wb.sheets.map((s) => [s, new Map([[keyOf(0, 1), { v: 5 }]])])) as never);
    const of = fileValues(wb);
    const reader = vi.spyOn(Map.prototype, 'set');
    let kept = 0;
    try { for (const s of wb.sheets) of(s, keyOf(0, 1)); kept = reader.mock.calls.length; } finally { reader.mockRestore(); }
    expect(of(wb.sheets[0], keyOf(0, 1))).toBe(5);
    expect(kept).toBeLessThan(1_500_000);
  }, 60_000);
  it('reads each name once, however many cells use it and however often it is used', () => {
    // (three levels of 40: 65,000 names looked through for each cell, before; and five of 100, past the most read)
    for (const [each, deep] of [[40, 4], [100, 5]] as const) {
      const cells = 3000;
      const { wb, s, values } = nested(cells, each, deep);
      reads.n = 0; reads.cap = 4 * (cells + deep);
      try {
        keepFileValues(wb, values as never);
        const of = fileValues(wb);
        const got = [0, 1, cells - 1].map((i) => of(s, keyOf(i, 1)));
        for (let i = 0; i < cells; i++) of(s, keyOf(i, 1));
        expect(reads.n).toBeLessThanOrEqual(2 * (cells + deep));
        expect(got).toEqual([1, 2, cells]);
      } finally { reads.cap = Infinity; }
    }
  }, 60_000);

  it('still lets a value go when a cell read through the names changes, or a name is given another meaning', () => {
    const change: ((wb: Workbook) => void)[] = [
      (wb) => wb.sheets[0].setInput(0, 0, '8'),
      (wb) => { wb.names[2].formula = '=S!$A$2'; },
      // (a sheet's own name wins over the workbook's)
      (wb) => { wb.names.push({ name: 'Lvl_2', formula: '=S!$A$1', sheet: wb.sheets[0] }); },
    ];
    for (const f of [null, ...change]) {
      const { wb, s, values } = nested(2, 3, 3);
      keepFileValues(wb, values as never);
      f?.(wb);
      const of = fileValues(wb);
      expect([of(s, keyOf(0, 1)), of(s, keyOf(1, 1))]).toEqual(f ? [undefined, undefined] : [1, 2]);
    }
  });

  it('lets a value go when a name reads, through another formula, a kept value that is no longer good', () => {
    const wb = new Workbook(['S']), s = wb.sheets[0];
    wb.build(() => { s.setInput(0, 0, '7'); s.setInput(1, 0, '=LENB(A1)'); s.setInput(2, 0, '=A2+1'); s.setInput(0, 1, '=LENB(5)*Far'); s.setInput(1, 1, '=LENB(6)*Far'); });
    wb.names.push({ name: 'Far', formula: '=S!$A$3' });
    keepFileValues(wb, new Map([[s, new Map([[keyOf(1, 0), { v: 1 }], [keyOf(0, 1), { v: 2 }], [keyOf(1, 1), { v: 3 }]])]]));
    const all = () => { const of = fileValues(wb); return [of(s, keyOf(0, 1)), of(s, keyOf(1, 1))]; };
    expect(all()).toEqual([2, 3]);
    s.setInput(0, 0, '8');
    expect(all()).toEqual([undefined, undefined]);
  });
});

describe('formulas and names looked through again and again when a workbook is saved', () => {
  /** What `fileValues` gives for the cells of column B, and how many formulas were read for it. */
  const saved = (wb: Workbook, cells: number) => {
    const s = wb.sheets[0];
    reads.n = 0;
    const of = fileValues(wb);
    const got = Array.from({ length: cells }, (_, i) => of(s, keyOf(i, 1)));
    return { got, n: reads.n };
  };
  const keep = (wb: Workbook, at: [number, number][]) => keepFileValues(wb, new Map([[wb.sheets[0], new Map(at.map(([r, c]) => [keyOf(r, c), { v: r + 100 * c }] as const))]]));

  it('looks through a formula and the names it uses once, whether a kept value under it is still good or not', () => {
    // no source needed: spreadsheet formula text, not chemistry (LENB as above)
    const cells = 200, under = 300;
    for (const own of [false, true]) {
      const wb = new Workbook(['S']), s = wb.sheets[0];
      wb.names.push({ name: 'Many', formula: '=' + Array.from({ length: under }, (_, i) => `S!$D$${i + 1}`).join('+') });
      wb.build(() => {
        s.setInput(0, 0, '7');
        s.setInput(0, 4, '=LENB(A1)');
        for (let i = 0; i < under; i++) s.setInput(i, 3, '=1+1');
        // (each kept value reads the same plain formula, or one of its own; either reads the names, and E1's kept value)
        for (let i = 0; i < cells; i++) { s.setInput(i, 2, '=E1+Many'); s.setInput(i, 1, `=LENB(5)*C${own ? i + 1 : 1}`); }
      });
      keep(wb, [[0, 4], ...Array.from({ length: cells }, (_, i): [number, number] => [i, 1])]);
      const good = saved(wb, cells);
      expect(good.got).toEqual(Array.from({ length: cells }, (_, i) => i + 100));
      expect(good.n).toBeLessThanOrEqual(3 * cells + 2 * under);
      s.setInput(0, 0, '8');
      const gone = saved(wb, cells);
      expect(gone.got).toEqual(Array(cells).fill(undefined));
      expect(gone.n).toBeLessThanOrEqual(3 * cells + 2 * under);
    }
  }, 60_000);

  it('lets go of every value in a loop of formulas when one of them reads a value that changed, wherever it is asked first', () => {
    for (let first = 0; first < 4; first++) {
      const wb = new Workbook(['S']), s = wb.sheets[0];
      // B1 reads C1, C1 reads B2 and D1, B2 reads C2, C2 reads B1: a loop. D1 reads E1, whose kept value goes with A1. B3 reads B2; B4 reads only F1.
      wb.build(() => { for (const [r, c, v] of [[0, 0, '7'], [0, 1, '=LENB(C1)'], [0, 2, '=D1+B2'], [1, 1, '=LENB(C2)'], [1, 2, '=B1+1'], [0, 3, '=E1+1'], [0, 4, '=LENB(A1)'], [2, 1, '=LENB(B2)'], [3, 1, '=LENB(F1)'], [0, 5, '=1+1']] as const) s.setInput(r, c, v); });
      keep(wb, [[0, 1], [1, 1], [2, 1], [3, 1], [0, 4]]);
      const all = () => { const of = fileValues(wb); of(s, keyOf(first, 1)); return [0, 1, 2, 3].map((r) => of(s, keyOf(r, 1))); };
      expect(all()).toEqual([100, 101, 102, 103]);
      s.setInput(0, 0, '8');
      expect(all(), `B${first + 1} first`).toEqual([undefined, undefined, undefined, 103]);
    }
  });

  it('reads a name once for all the sheets that have names of their own', () => {
    const sheets = 60;
    const wb = new Workbook(Array.from({ length: sheets }, (_, i) => `S${i}`));
    wb.names.push({ name: 'Long', formula: '=' + Array(200).fill('SUM(1)').join('+') + '+Rate' }, { name: 'Rate', formula: '=S0!$A$1' });
    // (each sheet's own Rate wins there)
    wb.sheets.forEach((s, i) => wb.names.push({ name: i ? 'Rate' : 'Other', formula: `=S${i}!$A$2`, sheet: s }));
    wb.build(() => wb.sheets.forEach((s) => { s.setInput(0, 0, '1'); s.setInput(1, 0, '2'); s.setInput(0, 1, '=LENB(5)*Long'); }));
    const values = new Map(wb.sheets.map((s, i) => [s, new Map([[keyOf(0, 1), { v: i }]])]));
    reads.n = 0;
    keepFileValues(wb, values);
    // (each cell's own formula, Long, Rate and each sheet's)
    expect(reads.n).toBeLessThanOrEqual(2 * sheets + 5);
    const of = () => { const f = fileValues(wb); return wb.sheets.map((s) => f(s, keyOf(0, 1))); };
    expect(of()).toEqual(wb.sheets.map((_, i) => i));
    wb.sheets[7].setInput(1, 0, '3');
    expect(of()).toEqual(wb.sheets.map((_, i) => (i === 7 ? undefined : i)));
    wb.sheets[0].setInput(0, 0, '3');
    expect(of()).toEqual(wb.sheets.map((_, i) => (i === 7 || i === 0 ? undefined : i)));
  });
});

describe('the drawing taken out of a hostile SVG', () => {
  /** Milliseconds a call takes. */
  const ms = (fn: () => void) => { const t = performance.now(); fn(); return performance.now() - t; };
  const many = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i)).join('');
  const ID = 'id="chemweave-drawing"';
  const hostile: Record<string, (n: number) => string> = {
    'openings of our element with no end': (n) => `<svg><metadata>${many(n, () => '<drawing ')}"chemweave-drawing"</metadata></svg>`,
    'openings of our element, each with an id': (n) => `<svg><metadata>${many(n, () => `<drawing ${ID} `)}</metadata></svg>`,
    'our id many times in one tag': (n) => `<svg><metadata><drawing ${many(n, () => `${ID} `)}</metadata></svg>`,
    'metadata openings, each with another prefix': (n) => `<svg a='chemweave-drawing'>${many(n, (i) => `<a${i}:metadata>`)}</svg>`,
    'metadata openings with one > at the end': (n) => `<svg a='chemweave-drawing'>${many(n, () => '<metadata ')}>`,
    'metadata ends with no >, each with another prefix': (n) => `<svg a='chemweave-drawing'>${many(n, (i) => `<a${i}:metadata>`)}${many(n, (i) => `</a${i}:metadata `)}`,
  };
  for (const [name, make] of Object.entries(hostile)) {
    it(`takes time in step with the size of the file: ${name}`, () => {
      // (four times as many each time, so slow code is stopped at a size it still gets through)
      for (const n of [500, 2_000, 8_000, 32_000, 128_000]) {
        const svg = make(n);
        expect(ms(() => withoutDrawing(svg)), `${n} of them`).toBeLessThan(800);
      }
    }, 60_000);
  }

  it('puts a drawing into an SVG of many root openings with no end in no more time', () => {
    for (const n of [500, 2_000, 8_000, 32_000, 128_000]) {
      const svg = many(n, () => '<svg ');
      expect(ms(() => expect(svgWithDrawing(svg, '<CDXML/>')).toBe(svg)), `${n} of them`).toBeLessThan(800);
    }
  }, 60_000);

  it('copies a picture of many root openings with no end in no more time, and sizes only the root of an ordinary one', () => {
    const copy = (text: string) => {
      const doc = new Doc();
      doc.edit('x', () => doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 30, y2: 20, src: `data:image/svg+xml;base64,${btoa(text)}` } as never));
      return drawingSvg(doc, null);
    };
    // (more each time, so slow code is stopped at a size it still gets through)
    for (const n of [500, 1_000, 8_000, 32_000, 64_000]) expect(ms(() => copy(many(n, () => '<svg width="1" '))), `${n} openings`).toBeLessThan(800);
    expect(copy('<svg a=">" width="3" height="4"><svg width="1" height="1"/></svg>')).toBe('<svg a=">" width="30pt" height="20pt"><svg width="1" height="1"/></svg>');
    expect(copy('<svg height="4" width="3"/>')).toBe('<svg height="20pt" width="30pt"/>');
  }, 60_000);

  it('gives what it gave for ordinary files', () => {
    const ns = 'xmlns="http://www.w3.org/2000/svg"';
    const plain = `<svg ${ns} width="10" height="10"><path d="M0 0"/></svg>`;
    const cdxml = '<?xml version="1.0"?><!DOCTYPE CDXML><CDXML></CDXML>';
    const ours = svgWithDrawing(plain, cdxml);
    expect(drawingInSvg(ours)).toBe(cdxml);
    expect(withoutDrawing(ours)).toBe(plain);
    // another program's metadata beside it stays; our id in single quotes, with another prefix, more than one
    expect(withoutDrawing(ours.replace('<metadata>', '<metadata><rdf:RDF id="x"/>'))).toBe(plain.replace('10">', '10"><metadata><rdf:RDF id="x"/></metadata>'));
    expect(withoutDrawing(`<svg ${ns}><svg:metadata>a<p:drawing x="1" id='chemweave-drawing' y="2">AAAA</p:drawing>b<drawing ${ID}>B</drawing></svg:metadata></svg>`)).toBe(`<svg ${ns}><svg:metadata>ab</svg:metadata></svg>`);
    // nothing of ours: another element with the id, the id outside metadata, an element with no end tag
    for (const s of [`<svg><metadata><a ${ID}>x</a></metadata></svg>`, `<svg><g ${ID}/></svg>`, `<svg><metadata><drawing ${ID}>x</metadata></svg>`, `<svg><metadata><drawing/>x ${ID}></drawing></metadata></svg>`]) expect(withoutDrawing(s)).toBe(s);
    // a > in the root's quoted attribute, and an empty root
    expect(svgWithDrawing('<svg a="x>y"/>', cdxml)).toMatch(/^<svg a="x>y"><metadata>[\s\S]*<\/metadata><\/svg>$/);
  });
});
