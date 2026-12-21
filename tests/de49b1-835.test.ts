// Spreadsheet engine and screens lows (batch 4 of 4): each test fails on the code before its fix.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { Workbook } from '../src/sheet/workbook';
import { parseUserTable, tableTsv } from '../src/kb/tables';
import { newPivotId, type PivotTable } from '../src/sheet/pivot';
import { pivotParts } from '../src/io/xlsx-pivot';
import { hammettSigma } from '../src/sheet/fn-chem';
import { fitEquation, type Fit } from '../src/sheet/fit';
import { formatValue } from '../src/sheet/numfmt';
import { functionHelp } from '../src/sheet/fn-help';
import { tTest, zTest } from '../src/sheet/analysis-tools';
import { parseMath } from '../src/document/math';
import { emfToSvg } from '../src/render/emf-read';
import { pdfFileName } from '../src/library/library-store';
import { writeCfb, cfbStreams, cfbAllStreams } from '../src/io/cfb';

afterEach(() => { vi.unstubAllGlobals(); });

describe('Knowledge base: a CSV table the user imports', () => {
  it('keeps a quoted cell with a line break in it as one cell of one row', () => {
    const t = parseUserTable('Name,Note,1H\nEthanol,"a solvent\nand a fuel",1.22\nBenzene,aromatic,7.36\n', 'Mine', 'mine')!;
    expect(t.rows).toHaveLength(2);
    expect(t.rows[0].note).toBe('a solvent\nand a fuel');
    expect(t.rows[1].name).toBe('Benzene');
  });
});

describe('Knowledge base: a stray quote in an imported CSV table', () => {
  it('keeps a quote inside a cell (an inch mark) as typed, and every row after it', () => {
    const t = parseUserTable('Name,Note,1H\nTube,5" wide,1.22\nBenzene,aromatic,7.36\nToluene,x,2.3\n', 'Mine', 'mine')!;
    expect(t.rows).toHaveLength(3);
    expect(t.rows[0].note).toBe('5" wide');
    expect(t.rows[1].name).toBe('Benzene');
    expect(t.rows[2].name).toBe('Toluene');
  });
  it('lets a quote that is never closed take only the rest of its own line', () => {
    const t = parseUserTable('Name,Note,1H\nTube,"5 wide,1.22\nBenzene,aromatic,7.36\nToluene,x,2.3\n', 'Mine', 'mine')!;
    expect(t.rows).toHaveLength(3);
    expect(t.rows[0].note).toBe('5 wide,1.22');
    expect(t.rows[1].name).toBe('Benzene');
    expect(t.rows[2].name).toBe('Toluene');
  });
  it('still opens a quoted cell after a space, and keeps a line of only separators as a row', () => {
    const t = parseUserTable('Name,Note,1H\nEthanol, "a, b",1.22\n,,\nBenzene,aromatic,7.36\n', 'Mine', 'mine')!;
    expect(t.rows).toHaveLength(3);
    expect(t.rows[0].note).toBe('a, b');
    expect(t.rows[2].name).toBe('Benzene');
  });
});

describe('PivotTable cache in an Excel file', () => {
  it('keeps the number 1 and the text "1" as two items', () => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('Data', () => {
      s.setInput(0, 0, 'Code'); s.setInput(0, 1, 'Yield');
      s.setInput(1, 0, '1'); s.setInput(1, 1, '5');
      s.setInput(2, 0, "'1"); s.setInput(2, 1, '7');
    });
    expect(s.value(1, 0)).toBe(1);
    expect(s.value(2, 0)).toBe('1');
    const pt: PivotTable = {
      id: newPivotId(), name: 'P', source: '=Sheet1!$A$1:$B$3', at: { row: 5, col: 0 }, rows: ['Code'], cols: [], values: [{ field: 'Yield', fn: 'sum' }],
      filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true,
    };
    const parts = pivotParts(wb, s, pt, 1)!;
    const cache = parts.cache('rId1');
    const field = /<cacheField name="Code"[^>]*>(.*?)<\/cacheField>/.exec(cache)![1];
    expect(field).toContain('<n v="1"/>');
    expect(field).toContain('<s v="1"/>');
    // each record points at its own item
    const recs = [...parts.records.matchAll(/<r><x v="(\d+)"\/>/g)].map((m) => Number(m[1]));
    expect(new Set(recs).size).toBe(2);
  });
});

describe('SIGMA', () => {
  // Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165, Table I: vinyl (CH=CH2) σm 0.06, σp −0.04;
  // ethynyl (C≡CH) σm 0.21, σp 0.23
  it('takes the vinyl and ethynyl groups as HAMMETT(…,"group") writes them, and other common spellings', () => {
    for (const g of ['CH=CH2', 'CHCH2', 'C2H3', 'vinyl']) expect(hammettSigma(g, 'meta'), g).toBe(0.06);
    for (const g of ['C≡CH', 'C#CH', 'ethynyl', 'CCH']) expect(hammettSigma(g, 'para'), g).toBe(0.23);
    // a bare CH is no group
    expect(hammettSigma('CH')).toBeNull();
  });
});

describe('Fitted line equations', () => {
  it('a first-order fit with a negative rate constant shows one sign in its exponent', () => {
    const f = { kind: 'order1', coef: [2, -0.5] } as Fit;
    expect(fitEquation(f)).toBe('y = 2e^(0.5x)');
    expect(fitEquation({ kind: 'order1', coef: [2, 0.5] } as Fit)).toBe('y = 2e^(−0.5x)');
  });
});

describe('Number formats for elapsed time', () => {
  it('[hh], [mm] and [ss] show at least two digits', () => {
    // a quarter of a day is 6 hours, 360 minutes, 21600 seconds
    expect(formatValue(0.25, '[hh]:mm').text).toBe('06:00');
    expect(formatValue(1 / 1440 * 5, '[mm]:ss').text).toBe('05:00');
    expect(formatValue(3 / 86400, '[ss]').text).toBe('03');
    expect(formatValue(0.25, '[h]:mm').text).toBe('6:00');
  });
});

describe('Function messages and help', () => {
  const at = (formula: string) => {
    const wb = new Workbook();
    const s = wb.sheet;
    wb.edit('t', () => s.setInput(0, 0, formula));
    return s.value(0, 0) as { code?: string; detail?: string };
  };
  it('TIMEVALUE with a number says it needs a time written as text', () => {
    const e = at('=TIMEVALUE(1)');
    expect(e.code).toBe('#VALUE!');
    expect(e.detail).toMatch(/needs a time written as text/);
  });
  it('HAMMETT names σp⁺ and σp⁻ among what it gives', () => {
    expect(at('=HAMMETT("c1ccccc1","nope","wavy")').detail).toMatch(/"sp\+", "sp-"/);
    expect(at('=HAMMETT("c1ccccc1","sp")').detail).toMatch(/"sp\+", "sp-"/);
    const help = functionHelp().get('HAMMETT')!;
    expect(help.args[1].help).toMatch(/"sp\+".*"sp-"/);
  });
  it('SUBTOTAL help lists 8 and 11', () => {
    const help = functionHelp().get('SUBTOTAL')!;
    expect(help.args[0].help).toMatch(/8 stdevp/);
    expect(help.args[0].help).toMatch(/11 varp/);
  });
});

describe('t-Test and z-Test', () => {
  const a = { label: 'A', values: [1, 2, 3] }, b = { label: 'B', values: [2, 3, 4] };
  it('turn away a hypothesized difference that is not a number', () => {
    for (const kind of ['equal', 'unequal', 'paired'] as const) {
      for (const d of [NaN, Infinity, -Infinity]) expect(tTest(kind, a, b, d, 0.05), `${kind} ${d}`).toMatch(/Hypothesized Mean Difference/);
    }
    for (const d of [NaN, Infinity]) expect(zTest(a, b, 1, 1, d, 0.05)).toMatch(/Hypothesized Mean Difference/);
  });
  it('z-Test turns away an infinite variance', () => {
    expect(zTest(a, b, Infinity, 1, 0, 0.05)).toMatch(/variances/);
    expect(zTest(a, b, 1, Infinity, 0, 0.05)).toMatch(/variances/);
  });
});

describe('Equations', () => {
  it('\\toString and \\constructor are unknown commands, not object properties', () => {
    const json = JSON.stringify(parseMath('a\\toString b\\constructor'));
    expect(json).not.toMatch(/"t":"space"/);
    expect(json).not.toMatch(/null/);
  });
});

describe('Pictures being decoded', () => {
  it('a listener that stops listening when told does not make the next one missed', async () => {
    const made: { onload?: () => void }[] = [];
    vi.stubGlobal('Image', class { onload?: () => void; onerror?: () => void; src = ''; constructor() { made.push(this); } });
    const { imageFor, onImageReady } = await import('../src/render/images');
    let second = 0;
    const stop = onImageReady(() => stop());
    const stop2 = onImageReady(() => { second++; });
    imageFor('data:image/png;base64,iVBORw0KGgo=');
    made[made.length - 1].onload!();
    stop2();
    expect(second).toBe(1);
  });
});

/** An EMF a record at a time, with a header for a 1000 × 500 pixel picture on a 100 px/mm device. */
function emf(recs: number[][]): Uint8Array {
  const header = [1, 108, 0, 0, 999, 499, 0, 0, 1000, 500, 0x464d4520, 0x10000, 0, 0, 0, 0, 0, 0, 10000, 10000, 100, 100, 0, 0, 0, 100000, 100000];
  const words = [...header, ...recs.flatMap(([type, ...ints]) => [type, 8 + ints.length * 4, ...ints]), 14, 20, 0, 16, 20];
  const out = new Uint8Array(words.length * 4);
  const dv = new DataView(out.buffer);
  words.forEach((v, i) => dv.setInt32(i * 4, v | 0, true));
  return out;
}

describe('EMF pictures', () => {
  it('PolyDraw closes a figure whose close flag is on a Bézier’s end point', () => {
    // [MS-EMF] 2.3.5.28 EMR_POLYDRAW: bounds, count, points, then one type byte for each point
    // (PT_MOVETO 6, PT_BEZIERTO 4, PT_CLOSEFIGURE 1): a move, then a Bézier closed at its end
    const types = [6, 4, 4, 4 | 1];
    const typeWord = types[0] | (types[1] << 8) | (types[2] << 16) | (types[3] << 24);
    const svg = emfToSvg(emf([[56, 0, 0, 100, 100, 4, 10, 10, 50, 0, 90, 50, 10, 90, typeWord]]))!.svg;
    expect(svg).toMatch(/M10 10C[^"]*Z/);
  });
  it('RoundRect with its corners given right to left and bottom to top draws the same box', () => {
    // [MS-EMF] 2.3.5.32 EMR_ROUNDRECT: the box, then the corner's width and height
    const path = (recs: number[][]) => /<path[^>]* d="([^"]+)"/.exec(emfToSvg(emf(recs))!.svg)![1];
    expect(path([[44, 300, 200, 100, 100, 40, 40]])).toBe(path([[44, 100, 100, 300, 200, 40, 40]]));
    // corner sizes given as negative numbers are taken as their size
    expect(path([[44, 100, 100, 300, 200, -40, -40]])).toBe(path([[44, 100, 100, 300, 200, 40, 40]]));
  });
});

describe('PDFs kept with library references', () => {
  it('the ids CON and ref-CON get different files', () => {
    expect(pdfFileName('CON')).not.toBe(pdfFileName('ref-CON'));
    expect(pdfFileName('NUL')).not.toBe(pdfFileName('ref-NUL'));
  });
});

describe('Compound files', () => {
  it('a top folder holding only a folder gives no streams of its own (not the folder’s)', () => {
    const b = writeCfb([['Box', new Uint8Array([1, 2, 3])], ['Inner', new Uint8Array([4, 5, 6])]]);
    // [MS-CFB] 2.6: 128-byte directory entries; the directory's first sector is at 0x30 of the header
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const dir = (dv.getUint32(0x30, true) + 1) * 512;
    const entry = (i: number) => dir + 128 * i;
    const FREE = 0xffffffff;
    // root → Box (a storage) → Inner (a stream)
    dv.setUint32(entry(0) + 76, 1, true);
    b[entry(1) + 66] = 1;
    dv.setUint32(entry(1) + 68, FREE, true); dv.setUint32(entry(1) + 72, FREE, true); dv.setUint32(entry(1) + 76, 2, true);
    dv.setUint32(entry(2) + 68, FREE, true); dv.setUint32(entry(2) + 72, FREE, true);
    expect([...cfbAllStreams(b).keys()]).toEqual(['Box/Inner']);
    expect([...cfbStreams(b).keys()]).toEqual([]);
  });
  it('still finds the streams by name when the tree that reaches a folder is damaged (review of #1302)', () => {
    const b = writeCfb([['Box', new Uint8Array([1, 2, 3])], ['CONTENTS', new Uint8Array([4, 5, 6])]]);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const dir = (dv.getUint32(0x30, true) + 1) * 512;
    const entry = (i: number) => dir + 128 * i;
    const FREE = 0xffffffff;
    // root → Box (a storage), whose sibling link points past the directory: CONTENTS can't be reached
    dv.setUint32(entry(0) + 76, 1, true);
    b[entry(1) + 66] = 1;
    dv.setUint32(entry(1) + 68, 999, true); dv.setUint32(entry(1) + 72, FREE, true); dv.setUint32(entry(1) + 76, FREE, true);
    expect([...cfbStreams(b).keys()]).toEqual(['CONTENTS']);
  });
});

// outside review of #1302

describe('Knowledge base: a stray quote in an imported CSV table', () => {
  // (a long run of quotes in one cell)
  it('reads each quote once, not the whole cell again for each one', () => {
    const field = ' '.repeat(2000) + 'x' + '"'.repeat(2000);
    const trim = vi.spyOn(String.prototype, 'trim');
    const t = parseUserTable(`Name,Note\nBenzene,${field}\n`, 'Mine', 'mine')!;
    const calls = trim.mock.calls.length;
    trim.mockRestore();
    expect(t.rows[0].note).toBe('x' + '"'.repeat(2000));
    // (a few for each cell, not one for each of the 2,000 quotes)
    expect(calls).toBeLessThan(100);
  });
});

describe('Knowledge base: a stray quote in an imported CSV table', () => {
  // (a stray quote closed on a later row)
  it('keeps the later rows apart when the quote that closes it is not at a cell end', () => {
    const t = parseUserTable('Name,Note\nTube,"5 wide\nBenzene,"aromatic"\nToluene,x\n', 'Mine', 'mine')!;
    expect(t.rows.map((r) => r.name)).toEqual(['Tube', 'Benzene', 'Toluene']);
    expect(t.rows[1].note).toBe('aromatic');
  });
  it('still reads a quoted cell holding a line break as one cell', () => {
    const t = parseUserTable('Name,Note\nEthanol,"a solvent\nand a fuel"\nBenzene,"aromatic"\n', 'Mine', 'mine')!;
    expect(t.rows.map((r) => r.name)).toEqual(['Ethanol', 'Benzene']);
    expect(t.rows[0].note).toBe('a solvent\nand a fuel');
  });
});

describe('Knowledge base: a CSV table the user imports', () => {
  // (copying it when its heading holds a line break)
  it('writes the heading on one line, so the pasted sheet gets no extra row', () => {
    const t = parseUserTable('Name,"Boiling\npoint"\nEthanol,78\nBenzene,80\n', 'Mine', 'mine')!;
    const tsv = tableTsv(t, t.rows.map((row) => ({ row })) as Parameters<typeof tableTsv>[1]);
    expect(tsv.split('\n')).toHaveLength(3);
    expect(tsv.split('\n')[0]).toBe('Name\tBoiling point');
  });
});

describe('PDFs kept with library references', () => {
  // (an id spelled like another reference’s file name)
  it('gets a file name of its own when that name is already taken', () => {
    const taken = pdfFileName('CON');
    const lookalike = taken.replace(/\.pdf$/, '');
    expect(pdfFileName(lookalike, [taken])).not.toBe(taken);
    expect(pdfFileName(lookalike, [taken.toUpperCase()])).not.toBe(taken);
    expect(pdfFileName(lookalike, [taken])).toMatch(/\.pdf$/);
  });
});

describe('Compound files', () => {
  // (a link to an unused directory entry)
  it('still finds the streams by name when a folder’s link points at an unused entry', () => {
    const b = writeCfb([['Box', new Uint8Array([1, 2, 3])], ['CONTENTS', new Uint8Array([4, 5, 6])]]);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const dir = (dv.getUint32(0x30, true) + 1) * 512;
    const entry = (i: number) => dir + 128 * i;
    const FREE = 0xffffffff;
    // [MS-CFB] 2.6.1: a directory sector holds four 128-byte entries; the fourth is unused (type 0)
    expect(b[entry(3) + 66]).toBe(0);
    // root → Box (a storage), whose sibling link points at the unused entry: CONTENTS can't be reached
    dv.setUint32(entry(0) + 76, 1, true);
    b[entry(1) + 66] = 1;
    dv.setUint32(entry(1) + 68, 3, true); dv.setUint32(entry(1) + 72, FREE, true); dv.setUint32(entry(1) + 76, FREE, true);
    expect([...cfbStreams(b).keys()]).toEqual(['CONTENTS']);
  });
});
