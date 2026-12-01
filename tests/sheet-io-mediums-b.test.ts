// @vitest-environment jsdom
//
// Medium-severity sheet-file and paste bugs from the outside reviews: SD files (repeated data
// items, a Name item, a record cut short, export lines that break the file), CSV (fields past
// column XFD, a sparse sheet's export), HTML tables pasted (huge spans, merges down), and where
// a chart template's data goes (merged cells, the sheet's right edge, array blocks, formatting
// far down). Files are built here; the molfiles are textbook molecules (ethanol, acetone).

import { describe, it, expect } from 'vitest';
import { bookFromText, csvText, parseSdf, readSdf, readSdRecords, sdfText, sheetRows } from '../src/io/sheet-files';
import { compoundSdf } from '../src/ui/compound-library';
import { parseHtmlTable } from '../src/io/table-clip';
import { tableFromCells } from '../src/table';
import { pastedCells } from '../src/si/tables';
import { presetSpot } from '../src/sheet/chart-box';
import { Workbook } from '../src/sheet/workbook';
import { MAX_COLS, keyOf } from '../src/sheet/refs';

/** A V2000 molfile from atoms (symbol, x, y) and bonds (from, to, order), numbered from 1 (CTfile formats). */
function molfile(title: string, atoms: [string, number, number][], bonds: [number, number, number][]): string {
  const n = (v: number, w: number) => String(v).padStart(w);
  const f = (v: number) => v.toFixed(4).padStart(10);
  return [
    title, '  test', '',
    `${n(atoms.length, 3)}${n(bonds.length, 3)}  0  0  0  0  0  0  0  0999 V2000`,
    ...atoms.map(([el, x, y]) => `${f(x)}${f(y)}${f(0)} ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`),
    ...bonds.map(([a, b, o]) => `${n(a, 3)}${n(b, 3)}${n(o, 3)}  0`),
    'M  END',
  ].join('\n');
}

const ETHANOL = molfile('', [['C', 0, 0], ['C', 1.299, 0.75], ['O', 2.598, 0]], [[1, 2, 1], [2, 3, 1]]);
const ACETONE = molfile('', [['C', 0, 0], ['C', 1.299, 0.75], ['C', 2.598, 0], ['O', 1.299, 2.25]], [[1, 2, 1], [2, 3, 1], [2, 4, 2]]);

const row = (wb: Workbook, r: number) => Array.from({ length: wb.sheet.lastCol + 1 }, (_, c) => wb.sheet.shownText(r, c));

describe('SD files (coordinators #524)', () => {
  it('keeps every value of a data item a record repeats, each in a column of its own', () => {
    const sdf = `${ETHANOL}\n> <Synonym>\nalcohol\n\n> <Synonym>\nethyl alcohol\n\n> <MW>\n46.07\n\n$$$$\n${ACETONE}\n> <Synonym>\npropanone\n\n$$$$\n`;
    const { book } = readSdf(sdf, 'compounds');
    expect(row(book, 0)).toEqual(['Structure', 'Synonym', 'Synonym', 'MW']);
    expect(row(book, 1).slice(1)).toEqual(['alcohol', 'ethyl alcohol', '46.07']);
    expect(row(book, 2).slice(1)).toEqual(['propanone', '', '']);
    // and saving writes both items back
    const back = parseSdf(sdfText(book.sheet, book.drawingStyle));
    expect(back[0].data).toEqual([['Synonym', 'alcohol'], ['Synonym', 'ethyl alcohol'], ['MW', '46.07']]);
  });

  it('keeps a Name data item as a data item, not as the records\' titles', () => {
    const sdf = `${ETHANOL}\n> <Name>\nethanol\n\n> <Formula>\nC2H6O\n\n$$$$\n`;
    const { book } = readSdf(sdf, 'compounds');
    const back = parseSdf(sdfText(book.sheet, book.drawingStyle));
    expect(back[0].data).toEqual([['Name', 'ethanol'], ['Formula', 'C2H6O']]);
    expect(back[0].title).toBe('');
  });

  it('says when a record is cut short before its M  END line, rather than leaving it out silently', () => {
    const cut = ACETONE.split('\n').slice(0, 6).join('\n');
    const sdf = `${ETHANOL}\n$$$$\n${cut}`;
    expect(readSdRecords(sdf)).toMatchObject({ truncated: 1 });
    const { book, warnings } = readSdf(sdf, 'compounds');
    expect(book.sheet.lastRow).toBe(1);
    expect(warnings.join(' ')).toMatch(/cut short/);
  });

  it('writes items that start with blank lines, hold a $$$$ line or have a header over two lines without breaking the file', () => {
    const wb = readSdf(`${ETHANOL}\n$$$$\n${ACETONE}\n$$$$\n`, 'compounds').book;
    wb.build(() => {
      wb.sheet.setInput(0, 1, 'Lab\nnote');
      wb.sheet.setInput(1, 1, '\n\nfirst\n$$$$\nlast');
      wb.sheet.setInput(2, 1, 'plain');
    });
    const text = sdfText(wb.sheet, wb.drawingStyle);
    const back = parseSdf(text);
    expect(back.length).toBe(2);
    expect(back[0].data).toEqual([['Lab note', 'first\n $$$$\nlast']]);
    expect(back[1].data).toEqual([['Lab note', 'plain']]);
  });
});

describe('SD export from the Compound Library (coordinators #524)', () => {
  it('writes notes holding blank lines or a $$$$ line as one item of one record', () => {
    const c = { label: 'A-1', name: 'ethanol', synonyms: [], cas: '', smiles: 'CCO', formula: 'C2H6O', mw: 46.07, tags: [], notes: '\nfirst\n\n$$$$ not the end', molfile: ETHANOL } as unknown as Parameters<typeof compoundSdf>[0];
    const back = parseSdf(compoundSdf(c));
    expect(back.length).toBe(1);
    expect(back[0].data.find(([k]) => k === 'Notes')?.[1]).toBe('first\n $$$$ not the end');
  });

  it('keeps lines and headers as the SD format allows them', async () => {
    // (a module new with this fix: imported by a name in a variable, which the build doesn't look
    // for ahead, so the file still loads on the code before the fix)
    const path = '../src/io/sd-text';
    const { sdValue, sdHeader } = (await import(/* @vite-ignore */ path)) as typeof import('../src/io/sd-text');
    expect(sdValue('\n a\n\n b \n')).toBe(' a\n b ');
    expect(sdHeader('Melting\npoint <°C>')).toBe('Melting point °C');
  });
});

describe('CSV files (coordinators #524)', () => {
  it('leaves out fields past column XFD instead of putting them in the next row, and says so', () => {
    const fields = Array.from({ length: MAX_COLS + 2 }, (_, i) => (i === MAX_COLS ? 'past' : i === 0 ? 'first' : ''));
    const warnings: string[] = [];
    const wb = bookFromText(`${fields.join(',')}\nsecond row\n`, 'wide', ',', warnings);
    expect(wb.sheet.shownText(1, 0)).toBe('second row');
    expect(wb.sheet.value(1, 0)).toBe('second row');
    expect([...wb.sheet.cells.keys()].sort((a, b) => a - b)).toEqual([keyOf(0, 0), keyOf(1, 0)]);
    expect(warnings.join(' ')).toMatch(/XFD/);
  });

  it('reads only the cells that hold something when saving a sparse sheet', () => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => { wb.sheet.setInput(0, 0, 'a'); wb.sheet.setInput(400, 300, 'z'); });
    const s = wb.sheet;
    // (each cell looked up is counted: an empty one need not be)
    let looked = 0;
    const get = s.values.get.bind(s.values);
    s.values.get = (k: number) => { looked++; return get(k); };
    const rows = sheetRows(s);
    s.values.get = get;
    expect(rows.length).toBe(401);
    expect(rows[400][300]).toBe('z');
    expect(looked).toBeLessThan(10);
    expect(csvText(s).split('\r\n')[400].endsWith(',z')).toBe(true);
  });
});

describe('HTML tables pasted (coordinators #524)', () => {
  it('holds huge colspan and rowspan values to the table, not to what they claim', () => {
    const rows = parseHtmlTable('<table><tr><td colspan="100000" rowspan="50">A</td><td>B</td></tr><tr><td>C</td></tr></table>')!;
    expect(rows[0].length).toBe(1001);
    expect(rows[0][0].span).toBe(1000);
    expect(rows[0][0].rowSpan).toBe(2);
    expect(rows.length).toBe(2);
  });

  it('keeps a cell merged down over the rows below', () => {
    const rows = parseHtmlTable('<table><tr><td rowspan="2">Solvent</td><td>Yield</td></tr><tr><td>85%</td></tr></table>')!;
    expect(rows[0][0].rowSpan).toBe(2);
    expect(rows[1][0].covered).toBe(true);
    const t = tableFromCells(rows, () => 10, 10);
    expect(t.rows[0][0].rowSpan).toBe(2);
    expect(t.rows[1][1].runs.map((r) => r.text).join('')).toBe('85%');
  });

  it('pastes merged cells into an SI table at their own width, merged across and down', () => {
    const rows = parseHtmlTable('<table><tr><td colspan="2" rowspan="2">A</td><td>B</td></tr><tr><td>C</td></tr></table>')!;
    expect(pastedCells(rows)).toEqual([
      [{ text: 'A', colspan: 2, rowspan: 2 }, null, { text: 'B' }],
      [null, null, { text: 'C' }],
    ]);
  });
});

describe('Chart templates in the sheet (coordinators #436)', () => {
  const sheetWith = (fill: (s: Workbook['sheet']) => void) => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => fill(wb.sheet));
    return wb.sheet;
  };

  it('treats a merged range as taken, so no data goes into its hidden cells', () => {
    const s = sheetWith((x) => { x.setInput(0, 0, 'Title'); x.setMerges([{ r1: 0, c1: 0, r2: 0, c2: 5 }]); });
    expect(presetSpot(s, 0, 2, 3, 2)).toEqual({ row: 2, col: 0 });
  });

  it('keeps the whole chart, not only its corner, before column XFD', () => {
    const s = sheetWith(() => {});
    // a 3-column table at XFD minus 6: its chart starts 4 columns in, and 300 pixels is 5 columns
    expect(presetSpot(s, 0, MAX_COLS - 6, 3, 3, 300, 200)).toEqual({ row: 1, col: 0 });
    expect(presetSpot(s, 0, MAX_COLS - 20, 3, 3, 300, 200)).toEqual({ row: 0, col: MAX_COLS - 20 });
  });

  it('keeps off an old-style array formula\'s block while it is blocked', () => {
    const s = sheetWith((x) => { x.setCell(3, 3, { input: '={1,2;3,4}', array: { rows: 2, cols: 2 } }); x.setInput(4, 4, 'in the way'); });
    expect(presetSpot(s, 4, 3, 1, 1)).toEqual({ row: 6, col: 0 });
  });

  it('goes below the last cell with content, not below a formatted cell far down', () => {
    const s = sheetWith((x) => { x.setInput(0, 0, 'x'); x.patchStyle({ r1: 5000, c1: 0, r2: 5000, c2: 0 }, { bold: true }); });
    expect(presetSpot(s, 0, 0, 3, 2)).toEqual({ row: 2, col: 0 });
  });
});

describe('review round on the fixes above (coordinators #524, #436)', () => {
  it('an SD title starting $$$$ or M  END, or holding a return, is written so the record still opens', () => {
    for (const title of ['$$$$ two', 'M  END', 'a\r\nb']) {
      const wb = readSdf(`${ETHANOL}\n$$$$\n`, 'compounds').book;
      wb.build(() => { wb.sheet.setInput(0, 1, 'Name'); wb.sheet.setInput(1, 1, title); });
      const back = readSdf(sdfText(wb.sheet, wb.drawingStyle), 'again');
      expect(back.warnings).toEqual([]);
      expect(back.book.sheet.cell(1, 0)?.structure).toBeTruthy();
    }
    const c = { label: '$$$$ x', name: '', synonyms: [], cas: '', smiles: 'CCO', formula: 'C2H6O', mw: 46.07, tags: [], notes: '', molfile: ETHANOL } as unknown as Parameters<typeof compoundSdf>[0];
    expect(parseSdf(compoundSdf(c))[0].molblock.split('\n')[3]).toMatch(/V2000/);
  });

  it('an SD file with more data items than a sheet has columns leaves the rest out, and says so', () => {
    const items = Array.from({ length: MAX_COLS + 3 }, (_, i) => `> <v${i}>\n${i}\n`).join('\n');
    const { book, warnings } = readSdf(`${ETHANOL}\n${items}\n$$$$\n${ACETONE}\n$$$$\n`, 'wide');
    expect(book.sheet.lastRow).toBe(2);
    expect(book.sheet.cell(2, 0)?.structure).toBeTruthy();
    expect(warnings.join(' ')).toMatch(/past column XFD/);
  });

  it('a Ctrl+Z at the end of an SD file is not a record cut short', () => {
    expect(readSdRecords(`${ETHANOL}\n$$$$\n\x1a`).truncated).toBe(0);
  });

  it('a sparse sheet saves as CSV without building a row for each empty row', () => {
    const wb = new Workbook(['Sheet1']);
    wb.build(() => { wb.sheet.setInput(0, 0, 'a'); wb.sheet.setInput(20000, 1000, 'z'); });
    const rows = sheetRows(wb.sheet);
    expect(rows[5]).toBe(rows[6]);
    const t0 = Date.now();
    const csv = csvText(wb.sheet);
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(csv.endsWith(',z\r\n')).toBe(true);
  });

  it('a template is not typed into hidden rows, and a blocked spill down the whole sheet leaves room below the data', () => {
    const wb = new Workbook(['Sheet1']);
    const s = wb.sheet;
    wb.build(() => { s.setInput(0, 0, 'x'); s.setRowHidden(3, true); });
    expect(presetSpot(s, 2, 0, 3, 2)).toEqual({ row: 4, col: 0 });
    // (B2 =SEQUENCE(1048576) blocked by a cell under it: it wants B2 down to the end of the sheet)
    const t = new Workbook(['Sheet1']).sheet;
    t.values.set(keyOf(0, 0), 1);
    t.spillWanted.set(keyOf(1, 1), { r1: 1, c1: 1, r2: 1048575, c2: 1 });
    expect(presetSpot(t, 4, 6, 3, 2)).toEqual({ row: 4, col: 6 });
    expect(presetSpot(t, 0, 0, 3, 2)).toEqual({ row: 2, col: 0 });
  });

  it('pasted HTML spans stay in their row group, never overlap, and a short row keeps its covered cells', () => {
    const grouped = parseHtmlTable('<table><thead><tr><th rowspan="0">H</th><th>I</th></tr></thead><tbody><tr><td>a</td><td>b</td></tr></tbody></table>')!;
    expect(grouped[0][0].rowSpan).toBeUndefined();
    expect(grouped[1].map((x) => x.runs.map((r) => r.text).join(''))).toEqual(['a', 'b']);
    const overlap = parseHtmlTable('<table><tr><td>A</td><td rowspan="2">B</td></tr><tr><td colspan="2">C</td></tr></table>')!;
    expect(overlap[1][0].span).toBeUndefined();
    expect(overlap[1][1].covered).toBe(true);
    const ragged = parseHtmlTable('<table><tr><td>a</td><td>b</td><td rowspan="2">c</td></tr><tr><td>d</td></tr></table>')!;
    expect(ragged[1].map((x) => !!x.covered)).toEqual([false, false, true]);
    expect(pastedCells(ragged)[1][2]).toBeNull();
  });
});
