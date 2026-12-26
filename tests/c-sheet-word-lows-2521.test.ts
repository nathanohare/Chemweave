// @vitest-environment jsdom
//
// Coordinators #2521 and #2519: formulas that read their own cell through INDIRECT, t with very many degrees of freedom, arrays of a name's
// or a turned block's cells in an Excel file, PivotTable sources that share a name with a table, and tracked changes in Word files.
// The numbers are made up unless a source is given.

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { newDocument, objectRun, type DocObject, type DocText } from '../src/document/document';
import { parseRev, revText } from '../src/document/revisions';
import { writeDocumentFile } from '../src/io/doc-files';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import type { TextRun } from '../src/model';
import * as arrays from '../src/sheet/array-formulas';
import { needsDynamic } from '../src/sheet/array-formulas';
import { newPivotId } from '../src/sheet/pivot';
import { writePivot } from '../src/sheet/pivot-sheet';
import { parseRange } from '../src/sheet/refs';
import * as stats from '../src/sheet/stats';
import { newTable } from '../src/sheet/table-styles';
import { isError } from '../src/sheet/values';
import { Workbook } from '../src/sheet/workbook';

const SLOW = 60000;
const at = (a: string): [number, number] => { const m = /^([A-Z])(\d+)$/.exec(a)!; return [Number(m[2]) - 1, m[1].charCodeAt(0) - 65]; };
/** What A1 shows (an error by its code), with these cells typed. */
const first = (cells: Record<string, string>, names: { name: string; formula: string }[] = []): unknown => {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('Typing', () => { if (names.length) wb.setNames(names); for (const [a, text] of Object.entries(cells)) s.setInput(...at(a), text); });
  const v = s.value(0, 0);
  return isError(v) ? v.code : v;
};
const none = { box: () => ({ w: 60, h: 40 }), picture: async () => null } as never;

describe('a formula that reads its own cell through INDIRECT', () => {
  it('is circular though its value does not depend on it', () => {
    for (const f of ['=INDIRECT("A1")*0', '=0*INDIRECT("A1")', '=LEN(INDIRECT("A1"))', '=ISBLANK(INDIRECT("A1"))', '=COUNT(INDIRECT("A1:A3"))', '=0*INDIRECT("B1")']) expect(first({ A1: f, B1: '=A1' }), f).toBe('#CIRC!');
    // (these ask only where or how large the block is, or take another cell of it)
    expect(['=ROW(INDIRECT("A1"))', '=ROWS(INDIRECT("A1:A4"))', '=INDEX(INDIRECT("A1:A5"),2)', '=SUM(OFFSET(INDIRECT("A1"),1,0))', '=IF(TRUE,5,INDIRECT("A1"))', '=0*INDIRECT("B1")', '=VLOOKUP(7,INDIRECT("A1:B5"),1,FALSE)', '=SUBTOTAL(9,OFFSET(A2,-1,0,3,1))'].map((f) => first({ A1: f, A2: '7', B1: '=IF(TRUE,4,A1)' }))).toEqual([1, 4, 7, 7, 5, 0, 7, 7]);
    expect(first({ A1: '=high*1' }, [{ name: 'high', formula: '=ROWS(INDIRECT("A1:A4"))' }])).toBe(4);
    // (one of a few single values, though the others are not looked at; a block chosen leaves its own cell out)
    expect(first({ A1: '=CHOOSE(1,0*INDIRECT("A1"),5)' })).toBe('#CIRC!');
    expect(first({ A1: '=SUM(CHOOSE(2,INDIRECT("A1:A2"),B1:B2))', B1: '3', B2: '4' })).toBe(7);
    // (these leave its own cell out, whatever they are given; a word in a text is no function)
    expect(['=SUM(DROP(INDIRECT("A1:A2"),1))', '=SUM(TAKE(INDIRECT("A1:A2"),-1))', '=SUM(CHOOSEROWS(INDIRECT("A1:A2"),2))', '=0*INDIRECT("A1")+LEN("DROP(")'].map((f) => first({ A1: f, A2: '7' }))).toEqual([7, 7, 7, '#CIRC!']);
  });
});

describe('the t distribution with 10^16 and more degrees of freedom', () => {
  it('is the normal one near 0 too', () => {
    // Φ(0.01) = 1/2 + φ(0)(x − x³/6 + …), Abramowitz & Stegun 26.2.10
    const phi = 0.5 + (0.01 - 0.01 ** 3 / 6 + 0.01 ** 5 / 40) / Math.sqrt(2 * Math.PI);
    for (const df of [1e16, 1e17, 1e18, 1e20]) expect(stats.tCdf(0.01, df), `${df}`).toBeCloseTo(phi, 12);
    expect(stats.tCdf(0.01, 1e308)).toBeCloseTo(phi, 12);
    // (two equal numbers of degrees of freedom: half of F is below 1, as F and 1/F are alike)
    expect(stats.fCdf(1, 1e308, 1e308)).toBeCloseTo(0.5, 12);
  });
});

describe('a formula saved for Excel', () => {
  it('is a dynamic array where INDEX is told its row by a turned block', () => {
    expect(['=INDEX(A:A,TRANSPOSE(INDIRECT("B1:C1")))', '=INDEX(A:A,ROW(INDIRECT("A5")))'].map(needsDynamic)).toEqual([true, false]);
  });
  it('is a dynamic array where a name stands for a block', async () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('Typing', () => {
      wb.setNames([{ name: 'data', formula: '=Sheet1!$A$1:$A$3' }, { name: 'one', formula: '=Sheet1!$A$1' }, { name: 'again', formula: '=data' }, { name: 'grows', formula: '=OFFSET(Sheet1!$A$1,0,0,COUNT(Sheet1!$A:$A),1)' },
        { name: 'moved', formula: '=OFFSET(data,0,0)' }, { name: 'made', formula: '=INDIRECT("Sheet1!A1:A"&3)' }, { name: 'cell', formula: '=OFFSET(one,1,0)' }]);
      ['1', '2', '3'].forEach((v, r) => s.setInput(r, 0, v));
      ['=SUM(ROW(data))', '=SUM(data*2)', '=SUM(data)', '=SUM(ROW(one))', '=SUM(one*2)', '=SUM(again*2)', '=SUM(grows*2)', '=SUM(moved*2)', '=SUM(made*2)', '=SUM(cell*2)'].forEach((f, r) => s.setInput(r, 2, f));
    });
    const xml = strFromU8(unzipSync(await writeXlsx(wb, none))['xl/worksheets/sheet1.xml']);
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((r) => xml.slice(xml.indexOf(`<c r="C${r}"`)).split('>')[0].includes(' cm="1"'))).toEqual([true, true, false, false, false, true, true, true, true, false]);
  });
  // (Excel's own rule for a file from before arrays spilled: one value of the block, that of the formula's row)
  it('is told a block from a text joined of very many parts', () => {
    const parts = (last: string) => `=INDIRECT(${'"A"&'.repeat(100000)}${last})`;
    expect([...arrays.namesOfBlocks([{ name: 'long', formula: parts('":A3"') }, { name: 'one', formula: parts('"1"') }])]).toEqual(['LONG']);
  }, SLOW);
  it('stays an ordinary one where the file has it so, and is shown with @', async () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('Typing', () => {
      wb.setNames([{ name: 'data', formula: '=Sheet1!$A$1:$A$3' }]);
      ['1', '2', '3'].forEach((v, r) => s.setInput(r, 0, v));
      ['5', '=SUM(data*2)', '=SUM(data)'].forEach((f, r) => s.setInput(r, 2, f));
    });
    const files = unzipSync(await writeXlsx(wb, none));
    changed(files, /worksheets\/sheet1\.xml$/, /<c r="C2"[^>]*>.*?<\/c>/, '<c r="C2"><f>SUM(data*2)</f><v>4</v></c>');
    const { book: again } = await readXlsx(zipSync(files));
    expect([again.sheet.formulas.get([...again.sheet.formulas.keys()][0]), again.sheet.value(1, 2), again.sheet.value(2, 2)]).toEqual(['=SUM(@data*2)', 4, 6]);
    const xml = strFromU8(unzipSync(await writeXlsx(again, none))['xl/worksheets/sheet1.xml']);
    expect(/<c r="C2"[^>]*>.*?<\/f>/.exec(xml)![0]).toBe('<c r="C2"><f>SUM(data*2)</f>');
  });
});

/** A sheet Report with a PivotTable of Data!Runs; Data has a table Runs, and with `named` a name of its own called that too. */
function book(named: boolean): Workbook {
  const wb = new Workbook(['Report', 'Data']), [s, data] = wb.sheets;
  wb.edit('Data', () => {
    [['Run', 'Yield'], ['a', '5'], ['b', '7']].forEach((r, i) => r.forEach((v, c) => data.setInput(i, c, v)));
    data.setTables([{ ...newTable(parseRange('A1:B3')!, []), name: 'Runs', columns: [{ name: 'Run' }, { name: 'Yield' }] } as never]);
    if (named) wb.setNames([{ name: 'Runs', formula: '=Data!$A$1:$B$3', sheet: data }]);
    s.setPivots([{ id: newPivotId(), name: 'P', source: '=Data!Runs', at: { row: 6, col: 0 }, rows: ['Run'], cols: [], values: [{ field: 'Yield', fn: 'sum' }], filters: [], hidden: {}, layout: 'compact', subtotals: true, grandRows: true, grandCols: true } as never]);
    writePivot(s, s.pivots[0]);
  });
  return wb;
}
const changed = (files: Record<string, Uint8Array>, part: RegExp, from: string | RegExp, to: string): void => {
  const n = Object.keys(files).find((k) => part.test(k))!, was = strFromU8(files[n]), now = was.replace(from, to);
  expect(now, n).not.toBe(was);
  files[n] = strToU8(now);
};
const CACHE = /pivotCacheDefinition\d+\.xml$/, BOOK = /xl\/workbook\.xml$/;
const idOf = async (files: Record<string, Uint8Array>) => (await readXlsx(zipSync(files))).book.sheets[0].pivots![0].id;

describe('a PivotTable of a name that a table on its sheet has too', () => {
  it('is the one saved here while nothing changed, and another once it is the table', async () => {
    const wb = book(true), id = wb.sheets[0].pivots![0].id, files = unzipSync(await writeXlsx(wb, none));
    expect(await idOf({ ...files })).toBe(id);
    // (Excel took the name away, and the PivotTable is of the table)
    changed(files, BOOK, /<definedName [^>]*name="Runs"[^>]*>[^<]*<\/definedName>/, '');
    changed(files, CACHE, '<worksheetSource name="Runs" sheet="Data"/>', '<worksheetSource name="Runs"/>');
    expect(await idOf(files)).not.toBe(id);
  });
});

describe('a PivotTable of a table', () => {
  it('is another once a name of the workbook has the table\'s name', async () => {
    const wb = book(false), id = wb.sheets[0].pivots![0].id, files = unzipSync(await writeXlsx(wb, none));
    expect(await idOf({ ...files })).toBe(id);
    changed(files, /tables\/table1\.xml$/, /name="Runs" displayName="Runs"/, 'name="Batches" displayName="Batches"');
    changed(files, BOOK, '</sheets>', '</sheets><definedNames><definedName name="Runs">Data!$A$1:$B$3</definedName></definedNames>');
    expect(await idOf(files)).not.toBe(id);
  });
});

const rev = (kind: 'ins' | 'del', move?: string) => revText({ kind, author: 'Researcher', date: '2026-01-01T00:00:00Z', ...(move ? { move } : {}) });
const doc = (t: Partial<DocText>): DocText => ({ ...newDocument(), ...t }) as DocText;
const deps = (gone = false) => ({ picture: async () => null as never, svgToPng: async () => new Uint8Array(), ...(gone ? { gone: () => (r: TextRun) => parseRev(r.rev)?.kind === 'del' } : {}) }) as never;

describe('a PivotTable of a table that its file names with a sheet', () => {
  it('is of the table on whichever sheet that is', async () => {
    const files = unzipSync(await writeXlsx(book(false), none));
    // (as another program writes it, with a field of its own, so that its parts are kept)
    changed(files, CACHE, '<worksheetSource name="Runs"/>', '<worksheetSource name="Runs" sheet="Data"/>');
    changed(files, CACHE, '<cacheField name="Run"', '<cacheField name="Batch"');
    const { book: again } = await readXlsx(zipSync({ ...files })), saved = unzipSync(await writeXlsx(again, none)), part = Object.keys(saved).find((k) => CACHE.test(k))!;
    expect(again.sheets[0].pivots[0].source).toBe('Runs');
    expect(strFromU8(saved[part])).toContain('<worksheetSource name="Runs"/>');
    // (moved to another sheet since)
    changed(files, CACHE, 'sheet="Data"', 'sheet="Report"');
    expect((await readXlsx(zipSync({ ...files }))).book.sheets[0].pivots[0].source).toBe('Runs');
    // (but a name of the workbook goes before a table of another sheet)
    changed(files, BOOK, '</sheets>', '</sheets><definedNames><definedName name="Runs">Report!$A$1:$B$3</definedName></definedNames>');
    expect((await readXlsx(zipSync({ ...files }))).book.sheets[0].pivots[0].source).toBe('=Report!Runs');
  });

  it('keeps the sheet of a name of one sheet\'s own, also one with letters that Chemweave\'s names don\'t have', async () => {
    const files = unzipSync(await writeXlsx(book(false), none));
    changed(files, CACHE, '<worksheetSource name="Runs"/>', '<worksheetSource name="Rates\u00b2" sheet="Data"/>');
    changed(files, CACHE, '<cacheField name="Run"', '<cacheField name="Batch"');
    changed(files, BOOK, '</sheets>', '</sheets><definedNames><definedName name="Rates\u00b2">Report!$A$1:$B$3</definedName><definedName name="Rates\u00b2" localSheetId="1">Data!$A$1:$B$3</definedName></definedNames>');
    const saved = unzipSync(await writeXlsx((await readXlsx(zipSync(files))).book, none)), part = Object.keys(saved).find((k) => CACHE.test(k))!;
    expect(strFromU8(saved[part])).toContain('<worksheetSource name="Rates\u00b2" sheet="Data"/>');
  });
});

describe('many empty lines that were moved', () => {
  it('are each looked at a few times in saving, however many there are', async () => {
    const lines = (n: number) => doc({ runs: [{ text: `One${'\n'.repeat(n)}Two`, rev: rev('del', 'move1') }], paras: [{}, ...Array.from({ length: n }, () => ({ soft: true }))] });
    // (counted, as the time says little on a busy machine: how often `some` is asked of a line with nothing in it)
    const some = Array.prototype.some;
    let looks = 0;
    const saving = async (n: number) => {
      looks = 0;
      Array.prototype.some = function (this: unknown[], ...args: Parameters<typeof some>) { if (this.every((r) => (r as TextRun | undefined)?.text === '')) looks++; return some.apply(this, args); } as typeof some;
      try { return await writeDocumentFile(lines(n), 'a.docx', deps()); } finally { Array.prototype.some = some; }
    };
    const file = await saving(400);
    expect(looks).toBeLessThan(400 * 20);
    expect(strFromU8(unzipSync(file)['word/document.xml']).match(/<w:moveFrom [^>]*><w:r><w:br\/>/g)?.length).toBe(400);
  }, SLOW);
});

describe('a deleted Reference in a header', () => {
  it('keeps the deleted words of its target in the file, as in the text', async () => {
    const ref = (): DocObject => ({ kind: 'field', code: 'ref', target: 'Here' }) as never;
    const t = doc({ runs: [{ text: 'Kept ' }, { text: 'cut', rev: rev('del') }], paras: [{ marks: ['Here'] }], objects: { 1: ref(), 2: ref() },
      hf: { ...newDocument().hf, bodies: { header: { runs: [{ text: 'See ' }, objectRun(1, {}), { text: ' or ' }, { ...objectRun(2, {}), rev: rev('del') }], paras: [{}] } } } as never });
    const zip = unzipSync(await writeDocumentFile(t, 'a.docx', deps(true))), head = Object.keys(zip).filter((n) => /header\d*\.xml$/.test(n)).map((n) => strFromU8(zip[n])).join('');
    const [stays, goes] = head.split(' or ');
    expect([/Kept/.test(stays), /cut/.test(stays), /Kept cut/.test(goes)]).toEqual([true, false, true]);
  }, SLOW);
});
