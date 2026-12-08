// @vitest-environment jsdom
//
// Fixes from the review of batch #809's spreadsheet changes: what a file saved here says comes back
// as it was, and what was changed in Excel is taken. Files are built here; placeholder data.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { writeXlsx, readXlsx, type XlsxPictures } from '../src/io/xlsx';
import { Workbook } from '../src/sheet/workbook';
import { chartFromRange } from '../src/sheet/chart';

const pictures: XlsxPictures = { box: () => ({ w: 60, h: 40 }), picture: async () => null };
type Files = Record<string, Uint8Array>;
const text = (f: Files, name: string) => strFromU8(f[name]);
const edit = (f: Files, name: string, fn: (t: string) => string) => { const was = text(f, name); const now = fn(was); expect(now).not.toBe(was); f[name] = strToU8(now); };
const saved = async (wb: Workbook): Promise<Files> => unzipSync(await writeXlsx(wb, pictures));
const reopen = (f: Files) => readXlsx(zipSync(f));

/** x in A2:A5, x² in B2:B5, headers in row 1. */
function squares(): Workbook {
  const wb = new Workbook(['Data']);
  const s = wb.sheet;
  wb.edit('x', () => {
    s.setInput(0, 0, 'x'); s.setInput(0, 1, 'y');
    for (let i = 1; i <= 4; i++) { s.setInput(i, 0, String(i)); s.setInput(i, 1, String(i * i)); }
  });
  return wb;
}

describe('a histogram\'s title size', () => {
  it('keeps the size given here when the file is opened again', async () => {
    const wb = squares();
    wb.edit('c', () => {
      const c = chartFromRange(wb.sheet, { r1: 0, c1: 1, r2: 4, c2: 1 }, 'histogram');
      c.title = 'Spread';
      c.titleSize = 30;
      wb.sheet.setCharts([c]);
    });
    const c = (await reopen(await saved(wb))).book.sheets[0].charts[0];
    expect(c.kind).toBe('histogram');
    expect(c.titleSize).toBe(30);
  });
  it('on a chart with its own text size, gets no size of its own on opening', async () => {
    const wb = squares();
    wb.edit('c', () => {
      const c = chartFromRange(wb.sheet, { r1: 0, c1: 1, r2: 4, c2: 1 }, 'box');
      c.title = 'Spread';
      c.fontSize = 16;
      wb.sheet.setCharts([c]);
    });
    const c = (await reopen(await saved(wb))).book.sheets[0].charts[0];
    expect(c.fontSize).toBe(16);
    expect(c.titleSize).toBeUndefined();
  });
});

describe('a chart title set lower in Excel', () => {
  it('is taken from Excel', async () => {
    const wb = squares();
    wb.edit('c', () => {
      const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: 4, c2: 1 }, 'scatter');
      c.title = 'kobs';
      wb.sheet.setCharts([c]);
    });
    const f = await saved(wb);
    edit(f, 'xl/charts/chart1.xml', (t) => t.replace(/(<a:r><a:rPr lang="en-US" sz="\d+" b="0")\/><a:t>kobs<\/a:t><\/a:r>/, '$1/><a:t>k</a:t></a:r>$1 baseline="-25000"/><a:t>obs</a:t></a:r>'));
    const c = (await reopen(f)).book.sheets[0].charts[0];
    expect(c.title).toBe('k_{obs}');
  });
});
