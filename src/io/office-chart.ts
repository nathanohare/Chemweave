// Charts in Word and PowerPoint files, as those programs keep them (ECMA-376 part 1, 21.2): the
// chart part (written as for Excel, with a copy of every number) and the chart's data as an
// Excel workbook embedded beside it, which their Edit Data opens. Reading takes the chart and
// puts the numbers it cached back into cells.

import { Package, PackageReader, partKey, kids, rAttr, NS, REL, bareFormula } from './ooxml';
import { applyColorMods, systemColorHex, themeColorHex } from './dml-color';
import { chartXml, readChartXml, levelBlock, exLevels, seriesAcross, CT_CHART, REL_CHART, CT_CHARTEX, REL_CHARTEX, CX_NS, addChartExStyle } from './xlsx-chart';
import { writeXlsx, textInput, type XlsxPictures } from './xlsx';
import { ChartBox, boxBook, boxBookKey, chartRefs, boxData, boxFromCaches, wholeKey, PX_PER_PT } from '../sheet/chart-box';
import { newChartId, isChartEx, type Chart } from '../sheet/chart';
import { chartPrint, chartPrintXml, legacyChartPrint } from './native-print';
import { readTree, writeTree, type KeptTree } from './kept-parts';

export { CT_CHART, REL_CHART, CX_NS };
export const C_NS = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
const REL_PACKAGE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/package';
const CT_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** The data of a chart has no structures in it: nothing to draw. */
const NO_PICTURES: XlsxPictures = { box: () => ({ w: 0, h: 0 }), picture: async () => null };

/** A path from one part's folder to another part ("../charts/chart1.xml"). */
function relative(from: string, to: string): string {
  const a = from.split('/').slice(0, -1), b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...Array(a.length - i).fill('..'), ...b.slice(i)].join('/');
}

/**
 * Add a chart to a package being written: its part (in `dir`/charts) and its data as a workbook
 * (in `dir`/embeddings). Returns the relationship id from `from` to the chart, and the chart's
 * print (native-print.ts) to keep with our copy of it. Histograms and box charts go in the newer
 * chart part of Office 2016 (chartEx), which the caller wraps for older programs. `asRead` says
 * that the chart's own parts were written as they were read (ChartBox.book.whole): there is no
 * copy of ours to keep with it then.
 */
export async function addChart(pkg: Package, from: string, dir: string, n: number, box: ChartBox, w: number, h: number, taken?: (path: string) => boolean): Promise<{ rid: string; print: string; keptBook: boolean; asRead?: boolean }> {
  const ex = isChartEx(box.chart.kind);
  const path = `${dir}/charts/${ex ? 'chartEx' : 'chart'}${n}.xml`;
  // (past any part of that name already written or still to be written, such as an embedded Excel
  // worksheet of the same number, which would otherwise be overwritten: coordinators #708)
  let book = `${dir}/embeddings/Microsoft_Excel_Worksheet${n}.xlsx`;
  for (let k = 2; pkg.has(book) || taken?.(book); k++) book = `${dir}/embeddings/Microsoft_Excel_Worksheet${n}_${k}.xlsx`;
  const whole = box.book?.whole;
  if (whole && whole.as === wholeKey(box)) return { rid: writeWhole(pkg, from, path, book, whole, ex), print: '', keptBook: true, asRead: true };
  // (the workbook the chart came with while its data is unchanged, with its formulas and other
  // sheets: coordinators #736; else made afresh from the chart's data: undated, so the same chart
  // saves the same bytes)
  // (charts that came with one workbook part share it: one copy of it is written, not one each)
  const shared = box.book?.xlsx && box.book.part && box.book.key === boxBookKey(box) ? sharedBooks(pkg).get(box.book.part) : undefined;
  const original = shared ? null : keptBookBytes(box);
  if (shared) book = shared;
  else {
    pkg.add(book, original ?? await writeXlsx(boxBook(box).wb, NO_PICTURES, { undated: true }));
    if (original && box.book?.part) sharedBooks(pkg).set(box.book.part, book);
  }
  pkg.defaultType('xlsx', CT_XLSX);
  const rid = pkg.relate(path, REL_PACKAGE, relative(path, book));
  const sized = { ...box.chart, w: Math.round(w * PX_PER_PT), h: Math.round(h * PX_PER_PT) };
  const body = ex
    ? chartXml(sized, boxData(box)).replace('<cx:chartData>', `<cx:chartData><cx:externalData r:id="${rid}" cx:autoUpdate="0"/>`)
    : chartXml(sized, boxData(box)).replace(/<\/c:chartSpace>$/, `<c:externalData r:id="${rid}"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`);
  pkg.add(path, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`, ex ? CT_CHARTEX : CT_CHART);
  if (ex) addChartExStyle(pkg, path, n);
  return { rid: pkg.relate(from, ex ? REL_CHARTEX : REL_CHART, relative(from, path)), print: chartPrintXml(body, sized.w, sized.h), keptBook: !!original || !!shared };
}

/**
 * The workbook parts written to a package from charts' kept workbooks, by the part each came from (ChartBox.book.part:
 * the file read and the part's path, never the workbook's content, so two separate parts that hold the same bytes stay two).
 */
const sharedParts = new WeakMap<Package, Map<string, string>>();
const sharedBooks = (pkg: Package): Map<string, string> => {
  let m = sharedParts.get(pkg);
  if (!m) sharedParts.set(pkg, (m = new Map()));
  return m;
};

/** The chart parts written to a package as they were read, by the part each came from: charts that shared one share it again. */
const wholeParts = new WeakMap<Package, Map<string, string>>();

/** Write a chart's own parts as they were read, at `path` with its workbook at `book`, or relate the ones already written: the relationship's id. */
function writeWhole(pkg: Package, from: string, path: string, book: string, whole: NonNullable<NonNullable<ChartBox['book']>['whole']>, ex: boolean): string {
  const type = ex ? REL_CHARTEX : REL_CHART;
  let written = wholeParts.get(pkg);
  if (!written) wholeParts.set(pkg, (written = new Map()));
  const at = written.get(whole.id);
  if (at) return pkg.relate(from, type, relative(from, at));
  // (each part under a name no other chart's has: this one's number)
  const dir = path.split('/')[0], mark = `_${path.split('/').pop()!.replace(/\.xml$/, '')}`;
  const names = new Map<string, string>();
  for (const p of whole.parts) {
    const [folder, name] = p.path.split('/').slice(-2);
    const to = partKey(p.path) === partKey(whole.path) ? path : /\.xlsx$/i.test(p.path) && ![...names.values()].includes(book) ? book : `${dir}/${folder}/${name.replace(/(\.[^.]*)?$/, (e) => `${mark}${e}`)}`;
    names.set(partKey(p.path), to);
  }
  const to = (p: string) => names.get(partKey(p)) ?? p;
  written.set(whole.id, path);
  return writeTree(pkg, { from: 'main', type, path, parts: whole.parts.map((p) => ({ ...p, path: to(p.path) })), rels: whole.rels.map((r) => ({ ...r, from: to(r.from), target: r.external ? r.target : to(r.target) })) }, from)!;
}

/** A chart part and those it leads to, to save back as they were; undefined where there are more than a chart has. */
function wholeOf(pkg: PackageReader, path: string): { path: string; parts: KeptTree['parts']; rels: KeptTree['rels'] } | undefined {
  const met = new Set([partKey(path)]), todo = [path];
  while (todo.length) { // bounded: MAX_CHART_PARTS parts at most
    for (const r of pkg.rels(todo.pop()!).values()) {
      if (r.external || met.has(partKey(r.target))) continue;
      if (met.size >= MAX_CHART_PARTS) return undefined;
      met.add(partKey(r.target));
      todo.push(r.target);
    }
  }
  const got = readTree(pkg, path);
  return got && got.parts[0].xml ? { path: got.parts[0].path, ...got } : undefined;
}
/** The most parts a chart may lead to and still be saved back as it was (its workbook, style, colors, theme, and the drawing over it with its pictures). */
const MAX_CHART_PARTS = 24;

/** The bytes of a box's own workbook (ChartBox.book), while its data and references are still the ones it came with; else null. */
export function keptBookBytes(box: ChartBox): Uint8Array | null {
  const b = box.book;
  if (!b?.xlsx || b.key !== boxBookKey(box)) return null;
  try {
    const bin = atob(b.xlsx);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    // (a workbook is a zip: anything else is not written)
    return out.length > 4 && out[0] === 0x50 && out[1] === 0x4b ? out : null;
  } catch {
    return null;
  }
}

/**
 * A box as a file keeps it in its own copy of the chart (Word's model part, PowerPoint's tag):
 * without its workbook's bytes, which the file has embedded beside the chart, only whether the
 * workbook written was the one it came with (`kept`).
 */
export function keptCopy(box: ChartBox, kept: boolean): ChartBox {
  const { book, ...rest } = box;
  // (always with the key of the data the embedded workbook goes with, the one written here as
  // well as the chart's original: a chart read back holds the file's workbook, so a copy that
  // said so only from the second save on would change the file's tag on a save with no edit)
  return { ...rest, book: { xlsx: '', key: kept && book ? book.key : boxBookKey(box) } };
}

/**
 * The box to show for a chart that is still the one made or kept here (`chosen`, from the file's own
 * copy `kept`), with the workbook the file has embedded (`got`, readChart) while the chart in the
 * file makes the same references as our copy: the chart's original when that was the one written
 * (kept with the key it was read with), else the one written here, as Office may have edited it
 * since (Edit Data: a formula, another sheet), kept while the data stays as it is now. Never a
 * workbook from the copy itself (it holds none: keptCopy).
 */
export function withFileBook(chosen: ChartBox, kept: ChartBox, got: { box: ChartBox; xlsx?: string; xlsxPart?: string; moved?: boolean }): ChartBox {
  const { book: _own, ...rest } = chosen;
  // (not when the references were moved to fit the cached values on one sheet: they no longer name the workbook's cells)
  if (!got.xlsx || got.moved || JSON.stringify(chartRefs(got.box.chart)) !== JSON.stringify(chartRefs(kept.chart))) return rest;
  return { ...rest, book: { xlsx: got.xlsx, key: kept.book?.key || boxBookKey(rest), ...(got.xlsxPart ? { part: got.xlsxPart } : {}) } };
}

/** The most bytes of a chart's embedded workbook kept to save back as it was. */
const MAX_BOOK_BYTES = 32 * 1024 * 1024;

/** A number for each file read, so a part's name says which file it is in. */
const readerIds = new WeakMap<PackageReader, number>();
let readersSeen = 0;
const readerId = (pkg: PackageReader): number => {
  let id = readerIds.get(pkg);
  if (id === undefined) readerIds.set(pkg, (id = ++readersSeen));
  return id;
};

/** What was made of each embedded workbook part of a file read, by its path (charts sharing a part share one string). */
const bookParts = new WeakMap<PackageReader, Map<string, string | 'big' | null>>();

/**
 * A chart part's embedded workbook (c:externalData or cx:externalData to a package part, an .xlsx), as base64;
 * `xlsx` is undefined when it has none, and `tooBig` says one was left out for its size (over the most kept).
 * Made once for each part: charts sharing a workbook share its text, so a big one is held in memory once.
 */
function embeddedBook(pkg: PackageReader, path: string, doc: Document): { xlsx?: string; part?: string; tooBig?: boolean } {
  const ext = Array.from(doc.getElementsByTagNameNS(C_NS, 'externalData')).concat(Array.from(doc.getElementsByTagNameNS(CX_NS, 'externalData')))[0];
  const id = ext ? rAttr(ext, 'id') : null;
  const rel = id ? pkg.rels(path).get(id) : undefined;
  if (!rel || rel.external || !/\.xlsx$/i.test(rel.target)) return {};
  let parts = bookParts.get(pkg);
  if (!parts) bookParts.set(pkg, (parts = new Map()));
  let got = parts.get(partKey(rel.target));
  if (got === undefined) {
    got = null;
    const bytes = pkg.bytes(rel.target);
    if (bytes && bytes.length > MAX_BOOK_BYTES && bytes[0] === 0x50 && bytes[1] === 0x4b) got = 'big';
    else if (bytes && bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      got = btoa(bin);
    }
    parts.set(partKey(rel.target), got);
  }
  return got === 'big' ? { tooBig: true } : got ? { xlsx: got, part: `${readerId(pkg)}|${rel.target}` } : {};
}

/** A cache's point count: a whole number from 0 to 100000 (the points past that left out, and counted in `cut`). */
function pointCount(v: string | null | undefined, pts: Element[], cut?: { values: number }): number {
  const n = Math.floor(Number(v));
  // (at least as many as the points' own places say: a count missing, damaged or too small loses none)
  const counted = Math.max(v !== null && v !== undefined && v.trim() !== '' && Number.isFinite(n) ? n : 0, pts.reduce((m, p) => { const i = Number(p.getAttribute('idx')); return Number.isInteger(i) && i >= 0 && i < MAX_POINTS ? Math.max(m, i + 1) : m; }, 0));
  // (a count past the most kept: the points there are left out, so the reader can say so; and so are points placed past
  // it where the count is missing or smaller)
  const past = pts.reduce((k, p) => { const i = Number(p.getAttribute('idx')); return Number.isInteger(i) && i >= MAX_POINTS ? k + 1 : k; }, 0);
  if (cut) cut.values += counted > MAX_POINTS ? counted - MAX_POINTS : past;
  return Math.max(0, Math.min(MAX_POINTS, counted));
}

/** The most points a cache keeps. */
const MAX_POINTS = 100_000;

/** The numbers and labels a chart part cached beside each of its references. */
export function cachesOf(doc: Document, cut?: { values: number }, /** What is left for all the charts of a file. */ file: FileRoom = newRoom()): { ref: string; values: string[] }[] {
  const out: { ref: string; values: string[] }[] = [];
  // (at most a million cached values in all, counted before each cache's room is made: a damaged
  // file with many huge caches is cut short instead of using up memory)
  let budget = CACHE_TOTAL;
  const room = (n: number, points: number): boolean => {
    if (n > budget) { budget = 0; if (cut) cut.values += n; return false; }
    // (only what the file doesn't write out counts for all its charts: the blanks between points)
    const blank = Math.max(0, n - points);
    if (blank <= file.left) file.left -= blank;
    else if (n <= SMALL_CACHE && blank <= file.small) file.small -= blank;
    else { if (cut) cut.values += n; return false; }
    budget -= n;
    return true;
  };
  // a newer chart: each block of data's numbers and labels, with their references
  for (const dim of Array.from(doc.getElementsByTagNameNS(CX_NS, 'numDim')).concat(Array.from(doc.getElementsByTagNameNS(CX_NS, 'strDim')))) {
    const f = bareFormula(kids(dim, 'f')[0]?.textContent).trim();
    // (labels in several levels: each its own column or row of the reference, the innermost first)
    const block = dim.localName === 'strDim' ? exLevels(dim) : null;
    const text = dim.localName === 'strDim';
    kids(dim, 'lvl').slice(0, block?.levels ?? 1).forEach((lvl, li) => {
      if (!f) return;
      const pts = kids(lvl, 'pt');
      const count = pointCount(lvl.getAttribute('ptCount'), pts, cut);
      if (!room(count, pts.length)) return;
      const values: string[] = Array(count).fill('');
      for (const pt of pts) {
        const i = Number(pt.getAttribute('idx'));
        const v = pt.textContent ?? '';
        // (labels stay labels: one that reads as a number or starts with = is not made one)
        if (Number.isInteger(i) && i >= 0 && i < values.length) values[i] = text || !Number.isFinite(Number(v)) ? textInput(v) : v;
      }
      out.push({ ref: block ? block.ref(li) : f, values });
    });
  }
  // a name given by reference
  for (const td of Array.from(doc.getElementsByTagNameNS(CX_NS, 'txData'))) {
    const f = bareFormula(kids(td, 'f')[0]?.textContent).trim();
    if (f) out.push({ ref: f, values: [textInput(kids(td, 'v')[0]?.textContent ?? '')] });
  }
  for (const tag of ['numRef', 'strRef']) {
    for (const el of Array.from(doc.getElementsByTagNameNS(C_NS, tag))) {
      const f = bareFormula(kids(el, 'f')[0]?.textContent).trim();
      const cache = kids(el, tag === 'numRef' ? 'numCache' : 'strCache')[0];
      if (!f || !cache) continue;
      const pts = kids(cache, 'pt');
      const count = pointCount(kids(cache, 'ptCount')[0]?.getAttribute('val'), pts, cut);
      if (!room(count, pts.length)) continue;
      const values: string[] = Array(count).fill('');
      for (const pt of pts) {
        const i = Number(pt.getAttribute('idx'));
        const v = kids(pt, 'v')[0]?.textContent ?? '';
        // labels stay labels: one that reads as a number or starts with = is not made one
        if (Number.isInteger(i) && i >= 0 && i < values.length) values[i] = tag === 'strRef' || !Number.isFinite(Number(v)) ? textInput(v) : v;
      }
      out.push({ ref: f, values });
    }
  }
  // labels in several levels (categories from two or more columns or rows): each level is its own
  // column or row of the reference, the first level the innermost, the last column or row
  // (c:multiLvlStrRef, ECMA-376 part 1, 21.2.2.115 and 21.2.2.116)
  for (const el of Array.from(doc.getElementsByTagNameNS(C_NS, 'multiLvlStrRef'))) {
    const cache = kids(el, 'multiLvlStrCache')[0];
    const lvls = kids(cache, 'lvl');
    const n = pointCount(kids(cache, 'ptCount')[0]?.getAttribute('val'), lvls.flatMap((l) => kids(l, 'pt')), cut);
    // (a reference with no cache covers every level its block has, as the Excel reader counts them)
    // (which way the block runs is told by the count the file gives, as the Excel reader tells it: none when it gives none)
    const given = Number(kids(cache, 'ptCount')[0]?.getAttribute('val') ?? 0) || 0;
    const block = levelBlock(kids(el, 'f')[0]?.textContent ?? '', lvls.length || Number.MAX_SAFE_INTEGER, given, seriesAcross(el));
    if (!block) continue;
    lvls.forEach((lvl, li) => {
      const pts = kids(lvl, 'pt');
      if (li >= block.levels || !room(n, pts.length)) return;
      const values: string[] = Array(n).fill('');
      for (const pt of pts) {
        const i = Number(pt.getAttribute('idx'));
        if (Number.isInteger(i) && i >= 0 && i < values.length) values[i] = textInput(kids(pt, 'v')[0]?.textContent ?? '');
      }
      out.push({ ref: block.ref(li), values });
    });
  }
  return out;
}

const CACHE_TOTAL = 1_000_000;
/** The most blanks between cached points all the charts of a file keep, and as a reserve for caches up to SMALL_CACHE long. */
const FILE_TOTAL = 8_000_000, SMALL_TOTAL = 2_000_000, SMALL_CACHE = 10_000;
/** The most characters of our own copies of charts (PowerPoint's tag, Word's model part) read for charts of one file that show the same part as another: past it they are as the part has them. */
export const MAX_CHART_COPIES = 20_000_000;
/** What is left of them for a file's charts still to be read. */
export interface FileRoom { left: number; small: number }
export const newRoom = (): FileRoom => ({ left: FILE_TOTAL, small: SMALL_TOTAL });

/** What readChart gives. */
interface ReadChart { box: ChartBox; partial: boolean; cut: boolean; print: string; legacyPrint: string; clrMap?: Record<string, string>; xlsx?: string; xlsxPart?: string; bookTooBig?: boolean; moved?: boolean; lost?: string[]; /** Another chart of the file showed this part before. */ again: boolean }
/** A chart part as read once for its file: the chart in no theme yet, what it is in each theme it was shown in, and its own parts once they are needed. */
interface PartRead { got: Omit<ReadChart, 'again'>; own?: Record<string, string>; themed: Map<string, Chart>; whole?: ReturnType<typeof wholeOf> | null; /** The first chart that showed it, and its workbook, until a second does. */ first?: readonly [NonNullable<ChartBox['book']>, ChartBox] }
const partsRead = new WeakMap<PackageReader, { room: FileRoom; parts: Map<string, PartRead | null> }>();

/**
 * A chart from a Word or PowerPoint file (shown `w` × `h` points), with its data and its print (to
 * tell whether it is still the chart saved here); null when it has nothing this can show. A part shown
 * in several places is read once: their boxes share its cells and series, which are never changed in place, and
 * are saved showing one part again until one is changed (ChartBox.book.whole).
 */
export function readChart(pkg: PackageReader, path: string, w: number, h: number, theme?: Record<string, string> | null, clrMap?: Record<string, string>): ReadChart | null {
  let file = partsRead.get(pkg);
  if (!file) partsRead.set(pkg, (file = { room: newRoom(), parts: new Map() }));
  // (a part's name in any case, and written as a URI, is that part)
  const name = partKey(path);
  let part = file.parts.get(name);
  const again = part !== undefined;
  if (part === undefined) file.parts.set(name, (part = readPart(pkg, path, file.room)));
  if (!part) return null;
  const { got, own, themed } = part;
  // (the chart's own color map, c:clrMapOvr in its chart space, wins over its slide's)
  const map = own ? { ...clrMap, ...own } : clrMap;
  let look = got.box.chart;
  if (theme && look.series.length) {
    const key = JSON.stringify([theme, map]);
    let was = themed.get(key);
    if (!was) {
      was = structuredClone(look);
      themeLook(was, theme, map);
      themed.set(key, was);
    }
    look = was;
  }
  // (its size as readChartXml gives one)
  const chart: Chart = { ...look, id: newChartId(), w: Math.max(80, Math.round(w * PX_PER_PT)), h: Math.max(80, Math.round(h * PX_PER_PT)) };
  const box: ChartBox = { ...got.box, chart }, book = { ...(box.book ?? { xlsx: '', key: boxBookKey(box) }) };
  // (what is kept here never decides what is saved: a chart whose numbers are not all here goes back as the file has it, and so
  // do the charts that show one part, the first of them too, once another is met)
  if ((got.cut || again) && !got.bookTooBig) {
    if (part.whole === undefined) part.whole = wholeOf(pkg, path) ?? null;
    if (part.whole) {
      const whole = { id: `${readerId(pkg)}|${name}`, ...part.whole };
      for (const [k, b] of [[book, box] as const, ...(part.first ? [part.first] : [])]) k.whole = { ...whole, as: wholeKey(b) };
    }
    part.first = undefined;
  }
  box.book = book;
  if (!again) part.first = [book, box];
  return { ...got, box, clrMap: map, again };
}

/** A chart part, in no theme and at no size of its own (readChart gives it those). */
function readPart(pkg: PackageReader, path: string, room: FileRoom): PartRead | null {
  let doc: Document | null;
  try {
    doc = pkg.xml(path);
  } catch {
    return null;
  }
  if (!doc) return null;
  const got = readChartXml(doc, { row: 0, col: 0, dx: 0, dy: 0 }, 0, 0, 0);
  if (!got) return null;
  // (the print is of what the file says: the theme's colours readChart adds are only for showing it)
  const print = chartPrint(got.chart), legacyPrint = legacyChartPrint(got.chart);
  sourceFormats(got.chart, doc);
  // (and whether some of its numbers were too many to keep: the reader says so)
  const cut = { values: 0 };
  // (its labels as the file has them: our own chart is shown from our copy of it, with its formulas as chemistry)
  let box: ChartBox = { ...boxFromCaches(got.chart, cachesOf(doc, cut, room), cut), autoChem: false };
  // (its data workbook as embedded, with its formulas and other sheets, kept to save back while the
  // chart's data is unchanged; not when its references had to be moved to fit the cached values
  // on one sheet, as they no longer name the workbook's cells: coordinators #736; where some of its numbers were
  // too many to show, the workbook still has them all)
  const { xlsx, part, tooBig } = embeddedBook(pkg, path, doc);
  const moved = JSON.stringify(chartRefs(box.chart)) !== JSON.stringify(chartRefs(got.chart));
  if (xlsx && !moved) box = { ...box, book: { xlsx, key: boxBookKey(box), ...(part ? { part } : {}) } };
  return { got: { box, partial: got.partial, cut: cut.values > 0, print, legacyPrint, ...(xlsx ? { xlsx, ...(part ? { xlsxPart: part } : {}) } : {}), ...(tooBig ? { bookTooBig: true } : {}), ...(moved ? { moved } : {}), ...(got.lost ? { lost: got.lost } : {}) }, own: chartColorMap(doc), themed: new Map() };
}

/**
 * Labels linked to their source, in the format the file keeps beside the cached numbers (c:formatCode,
 * ECMA-376 Part 1, 21.2.2): the cells the numbers are put back in here have no format of their own.
 */
function sourceFormats(chart: Chart, doc: Document): void {
  const linked = chart.series.filter((s) => s.labels && !s.labelFmt);
  if (!linked.length) return;
  const codes = new Map<string, string>();
  for (const el of Array.from(doc.getElementsByTagNameNS(C_NS, 'numRef'))) {
    const f = kids(el, 'f')[0]?.textContent?.trim().replace(/^=/, ''), code = kids(kids(el, 'numCache')[0] ?? null, 'formatCode')[0]?.textContent;
    if (f && code && code !== 'General') codes.set(f, code);
  }
  for (const s of linked) {
    const code = codes.get((s.labelX ? s.x ?? '' : s.y).replace(/^=/, ''));
    if (code) s.sourceFmt = code;
  }
}

/** What is said on opening of a part of a chart that isn't shown here (readChart's `lost`; the Excel reader lists it with its own). */
export const chartLostWarning = (what: string): string => `Not shown here in some charts, and left out when the file is saved: ${what}.`;

/** A chart's own color map (c:clrMapOvr > a:overrideClrMapping), when it has one. */
function chartColorMap(doc: Document): Record<string, string> | undefined {
  const o = kids(kids(doc.documentElement, 'clrMapOvr')[0] ?? null, 'overrideClrMapping')[0];
  if (!o) return undefined;
  const map: Record<string, string> = {};
  for (const a of Array.from(o.attributes)) if (!a.name.includes(':') && a.name !== 'xmlns') map[a.name] = a.value;
  return Object.keys(map).length ? map : undefined;
}

/** A theme colour's name as a chart uses it (text and background) to the theme's own (dark 1, light 1…). */
const CHART_CLR_MAP: Record<string, string> = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' };

/**
 * A chart from a Word or PowerPoint file shown in that file's theme (`theme`: its colours, hex
 * without #; text and background as tx1 and bg1 on dark 1 and light 1, not a master's own
 * mapping, unless `clrMap` is the slide's own: a dark variant's): series without a colour of their own take its accents, as Office gives them, and a
 * series in a theme colour (accent2 made darker) shows that colour (office sampler F-V-05). Those
 * are saved as the theme's colours (schemeClr), so the file still follows its theme.
 */
export function themeLook(chart: Chart, theme: Record<string, string>, clrMap?: Record<string, string>): void {
  const accents = [1, 2, 3, 4, 5, 6].map((i) => theme[`accent${i}`]).filter((c): c is string => !!c && /^[0-9a-f]{6}$/i.test(c));
  if (accents.length === 6) chart.themePalette = accents.map((c) => `#${c.toLowerCase()}`);
  // (an automatic series of the first six: the accent Office gives it, saved as that accent; not a pie's, whose slices take them)
  if (chart.themePalette && chart.kind !== 'pie') chart.series.forEach((s, i) => { if (!s.color && !s.scheme && i < 6) s.scheme = `<a:schemeClr val="accent${i + 1}"/>`; });
  for (const s of chart.series) {
    if (s.color || !s.scheme) continue;
    const name = /^<a:schemeClr val="([^"]+)"/.exec(s.scheme)?.[1];
    const hex = name ? themeColorHex(theme, name, clrMap, CHART_CLR_MAP) : undefined;
    if (!hex) continue;
    // (its changes, as written: <a:lumMod val="75000"/>…)
    const mods = [...s.scheme.slice(s.scheme.indexOf('>') + 1).matchAll(/<a:(\w+)(?: val="([^"]*)")?\/>/g)]
      .map((m) => ({ localName: m[1], getAttribute: (a: string) => (a === 'val' ? m[2] ?? null : null) }));
    s.themeColor = applyColorMods(hex, mods).toLowerCase();
  }
}

/**
 * A chart kept as saved here, read back into a file whose theme may have changed (or copied into
 * another): its theme colours worked out again from `theme`, if it had any (a chart made here,
 * in its own palette, is left as it is).
 */
export function rethemed(chart: Chart, theme: Record<string, string> | null | undefined, clrMap?: Record<string, string>): void {
  if (!chart.themePalette && !chart.series.some((s) => s.themeColor)) return;
  delete chart.themePalette;
  for (const s of chart.series) delete s.themeColor;
  if (theme) themeLook(chart, theme, clrMap);
}

/** A Word or PowerPoint file's theme colours (accent1…, dk1…, hex without #), from the theme part `from` relates to; null without one. */
export function themeColorsOf(pkg: PackageReader, from: string): Record<string, string> | null {
  const path = pkg.relOfType(from, REL.theme);
  const doc = path ? pkg.xml(path) : null;
  const scheme = doc ? Array.from(doc.getElementsByTagNameNS(NS.a, 'clrScheme'))[0] : undefined;
  if (!scheme) return null;
  const out: Record<string, string> = {};
  for (const c of kids(scheme)) {
    const v = kids(c)[0];
    if (!v) continue;
    // (a system color without the color it last was: the window's is white, the rest black, as PowerPoint's reader has it)
    const hex = v.localName === 'sysClr' ? systemColorHex(v) : v.localName === 'srgbClr' ? v.getAttribute('val') : null;
    if (hex && /^[0-9a-f]{6}$/i.test(hex)) out[c.localName] = hex;
  }
  return out;
}
