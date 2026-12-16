// @vitest-environment jsdom
//
// A Word or PowerPoint chart keeps the data workbook it came with (its formulas, its other sheets)
// when the file is saved again and the chart's data was not changed; changing the data makes a
// new one from the chart's cells (coordinators #736, #523, and PowerPoint's twin #709).
//
// The "Word" and "PowerPoint" files here are written by Chemweave and then made to look as Office
// leaves them: our own copy of the chart taken out, and the embedded workbook swapped for one with a
// formula and a second sheet, written by Chemweave's own Excel writer in the test.

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { boxData, newChartBox, type ChartBox } from '../src/sheet/chart-box';
import { Workbook } from '../src/sheet/workbook';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import { Doc, type TextRun } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { readXlsx, writeXlsx } from '../src/io/xlsx';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 1]);
const deps: DocxDeps = { async picture() { return { png: PNG, w: 80, h: 40 }; }, async svgToPng() { return PNG; } };
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const NO_PICTURES = { box: () => ({ w: 0, h: 0 }), picture: async () => null };

function docWith(box: ChartBox): DocText {
  const d = newDocument();
  const n = runStyleOf(d.styles.Normal);
  const runs: TextRun[] = [{ ...n, text: 'Before\n' }, objectRun(1, n), { ...n, text: '\nAfter' }];
  const N = paraFromStyle(d.styles.Normal, {});
  return { ...d, runs: rt.normalizeRuns(runs), paras: [N, N, N], objects: { 1: { kind: 'picture', src: 'data:image/png;base64,AA==', w: 360, h: 216, chart: box } } };
}

function deckWith(box: ChartBox): Promise<Uint8Array> {
  const d = Deck.design(new Doc(), { w: 960, h: 540 });
  const doc = d.docOf(0);
  doc.edit('chart', () => doc.addShape({ kind: 'picture', x1: 100, y1: 80, x2: 460, y2: 296, src: 'data:image/png;base64,AA==', chart: box }));
  return writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
}

const rezip = (f: Record<string, Uint8Array>) => zipSync(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, new Uint8Array(v)])));

/**
 * The chart's data as Office would keep it: the sample table, with Pd₂(dba)₃'s yield worked out by
 * a formula (=80+5, the 85 the chart shows), and a second sheet of notes.
 */
async function officeBook(box: ChartBox): Promise<Uint8Array> {
  const wb = new Workbook(['Sheet1']);
  wb.build(() => {
    box.cells.forEach((row, r) => row.forEach((t, c) => { if (t !== '') wb.sheet.setInput(r, c, t); }));
    wb.sheet.setInput(2, 1, '=80+5');
    const notes = wb.addSheet('Notes');
    notes.setInput(0, 0, 'Run in duplicate');
  });
  return writeXlsx(wb, NO_PICTURES);
}

/** The formula in B3 of the first sheet of a workbook, and its sheets' names. */
async function bookOf(bytes: Uint8Array): Promise<{ b3: string | undefined; sheets: string[] }> {
  const { book } = await readXlsx(bytes);
  return { b3: book.sheets[0].cell(2, 1)?.input, sheets: book.sheets.map((s) => s.name) };
}

describe('a Word chart keeps its data workbook while its data is unchanged (coordinators #736)', () => {
  async function wordFile(): Promise<{ bytes: Uint8Array; box: ChartBox }> {
    const box = newChartBox('column');
    const f = unzipSync(await writeDocx(docWith(box), deps));
    // as Word saved it: no copy of ours, and Word's own workbook
    delete f['customXml/item1.xml'];
    f['word/embeddings/Microsoft_Excel_Worksheet1.xlsx'] = await officeBook(box);
    return { bytes: rezip(f), box };
  }

  it('saves the workbook it came with, formulas and other sheets, again and again', async () => {
    const { bytes } = await wordFile();
    const once = await writeDocx((await readDocx(bytes)).doc, deps);
    const book1 = unzipSync(once)['word/embeddings/Microsoft_Excel_Worksheet1.xlsx'];
    expect(await bookOf(book1)).toEqual({ b3: '=80+5', sheets: ['Sheet1', 'Notes'] });
    // (and the second time, read back from our own copy of the chart)
    const twice = await writeDocx((await readDocx(once)).doc, deps);
    expect(await bookOf(unzipSync(twice)['word/embeddings/Microsoft_Excel_Worksheet1.xlsx'])).toEqual({ b3: '=80+5', sheets: ['Sheet1', 'Notes'] });
    // (our copy in the file does not carry the workbook's bytes a second time)
    expect(strFromU8(unzipSync(twice)['customXml/item1.xml'])).not.toContain('UEsDB');
  });

  it('makes a new workbook from the cells once the chart\'s data is changed', async () => {
    const { bytes } = await wordFile();
    const doc = (await readDocx(bytes)).doc;
    const [id, o] = Object.entries(doc.objects).find(([, x]) => x.kind === 'picture')!;
    if (o.kind !== 'picture' || !o.chart) throw new Error('no chart');
    const cells = o.chart.cells.map((r) => [...r]);
    cells[1][1] = '70';
    const edited = { ...doc, objects: { ...doc.objects, [id]: { ...o, chart: { ...o.chart, cells } } } };
    expect(boxData(edited.objects[id].kind === 'picture' ? edited.objects[id].chart! : o.chart)[0].ys[0]).toBe(70);
    const out = unzipSync(await writeDocx(edited, deps))['word/embeddings/Microsoft_Excel_Worksheet1.xlsx'];
    const got = await bookOf(out);
    expect(got.sheets).toEqual(['Sheet1']);
    expect(got.b3).toBe('85');
  });
});

describe('a PowerPoint chart keeps its data workbook while its data is unchanged (coordinators #709, #736)', () => {
  it('saves the workbook it came with, formulas and other sheets, again and again', async () => {
    const box = newChartBox('line');
    const f = unzipSync(await deckWith(box));
    // as PowerPoint saved it: no tag of ours, and PowerPoint's own workbook
    for (const k of Object.keys(f)) if (/^ppt\/tags\//.test(k)) f[k] = strToU8(strFromU8(f[k]).replace(/<p:tag name="CHEMILLUSTRATOR_CHART"[^>]*\/>/, ''));
    f['ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx'] = await officeBook(box);
    // (each time the chart read back is put on a slide and saved again)
    const save = (bytes: Uint8Array) => deckWith(readPptx(bytes).slides[0].contents.shapes.find((s) => s.chart)!.chart!);
    const once = await save(rezip(f));
    expect(await bookOf(unzipSync(once)['ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx'])).toEqual({ b3: '=80+5', sheets: ['Sheet1', 'Notes'] });
    const twice = await save(once);
    const files2 = unzipSync(twice);
    expect(await bookOf(files2['ppt/embeddings/Microsoft_Excel_Worksheet1.xlsx'])).toEqual({ b3: '=80+5', sheets: ['Sheet1', 'Notes'] });
    for (const k of Object.keys(files2)) if (/^ppt\/tags\//.test(k)) expect(strFromU8(files2[k])).not.toContain('UEsDB');
  });
});
