// @vitest-environment jsdom
//
// Excel, ODS and XLS lows (batch A): category label blocks with no counts, PowerPoint adjust values, the grid's hidden
// name, pictures in cells through Paste Special and Paste Values, charts and objects Excel added on a dashboard, the
// grid name's room, single cells moved as Excel moves them, and two untested paths (a picture of a type known only by
// its name, a chart's data workbook too big to keep). Every file is built in the test (written by Chemweave, then
// changed the way Excel changes it). No chemistry values: spreadsheet formula text only (MW() is Chemweave's
// molecular weight function, never worked out here).

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { Workbook } from '../src/sheet/workbook';
import { writeXlsx, readXlsx, type XlsxPictures, type ModelSheet } from '../src/io/xlsx';
import { moveFormula, gridOf, readGridName, crossRefs, type Mover } from '../src/io/xlsx-relocate';
import { levelBlock, readChartXml } from '../src/io/xlsx-chart';
import { geoGeomXml } from '../src/io/pptx-write';
import { pasteSpecial } from '../src/sheet/data-tools';
import { pointerOf } from '../src/io/xlsx-rich';
import { ownClipText, reviveBlock } from '../src/ui/sheet-mode';
import { newDashboard } from '../src/sheet/dashboard';
import { picturePart, pictureTypeOf } from '../src/io/picture-parts';
import { readChart, cachesOf } from '../src/io/office-chart';
import { refValues, chartData, MAX_REF_CELLS, type Chart } from '../src/sheet/chart';

const plain: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const copyOf = (b: Uint8Array) => { const o = new Uint8Array(b.length); o.set(b); return o; };
const saved = async (wb: Workbook): Promise<Files> => { const f: Files = {}; for (const [k, v] of Object.entries(unzipSync(await writeXlsx(wb, plain)))) f[k] = copyOf(v); return f; };
const text = (f: Files, name: string) => strFromU8(f[name]);
const reopen = (f: Files) => readXlsx(zipSync(f));

// ---------------------------------------------------------------- chart category levels

describe('Excel lows 1413 ▸ a block of category levels with no point count and no series direction', () => {
  it('runs across the columns when the cache\'s level count is the block\'s rows', () => {
    // (A1:C2: two levels in two rows over three categories; the cache has two levels and no ptCount)
    const b = levelBlock('Sheet1!$A$1:$C$2', 2, 0, undefined)!;
    expect(b.levels).toBe(2);
    expect(b.cells).toBe(3);
    expect(b.ref(0)).toBe('Sheet1!$A$2:$C$2');
    expect(b.ref(1)).toBe('Sheet1!$A$1:$C$1');
  });

  it('runs down the rows when the level count is the block\'s columns', () => {
    const b = levelBlock('Sheet1!$A$1:$B$3', 2, 0, undefined)!;
    expect(b.ref(0)).toBe('Sheet1!$B$1:$B$3');
  });

  it('puts the points along the longer side when nothing else tells', () => {
    // (no cache at all: the level count is not known)
    const wide = levelBlock('Sheet1!$A$1:$E$2', Number.MAX_SAFE_INTEGER, 0, undefined)!;
    expect(wide.levels).toBe(2);
    expect(wide.cells).toBe(5);
    const tall = levelBlock('Sheet1!$A$1:$B$5', Number.MAX_SAFE_INTEGER, 0, undefined)!;
    expect(tall.levels).toBe(2);
    expect(tall.cells).toBe(5);
  });

  it('takes the side with room for every level when the level count fits neither side', () => {
    // (A1:D2 with three levels: only its four columns can hold three)
    const b = levelBlock('Sheet1!$A$1:$D$2', 3, 0, undefined)!;
    expect(b.levels).toBe(3);
    expect(b.cells).toBe(2);
    expect(b.ref(0)).toBe('Sheet1!$D$1:$D$2');
    // (and its rows, when only they can)
    expect(levelBlock('Sheet1!$A$1:$B$4', 3, 0, undefined)!.ref(0)).toBe('Sheet1!$A$4:$B$4');
  });

  it('is read the same way for its cached labels as for the chart (a block with no point count)', () => {
    // (A1:C2, two levels in two rows, two of three labels cached: the chart's categories run across the columns)
    const lvl = (labels: string[]) => `<c:lvl>${labels.map((t, i) => `<c:pt idx="${i}"><c:v>${t}</c:v></c:pt>`).join('')}</c:lvl>`;
    const ser = `<c:ser><c:idx val="0"/><c:order val="0"/><c:cat><c:multiLvlStrRef><c:f>Sheet1!$A$1:$C$2</c:f><c:multiLvlStrCache>${lvl(['x', 'y'])}${lvl(['P', 'Q'])}</c:multiLvlStrCache></c:multiLvlStrRef></c:cat>`
      + '<c:val><c:numRef><c:f>Sheet1!$A$3:$C$3</c:f><c:numCache><c:ptCount val="3"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>2</c:v></c:pt><c:pt idx="2"><c:v>3</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>';
    const xml = `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/>${ser}<c:axId val="1"/><c:axId val="2"/></c:barChart></c:plotArea></c:chart></c:chartSpace>`;
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const chart = readChartXml(doc, { row: 0, col: 0, dx: 0, dy: 0 }, 400, 300, 1)!.chart;
    expect(chart.series[0].x).toBe('=Sheet1!$A$2:$C$2');
    const caches = cachesOf(doc);
    expect(caches.find((c) => c.values.includes('x'))?.ref).toBe('Sheet1!$A$2:$C$2');
    expect(caches.find((c) => c.values.includes('P'))?.ref).toBe('Sheet1!$A$1:$C$1');
  });
});

// ---------------------------------------------------------------- PowerPoint adjust values

describe('Excel lows 1413 ▸ a shape\'s adjust values as PowerPoint files keep them', () => {
  const gd = (n: number, name = (i: number) => `adj${i}`) => Array.from({ length: n }, (_, i) => `<a:gd name="${name(i)}" fmla="val ${i}"/>`).join('');

  it('writes only the adjust values that the picture settings would keep: a dozen, short names, plain numbers', () => {
    expect(geoGeomXml('roundRect', 100, 50, { prst: 'roundRect', gd: gd(2) })).toContain(gd(2));
    // (thirteen guides, or a name 30 letters long: left out, as for a picture's shape)
    expect(geoGeomXml('roundRect', 100, 50, { prst: 'roundRect', gd: gd(13) })).not.toContain('<a:gd');
    expect(geoGeomXml('roundRect', 100, 50, { prst: 'roundRect', gd: gd(1, () => 'a'.repeat(30)) })).not.toContain('<a:gd');
    expect(geoGeomXml('roundRect', 100, 50, { prst: 'roundRect', gd: '<a:gd name="adj" fmla="val 12345678901"/>' })).not.toContain('<a:gd');
  });
});

// ---------------------------------------------------------------- the grid's hidden name

describe('Excel lows 1413 ▸ an area of the grid\'s name that can\'t be read', () => {
  const grid = { cols: [0], rows: [1, 4] };
  it('is not taken for a row Excel took out (only #REF! is)', () => {
    // (row 5 written as a block, as no Excel writes it: where row 5 went is not known)
    const m = readGridName('Calc!$A:$A,Calc!$3:$3,Calc!$5:$6', grid);
    expect(m.rowGone?.(4)).toBe(false);
    expect(m.rowListed?.(4)).toBeUndefined();
    expect(m.rowListed?.(1)).toBe(2);
    const gone = readGridName('Calc!$A:$A,Calc!$3:$3,Calc!#REF!', grid);
    expect(gone.rowGone?.(4)).toBe(true);
    // (so a single cell there is not turned into #REF!)
    expect(moveFormula('=MW($A$5)', 'Calc', { row: 0, col: 1 }, { row: 0, col: 1 }, m)).not.toContain('#REF!');
    expect(moveFormula('=MW($A$5)', 'Calc', { row: 0, col: 1 }, { row: 0, col: 1 }, gone)).toContain('#REF!');
  });

  it('looks for #REF! in the area only, not in a sheet name holding it', () => {
    const named = readGridName("'#REF! x'!$A:$A,'#REF! x'!$3:$3,'#REF! x'!$5:$6", grid);
    expect(named.rowGone?.(4)).toBe(false);
    expect(readGridName("'#REF! x'!$A:$A,'#REF! x'!$3:$3,'#REF! x'!#REF!", grid).rowGone?.(4)).toBe(true);
    // (and a bare #REF!, with no sheet before it)
    expect(readGridName("'#REF! x'!$A:$A,'#REF! x'!$3:$3,#REF!", grid).rowGone?.(4)).toBe(true);
  });
});

describe('Excel lows 1413 ▸ the places just inside blocks do not use up the grid name\'s room', () => {
  it('keeps every end of many fixed blocks, listing the places inside them only in the room left', () => {
    // (200 blocks of six rows each, every end different: their 400 ends alone fill most of the 8000 characters)
    const cells = Array.from({ length: 200 }, (_, k) => ({ r: k, c: 1, wrote: 1, formula: `=SUM($A$${10 + k * 10}:$A$${15 + k * 10})` }));
    const ms = { name: 'Calc', id: 1, defs: [], chemCols: [], cells } as unknown as ModelSheet;
    const g = gridOf(ms, 'Calc')!;
    const ends = cells.flatMap((_, k) => [9 + k * 10, 14 + k * 10]);
    expect(g.rows).toEqual(expect.arrayContaining(ends));
  });

  it('lists the places inside a block with a relative end, so it shrinks when Excel takes out its last row', () => {
    const ms = { name: 'Calc', id: 1, defs: [], chemCols: [], cells: [{ r: 0, c: 1, wrote: 1, formula: '=SUMPRODUCT(MW($A$2:A5))' }] } as unknown as ModelSheet;
    const g = gridOf(ms, 'Calc')!;
    expect(g.rows).toEqual(expect.arrayContaining([1, 2, 3, 4]));
    // (Excel took out row 5: the name says #REF! for it, the rows before it stay)
    const area = (r: number) => (r === 4 ? 'Calc!#REF!' : `Calc!$${r + 1}:$${r + 1}`);
    const name = [...g.cols.map((c) => `Calc!$${String.fromCharCode(65 + c)}:$${String.fromCharCode(65 + c)}`), ...g.rows.map(area)].join(',');
    const m = readGridName(name, g);
    expect(moveFormula('=SUMPRODUCT(MW($A$2:A5))', 'Calc', { row: 0, col: 1 }, { row: 0, col: 1 }, m)).toBe('=SUMPRODUCT(MW($A$2:A4))');
  });

  it('lists the places just inside other sheets\' blocks after this sheet\'s relative ends', () => {
    // (150 blocks on another sheet, every end different: their ends and the places inside them together are over the
    // 8000 characters; this sheet's own =SUMPRODUCT(MW($A$2:A5)) keeps its relative end, row 5)
    const others = Array.from({ length: 150 }, (_, k) => ({ r: k, c: 1, wrote: 1, formula: `=SUM(Calc!$A$${100 + k * 10}:$A$${105 + k * 10})` }));
    const other = { name: 'Other', id: 2, defs: [], chemCols: [], cells: others } as unknown as ModelSheet;
    const calc = { name: 'Calc', id: 1, defs: [], chemCols: [], cells: [{ r: 0, c: 1, wrote: 1, formula: '=SUMPRODUCT(MW($A$2:A5))' }] } as unknown as ModelSheet;
    const cross = crossRefs([{ ms: calc, name: 'Calc' }, { ms: other, name: 'Other' }]).get('calc')!;
    const g = gridOf(calc, 'Calc', cross)!;
    expect(g.rows).toContain(4);
    // (and the other sheet's ends all)
    expect(g.rows).toEqual(expect.arrayContaining(others.flatMap((_, k) => [99 + k * 10, 104 + k * 10])));
  });

  it('lists a block\'s relative end before the rows of a thousand single cells, which take only the room left', () => {
    // (a thousand rows' formulas with single cells, =C1/MW(A1) and on: their rows alone are over the 8000 characters)
    const cells = Array.from({ length: 1000 }, (_, k) => ({ r: k, c: 3, wrote: 1, formula: `=C${k + 1}/MW(A${k + 1})` }));
    cells.push({ r: 0, c: 4, wrote: 1, formula: '=SUMPRODUCT(MW($A$2:A1000))' });
    const g = gridOf({ name: 'Calc', id: 1, defs: [], chemCols: [], cells } as unknown as ModelSheet, 'Calc')!;
    expect(g.rows).toEqual(expect.arrayContaining([1, 999]));
    // and the places just inside it before them as well (row 999, 0-based 998)
    expect(g.rows).toContain(998);
  });
});

describe('Excel lows 1413 ▸ a single cell with a relative row in a chemistry formula', () => {
  // (Excel took out row 7, 0-based 6: the rows after it are one up; every row is listed)
  const took: Mover = {
    row: (r) => (r === 6 ? null : r > 6 ? r - 1 : r),
    col: (c) => c,
    rowGone: (r) => r === 6,
    colGone: () => false,
    rowListed: (r) => (r === 6 ? null : r > 6 ? r - 1 : r),
  };

  it('stays where Excel keeps it when a row between it and the formula is taken out', () => {
    // the formula moves from row 10 to row 9; A5, above the row taken out, stays A5 in Excel
    expect(moveFormula('=MW(A5)', 'Calc', { row: 9, col: 1 }, { row: 8, col: 1 }, took, true, true)).toBe('=MW(A5)');
    // and one below it comes up with it
    expect(moveFormula('=MW(A9)', 'Calc', { row: 9, col: 1 }, { row: 8, col: 1 }, took, true, true)).toBe('=MW(A8)');
    // (the row taken out itself: #REF!, as in Excel)
    expect(moveFormula('=MW(A7)', 'Calc', { row: 9, col: 1 }, { row: 8, col: 1 }, took, true, true)).toBe('=MW(#REF!)');
  });

  it('is listed in the grid\'s name, so a file Excel changed can say where it went', () => {
    const ms = { name: 'Calc', id: 1, defs: [], chemCols: [], cells: [{ r: 9, c: 1, wrote: 46, formula: '=MW(A5)' }] } as unknown as ModelSheet;
    expect(gridOf(ms, 'Calc')!.rows).toContain(4);
  });

  it('its rows are not used to guess where rows above them went', () => {
    const ms = { name: 'Calc', id: 1, defs: [], chemCols: [], cells: [{ r: 9, c: 1, wrote: 46, formula: '=MW(A5)' }] } as unknown as ModelSheet;
    const g = gridOf(ms, 'Calc')!;
    expect(g.cross).toEqual([4, 9]);
    // (Excel took out row 3: rows 5 and 10 are one up; row 2, above it, is not known to have moved)
    const m = readGridName('Calc!$A:$A,Calc!$B:$B,Calc!$4:$4,Calc!$9:$9', g);
    expect(m.row(1)).toBe(1);
    expect(m.row(9)).toBe(8);
  });

  it('still moves with its cell when the grid doesn\'t list its row', () => {
    const unlisted: Mover = { ...took, rowListed: (r) => (r === 6 ? null : undefined) };
    expect(moveFormula('=MW(A5)', 'Calc', { row: 9, col: 1 }, { row: 8, col: 1 }, unlisted, true, true)).toBe('=MW(A4)');
  });
});

// ---------------------------------------------------------------- pictures in cells

describe('Excel lows 1413 ▸ a picture placed in a cell through Paste Special and Paste Values', () => {
  const book = () => {
    const wb = new Workbook(['Data']);
    wb.build(() => { wb.sheet.setCell(0, 0, { input: '#VALUE!', rich: { vm: 1, input: '#VALUE!' } }); wb.sheet.setCell(1, 0, { rich: { vm: 2 } }); });
    return wb;
  };
  const R = { r1: 0, c1: 0, r2: 1, c2: 0 };

  it('Paste Special ▸ All, Values and Skip Blanks keep it', () => {
    for (const what of ['all', 'values', 'no-borders'] as const) {
      const wb = book(), s = wb.sheet;
      const block = s.copy(R);
      wb.edit('paste', () => pasteSpecial(s, { row: 5, col: 2 }, block, { what, op: 'none', skipBlanks: true, transpose: false } as never));
      expect(pointerOf(s.cell(5, 2))).toBe(1);
      expect(pointerOf(s.cell(6, 2))).toBe(2);
    }
  });

  it('Skip Blanks passes over a cell holding only a picture when the picture is not pasted', () => {
    // (Formulas, and All into another workbook, which doesn't hold the picture: the cell is blank, and the one under it stays)
    const wb = book(), s = wb.sheet;
    wb.edit('t', () => s.setInput(6, 2, '7'));
    wb.edit('paste', () => pasteSpecial(s, { row: 5, col: 2 }, s.copy(R), { what: 'formulas', op: 'none', skipBlanks: true, transpose: false } as never));
    expect(s.cell(6, 2)?.input).toBe('7');
    const other = new Workbook(['Other']);
    other.edit('t', () => other.sheet.setInput(1, 0, '7'));
    other.edit('paste', () => pasteSpecial(other.sheet, { row: 0, col: 0 }, s.copy(R), { what: 'all', op: 'none', skipBlanks: true, transpose: false } as never));
    expect(other.sheet.cell(1, 0)?.input).toBe('7');
  });

  it('Paste Special ▸ Values with an operation does not', () => {
    const wb = book(), s = wb.sheet;
    const block = s.copy(R);
    wb.edit('paste', () => pasteSpecial(s, { row: 5, col: 2 }, block, { what: 'values', op: 'add', skipBlanks: false, transpose: false } as never));
    expect(pointerOf(s.cell(5, 2))).toBeUndefined();
  });

  it('Paste Values keeps it', () => {
    const wb = book(), s = wb.sheet;
    const block = s.copy(R);
    wb.edit('paste', () => s.paste({ row: 5, col: 2 }, block, 'values'));
    expect(pointerOf(s.cell(5, 2))).toBe(1);
    expect(pointerOf(s.cell(6, 2))).toBe(2);
  });

  it('not into another workbook, which doesn\'t hold the picture', () => {
    const wb = book(), other = new Workbook(['Other']);
    const block = wb.sheet.copy(R);
    other.edit('paste', () => pasteSpecial(other.sheet, { row: 0, col: 0 }, block, { what: 'all', op: 'none', skipBlanks: false, transpose: false } as never));
    expect(other.sheet.cell(0, 0)?.rich).toBeUndefined();
  });
});

describe('Excel lows 1413 ▸ a picture placed in a cell pasted from the clipboard\'s own copy read back', () => {
  const book = () => {
    const wb = new Workbook(['Data']);
    wb.build(() => { wb.sheet.setCell(0, 0, { input: '#VALUE!', rich: { vm: 1, input: '#VALUE!' } }); wb.sheet.setCell(1, 0, { rich: { vm: 2 } }); });
    return wb;
  };
  const R = { r1: 0, c1: 0, r2: 1, c2: 0 };

  it('goes with it into the workbook it was copied from only', () => {
    const wb = book(), s = wb.sheet, other = new Workbook(['Other']);
    const text = ownClipText(s.copy(R), wb);
    const back = JSON.parse(text);
    const here = reviveBlock(back.block, back.book, wb);
    // (a plain paste, and Paste Special ▸ All)
    wb.edit('paste', () => s.paste({ row: 5, col: 2 }, here, 'all'));
    expect(pointerOf(s.cell(5, 2))).toBe(1);
    expect(pointerOf(s.cell(6, 2))).toBe(2);
    wb.edit('paste', () => pasteSpecial(s, { row: 5, col: 4 }, here, { what: 'all', op: 'none', skipBlanks: false, transpose: false } as never));
    expect(pointerOf(s.cell(5, 4))).toBe(1);
    const there = reviveBlock(back.block, back.book, other);
    other.edit('paste', () => other.sheet.paste({ row: 0, col: 0 }, there, 'all'));
    expect(other.sheet.cell(0, 0)?.rich).toBeUndefined();
  });

  it('Paste Values keeps it when the copy holds a formula as well', () => {
    // (the copy's shown values have empty places, which JSON keeps as null)
    const wb = book(), s = wb.sheet;
    wb.edit('f', () => s.setInput(2, 0, '=1+1'));
    const back = JSON.parse(ownClipText(s.copy({ r1: 0, c1: 0, r2: 2, c2: 0 }), wb));
    wb.edit('paste', () => s.paste({ row: 5, col: 2 }, reviveBlock(back.block, back.book, wb), 'values'));
    expect(pointerOf(s.cell(5, 2))).toBe(1);
    expect(pointerOf(s.cell(6, 2))).toBe(2);
    expect(s.cell(7, 2)?.input).toBe('2');
    const again = JSON.parse(ownClipText(s.copy({ r1: 0, c1: 0, r2: 2, c2: 0 }), wb));
    wb.edit('paste', () => pasteSpecial(s, { row: 5, col: 4 }, reviveBlock(again.block, again.book, wb), { what: 'values', op: 'none', skipBlanks: false, transpose: false } as never));
    expect(pointerOf(s.cell(6, 4))).toBe(2);
  });

  it('a damaged copy\'s pointer is not kept', () => {
    const wb = book();
    const back = JSON.parse(ownClipText(wb.sheet.copy(R), wb));
    back.block.cells[0][0].rich.vm = '1 x';
    back.block.cells[1][0].rich.vm = 0;
    const got = reviveBlock(back.block, back.book, wb);
    expect(got.cells[0][0]?.rich).toBeUndefined();
    expect(got.cells[1][0]?.rich).toBeUndefined();
    expect(got.cells[0][0]?.input).toBe('#VALUE!');
    // (and a cell holding one is written with no pointer)
    expect(pointerOf({ rich: { vm: 1.5 } } as never)).toBeUndefined();
    expect(pointerOf({ rich: { vm: '2' } } as never)).toBeUndefined();
  });
});

// ---------------------------------------------------------------- dashboards

describe('Excel lows 1413 ▸ a chart added in Excel to a dashboard\'s stand-in', () => {
  it('goes to the sheet beside it, reading the cells there, and the dashboard\'s own chart does not', async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('x', () => [['Catalyst', 'Runs'], ['Pd', '1'], ['Ni', '3']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t))));
    const chart = { id: 121, kind: 'column', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, legend: 'none',
      series: [{ name: '=Data!$B$1', x: '=Data!$A$2:$A$3', y: '=Data!$B$2:$B$3' }] } as Chart;
    wb.edit('d', () => wb.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: [{ id: 120, kind: 'chart', x: 0, y: 0, w: 6, h: 5, chart }] }));
    const f = await saved(wb);
    // Excel's copy of the stand-in's chart, made there: a second frame named as Excel names a new chart
    const drawing = Object.keys(f).find((k) => /^xl\/drawings\/drawing\d+\.xml$/.test(k) && text(f, k).includes('Chart 121'))!;
    const xml = text(f, drawing);
    const anchor = /<xdr:twoCellAnchor[\s\S]*?<\/xdr:twoCellAnchor>/.exec(xml)![0];
    expect(anchor).toContain('Chart 121');
    f[drawing] = strToU8(xml.replace('</xdr:wsDr>', anchor.replace('name="Chart 121"', 'name="Chart 2"').replace(/cNvPr id="\d+"/, 'cNvPr id="99"') + '</xdr:wsDr>'));
    const { book, warnings } = await reopen(f);
    expect(book.sheets.map((x) => x.name)).toEqual(['Data', 'Dash', 'Dash (Excel)']);
    const side = book.sheets[2];
    expect(side.charts).toHaveLength(1);
    expect(side.charts[0].series[0].y).toMatch(/^='Dash \(Excel\)'!/);
    expect(book.sheets[1].dashboard?.tiles).toHaveLength(1);
    expect(warnings.join(' ')).toContain('1 chart added');
  });

  it('keeps the stand-in\'s hidden rows and columns on the sheet beside it, so its chart leaves them out', async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    wb.edit('x', () => [['Catalyst', 'Runs'], ['Pd', '1'], ['Ni', '3']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t))));
    const chart = { id: 141, kind: 'column', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, legend: 'none',
      series: [{ name: '=Data!$B$1', x: '=Data!$A$2:$A$3', y: '=Data!$B$2:$B$3' }] } as Chart;
    wb.edit('d', () => wb.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: [{ id: 140, kind: 'chart', x: 0, y: 0, w: 6, h: 5, chart }] }));
    const f = await saved(wb);
    const drawing = Object.keys(f).find((k) => /^xl\/drawings\/drawing\d+\.xml$/.test(k) && text(f, k).includes('Chart 141'))!;
    const xml = text(f, drawing);
    const anchor = /<xdr:twoCellAnchor[\s\S]*?<\/xdr:twoCellAnchor>/.exec(xml)![0];
    f[drawing] = strToU8(xml.replace('</xdr:wsDr>', anchor.replace('name="Chart 141"', 'name="Chart 2"').replace(/cNvPr id="\d+"/, 'cNvPr id="99"') + '</xdr:wsDr>'));
    // (in Excel, the stand-in's row 2 hidden: the chart Excel added leaves it out)
    const sheet = Object.keys(f).find((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k) && /<row r="2"/.test(text(f, k)) && text(f, k).includes('<drawing'))!;
    f[sheet] = strToU8(text(f, sheet).replace(/<row r="2"/, '<row r="2" hidden="1"'));
    const { book } = await reopen(f);
    const side = book.sheetNamed('Dash (Excel)')!;
    expect(side.hiddenRows.has(1)).toBe(true);
    expect(side.charts).toHaveLength(1);
    expect(chartData(book, side, side.charts[0])[0].ys).toHaveLength(1);
  });

  it('takes the cells it reads along in a file saved before the stand-in\'s cells were listed', async () => {
    const wb = new Workbook(['Data']);
    const s = wb.sheet;
    const chart = { id: 131, kind: 'column', at: { row: 0, col: 0, dx: 0, dy: 0 }, w: 400, h: 300, x: {}, y: {}, legend: 'none',
      series: [{ name: '=Data!$B$1', x: '=Data!$A$2:$A$3', y: '=Data!$B$2:$B$3' }] } as Chart;
    wb.edit('x', () => [['Catalyst', 'Runs'], ['Pd', '1'], ['Ni', '3']].forEach((row, r) => row.forEach((t, c) => s.setInput(r, c, t))));
    wb.edit('d', () => wb.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: [{ id: 130, kind: 'chart', x: 0, y: 0, w: 6, h: 5, chart }] }));
    const f = await saved(wb);
    // (the saved model as an older Chemweave wrote it: no list of the stand-in's cells)
    const item = text(f, 'customXml/item1.xml');
    const body = /<chemIllustrator[^>]*>([\s\S]*)<\/chemIllustrator>/.exec(item)!;
    const un = (t: string) => t.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const model = JSON.parse(un(body[1]), (k, v) => (k === 'standIn' ? undefined : v));
    expect(JSON.stringify(model)).not.toContain('standIn');
    f['customXml/item1.xml'] = strToU8(item.replace(body[1], esc(JSON.stringify(model))));
    const drawing = Object.keys(f).find((k) => /^xl\/drawings\/drawing\d+\.xml$/.test(k) && text(f, k).includes('Chart 131'))!;
    const xml = text(f, drawing);
    const anchor = /<xdr:twoCellAnchor[\s\S]*?<\/xdr:twoCellAnchor>/.exec(xml)![0];
    f[drawing] = strToU8(xml.replace('</xdr:wsDr>', anchor.replace('name="Chart 131"', 'name="Chart 2"').replace(/cNvPr id="\d+"/, 'cNvPr id="99"') + '</xdr:wsDr>'));
    const { book, warnings } = await reopen(f);
    expect(book.sheets.map((x) => x.name)).toEqual(['Data', 'Dash', 'Dash (Excel)']);
    const side = book.sheets[2];
    expect(side.charts).toHaveLength(1);
    // (the stand-in's cells the chart reads are there with it)
    expect(side.cells.size).toBeGreaterThan(0);
    expect(warnings.join(' ')).toContain('pictures, shapes, notes or embedded objects, and no charts but its tiles');
  });
});

describe('Excel lows 1413 ▸ an object embedded in Excel on a dashboard\'s stand-in', () => {
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
  const X14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main';

  it('goes to the sheet beside it and is saved there', async () => {
    const wb = new Workbook(['Screen']);
    wb.build(() => { wb.sheet.setInput(0, 0, 'Catalyst'); wb.addSheet('Dash').setDashboard({ ...newDashboard(), tiles: [{ id: 300, kind: 'text', x: 0, y: 0, w: 4, h: 1, text: 'Screen' } as never] }); });
    const f = await saved(wb);
    // Excel's sheet: an embedded object (a Word document, its bytes made up) added at C2, with its picture
    const S = 'xl/worksheets/sheet2.xml';
    const oleRid = 'rIdOle1', imgRid = 'rIdImg1';
    const rels = f['xl/worksheets/_rels/sheet2.xml.rels'] ? text(f, 'xl/worksheets/_rels/sheet2.xml.rels') : `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
    f['xl/worksheets/_rels/sheet2.xml.rels'] = strToU8(rels.replace('</Relationships>',
      `<Relationship Id="${oleRid}" Type="${R}/oleObject" Target="../embeddings/oleObject9.bin"/><Relationship Id="${imgRid}" Type="${R}/image" Target="../media/image9.emf"/></Relationships>`));
    f['xl/embeddings/oleObject9.bin'] = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 4, 5]);
    f['xl/media/image9.emf'] = new Uint8Array([1, 0, 0, 0, 9, 9, 9]);
    f['[Content_Types].xml'] = strToU8(text(f, '[Content_Types].xml').replace('</Types>', '<Default Extension="bin" ContentType="application/vnd.openxmlformats-officedocument.oleObject"/><Default Extension="emf" ContentType="image/x-emf"/></Types>'));
    const anchor = '<anchor moveWithCells="1"><from><xdr:col>2</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></from>' +
      '<to><xdr:col>4</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>6</xdr:row><xdr:rowOff>0</xdr:rowOff></to></anchor>';
    const ole = '<oleObjects><mc:AlternateContent><mc:Choice Requires="x14">' +
      `<oleObject progId="Word.Document.12" shapeId="1025" r:id="${oleRid}"><objectPr defaultSize="0" autoPict="0" r:id="${imgRid}">${anchor}</objectPr></oleObject>` +
      `</mc:Choice><mc:Fallback><oleObject progId="Word.Document.12" shapeId="1025" r:id="${oleRid}"/></mc:Fallback></mc:AlternateContent></oleObjects>`;
    f[S] = strToU8(text(f, S)
      .replace(/<worksheet [^>]*>/, (w) => w.replace('<worksheet ', `<worksheet xmlns:mc="${MC}" xmlns:x14="${X14}" xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" `).replace(/xmlns:r="[^"]*"/, '') .replace('<worksheet ', `<worksheet xmlns:r="${R}" `))
      .replace('</worksheet>', `${ole}</worksheet>`));
    const { book, warnings } = await reopen(f);
    expect(book.sheets.map((x) => x.name)).toEqual(['Screen', 'Dash', 'Dash (Excel)']);
    expect(book.sheets[1].ole ?? []).toHaveLength(0);
    expect(book.sheets[2].ole).toHaveLength(1);
    expect(warnings.join(' ')).toContain('1 embedded object added');
    // saved again: the object is in the side sheet's part
    const again = await saved(book);
    expect(text(again, 'xl/worksheets/sheet3.xml')).toContain('progId="Word.Document.12"');
  });
});

// ---------------------------------------------------------------- untested paths

describe('Excel lows 1413 ▸ a picture of a type known only by its name', () => {
  it('gets the type its name says among the other kinds Office files hold, when neither its type nor its bytes say', () => {
    // (made-up bytes no picture type starts with, in parts named as HD Photo and icon pictures are)
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(picturePart(undefined, 'wdp', bytes)).toEqual({ ext: 'wdp', type: 'image/vnd.ms-photo', byDefault: false });
    expect(picturePart(undefined, 'ico', bytes)?.type).toBe('image/vnd.microsoft.icon');
    expect(pictureTypeOf('ppt/media/image1.wdp', bytes)).toBe('image/vnd.ms-photo');
    // (bytes that say a kind win over the name)
    expect(picturePart(undefined, 'wdp', new Uint8Array([0x49, 0x49, 0x2a, 0x00, 0, 0, 0, 0]))?.type).toBe('image/tiff');
    // (and a name that is none of them gives no type)
    expect(pictureTypeOf('ppt/media/image1.qqq', bytes)).toBeNull();
  });
});

describe('Excel lows 1413 ▸ a chart whose data workbook is too big to keep', () => {
  it('is read without the workbook, and says so (over 32 MB)', () => {
    const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
    const chart = `<c:chartSpace xmlns:c="${C}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:chart><c:plotArea><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>` +
      '<c:ser><c:idx val="0"/><c:order val="0"/><c:val><c:numRef><c:f>Sheet1!$B$2:$B$3</c:f><c:numCache><c:ptCount val="2"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="1"><c:v>2</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>' +
      '<c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart>' +
      '<c:externalData r:id="rId1"/></c:chartSpace>';
    const doc = new DOMParser().parseFromString(chart, 'application/xml');
    const make = (size: number) => {
      const book = new Uint8Array(size);
      book[0] = 0x50; book[1] = 0x4b;
      return {
        xml: () => doc,
        rels: () => new Map([['rId1', { type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package', target: 'ppt/embeddings/Book1.xlsx' }]]),
        bytes: () => book,
      } as unknown as Parameters<typeof readChart>[0];
    };
    const big = readChart(make(32 * 1024 * 1024 + 1), 'ppt/charts/chart1.xml', 300, 200)!;
    expect(big.bookTooBig).toBe(true);
    expect(big.xlsx).toBeUndefined();
    expect(big.box.chart.series).toHaveLength(1);
    const small = readChart(make(64), 'ppt/charts/chart1.xml', 300, 200)!;
    expect(small.bookTooBig).toBeUndefined();
    expect(small.xlsx).toBeTruthy();
  });

  it('is said when the chart is opened in PowerPoint and Word files', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('src/io/pptx-read.ts', 'utf8')).toMatch(/if \(got\.bookTooBig\) this\.warnings\.add\("Some charts have a data workbook over 32 MB/);
    expect(readFileSync('src/io/docx-read.ts', 'utf8')).toMatch(/if \(got\.bookTooBig\) this\.warn\('chartBook'\)/);
  });
});

describe('Excel lows 1413 ▸ a chart series over a whole sheet with a far cell in use', () => {
  it('reads at most a set number of cells', () => {
    const wb = new Workbook(['Data']);
    wb.edit('x', () => { wb.sheet.setInput(0, 0, '1'); wb.sheet.setInput(1048575, 16383, '2'); });
    const got = refValues(wb, '=Data!$A:$XFD', wb.sheet)!;
    expect(got.length).toBe(MAX_REF_CELLS);
    expect(got[0]).toBe(1);
    // (a union of such blocks as well)
    expect(refValues(wb, '=(Data!$A:$XFD,Data!$A:$XFD)', wb.sheet)!.length).toBe(MAX_REF_CELLS);
    // (and a whole column, every row in use, is read whole)
    expect(refValues(wb, '=Data!$A:$A', wb.sheet)!.length).toBe(1048576);
  });
});
