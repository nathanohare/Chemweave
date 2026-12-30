// PivotTables, as Excel makes them: a summary of a table of records (a header row of field names,
// then a row per record), with fields dragged to Rows, Columns, Values and Filters. The report
// is written into the sheet's cells, as Excel's is, and refreshed from the source on request.
// Each value field adds up (or counts, averages, …) the records that fall under its row and
// column, with subtotals and grand totals, and can show its numbers as a share of the grand total,
// of its row or of its column. A PivotChart charts the report and follows it when it refreshes.

import { idAfter } from './file-ids';
import type { Value } from './values';
import { ERR, isError, maxOf, minOf } from './values';
import type { CellStyle } from './workbook';
import { quoteSheet, type Range } from './refs';
import { formatValue } from './numfmt';

export type PivotFn = 'sum' | 'count' | 'average' | 'max' | 'min' | 'product' | 'countNums' | 'stdDev' | 'stdDevp' | 'var' | 'varp';
export type ShowAs = 'normal' | 'percentOfTotal' | 'percentOfRow' | 'percentOfCol';

/** Excel's names for each summary, as the value fields' captions use them ("Sum of Yield"). */
export const PIVOT_FN_NAMES: Record<PivotFn, string> = {
  sum: 'Sum', count: 'Count', average: 'Average', max: 'Max', min: 'Min', product: 'Product', countNums: 'Count',
  stdDev: 'StdDev', stdDevp: 'StdDevp', var: 'Var', varp: 'Varp',
};

/** What each summary is called in menus. */
export const PIVOT_FN_LABELS: Record<PivotFn, string> = {
  sum: 'Sum', count: 'Count', average: 'Average', max: 'Max', min: 'Min', product: 'Product', countNums: 'Count Numbers',
  stdDev: 'StdDev', stdDevp: 'StdDevp', var: 'Var', varp: 'Varp',
};

export const SHOW_AS_LABELS: Record<ShowAs, string> = {
  normal: 'No Calculation', percentOfTotal: '% of Grand Total', percentOfRow: '% of Row Total', percentOfCol: '% of Column Total',
};

export interface PivotValueField {
  field: string;
  fn: PivotFn;
  /** Its caption (unset: "Sum of Yield"). */
  name?: string;
  showAs?: ShowAs;
  numFmt?: string;
}

export type PivotLayout = 'compact' | 'outline' | 'tabular';

export interface PivotTable {
  id: number;
  /** "PivotTable1". */
  name: string;
  /** The records, as a reference with its header row ("=Sheet1!$A$1:$D$40"), or a table's or defined name's name. */
  source: string;
  /** The report's top-left cell (its filters sit at the top, with a blank row under them). */
  at: { row: number; col: number };
  rows: string[];
  cols: string[];
  values: PivotValueField[];
  filters: string[];
  /**
   * Items left out, by field (unticked in a filter or the field's drop-down): each a label, which hides every
   * item showing it, or an item's key (itemKey), which hides that one alone (the number 1, not the text "1").
   */
  hidden: Record<string, string[]>;
  layout: PivotLayout;
  /** Subtotals for each group of an outer row or column field. */
  subtotals: boolean;
  /** A Grand Total row at the bottom, and a column at the right. */
  grandRows: boolean;
  grandCols: boolean;
  /** With two or more value fields, list them down the rows instead of across the columns. */
  valuesOnRows?: boolean;
  /** Items in descending order, by field (ascending when unset). */
  descending?: string[];
  /** Shown in empty cells (unset: nothing). */
  emptyText?: string;
  /** The cells the report filled last time (cleared before it is written again). */
  last?: Range;
  /** Its parts in the Excel file it came from, when it can't be laid out here (see KeptPivot). */
  file?: KeptPivot;
  /** Rows or columns were put in or taken out of its report since it was read: those parts no longer lay it out. */
  cut?: boolean;
}

/** A pivot cache as Excel's file had it. PivotTables that share a cache in the file share this object. */
export interface KeptPivotCache {
  xml: string;
  /** A number for what the cells of its records held when it was read (sourcePrint), or null where they aren't a block of this workbook. */
  typed?: number | null;
  records?: string;
  /** Its links outside the file (the workbook its records are in), by the ids its XML has them by. */
  links: { id: string; type: string; target: string }[];
}

/**
 * An Excel PivotTable this program can't lay out (dates grouped into months, a calculated field,
 * records in another workbook): its parts as the file had them, written back while nothing about its fields
 * is changed here. Moved or renamed cells, sheets and tables are followed when it is written.
 */
export interface KeptPivot {
  /** What the PivotTable said when it was read (pivotPrint). */
  print: string;
  /** The fields of its cache that Excel made (groups of another field's items, calculated fields) or put items of its own in, by name. */
  made?: string[];
  /** The report shows some of those: laying it out from its source would lose them. */
  grouped?: boolean;
  /** One of its values is shown as something not offered here (a running total, a rank): laying it out would show plain values. */
  shows?: boolean;
  table: string;
  cache: KeptPivotCache;
  /** Its source and place as read. */
  source: string;
  at: { row: number; col: number };
  /** How big its report was when it was read, and how far its corner is into it. */
  size?: { rows: number; cols: number; down: number; right: number };
  /** The file's number formats and differential formats its XML points at by number. */
  numFmts: Record<string, string>;
  dxfs: Record<string, string>;
  /** Compared as what it says, not by the text of its parts, whose records can be many megabytes (Workbook.edit compares PivotTables by value). */
  toJSON?(): unknown;
}

/** What a PivotTable's fields and options say, other than its name, source and place, which are followed. */
export function pivotPrint(pt: PivotTable): string {
  return JSON.stringify([
    pt.rows, pt.cols, pt.filters, pt.values.map((v) => [v.field, v.fn, v.name ?? '', v.showAs ?? 'normal', v.numFmt ?? '']),
    Object.keys(pt.hidden).sort().map((f) => [f, [...pt.hidden[f]].sort()]).filter(([, l]) => l.length),
    pt.layout, pt.subtotals, pt.grandRows, pt.grandCols, !!pt.valuesOnRows, [...(pt.descending ?? [])].sort(), pt.emptyText ?? null,
  ]);
}

/** Are a PivotTable's parts from Excel's file still what it says? */
export const filePivot = (pt: PivotTable): KeptPivot | undefined => (pt.file && pt.file.print === pivotPrint(pt) ? pt.file : undefined);

/** The items hidden in a field (a field named like an object method, toString, has none unless it was set). */
export const hiddenItems = (pt: Pick<PivotTable, 'hidden'>, field: string): string[] =>
  (Object.prototype.hasOwnProperty.call(pt.hidden, field) ? pt.hidden[field] : undefined) ?? [];

let nextId = 1;
export const newPivotId = (): number => nextId++;
export const seenPivotId = (id: number): void => { nextId = idAfter(nextId, id); };

/** A value field's caption: its own name, or "Sum of Yield". */
export const valueCaption = (v: PivotValueField): string => v.name || `${PIVOT_FN_NAMES[v.fn]} of ${v.field}`;

/**
 * The names a PivotTable's values are written with: each its caption ("Sum of Yield"), made its
 * own with a number after it ("Sum of Yield2") where an earlier value or a source column already has
 * it, as Excel names them (it won't take two the same, case aside).
 */
export function valueNames(values: PivotValueField[], fields: string[]): string[] {
  const used = new Set(fields.map((f) => f.toLowerCase())), nextOf = new Map<string, number>();
  return values.map((v) => {
    const base = valueCaption(v), low = base.toLowerCase();
    let name = base, n = nextOf.get(low) ?? 2;
    for (; used.has(name.toLowerCase()); n++) name = `${base}${n}`;
    nextOf.set(low, n);
    used.add(name.toLowerCase());
    return name;
  });
}

/**
 * An item's key, which hidden lists and the file know it by: its value as text (an empty cell is "(blank)"), a number
 * to 15 figures, as Excel has it, so a time of day from a file's date is the one its cell holds. What it shows is itemLabel's.
 */
export function itemText(v: Value): string {
  if (v === null || v === '') return '(blank)';
  if (isError(v)) return v.code;
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return typeof v === 'number' && !Number.isInteger(v) && Number.isFinite(v) ? String(Number(v.toPrecision(15))) : String(v);
}

/** The items left out of a field, as itemText has them (a list saved before can have all of a number's figures). */
const leftOut = (list: string[]): Set<string> => new Set(list.map((t) => (/^-?\d*\.\d{12,}$/.test(t) ? itemText(Number(t)) : t)));

/** The records of a source block: field names from its header row, and the values of each record. */
export interface PivotSource {
  fields: string[];
  records: Value[][];
  /** The number format of each field's numbers (unset: General), which its items are shown in. */
  formats?: (string | undefined)[];
}

/** The number format an item of a field is shown in: its source's, for a number (a date, 5%), else none. */
const itemFormat = (src: PivotSource, field: number, v: Value): string | undefined => {
  const f = typeof v === 'number' ? src.formats?.[field] : undefined;
  return f && f !== '@' && f.toLowerCase() !== 'general' ? f : undefined;
};

/** An item as it reads in a report: a date or a percentage as its source shows it. */
export function itemLabel(src: PivotSource, field: number, v: Value): string {
  const f = itemFormat(src, field, v);
  return (f && formatValue(v, f).text) || itemText(v);
}

/** Read a block of cells as records; an error when a header is empty, as Excel refuses. */
export function sourceOf(block: Value[][], formats?: (string | undefined)[]): PivotSource | string {
  const head = block[0] ?? [];
  if (!head.length) return 'Select a table of records with a header row.';
  const fields: string[] = [];
  const taken = new Set<string>(), nextOf = new Map<string, number>();
  for (let i = 0; i < head.length; i++) {
    const h = head[i];
    if (h === null || h === '') return 'The PivotTable field name is not valid: every column of the source needs a heading in its first row.';
    let name = itemText(h);
    // repeated headings are told apart as Excel does (Yield, Yield2)
    if (taken.has(name)) {
      const base = name;
      let n = nextOf.get(base) ?? 2;
      while (taken.has(`${base}${n}`)) n++;
      nextOf.set(base, n + 1);
      name = `${base}${n}`;
    }
    taken.add(name);
    fields.push(name);
  }
  if (block.length < 2) return 'The source needs at least one record below its header row.';
  return { fields, records: block.slice(1), ...(formats?.some(Boolean) ? { formats } : {}) };
}

/** (one for all the items: localeCompare with options makes its own for each pair) */
const ITEM_ORDER = new Intl.Collator(undefined, { sensitivity: 'accent' });

/** Sort items as Excel does: numbers, then text (ignoring case), then TRUE/FALSE, then errors, with blanks last. */
export function compareItems(a: Value, b: Value): number {
  const rank = (v: Value) => (v === null || v === '' ? 5 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : typeof v === 'boolean' ? 2 : 3);
  const ra = rank(a), rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return ITEM_ORDER.compare(a, b);
  return itemText(a).localeCompare(itemText(b));
}

/** What sort of value an item is, in a letter: a number, text, TRUE/FALSE, an error or a blank. */
const itemKind = (v: Value): string => (v === null || v === '' ? 'm' : typeof v === 'number' ? 'n' : typeof v === 'boolean' ? 'b' : isError(v) ? 'e' : 's');

/**
 * What tells an item from the field's others: its kind and its label, so the number 1 and the text
 * "1" are two items, as in Excel. (A label that starts with the character a key does is only ever listed by its key.)
 */
export const itemKey = (v: Value): string => `\u0000${itemKind(v)}:${itemText(v)}`;

const isKey = (s: string): boolean => s.startsWith('\u0000');

/** The label in an item's key (a label itself is given back as it is). */
export const keyText = (key: string): string => (isKey(key) ? key.slice(3) : key);

/** Whether a field's hidden list (PivotTable.hidden) hides the item with this key: by its key, or by its label. */
export const hidesItem = (hidden: ReadonlySet<string>, key: string): boolean => hidden.has(key) || (!isKey(keyText(key)) && hidden.has(keyText(key)));

/**
 * A field's hidden list from the keys of all its items and which of them are hidden: a label where every
 * item showing it is hidden (what files have always held, so older versions read it too), else the item's key.
 */
export function hiddenList(keys: Iterable<string>, isHidden: (key: string) => boolean): string[] {
  const all = [...new Set(keys)];
  const shown = new Set(all.filter((k) => !isHidden(k)).map(keyText));
  return [...new Set(all.filter(isHidden).map((k) => (shown.has(keyText(k)) || isKey(keyText(k)) ? k : keyText(k))))];
}

const KIND_NAMES: Record<string, string> = { m: 'Blank', n: 'Number', b: 'Logical', e: 'Error', s: 'Text' };

/** What a list of items to choose from calls each: its label, with its kind after it where another item has the same label. */
export function itemNames(items: { key: string; text: string; label?: string }[]): string[] {
  const name = (it: { text: string; label?: string }): string => it.label ?? it.text;
  const count = new Map<string, number>();
  for (const it of items) count.set(name(it), (count.get(name(it)) ?? 0) + 1);
  return items.map((it) => (count.get(name(it))! > 1 ? `${name(it)} (${KIND_NAMES[it.key[1]]})` : name(it)));
}

/** The different items of a field, in order (each by its kind and label): its key, its text, its value and what it shows. */
export function fieldItems(src: PivotSource, field: string, descending = false): { key: string; text: string; value: Value; label: string }[] {
  const i = src.fields.indexOf(field);
  if (i < 0) return [];
  const seen = new Map<string, Value>();
  for (const r of src.records) {
    const v = r[i] ?? null;
    const k = itemKey(v);
    if (!seen.has(k)) seen.set(k, v === '' ? null : v);
  }
  const list = [...seen].map(([key, value]) => ({ key, text: itemText(value), value, label: itemLabel(src, i, value) }));
  list.sort((a, b) => compareItems(a.value, b.value));
  if (descending) list.reverse();
  return list;
}

/** The records none of whose items is hidden. */
function shownRecords(pt: PivotTable, src: PivotSource): Value[][] {
  const hidden = Object.entries(pt.hidden).filter(([, list]) => list.length).map(([f, list]) => [src.fields.indexOf(f), leftOut(list)] as const).filter(([i]) => i >= 0);
  return src.records.filter((r) => hidden.every(([i, set]) => !hidesItem(set, itemKey(r[i] ?? null))));
}

// ---------------------------------------------------------------- summarising

function summarise(fn: PivotFn, vs: Value[]): Value {
  if (fn === 'count') return vs.filter((v) => v !== null && v !== '').length;
  const xs = vs.filter((v): v is number => typeof v === 'number');
  const err = vs.find(isError);
  if (err && fn !== 'countNums') return err;
  const n = xs.length;
  const mean = () => xs.reduce((s, x) => s + x, 0) / n;
  const ss = () => { const m = mean(); return xs.reduce((s, x) => s + (x - m) ** 2, 0); };
  switch (fn) {
    case 'sum': return xs.reduce((s, x) => s + x, 0);
    case 'countNums': return n;
    case 'average': return n ? mean() : divZero();
    case 'max': return n ? maxOf(xs) : 0;
    case 'min': return n ? minOf(xs) : 0;
    case 'product': return n ? xs.reduce((s, x) => s * x, 1) : 0;
    case 'stdDev': return n > 1 ? Math.sqrt(ss() / (n - 1)) : divZero();
    case 'stdDevp': return n ? Math.sqrt(ss() / n) : divZero();
    case 'var': return n > 1 ? ss() / (n - 1) : divZero();
    case 'varp': return n ? ss() / n : divZero();
  }
}

const divZero = () => ERR.div0();

// ---------------------------------------------------------------- laying out the report

/** One line along an axis: a group's items (outer field first), and what kind of line it is. */
interface Line {
  /** The items of the fields so far, as text (a subtotal's path stops at its field). */
  path: string[];
  /** The same items by their keys (itemKey): what tells a line of the number 1 from one of the text "1". */
  keys: string[];
  /** What the path's items show, where that isn't their text (dates, percentages). */
  labels?: string[];
  kind: 'item' | 'subtotal' | 'grand' | 'header';
  /** For Σ Values on this axis: which value field. */
  value?: number;
}

/** A report laid out in cells, from its top-left corner. */
export interface PivotReport {
  cells: Value[][];
  styles: { r1: number; c1: number; r2: number; c2: number; style: CellStyle }[];
  /** Where the body sits (the first row and column of numbers), and its size. */
  body: { row: number; col: number; rows: number; cols: number };
  /** Row and column header lines of the body (for PivotCharts and Excel's file). */
  rowLines: Line[];
  colLines: Line[];
  /** How many rows the filters take at the top (with the blank row under them). */
  filterRows: number;
  /** The rows the column headings take above the body. */
  headRows: number;
  /** The columns the row labels take to the left of the body. */
  labelCols: number;
  /** Each value field's name as shown and saved ("Sum of Yield2" for a second "Sum of Yield"). */
  valueNames?: string[];
}

const VALUES = 'Σ Values';

/** The most cells a report's body is laid out with. */
export const MAX_BODY = 5_000_000;

/**
 * Lay out a PivotTable's report from its records. Records whose items are hidden (in any field,
 * the filters included) are left out before anything is added up.
 */
export function layoutPivot(pt: PivotTable, src: PivotSource): PivotReport | string {
  const idx = (f: string) => src.fields.indexOf(f);
  // the values' names as the file writes them ("Sum of Yield2" for a second "Sum of Yield"): the grid shows those
  const vcap = valueNames(pt.values, src.fields);
  // no fields yet: Excel's placeholder, until fields are picked
  if (!pt.rows.length && !pt.cols.length && !pt.values.length && !pt.filters.length) {
    return {
      cells: [[pt.name, null, null], ['Choose fields in the', null, null], ['PivotTable Fields window', null, null]],
      styles: [{ r1: 0, c1: 0, r2: 2, c2: 2, style: { fill: '#f2f2f2', color: '#595959' } }, { r1: 0, c1: 0, r2: 0, c2: 2, style: { bold: true } }],
      body: { row: 3, col: 0, rows: 0, cols: 0 }, rowLines: [], colLines: [], filterRows: 0, headRows: 0, labelCols: 1,
    };
  }
  for (const f of [...pt.rows, ...pt.cols, ...pt.filters, ...pt.values.map((v) => v.field)]) {
    if (idx(f) < 0) return `The source no longer has a field named "${f}".`;
  }
  // the records that pass every hidden list
  const records = shownRecords(pt, src);
  const nv = pt.values.length;
  // Σ Values sits on the columns (or rows) as the innermost field when there are two or more value fields
  const onRows = nv > 1 && !!pt.valuesOnRows, onCols = nv > 1 && !pt.valuesOnRows;
  const rowFields = pt.rows.map(idx), colFields = pt.cols.map(idx);
  const desc = new Set(pt.descending ?? []);
  // each axis field's items by key, with what they show (a date in its source's format, not 45296)
  const itemsOf = new Map<number, Map<string, { text: string; value: Value; label: string }>>();
  const order = (f: number) => {
    const items = fieldItems(src, src.fields[f], desc.has(src.fields[f]));
    itemsOf.set(f, new Map(items.map((x) => [x.key, x])));
    return new Map(items.map((x, i) => [x.key, i]));
  };
  const orders = new Map<number, Map<string, number>>();
  for (const f of [...rowFields, ...colFields]) orders.set(f, order(f));

  /** The lines along an axis: groups of the records by each field in turn. */
  const linesFor = (fields: number[], withValues: boolean, isRow: boolean): Line[] => {
    const lines: Omit<Line, 'path'>[] = [];
    const tabularRows = isRow && pt.layout === 'tabular';
    const walk = (recs: Value[][], depth: number, above: string[]) => {
      if (depth === fields.length) {
        if (withValues) for (let v = 0; v < nv; v++) lines.push({ keys: above, kind: 'item', value: v });
        else lines.push({ keys: above, kind: 'item' });
        return;
      }
      const f = fields[depth];
      const groups = new Map<string, Value[][]>();
      for (const r of recs) {
        const t = itemKey(r[f] ?? null);
        let g = groups.get(t);
        if (!g) groups.set(t, (g = []));
        g.push(r);
      }
      const ord = orders.get(f)!;
      const keys = [...groups.keys()].sort((a, b) => ord.get(a)! - ord.get(b)!);
      const inner = depth < fields.length - 1 || withValues;
      for (const k of keys) {
        const p = [...above, k];
        // rows of an outer field: in compact and outline form the group's own line comes first (its subtotal, if any)
        // (with Σ Values on the rows one line can't hold every value's subtotal: it is a heading, and
        // each value has a line of its own after the group's items, as in Excel)
        if (isRow && inner && !tabularRows) lines.push({ keys: p, kind: pt.subtotals && depth < fields.length - 1 && !withValues ? 'subtotal' : 'header' });
        walk(groups.get(k)!, depth + 1, p);
        if ((!isRow || tabularRows || withValues) && pt.subtotals && depth < fields.length - 1) {
          if (withValues) for (let v = 0; v < nv; v++) lines.push({ keys: p, kind: 'subtotal', value: v });
          else lines.push({ keys: p, kind: 'subtotal' });
        }
      }
    };
    if (fields.length) walk(records, 0, []);
    else if (withValues) for (let v = 0; v < nv; v++) lines.push({ keys: [], kind: 'item', value: v });
    else lines.push({ keys: [], kind: 'item' });
    const grand = isRow ? pt.grandRows : pt.grandCols;
    if (grand && fields.length) {
      if (withValues) for (let v = 0; v < nv; v++) lines.push({ keys: [], kind: 'grand', value: v });
      else lines.push({ keys: [], kind: 'grand' });
    }
    return lines.map((l) => ({ ...l, path: l.keys.map(keyText) }));
  };
  // Σ Values on rows adds its own lines inside the innermost row group
  const rowLines = linesFor(rowFields, onRows, true);
  const colLines = linesFor(colFields, onCols, false);
  // (before every pair of them is looked up: thousands of items on both axes)
  if (rowLines.length * colLines.length > MAX_BODY) return `${pt.name} would have ${rowLines.length.toLocaleString('en-US')} rows by ${colLines.length.toLocaleString('en-US')} columns, too many to calculate. Put fewer fields, or fields with fewer items, in Rows or Columns.`;
  const labelOf = (fields: number[], lvl: number, /** The item's key. */ t: string) => itemsOf.get(fields[lvl])?.get(t)?.label ?? keyText(t);
  for (const [lines, fields] of [[rowLines, rowFields], [colLines, colFields]] as const) {
    if (fields.some((f) => src.formats?.[f])) for (const l of lines) if (l.keys.length) l.labels = l.keys.map((t, lvl) => labelOf(fields, lvl, t));
  }

  // the records under a line: those whose items match its path. Each record's items are read
  // once, giving it a key for each depth on each axis (Cu, then Cu␁DMF…), and the records are
  // grouped by row key; a pair of lines then looks only through its row line's own records
  const SEP = '\u0001';
  const keysFor = (fields: number[]) => {
    const keys = new Map<Value[], string[]>();
    const groups = new Map<string, Value[][]>([['', records]]);
    for (const rec of records) {
      const list = [''];
      let k = '';
      fields.forEach((f, i) => {
        k = i ? k + SEP + itemKey(rec[f] ?? null) : itemKey(rec[f] ?? null);
        list.push(k);
        let g = groups.get(k + SEP + i);
        if (!g) groups.set(k + SEP + i, (g = []));
        g.push(rec);
      });
      keys.set(rec, list);
    }
    return { keys, groups };
  };
  const rowKeys = keysFor(rowFields), colKeys = keysFor(colFields);
  const groupOf = (at: typeof rowKeys, keys: string[]) => (keys.length ? at.groups.get(keys.join(SEP) + SEP + (keys.length - 1)) ?? [] : records);
  const cache = new Map<string, Value[][]>();
  const recsFor = (rl: Line, cl: Line) => {
    const key = `${rl.keys.join(SEP)}\u0002${cl.keys.join(SEP)}`;
    let got = cache.get(key);
    if (!got) {
      const rows = groupOf(rowKeys, rl.keys);
      if (!cl.keys.length) got = rows;
      else {
        const want = cl.keys.join(SEP), depth = cl.keys.length;
        got = rows.length < records.length ? rows.filter((r) => colKeys.keys.get(r)![depth] === want) : groupOf(colKeys, cl.keys);
      }
      cache.set(key, got);
    }
    return got;
  };
  const baseCache = new Map<string, Value>();
  const baseTotal = (vi: number, fi: number, fn: PivotFn, r: Line, c: Line): Value => {
    const key = `${vi}\u0002${r.keys.join(SEP)}\u0002${c.keys.join(SEP)}`;
    if (baseCache.has(key)) return baseCache.get(key)!;
    const got = summarise(fn, recsFor(r, c).map((x) => x[fi] ?? null));
    baseCache.set(key, got);
    return got;
  };
  const allLine: Line = { path: [], keys: [], kind: 'grand' };
  const valueAt = (rl: Line, cl: Line): Value => {
    if (rl.kind === 'header') return null;
    const vi = rl.value ?? cl.value ?? 0;
    const vf = pt.values[vi];
    if (!vf) return null;
    const recs = recsFor(rl, cl);
    if (!recs.length && rl.kind === 'item' && cl.kind === 'item') return null;
    const fi = idx(vf.field);
    const v = summarise(vf.fn, recs.map((r) => r[fi] ?? null));
    const show = vf.showAs ?? 'normal';
    if (show === 'normal' || typeof v !== 'number') return v;
    const base = show === 'percentOfTotal' ? baseTotal(vi, fi, vf.fn, allLine, allLine)
      : show === 'percentOfRow' ? baseTotal(vi, fi, vf.fn, rl, allLine)
        : baseTotal(vi, fi, vf.fn, allLine, cl);
    return typeof base === 'number' && base !== 0 ? v / base : divZero();
  };

  // ---------------------------------------------------------------- cells
  const out: Value[][] = [];
  const styles: PivotReport['styles'] = [];
  const put = (r: number, c: number, v: Value) => {
    while (out.length <= r) out.push([]);
    out[r][c] = v;
  };
  /** An item as a heading: a date or percentage as its number in the source's format, so it stays one in the sheet, as in Excel; anything else as text. */
  const putItem = (r: number, c: number, f: number, text: string, value: Value) => {
    const fmt = itemFormat(src, f, value);
    put(r, c, fmt ? value : text);
    if (fmt) styles.push({ r1: r, c1: c, r2: r, c2: c, style: { numFmt: fmt, align: 'left' } });
  };
  const putAxis = (r: number, c: number, f: number, t: string) => { const it = itemsOf.get(f)?.get(t); putItem(r, c, f, it?.text ?? keyText(t), it?.value ?? null); };
  // filters at the top: field name, then (All), (Multiple Items) or the one item shown
  let top = 0;
  for (const f of pt.filters) {
    const items = fieldItems(src, f);
    const hid = new Set(hiddenItems(pt, f));
    const shown = items.filter((x) => !hidesItem(hid, x.key));
    put(top, 0, f);
    if (hid.size && shown.length === 1) putItem(top, 1, idx(f), shown[0].text, shown[0].value);
    else put(top, 1, !hid.size ? '(All)' : '(Multiple Items)');
    styles.push({ r1: top, c1: 0, r2: top, c2: 1, style: { bold: true, fill: '#dde6f4' } });
    top++;
  }
  const filterRows = pt.filters.length ? top + 1 : 0;
  top = filterRows;

  const tabular = pt.layout !== 'compact';
  const rowAxis = [...pt.rows, ...(onRows ? [VALUES] : [])];
  const labelCols = tabular ? Math.max(1, rowAxis.length) : 1;
  const colAxisLevels = colFields.length + (onCols ? 1 : 0);
  // column heading rows: a caption row when there are column fields, then one row per column level
  const captionRow = colFields.length > 0 || (onCols && pt.rows.length === 0);
  const headRows = (captionRow ? 1 : 0) + Math.max(1, colAxisLevels);
  const bodyRow = top + headRows, bodyCol = labelCols;
  const headerFill: CellStyle = { bold: true, fill: '#dde6f4' };
  // the corner: the value caption (one value field) and "Column Labels" over the columns
  if (captionRow) {
    put(top, 0, nv === 1 ? vcap[0] : null);
    put(top, bodyCol, colFields.length ? (tabular ? pt.cols[0] : 'Column Labels') : 'Values');
    styles.push({ r1: top, c1: 0, r2: top, c2: bodyCol + colLines.length - 1, style: headerFill });
  }
  const labelRow = bodyRow - 1;
  // the row labels' heading(s)
  if (tabular) rowAxis.forEach((f, i) => put(labelRow, i, f === VALUES ? 'Values' : f));
  else put(labelRow, 0, pt.rows.length || onRows ? 'Row Labels' : null);
  // column headings: each level's item where its group starts
  const levelRow = (lvl: number) => (captionRow ? top + 1 + lvl : top + lvl);
  colLines.forEach((cl, j) => {
    const c = bodyCol + j;
    if (cl.kind === 'grand') {
      put(levelRow(0), c, nv > 1 && onCols ? `Total ${vcap[cl.value ?? 0]}` : 'Grand Total');
      return;
    }
    if (cl.kind === 'subtotal') {
      const lvl = cl.path.length - 1;
      const t = labelOf(colFields, lvl, cl.keys[lvl]);
      put(levelRow(lvl), c, onCols ? `${t} ${vcap[cl.value ?? 0]}` : `${t} Total`);
      return;
    }
    const prev = colLines[j - 1];
    cl.keys.forEach((t, lvl) => {
      const same = prev && prev.kind === 'item' && prev.keys.slice(0, lvl + 1).join('\u0001') === cl.keys.slice(0, lvl + 1).join('\u0001');
      if (!same) putAxis(levelRow(lvl), c, colFields[lvl], t);
    });
    if (onCols) put(levelRow(colFields.length), c, vcap[cl.value ?? 0]);
    // (the one column of every value, listed down the rows, is no one value's: Total, as in Excel)
    else if (!colFields.length && nv) put(levelRow(0), c, onRows ? 'Total' : vcap[0]);
  });
  styles.push({ r1: labelRow, c1: 0, r2: labelRow, c2: bodyCol + colLines.length - 1, style: { ...headerFill, borders: { bottom: { style: 'thin', color: '#8ea9db' } } } });
  // the rows: labels, then numbers
  rowLines.forEach((rl, i) => {
    const r = bodyRow + i;
    const bold = rl.kind !== 'item';
    if (rl.kind === 'grand') {
      put(r, 0, onRows ? `Total ${vcap[rl.value ?? 0]}` : 'Grand Total');
      styles.push({ r1: r, c1: 0, r2: r, c2: bodyCol + colLines.length - 1, style: { bold: true, fill: '#dde6f4', borders: { top: { style: 'thin', color: '#8ea9db' } } } });
    } else if (tabular) {
      const prev = rowLines[i - 1];
      if (rl.kind === 'subtotal' && (pt.layout === 'tabular' || rl.value !== undefined)) put(r, rl.path.length - 1, `${labelOf(rowFields, rl.path.length - 1, rl.keys[rl.path.length - 1])} Total`);
      else rl.keys.forEach((t, lvl) => {
        const same = prev && prev.kind !== 'grand' && prev.keys.slice(0, lvl + 1).join('\u0001') === rl.keys.slice(0, lvl + 1).join('\u0001') && !(prev.kind === 'subtotal' && pt.layout === 'tabular');
        if (!same) putAxis(r, lvl, rowFields[lvl], t);
      });
      if (onRows && rl.value !== undefined) put(r, rowAxis.length - 1, vcap[rl.value]);
      if (bold) styles.push({ r1: r, c1: 0, r2: r, c2: bodyCol + colLines.length - 1, style: { bold: true } });
    } else {
      // compact: one column, each level indented
      const depth = rl.path.length;
      const indent = onRows && rl.value !== undefined && rl.kind === 'item' ? depth : Math.max(0, depth - 1);
      if (rl.value !== undefined && rl.kind === 'item') put(r, 0, vcap[rl.value]);
      else if (rl.value !== undefined) put(r, 0, `${labelOf(rowFields, depth - 1, rl.keys[depth - 1])} ${vcap[rl.value]}`);
      else if (depth) putAxis(r, 0, rowFields[depth - 1], rl.keys[depth - 1]);
      else put(r, 0, captionRow && nv === 1 ? vcap[0] : '');
      const st: CellStyle = { ...(indent ? { indent } : {}), ...(bold ? { bold: true } : {}), align: 'left' };
      styles.push({ r1: r, c1: 0, r2: r, c2: 0, style: st });
      if (bold) styles.push({ r1: r, c1: 1, r2: r, c2: bodyCol + colLines.length - 1, style: { bold: true } });
    }
    colLines.forEach((cl, j) => {
      const v = valueAt(rl, cl);
      put(r, bodyCol + j, v === null && pt.emptyText !== undefined && rl.kind !== 'header' ? pt.emptyText : v);
    });
  });
  // number formats: each value field's own, and percentages for its share
  colLines.forEach((cl, j) => {
    rowLines.forEach((rl, i) => {
      const vf = pt.values[rl.value ?? cl.value ?? 0];
      if (!vf) return;
      const fmt = vf.numFmt ?? ((vf.showAs ?? 'normal') !== 'normal' ? '0.00%' : undefined);
      if (fmt) styles.push({ r1: bodyRow + i, c1: bodyCol + j, r2: bodyRow + i, c2: bodyCol + j, style: { numFmt: fmt } });
    });
  });
  const width = bodyCol + colLines.length;
  for (const row of out) for (let c = 0; c < width; c++) if (row[c] === undefined) row[c] = null;
  return {
    cells: out, styles, body: { row: bodyRow, col: bodyCol, rows: rowLines.length, cols: colLines.length },
    rowLines, colLines, filterRows, headRows, labelCols, valueNames: vcap,
  };
}

/** A new PivotTable's name: PivotTable1, PivotTable2… not yet used in the workbook. */
export function newPivotName(used: string[]): string {
  let n = 1;
  while (used.includes(`PivotTable${n}`)) n++;
  return `PivotTable${n}`;
}

/**
 * The series a PivotChart draws from a report laid out at (row, col): the categories are the
 * row labels of the item lines (subtotals and grand totals left out), and each column of numbers
 * (again without totals) is a series. References are to cells, as Excel's PivotCharts keep them.
 */
export function pivotChartSeries(rep: PivotReport, at: { row: number; col: number }, sheet: string, pt: PivotTable): { name: string; x: string; y: string }[] {
  const q = quoteSheet(sheet);
  const col = (c: number) => { let s = '', n = c + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  // compact form: every line but the grand total, so an outer field's own line (Cu above its
  // solvents, in the same column) is a category too, where the item lines alone would start
  // below it; the other forms label the lines in a column for each field, so their items
  const compact = pt.layout === 'compact';
  // (a value's own subtotal line, with Σ Values on the rows, is a total like any other)
  const items = rep.rowLines.map((l, i) => ({ l, i })).filter((x) => (compact ? x.l.kind !== 'grand' && !(x.l.kind === 'subtotal' && x.l.value !== undefined) : x.l.kind === 'item'));
  if (!items.length || !pt.values.length) return [];
  // the item lines as runs of rows next to each other: one run is one block of cells; in the
  // tabular and outline forms subtotal and outer-group lines sit between the runs, so the series
  // is a union of the runs, (A5:A6,A8:A9), as Excel writes one over cells apart
  const runs: [number, number][] = [];
  for (const { i } of items) {
    const r = at.row + rep.body.row + i;
    const last = runs[runs.length - 1];
    if (last && last[1] === r - 1) last[1] = r; else runs.push([r, r]);
  }
  const refOf = (c: number) => {
    const parts = runs.map(([r1, r2]) => `${q}!$${col(c)}$${r1 + 1}:$${col(c)}$${r2 + 1}`);
    return parts.length === 1 ? `=${parts[0]}` : `=(${parts.join(',')})`;
  };
  const labelCol = at.col + (pt.layout === 'compact' ? 0 : rep.labelCols - 1);
  const out: { name: string; x: string; y: string }[] = [];
  rep.colLines.forEach((cl, j) => {
    if (cl.kind !== 'item') return;
    const c = at.col + rep.body.col + j;
    const cap = (i: number) => rep.valueNames?.[i] ?? valueCaption(pt.values[i]);
    const name = [...(cl.labels ?? cl.path), ...(cl.value !== undefined && pt.values.length > 1 ? [cap(cl.value)] : [])].join(' - ') || (pt.values.length > 1 ? 'Total' : cap(0));
    out.push({ name, x: refOf(labelCol), y: refOf(c) });
  });
  return out;
}

/**
 * The records behind one number of a report (Excel's Show Details): those that pass the hidden
 * lists and fall under the number's row and column items. Returned with the header row first.
 */
export function detailRecords(pt: PivotTable, src: PivotSource, rep: PivotReport, i: number, j: number): Value[][] | null {
  const rl = rep.rowLines[i], cl = rep.colLines[j];
  if (!rl || !cl || rl.kind === 'header' || cl.kind === 'header') return null;
  const idx = (f: string) => src.fields.indexOf(f);
  const under = (keys: string[], fields: string[]) => (r: Value[]) => keys.every((t, k) => itemKey(r[idx(fields[k])] ?? null) === t);
  const rows = shownRecords(pt, src).filter(under(rl.keys, pt.rows)).filter(under(cl.keys, pt.cols));
  return [src.fields, ...rows];
}
