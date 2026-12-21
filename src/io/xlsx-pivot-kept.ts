// PivotTables this program can't lay out, kept as Excel's file had them: ones with dates or
// numbers put in groups, calculated fields or items, or records that aren't where they can be read
// (another workbook). Their pivot table and cache parts (ECMA-376 Part 1, 18.10) are written back
// with what they point at outside themselves brought up to date: the cache's number, the cells
// the report and its records are in now, and the workbook's number and differential formats.

import { kid, kids, type Package, type PackageReader } from './ooxml';
import { PIVOT_CT, PIVOT_REL } from './xlsx-pivot';
import type { Sheet, Workbook } from '../sheet/workbook';
import { parseRange, rangeName } from '../sheet/refs';
import { nameTarget } from '../sheet/names';
import { sourceRange, blockValues } from '../sheet/pivot-sheet';
import { sourceOf, type KeptPivot, type KeptPivotCache, type PivotTable } from '../sheet/pivot';

const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** The workbook's formats that pivot parts point at by number: number formats by id, and the dxf elements in order. */
export interface PivotFormats { numFmts: ReadonlyMap<number, string>; dxfs: string[] }

const every = (root: Element, name: string) => [...root.getElementsByTagNameNS('*', name)];
const bare = (d: Document) => new XMLSerializer().serializeToString(d.documentElement);

/** Are any of a cache's fields made by Excel rather than read from a column: groups of another field's items, or worked out by a formula? */
function madeInExcel(cache: Element): boolean {
  if (kids(kid(cache, 'calculatedItems'), 'calculatedItem').length) return true;
  return kids(kid(cache, 'cacheFields'), 'cacheField').some((f) => {
    const own = f.getAttribute('databaseField');
    return own === '0' || own === 'false' || f.getAttribute('formula') !== null || !!kid(f, 'fieldGroup');
  });
}

/** A PivotTable's parts as the file has them (`caches`: the ones read so far, by part, shared by its PivotTables). */
export function keepPivot(pkg: PackageReader, table: Document, cache: Document, cachePath: string, pt: PivotTable, formats: PivotFormats, caches: Map<string, KeptPivotCache>): KeptPivot {
  let kept = caches.get(cachePath);
  if (!kept) {
    const rels = [...pkg.rels(cachePath)];
    const records = rels.find(([, r]) => r.type === PIVOT_REL.records && !r.external)?.[1].target;
    const text = records ? pkg.text(records) : null;
    kept = {
      xml: pkg.text(cachePath) ?? bare(cache), ...(text ? { records: text } : {}),
      links: rels.filter(([, r]) => r.external).map(([id, r]) => ({ id, type: r.type, target: r.target })),
    };
    caches.set(cachePath, kept);
  }
  const t = table.documentElement;
  const numFmts: Record<string, string> = {}, dxfs: Record<string, string> = {};
  for (const el of [...every(t, 'pivotField'), ...every(t, 'dataField'), ...every(cache.documentElement, 'cacheField')]) {
    const id = el.getAttribute('numFmtId');
    const code = id && Number(id) >= 164 ? formats.numFmts.get(Number(id)) : undefined;
    if (id && code !== undefined) numFmts[id] = code;
  }
  for (const el of every(t, 'format')) {
    const id = el.getAttribute('dxfId');
    if (id && formats.dxfs[Number(id)] !== undefined) dxfs[id] = formats.dxfs[Number(id)];
  }
  return { print: '', ...(madeInExcel(cache.documentElement) ? { grouped: true } : {}), table: bare(table), cache: kept, source: pt.source, at: pt.at, numFmts, dxfs };
}

/** Must a PivotTable just read keep its parts: can't it be laid out here from its source as it is? */
export function needsFile(wb: Workbook, s: Sheet, pt: PivotTable, file: KeptPivot): boolean {
  if (file.grouped) return true;
  const at = sourceRange(wb, pt.source, s);
  if (typeof at === 'string') return true;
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
  written: Map<KeptPivotCache, number>, formats: { numFmt: (code: string) => number; dxf: (el: string) => number },
): { cache?: string } | null {
  const parse = (text: string) => new DOMParser().parseFromString(text, 'application/xml');
  const table = parse(file.table), t = table.documentElement;
  const loc = kid(t, 'location');
  const R = loc ? parseRange(loc.getAttribute('ref') ?? '') : null;
  if (!loc || !R) return null;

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
  // the report's cells: moved with the PivotTable, and no further down or right than it still reaches
  const down = pt.at.row - file.at.row, right = pt.at.col - file.at.col;
  const now = { r1: R.r1 + down, c1: R.c1 + right, r2: R.r2 + down, c2: R.c2 + right };
  if (pt.last) { now.r2 = Math.max(now.r1, Math.min(now.r2, pt.last.r2)); now.c2 = Math.max(now.c1, Math.min(now.c2, pt.last.c2)); }
  loc.setAttribute('ref', rangeName(now));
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

/** Say where the records are now, when cells, a sheet or a table were moved or renamed here since. */
function followSource(wb: Workbook, s: Sheet, pt: PivotTable, file: KeptPivot, ws: Element | null): void {
  if (!ws || pt.source === file.source || ws.getAttributeNS(RNS, 'id')) return;
  const text = pt.source.trim().replace(/^=/, '');
  const at = sourceRange(wb, pt.source, s);
  if (typeof at === 'string') return;
  if (nameTarget(text)) {
    ws.removeAttribute('name');
    ws.setAttribute('ref', rangeName(at.range));
    ws.setAttribute('sheet', at.sheet.name);
  } else {
    ws.removeAttribute('ref');
    ws.setAttribute('name', text);
  }
}

/** Said when a PivotTable can't be saved as one. */
export const pivotLostNote = (pt: PivotTable): string =>
  `The PivotTable "${pt.name}" couldn't be laid out from its source, so only its cells were saved, as values.`;
