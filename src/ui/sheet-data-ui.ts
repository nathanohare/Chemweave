// The windows of Sheet mode's tools for cleaning and arranging data, as Excel has them: Find and
// Replace (Ctrl+F, Ctrl+H), Go To (F5, Ctrl+G) and Go To Special, the Series window, Paste
// Special (Ctrl+Alt+V), Text to Columns, Remove Duplicates, Flash Fill (Ctrl+E), Sort with
// several levels, Advanced Filter, and Freeze Panes and Split on the View tab.

import { wholeChars } from '../text/clusters';
import { withInfo, addInfo } from './info-tip';
import type { SheetView } from './sheet-view';
import { popupMenu } from './sheet-view';
import { ask, askChoice } from './ask';
import type { Sheet, Workbook } from '../sheet/workbook';
import { whyAway } from './sheet-away';
import { calculatedAt, calculatedIn, contentsIn, shortText } from '../sheet/cell-holds';
import { spillText, type SpillHit } from '../sheet/spill-guard';
import { Range, fitsOnSheet, rangeName, colName, cellName, typedRange, parseCellRef, keyOf, rowOf, colOf, inRange, MAX_ROWS, MAX_COLS } from '../sheet/refs';
import {
  foundAreas, FindOptions, findCells, findMatcher, replaceCell, searchedText, goToSpecial, SpecialKind, SpecialOptions, fillSeries, SeriesOptions,
  unmatchedCriterion, PasteSpecialOptions, PasteWhat, PasteOp, splitText, SplitOptions, textToColumns, splitLines, textToColumnsMerge, textToColumnsRange, textToColumnsOverwrites, removeDuplicates, advancedRows, applyAdvancedFilter, copyUnderMerge, extractCovers, extractChanged, extractsReplaced, showAllRows, aboveTable, SORT_ABOVE, SORT_MERGED,
} from '../sheet/data-tools';
import { flashFill } from '../sheet/flash-fill';
import { SHEET_REASONS } from '../sheet/can-run';
import { readTyped, maxOf } from '../sheet/values';
import { readDateTime } from '../sheet/dates';
import { WildcardTooLong } from '../sheet/fn-criteria';
import { windowOpened } from './window-open';
import { pickedCells } from './picked-cells';
import { keepAboveFoot } from './float-box';
import { fieldKeepsUndo, historyKeys, isTypingField, settleField } from '../editor/field-keys';

export interface DataUiHost {
  readonly view: SheetView;
  /** One undoable change to the sheet showing; `after` is the selection afterwards. */
  edit(label: string, fn: (s: Sheet) => void, after?: () => Range): boolean | void;
  /** Whether the values of the blocks sorted by are in: true, or a promise while they are still being calculated (false, and said, when they can't be had). */
  sortReady?(s: Sheet, by: Range[]): true | Promise<boolean>;
  flash(msg: string, ms?: number): void;
  /** The table around the active cell: its rows of data, and its header row if it has one. */
  table(): { data: Range; header: number | null } | null;
  /** Go to a cell, block or sheet, as typed in the name box. */
  goTo(text: string): void;
  /** Paste the cells copied, with these choices. */
  pasteSpecial(o: PasteSpecialOptions): void;
  /** Undo and Redo, for the Find and Replace window after a Replace. */
  undo?(): void;
  redo?(): void;
  /** Whether a workbook is still open, showing or not. */
  isOpen?(book: Workbook): boolean;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

function row(label: string, input: HTMLElement): HTMLLabelElement {
  const r = el('label', 'ask-row');
  r.append(el('span', undefined, label), input);
  return r;
}

function check(label: string, on = false): { row: HTMLLabelElement; box: HTMLInputElement } {
  const r = el('label', 'ask-row ask-check');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = on;
  r.append(box, el('span', undefined, label));
  return { row: r, box };
}

function button(label: string, cls = '', title = ''): HTMLButtonElement {
  const b = el('button', cls || undefined, label);
  b.type = 'button';
  if (title) b.title = title;
  return b;
}

/** A group of radio buttons; returns the box and a reader of the one picked. */
function radios<T extends string>(name: string, legend: string, options: [T, string][], picked: T): { box: HTMLFieldSetElement; value: () => T; set: (v: T) => void; inputs: Map<T, HTMLInputElement> } {
  const box = el('fieldset', 'sd-radios');
  box.append(el('legend', undefined, legend));
  const inputs = new Map<T, HTMLInputElement>();
  for (const [v, label] of options) {
    const l = el('label');
    const r = el('input');
    r.type = 'radio';
    r.name = name;
    r.value = v;
    r.checked = v === picked;
    inputs.set(v, r);
    l.append(r, ` ${label}`);
    box.append(l);
  }
  return { box, value: () => ([...inputs].find(([, r]) => r.checked)?.[0] ?? picked), set: (v) => { const r = inputs.get(v); if (r) r.checked = true; }, inputs };
}

/** A window with a title, a form, a line for problems, its button and Cancel. `away` says why its sheet is not the one showing any more: its answer is then not carried out there, and the window says so. */
function windowOf(title: string, cls: string, okLabel = 'Apply', away?: () => string | null): {
  d: HTMLDialogElement; form: HTMLFormElement; problem: HTMLElement; buttons: HTMLElement; fail: (msg: string) => void; /** What the button does: a problem to show, false to keep the window open (a question is showing), or nothing to close it. */ onOk: (fn: () => string | false | void) => void; close: () => void;
} {
  const d = el('dialog', `ask ${cls}`);
  const form = el('form');
  form.append(el('h2', undefined, title));
  const problem = el('p', 'dv-problem');
  problem.hidden = true;
  const buttons = el('p', 'ask-buttons');
  const cancel = button('Cancel');
  const ok = el('button', 'primary', okLabel);
  ok.type = 'submit';
  buttons.append(cancel, ok);
  d.append(form);
  const close = () => { if (d.open) d.close(); d.remove(); };
  cancel.addEventListener('click', close);
  d.addEventListener('close', () => d.remove());
  let fn: () => string | false | void = () => {};
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const gone = away?.(), msg = gone ? `${title} was not done: ${gone}.` : fn();
    if (msg === false) { problem.hidden = true; return; }
    if (msg) { problem.textContent = msg; problem.hidden = false; return; }
    close();
  });
  return {
    d, form, problem, buttons,
    fail: (msg) => { problem.textContent = msg; problem.hidden = false; },
    onOk: (f) => { fn = f; },
    close,
  };
}

/** Put a window's problem line and buttons at its end and show it. */
function open(w: ReturnType<typeof windowOf>, first?: HTMLElement | null): void {
  w.form.append(w.problem, w.buttons);
  document.body.append(w.d);
  w.d.showModal();
  first?.focus();
}

/**
 * Advanced Filter's Copy to: whether copying the list to `dest` would write over the list before
 * it is read. The place copied to is cleared from its row down, so a place in the list's columns at
 * or above its last row is refused (above the list as well as in it).
 */
export function copyMeetsList(dest: { row: number; col: number }, L: Range): boolean {
  return dest.row <= L.r2 && dest.col <= L.c2 && dest.col + (L.c2 - L.c1) >= L.c1;
}

/** What the cells of a block hold, and what they show with nothing of their own (an array's or a property column's results), to tell whether that changed while a question was open. */
function shownIn(s: Sheet, area: Range | null): string {
  if (!area) return '';
  const keys: number[] = [], isShown = (k: number): boolean => calculatedAt(s, k) || s.spills.has(k);
  if (calculatedIn(s, area)) {
    // (each cell of a small block, or each value of the sheet where those are fewer)
    if ((area.r2 - area.r1 + 1) * (area.c2 - area.c1 + 1) > s.values.size) { for (const k of s.values.keys()) if (inRange(area, rowOf(k), colOf(k)) && isShown(k)) keys.push(k); }
    else for (let r = area.r1; r <= area.r2; r++) for (let c = area.c1; c <= area.c2; c++) if (isShown(keyOf(r, c))) keys.push(keyOf(r, c));
  }
  return JSON.stringify([area, contentsIn(s, area), keys.sort((a, b) => a - b).map((k) => { const v = s.values.get(k); return [k, typeof v === 'string' ? shortText(v) : v]; })]);
}

/** A cell or block typed in a window ("B2", "$A$1:$C$9"); null when it isn't one. */
const readRange = (t: string): Range | null => typedRange(t);
const readCell = (t: string): { row: number; col: number } | null => {
  const r = parseCellRef(t.trim().replace(/\$/g, '').toUpperCase());
  return r ? { row: r.row, col: r.col } : null;
};

/** A block written with $ signs, as Excel's windows show them. */
const absName = (r: Range) => rangeName(r).replace(/([A-Z]+)(\d+)/g, '$$$1$$$2');

/** A number of rows, in words. */
export const rowCount = (n: number): string => `${n} ${n === 1 ? 'row' : 'rows'}`;

/** How many rows a filter shows, as a sentence. */
export const rowsShow = (shown: number, total: number): string => `${shown} of ${total} ${total === 1 ? 'row shows' : 'rows show'}.`;

export class SheetData {
  /** What Find and Replace last looked for (the window opens with it, and Find Next goes on from it). */
  private lastFind: FindOptions & { within: 'sheet' | 'workbook'; replace: string } = { text: '', lookIn: 'formulas', within: 'sheet', replace: '' };
  private findWindow: HTMLDialogElement | null = null;

  constructor(private host: DataUiHost) {}

  private get view(): SheetView {
    return this.host.view;
  }

  // ---------------------------------------------------------------- find and replace

  /** Find (Ctrl+F) or Replace (Ctrl+H): a window that stays open beside the sheet while you work. */
  findReplace(replace: boolean): void {
    const v = this.view;
    const s = v.sheet;
    if (!s || s.dashboard) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    // (closed, not only taken away, so nothing goes on looking after it)
    this.findWindow?.close();
    this.findWindow?.remove();
    const o = this.lastFind;
    const d = el('dialog', 'ask sd-find');
    this.findWindow = d;
    d.setAttribute('aria-label', 'Find and Replace');
    const form = el('form');
    const head = el('div', 'sd-find-head');
    const tabs = el('div', 'dv-tabs');
    tabs.setAttribute('role', 'tablist');
    const findTab = button('Find'), replTab = button('Replace');
    for (const t of [findTab, replTab]) t.setAttribute('role', 'tab');
    tabs.append(findTab, replTab);
    const x = button('×', 'sd-close', 'Close (Esc)');
    head.append(el('h2', undefined, 'Find and Replace'), x);
    const what = el('input');
    what.value = o.text;
    what.spellcheck = false;
    const by = el('input');
    by.value = o.replace;
    by.spellcheck = false;
    const withRow = row('Replace with', by);
    // options, as Excel's Options >> shows them
    const within = el('select');
    within.add(new Option('Sheet', 'sheet'));
    within.add(new Option('Workbook', 'workbook'));
    within.value = o.within;
    const order = el('select');
    order.add(new Option('By Rows', 'rows'));
    order.add(new Option('By Columns', 'cols'));
    order.value = o.byColumns ? 'cols' : 'rows';
    const lookIn = el('select');
    lookIn.add(new Option('Formulas', 'formulas'));
    lookIn.add(new Option('Values', 'values'));
    lookIn.add(new Option('Notes and comments', 'notes'));
    lookIn.value = o.lookIn ?? 'formulas';
    const matchCase = check('Match case', !!o.matchCase);
    const whole = check('Match entire cell contents', !!o.whole);
    const opts = el('details', 'sd-find-opts');
    opts.append(withInfo(el('summary', undefined, 'Options'), 'Wildcards: ? matches any single character, * matches any sequence of characters; put ~ before either to match it literally. Find also matches superscripts and subscripts typed plainly (m2 finds m², Cl- finds Cl⁻), and takes a minus sign (−) and a hyphen as the same; Replace changes only exactly what is typed.'), row('Within', within), row('Search', order), row('Look in', lookIn), matchCase.row, whole.row);
    const status = el('p', 'muted small sd-find-status');
    const list = el('div', 'sd-find-list');
    const buttons = el('p', 'ask-buttons');
    const replAll = button('Replace All'), replOne = button('Replace'), findAll = button('Find All'), next = el('button', 'primary', 'Find Next');
    next.type = 'submit';
    buttons.append(replAll, replOne, findAll, next);
    form.append(head, tabs, row('Find what', what), withRow, opts, status, list, buttons);
    d.append(form);

    const setMode = (r: boolean) => {
      withRow.hidden = !r;
      replAll.hidden = !r;
      replOne.hidden = !r;
      findTab.setAttribute('aria-selected', String(!r));
      replTab.setAttribute('aria-selected', String(r));
      // Excel's Replace looks in what was typed only
      if (r) lookIn.value = 'formulas';
      lookIn.disabled = r;
      d.dataset.mode = r ? 'replace' : 'find';
    };
    const read = (): FindOptions & { within: 'sheet' | 'workbook'; replace: string } => ({
      text: what.value, replace: by.value, matchCase: matchCase.box.checked, whole: whole.box.checked,
      lookIn: lookIn.value as FindOptions['lookIn'], scripts: d.dataset.mode !== 'replace', byColumns: order.value === 'cols', within: within.value as 'sheet' | 'workbook',
    });
    const close = () => { this.lastFind = read(); if (d.open) d.close(); d.remove(); if (this.findWindow === d) this.findWindow = null; v.focus(); };
    findTab.addEventListener('click', () => setMode(false));
    replTab.addEventListener('click', () => setMode(true));
    x.addEventListener('click', close);
    // after a Replace, Undo and Redo are the sheet's until something else is typed in the box, as in a document's Find and Replace
    let replaced = false;
    d.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      const history = replaced ? historyKeys.of(e) : null;
      if (!history || (isTypingField(e.target) && fieldKeepsUndo(e.target, history === 'redo'))) return;
      e.preventDefault();
      status.textContent = '';
      go(() => { if (history === 'undo') this.host.undo?.(); else this.host.redo?.(); })();
    });
    // the window stays open beside the sheet: it works on the workbook (and sheet) it was opened for, not another one shown since
    const book = v.wb, home = s;
    const away = () => {
      if (v.wb === book && book?.sheets.includes(home)) return false;
      status.textContent = 'This window was opened for another workbook or sheet. Close it and open it again from the one you want.';
      return true;
    };
    const go = (act: () => void) => () => {
      if (away()) return;
      this.lastFind = read();
      // a pattern with hundreds of * is refused rather than matched (see wildcardSource)
      try { act(); } catch (e) { if (e instanceof WildcardTooLong) status.textContent = `${e.message}. Use fewer * in Find What.`; else throw e; }
    };
    form.addEventListener('submit', (e) => { e.preventDefault(); go(() => this.findNext(status))(); });
    findAll.addEventListener('click', go(() => this.findAll(list, status, away)));
    const didReplace = (done: boolean) => {
      if (!done) return;
      replaced = true;
      settleField(what);
      settleField(by);
    };
    replOne.addEventListener('click', go(() => didReplace(this.replaceOne(status))));
    replAll.addEventListener('click', go(() => didReplace(this.replaceAll(status))));
    setMode(replace);
    document.body.append(d);
    // not modal: the sheet can be clicked and typed in while it is open
    d.show();
    keepAboveFoot(d);
    windowOpened(d);
    what.focus();
    what.select();
  }

  /** The sheets searched, the one showing first. */
  private sheetsSearched(): Sheet[] {
    const wb = this.view.wb!;
    if (this.lastFind.within !== 'workbook') return [wb.sheet];
    const i = wb.active;
    return [...wb.sheets.slice(i), ...wb.sheets.slice(0, i)].filter((x) => !x.dashboard);
  }

  /** The blocks selected (with Ctrl+click too), where they are more than one cell: a search of the sheet stays in them. */
  private searchedIn(s: Sheet): Range[] | null {
    const areas = this.view.areas().map((R) => pickedCells(s, R));
    return areas.length > 1 || areas[0].r1 !== areas[0].r2 || areas[0].c1 !== areas[0].c2 ? areas : null;
  }

  /** Every match, sheet by sheet (only within the selection when several cells are selected and searching one sheet). */
  private matches(): { s: Sheet; r: number; c: number }[] {
    const v = this.view;
    const within = this.lastFind.within === 'sheet' ? this.searchedIn(v.sheet!) : null;
    return this.sheetsSearched().flatMap((s) => findCells(s, this.lastFind, s === v.sheet ? within : null).map((h) => ({ s, ...h })));
  }

  /** Go to a cell found (on its sheet). */
  private show(s: Sheet, r: number, c: number): void {
    const v = this.view, wb = v.wb!;
    const i = wb.sheets.indexOf(s);
    if (i !== wb.active) v.goSheet(i);
    // (typing that broke its cell's rule keeps its sheet showing until its alert is answered)
    if (v.sheet !== s) return;
    // keep a selected block selected while stepping through it, as Excel does
    const areas = this.searchedIn(s) && this.view.areas(), at = areas?.findIndex((R) => inRange(R, r, c)) ?? -1;
    if (areas && at >= 0) { v.select(areas[at], { r, c }, at ? { r, c } : v.sel.anchor, true, areas.filter((_, k) => k !== at)); return; }
    v.selectCell(r, c);
  }

  /** Find Next: the next match after the active cell (on to the next sheet when looking in the workbook). */
  findNext(status?: HTMLElement, before = ''): void {
    const v = this.view;
    if (!this.lastFind.text) { this.findReplace(false); return; }
    const hits = this.matches();
    const say = (t: string) => { if (status) status.textContent = before + t; else this.host.flash(before + t); };
    if (!hits.length) { say(`Nothing found for "${this.lastFind.text}".`); return; }
    const s = v.sheet!, { r, c } = v.sel.active;
    const after = (h: { r: number; c: number }) => (this.lastFind.byColumns ? h.c > c || (h.c === c && h.r > r) : h.r > r || (h.r === r && h.c > c));
    const here = hits.findIndex((h) => h.s === s && after(h));
    const firstOther = hits.findIndex((h) => h.s !== s);
    const h = hits[here >= 0 ? here : firstOther >= 0 ? firstOther : 0];
    // (wrapped only when it went back: to an earlier cell of this sheet, or to a sheet before it; on to a later sheet is forward)
    const sheets = v.wb!.sheets;
    const wrapped = h.s === s ? here < 0 : sheets.indexOf(h.s) < sheets.indexOf(s);
    this.show(h.s, h.r, h.c);
    say(`${hits.length} found. ${wrapped ? 'Wrapped to the beginning. ' : ''}${h.s.name === s.name ? '' : `On ${h.s.name}: `}${cellName(h.r, h.c)}`);
  }

  /** Find All: a list of every match; click one to go to it, or select them all. */
  private findAll(list: HTMLElement, status: HTMLElement, away: () => boolean = () => false): void {
    const hits = this.matches();
    list.replaceChildren();
    status.textContent = hits.length ? `${hits.length} cell${hits.length === 1 ? '' : 's'} found.` : `Nothing found for "${this.lastFind.text}".`;
    if (!hits.length) return;
    const table = el('table', 'sd-find-table');
    const head = el('tr');
    for (const t of ['Sheet', 'Cell', 'Value', 'Formula']) head.append(el('th', undefined, t));
    table.append(head);
    for (const h of hits.slice(0, 2000)) {
      const tr = el('tr');
      tr.tabIndex = 0;
      const input = h.s.cell(h.r, h.c)?.input ?? '';
      tr.append(el('td', undefined, h.s.name), el('td', undefined, absName({ r1: h.r, c1: h.c, r2: h.r, c2: h.c })),
        el('td', undefined, this.lastFind.lookIn === 'notes' ? searchedText(h.s, h.r, h.c, 'notes') ?? '' : h.s.shownText(h.r, h.c)), el('td', undefined, input.startsWith('=') ? input : ''));
      const go = () => { if (away()) return; for (const x of table.querySelectorAll('tr.on')) x.classList.remove('on'); tr.classList.add('on'); this.show(h.s, h.r, h.c); };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
      table.append(tr);
    }
    const pickAll = button('Select All Found', '', 'Select every cell found on this sheet (then format them, or type and press Ctrl+Enter to fill them all)');
    pickAll.addEventListener('click', () => {
      if (away()) return;
      const v = this.view;
      const mine = hits.filter((h) => h.s === v.sheet);
      if (!mine.length) { status.textContent = 'None of the matches are on this sheet.'; return; }
      // (the first match in the search's order is the active cell)
      v.selectAreas(foundAreas(v.sheet!, mine.map((h) => keyOf(h.r, h.c))), { r: mine[0].r, c: mine[0].c });
      status.textContent = `Selected ${mine.length} cell${mine.length === 1 ? '' : 's'}.`;
    });
    list.append(table, pickAll);
  }

  /** Replace: the active cell, if it matches, then on to the next match. */
  private replaceOne(status: HTMLElement): boolean {
    const v = this.view;
    const { r, c } = v.sel.active;
    const from = v.sheet!;
    const o = this.lastFind;
    if (!o.text) return false;
    let done = false;
    if (this.host.edit('Replace', (sh) => { done = replaceCell(sh, r, c, o, o.replace); }) === false) return false;
    if (!done) { this.findNext(status); return false; }
    this.findNext(status, `Replaced in ${cellName(r, c)}. `);
    // (the next match is on another sheet, which shows now: say where the cell replaced is)
    if (v.sheet !== from) status.textContent = status.textContent!.replace('. ', () => ` on ${from.name}. `);
    return true;
  }

  /** Replace All: every match, as one step to undo. */
  private replaceAll(status: HTMLElement): boolean {
    const o = this.lastFind;
    if (!o.text) return false;
    const hits = this.matches();
    const wb = this.view.wb!;
    let n = 0;
    wb.edit('Replace All', () => {
      // the words looked for are made ready once for every cell
      const m = findMatcher(o);
      for (const h of hits) if (replaceCell(h.s, h.r, h.c, o, o.replace, m)) n++;
    }, this.view.place());
    this.view.refresh();
    status.textContent = n ? `Done. ${n} replacement${n === 1 ? '' : 's'} made.` : hits.length ? 'The matching cells contain formulas or structures, so nothing was replaced.' : `Nothing found for "${o.text}".`;
    this.host.flash(status.textContent);
    return n > 0;
  }

  // ---------------------------------------------------------------- go to

  /** Go To (F5, Ctrl+G): a cell, block or sheet by name, or Special… */
  goTo(): void {
    const v = this.view, s = v.sheet;
    if (!s || s.dashboard) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    const w = windowOf('Go To', 'sd-goto', 'Go To', () => whyAway(this.host, s));
    const ref = el('input');
    ref.placeholder = 'B5 or A1:C9';
    ref.spellcheck = false;
    const special = button('Special…', '', 'Go to cells of a kind: blanks, constants, formulas, notes, differences, precedents…');
    special.addEventListener('click', () => { const gone = whyAway(this.host, s); if (gone) { w.fail(`Go To was not done: ${gone}.`); return; } w.close(); this.goToSpecial(); });
    w.buttons.prepend(special);
    const reference = row('Reference', ref);
    addInfo(reference.firstElementChild, 'Enter a cell, a range, a sheet name, or a sheet and cell, such as Sheet2!A1.');
    w.form.append(reference);
    w.onOk(() => {
      if (!ref.value.trim()) return 'Type a cell or block to go to.';
      this.host.goTo(ref.value.trim());
      return undefined;
    });
    open(w, ref);
  }

  /** Go To Special: select the cells of a kind (within the selection, or on the whole sheet). */
  goToSpecial(): void {
    const v = this.view;
    const s = v.sheet;
    if (!s || s.dashboard) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    const w = windowOf('Go To Special', 'sd-special', 'Select', () => whyAway(this.host, s));
    const kinds: [SpecialKind | 'objects', string][] = [
      ['notes', 'Notes and comments'], ['constants', 'Constants'], ['formulas', 'Formulas'], ['blanks', 'Blanks'],
      ['region', 'Current region'], ['objects', 'Objects (charts)'], ['structures', 'Structures'],
      ['rowdiff', 'Row differences'], ['coldiff', 'Column differences'], ['precedents', 'Precedents'], ['dependents', 'Dependents'],
      ['lastcell', 'Last cell'], ['visible', 'Visible cells only'], ['condformats', 'Conditional formats'], ['validation', 'Data validation'],
    ];
    const pick = radios('sd-special', 'Select', kinds, 'blanks');
    pick.box.classList.add('sd-two-cols');
    // the choices under some kinds, as Excel's window has them
    const types = el('fieldset', 'sd-sub');
    types.append(el('legend', undefined, 'Of formulas and constants'));
    const t = { numbers: check('Numbers', true), text: check('Text', true), logicals: check('Logicals', true), errors: check('Errors', true) };
    types.append(t.numbers.row, t.text.row, t.logicals.row, t.errors.row);
    const levels = radios('sd-levels', 'Precedents and dependents', [['direct', 'Direct only'], ['all', 'All levels']], 'direct');
    const same = radios('sd-same', 'Conditional formats and data validation', [['all', 'All'], ['same', 'Same as the active cell']], 'all');
    const side = el('div', 'sd-special-side');
    side.append(types, levels.box, same.box);
    const body = el('div', 'sd-special-body');
    body.append(pick.box, side);
    w.form.append(body);
    const sync = () => {
      const k = pick.value();
      types.disabled = k !== 'constants' && k !== 'formulas';
      levels.box.disabled = k !== 'precedents' && k !== 'dependents';
      same.box.disabled = k !== 'condformats' && k !== 'validation';
    };
    for (const r of pick.inputs.values()) r.addEventListener('change', sync);
    sync();
    w.onOk(() => {
      const k = pick.value();
      if (k === 'objects') {
        if (!s.charts.length) return 'There are no charts on this sheet.';
        v.pickChart(s.charts[0].id);
        return;
      }
      const o: SpecialOptions = {
        kind: k,
        types: { numbers: t.numbers.box.checked, text: t.text.box.checked, logicals: t.logicals.box.checked, errors: t.errors.box.checked },
        allLevels: levels.value() === 'all',
        same: same.value() === 'same',
      };
      const got = goToSpecial(s, pickedCells(s, v.sel.range), v.sel.active, o);
      if (!got) return 'No cells were found.';
      v.selectAreas(got, k === 'region' || k === 'rowdiff' || k === 'coldiff' ? v.sel.active : undefined);
      const n = got.reduce((sum, a) => sum + (a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1), 0);
      if (got.length > 1 || n > 1) this.host.flash(`${n.toLocaleString()} cell${n === 1 ? '' : 's'} selected. Type and press Ctrl+Enter to fill them all, or format them.`, 6000);
      return undefined;
    });
    open(w, pick.inputs.get('blanks'));
    v.focus();
    w.d.querySelector<HTMLInputElement>('input:checked')?.focus();
  }

  // ---------------------------------------------------------------- the Series window

  /** Fill > Series…: linear, growth or date series (or AutoFill) through the selected cells. */
  series(): void {
    const v = this.view;
    const s = v.sheet;
    if (!s || s.dashboard) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    const R = v.sel.range;
    const w = windowOf('Series', 'sd-series', 'Fill', () => whyAway(this.host, s));
    const tall = R.r2 - R.r1 >= R.c2 - R.c1;
    const by = radios('sd-by', 'Series in', [['rows', 'Rows'], ['cols', 'Columns']], tall ? 'cols' : 'rows');
    const type = radios<SeriesOptions['type']>('sd-type', 'Type', [['linear', 'Linear'], ['growth', 'Growth'], ['date', 'Date'], ['auto', 'AutoFill']], 'linear');
    const unit = radios<NonNullable<SeriesOptions['unit']>>('sd-unit', 'Date unit', [['day', 'Day'], ['weekday', 'Weekday'], ['month', 'Month'], ['year', 'Year']], 'day');
    const trend = check('Trend');
    addInfo(trend.row.querySelector('span'), 'Fits a trend through the existing values and calculates the step.');
    const step = el('input');
    step.value = '1';
    const stop = el('input');
    stop.placeholder = 'optional';
    const top = el('div', 'sd-series-top');
    top.append(by.box, type.box, unit.box);
    w.form.append(top, trend.row, row('Step value', step), row('Stop value', stop));
    addInfo(w.form.querySelector('h2'), 'Starts from the first cell of each row or column (dates are typed as dates, such as 2026-01-31). With a stop value and one cell selected, the series runs on until it reaches it.');
    const sync = () => {
      unit.box.disabled = type.value() !== 'date';
      trend.box.disabled = type.value() === 'date' || type.value() === 'auto';
      // (a Trend tick made under Linear does nothing under Date, which greys the tick box)
      step.disabled = (trend.box.checked && (type.value() === 'linear' || type.value() === 'growth')) || type.value() === 'auto';
    };
    for (const r of [...type.inputs.values()]) r.addEventListener('change', sync);
    trend.box.addEventListener('change', sync);
    sync();
    w.onOk(() => {
      const stepText = step.value.trim();
      const st = stepText === '' ? NaN : Number(stepText);
      const stopText = stop.value.trim();
      const stopNum = stopText === '' ? undefined : Number(stopText);
      const stopDate = stopText !== '' && !Number.isFinite(stopNum) ? readDateTime(stopText, type.value() !== 'date') : null;
      const sp = stopText === '' ? undefined : Number.isFinite(stopNum) ? stopNum : stopDate ? stopDate.value : NaN;
      if (!step.disabled && !Number.isFinite(st)) return 'The step value must be a number.';
      if (sp !== undefined && !Number.isFinite(sp)) return 'The stop value must be a number or a date (or left empty).';
      const o: SeriesOptions = { by: by.value(), type: type.value(), unit: unit.value(), step: Number.isFinite(st) ? st : 1, stop: sp, trend: !trend.box.disabled && trend.box.checked };
      if (R.r1 === R.r2 && R.c1 === R.c2 && sp === undefined && o.type !== 'auto') return 'With one cell selected, give a stop value (or select the cells to fill first).';
      if (typeof s.value(R.r1, R.c1) !== 'number' && o.type !== 'auto') return `The series starts from ${cellName(R.r1, R.c1)}: type a number (or a date) there first.`;
      let n = 0;
      const refused: SpillHit[] = [];
      if (this.host.edit('Series', (sh) => { n = fillSeries(sh, R, o, refused); }) === false) return;
      if (refused.length) { this.host.flash(spillText(refused[0]), 6000); return undefined; }
      const edge = R.r1 === R.r2 && R.c1 === R.c2 && n > 0 && n === (o.by === 'rows' ? MAX_COLS - 1 - R.c1 : MAX_ROWS - 1 - R.r1);
      this.host.flash(n ? `Filled ${n} cell${n === 1 ? '' : 's'}${edge ? `, up to the last ${o.by === 'rows' ? 'column' : 'row'} of the sheet` : ''}.`
        : o.type === 'auto' ? 'Nothing to fill: type the first values, then select them with the empty cells after them.'
          : 'Nothing to fill: the next value would pass the stop value.');
      return undefined;
    });
    open(w, step);
  }

  // ---------------------------------------------------------------- Paste Special

  /** Paste Special (Ctrl+Alt+V): which part of the copied cells to paste, and how. */
  pasteSpecial(): void {
    const v = this.view;
    const s = v.sheet;
    if (!s || s.dashboard) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    const w = windowOf('Paste Special', 'sd-paste', 'Paste', () => whyAway(this.host, s));
    const what = radios<PasteWhat>('sd-what', 'Paste', [
      ['all', 'All'], ['formulas', 'Formulas'], ['values', 'Values'], ['formats', 'Formats'], ['notes', 'Notes and comments'], ['validation', 'Validation'],
      ['no-borders', 'All except borders'], ['widths', 'Column widths'], ['formulas-numfmt', 'Formulas and number formats'], ['values-numfmt', 'Values and number formats'],
    ], 'all');
    what.box.classList.add('sd-two-cols');
    const op = radios<PasteOp>('sd-op', 'Operation', [['none', 'None'], ['add', 'Add'], ['subtract', 'Subtract'], ['multiply', 'Multiply'], ['divide', 'Divide']], 'none');
    op.box.classList.add('sd-two-cols');
    const skip = check('Skip blanks');
    const transpose = check('Transpose (rows become columns)');
    w.form.append(what.box, op.box, skip.row, transpose.row);
    addInfo(w.form.querySelector('h2'), 'Operation combines the copied numbers with the numbers already in the cells (for example, multiply a column of mmol by 1000 to get µmol).');
    w.onOk(() => { this.host.pasteSpecial({ what: what.value(), op: op.value(), skipBlanks: skip.box.checked, transpose: transpose.box.checked }); });
    open(w, what.inputs.get('all'));
  }

  // ---------------------------------------------------------------- Text to Columns

  /** Text to Columns: one column of text cut into several, at separators or fixed widths, with a preview. */
  textToColumns(): void {
    const v = this.view;
    const s = v.sheet;
    if (!s || s.dashboard) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    // (one column at a time, as Excel; a column selected whole as far as its last filled cell, and
    // nothing to split on a blank sheet)
    const sel = v.sel.range;
    if (sel.c1 !== sel.c2) { this.host.flash(SHEET_REASONS['text-to-columns'], 6000); return; }
    const used = sel.r1 === sel.r2 ? sel : s.chartableIn(sel);
    if (!used) { this.host.flash('The selected cells hold no text to split.'); return; }
    let R = used;
    if (R.c1 !== R.c2) { this.host.flash(SHEET_REASONS['text-to-columns'], 6000); return; }
    if (sel.r1 === sel.r2) {
      // one cell selected: the column of the table around it (not cells that only came down to one
      // filled cell, which splits that cell alone, not cells above it or past the selection)
      const t = s.currentRegion(R.r1, R.c1);
      R = { r1: t.r1, c1: R.c1, r2: t.r2, c2: R.c1 };
    }
    const texts: string[] = [], isUnder = s.underMerge(R);
    for (let r = R.r1; r <= R.r2 && texts.length < 8; r++) {
      if (isUnder(r, R.c1)) continue;
      const val = s.values.get(keyOf(r, R.c1));
      if (val !== undefined && val !== null && val !== '' && !s.cell(r, R.c1)?.input?.startsWith('=')) texts.push(typeof val === 'string' ? val : s.shownText(r, R.c1));
    }
    if (!texts.length) { this.host.flash('The selected cells hold no text to split.'); return; }
    const w = windowOf('Text to Columns', 'sd-ttc', 'Finish', () => whyAway(this.host, s));
    // a first guess at the separator, as Excel's wizard makes
    const guess = texts.some((t) => t.includes('\t')) ? '\t' : texts.some((t) => t.includes(';')) ? ';' : texts.some((t) => t.includes(',')) ? ',' : ' ';
    const mode = radios<SplitOptions['mode']>('sd-mode', 'Original data type', [['delimited', 'Delimited: characters such as commas or tabs separate each field'], ['fixed', 'Fixed width: fields are aligned in columns']], 'delimited');
    const delim = el('fieldset', 'sd-delims');
    delim.append(el('legend', undefined, 'Delimiters'));
    const ds = { tab: check('Tab', guess === '\t'), semi: check('Semicolon', guess === ';'), comma: check('Comma', guess === ','), space: check('Space', guess === ' ') };
    const other = el('input');
    // (one character as people see it: an emoji is several units)
    other.maxLength = 16;
    other.size = 2;
    const otherRow = el('label', 'ask-row ask-check');
    const otherBox = el('input');
    otherBox.type = 'checkbox';
    otherRow.append(otherBox, el('span', undefined, 'Other: '), other);
    other.addEventListener('input', () => { otherBox.checked = !!other.value; update(); });
    const consecutive = check('Treat consecutive delimiters as one', guess === ' ');
    const qual = el('select');
    qual.add(new Option('"', '"'));
    qual.add(new Option("'", "'"));
    qual.add(new Option('{none}', ''));
    delim.append(ds.tab.row, ds.semi.row, ds.comma.row, ds.space.row, otherRow, consecutive.row, row('Text qualifier', qual));
    const breaks = el('input');
    breaks.placeholder = 'e.g. 10, 18';
    const breakRow = row('Break after characters', breaks);
    const dest = el('input');
    dest.value = absName({ r1: R.r1, c1: R.c1, r2: R.r1, c2: R.c1 });
    const preview = el('div', 'sd-preview');
    const previewHead = el('p', 'muted small', 'Data Preview');
    addInfo(previewHead, 'Choose each column’s format from the drop-down above it.');
    w.form.append(mode.box, delim, breakRow, row('Destination', dest), previewHead, preview);
    let formats: SplitOptions['formats'] = [];
    const options = (): SplitOptions => ({
      mode: mode.value(),
      delimiters: [ds.tab.box.checked ? '\t' : '', ds.semi.box.checked ? ';' : '', ds.comma.box.checked ? ',' : '', ds.space.box.checked ? ' ' : '', otherBox.checked ? wholeChars(other.value)[0] ?? '' : ''].filter(Boolean),
      consecutive: consecutive.box.checked,
      qualifier: qual.value,
      breaks: breaks.value.split(/[,;\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0),
      formats,
    });
    const update = () => {
      const fixed = mode.value() === 'fixed';
      delim.disabled = fixed;
      breakRow.hidden = !fixed;
      const o = options();
      const rows = texts.map((t) => splitText(t, o));
      const width = maxOf(rows.map((x) => x.length));
      formats = Array.from({ length: width }, (_, i) => formats?.[i] ?? 'general');
      const table = el('table', 'sd-preview-table');
      const head = el('tr');
      for (let i = 0; i < width; i++) {
        const th = el('th');
        const f = el('select');
        f.add(new Option('General', 'general'));
        f.add(new Option('Text', 'text'));
        f.add(new Option('Skip', 'skip'));
        f.value = formats[i]!;
        f.setAttribute('aria-label', `Format of column ${i + 1}`);
        f.addEventListener('change', () => { formats![i] = f.value as 'general'; update(); });
        th.append(f);
        head.append(th);
      }
      table.append(head);
      for (const line of rows) {
        const tr = el('tr');
        for (let i = 0; i < width; i++) {
          const td = el('td', formats[i] === 'skip' ? 'skip' : undefined, line[i] ?? '');
          tr.append(td);
        }
        table.append(tr);
      }
      preview.replaceChildren(table);
    };
    for (const b of [ds.tab, ds.semi, ds.comma, ds.space, consecutive]) b.box.addEventListener('change', update);
    for (const x of [otherBox, qual]) x.addEventListener('change', update);
    for (const r of mode.inputs.values()) r.addEventListener('change', update);
    breaks.addEventListener('input', update);
    update();
    w.onOk(() => {
      const o = options();
      if (o.mode === 'delimited' && !o.delimiters?.length) return 'Select at least one delimiter.';
      if (o.mode === 'fixed' && !o.breaks!.length) return 'Enter where to break each line (character positions from the start, such as 10, 18).';
      const at = readCell(dest.value);
      if (!at) return `"${dest.value}" isn't a cell (for example $B$2).`;
      /** What it would do now: the pieces, the cells they go in, why they can't (off the sheet, or hidden in a merged cell), and how many filled cells they replace. */
      const plan = () => {
        const lines = splitLines(s, R, o), out = textToColumnsRange(s, R, o, at, lines), under = textToColumnsMerge(s, R, o, at, lines);
        const why = out && !fitsOnSheet(out) ? 'The split columns do not fit on the sheet: choose a destination further up or to the left.'
          : under ? `${rangeName(under)} is merged, so a piece put there would be hidden. Unmerge it first (Home ▸ Merge) or choose another destination.` : undefined;
        return { why, over: textToColumnsOverwrites(s, R, o, at, lines), split: `${lines.map((x) => shortText(JSON.stringify(x))).join()} ${contentsIn(s, R)}`, out, isCut: lines.some((x) => x.parts.length > 1) };
      };
      const first = plan();
      if (first.why) return first.why;
      const go = (isCut: boolean) => {
        let n = 0;
        if (this.host.edit('Text to Columns', (sh) => { n = textToColumns(sh, R, o, at); }, () => ({ r1: at.row, c1: at.col, r2: at.row + R.r2 - R.r1, c2: at.col + Math.max(0, n - 1) })) === false) return;
        this.host.flash(n > 1 ? `Split into ${n} columns.` : isCut ? 'Split, with one column kept: the others are set to Skip.' : 'Nothing was split: no delimiter was found in the cells.');
      };
      // cells to the right that hold something (a structure too) are replaced only when asked, as in Excel
      if (!first.over) { go(first.isCut); return undefined; }
      // (asked again when those cells, which more text in the source makes wider, were changed while the question was open)
      const question = (now: ReturnType<typeof plan>, changed = false): void => { const before = shownIn(s, now.out); void askChoice('Text to Columns', `${changed ? 'The cells to split were changed meanwhile, and there' : 'There'}'s already data here. Do you want to replace it?`, [{ value: 'ok', label: 'Replace', primary: true }, { value: 'cancel', label: 'Cancel' }], 'cancel')
        .then((c) => {
          if (c !== 'ok') return;
          const gone = whyAway(this.host, s);
          if (gone) { this.host.flash(`Text to Columns was not done: ${gone}.`, 6000); return; }
          const next = plan(), other = next.split !== now.split;
          if (next.why) this.host.flash(next.why, 6000);
          else if (next.over && (other || shownIn(s, next.out) !== before)) question(next, other);
          else if (other) this.host.flash('Text to Columns was not done: the cells to split were changed meanwhile.', 6000);
          else go(next.isCut);
        }); };
      question(first);
      return undefined;
    });
    open(w, null);
  }

  // ---------------------------------------------------------------- Remove Duplicates

  /** Remove Duplicates: rows that repeat an earlier row in the ticked columns go, and the rows below move up. */
  removeDuplicates(): void {
    const v = this.view;
    const s = v.sheet;
    if (!s || s.dashboard) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    const t = this.host.table();
    if (!t) { this.host.flash(SHEET_REASONS['remove-duplicates']); return; }
    const all: Range = { ...t.data, r1: t.header ?? t.data.r1 };
    const w = windowOf('Remove Duplicates', 'sd-dups', 'Remove Duplicates', () => whyAway(this.host, s));
    const header = check('My data has headers', t.header !== null);
    const list = el('div', 'sd-cols');
    const boxes: HTMLInputElement[] = [];
    const names = () => {
      list.replaceChildren();
      boxes.length = 0;
      for (let c = all.c1; c <= all.c2; c++) {
        const name = header.box.checked ? s.shownText(all.r1, c) || `Column ${colName(c)}` : `Column ${colName(c)}`;
        const b = check(name, true);
        b.box.value = String(c);
        boxes.push(b.box);
        list.append(b.row);
      }
    };
    header.box.addEventListener('change', names);
    names();
    const selAll = button('Select All'), none = button('Unselect All');
    selAll.addEventListener('click', () => boxes.forEach((b) => { b.checked = true; }));
    none.addEventListener('click', () => boxes.forEach((b) => { b.checked = false; }));
    const btns = el('div', 'cp-buttons');
    btns.append(selAll, none);
    addInfo(w.form.querySelector('h2'), `In ${rangeName(all)}: rows whose checked columns match an earlier row (case-insensitive; structures compared by SMILES) are removed.`);
    w.form.append(btns, header.row, list);
    w.onOk(() => {
      const cols = boxes.filter((b) => b.checked).map((b) => Number(b.value));
      if (!cols.length) return 'Select at least one column.';
      let got: ReturnType<typeof removeDuplicates> = { removed: 0, kept: 0 };
      if (this.host.edit('Remove Duplicates', (sh) => { got = removeDuplicates(sh, all, cols, header.box.checked); }) === false) return;
      if (got.merged) return `${rangeName(got.merged)} is merged, so the rows can't move up. Unmerge it first (Home ▸ Merge), then remove the duplicates.`;
      // (rows still being worked out match nothing yet, so they are kept: say so)
      const waiting = got.busy ? ` ${got.busy} row${got.busy === 1 ? ' was' : 's were'} still calculating and kept; run Remove Duplicates again when they finish.` : '';
      this.host.flash((got.removed ? `${got.removed} duplicate row${got.removed === 1 ? '' : 's'} found and removed; ${got.kept} unique row${got.kept === 1 ? '' : 's'} remain.` : 'No duplicate rows found.') + waiting, 8000);
      return undefined;
    });
    open(w, null);
  }

  // ---------------------------------------------------------------- Flash Fill

  /** Flash Fill (Ctrl+E): fill the active column the way the examples typed in it were made from their rows. */
  flashFill(): void {
    const v = this.view;
    const s = v.sheet;
    if (!s || s.dashboard) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    const { r, c } = v.sel.active;
    // the table beside the column: its rows, and the columns of text in them
    const region = s.currentRegion(r, c);
    const text = (rr: number, cc: number) => (s.cell(rr, cc)?.structure ? '' : s.shownText(rr, cc));
    const sources: number[] = [];
    for (let cc = region.c1; cc <= region.c2; cc++) if (cc !== c) sources.push(cc);
    if (!sources.length) { this.host.flash('Flash Fill works beside a table: type an example or two next to the data, then press Ctrl+E.', 7000); return; }
    const filled = (rr: number) => text(rr, c) !== '';
    // a cell that holds something showing no text (a drawn structure, a formula giving "") is
    // neither an example nor a cell to fill: Flash Fill only fills empty cells, as in Excel
    // (review: it took drawn structures for empty cells and typed over them)
    const covered = (rr: number) => { const m = s.mergeAt(rr, c); return !!m && (m.r1 !== rr || m.c1 !== c); };
    const holds = (rr: number) => {
      const x = s.cell(rr, c);
      // (a property column's formula, or a cell covered by a merge, counts as holding something too)
      return !!(x?.structure || x?.compound || s.effectiveInput(rr, c) || s.value(rr, c) !== null) || covered(rr);
    };
    const examples: { row: string[]; out: string }[] = [];
    const empty: number[] = [], given: number[] = [];
    for (let rr = region.r1; rr <= region.r2; rr++) {
      const srcRow = sources.map((cc) => text(rr, cc));
      if (!srcRow.some(Boolean)) continue;
      if (filled(rr)) { examples.push({ row: srcRow, out: text(rr, c) }); given.push(rr); }
      else if (!holds(rr) && !s.spillOwner.has(keyOf(rr, c))) empty.push(rr);
    }
    // the first row is a header when its example can't be made from its row and the others can
    if (examples.length > 1 && filled(region.r1)) {
      const rest = examples.slice(1);
      if (flashFill(rest, []) && !flashFill(examples, [])) { examples.shift(); given.shift(); }
    }
    if (!examples.length) { this.host.flash('Type what you want in the first cell of the column (an example), then press Ctrl+E.', 7000); return; }
    if (!empty.length) { this.host.flash('There are no empty cells in the column to fill.'); return; }
    const got = flashFill(examples, empty.map((rr) => sources.map((cc) => text(rr, cc))));
    if (!got) { this.host.flash('Flash Fill couldn\'t see a pattern in the examples. Type another example or two and press Ctrl+E again.', 7000); return; }
    const fills = empty.map((rr, i) => ({ rr, t: got.values[i] })).filter((x) => x.t !== null);
    if (!fills.length) { this.host.flash('The pattern doesn\'t fit the other rows.'); return; }
    if (this.host.edit('Flash Fill', (sh) => {
      // text that would read as a formula is kept as text, and so is a code that would read as a date (2031-04-5) where the examples are text
      const codes = given.every((rr) => typeof s.value(rr, c) === 'string');
      for (const { rr, t } of fills) sh.setTyped(rr, c, readTyped(t!).formula || (codes && readDateTime(t!, true)) ? `'${t}` : t!);
    }, () => ({ r1: fills[0].rr, c1: c, r2: fills[fills.length - 1].rr, c2: c })) === false) return;
    const named = got.describe.replace(/column (\d+)/g, (_, n) => `column ${colName(sources[Number(n) - 1])}`);
    this.host.flash(`Flash Fill: ${fills.length} cell${fills.length === 1 ? '' : 's'} filled (${named}). Undo reverses them.`, 8000);
  }

  // ---------------------------------------------------------------- sort with several levels

  /** Custom Sort: sort the table by several columns in turn, each smallest first, largest first or in a list's order. */
  sortDialog(): void {
    const v = this.view;
    const s = v.sheet;
    if (!s || s.dashboard) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    const t = this.host.table();
    if (!t) { this.host.flash(aboveTable(s, v.sel.range) ? SORT_ABOVE : SHEET_REASONS['custom-sort'], 8000); return; }
    if (t.data.r2 < t.data.r1) { this.host.flash('There are no rows of data to sort.'); return; }
    const all: Range = { ...t.data, r1: t.header ?? t.data.r1 };
    const w = windowOf('Sort', 'sd-sort', 'Sort', () => whyAway(this.host, s));
    const header = check('My data has headers', t.header !== null);
    const caseBox = check('Case sensitive');
    const across = check('Sort left to right (sort the columns, by rows)');
    const filtered = s.filteredRows(all) > 0;
    const hiddenToo = check('Sort rows hidden by the filter too');
    type Level = { key: HTMLSelectElement; order: HTMLSelectElement; custom: HTMLInputElement; line: HTMLElement };
    const levels: Level[] = [];
    const list = el('div', 'sd-levels');
    /** The key a level starts with: the active cell's, then the next one along, as Excel offers it. */
    const defaultKey = (sel: HTMLSelectElement, i: number): string => {
      if (i) return sel.options[Math.min(sel.options.length - 1, i)]?.value ?? sel.value;
      return String(across.box.checked ? Math.min(Math.max(v.sel.active.r, all.r1), all.r2) : Math.min(Math.max(v.sel.active.c, all.c1), all.c2));
    };
    const keyOptions = (sel: HTMLSelectElement) => {
      const was = sel.value;
      sel.replaceChildren();
      if (across.box.checked) for (let r = all.r1; r <= all.r2; r++) sel.add(new Option(`Row ${r + 1}`, String(r)));
      else for (let c = all.c1; c <= all.c2; c++) {
        const h = header.box.checked ? s.shownText(all.r1, c) : '';
        sel.add(new Option(h ? `${h} (${colName(c)})` : `Column ${colName(c)}`, String(c)));
      }
      if ([...sel.options].some((o) => o.value === was)) sel.value = was;
    };
    const redraw = () => {
      list.replaceChildren(...levels.map((l, i) => {
        (l.line.firstChild as HTMLElement).textContent = i ? 'Then by' : 'Sort by';
        return l.line;
      }));
    };
    let picked = 0;
    const addLevel = (from?: Level) => {
      if (levels.length >= 64) return;
      const line = el('div', 'sd-level');
      const key = el('select');
      key.setAttribute('aria-label', 'Column');
      keyOptions(key);
      const order = el('select');
      order.setAttribute('aria-label', 'Order');
      order.add(new Option('Smallest to largest (A to Z)', 'asc'));
      order.add(new Option('Largest to smallest (Z to A)', 'desc'));
      order.add(new Option('Custom list…', 'custom'));
      const custom = el('input');
      custom.placeholder = 'Low, Medium, High';
      custom.setAttribute('aria-label', 'Custom order, separated by commas');
      custom.hidden = true;
      order.addEventListener('change', () => { custom.hidden = order.value !== 'custom'; if (!custom.hidden) custom.focus(); });
      if (from) { key.value = from.key.value; order.value = from.order.value; custom.value = from.custom.value; custom.hidden = from.custom.hidden; }
      else if (levels.length) {
        // the next column along, as Excel offers it
        const next = key.options[Math.min(key.options.length - 1, levels.length)];
        if (next) key.value = next.value;
      } else key.value = defaultKey(key, 0);
      line.append(el('span', 'sd-level-name'), key, order, custom);
      const level: Level = { key, order, custom, line };
      line.addEventListener('focusin', () => { picked = levels.indexOf(level); for (const l of levels) l.line.classList.toggle('on', l === level); });
      levels.push(level);
      redraw();
    };
    addLevel();
    const add = button('Add Level'), del = button('Delete Level'), copy = button('Copy Level'), up = button('▲', '', 'Move the level up'), down = button('▼', '', 'Move the level down');
    add.addEventListener('click', () => addLevel());
    copy.addEventListener('click', () => addLevel(levels[picked] ?? levels[levels.length - 1]));
    del.addEventListener('click', () => { if (levels.length > 1) { levels.splice(Math.min(picked, levels.length - 1), 1); picked = 0; redraw(); } });
    const move = (d: number) => {
      const j = picked + d;
      if (j < 0 || j >= levels.length) return;
      [levels[picked], levels[j]] = [levels[j], levels[picked]];
      picked = j;
      redraw();
    };
    up.addEventListener('click', () => move(-1));
    down.addEventListener('click', () => move(1));
    const bar = el('div', 'cp-buttons');
    bar.append(add, del, copy, up, down);
    header.box.addEventListener('change', () => levels.forEach((l) => keyOptions(l.key)));
    // the options mean something else left to right (rows, not columns), so each level starts again
    across.box.addEventListener('change', () => levels.forEach((l, i) => { keyOptions(l.key); l.key.value = defaultKey(l.key, i); }));
    w.form.append(bar, list, header.row, caseBox.row, across.row);
    // (only where a filter hides rows; columns sorted left to right move whole, hidden rows and all)
    if (filtered) {
      w.form.append(hiddenToo.row);
      across.box.addEventListener('change', () => { hiddenToo.box.disabled = across.box.checked; });
    }
    w.onOk(() => {
      const keys = levels.map((l) => ({
        col: Number(l.key.value),
        descending: l.order.value === 'desc' || undefined,
        custom: l.order.value === 'custom' ? l.custom.value.split(',').map((x) => x.trim()).filter(Boolean) : undefined,
      }));
      if (keys.some((k) => k.custom && !k.custom.length)) return 'Type the custom order, separated by commas (Low, Medium, High).';
      const byCols = across.box.checked;
      // the header row (or, left to right, nothing: Excel's headers are only for top to bottom)
      const R: Range = byCols ? all : { ...all, r1: header.box.checked ? all.r1 + 1 : all.r1 };
      if (byCols ? R.c2 <= R.c1 : R.r2 <= R.r1) return byCols ? 'There is only one column to sort.' : 'There is only one row to sort.';
      if (s.sortStopped(R, byCols)) return SORT_MERGED;
      const opts = { caseSensitive: caseBox.box.checked, byColumns: byCols, filteredToo: hiddenToo.box.checked };
      const moved = R.r2 - R.r1 + 1 - (opts.filteredToo ? 0 : s.filteredRows(R));
      const go = () => {
        if (this.host.edit('Sort', (sh) => sh.sort(R, keys, opts)) === false) return;
        this.host.flash(`Sorted ${byCols ? `${R.c2 - R.c1 + 1} columns` : rowCount(moved)} by ${keys.length} level${keys.length === 1 ? '' : 's'}.`);
      };
      // (values still being calculated are waited for, as Sort Smallest to Largest does: the rows would be sorted without them)
      const ready = this.host.sortReady?.(s, keys.map((k) => (byCols ? { ...R, r1: k.col, r2: k.col } : { ...R, c1: k.col, c2: k.col }))) ?? true;
      if (ready === true) go();
      else void ready.then((ok) => {
        if (!ok) return;
        const away = whyAway(this.host, s);
        if (away) this.host.flash(`The cells were not sorted: ${away}.`, 8000);
        else go();
      });
      return undefined;
    });
    open(w, levels[0].key);
  }

  // ---------------------------------------------------------------- Advanced Filter

  /** Advanced Filter: rows that pass the tests in a criteria block, filtered in place or copied elsewhere. */
  advancedFilter(): void {
    const v = this.view;
    const s = v.sheet;
    if (!s || s.dashboard) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    const t = this.host.table();
    const listRange = t ? { ...t.data, r1: t.header ?? t.data.r1 } : null;
    const w = windowOf('Advanced Filter', 'sd-adv', 'Apply Filter', () => whyAway(this.host, s));
    const action = radios('sd-adv-action', 'Action', [['place', 'Filter the list, in place'], ['copy', 'Copy to another location']], 'place');
    const list = el('input');
    list.value = listRange ? absName(listRange) : '';
    list.placeholder = 'e.g. $A$1:$D$40';
    const crit = el('input');
    crit.placeholder = 'e.g. $H$1:$I$3';
    const to = el('input');
    to.placeholder = 'e.g. $K$1';
    const toRow = row('Copy to', to);
    const unique = check('Unique records only');
    w.form.append(action.box, row('List range', list), row('Criteria range', crit), toRow, unique.row);
    addInfo(w.form.querySelector('h2'), 'Criteria: column headers from the list with tests below (>50, <>THF, Pd* for “begins with”, = for blank). Tests in one row must all pass (AND); separate rows are alternatives (OR). A formula under a new header (=B2>AVERAGE($B$2:$B$40)) tests each row.');
    const sync = () => {
      to.disabled = action.value() !== 'copy';
      toRow.classList.toggle('ask-off', to.disabled);
    };
    for (const r of action.inputs.values()) r.addEventListener('change', sync);
    sync();
    // (`agreed`: the block of cells in use the person said to write over, and what they held)
    const run = (agreed: string): string | false | void => {
      const typed = readRange(list.value);
      // (whole rows: the columns in use, not 16,384 empty ones copied for each)
      const L = typed && typed.c1 === 0 && typed.c2 === MAX_COLS - 1 ? { ...typed, c2: s.clipToValues(typed)?.c2 ?? 0 } : typed;
      if (!L || L.r2 <= L.r1) return 'Enter the list range: its header row and the rows under it (such as $A$1:$D$40).';
      const C = crit.value.trim() ? readRange(crit.value) : null;
      if (crit.value.trim() && (!C || C.r2 <= C.r1)) return 'The criteria range needs a header row and at least one row of tests under it.';
      const copy = action.value() === 'copy';
      const dest = copy ? readCell(to.value.replace(/:.*$/, '')) : null;
      if (copy && !dest) return 'Enter a cell to copy the rows to (such as $K$1).';
      if (dest && copyMeetsList(dest, L)) return 'Copy the rows somewhere clear of the list.';
      const odd = unmatchedCriterion(s, { list: L, criteria: C });
      if (odd) return `The criteria heading ${odd.heading ? `“${odd.heading}” ` : ''}in ${cellName(odd.row, odd.col)} ${odd.heading ? 'does not match a column of the list' : 'is empty'}. Use a heading from the list’s first row.`;
      let got = { shown: 0, total: 0 };
      try {
        if (dest) {
          const pass = advancedRows(s, { list: L, criteria: C, unique: unique.box.checked, copyTo: dest });
          if (!fitsOnSheet({ r1: dest.row, c1: dest.col, r2: dest.row + pass.length, c2: dest.col + L.c2 - L.c1 })) {
            return 'The copied rows do not fit on the sheet: choose a cell further up or to the left.';
          }
          const under = copyUnderMerge(s, { list: L, criteria: C, copyTo: dest }, pass);
          if (under) return `${rangeName(under)} is merged, so a value copied there would be hidden. Unmerge it first (Home ▸ Merge) or choose another cell to copy to.`;
          const block = rangeName({ r1: dest.row, c1: dest.col, r2: dest.row + pass.length, c2: dest.col + L.c2 - L.c1 });
          // (what is there is read only where the copy would cover something: the block can be a whole sheet)
          const covers = extractCovers(s, { list: L, criteria: C, copyTo: dest }, pass.length);
          const others = extractsReplaced(s, { list: L, criteria: C, copyTo: dest }, pass.length);
          const typed = extractChanged(s, { list: L, criteria: C, copyTo: dest }, pass.length);
          const held = !covers ? '' : [block, ...[{ r1: dest.row, c1: dest.col, r2: dest.row + pass.length, c2: dest.col + L.c2 - L.c1 }, ...(typed ? [typed] : []), ...others].map((x) => shownIn(s, x))].join(' ');
          if (covers && held !== agreed) {
            void ask('Replace the cells?', [], { ok: 'Replace', note: `The copied rows would overwrite existing cell data (${block}).${typed ? ` The earlier copy there (${rangeName(typed)}) would be cleared, with what was typed in it since.` : ''}${others.length ? ` The earlier copy they cover part of (${others.map(rangeName).join(', ')}) would be cleared.` : ''} Replace it?` }).then((ok) => {
              if (!ok || !w.d.isConnected) return;
              const gone = whyAway(this.host, s), msg = gone ? `Advanced Filter was not done: ${gone}.` : run(held);
              if (msg) w.fail(msg); else if (msg !== false) w.close();
            });
            return false;
          }
        }
        if (this.host.edit('Advanced Filter', (sh) => { got = applyAdvancedFilter(sh, { list: L, criteria: C, unique: unique.box.checked, copyTo: dest }); },
          dest ? () => ({ r1: dest.row, c1: dest.col, r2: dest.row + got.shown, c2: dest.col + L.c2 - L.c1 }) : undefined) === false) return undefined;
      } catch (e) {
        if (e instanceof WildcardTooLong) return `${e.message}. Use fewer * in the criteria range.`;
        throw e;
      }
      this.host.flash(copy ? `Copied ${got.shown} of ${rowCount(got.total)}.` : `${rowsShow(got.shown, got.total)} Data ▸ Clear shows them all again.`, 6000);
      return undefined;
    };
    w.onOk(() => run(''));
    open(w, crit);
  }

  /** Data > Clear: show every row of the table again (after a filter in place). */
  clearFilter(): void {
    const v = this.view;
    const s = v.sheet;
    if (!s) return;
    const t = this.host.table();
    // the filter's own block when it has one: rows an Advanced Filter hid in place are hidden by hand, not by its conditions
    const R = s.filter ? { ...s.filter.range, r2: Math.max(s.filter.range.r2, s.filterRows()?.r2 ?? 0) } : t ? { ...t.data, r1: t.header ?? t.data.r1 } : { r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 };
    // the table's own rows too, when it is not the filter's (a list an Advanced Filter hid rows of in place)
    const T = s.filter && t ? { ...t.data, r1: t.header ?? t.data.r1 } : null;
    // (a row in both blocks is counted once)
    const was = [...s.hiddenRows.keys()].filter((r) => (r >= R.r1 && r <= R.r2) || (T !== null && r >= T.r1 && r <= T.r2)).length;
    const conditions = s.filter ? Object.keys(s.filter.conditions).length : 0;
    if (this.host.edit('Clear Filter', (sh) => {
      if (sh.filter) for (const c of Object.keys(sh.filter.conditions)) sh.setCondition(Number(c), null);
      showAllRows(sh, R);
      if (T) showAllRows(sh, T);
    }) === false) return;
    this.host.flash(was ? `${was} hidden row${was === 1 ? '' : 's'} show again.` : conditions ? 'The filter is cleared.' : 'No rows are hidden here.');
  }

  // ---------------------------------------------------------------- freeze panes and split

  /** View > Sheet > Freeze Panes ▾ */
  freezeMenu(x: number, y: number): void {
    const s = this.view.sheet;
    if (!s) return;
    const frozen = s.frozen.rows > 0 || s.frozen.cols > 0;
    popupMenu(x, y, [
      [frozen ? 'Unfreeze Panes' : 'Freeze Panes', () => this.freeze(frozen ? 'off' : 'cell')],
      ['Freeze Top Row', () => this.freeze('row')],
      ['Freeze First Column', () => this.freeze('col')],
    ]);
  }

  /**
   * Freeze Panes: the rows above and the columns left of the active cell stay in view (or, with a
   * split window, those of the split); Freeze Top Row and Freeze First Column; or unfreeze. As in
   * Excel, on a sheet scrolled down or across the frozen part starts at the top left cell in view.
   */
  freeze(how: 'cell' | 'row' | 'col' | 'off'): void {
    const v = this.view;
    const s = v.sheet;
    if (!s || s.dashboard) return;
    let rows = 0, cols = 0, top = 0, left = 0;
    if (how === 'cell') {
      ({ rows, cols, top, left } = v.freezePlace());
      if (!rows && !cols) { this.host.flash('Select the cell below the rows and right of the columns to keep in view, then Freeze Panes.', 6000); return; }
    } else if (how === 'row') {
      // (as Excel: the top row in view, and the column in view at the left)
      top = v.viewTopLeft().r;
      rows = top + 1;
    } else if (how === 'col') {
      left = v.viewTopLeft().c;
      cols = left + 1;
    }
    // (a cell out of view above the window freezes from row 1, which may leave no room to scroll)
    if (!v.roomToFreeze(rows, cols, top, left)) { this.host.flash('Freezing here would fill the window with frozen rows and columns. Scroll so the cell is in view, select a cell higher in the window, then Freeze Panes, or use Split.', 8000); return; }
    const place = v.keepPlaceForFreeze(rows, cols);
    if (this.host.edit(how === 'off' ? 'Unfreeze Panes' : 'Freeze Panes', (sh) => { sh.setSplit(null); sh.setFrozen(rows, cols, top, left); }) === false) return;
    place();
    if (how === 'off') { this.host.flash('Panes unfrozen.'); return; }
    const parts = [rows ? (rows - top === 1 ? `row ${top + 1}` : `rows ${top + 1}–${rows}`) : '', cols ? (cols - left === 1 ? `column ${colName(left)}` : `columns ${colName(left)}–${colName(cols - 1)}`) : ''].filter(Boolean);
    const one = parts.length === 1 && !/^(rows|columns) /.test(parts[0]);
    this.host.flash(`Frozen: ${parts.join(' and ')} ${one ? 'stays' : 'stay'} in view as you scroll.`);
  }

  /** View > Sheet > Split: split the window above and left of the active cell into panes that scroll on their own (again to take it away). */
  toggleSplit(): void {
    const v = this.view;
    const s = v.sheet;
    if (!s || s.dashboard) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    if (s.split) { v.splitAt(0, 0); return; }
    let { r, c } = v.sel.active;
    // from the top left cell, Excel splits the window in four through its middle
    if (!r && !c) { r = Math.max(1, Math.floor(v.visibleRows() / 2)); c = Math.max(1, Math.floor(v.visibleCols() / 2)); }
    v.splitAt(r, c);
    this.host.flash('Split: each pane scrolls separately. Drag the bar to move the split; double-click it or click Split again to remove it.', 8000);
  }
}
