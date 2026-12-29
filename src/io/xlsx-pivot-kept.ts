// PivotTables this program can't lay out, kept as Excel's file had them: ones with dates or
// numbers put in groups, calculated fields or items, or records that aren't where they can be read
// (another workbook). Their pivot table and cache parts (ECMA-376 Part 1, 18.10) are written back
// with what they point at outside themselves brought up to date: the cache's number, the cells
// the report and its records are in now, and the workbook's number and differential formats.

import { MAX_BLOCK } from '../sheet/args';
import { kid, kids, onOff, type Package, type PackageReader } from './ooxml';
import { pivotLostText } from './picture-note';
import { hashLong } from '../long-hash';
import { PIVOT_CT, PIVOT_REL, SHOWS } from './xlsx-pivot';
import type { Sheet, Workbook } from '../sheet/workbook';
import { isError, type Value } from '../sheet/values';
import { colOf, inRange, keyOf, parseRange, rangeName, rowOf, type Range } from '../sheet/refs';
import { nameTarget } from '../sheet/names';
import { isTableOnSheet, sheetName, sourceRange, blockValues } from '../sheet/pivot-sheet';
import { MAX_BODY, pivotPrint, sourceOf, type KeptPivot, type KeptPivotCache, type PivotTable } from '../sheet/pivot';

const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** The workbook's formats that pivot parts point at by number: number formats by id, and the dxf elements in order. */
export interface PivotFormats { numFmts: ReadonlyMap<number, string>; dxfs: string[] }

const every = (root: Element, name: string) => [...root.getElementsByTagNameNS('*', name)];
const bare = (d: Document) => new XMLSerializer().serializeToString(d.documentElement);

/**
 * The numbers of a cache's fields that hold what Excel made rather than read from a column: groups of
 * a field's items, a calculated field, or a field with calculated items. (A date column whose
 * groups are fields of their own has a fieldGroup with only `par`: its own items are the column's.)
 */
function madeInExcel(cache: Element): ReadonlySet<number> {
  const had = madeRead.get(cache);
  if (had) return had;
  const made = new Set<number>();
  const fields = kids(kid(cache, 'cacheFields'), 'cacheField');
  fields.forEach((f, i) => {
    if (!onOff(f.getAttribute('databaseField'), true) || f.getAttribute('formula') !== null || kid(f, 'fieldGroup', 'groupItems') || kid(f, 'fieldGroup', 'rangePr')) made.add(i);
  });
  for (const it of kids(kid(cache, 'calculatedItems'), 'calculatedItem')) {
    const of = [it.getAttribute('field'), ...every(it, 'reference').map((r) => r.getAttribute('field'))].filter((x): x is string => x !== null && /^\d+$/.test(x)).map(Number);
    // (one that doesn't say whose it is may be any field's)
    for (const i of of.length ? of : fields.keys()) made.add(i);
  }
  madeRead.set(cache, made);
  return made;
}
/** Those of the caches read already: many PivotTables may share one. */
const madeRead = new WeakMap<Element, ReadonlySet<number>>();

/** The numbers of the fields a PivotTable shows: on its rows, columns and filters, and its values. */
function shownFields(t: Element): Set<number> {
  const shown = new Set<number>();
  kids(kid(t, 'pivotFields'), 'pivotField').forEach((f, i) => { if (f.getAttribute('axis')) shown.add(i); });
  // (a file may name them only in the lists of what each axis shows)
  for (const [list, item, at] of [['rowFields', 'field', 'x'], ['colFields', 'field', 'x'], ['pageFields', 'pageField', 'fld']]) {
    for (const f of kids(kid(t, list), item)) shown.add(Number(f.getAttribute(at)));
  }
  for (const d of kids(kid(t, 'dataFields'), 'dataField')) shown.add(Number(d.getAttribute('fld')));
  return shown;
}

/** What a kept PivotTable is when compared or copied as JSON: what it said, without its parts. */
function asPrint(this: KeptPivot): string { return this.print; }

/** Does a value field show its values as something not offered here (a running total, a rank, the difference from another item)? */
const showsOtherwise = (d: Element): boolean => {
  const as = d.getAttribute('showDataAs') ?? 'normal';
  // (Excel 2010's own, a rank or the percentage of a parent, are in an extension: [MS-XLSX] 2.4.27, pivotShowAs)
  return !(SHOWS as string[]).includes(as) || every(d, 'dataField').some((x) => x !== d && x.hasAttribute('pivotShowAs'));
};

/** A PivotTable's parts as the file has them (`caches`: the ones read so far, by part, shared by its PivotTables). */
export function keepPivot(pkg: PackageReader, table: Document, cache: Document, cachePath: string, pt: PivotTable, formats: PivotFormats, caches: Map<string, KeptPivotCache>): KeptPivot {
  let kept = caches.get(cachePath);
  if (!kept) {
    kept = {
      // (as it was read, not its text: a DOCTYPE in it, and what that declares, stays out of the saved file)
      xml: bare(cache),
      links: [...pkg.rels(cachePath)].filter(([, r]) => r.external).map(([id, r]) => ({ id, type: r.type, target: r.target })),
    };
    caches.set(cachePath, kept);
  }
  const t = table.documentElement;
  const numFmts: Record<string, string> = {}, dxfs: Record<string, string> = {};
  for (const el of [...every(t, 'pivotField'), ...every(t, 'dataField'), ...kids(kid(cache.documentElement, 'cacheFields'), 'cacheField')]) {
    const id = el.getAttribute('numFmtId');
    const code = id && Number(id) >= 164 ? formats.numFmts.get(Number(id)) : undefined;
    if (id && code !== undefined) numFmts[id] = code;
  }
  for (const el of every(t, 'format')) {
    const id = el.getAttribute('dxfId');
    if (id && formats.dxfs[Number(id)] !== undefined) dxfs[id] = formats.dxfs[Number(id)];
  }
  const made = madeInExcel(cache.documentElement), shown = shownFields(t), shows = every(t, 'dataField').some(showsOtherwise);
  const names = kids(kid(cache.documentElement, 'cacheFields'), 'cacheField').map((f) => f.getAttribute('name') ?? '');
  return {
    print: '', ...(made.size ? { made: [...made].map((i) => names[i]).filter(Boolean) } : {}), ...([...made].some((i) => shown.has(i)) ? { grouped: true } : {}), ...(shows ? { shows: true } : {}),
    table: bare(table), cache: kept, source: pt.source, at: pt.at, numFmts, dxfs,
  };
}

/** The caches whose records the file doesn't have, or that can't be read. */
const noRecords = new WeakSet<KeptPivotCache>();

/** Keep a PivotTable's parts with it, now that it is known to need them (with its records, which can be large, only now). */
export function keepFile(pkg: PackageReader, pt: PivotTable, file: KeptPivot, caches: ReadonlyMap<string, KeptPivotCache>, typed: () => number | null = () => null): void {
  const part = [...caches].find(([, c]) => c === file.cache)?.[0];
  // (looked for once: records that couldn't be read aren't read again for every PivotTable of theirs)
  if (part && file.cache.records === undefined && !noRecords.has(file.cache)) {
    const records = [...pkg.rels(part).values()].find((r) => r.type === PIVOT_REL.records && !r.external)?.target;
    // (records that can't be read are left out: Excel makes them again from the source)
    let read: Document | null = null;
    try { read = records ? pkg.xml(records) : null; } catch { /* damaged */ }
    if (read) file.cache.records = HEAD + bare(read);
    else noRecords.add(file.cache);
  }
  // (once for all the PivotTables of these records)
  if (file.cache.typed === undefined) file.cache.typed = typed();
  const L = pt.last;
  pt.file = { ...file, print: pivotPrint(pt), ...(L ? { size: reportSize(pt, L) } : {}), toJSON: asPrint };
}

/**
 * A cell's hash (hashLong) as one number to be added up with others'. Both its halves, stirred (the last steps of MurmurHash3,
 * A. Appleby, public domain): the plain ones of two cells one letter apart differ by as much as those of the two below them, and
 * a 2 made 3 in both rows would leave the sum as it was.
 */
const stirred = (print: string): number => {
  const [, a, b] = print.split(':');
  let h = Math.imul(parseInt(a, 36), 31) ^ parseInt(b, 36);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
};

/**
 * A number for what the cells of a PivotTable's source hold, to tell whether that changed since (null where it isn't a block of this
 * workbook). `known`: those made in this reading or saving, by block, as many PivotTables may have one source. `excel`: Excel's own
 * value for a formula this program can't work out, while that still holds (fileValues).
 */
export function sourcePrint(wb: Workbook, s: Sheet, pt: PivotTable, known: Map<string, number>, excel: (s: Sheet, k: number) => Value | undefined): number | null {
  const at = sourceRange(wb, pt.source, s);
  if (typeof at === 'string') return null;
  const { r1, c1, r2, c2 } = at.range, { cells, values } = at.sheet, block = `${rangeName(at.range)} ${at.sheet.name}`, had = known.get(block);
  if (had !== undefined) return had;
  let sum = Math.imul(r2 - r1, 31) + (c2 - c1);
  // (its rows and columns counted from its corner, as moved whole it is the same; added up, whatever order the cells were typed in)
  const put = (r: number, c: number) => {
    const cell = cells.get(keyOf(r, c)), value = excel(at.sheet, keyOf(r, c)) ?? at.sheet.value(r, c);
    // (what was typed by its text; a structure by its drawing; a formula, an array's cell or a property column's by its value, which cells elsewhere can change)
    const holds = cell?.structure ? `structure ${cell.structure.id}` : cell?.input && !cell.input.startsWith('=') ? `typed ${cell.input}` : value === null ? undefined : isError(value) ? `error ${value.code} ${cell?.input ?? ''}` : `${typeof value} ${String(value)}`;
    if (holds) sum = (sum + stirred(hashLong(`${r - r1},${c - c1}:${holds}`))) | 0;
  };
  if ((r2 - r1 + 1) * (c2 - c1 + 1) > cells.size + values.size) {
    for (const k of cells.keys()) if (inRange(at.range, rowOf(k), colOf(k))) put(rowOf(k), colOf(k));
    // (cells with a value and nothing of their own: an array's past its first, a property column's)
    for (const k of values.keys()) if (!cells.has(k) && inRange(at.range, rowOf(k), colOf(k))) put(rowOf(k), colOf(k));
  }
  // budget: no more cells than the sheet has
  else for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) put(r, c);
  known.set(block, sum);
  return sum;
}

/** How big a report is, and how far into it the PivotTable's own corner is (below its filters). */
const reportSize = (pt: PivotTable, L: Range): NonNullable<KeptPivot['size']> =>
  ({ rows: L.r2 - L.r1 + 1, cols: L.c2 - L.c1 + 1, down: pt.at.row - L.r1, right: pt.at.col - L.c1 });

/** Were rows or columns deleted from inside a kept PivotTable's report, or put in there? Its parts still lay out the report as it was. */
export function reportCut(pt: PivotTable, file: KeptPivot): boolean {
  const L = pt.last, was = file.size;
  if (!was) return false;
  if (pt.cut) return true;
  // (every row or column of it deleted: no report is left)
  if (!L) return true;
  const now = reportSize(pt, L);
  return now.rows !== was.rows || now.cols !== was.cols || now.down !== was.down || now.right !== was.right;
}

/** Must a PivotTable just read keep its parts: does it have fields Excel made, or can't it be laid out here from its source as it is? */
export function needsFile(wb: Workbook, s: Sheet, pt: PivotTable, file: KeptPivot): boolean {
  if (file.made || file.shows) return true;
  const at = sourceRange(wb, pt.source, s);
  if (typeof at === 'string') return true;
  // (a source or a report larger than is worked out here)
  const cells = (r: Range): number => (r.r2 - r.r1 + 1) * (r.c2 - r.c1 + 1);
  if (cells({ ...at.range, r2: Math.max(at.range.r1, Math.min(at.range.r2, at.sheet.lastRow)) }) > MAX_BLOCK || (pt.last && cells(pt.last) > MAX_BODY)) return true;
  // (its heading and first record are enough to know its fields)
  const src = sourceOf(blockValues(at.sheet, { ...at.range, r2: Math.min(at.range.r2, at.range.r1 + 1) }));
  if (typeof src === 'string') return true;
  const has = new Set(src.fields);
  return [...pt.rows, ...pt.cols, ...pt.filters, ...pt.values.map((v) => v.field)].some((f) => !has.has(f));
}

/** Point an element's number format at the workbook being written (none when the file's isn't known). */
function renumber(el: Element, attr: string, known: Record<string, string>, number: (what: string) => number): boolean {
  const id = el.getAttribute(attr);
  if (id === null) return true;
  if (Object.prototype.hasOwnProperty.call(known, id)) { el.setAttribute(attr, String(number(known[id]))); return true; }
  el.removeAttribute(attr);
  return false;
}

/** Write a kept PivotTable's parts: the workbook's entry for its cache when that is new, or null when the parts can't be written. */
export function writeKeptPivot(
  pkg: Package, wb: Workbook, s: Sheet, pt: PivotTable, file: KeptPivot, sheetPath: string, no: number,
  written: Map<KeptPivotCache, number>, prints: Map<string, number>, formats: { numFmt: (code: string) => number; dxf: (el: string) => number },
  excel: (s: Sheet, k: number) => Value | undefined,
): { cache?: string } | null {
  const parse = (text: string) => new DOMParser().parseFromString(text, 'application/xml');
  const table = parse(file.table), t = table.documentElement;
  const loc = kid(t, 'location');
  const R = loc ? parseRange(loc.getAttribute('ref') ?? '') : null;
  if (!loc || !R || reportCut(pt, file)) return null;

  const numbers = (el: Element) => {
    const id = Number(el.getAttribute('numFmtId'));
    // (a built-in format has the same number in every workbook, 18.8.30)
    if (id >= 164) renumber(el, 'numFmtId', file.numFmts, formats.numFmt);
  };

  let cacheNo = written.get(file.cache);
  let entry: string | undefined;
  if (cacheNo === undefined) {
    const cache = parse(file.cache.xml), c = cache.documentElement;
    if (c.localName !== 'pivotCacheDefinition') return null;
    cacheNo = no;
    written.set(file.cache, cacheNo);
    every(c, 'cacheField').forEach(numbers);
    followSource(wb, s, pt, file, kid(c, 'cacheSource', 'worksheetSource'));
    const path = `xl/pivotCache/pivotCacheDefinition${cacheNo}.xml`;
    for (const l of file.cache.links) pkg.relate(path, l.type, l.target, true, l.id);
    // (records changed here: Excel calculates its report again when it opens the file)
    const was = file.cache.typed ?? null, now = was === null ? null : sourcePrint(wb, s, pt, prints, excel);
    if (now !== null && now !== was) c.setAttribute('refreshOnLoad', '1');
    c.removeAttributeNS(RNS, 'id');
    if (file.cache.records) {
      c.setAttributeNS(RNS, 'r:id', pkg.relate(path, PIVOT_REL.records, `pivotCacheRecords${cacheNo}.xml`));
      pkg.add(`xl/pivotCache/pivotCacheRecords${cacheNo}.xml`, file.cache.records, PIVOT_CT.records);
    }
    pkg.add(path, HEAD + bare(cache), PIVOT_CT.cache);
    entry = `<pivotCache cacheId="${cacheNo}" r:id="${pkg.relate('xl/workbook.xml', PIVOT_REL.cache, `pivotCache/pivotCacheDefinition${cacheNo}.xml`)}"/>`;
  }

  t.setAttribute('cacheId', String(cacheNo));
  t.setAttribute('name', pt.name);
  // the report's cells, moved with the PivotTable
  const down = pt.at.row - file.at.row, right = pt.at.col - file.at.col;
  loc.setAttribute('ref', rangeName({ r1: R.r1 + down, c1: R.c1 + right, r2: R.r2 + down, c2: R.c2 + right }));
  [...every(t, 'pivotField'), ...every(t, 'dataField')].forEach(numbers);
  for (const f of every(t, 'format')) {
    // (a format's look is what it is for: one whose look isn't known goes)
    if (f.hasAttribute('dxfId') && !renumber(f, 'dxfId', file.dxfs, formats.dxf)) f.remove();
  }
  const list = kid(t, 'formats');
  if (list) { const n = kids(list, 'format').length; if (n) list.setAttribute('count', String(n)); else list.remove(); }
  // what points at parts of the workbook not written as they were: the sheet's highlight rules by
  // priority (18.10.1.18) and PivotCharts' formats (18.10.1.12)
  for (const name of ['conditionalFormats', 'chartFormats']) for (const el of every(t, name)) {
    const ext = el.parentElement;
    if (ext?.localName === 'ext') { const all = ext.parentElement; ext.remove(); if (all && !all.children.length) all.remove(); } else el.remove();
  }
  // (a PivotTable style of the workbook's own isn't written)
  const look = kid(t, 'pivotTableStyleInfo');
  if (look && !/^PivotStyle(Light|Medium|Dark)\d+$/.test(look.getAttribute('name') ?? 'PivotStyleLight16')) look.setAttribute('name', 'PivotStyleLight16');

  const path = `xl/pivotTables/pivotTable${no}.xml`;
  pkg.add(path, HEAD + bare(table), PIVOT_CT.table);
  pkg.relate(path, PIVOT_REL.cache, `../pivotCache/pivotCacheDefinition${cacheNo}.xml`);
  pkg.relate(sheetPath, PIVOT_REL.table, `../pivotTables/pivotTable${no}.xml`);
  return entry ? { cache: entry } : {};
}

/** A name no sheet has, for the sheet of records that are gone (31 characters at most, as Excel's). */
function goneSheet(wb: Workbook, was: string): string {
  const nth = (n: number) => { const end = n === 1 ? ' (deleted)' : ` (deleted ${n})`; return was.slice(0, 31 - end.length) + end; };
  // (one more than there are sheets is always free)
  let n = 1;
  while (n <= wb.sheets.length && wb.sheetNamed(nth(n))) n++;
  return nth(n);
}

/** The same for a table or defined name that is gone (255 characters at most). */
function goneName(wb: Workbook, was: string): string {
  const has = new Set([...wb.names.map((n) => n.name), ...wb.sheets.flatMap((s) => s.tables.map((t) => t.name))].map((n) => n.toLowerCase()));
  const nth = (n: number) => `${was.slice(0, 240)}_deleted${n === 1 ? '' : n}`;
  let n = 1;
  while (n <= has.size && has.has(nth(n).toLowerCase())) n++;
  return nth(n);
}

/** Say where the records are now, when cells, a sheet or a table were moved or renamed here since. */
function followSource(wb: Workbook, s: Sheet, pt: PivotTable, file: KeptPivot, ws: Element | null): void {
  if (!ws || ws.getAttributeNS(RNS, 'id')) return;
  const text = pt.source.trim().replace(/^=/, '');
  // (a table's name has no sheet: one that the file gave it is left out, as the table may be on another sheet since)
  if (ws.getAttribute('name') && !nameTarget(text) && !text.includes('!')) ws.removeAttribute('sheet');
  if (pt.source === file.source) return;
  const at = sourceRange(wb, pt.source, s);
  if (typeof at === 'string') {
    // the records are gone: their old place is not named, where another sheet of that name, or the
    // cells there now, would be taken for them
    const was = ws.getAttribute('sheet');
    if (ws.getAttribute('ref') && was) ws.setAttribute('sheet', goneSheet(wb, was));
    else if (ws.getAttribute('name') && nameTarget(file.source.trim().replace(/^=/, '')) === null) ws.setAttribute('name', goneName(wb, ws.getAttribute('name')!));
    return;
  }
  if (nameTarget(text)) {
    ws.removeAttribute('name');
    ws.setAttribute('ref', rangeName(at.range));
    ws.setAttribute('sheet', at.sheet.name);
  } else {
    const own = sheetName(text);
    ws.removeAttribute('ref');
    ws.setAttribute('name', own?.name ?? text);
    if (own && !isTableOnSheet(wb, own)) ws.setAttribute('sheet', own.sheet); else ws.removeAttribute('sheet');
  }
}

/** Said when a PivotTable can't be saved as one. */
export const pivotLostNote = (pt: PivotTable): string =>
  pivotLostText(pt.name, pt.file && reportCut(pt, pt.file) ? 'has had rows or columns inserted in or deleted from its report' : "couldn't be laid out from its source");
