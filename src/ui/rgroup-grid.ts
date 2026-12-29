// Chemistry ▸ Polymers and R-Groups ▸ R-Group Table…'s table: the table as it will stand on the canvas, filled in
// right there. One row per compound, one column per R group, then calculated and custom columns. Rows and columns are
// added with the + at their end, and moved, inserted and deleted from the grip at their start. Cells pasted from Excel
// (tabs and new lines) fill it from the cell pasted into.

import { addInfo } from './info-tip';
import { copyWasRefused } from '../io/clipboard';
import { isCellBlock, withoutTrailingBlanks } from './paste-cells';
import { popupHost } from './popup-host';
import { showContextMenu, type MenuItem } from './context-menu';
import { dragRow, moved } from './row-drag';
import { parseDelimited } from '../sheet/csv';
import { runsHtml as runsAsHtml } from '../text/html';
import type { TextRun } from '../model';
import { CALCULATED_COLUMNS, CUSTOM_MAX, NAME_MAX, calculatedRuns, columnKeys, seriesNumbers, type RGroupColumn, type RGroupRow, type RowMass } from '../chem/rgroup';
import { onOneLine } from '../text/one-line';
import { groupGiven, groupText, isDrawnGroup, type DrawnGroup, type GroupValue } from '../chem/rgroup-draw';

/** What the table asks of the window it is in: drawing a group, pictures and calculated values. */
export interface RGroupGridHost {
  /** Draw what R group `label` is, starting from what is there; null when canceled. */
  draw?(label: string, start: { group?: DrawnGroup; typed?: string }): Promise<DrawnGroup | null>;
  /** Why the groups of a label can't be drawn, or null. */
  cantDraw?(label: string): string | null;
  /** A drawn group as it stands in the table. */
  picture?(group: DrawnGroup): HTMLElement;
  /** The whole structure of a compound, shown when the pointer rests on its row; null for none. */
  preview?(values: GroupValue[]): HTMLElement | null;
  /** The formula and masses of each of these compounds, for the calculated columns; null when they can't be had just now. */
  calculate?(rows: GroupValue[][]): Promise<RowMass[] | null>;
}

/** Runs in the table's own font and size. */
const runsHtml = (runs: readonly TextRun[]) => runsAsHtml(runs, { font: null, defaultSize: null });

/** How long the pointer rests on a row before its structure shows, and the typing before the formulas follow (ms). */
export const PREVIEW_AFTER = 1000, CALCULATE_AFTER = 250;

/** The most compounds the table takes. */
export const ROWS_MAX = 1000;

/** The custom columns taken off the table that + still offers. */
const HIDDEN_MAX = 8;

const PENCIL = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><path d="M2.5 13.5l.8-3.2 7.6-7.6 2.4 2.4-7.6 7.6zM9.4 4.2l2.4 2.4"/></svg>';
const dots = (across: boolean) => `<svg viewBox="0 0 ${across ? '14 8' : '8 14'}" width="${across ? 14 : 8}" height="${across ? 8 : 14}" aria-hidden="true" fill="currentColor">${[2.5, 7, 11.5].flatMap((a) => [2, 6].map((b) => `<circle cx="${across ? a : b}" cy="${across ? b : a}" r="1.1"/>`)).join('')}</svg>`;

export interface RGroupGrid {
  el: HTMLElement;
  /** The rows with anything filled in, in order. */
  read(): RGroupRow[];
  /** The columns after the R groups: those on the table (`on`) in order, then those taken off it. */
  columns(): RGroupColumn[];
}

/** A label or cell to compare: R₁, R¹, r1 and R 1 all read as R1. */
const plain = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s_^{}=:]/g, '').replace(/[′’]/g, '\'');
/** What the column of compound numbers is called. */
const NO_WORD = /^(?=.)(?:compound|compd|cmpd|cpd|comp|entry|product|example|structure|name|code)?(?:no|nr|num|number|id|#)?s?\.?$/;
/** A compound's own number: 1a, 12, a, iv. */
const NUMBERED = /\d|^[a-z]$|^[ivxl]+$/;
/** Those of these words that say so wherever the column is (a Name or a Structure further on may be a column of its own). */
const NO_ANYWHERE = /^(?:compound|compd|cmpd|cpd|entry)(?:no|nr|num|number|id|#)?s?\.?$|^(?:no|nr|num|number|#)\.?$/;
/** A label that names a place (R1, R2, R'), not a group a compound could have there (Ar, X). */
const PLACE = /^(?:r|ar|x|y|z)[\d']+$/;
/** What a column after the R groups is called. */
const RESULT_WORD = /^(?:isolated)?(?:yield|conversion|conv|ee|er|de|dr|m\.?p|mw|mass|formula|smiles|notes?|comments?|temp|temperature|time)(?![a-z])/;

/**
 * Whether the first pasted line (its first cell in column `col0`, 0 the compound numbers) is the table's header,
 * not a compound. A group can read just as its column's label does (Ar in an Ar column), so matching one
 * label isn't enough: the No. cell must be called No., Compound and so on, or two or more R columns match,
 * or the label is a numbered place (R1), or a further column is named (Yield). A line with a compound's
 * number is never the header.
 */
export function isHeader(line: readonly string[], labels: readonly string[], col0: number): boolean {
  const cells = line.map(plain), want = labels.map(plain);
  const no = col0 === 0 ? cells[0] : '';
  if (cells.length === want.length && (cells.length > 1 || PLACE.test(want[0])) && cells.every((c, k) => c === want[k])) return true;
  const landing = want.map((l, k) => [cells[k + 1 - col0], l] as const).filter(([c]) => c);
  const match = landing.filter(([c, l]) => c === l);
  // (a lone s is a compound numbered S)
  // (the R groups may come in any order: they are placed by their names)
  if (no && no !== 's' && NO_WORD.test(no)) return cells.some((c) => c && want.includes(c));
  // (R1 in the first cell is that label, not a compound's number)
  if ((!NUMBERED.test(no) || want.includes(no)) && want.every((l) => PLACE.test(l) && cells.includes(l))) return true;
  // (nor with labels that say no place, X and R: every one of them there, in another order)
  // (in the columns of the groups only, with nothing in the numbers' column: a compound's number or a result can be X too)
  const from = Math.max(0, 1 - col0), span = cells.slice(from, from + want.length);
  if (!no && want.length > 1 && new Set(want).size === want.length && want.every((l) => l && span.includes(l))) return true;
  if (NUMBERED.test(no) || !match.length || match.length < landing.length) return false;
  return match.length > 1 || PLACE.test(match[0][1]) || cells.slice(labels.length + 1 - col0).some((c) => RESULT_WORD.test(c));
}

/** What a column the table calculates is called (not a bare Mass, which may be the amount weighed). */
const CALCULATED_WORD = /^(?:(?:molecular|mol\.?)(?:formula|weight|wt\.?|mass)|formula|m\.?w\.?|exactmass|monoisotopicmass)(?:\((?:g\/mol|da|calcd?\.?)\))?$/;
/** A heading without what follows in brackets: yield for Yield (%). */
const unbracketed = (s: string) => { const p = plain(s), at = p.indexOf('('); return at > 0 ? p.slice(0, at) : p; };

interface Row { id: number; number: string; values: GroupValue[]; own: ReadonlyMap<number, string> }
interface Col { id: number; is: RGroupColumn }
interface State { rows: Row[]; cols: Col[] }
/** A row as it stands in the page: kept while its Row is the same one, so a long table isn't drawn again for one change. */
interface Drawn { tr: HTMLTableRowElement; row: Row; cols: string; no: HTMLInputElement; calc: { td: HTMLElement; kind: keyof typeof CALCULATED_COLUMNS }[]; calcFor: string; name(i: number): void; at: number }

export function rGroupGrid(labels: readonly string[], start: readonly RGroupRow[], host: RGroupGridHost = {}, columns: readonly RGroupColumn[] = []): RGroupGrid {
  let nextId = 1;
  const startKeys = columnKeys(columns);
  let cols: Col[] = columns.map((c) => ({ id: nextId++, is: { ...c } }));
  const blankRow = (): Row => ({ id: nextId++, number: '', values: labels.map(() => ''), own: new Map() });
  let rows: Row[] = start.map((r) => ({ id: nextId++, number: r.number ?? '', values: labels.map((_, k) => r.values[k] ?? ''), own: new Map(cols.flatMap((c, i): [number, string][] => { const v = startKeys[i] !== null ? r.own?.[startKeys[i]!] : undefined; return v ? [[c.id, v]] : []; })) }));
  while (rows.length < 3) rows.push(blankRow());
  const shown = () => cols.filter((c) => c.is.on);
  const filled = (r: Row) => r.values.some(groupGiven) || shown().some((c) => r.own.get(c.id)?.trim());
  /** Each compound's formula and masses, by its groups (they depend on nothing else while the window is open). */
  const masses = new Map<string, RowMass>();
  const drawnIds = new WeakMap<object, number>();
  const keyOf = (values: readonly GroupValue[]) => JSON.stringify(values.map((v) => { if (typeof v === 'string') return v; if (!drawnIds.has(v)) drawnIds.set(v, nextId++); return drawnIds.get(v); }));

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  /** A button's icon, read once: a long table has hundreds. */
  const icons = new Map<string, HTMLTemplateElement>();
  const icon = (html: string): Node => { let t = icons.get(html); if (!t) { t = make('template'); t.innerHTML = html; icons.set(html, t); } return t.content.cloneNode(true); };
  const button = (cls: string, title: string, html: string, run: (e: MouseEvent) => void) => { const b = make('button', cls); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.append(icon(html)); b.addEventListener('click', run); return b; };
  const wrap = make('div', 'rg-grid-wrap');
  const head = make('h3', 'rg-grid-title', 'Compounds');
  addInfo(head, 'This is the table as it will stand on the canvas. Each row is a compound. Type each group as you would label an atom (Me, Ph, OMe, CO₂Et, Cl, H), draw it with the pencil, or paste cells from Excel. The compounds are numbered on from the row above: type 2a in the first for 2a, 2b, 2c…, or a number in any row to go on from there. The + buttons add a row or a column. Drag the dots beside a row or column to move it, or click them for more. Formula, MW and Exact mass are calculated; fill in the others yourself, or later on the canvas. Rest the pointer on a row to see the whole structure. Enter goes to the next row, Ctrl+Enter creates the table and Ctrl+Z undoes.');
  const table = make('table', 'rg-grid');
  const scroll = make('div', 'rg-grid-scroll');
  table.setAttribute('aria-label', 'Compounds');
  /** A line under the table: what was not pasted, and why. */
  const note = make('p', 'rg-note');
  note.setAttribute('role', 'status');
  const say = (text: string) => { note.textContent = text; };

  // undo and redo of everything done here (all that is typed in a box in one go is one step)
  const past: State[] = [], future: State[] = [];
  const now = (): State => ({ rows, cols });
  const told = () => table.dispatchEvent(new CustomEvent('rg-change', { bubbles: true }));
  /** Change the rows or columns as one step to undo, and draw the table again with the cursor at `focus`. */
  const change = (to: Partial<State>, focus?: [row: number, col: string]) => {
    past.push(now());
    future.length = 0;
    say('');
    rows = to.rows ?? rows;
    cols = to.cols ?? cols;
    draw(focus);
    told();
  };
  const step = (from: State[], to: State[]) => {
    const s = from.pop();
    if (!s) return;
    to.push(now());
    const at = document.activeElement as HTMLElement | null, row = at?.closest('tr');
    const focus: [number, string] | undefined = at?.dataset.at ? [row?.parentElement === body ? rows[row.sectionRowIndex].id : 0, at.dataset.at] : undefined;
    ({ rows, cols } = s);
    say('');
    draw(focus);
    told();
  };

  /** What each text box shows while it isn't typed in, by its box. */
  const looks = new WeakMap<HTMLInputElement, (v: string, box: HTMLInputElement) => TextRun[]>();
  const show = (box: HTMLInputElement) => {
    const at = box.previousElementSibling!;
    if (document.activeElement === box) at.textContent = box.value || box.placeholder;
    else {
      const runs = looks.get(box)!(box.value, box).filter((r) => r.text);
      if (runs.length) at.innerHTML = runsHtml(runs); else at.textContent = '';
    }
  };
  /** A box that reads as the table's own text until it is typed in: `set` keeps what is typed. */
  const textBox = (value: string, label: string, look: (v: string, box: HTMLInputElement) => TextRun[], set: (v: string) => void): HTMLElement => {
    const el = make('span', 'rg-text'), at = make('span', 'rg-show'), box = make('input');
    at.setAttribute('aria-hidden', 'true');
    box.type = 'text';
    box.value = value;
    box.spellcheck = false;
    box.setAttribute('aria-label', label);
    looks.set(box, look);
    let before: State | null = null, was = value;
    box.addEventListener('focus', () => { before = now(); was = box.value; show(box); });
    const typed = () => {
      // (one step to undo for all that is typed in a box in one go)
      if (before && box.value !== was) { past.push(before); future.length = 0; before = null; }
      set(box.value);
      show(box);
      refresh();
    };
    box.addEventListener('input', typed);
    box.addEventListener('blur', () => { before = null; show(box); });
    el.append(at, box);
    show(box);
    return el;
  };
  const setRow = (id: number, to: (r: Row) => Partial<Row>) => { rows = rows.map((r) => (r.id === id ? { ...r, ...to(r) } : r)); const p = parts.get(id); if (p) p.row = rowOf(id); };
  const rowOf = (id: number) => rows.find((r) => r.id === id)!;
  const formula = (text: string): TextRun[] => [{ text, formula: true }];

  /** The numbers the rows have now: a blank row between compounds has none, the blank ones after the last go on from it. */
  const numbersNow = (): string[] => {
    const last = rows.map(filled).lastIndexOf(true);
    const counted = rows.filter((r, i) => i > last || filled(r)), given = counted.filter(filled).length;
    const typed = counted.map((r) => r.number);
    // (a number typed in a blank row takes none from the compounds: the table won't have it)
    const all = [...seriesNumbers(typed.slice(0, given)), ...seriesNumbers(typed).slice(given)];
    let k = 0;
    return rows.map((r) => (counted[k] === r ? all[k++] : ''));
  };
  /** The rows in the page, by their ids. */
  let parts = new Map<number, Drawn>();
  /** The numbers, blank rows and calculated cells after something changed (only those that did are written). */
  const refresh = () => {
    const numbers = numbersNow();
    rows.forEach((r, i) => {
      const p = parts.get(r.id)!;
      p.tr.classList.toggle('rg-blank', !filled(r));
      if (p.no.placeholder === numbers[i]) return;
      p.no.placeholder = numbers[i];
      show(p.no);
    });
    calculated();
    clearTimeout(calcTimer);
    calcTimer = window.setTimeout(() => void calculate(), CALCULATE_AFTER);
  };

  // the calculated columns, a moment after the typing stops
  let calcTimer = 0;
  const asked = new Set<string>();
  const calculated = () => {
    for (const r of rows) {
      const p = parts.get(r.id)!;
      if (!p.calc.length) continue;
      const some = filled(r), key = keyOf(r.values);
      // (a compound with no group yet gets ? in the table, and so here)
      const m = !r.values.some(groupGiven) ? null : masses.get(key), now = `${some} ${m !== undefined} ${key}`;
      if (p.calcFor === now) continue;
      p.calcFor = now;
      for (const { td, kind } of p.calc) {
        // (what it was before stays, dimmed, until the new value is there)
        td.classList.toggle('rg-stale', some && m === undefined);
        if (some && m === undefined) continue;
        if (some) td.innerHTML = runsHtml(calculatedRuns(kind, m!)); else td.textContent = '';
        td.title = some && m === null ? 'Not calculated: a group is empty, is not recognized or could be anything, or a repeat group has no count.' : '';
      }
    }
  };
  const calculate = async () => {
    if (!host.calculate || !shown().some((c) => c.is.kind !== 'custom')) return;
    const want = new Map(rows.filter((r) => r.values.some(groupGiven)).map((r) => [keyOf(r.values), r.values] as const).filter(([k]) => !masses.has(k) && !asked.has(k)));
    if (!want.size) return;
    for (const k of want.keys()) asked.add(k);
    const got = await host.calculate([...want.values()]).catch(() => null);
    [...want.keys()].forEach((k, i) => { asked.delete(k); if (got) masses.set(k, got[i] ?? null); });
    if (got && table.isConnected) calculated();
  };

  const menu = (at: HTMLElement, items: MenuItem[]) => { hidePreview(); const r = at.getBoundingClientRect(); showContextMenu(r.left, r.bottom + 2, items, { run: () => {} }); };
  const nameGrip = (b: HTMLElement, title: string) => { b.title = `${title} (drag, or click for more)`; b.setAttribute('aria-label', title); };
  /** A grip: dragged it moves its row or column, clicked it opens a menu, and the arrow keys move it. */
  const grip = (across: boolean, title: string, of: () => HTMLElement, all: () => HTMLElement[], index: () => number, count: () => number, move: (from: number, to: number) => void, items: () => MenuItem[]) => {
    let down = [0, 0];
    const b = button(`rg-grip ${across ? 'rg-grip-col' : 'rg-grip-row'}`, title, dots(across), (e) => {
      // (not at the end of a drag, also one let go where it began; Enter and Space on it, which have no place, open it too)
      if (!e.detail || Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 4) menu(b, items());
    });
    nameGrip(b, title);
    b.setAttribute('aria-haspopup', 'menu');
    b.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; hidePreview(); dragRow(e, of(), all, move, across ? 'x' : 'y'); });
    b.addEventListener('keydown', (e) => {
      const to = e.key === (across ? 'ArrowLeft' : 'ArrowUp') ? index() - 1 : e.key === (across ? 'ArrowRight' : 'ArrowDown') ? index() + 2 : -1;
      if (to < 0 || to > count()) return;
      e.preventDefault();
      e.stopPropagation();
      move(index(), to);
    });
    return b;
  };

  // columns
  const colAt = (from: number, to: number, focus: string) => { const all = moved(shown(), from, to); change({ cols: [...all, ...cols.filter((c) => !c.is.on)] }, [0, focus]); };
  const putCol = (c: Col, at: number, focus: string) => { const all = shown().filter((x) => x.id !== c.id); all.splice(at, 0, { ...c, is: { ...c.is, on: true } }); change({ cols: [...all, ...cols.filter((x) => !x.is.on && x.id !== c.id)] }, [0, focus + c.id]); };
  const newCol = (at: number) => { if (!full()) putCol({ id: nextId++, is: { kind: 'custom', name: '', on: true } }, at, 'c'); };
  /** A column as it is now: its heading may have been typed since it was drawn. */
  const cur = (c: Col) => cols.find((x) => x.id === c.id) ?? c;
  const dropCol = (c: Col) => change({ cols: [...shown().filter((x) => x.id !== c.id), { ...c, is: { ...cur(c).is, on: false } }, ...cols.filter((x) => !x.is.on)] }, [0, 'add']);
  const full = () => shown().filter((c) => c.is.kind === 'custom').length >= CUSTOM_MAX;
  const nameOf = (c: Col) => (c.is.kind === 'custom' ? c.is.name.trim() || 'New column' : CALCULATED_COLUMNS[c.is.kind]);
  /** What is filled in first under a column. */
  const firstIn = (c: Col) => rows.map((r) => r.own.get(c.id)?.trim()).find(Boolean) ?? '';
  /** A column taken off the table as + names it: one without a heading by what is in it. */
  const offered = (c: Col) => (c.is.kind === 'custom' && !c.is.name.trim() ? `Column with ${[...firstIn(c)].slice(0, 20).join('')}` : nameOf(c));
  /** The calculated columns not on the table (each one's own, or a new one). */
  const unused = (): Col[] => (Object.keys(CALCULATED_COLUMNS) as (keyof typeof CALCULATED_COLUMNS)[]).flatMap((kind) => { const c = cols.find((x) => x.is.kind === kind); return c?.is.on ? [] : [c ?? { id: nextId++, is: { kind, on: false } }]; });
  const hidden = () => {
    const off = cols.filter((c) => !c.is.on && c.is.kind === 'custom'), named = (c: Col) => c.is.kind === 'custom' && !!c.is.name.trim();
    // (those with a heading first: one without never takes the place of one)
    return [...off.filter(named), ...off.filter((c) => !named(c) && firstIn(c))].slice(0, HIDDEN_MAX);
  };
  const ifFull = () => (full() ? { disabled: true, title: `Up to ${CUSTOM_MAX} custom columns` } : {});
  const addMenu = (): MenuItem[] => [
    ...unused().map((c): MenuItem => ({ label: nameOf(c), run: () => putCol(c, shown().length, 'c') })), null,
    ...hidden().map((c): MenuItem => ({ label: offered(c), run: () => putCol(c, shown().length, 'c'), ...ifFull() })), null,
    { label: 'Custom Column', run: () => newCol(shown().length), ...ifFull() },
  ];
  const heading = (c: Col, k: number): HTMLElement => {
    const th = make('th', 'rg-extra');
    const n = shown().length;
    th.append(grip(true, `Move ${nameOf(c)}`, () => th, () => [...table.tHead!.rows[0].cells].filter((x) => x.classList.contains('rg-extra')), () => k, () => n, (from, to) => colAt(from, to, `g${shown()[from].id}`), () => [
      { label: 'Insert Column Left', run: () => newCol(k), ...ifFull() }, { label: 'Insert Column Right', run: () => newCol(k + 1), ...ifFull() }, null,
      { label: 'Move Left', run: () => colAt(k, k - 1, `g${c.id}`), disabled: k === 0, ...(k === 0 ? { title: 'This is the first of these columns' } : {}) }, { label: 'Move Right', run: () => colAt(k, k + 2, `g${c.id}`), disabled: k === n - 1, ...(k === n - 1 ? { title: 'This is the last column' } : {}) }, null,
      { label: 'Delete Column', run: () => dropCol(c) },
    ]));
    const g = th.querySelector<HTMLElement>('.rg-grip')!;
    g.dataset.at = `g${c.id}`;
    if (c.is.kind === 'custom') {
      const el = textBox(c.is.name, 'Column heading', (v) => [{ text: v || 'Heading' }], (v) => { cols = cols.map((x) => (x.id === c.id && x.is.kind === 'custom' ? { ...x, is: { ...x.is, name: v } } : x)); el.classList.toggle('rg-hint', !v); nameGrip(g, `Move ${nameOf(cur(c))}`); rows.forEach((r, i) => parts.get(r.id)!.name(i)); });
      const box = el.querySelector('input')!;
      box.placeholder = 'Heading';
      box.maxLength = NAME_MAX;
      box.dataset.at = `c${c.id}`;
      el.classList.toggle('rg-hint', !c.is.name);
      th.append(el);
      return th;
    }
    // (a list of the calculated values over the heading's own text)
    const el = make('span', 'rg-text rg-pick'), pick = make('select');
    pick.setAttribute('aria-label', `Column value: ${nameOf(c)}`);
    pick.dataset.at = `c${c.id}`;
    const free = unused();
    for (const [v, t] of [...(Object.entries(CALCULATED_COLUMNS) as [string, string][]).filter(([v]) => v === c.is.kind || free.some((x) => x.is.kind === v)), ['custom', 'Custom…']]) { const o = make('option', '', t); o.value = v; o.selected = v === c.is.kind; o.disabled = v === 'custom' && full(); pick.append(o); }
    if (full()) pick.title = ifFull().title!;
    pick.addEventListener('change', () => {
      // (as many as the table keeps: one more would lose its heading or another's when the table is made)
      if (pick.value === 'custom' && full()) { pick.value = c.is.kind; return; }
      const other = pick.value === 'custom' ? { id: nextId++, is: { kind: 'custom', name: '', on: true } as RGroupColumn } : free.find((x) => x.is.kind === pick.value)!;
      const all = shown().map((x) => (x.id === c.id ? { ...other, is: { ...other.is, on: true } } : x));
      change({ cols: [...all, { ...c, is: { ...c.is, on: false } }, ...cols.filter((x) => !x.is.on && x.id !== other.id)] }, [0, `c${other.id}`]);
    });
    const at = make('span', 'rg-show', nameOf(c));
    at.setAttribute('aria-hidden', 'true');
    el.append(at, pick);
    th.append(el);
    return th;
  };

  // rows
  const putRow = (at: number, r = blankRow(), focus = 'v0') => (rows.length >= ROWS_MAX ? say(`The table takes up to ${ROWS_MAX} compounds.`) : change({ rows: [...rows.slice(0, at), r, ...rows.slice(at)] }, [r.id, focus]));
  const moveRow = (from: number, to: number) => change({ rows: moved(rows, from, to) }, [rows[from].id, 'grip']);
  const dropRow = (id: number) => { const at = rows.findIndex((r) => r.id === id), rest = rows.filter((r) => r.id !== id); if (!rest.length) rest.push(blankRow()); change({ rows: rest }, [rest[Math.min(at, rest.length - 1)].id, 'grip']); };
  const setValue = (id: number, k: number, v: GroupValue, focus: string) => { const all = rows.map((r) => (r.id === id ? { ...r, values: r.values.map((x, j) => (j === k ? v : x)) } : r)); change({ rows: all }, [id, focus]); };
  const drawIn = async (id: number, k: number) => {
    hidePreview();
    const v = rowOf(id).values[k];
    // (nothing is calculated while the drawing area holds the group: the core isn't there to put groups on)
    clearTimeout(calcTimer);
    const got = await host.draw?.(labels[k], typeof v === 'string' ? { typed: v } : { group: v });
    if (!table.isConnected || !rows.some((r) => r.id === id)) return;
    // (nothing was calculated while the drawing area held the group)
    if (got) setValue(id, k, got, `v${k}`); else { focusAt(id, `v${k}`); refresh(); }
  };
  /** A group's cell, and what names its parts after the row's place. */
  const groupCell = (r: Row, k: number): [HTMLElement, (i: number) => void] => {
    const td = make('td', 'rg-val'), v = r.values[k], nameAt = (i: number) => `Compound ${i + 1} ${labels[k]}`;
    if (isDrawnGroup(v)) {
      const why = host.cantDraw?.(labels[k]) ?? null;
      const pic = button('rg-pic', 'Edit Drawing', '', () => { if (why) say(why); else void drawIn(r.id, k); });
      const text = groupText(v);
      if (text || !host.picture) pic.innerHTML = runsHtml(formula(text)); else pic.append(host.picture(v));
      pic.dataset.at = `v${k}`;
      // (as the pencil of a typed one: a group remembered from another file can be where none can be drawn now)
      // (still reached by the arrow keys and Enter, which a disabled button would stop)
      if (why) { pic.title = why; pic.setAttribute('aria-disabled', 'true'); }
      td.append(pic, button('rg-over rg-undraw', 'Remove Drawing', '×', () => setValue(r.id, k, '', `v${k}`)));
      return [td, (i) => pic.setAttribute('aria-label', `${nameAt(i)}, drawn${text ? ` (${text})` : ''}. Edit Drawing`)];
    }
    const el = textBox(v, '', formula, (t) => { setRow(r.id, (x) => ({ values: x.values.map((y, j) => (j === k ? t.trim() : y)) })); td.classList.toggle('rg-empty', !t.trim()); });
    // (an empty cell shows its pencil, faint, without being pointed at)
    td.classList.toggle('rg-empty', !v.trim());
    const box = el.querySelector('input')!;
    box.dataset.at = `v${k}`;
    td.append(el);
    let pencil: HTMLButtonElement | null = null;
    if (host.draw) {
      const why = host.cantDraw?.(labels[k]) ?? null;
      const b = button('rg-over rg-draw', '', PENCIL, () => void drawIn(r.id, k));
      b.title = why ?? `Draw ${labels[k]}`;
      b.disabled = !!why;
      td.append(b);
      pencil = b;
    }
    return [td, (i) => { box.setAttribute('aria-label', nameAt(i)); pencil?.setAttribute('aria-label', `Draw ${nameAt(i)}`); }];
  };
  const rowEl = (r: Row, colsNow: string): Drawn => {
    const tr = make('tr'), i = () => rows.findIndex((x) => x.id === r.id);
    const side = make('td', 'rg-side');
    const g = grip(false, '', () => tr, () => [...body.rows], i, () => rows.length, moveRow, () => [
      { label: 'Insert Row Above', run: () => putRow(i()) }, { label: 'Insert Row Below', run: () => putRow(i() + 1) }, { label: 'Duplicate Row', run: () => putRow(i() + 1, { ...rowOf(r.id), id: nextId++, number: '' }) }, null,
      { label: 'Move Up', run: () => moveRow(i(), i() - 1), disabled: i() === 0, ...(i() === 0 ? { title: 'This is the first compound' } : {}) }, { label: 'Move Down', run: () => moveRow(i(), i() + 2), disabled: i() === rows.length - 1, ...(i() === rows.length - 1 ? { title: 'This is the last compound' } : {}) }, null,
      ...(host.preview ? [{ label: 'Show Structure', run: () => { g.focus({ preventScroll: true }); showPreview(tr); }, ...(rowOf(r.id).values.some(groupGiven) ? {} : { disabled: true, title: 'This compound has no groups yet' }) }, null] : []),
      { label: 'Delete Row', run: () => dropRow(r.id) },
    ]);
    g.dataset.at = 'grip';
    side.append(g);
    const no = make('td', 'rg-no');
    const noBox = textBox(r.number, '', (v, box) => [{ text: v.trim() || box.placeholder, bold: true }], (t) => setRow(r.id, () => ({ number: t })));
    const noInput = noBox.querySelector('input')!, names: ((i: number) => void)[] = [(i) => { nameGrip(g, `Move Compound ${i + 1}`); noInput.setAttribute('aria-label', `Compound ${i + 1} number`); }], calc: Drawn['calc'] = [];
    noInput.dataset.at = 'no';
    no.append(noBox);
    tr.append(side, no, ...labels.map((_, k) => { const [td, name] = groupCell(r, k); names.push(name); return td; }), ...shown().map((c) => {
      const td = make('td', c.is.kind === 'custom' ? 'rg-own' : 'rg-calc');
      if (c.is.kind !== 'custom') calc.push({ td, kind: c.is.kind });
      else {
        const el = textBox(r.own.get(c.id) ?? '', '', (v) => [{ text: v.trim() }], (t) => setRow(r.id, (x) => ({ own: new Map([...x.own, [c.id, t]]) })));
        const box = el.querySelector('input')!;
        box.dataset.at = `c${c.id}`;
        names.push((i) => box.setAttribute('aria-label', `Compound ${i + 1} ${nameOf(cur(c))}`));
        td.append(el);
      }
      return td;
    }), make('td', 'rg-side'));
    return { tr, row: r, cols: colsNow, no: noInput, calc, calcFor: '', name: (i) => { for (const f of names) f(i); }, at: -1 };
  };

  let body = make('tbody');
  const focusAt = (row: number, col: string) => {
    const tr = row ? body.rows[rows.findIndex((r) => r.id === row)] : table.tHead;
    // (gone with its row or column: where the window starts)
    const at = [...(tr?.querySelectorAll<HTMLElement>('[data-at]') ?? [])].find((x) => x.dataset.at === col) ?? table.querySelector<HTMLElement>('[data-first]');
    at?.focus();
    if (at instanceof HTMLInputElement) at.select();
  };
  const draw = (focus?: [number, string]) => {
    hidePreview();
    const headRow = make('tr'), R = (l: string) => { const th = make('th'); th.innerHTML = runsHtml(formula(l)); return th; };
    const end = make('th', 'rg-side');
    const add = button('rg-add rg-add-col', 'Add Column', '+', () => menu(add, addMenu()));
    add.setAttribute('aria-haspopup', 'menu');
    add.dataset.at = 'add';
    end.append(add);
    headRow.append(make('th', 'rg-side'), make('th', 'rg-no', 'Compound'), ...labels.map(R), ...shown().map(heading), end);
    const thead = make('thead'), foot = make('tfoot'), footRow = make('tr'), last = make('td');
    thead.append(headRow);
    last.colSpan = 1 + labels.length + shown().length;
    last.append(button('rg-add rg-add-row', 'Add Compound', '+', () => putRow(rows.length)));
    footRow.append(make('td', 'rg-side'), last, make('td', 'rg-side'));
    foot.append(footRow);
    body = make('tbody');
    const colsNow = shown().map((c) => c.id).join(), before = parts;
    parts = new Map(rows.map((r, i) => {
      const old = before.get(r.id), p = old?.row === r && old.cols === colsNow ? old : rowEl(r, colsNow);
      if (p.at !== i || p !== old) p.name(p.at = i);
      return [r.id, p];
    }));
    body.append(...rows.map((r) => parts.get(r.id)!.tr));
    // (where the window starts: the first group, or the number when that is a drawing)
    for (const x of body.querySelectorAll<HTMLElement>('[data-first]')) delete x.dataset.first;
    (body.rows[0].querySelector<HTMLElement>('.rg-val:nth-child(3) input') ?? parts.get(rows[0].id)!.no).dataset.first = '';
    const at = [scroll.scrollLeft, scroll.scrollTop];
    table.replaceChildren(thead, body, foot);
    [scroll.scrollLeft, scroll.scrollTop] = at;
    refresh();
    if (focus) focusAt(...focus);
  };

  // the whole structure of the compound the pointer rests on, beside the window where there is room
  let timer = 0, tip: HTMLElement | null = null, over: HTMLTableRowElement | null = null;
  /** A key or a press anywhere puts the structure away; Escape does only that, and leaves the window. */
  const putAway = (e: Event) => { if (e instanceof KeyboardEvent && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } hidePreview(); };
  function hidePreview(): void {
    clearTimeout(timer);
    tip?.remove();
    tip = null;
    for (const t of ['keydown', 'pointerdown'] as const) document.removeEventListener(t, putAway, true);
  }
  const showPreview = (tr: HTMLTableRowElement) => {
    hidePreview();
    const r = tr.isConnected ? rows[tr.sectionRowIndex] : undefined;
    const pic = r?.values.some(groupGiven) ? host.preview?.(r.values) : null;
    if (!pic) return;
    tip = make('div', 'calc-mol-tip rg-preview');
    tip.setAttribute('role', 'tooltip');
    const paper = make('div', 'calc-mol-tip-paper'), no = tr.querySelector<HTMLInputElement>('.rg-no input')!;
    paper.append(pic);
    tip.append(paper, make('div', 'calc-mol-tip-cap', no.value.trim() || no.placeholder));
    popupHost(table).append(tip);
    for (const t of ['keydown', 'pointerdown'] as const) document.addEventListener(t, putAway, true);
    const at = tr.getBoundingClientRect(), w = table.closest('dialog')?.getBoundingClientRect() ?? at, t = tip.getBoundingClientRect();
    // (beside the window, or under or over the row in a small one, never over the row)
    const beside = w.right + 8 + t.width <= innerWidth - 8 ? w.right + 8 : w.left - 8 - t.width >= 8 ? w.left - 8 - t.width : null;
    const x = beside ?? Math.max(8, Math.min(at.right - t.width, innerWidth - t.width - 8));
    const y = beside !== null ? (at.top + at.bottom) / 2 - t.height / 2 : at.bottom + 8 + t.height <= innerHeight - 8 ? at.bottom + 8 : at.top - 8 - t.height;
    tip.style.left = `${Math.round(x)}px`;
    tip.style.top = `${Math.round(Math.max(8, Math.min(y, innerHeight - t.height - 8)))}px`;
  };
  if (host.preview) {
    const rowAt = (e: Event) => { const tr = (e.target as Element).closest('tr'); return tr?.parentElement === body ? tr : null; };
    table.addEventListener('pointermove', (e) => {
      const tr = rowAt(e);
      if (e.pointerType === 'touch' || e.buttons || (tr === over && tip)) return;
      if (tr !== over) hidePreview();
      over = tr;
      clearTimeout(timer);
      if (tr) timer = window.setTimeout(() => showPreview(tr), PREVIEW_AFTER);
    });
    for (const t of ['pointerdown', 'input'] as const) table.addEventListener(t, hidePreview, true);
    table.addEventListener('keydown', hidePreview, true);
    // (touch has no pointer to rest: a press held on the row)
    table.addEventListener('pointerdown', (e) => {
      const tr = rowAt(e);
      if (e.pointerType === 'touch' && tr && !(e.target as Element).closest('.rg-grip')) timer = window.setTimeout(() => showPreview(tr), PREVIEW_AFTER);
    });
    for (const t of ['pointerup', 'pointercancel'] as const) table.addEventListener(t, (e) => { if (e.pointerType === 'touch' && !tip) clearTimeout(timer); });
    table.addEventListener('pointerleave', (e) => { over = null; if (e.pointerType !== 'touch') hidePreview(); });
  }

  table.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement, box = t instanceof HTMLInputElement ? t : null;
    if (e.isComposing) return;
    // (Enter goes down the column, so making the table from the keyboard is Ctrl+Enter)
    if (box && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); box.form?.requestSubmit(); return; }
    const tr = t.closest('tr');
    if (!box || e.ctrlKey || e.metaKey || e.altKey) return;
    // (Enter in a heading goes on to its first compound, rather than making the table)
    if (tr?.parentElement !== body) { if (e.key === 'Enter') { e.preventDefault(); focusAt(rows[0].id, box.dataset.at!); } return; }
    // up and down the column, as in a spreadsheet; Enter on the last compound starts another
    const down = e.key === 'Enter' ? !e.shiftKey : e.key === 'ArrowDown';
    if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const at = tr.sectionRowIndex, to = at + (down ? 1 : -1), col = box.dataset.at!;
    if (to >= rows.length && e.key === 'Enter' && filled(rows[at])) putRow(to, blankRow(), col);
    else if (to >= 0 && to < rows.length) focusAt(rows[to].id, col);
  });

  // Ctrl+Z and Ctrl+Y anywhere in the window, also after a click on its empty space (which leaves the keys with the page)
  const undoKeys = (e: KeyboardEvent) => {
    if (!wrap.isConnected) { document.removeEventListener('keydown', undoKeys); return; }
    const key = e.key.toLowerCase(), mine = wrap.closest('dialog'), at = (e.target as Element).closest?.('dialog') ?? mine;
    if (e.defaultPrevented || e.isComposing || !(e.ctrlKey || e.metaKey) || e.altKey || (key !== 'z' && key !== 'y') || at !== mine || (mine && !mine.open)) return;
    e.preventDefault();
    if (key === 'y' || e.shiftKey) step(future, past); else step(past, future);
  };
  document.addEventListener('keydown', undoKeys);

  /** Where each pasted column goes: the number, a group, a column of the table (put back or made for it), or nowhere, with why. */
  type Place = { to: 'number' } | { to: 'group'; k: number } | { to: 'own'; col: Col } | { to: 'none'; why?: string };
  /** The custom column a pasted heading names: the same heading, or one that only adds its unit (Yield for Yield (%), never Yield (mg)). */
  const customFor = (name: string, among: readonly Col[]): Col | undefined => {
    const n = plain(name), customs = n ? among.filter((c) => c.is.kind === 'custom' && c.is.name.trim()) : [];
    return customs.find((c) => plain(nameOf(c)) === n) ?? (n.includes('(') ? undefined : customs.find((c) => unbracketed(nameOf(c)) === n));
  };
  // (`width`: the block's columns, those of rows left out past the end of the table too, which its alignment with the table goes by)
  const placesFor = (header: readonly string[] | null, lines: readonly (readonly string[])[], col0: number, width = lines.reduce((w, l) => Math.max(w, l.length), 0)): Place[] => {
    const extra = shown(), first = 1 + labels.length, taken = new Set<number>();
    let room = CUSTOM_MAX - extra.filter((c) => c.is.kind === 'custom').length;
    const used = (k: number) => lines.some((l) => l[k]);
    const own = (col: Col): Place => { taken.add(col.id); return { to: 'own', col }; };
    const made = (k: number, name: string): Place => {
      if (!used(k)) return { to: 'none' };
      if (room-- <= 0) return { to: 'none', why: `the table takes up to ${CUSTOM_MAX} custom columns` };
      return own({ id: nextId++, is: { kind: 'custom', name: name.slice(0, NAME_MAX), on: true } });
    };
    const byPlace = (at: number): Place | null => (at === 0 ? { to: 'number' } : at < first ? { to: 'group', k: at - 1 } : null);
    if (header) {
      const named = header.map(plain), want = labels.map(plain), given = new Set<number>();
      // (headings that read alike, R1 and R¹, go to the groups called so in turn; one more than there are is a column of its own, never written over the first)
      const groupOf = named.map((n) => { const k = n ? want.findIndex((l, i) => l === n && !given.has(i)) : -1; if (k >= 0) given.add(k); return k; });
      // the compound numbers: the column called so, or the one pasted onto them unless its heading says it is something else
      const all = [...extra, ...hidden()], called = named.findIndex((n) => NO_ANYWHERE.test(n) && !want.includes(n));
      const numberAt = called >= 0 ? called : col0 === 0 && !want.includes(named[0]) && !customFor(header[0], all) && !RESULT_WORD.test(named[0]) && !CALCULATED_WORD.test(named[0]) ? 0 : -1;
      return Array.from({ length: width }, (_, k): Place => {
        const name = (header[k] ?? '').trim(), n = plain(name), label = groupOf[k] ?? -1, at = byPlace(col0 + k);
        if (label >= 0) return { to: 'group', k: label };
        if (k === numberAt) return { to: 'number' };
        if (!n) return at?.to === 'group' && !given.has(at.k) ? at : made(k, '');
        const same = customFor(name, all.filter((c) => !taken.has(c.id)));
        // (a hidden one is shown again only when something is pasted into it)
        if (same && (same.is.on || (used(k) && room-- > 0))) return own(same);
        if (CALCULATED_WORD.test(n)) return { to: 'none', why: `${name} is calculated` };
        return made(k, name);
      });
    }
    // (cells as wide as the rest of the table have its calculated columns too, which are never pasted over; narrower ones go to the columns that are filled in)
    const whole = col0 + width >= first + extra.length, rest = extra.slice(Math.max(0, col0 - first)).filter((c) => whole || c.is.kind === 'custom');
    return Array.from({ length: width }, (_, k): Place => {
      const at = byPlace(col0 + k);
      if (at) return at;
      const c = rest.shift();
      return !c ? made(k, '') : c.is.kind === 'custom' ? own(c) : { to: 'none' };
    });
  };

  // paste a block of cells: fill across and down from the cell pasted into, adding rows as needed
  table.addEventListener('paste', (e) => {
    // (after a refused copy of a drawing the text on the clipboard is older than the copy: the window says so instead)
    if (copyWasRefused()) return;
    const t = e.target as HTMLElement;
    const text = e.clipboardData?.getData('text/plain') ?? '';
    const tr = t.closest('tr');
    // (a row that starts or ends with an empty cell has a tab at that end, which still makes it cells)
    if (!(t instanceof HTMLInputElement) || tr?.parentElement !== body || !isCellBlock(text)) return;
    e.preventDefault();
    const row0 = tr.sectionRowIndex, col0 = t.closest('td')!.cellIndex - 1;
    // (a cell with a line break in it comes in quotes, and has a space there instead; one row's empty cells at its end are not written: Me then a tab leaves the next box as it was)
    let lines = withoutTrailingBlanks(parseDelimited(text, '\t').map((l) => l.map((c) => onOneLine(c).trim())).filter((l, i, a) => l.some((c) => c) || i < a.length - 1), (c) => c === '');
    if (!lines.length) return;
    // (its headings say where each column goes, whatever their order)
    // (pasted into a custom column: one of the cells is a heading of the table's, and none is a value)
    const named = (l: readonly string[]) => { const own = [...shown(), ...hidden()]; return l.some((c) => customFor(c, own)) && l.every((c) => !c || customFor(c, own) || /^\p{L}/u.test(c)); };
    const header = lines.length > 1 && (col0 <= labels.length ? isHeader(lines[0], labels, col0) : named(lines[0])) ? lines[0] : null;
    if (header) lines = lines.slice(1);
    // (those past the end of the table go first: a column with nothing in the rest isn't made, and a whole sheet's rows aren't gone through)
    const width = lines.reduce((w, l) => Math.max(w, l.length), 0);
    const left = Math.max(0, row0 + lines.length - ROWS_MAX);
    if (left) lines = lines.slice(0, lines.length - left);
    const places = placesFor(header, lines, col0, width);
    const all = rows.slice();
    while (all.length < row0 + lines.length) all.push(blankRow());
    lines.forEach((cells, i) => {
      const r = { ...all[row0 + i], values: all[row0 + i].values.slice(), own: new Map(all[row0 + i].own) };
      cells.forEach((c, k) => {
        const p = places[k];
        if (p.to === 'number') r.number = c;
        // (an empty cell leaves a drawing alone: it is empty where a drawing was copied from)
        else if (p.to === 'group') { if (c || !isDrawnGroup(r.values[p.k])) r.values[p.k] = c; }
        else if (p.to === 'own') r.own.set(p.col.id, c);
      });
      all[row0 + i] = r;
    });
    const more = places.flatMap((p) => (p.to === 'own' && !shown().some((c) => c.id === p.col.id) ? [{ ...p.col, is: { ...p.col.is, on: true } }] : []));
    change({ rows: all, ...(more.length ? { cols: [...shown(), ...more, ...cols.filter((c) => !c.is.on && !more.some((m) => m.id === c.id))] } : {}) }, [all[row0].id, t.dataset.at!]);
    const why = [...new Set([...places.flatMap((p) => (p.to === 'none' && p.why ? [p.why] : [])), ...(left ? [`the table takes up to ${ROWS_MAX} compounds, so the last ${left} are not in it`] : [])])];
    if (why.length) say(`Not all of it was pasted: ${why.join('; ')}.`);
  });
  scroll.addEventListener('scroll', hidePreview);
  scroll.append(table);
  wrap.append(head, scroll, note);
  draw();
  const columnsNow = (): Col[] => {
    // (a custom column with no heading counts only when something is filled in under it)
    const on = shown().filter((c) => c.is.kind !== 'custom' || c.is.name.trim() || rows.some((r) => r.own.get(c.id)?.trim()));
    return [...on, ...hidden(), ...unused()].map((c) => (c.is.kind === 'custom' ? { ...c, is: { ...c.is, name: c.is.name.trim() } } : c));
  };
  return {
    el: wrap,
    columns: () => columnsNow().map((c) => ({ ...c.is })),
    read: () => {
      const all = columnsNow(), keys = columnKeys(all.map((c) => c.is));
      return rows.filter(filled).map((r) => {
        const own = Object.fromEntries(all.flatMap((c, i) => { const v = r.own.get(c.id)?.trim(); return keys[i] !== null && v ? [[keys[i]!, v]] : []; }));
        return { ...(r.number.trim() ? { number: r.number.trim() } : {}), values: r.values, ...(Object.keys(own).length ? { own } : {}) };
      });
    },
  };
}
