// @vitest-environment jsdom
//
// A Word or PowerPoint chart keeps the data workbook it came with (its formulas, its other sheets)
// when the file is saved again and the chart's data was not changed; changing the data makes a
// new one from the chart's cells (coordinators #736, #523, and PowerPoint's twin #709).
//
// The "Word" and "PowerPoint" files here are written by Chemweave and then made to look as Office
// leaves them: our own copy of the chart taken out, and the embedded workbook swapped for one with a
// formula and a second sheet, written by Chemweave's own Excel writer in the test.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { boxData, newChartBox, sizedBox, type ChartBox } from '../src/sheet/chart-box';
import { openChartPane, closeChartPane, flushChartPane, type ChartBinding } from '../src/ui/chart-editor';
import { Workbook } from '../src/sheet/workbook';
import { writeDocx, readDocx, type DocxDeps } from '../src/io/docx';
import { newDocument, objectRun, paraFromStyle, runStyleOf, type DocText } from '../src/document/document';
import * as rt from '../src/richtext';
import { Doc, type TextRun } from '../src/model';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { readXlsx, writeXlsx } from '../src/io/xlsx';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { checkedOwn } from '../src/document/own-clip';
import { withFileBook } from '../src/io/office-chart';
import { nativeDrawing, nativeDrawingText } from '../src/io/clipboard';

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

  it('saves the workbook of a chart with more data than is shown, again and again', async () => {
    const f = unzipSync((await wordFile()).bytes), part = 'word/charts/chart1.xml';
    // (eleven caches of 100,000 points: more than a chart keeps)
    const xml = strFromU8(f[part]), at = xml.indexOf('<c:ser>'), end = xml.indexOf('</c:ser>', at) + 8;
    const ser = (i: number) => `<c:ser><c:idx val="${i + 5}"/><c:order val="${i + 5}"/><c:val><c:numRef><c:f>Sheet1!$${'EFGHIJKLMNO'[i]}$2:$${'EFGHIJKLMNO'[i]}$100001</c:f><c:numCache><c:ptCount val="100000"/><c:pt idx="0"><c:v>1</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>`;
    f[part] = strToU8(xml.slice(0, end) + Array.from({ length: 11 }, (_, i) => ser(i)).join('') + xml.slice(end));
    let bytes = rezip(f);
    for (let k = 0; k < 2; k++) {
      const read = await readDocx(bytes);
      if (!k) expect(read.warnings.join(' ')).toMatch(/more data than can be kept/);
      bytes = await writeDocx(read.doc, deps);
      expect(await bookOf(unzipSync(bytes)['word/embeddings/Microsoft_Excel_Worksheet1.xlsx'])).toEqual({ b3: '=80+5', sheets: ['Sheet1', 'Notes'] });
      // (and the chart itself, with the numbers that are not shown)
      expect(strFromU8(unzipSync(bytes)[part])).toBe(strFromU8(f[part]));
    }
  }, 60_000);

  it('saves charts that show one part showing one part again, but for the one that is changed', async () => {
    const f = unzipSync((await wordFile()).bytes), xml = strFromU8(f['word/document.xml']);
    f['word/document.xml'] = strToU8(xml.replace(/<w:drawing>.*?<\/w:drawing>/s, (d) => d.repeat(3)));
    const charts = (b: Uint8Array) => Object.keys(unzipSync(b)).filter((k) => /^word\/charts\/chart\d+\.xml$/.test(k));
    const doc = (await readDocx(rezip(f))).doc, saved = await writeDocx(doc, deps);
    expect(charts(saved)).toHaveLength(1);
    expect(strFromU8(unzipSync(saved)['word/charts/chart1.xml'])).toBe(strFromU8(f['word/charts/chart1.xml']));
    const [id, o] = Object.entries(doc.objects).filter(([, x]) => x.kind === 'picture')[1];
    if (o.kind !== 'picture' || !o.chart) throw new Error('no chart');
    const changed = await writeDocx({ ...doc, objects: { ...doc.objects, [id]: { ...o, chart: { ...o.chart, chart: { ...o.chart.chart, title: 'Second run' } } } } }, deps);
    expect(charts(changed)).toHaveLength(2);
    const back = Object.values((await readDocx(changed)).doc.objects).flatMap((x) => (x.kind === 'picture' && x.chart ? [x.chart.chart.title] : []));
    expect(back.map((t) => t === 'Second run')).toEqual([false, true, false]);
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

describe('a chart whose look is changed in the chart pane keeps its data workbook (review)', () => {
  let frames: FrameRequestCallback[] = [];
  const run = () => { for (let n = 0; frames.length && n < 20; n++) { const f = frames; frames = []; for (const cb of f) cb(0); } };
  beforeEach(() => {
    vi.useFakeTimers();
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; });
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    document.body.innerHTML = '<main id="work"></main>';
    // (the grid draws on a canvas jsdom does not have)
    HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (t: string) => ({ width: String(t).length * 6 }) : () => undefined), set: () => true })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  });
  afterEach(() => { closeChartPane(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('saves the workbook it came with after the legend is moved in the pane', async () => {
    const box = newChartBox('column');
    const f = unzipSync(await writeDocx(docWith(box), deps));
    delete f['customXml/item1.xml'];
    f['word/embeddings/Microsoft_Excel_Worksheet1.xlsx'] = await officeBook(box);
    const doc = (await readDocx(rezip(f))).doc;
    const [id, o] = Object.entries(doc.objects).find(([, x]) => x.kind === 'picture')!;
    if (o.kind !== 'picture' || !o.chart) throw new Error('no chart');
    // (charts of one part share their cells and series: the pane changes neither in place)
    const freeze = (v: unknown): void => { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(freeze); } };
    freeze(o.chart);
    // (the page's chart, as Document mode binds it to the pane)
    let now: ChartBox = o.chart;
    const b: ChartBinding = {
      current: () => now,
      commit: (x) => { now = sizedBox(x, now.chart.w * 0.75, now.chart.h * 0.75); },
      remove: () => {}, undo: () => {}, redo: () => {}, closed: () => {},
    };
    openChartPane(b, () => {});
    run();
    const legend = [...document.querySelectorAll<HTMLSelectElement>('#chart-pane .cpane-settings select')].find((x) => [...x.options].some((op) => op.value === 'bottom'))!;
    legend.value = 'bottom';
    legend.dispatchEvent(new Event('change'));
    vi.advanceTimersByTime(400);
    flushChartPane();
    expect(now.chart.legend).toBe('bottom');
    const out = await writeDocx({ ...doc, objects: { ...doc.objects, [id]: { ...o, chart: now } } }, deps);
    expect(await bookOf(unzipSync(out)['word/embeddings/Microsoft_Excel_Worksheet1.xlsx'])).toEqual({ b3: '=80+5', sheets: ['Sheet1', 'Notes'] });
  });
});

describe('a chart\'s kept workbook goes only into Word and PowerPoint files (review)', () => {
  async function keptBox(): Promise<ChartBox> {
    const box = newChartBox('column');
    const f = unzipSync(await writeDocx(docWith(box), deps));
    delete f['customXml/item1.xml'];
    f['word/embeddings/Microsoft_Excel_Worksheet1.xlsx'] = await officeBook(box);
    const o = Object.values((await readDocx(rezip(f))).doc.objects).find((x) => x.kind === 'picture');
    if (o?.kind !== 'picture' || !o.chart?.book?.xlsx) throw new Error('no kept workbook');
    return o.chart;
  }

  it('is not written into a drawing\'s CDXML file, nor read from one', async () => {
    const box = await keptBox();
    const doc = new Doc();
    doc.edit('chart', () => doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 300, y2: 300, src: `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`, chart: box }));
    const cdxml = writeCdxml(doc, { name: 'x.cdxml' });
    // (an .xlsx is a zip: its base64 starts UEsDB)
    expect(cdxml).not.toContain('UEsDB');
    const back = [...readCdxml(cdxml).doc.shapes.values()].find((x) => x.chart);
    expect(back?.chart?.cells).toEqual(box.cells);
    // and a file that has one (written by hand) does not bring it in
    // (the tag's value is its JSON as a JSON string)
    const q = '\\&quot;';
    const planted = cdxml.replace(`{${q}chart${q}:`, `{${q}book${q}:{${q}xlsx${q}:${q}UEsDBAo=${q},${q}key${q}:${q}x${q}},${q}chart${q}:`);
    expect(planted).not.toBe(cdxml);
    const again = [...readCdxml(planted).doc.shapes.values()].find((x) => x.chart);
    expect(again?.chart).toBeDefined();
    expect(again?.chart?.book).toBeUndefined();
  });

  // (review: a drawing's copy carried the workbook, up to 32 MB, and took one back from what was pasted)
  it('is not put on the clipboard with a drawing, nor taken from a drawing pasted from it', async () => {
    const box = await keptBox();
    const doc = new Doc();
    doc.edit('chart', () => doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 300, y2: 300, src: 'data:image/png;base64,AA==', chart: box }));
    const text = nativeDrawingText(doc);
    // (an .xlsx is a zip: its base64 starts UEsDB)
    expect(text).not.toContain('UEsDB');
    expect([...nativeDrawing(text)!.shapes.values()].find((x) => x.chart)?.chart?.cells).toEqual(box.cells);
    // and a clipboard text that has one (written by hand) does not bring it in
    const j = JSON.parse(text) as { contents: { shapes: { chart?: object }[] } };
    j.contents.shapes = j.contents.shapes.map((x) => (x.chart ? { ...x, chart: { ...x.chart, book: { xlsx: 'UEsDBAo=', key: 'x' } } } : x));
    const planted = [...nativeDrawing(JSON.stringify(j))!.shapes.values()].find((x) => x.chart);
    expect(planted?.chart?.cells).toEqual(box.cells);
    expect(planted?.chart && 'book' in planted.chart).toBe(false);
    // (nor does the drawing itself lose it)
    expect([...doc.shapes.values()].find((x) => x.chart)?.chart?.book?.xlsx).toBeTruthy();
  });

  // (review, round 3: a chart cut and pasted back in the same document lost its workbook, as the
  // window's own copy was read back from the clipboard's text, which leaves it off)
  it('stays with a chart cut and pasted back in the same document, and is not on the clipboard', async () => {
    const box = await keptBox();
    const { docMode, press } = await import('./doc-mode-harness');
    const { f, ta } = await docMode({ runs: [{ text: 'Before ' } as TextRun, { text: '￼', obj: 1 } as TextRun, { text: ' after' } as TextRun], paras: [{}], objects: { 1: { kind: 'picture', src: 'data:image/png;base64,AA==', w: 100, h: 60, chart: box } } } as Partial<DocText>);
    press(ta, 'a', { ctrlKey: true });
    const data = new Map<string, string>();
    const event = (type: string) => {
      const e = new Event(type, { cancelable: true, bubbles: true });
      Object.defineProperty(e, 'clipboardData', { value: { setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? '' } });
      return e;
    };
    ta.dispatchEvent(event('cut'));
    expect(f.t.runs.some((r) => r.obj !== undefined)).toBe(false);
    // (an .xlsx is a zip: its base64 starts UEsDB)
    expect([...data.values()].join('')).not.toContain('UEsDB');
    ta.dispatchEvent(event('paste'));
    await new Promise((r) => setTimeout(r, 0));
    const id = f.t.runs.find((r) => r.obj !== undefined)?.obj;
    const o = id === undefined ? undefined : f.t.objects[id];
    expect(o?.kind).toBe('picture');
    expect(o?.kind === 'picture' && o.chart?.book?.xlsx).toBe(box.book!.xlsx);
  }, 60000);

  it('is not taken from a document copy pasted from the clipboard', async () => {
    const box = await keptBox();
    const run: TextRun = { text: '\uFFFC', obj: 1 } as TextRun;
    const got = checkedOwn(JSON.parse(JSON.stringify({ runs: [run], paras: [{}], objects: { 1: { kind: 'picture', src: 'data:image/png;base64,AA==', w: 100, h: 60, chart: box } } })));
    const o = got?.objects[1];
    expect(o?.kind === 'picture' && o.chart?.cells).toEqual(box.cells);
    expect(o?.kind === 'picture' && o.chart && 'book' in o.chart).toBe(false);
  });
});

describe('the workbook of a chart made here and edited in Office (review)', () => {
  it('is kept once Word has it, while the chart charts the same cells', async () => {
    const box = newChartBox('column');
    const f = unzipSync(await writeDocx(docWith(box), deps));
    // our own copy of the chart stays; Edit Data in Word put a formula and a sheet in its workbook
    f['word/embeddings/Microsoft_Excel_Worksheet1.xlsx'] = await officeBook(box);
    const once = await writeDocx((await readDocx(rezip(f))).doc, deps);
    expect(await bookOf(unzipSync(once)['word/embeddings/Microsoft_Excel_Worksheet1.xlsx'])).toEqual({ b3: '=80+5', sheets: ['Sheet1', 'Notes'] });
  });

  it('is not taken when the file\'s chart points at other cells than our copy', () => {
    const kept = newChartBox('column');
    const moved: ChartBox = { ...kept, chart: { ...kept.chart, series: kept.chart.series.map((x) => ({ ...x, y: '=Sheet1!$D$2:$D$5' })) } };
    expect(withFileBook(kept, kept, { box: moved, xlsx: 'UEsDBAo=' }).book).toBeUndefined();
    expect(withFileBook(kept, kept, { box: kept, xlsx: 'UEsDBAo=' }).book?.xlsx).toBe('UEsDBAo=');
    // (and never a workbook the copy itself brought)
    expect(withFileBook({ ...kept, book: { xlsx: 'UEsDBAo=', key: 'x' } }, kept, { box: kept }).book).toBeUndefined();
  });
});

describe('a 100% stacked chart is still one after a save and a read (review)', () => {
  const pctBox = (): ChartBox => { const b = newChartBox('column'); return { ...b, chart: { ...b.chart, stacked: true, percent: true } }; };

  it('in an Excel file', async () => {
    const b = pctBox();
    const wb = new Workbook(['Sheet1']);
    wb.build(() => b.cells.forEach((row, r) => row.forEach((t, c) => { if (t !== '') wb.sheet.setInput(r, c, t); })));
    const chart = { ...b.chart, series: b.chart.series.map((x) => ({ ...x })) };
    wb.edit('chart', () => wb.sheet.setCharts([chart]));
    const bytes = await writeXlsx(wb, NO_PICTURES);
    expect((await readXlsx(bytes)).book.sheet.charts[0]).toMatchObject({ stacked: true, percent: true });
    // (and as Excel has it, without our copy of the workbook's model)
    const f = unzipSync(bytes);
    for (const k of Object.keys(f)) if (/^customXml\//.test(k)) delete f[k];
    expect(strFromU8(f['xl/charts/chart1.xml'])).toContain('<c:grouping val="percentStacked"/>');
  });

  it('in a Word file, with our copy of the chart and without it', async () => {
    const once = await writeDocx(docWith(pctBox()), deps);
    const chartOf = async (bytes: Uint8Array) => {
      const o = Object.values((await readDocx(bytes)).doc.objects).find((x) => x.kind === 'picture');
      return o?.kind === 'picture' ? o.chart?.chart : undefined;
    };
    expect(await chartOf(once)).toMatchObject({ stacked: true, percent: true });
    const f = unzipSync(once);
    delete f['customXml/item1.xml'];
    expect(await chartOf(rezip(f))).toMatchObject({ stacked: true, percent: true });
  });

  it('in a PowerPoint file, with our copy of the chart and without it', async () => {
    const once = await deckWith(pctBox());
    const chartOf = (bytes: Uint8Array) => readPptx(bytes).slides[0].contents.shapes.find((x) => x.chart)?.chart?.chart;
    expect(chartOf(once)).toMatchObject({ stacked: true, percent: true });
    const f = unzipSync(once);
    for (const k of Object.keys(f)) if (/^ppt\/tags\//.test(k)) f[k] = strToU8(strFromU8(f[k]).replace(/<p:tag name="CHEMILLUSTRATOR_CHART"[^>]*\/>/, ''));
    expect(chartOf(rezip(f))).toMatchObject({ stacked: true, percent: true });
  });
});
