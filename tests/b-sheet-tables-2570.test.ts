// @vitest-environment jsdom
//
// Small faults of formulas over whole columns, typed units, charts, comments and files (coordinators #2570, #2135). Every file is built here.

import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { symbolSign } from '../src/io/doc-build';
import { cachesOf } from '../src/io/office-chart';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { CHART_TEXT, chartInk } from '../src/sheet/chart';
import { inRaisedLetters } from '../src/sheet/raised-text';
import { centered } from '../src/sheet/stats';
import { readWithUnit, unitEntry } from '../src/sheet/units';
import { readTyped } from '../src/sheet/values';
import { Workbook } from '../src/sheet/workbook';

const deps = { async picture() { return null; } } as unknown as Parameters<typeof writeXlsx>[1];
const value = (formula: string) => {
  const wb = new Workbook(), s = wb.sheet;
  wb.edit('Type', () => { s.setInput(0, 0, '1'); s.setInput(1, 0, '2'); s.setInput(0, 25, formula); });
  return s.value(0, 25);
};

describe('BYROW and BYCOL', () => {
  it('go to the end of whole columns and rows', () => {
    // (no source needed: a sheet has 1,048,576 rows and 16,384 columns)
    expect(value('=SUM(BYROW(A:B,LAMBDA(r,1)))')).toBe(1048576);
    expect(value('=ROWS(BYROW(A:B,LAMBDA(r,SUM(r))))')).toBe(1048576);
    expect(value('=SUM(BYROW(A:B,LAMBDA(r,SUM(r))))')).toBe(3);
    expect(value('=SUM(BYCOL(3:4,LAMBDA(c,1)))')).toBe(16384);
    expect(value('=SUM(BYROW(A1:B3,LAMBDA(r,1)))')).toBe(3);
  });
  it('go as far as the cells in use where the LAMBDA asks which line it has, not a million times', () => {
    // (two rows in use: with every line worked out, the second would be 1,048,576 × 16,384 of them)
    expect(value('=MAX(BYROW(A:A,LAMBDA(r,IF(SUM(r)>0,ROW(r),0))))')).toBe(2);
    expect(value('=MAX(BYROW(A:A,LAMBDA(x,MAX(BYCOL(2:2,LAMBDA(y,ROW(x)-COLUMN(y)))))))')).toBe(1);
  });
});

describe('A number typed with a unit', () => {
  it('can have a power of ten before %', () => {
    expect(unitEntry('1e2%', '0"%"')).toEqual({ input: '100' });
    expect(unitEntry('1e+2%', '0"%"')).toEqual({ input: '100' });
    // (so that the 85% typed over it later is 85, as in a column headed Yield (%))
    const wb = new Workbook(['Sheet1']), s = wb.sheet;
    wb.edit('Type', () => s.typeInput(0, 0, 'Yield (%)'));
    for (const t of ['1e2%', '85%']) wb.edit('Type', () => s.typeInput(1, 0, t));
    expect(s.value(1, 0)).toBe(85);
  });
  it('shows 30 decimal places at most', () => {
    expect(readTyped(`0.${'1'.repeat(60)}%`).format).toMatch(/^0\.0{30}%/);
    expect(readTyped(`1,000.${'1'.repeat(60)}`).format).toMatch(/^#,##0\.0{30}$/);
    expect(readWithUnit(`0.${'1'.repeat(60)} mL`)?.format).toMatch(/^0\.0{30}"/);
  });
});

describe('A straight line through numbers near the largest there is', () => {
  it('has the mean of them', () => {
    // (no source needed: two and one less of the same number, over three)
    const { mean } = centered(3, (i) => [1.7e308, 1.7e308, -1.7e308][i]);
    expect(mean / 1.7e308).toBeCloseTo(1 / 3, 12);
  });
});

describe('A chart’s text', () => {
  it('is dark on a background that is nearly see-through', () => {
    expect(chartInk({ background: '#00000019' })).toBe(CHART_TEXT);
    // (half black on white is a middle gray, which white shows better on: WCAG 2.2, contrast ratio)
    expect(chartInk({ background: '#0000007f' })).toBe('#ffffff');
    expect(chartInk({ background: '#000000' })).toBe('#ffffff');
  });
});

describe('Text on the line in a cell', () => {
  it('is not made raised letters', () => {
    expect(inRaisedLetters({ input: "'105", runs: [{ text: '10', pos: 'base' }, { text: '5', pos: 'sup' }] } as never)).toBe('10⁵');
  });
});

describe('A SYMBOL field with a Shift-JIS code', () => {
  it('that is no character there shows none', () => {
    // 0x82A0 is あ in Shift-JIS (JIS X 0208 row 4, cell 2); 0x81FF has no second byte 0xFF there
    expect(symbolSign(`SYMBOL ${0x82a0} \\j`, '')?.ch).toBe('あ');
    expect(symbolSign(`SYMBOL ${0x81ff} \\j`, '')).toBeNull();
    // (and 0x0141 is no two bytes of it at all: the character of that number)
    expect(symbolSign(`SYMBOL ${0x141} \\j`, '')?.ch).toBe('Ł');
  });
});

describe('A chart’s kept values', () => {
  it('take only the room of those that are kept', () => {
    const pts = Array.from({ length: 50 }, (_, i) => `<c:pt idx="${i}"><c:v>${i}</c:v></c:pt>`).join('');
    const doc = new DOMParser().parseFromString(`<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:numRef><c:f>Sheet1!$A$1:$A$50</c:f><c:numCache><c:ptCount val="50"/>${pts}</c:numCache></c:numRef></c:chart>`, 'application/xml');
    const file = { values: 0 };
    expect(cachesOf(doc, undefined, file, { points: 10, all: 1000 })[0].values).toHaveLength(10);
    expect(file.values).toBe(10);
  });
});

describe('A comment', () => {
  it('with a line that says Reply: is read back whole from its copy', async () => {
    const wb = new Workbook(), s = wb.sheet;
    wb.edit('Comment', () => s.setNote(0, 0, { kind: 'comment', author: 'Researcher', date: '2026-01-05T10:00:00Z', text: 'See\nReply:\nbelow', replies: [{ author: 'Researcher', date: '2026-01-05T11:00:00Z', text: 'Done' }] }));
    // (the copy for older versions only, as a program that doesn't know threads leaves it)
    const parts = unzipSync(await writeXlsx(wb, deps));
    const kept = Object.fromEntries(Object.entries(parts).filter(([n]) => !/threadedComment|persons|chemweave/i.test(n)).map(([n, b]) => [n, /\.rels$|Content_Types/.test(n) ? strToU8(strFromU8(b).replace(/<(?:Relationship|Override)\b[^>]*(?:threadedComment|persons\/|chemweave)[^>]*\/>/gi, '')) : b]));
    const note = [...(await readXlsx(zipSync(kept))).book.sheet.notes.values()][0];
    expect([note.text, note.replies?.map((r) => r.text)]).toEqual(['See\nReply:\nbelow', ['Done']]);
  });
});
