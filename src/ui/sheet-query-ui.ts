// Data > Get Data and the Query Editor (Power Query lite). Get Data reads a CSV or text file, a
// JSON file, a web page's tables or another workbook, and opens the Query Editor on it: a
// preview of the data, buttons that each add a step (remove or keep columns, rename, change
// type, filter, split, replace, sort, remove duplicates, unpivot…), and the list of Applied
// Steps, any of which can be looked at or taken away. Close & Load writes the results into a
// table; Refresh (or Refresh All) reads the source again and runs the same steps.
//
// The desktop app reads files by their path and web pages through the app itself (pages can't
// fetch from other sites). In a browser a file is read again from the copy picked this session,
// or asked for again; web pages can be read only where the site allows it.

import { trimChars, trimEndChars } from '../text/space-runs';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { answeredWithError, shownUrl, webHost } from '../web-error';
import type { SheetView } from './sheet-view';
import { popupMenu } from './sheet-view';
import { placeAboveFoot } from './float-box';
import { ToolWindow } from './tool-window';
import { addInfo } from './info-tip';
import { ask } from './ask';
import { askOpen, shownPath } from './confirm';
import type { Sheet, Workbook } from '../sheet/workbook';
import { MAX_BLOCK } from '../sheet/args';
import { contentsIn } from '../sheet/cell-holds';
import { whyAway } from './sheet-away';
import { cellName, parseCellRef, parseRange } from '../sheet/refs';
import { formatValue } from '../sheet/numfmt';
import { isError, type Value } from '../sheet/values';
import { nameParts, tokenize } from '../sheet/formula';
import {
  type Query, type QuerySource, type QueryStep, type QTable, type ColType, type FilterTest,
  TYPE_NAMES, FILTER_NAMES, DELIMITERS, FILE_ORIGINS, newQueryId, newQueryName, textTable, jsonTable, jsonPaths, htmlTables,
  rawTable, firstSteps, runSteps, stepName, splitCount, sourceText,
} from '../sheet/query';
import { queryTable, queryOfTable, resultRange, addedColumns, sizeProblem, loadProblem, wouldCover, wouldReplaceProperty, wouldTrimAdded, writeResult, fitWidths, DATE_FORMAT, DATETIME_FORMAT } from '../sheet/query-sheet';
import { openBytesDialog, readPath, type FileType } from '../io/files';
import { baseName, hasDots, mountOf, onlyWindowsServer, shareHost, windowsPath } from '../io/path-name';
import { onAnotherComputer } from '../io/network-place';
import { decodeCsvText, decodeText, detectFileOrigin } from '../io/sheet-files';
import { readXlsx } from '../io/xlsx';
import { readXls, isXls } from '../io/xls';
import { readOds, isOds } from '../io/ods';
import { said } from '../error-text';

export interface QueryUiHost {
  readonly view: SheetView;
  flash(msg: string, ms?: number): void;
  /** Whether a workbook is still open, showing or not. */
  isOpen?(book: Workbook): boolean;
}

const desktop = isTauri();

const TEXT_TYPES: FileType[] = [
  { description: 'CSV (comma-separated values)', extension: 'csv', mime: 'text/csv' },
  { description: 'Tab-separated values', extension: 'tsv', mime: 'text/tab-separated-values' },
  { description: 'Text', extension: 'txt', mime: 'text/plain' },
  { description: 'Data file', extension: 'dat', mime: 'text/plain' },
];
const JSON_TYPES: FileType[] = [{ description: 'JSON', extension: 'json', mime: 'application/json' }];
const BOOK_TYPES: FileType[] = [
  { description: 'Excel workbook', extension: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  { description: 'Excel macro-enabled workbook', extension: 'xlsm', mime: 'application/vnd.ms-excel.sheet.macroEnabled.12' },
  { description: 'Excel 97-2003 workbook', extension: 'xls', mime: 'application/vnd.ms-excel' },
  { description: 'OpenDocument spreadsheet', extension: 'ods', mime: 'application/vnd.oasis.opendocument.spreadsheet' },
];

const isUrl = (s: string) => /^https?:\/\//i.test(s.trim());

/**
 * Files picked this session in a browser, by name, for each workbook (a browser can't open a file
 * again by its path; and a file of the same name that another workbook's query picked is not this one).
 */
const picked = new WeakMap<Workbook, Map<string, Uint8Array>>();
/** A picked file's place in the cache: for its query, by name (two queries may read different files of the same name). */
const pickKey = (queryId: number, name: string): string => `${queryId}|${name}`;
/** Keep the file picked for a query of a workbook (a browser reads it again from this, not from its path). */
export const rememberFile = (wb: Workbook, queryId: number, name: string, bytes: Uint8Array): void => { pickedIn(wb).set(pickKey(queryId, name), bytes); };
const pickedIn = (wb: Workbook): Map<string, Uint8Array> => {
  let m = picked.get(wb);
  if (!m) picked.set(wb, (m = new Map()));
  return m;
};

/** Whether a query's file is read by its path (in the desktop app, one with a folder), not picked again. */
const byPath = (file: string): boolean => desktop && (windowsPath(file) ? /[\\/]/ : /\//).test(file);

/** The address or path a source is read from, as it is read (a file made by hand may have anything there). */
const sourceAddress = (src: QuerySource): string => String((src.kind === 'web' ? src.url : src.kind === 'json' ? src.url || src.file : src.file) ?? '');
/**
 * What a source is on that must be asked about before it is read: its site, or the server or the drive of another computer.
 * Null for a file on this computer, or one a browser asks for.
 */
async function farPlace(src: QuerySource): Promise<string | null> {
  const at = sourceAddress(src);
  if (src.kind === 'web' || (src.kind === 'json' && !!src.url) || isUrl(at)) {
    // (the host that would be asked, whatever is before an "@" in the address; one that is no address is shown as it is)
    try { return new URL(at).host || shownPath(at.slice(0, 200)); } catch { return shownPath(at.slice(0, 200)); }
  }
  if (!byPath(at)) return null;
  return farFile(onlyWindowsServer(at));
}
/** The server, the drive or the mounted folder of another computer that a file is on; null for a file on this one. */
async function farFile(at: string): Promise<string | null> {
  if (!await onAnotherComputer(at)) return null;
  const host = shareHost(at), mount = hasDots(at) ? null : mountOf(at);
  // (a folder of this computer's drive may only link to a share: then the path itself)
  return shownPath(host !== null ? `\\\\${host}` : mount !== null && await onAnotherComputer(mount) ? mount : at);
}

/** The places the person said yes to, or read a source from themselves, while a workbook is open: those of its other sources came with its file. */
const allowed = new WeakMap<Workbook, Set<string>>();
const allowedIn = (wb: Workbook): Set<string> => {
  let m = allowed.get(wb);
  if (!m) allowed.set(wb, (m = new Set()));
  return m;
};
/** The addresses the person gave themselves, while a workbook is open: one that sends on to another site is followed, as when it was first read. */
const typed = new WeakMap<Workbook, Set<string>>();
const allowSource = (wb: Workbook, src: QuerySource): void => { typed.set(wb, (typed.get(wb) ?? new Set()).add(sourceAddress(src))); void farPlace(src).then((p) => { if (p !== null) allowedIn(wb).add(p); }); };
/** The question a workbook has open now, and the places it names: another refresh meanwhile takes its answer. */
const asking = new WeakMap<Workbook, { places: Set<string>; answer: Promise<boolean> }>();
/** The most places one question names: each is shown, so none is said yes to unseen. */
const MOST_PLACES = 10;

/**
 * Which of these sources may not be read (by their places in the list). One on the web or on another computer that came with the
 * workbook's file is read only once the person says so, once for each place until the workbook is closed: reading it tells
 * that computer who asks.
 */
const refusedSources = async (wb: Workbook, sources: readonly QuerySource[]): Promise<Set<number>> => refusedPlaces(wb, await Promise.all(sources.map(farPlace)));
/** The places refused while all the queries of a workbook are read: no other one of them asks about the same place again. */
const refusedNow = new WeakMap<Workbook, Set<string>>();
async function refusedPlaces(wb: Workbook, at: readonly (string | null)[]): Promise<Set<number>> {
  const ok = allowedIn(wb);
  const no = refusedNow.get(wb) ?? new Set<string>();
  const left = (): string[] => [...new Set(at.filter((p): p is string => p !== null && !ok.has(p) && !no.has(p)))].sort();
  const open = asking.get(wb);
  let yes = !open || await open.answer || left().some((p) => !open.places.has(p));
  while (yes && left().length) {   // bounded: each yes takes places off the list, and a no ends it
    const names = left().slice(0, MOST_PLACES), more = left().length - names.length;
    const answer = (async () => askOpen('Connect to These Sources?', `This workbook's queries read data from:\n\n${names.join('\n')}\n\nReading it connects to ${names.length > 1 ? 'these sites or computers' : 'this site or computer'}, which may sign in with your account. Only connect if you trust where the workbook came from.${more ? ` (You are asked about ${more} more next.)` : ''}`, 'Connect'))();
    asking.set(wb, { places: new Set(names), answer });
    try { yes = await answer; } finally { asking.delete(wb); }
    if (yes) for (const p of names) ok.add(p);
  }
  for (const p of left()) no.add(p);
  return new Set(at.flatMap((p, i) => (p !== null && no.has(p) ? [i] : [])));
}
const NOT_CONNECTED = 'The source was not read because you chose not to connect to it.';
class NotConnected extends Error { constructor() { super(NOT_CONNECTED); } }
/** What the desktop app's answer begins with for an address that sends on to another site (src-tauri/src/web.rs); the address follows. */
const SENT_ON = 'sent-on:';

/**
 * A web address read (in the desktop app, by the app; in a browser, where the site allows it).
 * A message names only the site, never the whole address: its query can hold a key. `wb`: the workbook
 * whose query names the address: where the site sends on to another one, that one is asked about first too,
 * unless the person gave the address themselves.
 */
export async function fetchWebSource(url: string, wb?: Workbook): Promise<Uint8Array> {
  const asks = wb && !typed.get(wb)?.has(url) ? wb : undefined;
  if (desktop) {
    for (let at = url, hops = 0; ; hops++) { // bounded: stops at ten hops, below
      try {
        return new Uint8Array(await invoke<ArrayBuffer>('web_get', { url: at, ...(asks ? { stay: true } : {}) }));
      } catch (e) {
        if (!asks || !String(e).startsWith(SENT_ON)) throw new Error(String(e));
        at = String(e).slice(SENT_ON.length);
        if (!isUrl(at)) throw new Error(`${webHost(url) || 'The address'} sends on to an address that isn't on the web.`);
        if (hops >= 10) throw new Error(`${webHost(url) || 'The address'} sends on from one address to another without end.`);
        if ((await refusedSources(asks, [{ kind: 'web', url: at, table: 0 }])).size) throw new Error(`${webHost(url) || 'The address'} sends on to ${webHost(at) || 'another site'}, which was not read because you chose not to connect to it.`);
      }
    }
  }
  let res: Response;
  try {
    res = await fetch(url, asks ? { redirect: 'manual' } : undefined);
    if (res.type === 'opaqueredirect') {
      // (a browser doesn't tell where to)
      if ((await refusedPlaces(asks!, [`another address that ${new URL(url).host} sends on to`])).size) throw new NotConnected();
      res = await fetch(url);
    }
  } catch (e) {
    if (e instanceof NotConnected) throw e;
    throw new Error(`Could not read ${webHost(url) || 'the address'}. In a browser only sites that allow it can be read; the desktop app can read any page.`);
  }
  if (!res.ok) throw new Error(answeredWithError(url, res.status));
  return new Uint8Array(await res.arrayBuffer());
}

/** A source file read again: by its path (desktop), from this session's copy, or asked for. */
async function readFile(file: string, types: FileType[], wb: Workbook, queryId: number): Promise<Uint8Array> {
  if (isUrl(file)) return fetchWebSource(file, wb);
  if (byPath(file)) {
    try {
      return await readPath(file);
    } catch {
      throw said`Could not read ${file}: has it been moved or renamed? Change Source in the Query Editor points the query at it again.`;
    }
  }
  const name = baseName(file);
  const have = pickedIn(wb).get(pickKey(queryId, name));
  if (have) return have;
  const ok = await ask('Find the File', [], { ok: 'Choose…', note: `This query reads ${name}. A browser can't reopen files automatically: choose the file again.` });
  if (!ok) throw said`${name} wasn't chosen.`;
  const got = await openBytesDialog('Data files', types);
  if (!got) throw said`${name} wasn't chosen.`;
  pickedIn(wb).set(pickKey(queryId, name), got.bytes);
  return got.bytes;
}

/**
 * A workbook from its bytes. Its formulas and structures are worked out by the chemistry engine of
 * the workbook asking (`owner`), waiting for its answers, so a structure comes as its SMILES and a
 * property worked out from one (=MW(A2)) as its value; one still not worked out comes blank.
 */
async function readBook(bytes: Uint8Array, name: string, owner: Workbook, item?: string): Promise<Workbook> {
  const ext = name.replace(/^.*\./, '').toLowerCase();
  const book = ext === 'ods' || isOds(bytes) ? readOds(bytes).book
    : ext === 'xls' || isXls(bytes) ? readXls(bytes).book : (await readXlsx(bytes)).book;
  // (without the item read, as for the Navigator's list, nothing is worked out: that waits for every structure of the file)
  const chem = item ? owner.chem : undefined;
  if (!chem) return book;
  // only the sheets the item's values can come from: the structures of the others would be worked out for nothing
  const keep = sheetsRead(book, item!);
  if (keep && keep.length < book.sheets.length) {
    // (the Query Editor still lists every table and sheet of the file)
    everyItem.set(book, bookItems(book));
    book.build(() => book.setSheets(keep));
    book.active = 0;
  }
  book.chem = chem;
  book.recalc();
  // (a property of a structure worked out from another can ask the engine again once the first
  // answers come: a few rounds, as far as the engine has answers)
  for (let pass = 0; pass < 8 && chem.settled && chem.busy !== false; pass++) {
    await chem.settled();
    book.recalc();
  }
  return book;
}

/**
 * The sheets whose cells the values of a workbook's table or sheet (`item`, as bookItems gives it)
 * can come from: its own and those its formulas point at, and theirs, in the workbook's order.
 * Null when the formulas can't tell (INDIRECT, a defined name or a table's name, a PivotTable, a
 * formula that can't be read), and every sheet may be needed.
 */
export function sheetsRead(book: Workbook, item: string): Sheet[] | null {
  const [kind, ...rest] = item.split(':');
  const name = rest.join(':').toLowerCase();
  const start = kind === 'table' ? book.sheets.find((s) => s.tables.some((t) => t.name.toLowerCase() === name)) : book.sheets.find((s) => s.name.toLowerCase() === name);
  if (!start) return null;
  const named = new Set([...book.names.map((n) => n.name.toUpperCase()), ...book.sheets.flatMap((s) => s.tables.map((t) => t.name.toUpperCase()))]);
  const byName = new Map(book.sheets.map((s) => [s.name.toLowerCase(), s] as const));
  const need = new Set<Sheet>([start]);
  const todo = [start];
  while (todo.length) {
    const s = todo.pop()!;
    if (s.pivots.length) return null;
    const texts = [...[...s.cells.values()].flatMap((c) => (c.input?.startsWith('=') ? [c.input] : [])), ...[...s.colDefs.values()].map((d) => d.formula)];
    for (const text of texts) {
      let tokens;
      try { tokens = tokenize(text.slice(1)); } catch { return null; }
      for (const t of tokens) {
        if (t.t === 'fn' && (t.v.toUpperCase() === 'INDIRECT' || named.has(nameParts(t.v).name.toUpperCase()))) return null;
        if (t.t === 'name' && named.has(nameParts(t.v).name.toUpperCase())) return null;
        if (t.t !== 'ref' || t.v.sheet === undefined) continue;
        const o = byName.get(t.v.sheet.toLowerCase());
        // (a 3-D reference, Jan:Mar!B1: every sheet of it; one with an end that isn't there can't be told)
        const spanned = o ? [o] : book.sheetsSpanned(t.v.sheet);
        if (!spanned.length && t.v.sheet.includes(':') && !t.v.sheet.includes('[')) return null;
        for (const x of spanned) if (!need.has(x)) { need.add(x); todo.push(x); }
      }
    }
  }
  return book.sheets.filter((s) => need.has(s));
}

/** The tables and sheets of a source workbook as it was in its file, for one read with only the sheets an item needs (readBook). */
const everyItem = new WeakMap<Workbook, { item: string; label: string }[]>();

/** The tables and sheets of a workbook that a query can read: "table:Name" and "sheet:Name". */
function bookItems(wb: Workbook): { item: string; label: string }[] {
  return [
    ...wb.sheets.flatMap((s) => s.tables.map((t) => ({ item: `table:${t.name}`, label: `Table ${t.name} (${s.name})` }))),
    ...wb.sheets.filter((s) => !s.dashboard).map((s) => ({ item: `sheet:${s.name}`, label: `Sheet ${s.name}` })),
  ];
}

/** A workbook's table or sheet as a table of values (a sheet's first row not yet taken as headers). */
export function bookTable(wb: Workbook, item: string, maxRows?: number, maxCols?: number): { table: QTable; headed: boolean } {
  const [kind, ...rest] = item.split(':');
  const name = rest.join(':');
  const values = (s: Sheet, r1: number, c1: number, r2: number, c2: number): Value[][] => {
    // (a cell far away makes the block of the cells in use far larger than what they hold)
    if ((r2 - r1 + 1) * (c2 - c1 + 1) > MAX_BLOCK) throw new Error(`${s.name} has cells in use as far as ${cellName(r2, c2)}, too many to read. ${kind === 'table' ? `Make the table ${name} smaller, or load part of it as a table of its own.` : 'Delete the cells far from the data, or load a table of the workbook instead.'}`);
    const rows: Value[][] = [];
    for (let r = r1; r <= r2; r++) {
      const line: Value[] = [];
      for (let c = c1; c <= c2; c++) {
        const v = s.value(r, c);
        line.push(isError(v) && v.code === '#BUSY!' ? null : v);
      }
      rows.push(line);
    }
    return rows;
  };
  if (kind === 'table') {
    for (const s of wb.sheets) {
      const t = s.tables.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!t) continue;
      const R = t.range;
      // (a table can have no header row, and be only its totals row)
      const from = t.header ? R.r1 + 1 : R.r1;
      const endR = t.totals ? R.r2 - 1 : R.r2;
      const r2 = maxRows !== undefined ? Math.min(endR, from + maxRows - 1) : endR;
      const c2 = maxCols !== undefined ? Math.min(R.c2, R.c1 + maxCols - 1) : R.c2;
      const rows = values(s, from, R.c1, r2, c2);
      const named = t.header ? values(s, R.r1, R.c1, R.r1, c2)[0] : [];
      const heads = Array.from({ length: c2 - R.c1 + 1 }, (_, i) => (named[i] ?? null) === null ? t.header ? `Column${i + 1}` : t.columns?.[i]?.name || `Column${i + 1}` : String(named[i]));
      return { table: { cols: heads, types: heads.map(() => 'any'), rows }, headed: true };
    }
    throw said`The workbook has no table called ${name}.`;
  }
  const s = wb.sheetNamed(name);
  if (!s) throw said`The workbook has no sheet called ${name}.`;
  if (s.lastRow < 0) return { table: rawTable([]), headed: false };
  const lastR = Math.max(s.lastRow, s.lastDataRow);
  const r2 = maxRows !== undefined ? Math.min(lastR, maxRows - 1) : lastR;
  const c2 = maxCols !== undefined ? Math.min(s.lastCol, maxCols - 1) : s.lastCol;
  return { table: rawTable(values(s, 0, 0, r2, c2)), headed: false };
}

/** What a source gave when read, so its settings can change without reading it again. */
interface Fetched { bytes: Uint8Array; book?: Workbook }

/** The source read and turned into a table (throws a message to show when it can't be). */
function sourceTable(src: QuerySource, got: Fetched): { table: QTable; headed: boolean } {
  switch (src.kind) {
    case 'text': return { table: textTable(decodeCsvText(got.bytes, src.encoding), src.delimiter), headed: false };
    case 'json': {
      const text = decodeText(got.bytes);
      try {
        return { table: jsonTable(text, src.path ?? ''), headed: true };
      } catch (e) {
        throw new Error(e instanceof SyntaxError ? 'The file isn\'t JSON that can be read.' : (e as Error).message);
      }
    }
    case 'web': {
      const tables = htmlTables(decodeText(got.bytes));
      const t = tables[src.table];
      if (!t) throw new Error(tables.length ? `The page has ${tables.length} table${tables.length > 1 ? 's' : ''} now, not ${src.table + 1}.` : 'The page has no tables.');
      return { table: t.table, headed: true };
    }
    case 'workbook': return bookTable(got.book!, src.item);
  }
}

async function fetchSource(src: QuerySource, wb: Workbook, queryId: number): Promise<Fetched> {
  if ((await refusedSources(wb, [src])).size) throw new Error(NOT_CONNECTED);
  switch (src.kind) {
    case 'text': return { bytes: await readFile(src.file, TEXT_TYPES, wb, queryId) };
    case 'json': return { bytes: src.url ? await fetchWebSource(src.url, wb) : await readFile(src.file ?? '', JSON_TYPES, wb, queryId) };
    case 'web': return { bytes: await fetchWebSource(src.url, wb) };
    case 'workbook': {
      const bytes = await readFile(src.file, BOOK_TYPES, wb, queryId);
      return { bytes, book: await readBook(bytes, src.file, wb, src.item) };
    }
  }
}

/** A query's results now: the source read again and every step run. */
export async function runQuery(q: Query, wb: Workbook): Promise<QTable> {
  const got = sourceTable(q.source, await fetchSource(q.source, wb, q.id));
  const res = runSteps(got.table, q.steps);
  if ('error' in res) throw new Error(`Step ${res.step + 1} (${stepName(q.steps[res.step])}): ${res.error}`);
  return res.table;
}

const TYPE_BADGE: Record<ColType, string> = { any: 'ABC 123', text: 'ABC', number: '1.2', whole: '123', percent: '%', date: 'Date', datetime: 'Date/Time', logical: 'T/F' };

/** 1 row, 2 rows. */
const rowCount = (n: number): string => `${n} row${n === 1 ? '' : 's'}`;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** A value as the preview shows it (dates as dates, errors as Error). */
function shown(v: Value, type: ColType): string {
  if (v === null) return '';
  if (isError(v)) return 'Error';
  if (type === 'date' && typeof v === 'number') return formatValue(v, DATE_FORMAT).text;
  if (type === 'datetime' && typeof v === 'number') return formatValue(v, DATETIME_FORMAT).text;
  if (type === 'percent' && typeof v === 'number') return formatValue(v, '0.00%').text;
  return formatValue(v, undefined).text;
}

export class SheetQueries {
  private paneWin: ToolWindow | null = null;

  constructor(private host: QueryUiHost) {}

  private get wb(): Workbook {
    return this.host.view.wb!;
  }

  // ---------------------------------------------------------------- Get Data

  getDataMenu(x: number, y: number): void {
    popupMenu(x, y, [
      ['From Text/CSV…', () => void this.fromText()],
      ['From JSON…', () => void this.fromJson()],
      ['From Web…', () => void this.fromWeb()],
      ['From Workbook…', () => void this.fromWorkbook()],
      null,
      ['Queries & Connections', () => this.queriesPane()],
    ]);
  }

  async fromText(): Promise<void> {
    const wb = this.wb;
    const got = await openBytesDialog('Text and CSV files', TEXT_TYPES);
    if (!got) return;
    const file = got.ref.kind === 'path' ? got.ref.path : got.name;
    const ext = got.name.replace(/^.*\./, '').toLowerCase();
    this.start({ kind: 'text', file, delimiter: ext === 'tsv' ? '\t' : 'auto' }, { bytes: got.bytes }, got.name, wb);
  }

  async fromJson(): Promise<void> {
    const wb = this.wb;
    const got = await openBytesDialog('JSON files', JSON_TYPES);
    if (!got) return;
    let path = '';
    try {
      path = jsonPaths(JSON.parse(decodeText(got.bytes)))[0] ?? '';
    } catch {
      this.host.flash(`${got.name} isn't JSON that can be read.`, 6000);
      return;
    }
    this.start({ kind: 'json', file: got.ref.kind === 'path' ? got.ref.path : got.name, path }, { bytes: got.bytes }, got.name, wb);
  }

  async fromWeb(): Promise<void> {
    const wb = this.wb;
    const ans = await ask('From Web', [{ name: 'url', label: 'URL', value: 'https://', placeholder: 'https://example.org/data' }], {
      ok: 'Connect', note: 'A web page\'s tables, or a CSV or JSON file on the web. Only the address is sent; the page is read as it is now each time the query refreshes.',
    });
    const url = ans?.url.trim();
    if (!url || url === 'https://') return;
    if (!isUrl(url)) { this.host.flash('Give an address starting with http:// or https://.', 5000); return; }
    this.host.flash(`Reading ${webHost(url) || 'the page'}…`, 30000);
    let bytes: Uint8Array;
    try {
      bytes = await fetchWebSource(url);
    } catch (e) {
      this.host.flash((e as Error).message, 9000);
      return;
    }
    this.host.flash('', 1);
    const text = decodeText(bytes).trimStart();
      const name = trimEndChars(shownUrl(url), '/').replace(/^.*[/…]/, '') || 'Web';
    if (text.startsWith('{') || text.startsWith('[')) {
      try {
        const path = jsonPaths(JSON.parse(text))[0] ?? '';
        this.start({ kind: 'json', url, path }, { bytes }, name, wb);
        return;
      } catch { /* not JSON after all */ }
    }
    if (!text.startsWith('<')) {
      // a CSV or text file
      this.start({ kind: 'text', file: url, delimiter: 'auto' }, { bytes }, name, wb);
      return;
    }
    const tables = htmlTables(text);
    if (!tables.length) { this.host.flash('The page has no tables to read.', 6000); return; }
    const pick = tables.length === 1 ? 0 : await this.navigator('Navigator', tables.map((t, i) => ({ id: String(i), label: `${t.name} (${rowCount(t.table.rows.length)})`, table: () => t.table })));
    if (pick === null) return;
    const i = Number(pick);
    this.start({ kind: 'web', url, table: i }, { bytes }, tables[i].name.startsWith('Table ') ? name : tables[i].name, wb);
  }

  async fromWorkbook(): Promise<void> {
    const wb = this.wb;
    const got = await openBytesDialog('Workbooks', BOOK_TYPES);
    if (!got) return;
    let book: Workbook;
    try {
      book = await readBook(got.bytes, got.name, wb);
    } catch (e) {
      this.host.flash(`${got.name} could not be read: ${(e as Error).message}`, 8000);
      return;
    }
    const items = bookItems(book);
    if (!items.length) { this.host.flash('The workbook has nothing to read.', 5000); return; }
    const pick = await this.navigator(`Navigator: ${got.name}`, items.map((x) => ({ id: x.item, label: x.label, table: () => bookTable(book, x.item, 20, 100).table })));
    if (pick === null) return;
    const label = pick.replace(/^[a-z]+:/, '');
    // (the item picked, with its structures and the properties worked out from them)
    if (wb.chem) {
      try { book = await readBook(got.bytes, got.name, wb, pick); } catch (e) { this.host.flash(`${got.name} could not be read: ${(e as Error).message}`, 8000); return; }
    }
    this.start({ kind: 'workbook', file: got.ref.kind === 'path' ? got.ref.path : got.name, item: pick }, { bytes: got.bytes, book }, label, wb);
  }

  /** Excel's Navigator: pick one of several tables, each previewed. Null when cancelled. */
  private navigator(title: string, items: { id: string; label: string; table: () => QTable }[]): Promise<string | null> {
    return new Promise((resolve) => {
      const w = new ToolWindow(title, 'query-nav');
      let done = false;
      const list = el('div', 'qn-list');
      const preview = el('div', 'qn-preview');
      const cache = new Map<string, QTable>();
      let chosen = items[0].id;
      const show = (id: string) => {
        chosen = id;
        for (const b of list.querySelectorAll('button')) b.classList.toggle('on', b.dataset.id === id);
        let t = cache.get(id);
        if (!t) { t = items.find((x) => x.id === id)!.table(); cache.set(id, t); }
        preview.replaceChildren(this.grid(t, 20));
      };
      for (const it of items) {
        const b = el('button', undefined, it.label);
        b.type = 'button';
        b.dataset.id = it.id;
        b.addEventListener('click', () => show(it.id));
        b.addEventListener('dblclick', () => { done = true; w.close(); resolve(it.id); });
        list.append(b);
      }
      const box = el('div', 'qn-box');
      box.append(list, preview);
      w.body.append(box);
      w.onClose = () => { if (!done) resolve(null); };
      w.actions('Transform Data', () => { done = true; resolve(chosen); });
      show(chosen);
      w.show();
    });
  }

  /** A new query on a source just read: its first steps (headers, types), then the editor. It is for `wb`, the workbook showing when Get Data was chosen. */
  private start(source: QuerySource, got: Fetched, name: string, wb: Workbook): void {
    // (the file or page took time to read: with another workbook showing now, the query is not made in that one)
    if (this.wb !== wb) { this.host.flash(`The query was not made: ${whyAway(this.host, wb)}.`, 6000); return; }
    let raw: { table: QTable; headed: boolean };
    try {
      raw = sourceTable(source, got);
    } catch (e) {
      this.host.flash((e as Error).message, 8000);
      return;
    }
    const q: Query = { id: newQueryId(), name: newQueryName(name, this.wb.queries.map((x) => x.name)), source, steps: firstSteps(raw.table, raw.headed), table: null };
    this.editor(q, got, true);
  }

  // ---------------------------------------------------------------- the Query Editor

  /** The Query Editor on a query (`fresh`: not yet in the workbook). */
  editor(query: Query, got: Fetched | null, fresh: boolean): void {
    const wb = this.wb;
    let q: Query = { ...query, steps: query.steps.slice() };
    let fetched = got;
    // (a source just picked or typed in: the person's own)
    if (got) allowSource(this.wb, query.source);
    /** How many files Change Source was given: only the last one is shown, however long an earlier one takes to read. */
    let given = 0;
    /** How many times Change Source was used: a file chosen earlier but read later is not shown. */
    let picks = 0;
    // browser session bytes are staged and committed only when Close & Load succeeds, so Cancel leaves the previous source untouched
    let stagedFile: { name: string; bytes: Uint8Array } | null = fresh && 'file' in q.source && q.source.file && got?.bytes && !isUrl(q.source.file)
      ? { name: baseName(q.source.file), bytes: got.bytes } : null;
    let raw: QTable | null = null;
    /** Whether the data read has its headings already (a table's, a page's), or its first row may hold them. */
    let headed = false;
    let problem: string | null = null;
    /** The step shown: the result after it (the last, unless one is picked). */
    let at = q.steps.length - 1;
    let sel: string[] = [];
    const w = new ToolWindow(`Query Editor: ${q.name}`, 'query-editor');
    w.bind(() => this.wb, this.wb);
    const top = el('div', 'qe-top');
    const name = el('input');
    name.value = q.name;
    name.setAttribute('aria-label', 'Query name');
    const nameRow = el('label', 'qe-name');
    nameRow.append(el('span', undefined, 'Name'), name);
    const srcLine = el('span', 'qe-source muted');
    const settings = el('span', 'qe-settings');
    top.append(nameRow, srcLine, settings);
    const tools = el('div', 'qe-tools');
    const main = el('div', 'qe-main');
    const gridBox = el('div', 'qe-grid');
    const side = el('div', 'qe-steps');
    main.append(gridBox, side);
    const status = el('p', 'qe-status muted');
    w.body.append(top, tools, main, status);

    // the steps run over the whole source, so their result is kept until the source, the steps or the step shown change
    let ran: { raw: QTable; key: string; value: { table: QTable; error?: string; step?: number } } | null = null;
    const current = (): { table: QTable; error?: string; step?: number } => {
      if (!raw) return { table: rawTable([]), error: problem ?? 'Reading…' };
      const key = `${at}|${JSON.stringify(q.steps)}`;
      if (ran && ran.raw === raw && ran.key === key) return ran.value;
      const res = runSteps(raw, q.steps, at + 1);
      const value = 'error' in res ? { table: res.table, error: res.error, step: res.step } : { table: res.table };
      ran = { raw, key, value };
      return value;
    };

    const reparse = () => {
      if (!fetched) return;
      try {
        ({ table: raw, headed } = sourceTable(q.source, fetched));
        problem = null;
      } catch (e) {
        raw = null;
        problem = (e as Error).message;
      }
    };

    // The first steps (headers, types) made for the data as last read: while they are still those
    // alone, they are made again when another part of the file is read, as its headers and types
    // are other ones.
    let first: string | null = null;
    const untouched = (): boolean => {
      if (raw) first = JSON.stringify(firstSteps(raw, headed));
      return first !== null && JSON.stringify(q.steps) === first;
    };
    /** The source read again after its settings changed, and its first steps with it if they were `auto`. */
    const reparseWith = (auto: boolean) => {
      reparse();
      if (auto && raw) { q.steps = firstSteps(raw, headed); at = q.steps.length - 1; }
      render();
    };

    const addStep = (s: QueryStep) => {
      q.steps.splice(at + 1, 0, s);
      at++;
      render();
    };

    const need = (n = 1): string[] | null => {
      if (sel.length >= n) return sel;
      this.host.flash(n > 1 ? 'Click the headers of the columns first (Ctrl or Shift for more).' : 'Click a column\'s header first.', 4000);
      return null;
    };

    const tool = (label: string, title: string, fn: () => void | Promise<void>) => {
      const b = el('button', undefined, label);
      b.type = 'button';
      b.title = title;
      b.addEventListener('click', () => void fn());
      tools.append(b);
      return b;
    };
    const t = () => current().table;
    tool('Use First Row as Headers', 'Promote Headers: the first row names the columns', () => addStep({ op: 'promoteHeaders' }));
    tool('Remove Columns', 'Remove the columns selected', () => { const c = need(); if (c) { addStep({ op: 'removeColumns', cols: c.slice() }); sel = []; render(); } });
    tool('Keep Only', 'Remove Other Columns: keep only the columns selected, in the order selected', () => { const c = need(); if (c) addStep({ op: 'keepColumns', cols: c.slice() }); });
    tool('Rename…', 'Rename the selected column', async () => {
      const c = need(); if (!c) return;
      const a = await ask('Rename Column', [{ name: 'to', label: 'New name', value: c[0] }]);
      if (a?.to.trim() && a.to.trim() !== c[0]) { addStep({ op: 'rename', from: c[0], to: a.to.trim() }); sel = [a.to.trim()]; render(); }
    });
    tool('Data Type ▾', 'Change Type: what the columns selected hold (text, numbers, dates…)', () => {
      const c = need(); if (!c) return;
      const b = tools.querySelector<HTMLElement>('[data-qe=type]')!.getBoundingClientRect();
      popupMenu(b.left, b.bottom + 2, (Object.keys(TYPE_NAMES) as ColType[]).map((k) => [TYPE_NAMES[k], () => addStep({ op: 'changeType', types: Object.fromEntries(c.map((x) => [x, k])) })] as [string, () => void]));
    }).dataset.qe = 'type';
    tool('Filter…', 'Filter Rows: keep the rows whose value in the column selected passes a test', async () => {
      const c = need(); if (!c) return;
      const a = await ask(`Filter Rows: ${c[0]}`, [
        { name: 'test', label: 'Keep rows where the value', value: 'equals', options: (Object.keys(FILTER_NAMES) as FilterTest[]).map((k) => ({ value: k, label: FILTER_NAMES[k] })) },
        { name: 'value', label: 'Value', value: '' },
      ]);
      if (a) addStep({ op: 'filter', col: c[0], test: a.test as FilterTest, value: a.value });
    });
    tool('Split Column…', 'Split Column by Delimiter: the column selected into several at a character', async () => {
      const c = need(); if (!c) return;
      const a = await ask(`Split Column: ${c[0]}`, [
        { name: 'by', label: 'Delimiter', value: ',', help: 'Type \\t for a tab.' },
        { name: 'mode', label: 'Split at', value: 'each', options: [{ value: 'each', label: 'Each occurrence of the delimiter' }, { value: 'left', label: 'Left-most delimiter' }, { value: 'right', label: 'Right-most delimiter' }] },
      ]);
      if (!a || !a.by) return;
      const by = a.by.replace(/\\t/g, '\t');
      const mode = a.mode as 'each' | 'left' | 'right';
      addStep({ op: 'split', col: c[0], by, mode, ...(mode === 'each' ? { n: splitCount(t(), c[0], by) } : {}) });
    });
    tool('Replace Values…', 'Replace text (or a whole value) in the column selected', async () => {
      const c = need(); if (!c) return;
      const a = await ask(`Replace Values: ${c[0]}`, [{ name: 'find', label: 'Value To Find', value: '' }, { name: 'with', label: 'Replace With', value: '' }]);
      if (a) addStep({ op: 'replace', col: c[0], find: a.find, with: a.with });
    });
    tool('Trim', 'Remove leading, trailing, and extra internal spaces from text in the selected columns', () => { const c = need(); if (c) addStep({ op: 'trim', cols: c.slice() }); });
    tool('Sort ↑', 'Sort the rows by the column selected, smallest first', () => { const c = need(); if (c) addStep({ op: 'sort', col: c[0] }); });
    tool('Sort ↓', 'Sort the rows by the column selected, largest first', () => { const c = need(); if (c) addStep({ op: 'sort', col: c[0], desc: true }); });
    tool('Remove Duplicates', 'Rows that repeat an earlier row in the columns selected (or in every column, when none are selected)', () => addStep({ op: 'removeDuplicates', cols: sel.slice() }));
    tool('Remove Blank Rows', 'Remove empty rows', () => addStep({ op: 'removeBlankRows' }));
    tool('Remove Top Rows…', 'Remove a number of rows at the top', async () => {
      const a = await ask('Remove Top Rows', [{ name: 'n', label: 'Number of rows', value: '1', type: 'number' }]);
      const n = Math.floor(Number(a?.n));
      if (n > 0) addStep({ op: 'removeTopRows', n });
    });
    tool('Unpivot Columns', 'The columns selected become rows: one for each value, with the column\'s name beside it (Attribute, Value)', () => {
      const c = need(); if (c) { addStep({ op: 'unpivot', cols: c.slice(), attr: 'Attribute', value: 'Value' }); sel = []; render(); }
    });
    tool('Unpivot Other Columns', 'Every column but those selected becomes rows (Attribute, Value)', () => {
      const c = need(); if (c) { addStep({ op: 'unpivot', cols: c.slice(), other: true, attr: 'Attribute', value: 'Value' }); sel = []; render(); }
    });

    const renderSettings = () => {
      srcLine.textContent = sourceText(q.source);
      settings.replaceChildren();
      const src = q.source;
      const select = (label: string, options: [string, string][], value: string, on: (v: string) => void, gone = value) => {
        const s = el('select');
        for (const [v, l] of options) s.add(new Option(l, v, false, v === value));
        // what the query reads isn't in this file: said, and not mistaken for the first of what is
        // (choosing one already shown as chosen would change nothing)
        let missing: HTMLOptionElement | null = null;
        if (!options.some(([v]) => v === value)) {
          missing = new Option(problem ? `${gone} (not found)` : gone, value);
          s.add(missing, 0);
          missing.selected = true;
          missing.disabled = !!problem;
        }
        s.setAttribute('aria-label', label);
        s.addEventListener('change', () => { missing?.remove(); on(s.value); });
        const lab = el('label');
        lab.append(el('span', undefined, label), s);
        settings.append(lab);
      };
      if (src.kind === 'text') {
        const opts = DELIMITERS.slice();
        if (!opts.some(([v]) => v === src.delimiter)) opts.push([src.delimiter, `"${src.delimiter}"`]);
        const reread = (source: QuerySource) => { const auto = untouched(); q.source = source; reparseWith(auto); };
        // (Excel's File Origin shows the code page it takes the file to be in until one is chosen)
        // (each from the source as it is now, not as it was when these lists were drawn: reread does
        // not draw them again, so the other list's choice since then is kept)
        const now = () => (q.source.kind === 'text' ? q.source : src);
        select('File Origin', FILE_ORIGINS, src.encoding ?? (fetched ? detectFileOrigin(fetched.bytes) : 'utf-8'), (v) => reread({ ...now(), encoding: v }));
        select('Delimiter', opts, src.delimiter, (v) => reread({ ...now(), delimiter: v }));
      } else if (src.kind === 'json' && fetched) {
        let paths: string[] = [];
        try { paths = jsonPaths(JSON.parse(decodeText(fetched.bytes))); } catch { /* shown as the problem */ }
        const path = src.path ?? '';
        if (paths.length > 1 || (problem && paths.length)) select('Records', paths.map((p) => [p, p || '(top level)']), path, (v) => { const auto = untouched(); q.source = { ...src, path: v }; reparseWith(auto); }, path || '(top level)');
      } else if (src.kind === 'web' && fetched) {
        const tables = htmlTables(decodeText(fetched.bytes));
        if (tables.length > 1 || (tables.length && !tables[src.table])) select('Table', tables.map((x, i) => [String(i), `${x.name} (${rowCount(x.table.rows.length)})`]), String(src.table), (v) => { const auto = untouched(); q.source = { ...src, table: Number(v) }; reparseWith(auto); }, `Table ${src.table + 1}`);
      } else if (src.kind === 'workbook' && fetched?.book) {
        const items = everyItem.get(fetched.book) ?? bookItems(fetched.book);
        // (found whatever its capitals, as it is read)
        const item = items.find((x) => x.item.toLowerCase() === src.item.toLowerCase())?.item ?? src.item;
        select('Item', items.map((x) => [x.item, x.label]), item, (v) => {
          const auto = untouched();
          q.source = { ...src, item: v };
          // (read again for the item now chosen: the book read holds only the sheets the last one needed)
          // (the file as read by now, not as it was when this list was drawn: an item chosen since put its own reading there)
          const was = fetched;
          if (!wb.chem || !was) { reparseWith(auto); return; }
          // the item before goes at once, so its rows can't be loaded under this one's name
          raw = null;
          problem = 'The item is still being read. Try again in a moment.';
          render();
          const mine = () => fetched === was && q.source.kind === 'workbook' && q.source.item === v;
          void readBook(was.bytes, src.file, wb, v).then((book) => {
            if (!mine()) return;
            fetched = { bytes: was.bytes, book };
            reparseWith(auto && untouched());
          }, (e: Error) => { if (mine()) { problem = e.message; render(); } });
        }, src.item.replace(/^table:/, 'Table ').replace(/^sheet:/, 'Sheet '));
      }
      if (src.kind !== 'web' && !(src.kind === 'json' && src.url) && !(src.kind === 'text' && isUrl(src.file))) {
        const b = el('button', undefined, 'Change Source…');
        b.type = 'button';
        b.title = 'Read another file with the same steps (a file that has moved, or the next batch of results)';
        b.addEventListener('click', async () => {
          const types = src.kind === 'text' ? TEXT_TYPES : src.kind === 'json' ? JSON_TYPES : BOOK_TYPES;
          const turn = ++picks;
          const g = await openBytesDialog('Data files', types);
          if (!g || turn < given) return;
          given = turn;
          const file = g.ref.kind === 'path' ? g.ref.path : g.name;
          // a workbook is read before anything is changed: one that can't be read leaves the editor as it was
          let book: Workbook | undefined;
          if (src.kind === 'workbook') {
            // (read again when another item was chosen meanwhile: only the sheets the item needs are kept)
            const item = () => (q.source.kind === 'workbook' ? q.source.item : undefined);
            try {
              // bounded: once more for each item the person chooses while the file is read
              for (let read: string | undefined, first = true; first || (turn === given && item() !== read); first = false) book = await readBook(g.bytes, g.name, wb, (read = item()));
            } catch (e) { if (turn === given) this.host.flash((e as Error).message, 6000); return; }
            if (turn !== given) return;
          }
          stagedFile = { name: baseName(file), bytes: g.bytes };
          fetched = book ? { bytes: g.bytes, book } : { bytes: g.bytes };
          // (the settings as they are now, not as they were when this button was drawn)
          // (steps nobody changed are made again for the new file: its columns may have other names)
          const auto = untouched();
          q.source = { ...q.source, file } as QuerySource;
          allowSource(wb, q.source);
          reparseWith(auto);
          renderSettings();
        });
        settings.append(b);
      }
    };

    const render = () => {
      at = Math.min(at, q.steps.length - 1);
      const cur = current();
      // the steps
      side.replaceChildren(el('h3', undefined, 'Applied Steps'));
      const list = el('ol', 'qe-step-list');
      const srcItem = el('li', at === -1 ? 'on' : '');
      const srcBtn = el('button', 'qe-step', 'Source');
      srcBtn.type = 'button';
      srcBtn.title = sourceText(q.source);
      srcBtn.addEventListener('click', () => { at = -1; render(); });
      srcItem.append(srcBtn);
      list.append(srcItem);
      q.steps.forEach((s, i) => {
        const li = el('li', `${i === at ? 'on' : ''}${cur.step === i ? ' bad' : ''}`.trim());
        const b = el('button', 'qe-step', stepName(s));
        b.type = 'button';
        b.title = stepName(s);
        b.addEventListener('click', () => { at = i; render(); });
        const x = el('button', 'qe-x', '×');
        x.type = 'button';
        x.title = 'Delete this step';
        x.setAttribute('aria-label', `Delete ${stepName(s)}`);
        x.addEventListener('click', () => { q.steps.splice(i, 1); if (at >= i) at--; render(); });
        li.append(b, x);
        list.append(li);
      });
      side.append(list);
      // the data
      if (cur.error) {
        gridBox.replaceChildren(el('p', 'qe-error', cur.step !== undefined ? `${stepName(q.steps[cur.step])}: ${cur.error}` : cur.error));
        status.textContent = cur.step !== undefined ? 'Delete the step, or change the steps before it.' : '';
      } else {
        sel = sel.filter((c) => cur.table.cols.includes(c));
        gridBox.replaceChildren(this.grid(cur.table, 200, sel, (col, e) => {
          if (e.ctrlKey || e.metaKey) sel = sel.includes(col) ? sel.filter((c) => c !== col) : [...sel, col];
          else if (e.shiftKey && sel.length) {
            const cols = cur.table.cols;
            const a = cols.indexOf(sel[sel.length - 1]), b = cols.indexOf(col);
            sel = cols.slice(Math.min(a, b), Math.max(a, b) + 1);
          } else sel = sel.length === 1 && sel[0] === col ? [] : [col];
          render();
        }));
        const n = cur.table.rows.length;
        status.textContent = `${cur.table.cols.length} column${cur.table.cols.length === 1 ? '' : 's'}, ${n} row${n === 1 ? '' : 's'}${n > 200 ? ' (the first 200 shown)' : ''}.${at < q.steps.length - 1 ? ' Showing the data after the step selected: new steps go in after it.' : ''}`;
      }
    };

    const finish = async (where: 'default' | 'ask'): Promise<string | false | null> => {
      const away = w.guard?.();
      if (away) return away;
      const nm = name.value.trim();
      if (!nm) return 'Give the query a name.';
      if (this.wb.queries.some((x) => x.id !== q.id && x.name.toLowerCase() === nm.toLowerCase())) return `There is a query called ${nm} already.`;
      q.name = nm;
      if (!raw) return problem ?? 'The source hasn\'t been read.';
      const res = runSteps(raw, q.steps);
      if ('error' in res) return `Step ${res.step + 1} (${stepName(q.steps[res.step])}): ${res.error}`;
      const out = await this.load(q, res.table, fresh, where);
      if (out === null) {
        // a refresh still reading the source as it was (a file since replaced under the same name) gives way to these results
        this.beginRefresh(wb, q);
        if (stagedFile) rememberFile(wb, q.id, stagedFile.name, stagedFile.bytes);
      }
      return out;
    };
    w.actions('Close & Load', () => finish('default'), [['Close & Load To…', async () => { const p = await finish('ask'); if (typeof p === 'string') w.error(p); else if (p !== false) w.close(); }]]);

    reparse();
    renderSettings();
    render();
    w.show();
    name.blur();
    if (!fetched) {
      // an existing query: read its source again to show it
      // (a file chosen with Change Source meanwhile is the one to show: what comes of the old one, or why it can't be read, is let go)
      void fetchSource(q.source, this.wb, q.id).then((g) => { if (fetched) return; fetched = g; reparse(); renderSettings(); render(); }, (e: Error) => { if (fetched) return; problem = e.message; render(); });
    }
  }

  /** A table of values for the editor and the Navigator; `onHead` makes the headers pickable. */
  private grid(t: QTable, max: number, sel: string[] = [], onHead?: (col: string, e: MouseEvent) => void): HTMLElement {
    const box = el('div', 'qe-table-box');
    const table = el('table', 'qe-table');
    const head = el('tr');
    head.append(el('th', 'qe-rn', ''));
    t.cols.forEach((c, i) => {
      const th = el('th', sel.includes(c) ? 'on' : '');
      const badge = el('span', 'qe-type', TYPE_BADGE[t.types[i]]);
      badge.title = TYPE_NAMES[t.types[i]];
      th.append(badge, document.createTextNode(c));
      if (onHead) { th.tabIndex = 0; th.addEventListener('click', (e) => onHead(c, e)); th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onHead(c, e as unknown as MouseEvent); } }); }
      head.append(th);
    });
    const thead = el('thead');
    thead.append(head);
    const body = el('tbody');
    t.rows.slice(0, max).forEach((r, ri) => {
      const tr = el('tr');
      tr.append(el('td', 'qe-rn', String(ri + 1)));
      t.cols.forEach((c, i) => {
        const v = r[i] ?? null;
        const td = el('td', `${isError(v) ? 'err' : v === null ? 'null' : typeof v === 'number' ? 'num' : ''}${sel.includes(c) ? ' on' : ''}`.trim(), v === null ? 'null' : shown(v, t.types[i]));
        if (isError(v)) td.title = v.detail ?? v.code;
        tr.append(td);
      });
      body.append(tr);
    });
    table.append(thead, body);
    box.append(table);
    return box;
  }

  // ---------------------------------------------------------------- loading

  /**
   * Put a query's results in the workbook. A query already loaded writes over its table; a new
   * one goes on a new sheet (or, with 'ask', where Close & Load To… says, or nowhere).
   */
  private async load(q: Query, t: QTable, fresh: boolean, where: 'default' | 'ask'): Promise<string | false | null> {
    // (the questions below may be open while the person goes to another workbook: nothing is written into that one)
    const wb = this.wb;
    const moved = (): string => `${q.name} was not loaded: ${whyAway(this.host, wb)}.`;
    const v = this.host.view;
    const old = fresh ? null : wb.queries.find((x) => x.id === q.id) ?? null;
    // (a query taken out of the workbook while its editor was open, by Undo say, is put in again as a new one)
    const added = !old;
    let place = old ? queryTable(wb, old) : null;
    // a new query goes on a new sheet; one that was loaded only as a connection stays one
    let target: { kind: 'new' } | { kind: 'here'; sheet: Sheet; at: { row: number; col: number } } | { kind: 'none' } = place ? { kind: 'here', sheet: place.sheet, at: { row: place.table.range.r1, col: place.table.range.c1 } } : !fresh && !(old ?? q).table ? { kind: 'none' } : { kind: 'new' };
    if (where === 'ask') {
      const s = v.sheet!;
      const a = await ask('Import Data', [
        { name: 'where', label: 'Where do you want to put the data?', value: target.kind, options: [{ value: 'new', label: 'New worksheet' }, { value: 'here', label: 'Existing worksheet' }, { value: 'none', label: 'Only Create Connection' }] },
        { name: 'cell', label: 'Existing worksheet: top left cell', value: place ? `${place.sheet.name}!${cellName(place.table.range.r1, place.table.range.c1)}` : `${s.name}!${cellName(v.sel.active.r, v.sel.active.c)}` },
      ], { ok: 'Load', note: 'The data is loaded as a table that updates when you click Refresh.' });
      if (!a) return false;
      if (this.wb !== wb) return moved();
      if (a.where === 'none') target = { kind: 'none' };
      else if (a.where === 'new') target = { kind: 'new' };
      else {
        const text = a.cell.trim();
        const bang = text.lastIndexOf('!');
        const sheet = bang >= 0 ? wb.sheetNamed(text.slice(0, bang).replace(/^'(.*)'$/, '$1').replace(/''/g, "'")) : s;
        const refText = text.slice(bang + 1);
        const block = parseRange(refText);
        const ref = parseCellRef(refText) ?? (block ? { row: block.r1, col: block.c1 } : null);
        if (!sheet || !ref) return 'Give the cell the table starts at, such as Sheet1!A1.';
        target = { kind: 'here', sheet, at: ref };
        // moved somewhere else: the old table stays as it is, a range of values
        if (place && (place.sheet !== sheet || place.table.range.r1 !== ref.row || place.table.range.c1 !== ref.col)) place = null;
      }
    }
    // (typing still open goes in first: what the results would cover or remove is judged with it)
    v.commitEdit();
    if (target.kind === 'new') {
      const p = sizeProblem(resultRange({ row: 0, col: 0 }, t, 0, false));
      if (p) return p;
    } else if (target.kind === 'here') {
      // (looked at again after each question: a refresh, or rows put in, may have resized or moved the table
      // while it was open, and what was agreed to must still be what is written)
      // bounded: every turn past the first waits for the person's answer to a question about a table that changed
      for (let agreed = ''; ;) {
        const loaded = wb.queries.find((x) => x.id === q.id) ?? old ?? q;
        if (place) {
          place = queryTable(wb, loaded);
          if (place) target = { kind: 'here', sheet: place.sheet, at: { row: place.table.range.r1, col: place.table.range.c1 } };
        }
        const { sheet, at } = target;
        if (!wb.sheets.includes(sheet)) return `${q.name} was not loaded: the sheet it was going on was deleted.`;
        const own = place?.table ?? null;
        const R = resultRange(at, t, own ? addedColumns(sheet, own, t, loaded).length : 0, !!own?.totals);
        const p = loadProblem(sheet, R, own);
        if (p) return p;
        const cover = wouldCover(sheet, R, own, t, loaded) || wouldReplaceProperty(sheet, at, t, own, loaded);
        const trim = wouldTrimAdded(sheet, own, t, loaded);
        const asks = JSON.stringify([cover, trim, R, own?.range, contentsIn(sheet, R, own?.range), trim && own ? contentsIn(sheet, own.range) : '']);
        if ((!cover && !trim) || asks === agreed) break;
        const note = cover && trim
          ? `The results would overwrite existing cell data (${cellName(R.r1, R.c1)}:${cellName(R.r2, R.c2)}) and remove rows from columns added to this table by hand. Replace it?`
          : cover
            ? `The results would overwrite existing cell data (${cellName(R.r1, R.c1)}:${cellName(R.r2, R.c2)}). Replace it?`
            : 'The shorter results would remove data in columns added to this table by hand. Remove it?';
        const ok = await ask(cover ? 'Replace the cells?' : 'Remove extra rows?', [], { ok: cover ? 'Replace' : 'Remove', note });
        if (!ok) return false;
        if (this.wb !== wb) return moved();
        v.commitEdit();
        agreed = asks;
      }
    }
    const connectionOnly = target.kind === 'none';
    let errors = 0;
    let shownSheet: Sheet | null = null;
    wb.edit(added ? 'Get Data' : 'Edit Query', () => {
      let next: Query = { ...q, refreshed: new Date().toISOString() };
      if (target.kind === 'none') {
        // only a connection: a table it loaded before stays, a range of values
        next = { ...next, table: null };
      } else {
        let sheet: Sheet, at: { row: number; col: number }, own = null as ReturnType<typeof queryTable>;
        if (target.kind === 'new') {
          sheet = wb.addSheet(this.sheetName(q.name), wb.sheets.indexOf(v.sheet!) + 1);
          at = { row: 0, col: 0 };
        } else {
          sheet = target.sheet;
          at = target.at;
          own = place && place.sheet === sheet ? place : null;
        }
        // the columns it loaded before the edit tell the ones added by hand, which stay
        const was = added ? undefined : wb.queries.find((x) => x.id === q.id) ?? old;
        const got = writeResult(sheet, at, t, own?.table ?? null, { ...next, loaded: was?.loaded ?? next.loaded, formats: was?.formats ?? next.formats });
        if (!own) fitWidths(sheet, at, t);
        errors = got.errors;
        next = { ...next, table: got.table.name, loaded: got.cols, formats: got.formats };
        shownSheet = sheet;
      }
      wb.setQueries(!wb.queries.some((x) => x.id === q.id) ? [...wb.queries, next] : wb.queries.map((x) => (x.id === q.id ? next : x)));
    }, v.place());
    if (shownSheet) {
      const i = wb.sheets.indexOf(shownSheet);
      if (i >= 0 && wb.sheets[wb.active] !== shownSheet) v.goSheet(i);
    }
    v.refresh();
    // a connection only writes nothing to the workbook, so no rows were loaded
    this.host.flash(connectionOnly ? `${q.name} is a connection only.` : `${q.name}: ${rowCount(t.rows.length)} loaded${errors ? `, ${errors} error${errors > 1 ? 's' : ''} (left blank)` : ''}.`, errors ? 8000 : 3000);
    if (this.paneWin && ToolWindow.open === this.paneWin) this.queriesPane();
    return null;
  }

  /** A sheet name for a query's results: its name, made allowed and not yet used. */
  private sheetName(name: string): string {
    const b = trimChars(name.replace(/[\\/?*[\]:]/g, ' '), "'").trim().slice(0, 31) || 'Query';
    if (!this.wb.sheetNamed(b)) return b;
    for (let n = 2; ; n++) {
      const t = `${b.slice(0, 31 - String(n).length - 3)} (${n})`;
      if (!this.wb.sheetNamed(t)) return t;
    }
  }

  // ---------------------------------------------------------------- refreshing

  /** Each workbook's latest refresh of each query (by its number): an earlier one still reading gives way to it. */
  private readonly refreshing = new WeakMap<Workbook, Map<number, symbol>>();

  private beginRefresh(wb: Workbook, q: Query): symbol {
    const token = Symbol(q.name);
    let mine = this.refreshing.get(wb);
    if (!mine) this.refreshing.set(wb, (mine = new Map()));
    mine.set(q.id, token);
    return token;
  }

  /** Whether results read for `q` with `token` may still be written: no later refresh of it began, and its source and steps are the same. */
  private stillCurrent(wb: Workbook, q: Query, token: symbol): boolean {
    const cur = wb.queries.find((x) => x.id === q.id);
    return !!cur && this.refreshing.get(wb)?.get(q.id) === token && JSON.stringify([cur.source, cur.steps]) === JSON.stringify([q.source, q.steps]);
  }

  /**
   * What refreshing a query with its results `t` would do: a problem to report, or the writing
   * (to run inside an edit) and whether it would cover cells that have something in them. Null
   * when the query has gone. It is worked out for `wb`, the workbook the results were read for,
   * which may not be the one showing now.
   */
  private refreshPlan(wb: Workbook, q: Query, t: QTable, token: symbol): { problem: string } | { label: string; cover: boolean; trim: boolean; asks: string; write: () => string | null } | null {
    const cur = wb.queries.find((x) => x.id === q.id);
    if (!cur) return null;
    // (results read for steps since changed, or overtaken by a later refresh, would put back what that one wrote)
    if (!this.stillCurrent(wb, q, token)) return { problem: `${q.name} was not refreshed: it was changed or refreshed again while its source was read.` };
    const place = queryTable(wb, cur);
    if (!place) {
      return { label: 'Refresh', cover: false, trim: false, asks: '', write: () => { wb.setQueries(wb.queries.map((x) => (x.id === q.id ? { ...x, refreshed: new Date().toISOString() } : x))); return null; } };
    }
    const at = { row: place.table.range.r1, col: place.table.range.c1 };
    const R = resultRange(at, t, addedColumns(place.sheet, place.table, t, cur).length, !!place.table.totals);
    const p = loadProblem(place.sheet, R, place.table);
    if (p) return { problem: `${q.name}: ${p}` };
    const cover = wouldCover(place.sheet, R, place.table, t, cur) || wouldReplaceProperty(place.sheet, at, t, place.table, cur);
    const trim = wouldTrimAdded(place.sheet, place.table, t, cur);
    return {
      // (`asks`: what a question about it is about, so one whose answer comes after the table changed is asked again)
      label: `Refresh ${q.name}`, cover, trim, asks: JSON.stringify([cover, trim, R, place.table.range, contentsIn(place.sheet, R, place.table.range), trim ? contentsIn(place.sheet, place.table.range) : '']),
      write: () => {
        const got = writeResult(place.sheet, at, t, place.table, cur);
        wb.setQueries(wb.queries.map((x) => (x.id === q.id ? { ...x, refreshed: new Date().toISOString(), loaded: got.cols, formats: got.formats } : x)));
        return got.errors ? `${q.name}: ${got.errors} error${got.errors > 1 ? 's' : ''} (left blank).` : null;
      },
    };
  }

  /**
   * Refresh one query: read its source again and run its steps, writing over its table. Returns
   * what went wrong (or that the person said no to covering cells), or null when it is done.
   */
  async refresh(q: Query, quiet = false): Promise<string | null> {
    // (the source takes time to read, and another workbook may be showing when it is back: query
    // numbers repeat from file to file, so its results must not go into that one)
    const wb = this.wb;
    const token = this.beginRefresh(wb, q);
    const moved = (): string => `${q.name} was not refreshed: ${whyAway(this.host, wb)}.`;
    let t: QTable;
    try {
      t = await runQuery(q, wb);
    } catch (e) {
      return `${q.name}: ${(e as Error).message}`;
    }
    if (this.wb !== wb) return moved();
    // typing still open (begun while the source was read) goes in first: what the refresh would
    // cover or remove is judged with it
    const v = this.host.view;
    v.commitEdit();
    let plan = this.refreshPlan(wb, q, t, token);
    if (!plan) return null;
    if ('problem' in plan) return plan.problem;
    while (plan.cover || plan.trim) {
      if (quiet) {
        return plan.cover
          ? `${q.name}: the new results would overwrite cells beside the table. Refresh it individually to replace them.`
          : `${q.name}: the shorter results would remove data in columns added by hand. Refresh it individually to continue.`;
      }
      const note = plan.cover && plan.trim
        ? `${q.name} would overwrite existing cell data and remove rows from columns added by hand. Replace it?`
        : plan.cover
          ? `${q.name} has grown and would overwrite existing cell data. Replace it?`
          : `${q.name} returned fewer rows and would remove data in columns added by hand. Remove it?`;
      const ok = await ask(plan.cover ? 'Replace the cells?' : 'Remove extra rows?', [], { ok: plan.cover ? 'Replace' : 'Remove', note });
      if (!ok) return `${q.name} was not refreshed.`;
      // (the question may have been open while the person went to another workbook, or refreshed or changed the query)
      if (this.wb !== wb) return moved();
      if (!this.stillCurrent(wb, q, token)) return `${q.name} was not refreshed: it was changed or refreshed again while this question was open.`;
      // worked out again: the table may have been resized or moved meanwhile (asked again when it was)
      v.commitEdit();
      const now = this.refreshPlan(wb, q, t, token);
      if (!now) return null;
      if ('problem' in now) return now.problem;
      const same = now.asks === plan.asks;
      plan = now;
      if (same) break;
    }
    let said: string | null = null;
    wb.edit(plan.label, () => { said = plan.write(); }, v.place());
    v.refresh();
    return said;
  }

  /** The query whose table holds the active cell. */
  here(): Query | undefined {
    const s = this.host.view.sheet;
    const t = s?.tableAt(this.host.view.sel.active.r, this.host.view.sel.active.c);
    return t ? queryOfTable(this.wb, t) : undefined;
  }

  /**
   * Read every query's source, one after another, changing nothing yet. What went wrong in the
   * reading comes back, and the writing, which a caller runs inside its own edit (so Refresh All
   * is one step to undo) and which returns what went wrong in the writing.
   */
  async readQueries(): Promise<{ problems: string[]; write: () => string[] }> {
    const problems: string[] = [];
    const read: { q: Query; t: QTable; token: symbol }[] = [];
    // (the workbook the sources were read for: the writing goes into it, whichever one is showing later)
    const wb = this.wb;
    const requests = wb.queries.map((q) => ({ q, token: this.beginRefresh(wb, q) }));
    // (one question for all of them, not one for each)
    const refused = await refusedSources(wb, requests.map(({ q }) => q.source)), mine = new Set<string>();
    refusedNow.set(wb, mine);
    for (const [i, { q, token }] of requests.entries()) {
      if (refused.has(i)) { problems.push(`${q.name}: ${NOT_CONNECTED}`); continue; }
      try {
        read.push({ q, token, t: await runQuery(q, wb) });
      } catch (e) {
        problems.push(`${q.name}: ${(e as Error).message}`);
      }
    }
    if (refusedNow.get(wb) === mine) refusedNow.delete(wb);
    const write = (): string[] => {
      const out: string[] = [];
      for (const { q, t, token } of read) {
        const plan = this.refreshPlan(wb, q, t, token);
        if (!plan) continue;
        if ('problem' in plan) { out.push(plan.problem); continue; }
        if (plan.cover) { out.push(`${q.name}: the new results would overwrite cells beside the table. Refresh it individually to replace them.`); continue; }
        if (plan.trim) { out.push(`${q.name}: the shorter results would remove data in columns added by hand. Refresh it individually to continue.`); continue; }
        const said = plan.write();
        if (said) out.push(said);
      }
      return out;
    };
    return { problems, write };
  }

  /** What the Queries & Connections window was drawn from: its queries, and where each is loaded. */
  private paneOf: { queries: Query[]; places: string } | null = null;

  private placesNow(): string {
    return this.wb.queries.map((q) => { const p = queryTable(this.wb, q); return p ? `${p.sheet.name}!${p.table.name} ${p.table.range.r1}:${p.table.range.r2} ${p.table.range.c1}:${p.table.range.c2}` : ''; }).join('|');
  }

  /** Undo or Redo changed the workbook: the window shows the queries as they are now, where it was, and the keys stay where they were. */
  workbookChanged(): void {
    const w = this.paneWin;
    if (!w || ToolWindow.open !== w || w.guard?.()) return;
    if (this.paneOf?.queries === this.wb.queries && this.paneOf.places === this.placesNow()) return;
    const at = document.activeElement, name = at?.textContent;
    const query = at instanceof HTMLElement && w.d.contains(at) ? at.closest<HTMLElement>('.qp-item')?.dataset.query : undefined;
    const { left, top, right } = w.d.style;
    const down = w.body.scrollTop, listDown = w.body.querySelector('.qp-list')?.scrollTop ?? 0;
    this.queriesPane();
    const now = this.paneWin!;
    if (left || top) {
      // (moved by hand: there again, and no taller than shows from there)
      Object.assign(now.d.style, { left, right });
      placeAboveFoot(now.d, parseFloat(top) || 0, 120);
    }
    now.body.scrollTop = down;
    const list = now.body.querySelector('.qp-list');
    if (list) list.scrollTop = listDown;
    if (at instanceof HTMLElement && at.isConnected) at.focus({ preventScroll: true });
    // (a query's button: the same one of the same query)
    else if (query) [...now.body.querySelectorAll<HTMLElement>(`.qp-item[data-query="${query}"] button`)].find((b) => b.textContent === name)?.focus({ preventScroll: true });
  }

  /** The Queries & Connections window, drawn again when it is open. */
  refreshPane(): void {
    if (this.paneWin && ToolWindow.open === this.paneWin) this.queriesPane();
  }

  // ---------------------------------------------------------------- Queries & Connections

  /** The Queries & Connections window: each query, with Edit, Refresh, Load To and Delete. */
  queriesPane(): void {
    const w = new ToolWindow('Queries & Connections', 'query-pane');
    w.bind(() => this.wb, this.wb);
    this.paneWin = w;
    w.onClose = () => { if (this.paneWin === w) this.paneWin = null; };
    const list = el('div', 'qp-list');
    const qs = this.wb.queries;
    this.paneOf = { queries: qs, places: this.placesNow() };
    if (!qs.length) {
      list.append(el('p', 'muted', 'No queries yet.'));
      addInfo(w.d.querySelector('h2'), 'Data ▸ Get Data creates a query from a CSV, JSON, web page or workbook.');
    }
    for (const q of qs) {
      const item = el('div', 'qp-item');
      item.dataset.query = String(Number(q.id));
      const place = queryTable(this.wb, q);
      item.append(el('strong', undefined, q.name));
      item.append(el('div', 'muted', sourceText(q.source)));
      item.append(el('div', 'muted', `${q.steps.length} step${q.steps.length === 1 ? '' : 's'}; ${place ? `loaded to ${place.table.name} on ${place.sheet.name} (${rowCount(place.table.range.r2 - place.table.range.r1 - (place.table.totals ? 1 : 0))})` : 'Connection only'}${q.refreshed ? `; refreshed ${new Date(q.refreshed).toLocaleString()}` : ''}`));
      const row = el('div', 'cp-buttons');
      const btn = (label: string, fn: () => void, title = '') => { const b = el('button', undefined, label); b.type = 'button'; if (title) b.title = title; b.addEventListener('click', () => { const away = w.guard?.(); if (away) this.host.flash(away, 6000); else fn(); }); row.append(b); };
      btn('Edit', () => this.editor(q, null, false), 'Open the Query Editor on it');
      btn('Refresh', () => void this.refresh(q).then((p) => { this.host.flash(p ?? `Refreshed ${q.name}.`, p ? 8000 : 2500); if (ToolWindow.open === w) this.queriesPane(); }), 'Read the source again and run the steps');
      if (place) btn('Go To', () => { const i = this.wb.sheets.indexOf(place.sheet); this.host.view.goSheet(i); this.host.view.select(place.table.range); }, 'Select its table');
      btn('Delete', async () => {
        // (query numbers repeat from file to file: the one in the workbook showing after the question may not be this one)
        const wb = this.wb;
        const ok = await ask('Delete query?', [], { ok: 'Delete', note: `The query ${q.name} will be deleted; its table data will remain as values.` });
        if (!ok) return;
        if (this.wb !== wb) { this.host.flash(`${q.name} was not deleted: ${whyAway(this.host, wb)}.`, 6000); return; }
        wb.edit('Delete Query', () => wb.setQueries(wb.queries.filter((x) => x.id !== q.id)), this.host.view.place());
        this.queriesPane();
      });
      item.append(row);
      list.append(item);
    }
    w.body.append(list);
    w.button('Get Data ▾', w.guarded(() => { const b = w.d.querySelector<HTMLElement>('.ask-buttons button')!.getBoundingClientRect(); this.getDataMenu(b.left, b.bottom + 2); }));
    w.button('Close', () => w.close(), 'primary');
    w.show();
  }
}
