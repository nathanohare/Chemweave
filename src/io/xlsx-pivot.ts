// PivotTables and data tables in Excel's own form (ECMA-376 part 1, 18.10 PivotTables, and the
// dataTable formula of 18.3.1.40). A PivotTable goes to Excel as a pivot cache (where the records
// are, the items of each field, and the records themselves) and a pivot table part (which fields
// sit on rows, columns, filters and values, with the items left out), marked to refresh when Excel
// opens it, so Excel lays the report out itself. Its cells are written too, for programs that
// only read cells. A data table is the TABLE() formula on its first result cell.

import { xmlAttr, kids, kid } from './ooxml';
import type { Sheet, Workbook } from '../sheet/workbook';
import { cellName, parseRange, quoteSheet, rangeName, type Range } from '../sheet/refs';
import { refersTo, nameTarget } from '../sheet/names';
import { isoSerial } from '../sheet/dates';
import type { Value } from '../sheet/values';
import { CellError, isError, maxOf, minOf } from '../sheet/values';
import type { DataTable } from '../sheet/what-if';
import { newDataTableId } from '../sheet/what-if';
import {
  type PivotTable, type PivotFn, type ShowAs, type PivotValueField, type PivotSource,
  fieldItems, hiddenList, hidesItem, itemKey, newPivotId, valueCaption, valueNames,
} from '../sheet/pivot';
import { isTableOnSheet, reportOf, sheetName, sourceRange, blockValues, headsWrong, tooLarge } from '../sheet/pivot-sheet';
import { sourceOf, hiddenItems } from '../sheet/pivot';

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export const PIVOT_CT = {
  table: 'application/vnd.openxmlformats-officedocument.spreadsheetml.pivotTable+xml',
  cache: 'application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheDefinition+xml',
  records: 'application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheRecords+xml',
};

export const PIVOT_REL = {
  table: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/pivotTable',
  cache: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/pivotCacheDefinition',
  records: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/pivotCacheRecords',
};

// ---------------------------------------------------------------- data tables

/** A cell reference without its sheet or dollar signs ("=$B$1" is B1), as the dataTable formula has it. */
const plainRef = (ref: string | undefined): string => (ref ?? '').replace(/^=/, '').replace(/^.*!/, '').replace(/\$/g, '');
/** An input cell's attribute, or that it was deleted (del1, del2) where the reference is to no cell any more. */
const inputXml = (n: 1 | 2, ref: string | undefined): string => { const text = plainRef(ref); return parseRange(text) ? `r${n}="${text}"` : `del${n}="1"`; };

/** The formula on a data table's first result cell (18.3.1.40: t="dataTable"). */
export function dataTableXml(t: DataTable): string {
  const ref = rangeName(t.ref);
  if (t.rowInput && t.colInput) return `<f t="dataTable" ref="${ref}" dt2D="1" dtr="1" ${inputXml(1, t.rowInput)} ${inputXml(2, t.colInput)}/>`;
  if (t.rowInput) return `<f t="dataTable" ref="${ref}" dt2D="0" dtr="1" ${inputXml(1, t.rowInput)}/>`;
  return `<f t="dataTable" ref="${ref}" dt2D="0" dtr="0" ${inputXml(1, t.colInput)}/>`;
}

/** A data table from its formula element (null when it isn't one). */
export function readDataTable(f: Element): DataTable | null {
  if (f.getAttribute('t') !== 'dataTable') return null;
  const ref = parseRange(f.getAttribute('ref') ?? '');
  if (!ref) return null;
  const abs = (a: string | null) => {
    const R = a ? parseRange(a) : null;
    return R ? `=$${cellName(R.r1, R.c1).replace(/(\d)/, '$$$1')}` : undefined;
  };
  const on = (a: string | null) => a === '1' || a === 'true';
  // (an input cell deleted in Excel is no cell any more, whatever cell r1 or r2 still names)
  const GONE = '=#REF!';
  const r1 = on(f.getAttribute('del1')) ? GONE : abs(f.getAttribute('r1')), r2 = on(f.getAttribute('del2')) ? GONE : abs(f.getAttribute('r2'));
  if (!r1) return null;
  const t: DataTable = { id: newDataTableId(), ref };
  if (on(f.getAttribute('dt2D'))) { t.rowInput = r1; t.colInput = r2 ?? GONE; }
  else if (on(f.getAttribute('dtr'))) t.rowInput = r1;
  else t.colInput = r1;
  return t;
}

// ---------------------------------------------------------------- PivotTables: writing

/** The records a PivotTable reads, and where Excel is told they are. */
function sourceFor(wb: Workbook, s: Sheet, pt: PivotTable): { src: PivotSource; xml: string; end?: number } | null {
  const at = sourceRange(wb, pt.source, s);
  // (too large to read, as here: the parts it came with are kept)
  if (typeof at === 'string' || tooLarge(at.sheet, at.range) || headsWrong(at.sheet, at.range)) return null;
  const src = sourceOf(blockValues(at.sheet, at.range));
  if (typeof src === 'string') return null;
  const text = pt.source.trim().replace(/^=/, '');
  // a table's or defined name's name stays a name; a block is its cells and sheet
  const isName = /^[\p{L}_\\][\p{L}\p{M}\p{Nd}_.?\\]*$/u.test(text) && !/^[A-Za-z]{1,3}\d+$/.test(text);
  const R: Range = { ...at.range, r2: at.range.r1 + src.records.length };
  // (a table's name has no sheet in Excel's files)
  const scoped = sheetName(text), own = !!scoped && !isTableOnSheet(wb, scoped);
  const ws = scoped ? `<worksheetSource name="${xmlAttr(scoped.name)}"${own ? ` sheet="${xmlAttr(scoped.sheet)}"` : ''}/>` : isName ? `<worksheetSource name="${xmlAttr(text)}"/>` : `<worksheetSource ref="${rangeName(R)}" sheet="${xmlAttr(at.sheet.name)}"/>`;
  return { src, xml: `<cacheSource type="worksheet">${ws}</cacheSource>`, ...(isName || scoped ? {} : { end: R.r2 }) };
}

/** One shared item, as the cache lists it. */
function itemXml(v: Value): string {
  if (v === null || v === '') return '<m/>';
  if (typeof v === 'number') return `<n v="${Number.isFinite(v) ? v : 0}"/>`;
  if (typeof v === 'boolean') return `<b v="${v ? 1 : 0}"/>`;
  if (isError(v)) return `<e v="${xmlAttr(v.code)}"/>`;
  return `<s v="${xmlAttr(String(v))}"/>`;
}

/** A field's shared items, with the flags Excel checks them against (18.10.1.90). */
function sharedItemsXml(items: { value: Value }[]): string {
  const vals = items.map((i) => i.value);
  const nums = vals.filter((v): v is number => typeof v === 'number');
  const strings = vals.some((v) => typeof v === 'string' && v !== '');
  const blank = vals.some((v) => v === null || v === '');
  const other = vals.some((v) => typeof v === 'boolean' || isError(v));
  const a: string[] = [];
  if (nums.length && !strings && !other) a.push('containsSemiMixedTypes="0"', 'containsString="0"');
  if (nums.length && (strings || other)) a.push('containsMixedTypes="1"');
  if (nums.length) {
    a.push('containsNumber="1"');
    if (nums.every((x) => Number.isInteger(x))) a.push('containsInteger="1"');
    a.push(`minValue="${minOf(nums)}"`, `maxValue="${maxOf(nums)}"`);
  }
  if (blank) a.push('containsBlank="1"');
  return `<sharedItems ${a.join(' ')}${a.length ? ' ' : ''}count="${items.length}">${vals.map(itemXml).join('')}</sharedItems>`;
}

/** The parts of one PivotTable: its cache definition, its records, and the pivot table. */
export function pivotParts(wb: Workbook, s: Sheet, pt: PivotTable, cacheId: number, formatId: (code: string) => number): { cache: (recordsRid: string) => string; records: string; table: string; sourceEnd?: number } | null {
  const got = sourceFor(wb, s, pt);
  if (!got) return null;
  const { src } = got;
  // (the cache keeps the number 1 and the text "1" apart, as Excel's does: each item is known by its
  // kind as well as its label, and the records point at the right one)
  const items = src.fields.map((f) => fieldItems(src, f));
  const index = items.map((list) => new Map(list.map((it, i) => [it.key, i])));
  const cacheFields = src.fields.map((f, i) => `<cacheField name="${xmlAttr(f)}" numFmtId="0">${sharedItemsXml(items[i])}</cacheField>`).join('');
  const cache = (rid: string) => `<pivotCacheDefinition xmlns="${MAIN}" xmlns:r="${RNS}" r:id="${rid}" refreshOnLoad="1" createdVersion="6" refreshedVersion="6" minRefreshableVersion="3" recordCount="${src.records.length}">` +
    `${got.xml}<cacheFields count="${src.fields.length}">${cacheFields}</cacheFields></pivotCacheDefinition>`;
  const records = `<pivotCacheRecords xmlns="${MAIN}" xmlns:r="${RNS}" count="${src.records.length}">` +
    src.records.map((r) => `<r>${src.fields.map((_, i) => `<x v="${index[i].get(itemKey(r[i] ?? null)) ?? 0}"/>`).join('')}</r>`).join('') +
    '</pivotCacheRecords>';

  // where the report sits: Excel's location leaves out the filters above it
  const rep = reportOf(wb, s, pt);
  if (typeof rep === 'string') return null;
  const width = maxOf(rep.cells.map((r) => r.length), 1);
  const top = pt.at.row + rep.filterRows;
  const loc: Range = { r1: top, c1: pt.at.col, r2: Math.max(top, pt.at.row + rep.cells.length - 1), c2: pt.at.col + width - 1 };
  const nf = pt.filters.length;
  const compact = pt.layout === 'compact', tabular = pt.layout === 'tabular';
  const desc = new Set(pt.descending ?? []);
  const fieldXml = src.fields.map((f, i) => {
    const axis = pt.rows.includes(f) ? 'axisRow' : pt.cols.includes(f) ? 'axisCol' : pt.filters.includes(f) ? 'axisPage' : null;
    const data = pt.values.some((v) => v.field === f);
    const attrs = [
      ...(axis ? [`axis="${axis}"`] : []),
      ...(data ? ['dataField="1"'] : []),
      ...(compact ? [] : ['compact="0"']),
      ...(tabular ? ['outline="0"'] : []),
      'showAll="0"',
      ...(axis && desc.has(f) ? ['sortType="descending"'] : []),
      ...(axis && !pt.subtotals ? ['defaultSubtotal="0"'] : []),
      ...(axis === 'axisPage' && hiddenItems(pt, f).length > 0 ? ['multipleItemSelectionAllowed="1"'] : []),
    ];
    if (!axis) return `<pivotField ${attrs.join(' ')}/>`;
    const hid = new Set(hiddenItems(pt, f));
    const list = items[i].map((it, k) => `<item${hidesItem(hid, it.key) ? ' h="1"' : ''} x="${k}"/>`);
    if (pt.subtotals) list.push('<item t="default"/>');
    return `<pivotField ${attrs.join(' ')}><items count="${list.length}">${list.join('')}</items></pivotField>`;
  }).join('');
  const fx = (f: string) => src.fields.indexOf(f);
  const many = pt.values.length > 1;
  const rowFields = [...pt.rows.map(fx), ...(many && pt.valuesOnRows ? [-2] : [])];
  const colFields = [...pt.cols.map(fx), ...(many && !pt.valuesOnRows ? [-2] : [])];
  const fieldsXml = (tag: string, list: number[]) => (list.length ? `<${tag} count="${list.length}">${list.map((x) => `<field x="${x}"/>`).join('')}</${tag}>` : '');
  const pageXml = nf ? `<pageFields count="${nf}">${pt.filters.map((f) => {
    // one item shown: the filter names it
    // (the number 1 and the text "1" are two items: a filter showing both has no one item to name, or Excel
    // would show the first alone)
    const hid = new Set(hiddenItems(pt, f));
    const shown = items[fx(f)].map((it, k) => ({ it, k })).filter(({ it }) => !hidesItem(hid, it.key));
    return `<pageField fld="${fx(f)}"${shown.length === 1 && hid.size ? ` item="${shown[0].k}"` : ''} hier="-1"/>`;
  }).join('')}</pageFields>` : '';
  // (each value's name its own: Excel won't take two the same, or one a source column has)
  const dataNames = valueNames(pt.values, src.fields);
  const dataXml = pt.values.length ? `<dataFields count="${pt.values.length}">${pt.values.map((v, i) => {
    const show = v.showAs && v.showAs !== 'normal' ? ` showDataAs="${v.showAs}"` : '';
    return `<dataField name="${xmlAttr(dataNames[i])}" fld="${fx(v.field)}"${v.fn !== 'sum' ? ` subtotal="${v.fn}"` : ''}${show} baseField="0" baseItem="0"${v.numFmt ? ` numFmtId="${formatId(v.numFmt)}"` : ''}/>`;
  }).join('')}</dataFields>` : '';
  const headRows = rep.headRows;
  const table = `<pivotTableDefinition xmlns="${MAIN}" name="${xmlAttr(pt.name)}" cacheId="${cacheId}" applyNumberFormats="0" applyBorderFormats="0" applyFontFormats="0" applyPatternFormats="0" applyAlignmentFormats="0" applyWidthHeightFormats="1" dataCaption="Values"` +
    `${many && pt.valuesOnRows ? ' dataOnRows="1"' : ''}${pt.emptyText !== undefined ? ` showMissing="1" missingCaption="${xmlAttr(pt.emptyText)}"` : ''}` +
    ` updatedVersion="6" minRefreshableVersion="3" useAutoFormatting="1" itemPrintTitles="1" createdVersion="6" indent="0"` +
    `${compact ? '' : ' compact="0" compactData="0"'} outline="1" outlineData="1"${pt.grandCols ? '' : ' rowGrandTotals="0"'}${pt.grandRows ? '' : ' colGrandTotals="0"'} multipleFieldFilters="0">` +
    `<location ref="${rangeName(loc)}" firstHeaderRow="${Math.min(1, headRows)}" firstDataRow="${headRows}" firstDataCol="${rep.labelCols}"${nf ? ` rowPageCount="${nf}" colPageCount="1"` : ''}/>` +
    `<pivotFields count="${src.fields.length}">${fieldXml}</pivotFields>` +
    fieldsXml('rowFields', rowFields) + fieldsXml('colFields', colFields) + pageXml + dataXml +
    `<pivotTableStyleInfo name="PivotStyleLight16" showRowHeaders="1" showColHeaders="1" showRowStripes="0" showColStripes="0" showLastColumn="1"/>` +
    '</pivotTableDefinition>';
  return { cache, records, table, ...(got.end !== undefined ? { sourceEnd: got.end } : {}) };
}

// ---------------------------------------------------------------- PivotTables: reading

const FNS: PivotFn[] = ['sum', 'count', 'average', 'max', 'min', 'product', 'countNums', 'stdDev', 'stdDevp', 'var', 'varp'];
export const SHOWS: ShowAs[] = ['normal', 'percentOfTotal', 'percentOfRow', 'percentOfCol'];

/** The file a link to another workbook points at, by its name ("Inventory 2.xlsx"). */
export function linkedName(target: string): string {
  const name = target.split(/[\\/]/).pop() ?? '';
  try { return decodeURIComponent(name); } catch { return name; }
}

/** A shared item's value. */
function readItem(el: Element): Value {
  const v = el.getAttribute('v');
  switch (el.localName) {
    case 'm': return null;
    case 'b': return v === '1' || v === 'true';
    case 'n': return Number(v);
    case 'e': return new CellError(v ?? '');
    // a date (18.10.1.24 d, an xsd:dateTime): the day number its cells hold here, so a hidden date matches them. (Cells
    // count from 1900 here in a workbook that counts from 1904 too, and an ISO date is the same date in both)
    case 'd': { const n = isoSerial(v ?? ''); return Number.isFinite(n) ? n : v ?? ''; }
    default: return v ?? '';
  }
}

/** The keys (itemKey) of a cache field's items: its groups (Jan, Feb, ...) when it is grouped (18.10.1.38 groupItems), else its shared items. */
function itemsOf(f: Element): readonly string[] {
  let items = itemsRead.get(f);
  if (!items) {
    const grouped = kid(f, 'fieldGroup', 'groupItems');
    itemsRead.set(f, (items = [...((grouped ?? kid(f, 'sharedItems'))?.children ?? [])].map((x) => itemKey(readItem(x)))));
  }
  return items;
}
/** Those of the cache fields read already: many PivotTables may share one cache. */
const itemsRead = new WeakMap<Element, readonly string[]>();

/**
 * A PivotTable from Excel's parts (its pivot table and cache definition), placed on its sheet.
 * Its report's cells are as Excel saved them. Null when the parts can't be read.
 */
export function readPivot(table: Document, cache: Document | null, sheetName: string, links?: ReadonlyMap<string, { target: string }>, formatOf?: (id: number) => string | undefined): PivotTable | null {
  const t = table.documentElement;
  if (t.localName !== 'pivotTableDefinition') return null;
  const loc = kid(t, 'location');
  const R = loc ? parseRange(loc.getAttribute('ref') ?? '') : null;
  if (!R || !cache) return null;
  const c = cache.documentElement;
  const ws = kid(c, 'cacheSource', 'worksheetSource');
  if (!ws) return null;
  const sourceName = ws.getAttribute('name') || null;
  const ref = ws.getAttribute('ref') ? parseRange(ws.getAttribute('ref')!) : null;
  // (records in another workbook, 18.10.1.95 r:id: named as Excel names them, never taken for a sheet here)
  const link = ws.getAttributeNS(RNS, 'id');
  const other = link ? `[${linkedName(links?.get(link)?.target ?? '')}]` : '';
  const source = sourceName !== null ? (other ? `${quoteSheet(other)}!${sourceName}` : ws.getAttribute('sheet') ? `=${quoteSheet(ws.getAttribute('sheet')!)}!${sourceName}` : sourceName) : ref ? refersTo(other + (ws.getAttribute('sheet') ?? sheetName), ref) : null;
  if (!source) return null;
  const cacheFields = kids(kid(c, 'cacheFields'), 'cacheField');
  const names = cacheFields.map((f) => f.getAttribute('name') ?? '');
  const shared = cacheFields.map(itemsOf);
  const fields = kids(kid(t, 'pivotFields'), 'pivotField');
  const on = (v: string | null, dflt: boolean) => (v === null ? dflt : v === '1' || v === 'true');
  const list = (tag: string) => kids(kid(t, tag), 'field').map((f) => Number(f.getAttribute('x')));
  const rowsX = list('rowFields'), colsX = list('colFields');
  // (a field is a filter once: a damaged file can repeat one thousands of times)
  const paged = new Set<number>();
  const pages = kids(kid(t, 'pageFields'), 'pageField').filter((p) => { const f = Number(p.getAttribute('fld')); return !paged.has(f) && !!paged.add(f); });
  // (no prototype: a field named __proto__ or toString is an ordinary key)
  const hidden: Record<string, string[]> = Object.create(null);
  const descending: string[] = [];
  let subtotals = true, compact = true, tabular = false;
  fields.forEach((f, i) => {
    const name = names[i];
    if (!name || !f.getAttribute('axis')) return;
    const hid = kids(kid(f, 'items'), 'item').filter((it) => on(it.getAttribute('h'), false) && it.getAttribute('x') !== null).map((it) => shared[i]?.[Number(it.getAttribute('x'))]).filter((x): x is string => x !== undefined);
    if (hid.length) { const set = new Set(hid); hidden[name] = hiddenList(shared[i], (k) => set.has(k)); }
    if (f.getAttribute('sortType') === 'descending') descending.push(name);
    if (!on(f.getAttribute('defaultSubtotal'), true)) subtotals = false;
    if (!on(f.getAttribute('compact'), true)) compact = false;
    if (!on(f.getAttribute('outline'), true)) tabular = true;
  });
  // a filter on one item: every other item is left out. The page field's item counts the
  // pivot field's own <items> (whose x points into the shared items, in Excel's sort order),
  // not the shared items themselves (ECMA-376 Part 1, 18.10.1.65; LibreOffice reads it the same way).
  for (const p of pages) {
    const fi = Number(p.getAttribute('fld')), item = p.getAttribute('item');
    if (item === null || !shared[fi] || !/^\d+$/.test(item)) continue;
    const own = kids(kid(fields[fi], 'items'), 'item');
    // (with several items allowed, the ones not hidden are shown, whichever is named: an earlier version of this
    // program named the number 1 of a filter showing it and the text "1")
    if (fields[fi] && on(fields[fi].getAttribute('multipleItemSelectionAllowed'), false) && own[Number(item)] && !on(own[Number(item)].getAttribute('h'), false) && hiddenItems({ hidden }, names[fi]).length) continue;
    let x = Number(item);
    if (own.length) {
      const it = own[x];
      const kind = it?.getAttribute('t');
      if (!it || (kind !== null && kind !== 'data') || !/^\d+$/.test(it.getAttribute('x') ?? '')) continue;
      x = Number(it.getAttribute('x'));
    }
    if (Number.isInteger(x) && x >= 0 && x < shared[fi].length) hidden[names[fi]] = hiddenList(shared[fi], (k) => k !== shared[fi][x]);
  }
  // (a value of a field past the cache's fields, in a damaged file, is left out)
  const dataEls = kids(kid(t, 'dataFields'), 'dataField').filter((d) => typeof names[Number(d.getAttribute('fld'))] === 'string');
  const values: PivotValueField[] = dataEls.map((d) => {
    const field = names[Number(d.getAttribute('fld'))] ?? '';
    const fn = (FNS as string[]).includes(d.getAttribute('subtotal') ?? '') ? (d.getAttribute('subtotal') as PivotFn) : 'sum';
    const showAs = (SHOWS as string[]).includes(d.getAttribute('showDataAs') ?? '') ? (d.getAttribute('showDataAs') as ShowAs) : undefined;
    const id = d.getAttribute('numFmtId'), numFmt = id ? formatOf?.(Number(id)) : undefined;
    const v: PivotValueField = { field, fn, ...(showAs && showAs !== 'normal' ? { showAs } : {}), ...(numFmt && !/^general$/i.test(numFmt) ? { numFmt } : {}) };
    return v;
  });
  // a name of its own only where it isn't the one written for it here ("Sum of Yield2" for the
  // second of two, valueNames), so a file saved here reads back the same
  const made = valueNames(values, names);
  dataEls.forEach((d, i) => {
    const name = d.getAttribute('name');
    if (name && name !== valueCaption(values[i]) && name !== made[i]) values[i].name = name;
  });
  // (the report's filters: a field number past the cache's fields, in a damaged file, is left out,
  // and so is its row above the report, so a refresh clears and lays only the report's own rows)
  const filters = pages.map((p) => names[Number(p.getAttribute('fld'))]).filter((n): n is string => typeof n === 'string');
  const nf = filters.length;
  // (the filter area's rows: the location's rowPageCount, when the filters are wrapped into
  // columns in Excel, else one a filter; then a blank row above the report, ECMA-376 Part 1,
  // 18.10.1.49. A location with no room above for them, in a damaged file, starts the report at its
  // own top, so nothing above it is cleared)
  const pageRows = Number(loc!.getAttribute('rowPageCount'));
  const fr = Number.isInteger(pageRows) && pageRows >= 1 && pageRows <= nf ? pageRows : nf;
  const top = R.r1 - (fr ? fr + 1 : 0);
  const at = { row: top >= 0 ? top : R.r1, col: R.c1 };
  const pt: PivotTable = {
    id: newPivotId(), name: t.getAttribute('name') ?? 'PivotTable1', source, at,
    // (a field number past the cache's fields, in a damaged file, is left out)
    rows: rowsX.filter((x) => x >= 0).map((x) => names[x]).filter((n): n is string => typeof n === 'string'),
    cols: colsX.filter((x) => x >= 0).map((x) => names[x]).filter((n): n is string => typeof n === 'string'),
    values, filters, hidden,
    layout: tabular ? 'tabular' : compact && on(t.getAttribute('compact'), true) ? 'compact' : 'outline',
    subtotals, grandRows: on(t.getAttribute('colGrandTotals'), true), grandCols: on(t.getAttribute('rowGrandTotals'), true),
    // (a report filter fills two columns, its name and its value, even over a report one column wide)
    last: { r1: at.row, c1: R.c1, r2: R.r2, c2: nf && at.row < R.r1 ? Math.max(R.c2, R.c1 + 1) : R.c2 },
  };
  if (rowsX.includes(-2)) pt.valuesOnRows = true;
  if (descending.length) pt.descending = descending;
  if (on(t.getAttribute('showMissing'), true) && t.getAttribute('missingCaption') !== null) pt.emptyText = t.getAttribute('missingCaption')!;
  return pt;
}

/**
 * Do two PivotTables, ours as saved and one read from Excel's parts, say the same thing? Ours is
 * taken as the writer puts it in the file and Excel reads it back: a block source (on `home`, the
 * PivotTable's sheet, when it names none) is written cut down to the rows its records reach, so
 * Excel's block may end above ours; a name stays a name. Hidden items count only on fields placed
 * on an axis, and only items the file's cache still lists (`items`: each field's shared items, by
 * key): the writer leaves the others out. Anything else Excel changed makes them differ.
 * `wroteEnd`: the last row of the block as written (the model keeps it), when known. `isTable`: whether a name
 * with a sheet before it (none: `sheet` is empty) is a table's, which means the same without the sheet, as another program may write it;
 * `wasTable`: whether it was when ours was saved. A table and a name are not the same source, whatever they are called.
 */
export function samePivot(a: PivotTable, b: PivotTable, home = '', items?: Record<string, readonly string[]>, wroteEnd?: number, isTable?: (own: { sheet: string; name: string }) => boolean, wasTable = isTable): boolean {
  // (with what Excel can change and its file says: the layout, subtotals, grand totals, where the
  // values go, the sort, the text for empty cells and the value fields' names)
  const axisOf = (p: PivotTable) => new Set([...p.rows, ...p.cols, ...p.filters]);
  const key = (p: PivotTable) => JSON.stringify([
    p.name, p.at, p.rows, p.cols, p.filters, p.values.map((v) => [v.field, v.fn, v.showAs ?? 'normal', v.name && v.name !== valueCaption({ ...v, name: undefined }) ? v.name : '']),
    // (a PivotTable with no field on an axis: its file says no layout or subtotals)
    axisOf(p).size ? [p.layout, p.subtotals] : null, p.grandRows, p.grandCols, !!p.valuesOnRows && p.values.length > 1, [...new Set(p.descending ?? [])].filter((f) => axisOf(p).has(f)).sort(), p.emptyText ?? null,
  ]);
  if (key(a) !== key(b)) return false;
  // (a number format the file's says: a file saved before formats were written there says none)
  if (b.values.some((v, i) => v.numFmt !== undefined && v.numFmt !== a.values[i].numFmt)) return false;
  // the source
  const block = (p: PivotTable) => {
    const t = nameTarget(p.source.trim().replace(/^=/, ''));
    return t ? { sheet: (t.sheet ?? home).toLowerCase(), range: t.range } : null;
  };
  const x = block(a), y = block(b);
  if (x && y) {
    if (x.sheet !== y.sheet || x.range.r1 !== y.range.r1 || x.range.c1 !== y.range.c1 || x.range.c2 !== y.range.c2 || y.range.r2 > x.range.r2) return false;
    // (and, where the file says where ours was written to end, Excel's ending anywhere else was
    // Excel's change: a source shortened over rows that hold records is Excel's, coordinators #773)
    if (wroteEnd !== undefined && y.range.r2 !== Math.min(wroteEnd, x.range.r2)) return false;
  } else {
    const named = (p: PivotTable, table = isTable) => {
      const text = p.source.trim().replace(/^=/, ''), own = sheetName(text), isOne = !!table?.(own ?? { sheet: '', name: text });
      return `${isOne ? 'table' : 'name'} ${(!own ? text : isOne ? own.name : `${own.sheet}!${own.name}`).toLowerCase()}`;
    };
    if (x || y || named(a, wasTable) !== named(b)) return false;
  }
  // the hidden items, in any order
  const axis = new Set([...a.rows, ...a.cols, ...a.filters]);
  const hidden = (p: PivotTable) => Object.keys(p.hidden).filter((f) => axis.has(f)).sort()
    .map((f) => { const set = new Set(p.hidden[f] ?? []); return [f, (items?.[f] ? [...new Set(items[f])].filter((k) => hidesItem(set, k)) : [...set]).sort()] as const; })
    .filter(([, v]) => v.length);
  return JSON.stringify(hidden(a)) === JSON.stringify(hidden(b));
}

/** The keys of each cache field's shared items, by field name (what samePivot checks hidden items against). */
export function pivotCacheItems(cache: Document | null): Record<string, readonly string[]> {
  const out: Record<string, readonly string[]> = Object.create(null);
  if (!cache) return out;
  for (const f of kids(kid(cache.documentElement, 'cacheFields'), 'cacheField')) {
    const name = f.getAttribute('name');
    if (name) out[name] = itemsOf(f);
  }
  return out;
}
