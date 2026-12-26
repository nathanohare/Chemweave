// Charts in Word and PowerPoint files, as those programs keep them (ECMA-376 part 1, 21.2): the
// chart part (written as for Excel, with a copy of every number) and the chart's data as an
// Excel workbook embedded beside it, which their Edit Data opens. Reading takes the chart and
// puts the numbers it cached back into cells.

import { Package, PackageReader, partKey, kids, rAttr, NS, REL, bareFormula } from './ooxml';
import { applyColorMods, themeColorHex, themeSlotHex } from './dml-color';
import { cappedLabels, chartXml, readChartXml, levelBlock, exLevels, seriesAcross, CT_CHART, REL_CHART, CT_CHARTEX, REL_CHARTEX, CX_NS, addChartExStyle } from './xlsx-chart';
import { writeXlsx, textInput, type XlsxPictures } from './xlsx';
import { ChartBox, amountsRef, boxBook, boxBookKey, chartRefs, boxData, boxFromCaches, cacheCells, MAX_BOX_PADDING, PX_PER_PT, sameBoxData, sizedBox, noteShared, sharedLook, type ChartCache, type SharedChart, type SharedLook } from '../sheet/chart-box';
import { newChartId, isChartEx, type Chart } from '../sheet/chart';
import { MAX_ROWS } from '../sheet/refs';
import { chartPrint, chartPrintXml, legacyChartPrint } from './native-print';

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
 * chart part of Office 2016 (chartEx), which the caller wraps for older programs.
 */
export async function addChart(pkg: Package, from: string, dir: string, n: number, box: ChartBox, w: number, h: number, taken?: (path: string) => boolean): Promise<WrittenChart & { rid: string }> {
  // (a chart its file showed in several places, not changed since, is written once for them all, as it was)
  const shared = sharedLook(box), again = (c: WrittenChart) => ({ ...c, rid: pkg.relate(from, c.type, relative(from, c.path)) });
  const { charts, books } = sharedParts(pkg);
  let written = shared && charts.get(shared.chart);
  if (shared && !written) charts.set(shared.chart, (written = { id: box.chart.id, looks: new Map(), xml: new Map() }));
  const had = shared && written?.looks.get(shared);
  if (had) return again(had);
  const ex = isChartEx(box.chart.kind);
  const sized = { ...box.chart, id: written?.id ?? box.chart.id, w: Math.round(w * PX_PER_PT), h: Math.round(h * PX_PER_PT) };
  const drawn = chartXml(sized, boxData(box));
  // (in another theme too, unless that gives it other colors in the file)
  const same = shared && written?.xml.get(drawn);
  if (same) { written!.looks.set(shared, same); return again(same); }
  const path = `${dir}/charts/${ex ? 'chartEx' : 'chart'}${n}.xml`;
  // (past any part of that name already written or still to be written, such as an embedded Excel
  // worksheet of the same number, which would otherwise be overwritten: coordinators #708)
  let book = `${dir}/embeddings/Microsoft_Excel_Worksheet${n}.xlsx`;
  for (let k = 2; pkg.has(book) || taken?.(book); k++) book = `${dir}/embeddings/Microsoft_Excel_Worksheet${n}_${k}.xlsx`;
  // (the workbook the chart came with while its data is unchanged, with its formulas and other
  // sheets: coordinators #736; else made afresh from the chart's data: undated, so the same chart
  // saves the same bytes)
  // (charts that came with one workbook part share it: one copy of it is written, not one each)
  const sameBook = box.book?.xlsx && box.book.part && box.book.key === boxBookKey(box) ? books.get(box.book.part) : undefined;
  const original = sameBook ? null : keptBookBytes(box);
  if (sameBook) book = sameBook;
  else {
    pkg.add(book, original ?? await writeXlsx(boxBook(box).wb, NO_PICTURES, { undated: true }));
    if (original && box.book?.part) books.set(box.book.part, book);
  }
  pkg.defaultType('xlsx', CT_XLSX);
  const rid = pkg.relate(path, REL_PACKAGE, relative(path, book));
  const body = ex
    ? drawn.replace('<cx:chartData>', `<cx:chartData><cx:externalData r:id="${rid}" cx:autoUpdate="0"/>`)
    : drawn.replace(/<\/c:chartSpace>$/, `<c:externalData r:id="${rid}"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>`);
  pkg.add(path, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`, ex ? CT_CHARTEX : CT_CHART);
  if (ex) addChartExStyle(pkg, path, n);
  const made: WrittenChart = { path, type: ex ? REL_CHARTEX : REL_CHART, print: chartPrintXml(body, sized.w, sized.h), keptBook: !!original || !!sameBook, ...(shared ? { copy: {} } : {}) };
  if (shared) { written!.looks.set(shared, made); written!.xml.set(drawn, made); }
  return again(made);
}

/** A chart part written, its print, and whether its workbook is the one it came with; for one shown in several places, `copy` is our own copy of it and where that was put, for the caller to use again. */
interface WrittenChart { path: string; type: string; print: string; keptBook: boolean; copy?: { at?: string; text?: string } }
/** A chart shown in several places as written: the number it goes by, and its parts by the theme they are shown in and by their XML. */
interface SharedWritten { id: number; looks: Map<SharedLook, WrittenChart>; xml: Map<string, WrittenChart> }

/**
 * What several charts of a package share: the workbook parts written from charts' kept workbooks, by the part each came
 * from (ChartBox.book.part: the file read and the part's path, never the workbook's content, so two separate parts that
 * hold the same bytes stay two), and the chart parts shown in several places.
 */
const partsShared = new WeakMap<Package, { books: Map<string, string>; charts: Map<SharedChart, SharedWritten> }>();
function sharedParts(pkg: Package) {
  let m = partsShared.get(pkg);
  if (!m) partsShared.set(pkg, (m = { books: new Map(), charts: new Map() }));
  return m;
}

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
export function withFileBook(chosen: ChartBox, kept: ChartBox, got: { refs: string; xlsx?: string; xlsxPart?: string }): ChartBox {
  const { book: _own, ...rest } = chosen;
  // (by the references as the file has them, not as they were moved to fit the cached values on one sheet: those name the workbook's cells)
  if (!got.xlsx || got.refs !== JSON.stringify(chartRefs(kept.chart))) return rest;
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
  let got = parts.get(rel.target);
  if (got === undefined) {
    got = null;
    const bytes = pkg.bytes(rel.target);
    if (bytes && bytes.length > MAX_BOOK_BYTES && bytes[0] === 0x50 && bytes[1] === 0x4b) got = 'big';
    else if (bytes && bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      got = btoa(bin);
    }
    parts.set(rel.target, got);
  }
  return got === 'big' ? { tooBig: true } : got ? { xlsx: got, part: `${readerId(pkg)}|${rel.target}` } : {};
}

/** The places a cache's points say they have (c:pt idx), read once: a cache can hold a great many. */
const placesOf = (pts: Element[]): number[] => pts.map((p) => Number(p.getAttribute('idx')));

/** A cache's point count: a whole number from 0 to `most` (the points past that left out, and counted in `cut`). */
function pointCount(v: string | null | undefined, places: number[], cut?: { values: number }, most = MAX_POINTS): number {
  const n = Math.floor(Number(v));
  // (at least as many as the points' own places say: a count missing, damaged or too small loses none)
  let counted = v !== null && v !== undefined && v.trim() !== '' && Number.isFinite(n) ? Math.max(0, n) : 0, past = 0;
  for (const i of places) {
    if (!Number.isInteger(i) || i < 0) continue;
    if (i >= most) past++; else if (i >= counted) counted = i + 1;
  }
  // (a count past the most kept: the points there are left out, so the reader can say so; and so are points placed past
  // it where the count is missing or smaller)
  if (cut) cut.values += counted > most ? counted - most : past;
  return Math.min(most, counted);
}

/** A cache with fewer than one point in so many of its places, and more than SHORT of them, is kept without its empty places. */
const SPARSE = 10, SHORT = 1000;
const isSparse = (count: number, points: number): boolean => count > SHORT && points * SPARSE < count;
/** Room for a cache's values, all empty (`sparse`: its length alone, so that a count a file only claims takes no room). */
function emptyValues(count: number, sparse: boolean): string[] {
  // budget: no more than MAX_POINTS, or than ten for each point there is (isSparse)
  if (!sparse) return Array(count).fill('');
  const out: string[] = [];
  out.length = count;
  return out;
}
/** The place after a cache's last point, of those before `most`. */
const lastPlace = (places: number[], most: number): number => places.reduce((m, i) => (Number.isInteger(i) && i >= m && i < most ? i + 1 : m), 0);
/**
 * The empty places a cache makes: those before the last point of a sparse one, which become rows of the chart's cells (none
 * past the cells of its reference, `ref`), and every one of another, which is kept with all its places.
 */
const emptyIn = (places: number[], count: number, sparse: boolean, ref: string): number => {
  if (!sparse) return Math.max(0, count - places.length);
  return Math.max(0, lastPlace(places, Math.min(count, cacheCells(ref))) - places.length);
};

/** The most points a cache keeps that are not in the file, only in the count it gives. */
export const MAX_POINTS = 100_000;

/** A chart part's elements of these names, in the file's order, found in one walk (a list from the document is slow to go through outside a browser). */
function named<K extends string>(doc: Document, ns: string, names: readonly K[]): Record<K, Element[]> {
  const out = Object.fromEntries(names.map((n) => [n, []])) as unknown as Record<K, Element[]>;
  const root = doc.documentElement;
  for (let at: Element | null = root; at;) { // bounded: each element once
    if (at.namespaceURI === ns && Object.hasOwn(out, at.localName)) out[at.localName as K].push(at);
    let next: Element | null = at.firstElementChild;
    while (!next && at && at !== root) { next = at.nextElementSibling; if (!next) at = at.parentElement; }
    at = next;
  }
  return out;
}

/**
 * The numbers and labels a chart part cached beside each of its references. Of one reference, all the points that are in the
 * file; where the chart has more than CACHE_TOTAL of them, the longest ones are cut to one length, so that no series is left without.
 * `most`: the most points of one, and of them all, where they are to be others than a file's usual.
 */
export function cachesOf(doc: Document, cut?: { values: number }, file: { values: number; empty?: number } = { values: 0 }, most?: { points: number; all: number }): ChartCache[] {
  if (most) return cachesUpTo(doc, cut, file, most);
  const lost = { values: 0 }, counted = { ...file }, state = { long: false, over: false, sizes: [] as number[] };
  const all = cachesUpTo(doc, lost, counted, { all: CACHE_TOTAL }, state);
  if (state.long && state.over) {
    // (the length that uses all of the chart's room: the short ones whole, and the rest shared evenly by the others; MAX_POINTS where it is the file that has no more)
    let left = CACHE_TOTAL, points = MAX_POINTS;
    state.sizes.sort((a, b) => a - b).some((n, i, sizes) => {
      const each = Math.floor(left / (sizes.length - i));
      left -= n;
      if (n > each) points = Math.max(points, each);
      return n > each;
    });
    return cachesUpTo(doc, cut, file, { points, all: CACHE_TOTAL });
  }
  Object.assign(file, counted);
  if (cut) cut.values += lost.values;
  return all;
}

/** cachesOf, with at most `most.points` of each (all that are in the file without it); `state`: whether one had more than MAX_POINTS, whether one was left out for room, and how long each is. */
function cachesUpTo(doc: Document, cut: { values: number } | undefined, file: { values: number; empty?: number }, most: { points?: number; all: number }, state?: { long: boolean; over: boolean; sizes: number[] }): ChartCache[] {
  const out: ChartCache[] = [];
  const pointsOf = (places: number[], count: string | null | undefined): number => {
    // (and the empty places after the last point, where most of those the file counts have one)
    const said = Number(count), last = lastPlace(places, MAX_ROWS), whole = said > last && said <= MAX_ROWS && !isSparse(said, places.length) ? said : last;
    const n = most.points ?? Math.max(MAX_POINTS, whole);
    if (state && n > MAX_POINTS) state.long = true;
    return n;
  };
  // (at most a million cached values in all, counted before each cache's room is made: a damaged
  // file with many huge caches is cut short instead of using up memory)
  // (and at most FILE_TOTAL in all the charts of its file, counted in `file`)
  let budget = most.all;
  // (of those, only the points that are there: a long range with few values in it takes nothing from the file's other charts)
  const room = (n: number, points: number, gaps: number): boolean => {
    state?.sizes.push(n);
    if (n > budget) { budget = 0; if (state) state.over = true; if (cut) cut.values += n; return false; }
    const empty = (file.empty ?? 0) + gaps;
    if (file.values + points > FILE_TOTAL || empty > FILE_EMPTY) { if (state) state.over = true; if (cut) cut.values += points || 1; return false; }
    budget -= n;
    file.values += points;
    file.empty = empty;
    return true;
  };
  const newer = named(doc, CX_NS, ['numDim', 'strDim', 'txData']), older = named(doc, C_NS, ['numRef', 'strRef', 'multiLvlStrRef']);
  // a newer chart: each block of data's numbers and labels, with their references
  for (const dim of [...newer.numDim, ...newer.strDim]) {
    const f = bareFormula(kids(dim, 'f')[0]?.textContent).trim();
    // (labels in several levels: each its own column or row of the reference, the innermost first)
    const text = dim.localName === 'strDim', block = text || dim.getAttribute('type') === 'cat' ? exLevels(dim) : null;
    kids(dim, 'lvl').slice(0, block?.levels ?? 1).forEach((lvl, li) => {
      if (!f) return;
      const pts = kids(lvl, 'pt');
      const places = placesOf(pts), count = pointCount(lvl.getAttribute('ptCount'), places, cut, pointsOf(places, lvl.getAttribute('ptCount'))), sparse = isSparse(count, pts.length);
      const ref = block ? block.ref(li) : f;
      if (!room(count, pts.length, emptyIn(places, count, sparse, ref))) return;
      const values: string[] = emptyValues(count, sparse);
      for (let k = 0; k < pts.length; k++) {
        const i = places[k];
        const v = pts[k].textContent ?? '';
        // (labels stay labels: one that reads as a number or starts with = is not made one)
        if (Number.isInteger(i) && i >= 0 && i < values.length) values[i] = text || !Number.isFinite(Number(v)) ? textInput(v) : v;
      }
      out.push({ ref, values, ...(sparse ? { sparse } : {}) });
    });
  }
  // a name given by reference
  for (const td of newer.txData) {
    const f = bareFormula(kids(td, 'f')[0]?.textContent).trim();
    if (f) out.push({ ref: f, values: [textInput(kids(td, 'v')[0]?.textContent ?? '')] });
  }
  for (const tag of ['numRef', 'strRef'] as const) {
    for (const el of older[tag]) {
      const f = bareFormula(kids(el, 'f')[0]?.textContent).trim();
      const cache = kids(el, tag === 'numRef' ? 'numCache' : 'strCache')[0];
      if (!f || !cache) continue;
      const pts = kids(cache, 'pt');
      const places = placesOf(pts), said = kids(cache, 'ptCount')[0]?.getAttribute('val'), count = pointCount(said, places, cut, pointsOf(places, said)), sparse = isSparse(count, pts.length);
      if (!room(count, pts.length, emptyIn(places, count, sparse, f))) continue;
      const values: string[] = emptyValues(count, sparse);
      for (let k = 0; k < pts.length; k++) {
        const i = places[k];
        const v = kids(pts[k], 'v')[0]?.textContent ?? '';
        // labels stay labels: one that reads as a number or starts with = is not made one
        if (Number.isInteger(i) && i >= 0 && i < values.length) values[i] = tag === 'strRef' || !Number.isFinite(Number(v)) ? textInput(v) : v;
      }
      out.push({ ref: f, values, ...(sparse ? { sparse } : {}) });
    }
  }
  // labels in several levels (categories from two or more columns or rows): each level is its own
  // column or row of the reference, the first level the innermost, the last column or row
  // (c:multiLvlStrRef, ECMA-376 part 1, 21.2.2.115 and 21.2.2.116)
  for (const el of older.multiLvlStrRef) {
    const cache = kids(el, 'multiLvlStrCache')[0];
    const lvls = kids(cache, 'lvl');
    const places = lvls.flatMap((l) => placesOf(kids(l, 'pt')));
    const said = kids(cache, 'ptCount')[0]?.getAttribute('val'), n = pointCount(said, places, cut, pointsOf(places, said));
    // (a reference with no cache covers every level its block has, as the Excel reader counts them)
    // (which way the block runs is told by the count the file gives, as the Excel reader tells it: none when it gives none)
    const given = Number(kids(cache, 'ptCount')[0]?.getAttribute('val') ?? 0) || 0;
    const block = levelBlock(kids(el, 'f')[0]?.textContent ?? '', lvls.length || Number.MAX_SAFE_INTEGER, given, seriesAcross(el));
    if (!block) continue;
    lvls.forEach((lvl, li) => {
      const pts = kids(lvl, 'pt');
      const sparse = isSparse(n, pts.length);
      if (li >= block.levels || !room(n, pts.length, emptyIn(placesOf(pts), n, sparse, block.ref(li)))) return;
      const values = emptyValues(n, sparse);
      for (const pt of pts) {
        const i = Number(pt.getAttribute('idx'));
        if (Number.isInteger(i) && i >= 0 && i < values.length) values[i] = textInput(kids(pt, 'v')[0]?.textContent ?? '');
      }
      out.push({ ref: block.ref(li), values, ...(sparse ? { sparse } : {}) });
    });
  }
  return out;
}

/** The most points kept of a chart in all. */
const CACHE_TOTAL = 1_000_000;
/**
 * The most cached points kept of all the charts of a file together: more than any file saved here can hold, as one unzips
 * to no more than a gigabyte and has each point in its chart, in our own copy and in a workbook.
 */
export const FILE_TOTAL = 20_000_000;
/** And the most empty places in its caches (emptyIn): each becomes a row or a cell of its chart, or takes room as it is read, so a small file could ask for a great many. */
export const FILE_EMPTY = 5_000_000;

/** What readChart gives. */
interface ReadChart { box: ChartBox; partial: boolean; cut: boolean; print: string; legacyPrint: string; clrMap?: Record<string, string>; xlsx?: string; xlsxPart?: string; bookTooBig?: boolean; /** Its error amounts with no number left in them (emptiedAmounts). */ emptied?: ReadonlySet<string>; /** The chart's references as the file has them (chartRefs). */ refs: string; lost?: string[] }
/** A chart read once for its file, and what it is in each theme it is shown in. */
interface ThemedChart extends SharedChart { box: ChartBox; themed: Map<string, Chart> }
/** A chart part as read for its file (in no theme yet), with its own color map. */
interface PartRead extends ThemedChart { got: ReadChart; own?: Record<string, string> }
/** Our own copies beside one chart part: the chart each is by its text, and those compared with the part (`look` made when it is first needed). */
interface OwnCopies { byCopy: Map<string, ThemedChart | null>; tried: { kept: ChartBox; look?: string; got: ThemedChart | null }[] }
/** What was read of each file's chart parts, and the charts taken from our own copies beside them (ownChart). */
const partsRead = new WeakMap<PackageReader, { parts: Map<string, PartRead | null>; own: Map<string, OwnCopies>; themed: number; cached: { values: number; empty?: number } }>();
function readOf(pkg: PackageReader) {
  let file = partsRead.get(pkg);
  if (!file) partsRead.set(pkg, (file = { parts: new Map(), own: new Map(), themed: 0, cached: { values: 0 } }));
  return file;
}
/** The most series the charts of a file have copied for its themes: a chart past them is shown in its automatic colors. */
const THEMED_SERIES = 500_000;

/**
 * A chart from a Word or PowerPoint file (shown `w` × `h` points), with its data and its print (to
 * tell whether it is still the chart saved here); null when it has nothing this can show. A part shown
 * in several places is read once: their boxes share its cells and series, which are never changed in place.
 */
export function readChart(pkg: PackageReader, path: string, w: number, h: number, theme?: Record<string, string> | null, clrMap?: Record<string, string>): ReadChart | null {
  const file = readOf(pkg), name = partKey(path);
  let part = file.parts.get(name);
  if (part === undefined) file.parts.set(name, (part = readPart(pkg, path)));
  if (!part) return null;
  const { got, own } = part;
  // (the chart's own color map, c:clrMapOvr in its chart space, wins over its slide's)
  const map = own ? { ...clrMap, ...own } : clrMap;
  const box = inTheme(file, part, theme, map, (c) => { if (theme) themeLook(c, theme, map); });
  // (its size as readChartXml gives one)
  return { ...got, box: { ...box, chart: { ...box.chart, w: Math.max(80, Math.round(w * PX_PER_PT)), h: Math.max(80, Math.round(h * PX_PER_PT)) } }, clrMap: map };
}

/** The box for one more place a chart is shown at, with an id of its own, in that place's theme: `color` gives it the theme's colors, once for each theme. */
function inTheme(file: ReturnType<typeof readOf>, of: ThemedChart, theme: Record<string, string> | null | undefined, map: Record<string, string> | undefined, color: (c: Chart) => void): ChartBox {
  of.places++;
  const key = JSON.stringify([theme, map]);
  let look = of.themed.get(key);
  if (!look) {
    look = of.box.chart;
    if (!of.themed.size || file.themed + look.series.length <= THEMED_SERIES) {
      file.themed += look.series.length;
      // (themeLook and rethemed change only the palette, the background and the colors of each series and its trendline)
      look = { ...look, series: look.series.map((s) => (s.fit ? { ...s, fit: { ...s.fit } } : { ...s })) };
      color(look);
    }
    of.themed.set(key, look);
    noteShared({ ...of.box, chart: look }, of);
  }
  return { ...of.box, chart: { ...look, id: newChartId() } };
}

/** All of our own copy of a chart but its size and id, which are each place's own: two with the same are one chart. */
const copyLook = ({ chart: { id: _i, w: _w, h: _h, ...chart }, ...box }: ChartBox): string => JSON.stringify([box, chart]);

/**
 * The box for a chart that is still the one our own copy of it says (`copy`: the copy's text or number in the file, `kept`
 * the copy itself, null when it isn't one), made by `make` (null: the copy says another chart) once for all the places that
 * show the same part with the same copy, and shown in the file's theme as it is now (Office may have changed it). A part
 * has one such chart, as a place whose chart was changed here is saved with a part of its own: places with any other copy
 * are read from the part, and past MAX_COPIES_TRIED no more are compared with it.
 */
export function ownChart(pkg: PackageReader, path: string, copy: string, kept: () => ChartBox | null, theme: Record<string, string> | null | undefined, clrMap: Record<string, string> | undefined, w: number, h: number, make: (kept: ChartBox) => ChartBox | null): ChartBox | null {
  const file = readOf(pkg), key = partKey(path);
  let of = file.own.get(key);
  if (!of) file.own.set(key, (of = { byCopy: new Map(), tried: [] }));
  let was = of.byCopy.get(copy);
  if (was === undefined) {
    was = null;
    const mine = kept();
    if (mine) {
      const look = of.tried.length ? copyLook(mine) : '', same = of.tried.find((t) => (t.look ??= copyLook(t.kept)) === look);
      if (same) was = same.got;
      else if (of.tried.length < MAX_COPIES_TRIED && !of.tried.some((t) => t.got)) {
        const box = make(mine);
        was = box && { places: 0, pictures: [], themed: new Map(), box };
        of.tried.push({ kept: mine, got: was });
      }
    }
    of.byCopy.set(copy, was);
  }
  return was && sizedBox(inTheme(file, was, theme, clrMap, (c) => rethemed(c, theme, clrMap)), w, h);
}

/**
 * Is a chart part with more data than is read of a file's chart (`cut`: ReadChart.cut) still our own copy of it, `kept`? The part is read
 * again for it, with room for as much as that copy charts and no more, and compared whole: so a chart made here comes back with
 * all its numbers however many it has, one changed in Office at any of them doesn't pass as ours, and a file saying it has
 * more points than it does gets no more room than the copy it brings.
 */
function sameWhole(pkg: PackageReader, path: string, kept: ChartBox): boolean {
  let doc: Document | null;
  try { doc = pkg.xml(path); } catch { return false; }
  const got = doc && readChartXml(doc, { row: 0, col: 0, dx: 0, dy: 0 }, 0, 0, 0);
  if (!doc || !got) return false;
  // (its labels as they are saved: past a number of letters, empty; and each outer level as long as the labels, one kept without its own too)
  const full = boxData(kept), data = cappedLabels(full);
  const lists = data.flatMap((s): number[] => [s.ys.length, s.xs.length, s.cats.length, s.sizes?.length ?? 0, s.plus?.length ?? 0, s.minus?.length ?? 0, ...(s.levels ?? []).map(() => s.cats.length), 1]);
  const all = Math.max(CACHE_TOTAL, lists.reduce((n, x) => n + x, 0)), cut = { values: 0 };
  const caches = cachesOf(doc, cut, { values: 0, empty: FILE_EMPTY - all }, { points: lists.reduce((m, x) => Math.max(m, x), MAX_POINTS), all });
  if (cut.values) return false;
  // (and as many empty cells as the copy has, so that far apart numbers stay in their rows)
  const whole = boxFromCaches(got.chart, caches, cut, { values: all, padding: kept.cells.reduce((n, r) => n + r.length + 1, MAX_BOX_PADDING) });
  return !cut.values && sameBoxData(kept, whole, true, data, full, emptiedAmounts(doc));
}

/** Does a chart part (`got`, readChart) still hold the numbers of our own copy of it? */
export const sameAsPart = (pkg: PackageReader, path: string, kept: ChartBox, got: { box: ChartBox; cut: boolean; emptied?: ReadonlySet<string> }): boolean => {
  if (got.cut) return sameWhole(pkg, path, kept);
  const full = boxData(kept);
  return sameBoxData(kept, got.box, true, cappedLabels(full), full, got.emptied);
};

/** The references of a chart's error amounts that have their numbers beside them in the file, but none left (cleared in Word or PowerPoint: no entry, an empty one, or an error such as #N/A); one with no list at all, as older files have it, is not among them. */
function emptiedAmounts(doc: Document): Set<string> {
  const out = new Set<string>();
  for (const el of named(doc, C_NS, ['numRef']).numRef) {
    if (el.parentElement?.localName !== 'plus' && el.parentElement?.localName !== 'minus') continue;
    const f = kids(el, 'f')[0]?.textContent, cache = kids(el, 'numCache')[0];
    const number = (v: string) => !!v.trim() && Number.isFinite(Number(v));
    if (f && cache && !kids(cache, 'pt').some((p) => number(kids(p, 'v')[0]?.textContent ?? ''))) out.add(amountsRef(f));
  }
  return out;
}

/** The most different copies of ours compared with one chart part. */
const MAX_COPIES_TRIED = 4;

/** A chart part, in no theme and at no size of its own (readChart gives it those). */
function readPart(pkg: PackageReader, path: string): PartRead | null {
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
  let box: ChartBox = { ...boxFromCaches(got.chart, cachesOf(doc, cut, readOf(pkg).cached), cut), autoChem: false };
  if (cut.values) box = { ...box, cut: true };
  // (its data workbook as embedded, with its formulas and other sheets, kept to save back while the
  // chart's data is unchanged; not when its references had to be moved to fit the cached values
  // on one sheet, as they no longer name the workbook's cells: coordinators #736; where some of its numbers were
  // too many to show, the workbook still has them all)
  const { xlsx, part, tooBig } = embeddedBook(pkg, path, doc);
  const refs = JSON.stringify(chartRefs(got.chart)), moved = JSON.stringify(chartRefs(box.chart)) !== refs;
  if (xlsx && !moved) box = { ...box, book: { xlsx, key: boxBookKey(box), ...(part ? { part } : {}) } };
  const emptied = emptiedAmounts(doc);
  return { places: 0, pictures: [], themed: new Map(), box, own: chartColorMap(doc), got: { ...(emptied.size ? { emptied } : {}), box, partial: got.partial, cut: cut.values > 0, print, legacyPrint, ...(xlsx ? { xlsx, ...(part ? { xlsxPart: part } : {}) } : {}), ...(tooBig ? { bookTooBig: true } : {}), refs, ...(got.lost ? { lost: got.lost } : {}) } };
}

/**
 * Labels linked to their source, in the format the file keeps beside the cached numbers (c:formatCode,
 * ECMA-376 Part 1, 21.2.2): the cells the numbers are put back in here have no format of their own.
 */
function sourceFormats(chart: Chart, doc: Document): void {
  const linked = chart.series.filter((s) => s.labels && !s.labelFmt);
  if (!linked.length) return;
  const codes = new Map<string, string>();
  for (const el of named(doc, C_NS, ['numRef']).numRef) {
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
  shownColors(chart, theme, clrMap);
}

/** themeLook for the colors the file itself gives: the series' and trendlines' in the theme, and the background's. */
function shownColors(chart: Chart, theme: Record<string, string>, clrMap?: Record<string, string>): void {
  /** What a color of the theme looks like, its changes as written: <a:lumMod val="75000"/>…. */
  const shown = (scheme: string): string | undefined => {
    const name = /^<a:schemeClr val="([^"]+)"/.exec(scheme)?.[1];
    const hex = name ? themeColorHex(theme, name, clrMap, CHART_CLR_MAP) : undefined;
    if (!hex) return undefined;
    const mods = [...scheme.slice(scheme.indexOf('>') + 1).matchAll(/<a:(\w+)(?: val="([^"]*)")?\/>/g)]
      .map((m) => ({ localName: m[1], getAttribute: (a: string) => (a === 'val' ? m[2] ?? null : null) }));
    return applyColorMods(hex, mods).toLowerCase();
  };
  for (const s of chart.series) for (const x of [s, s.fit]) {
    const color = x && !x.color && x.scheme ? shown(x.scheme) : undefined;
    if (color) x!.themeColor = color;
  }
  // (the background, and the ink that shows on it, as the color it is here: a chart moved to a file with another theme stays readable; white is what one without a color is)
  const back = !chart.background && chart.backgroundScheme ? shown(chart.backgroundScheme) : undefined;
  if (back && back !== '#ffffff') chart.background = back;
  delete chart.backgroundScheme;
}

/**
 * A chart kept as saved here, read back into a file whose theme may have changed (or copied into
 * another): its theme colours worked out again from `theme`, if it had any (a chart made here,
 * in its own palette, is left as it is).
 */
export function rethemed(chart: Chart, theme: Record<string, string> | null | undefined, clrMap?: Record<string, string>): void {
  // (one in a palette picked here has only its trendlines' colors from the theme: its series stay in that palette)
  const all = !!chart.themePalette || chart.series.some((s) => s.themeColor);
  if (!all && !chart.series.some((s) => s.fit?.themeColor)) return;
  delete chart.themePalette;
  for (const s of chart.series) { delete s.themeColor; delete s.fit?.themeColor; }
  if (theme) (all ? themeLook : shownColors)(chart, theme, clrMap);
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
    const hex = themeSlotHex(v);
    if (hex && /^[0-9a-f]{6}$/i.test(hex)) out[c.localName] = hex;
  }
  return out;
}
