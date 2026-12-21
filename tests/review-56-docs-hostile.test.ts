// Made-up files that asked for far more work than their size: spreadsheets whose names use other names many
// times over (in many cells), and SVG pictures full of openings with no end. The work is counted, not only
// timed; and ordinary files must give what they gave before.

import { describe, it, expect, vi } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { keyOf } from '../src/sheet/refs';
import { keepFileValues, fileValues } from '../src/io/xlsx-cached';
import { withoutDrawing, svgWithDrawing, drawingInSvg } from '../src/io/picture-drawing';

// Formulas read (tokenize calls), counted; past `cap` a read fails at once, so slow code fails this test quickly.
const reads = vi.hoisted(() => ({ n: 0, cap: Infinity }));
vi.mock('../src/sheet/formula', async (orig) => {
  const real = await orig<typeof import('../src/sheet/formula')>();
  return { ...real, tokenize: (...a: Parameters<typeof real.tokenize>) => { if (++reads.n > reads.cap) throw new Error('too many formulas read'); return real.tokenize(...a); } };
});

/** A workbook whose cells B1, B2 … each use a name that uses the next `each` times over, `deep` names deep (the last is =S!A1). */
function nested(cells: number, each: number, deep: number) {
  // no source needed: spreadsheet formula text, not chemistry. LENB is a function Chemweave does not know,
  // so each cell's own result is an error and the value from the file is kept.
  const wb = new Workbook(['S']), s = wb.sheets[0];
  wb.build(() => { s.setInput(0, 0, '7'); for (let i = 0; i < cells; i++) s.setInput(i, 1, '=LENB(5)*Lvl_1'); });
  for (let d = 1; d < deep; d++) wb.names.push({ name: `Lvl_${d}`, formula: '=' + Array(each).fill(`Lvl_${d + 1}`).join('+') });
  wb.names.push({ name: `Lvl_${deep}`, formula: '=S!A1' });
  return { wb, s, values: new Map([[s, new Map(Array.from({ length: cells }, (_, i) => [keyOf(i, 1), { v: i + 1 }] as const))]]) };
}

describe('values kept from an Excel file whose names use other names', () => {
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
      (wb) => { wb.names[2].formula = '=S!A2'; },
      // (a sheet's own name wins over the workbook's)
      (wb) => { wb.names.push({ name: 'Lvl_2', formula: '=S!A1', sheet: wb.sheets[0] }); },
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
    wb.names.push({ name: 'Far', formula: '=S!A3' });
    keepFileValues(wb, new Map([[s, new Map([[keyOf(1, 0), { v: 1 }], [keyOf(0, 1), { v: 2 }], [keyOf(1, 1), { v: 3 }]])]]));
    const all = () => { const of = fileValues(wb); return [of(s, keyOf(0, 1)), of(s, keyOf(1, 1))]; };
    expect(all()).toEqual([2, 3]);
    s.setInput(0, 0, '8');
    expect(all()).toEqual([undefined, undefined]);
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
