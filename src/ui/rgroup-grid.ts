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
import { runsHtml as runsAsHtml } from '../text/html';
import type { TextRun } from '../model';
import { CALCULATED_COLUMNS, CUSTOM_MAX, NAME_MAX, calculatedRuns, columnKeys, seriesNumbers, type RGroupColumn, type RGroupRow, type RowMass } from '../chem/rgroup';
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
  /** The formula and masses of each of these compounds, for the calculated columns. */
  calculate?(rows: GroupValue[][]): Promise<RowMass[]>;
}

/** Runs in the table's own font and size. */
const runsHtml = (runs: readonly TextRun[]) => runsAsHtml(runs, { font: null, defaultSize: null });

/** How long the pointer rests on a row before its structure shows, and the typing before the formulas follow (ms). */
export const PREVIEW_AFTER = 1000, CALCULATE_AFTER = 250;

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
/** What a No. column is called. */
const NO_WORD = /^(?=.)(?:compound|compd|cmpd|cpd|comp|entry|product|example|structure|name|code)?(?:no|nr|num|number|id|#)?s?\.?$/;
/** A compound's own number: 1a, 12, a, iv. */
const NUMBERED = /\d|^[a-z]$|^[ivxl]+$/;
/** A label that names a place (R1, R2, R'), not a group a compound could have there (Ar, X). */
const PLACE = /^(?:r|ar|x|y|z)[\d']+$/;
/** What a column after the R groups is called. */
const RESULT_WORD = /^(?:isolated)?(?:yield|conversion|conv|ee|er|de|dr|m\.?p|mw|mass|formula|smiles|notes?|comments?|temp|temperature|time)(?![a-z])/;

/**
 * Whether the first pasted line (its first cell in column `col0`, 0 the No. column) is the table's header,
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
  if (no && no !== 's' && NO_WORD.test(no)) return match.length > 0;
  if (NUMBERED.test(no) || !match.length || match.length < landing.length) return false;
  return match.length > 1 || PLACE.test(match[0][1]) || cells.slice(labels.length + 1 - col0).some((c) => RESULT_WORD.test(c));
}

interface Row { id: number; number: string; values: GroupValue[]; own: ReadonlyMap<number, string> }
interface Col { id: number; is: RGroupColumn }
interface State { rows: Row[]; cols: Col[] }

export function rGroupGrid(labels: readonly string[], start: readonly RGroupRow[], host: RGroupGridHost = {}, columns: readonly RGroupColumn[] = []): RGroupGrid {
  let nextId = 1;
  const startKeys = columnKeys(columns);
  let cols: Col[] = columns.map((c) => ({ id: nextId++, is: { ...c } }));
  const blankRow = (): Row => ({ id: nextId++, number: '', values: labels.map(() => ''), own: new Map() });
  let rows: Row[] = start.map((r) => ({ id: nextId++, number: r.number ?? '', values: labels.map((_, k) => r.values[k] ?? ''), own: new Map(cols.flatMap((c, i): [number, string][] => { const v = startKeys[i] !== null ? r.own?.[startKeys[i]!] : undefined; return v ? [[c.id, v]] : []; })) }));
  while (rows.length < 3) rows.push(blankRow());
  const shown = () => cols.filter((c) => c.is.on);
  const filled = (r: Row) => r.values.some(groupGiven) || shown().some((c) => r.own.get(c.id)?.trim());
  const masses = new Map<number, RowMass>();

  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const button = (cls: string, title: string, html: string, run: (e: MouseEvent) => void) => { const b = make('button', cls); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.innerHTML = html; b.addEventListener('click', run); return b; };
  const wrap = make('div', 'rg-grid-wrap');
  const head = make('h3', 'rg-grid-title', 'Compounds');
  addInfo(head, 'This is the table as it will stand on the canvas. Each row is a compound. Type each group as you would label an atom (Me, Ph, OMe, CO₂Et, Cl, H), draw it with the pencil, or paste cells from Excel. The compounds are numbered on from the row above: type 2a in the first for 2a, 2b, 2c…, or a number in any row to go on from there. The + buttons add a row or a column. Drag a grip to move a row or column, or click it for more. Formula, MW and Exact mass are calculated; fill in the others yourself, or later on the canvas. Rest the pointer on a row to see the whole structure. Enter goes to the next row, Ctrl+Enter creates the table and Ctrl+Z undoes.');
  const table = make('table', 'rg-grid');
  const scroll = make('div', 'rg-grid-scroll');

  // undo and redo of everything done here (each box's own typing is the browser's until it is left)
  const past: State[] = [], future: State[] = [];
  const now = (): State => ({ rows, cols });
  const told = () => table.dispatchEvent(new CustomEvent('rg-change', { bubbles: true }));
  /** Change the rows or columns as one step to undo, and draw the table again with the cursor at `focus`. */
  const change = (to: Partial<State>, focus?: [row: number, col: string]) => {
    past.push(now());
    future.length = 0;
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
    draw(focus);
    told();
  };

  /** What each text box shows while it isn't typed in, by its box. */
  const looks = new Map<HTMLInputElement, () => TextRun[]>();
  const show = (box: HTMLInputElement) => {
    const at = box.previousElementSibling!, look = looks.get(box);
    // (its row was drawn again meanwhile)
    if (!look) return;
    if (document.activeElement === box) at.textContent = box.value || box.placeholder;
    else at.innerHTML = runsHtml(look().filter((r) => r.text));
  };
  /** A box that reads as the table's own text until it is typed in: `set` keeps what is typed. */
  const textBox = (value: string, label: string, look: (v: string) => TextRun[], set: (v: string) => void): HTMLElement => {
    const el = make('span', 'rg-text'), at = make('span', 'rg-show'), box = make('input');
    at.setAttribute('aria-hidden', 'true');
    box.type = 'text';
    box.value = value;
    box.spellcheck = false;
    box.setAttribute('aria-label', label);
    looks.set(box, () => look(box.value));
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
    return el;
  };
  const setRow = (id: number, to: (r: Row) => Partial<Row>) => { rows = rows.map((r) => (r.id === id ? { ...r, ...to(r) } : r)); };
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
  /** The numbers, blank rows and calculated cells after something changed. */
  const refresh = () => {
    const numbers = numbersNow();
    [...body.rows].forEach((tr, i) => {
      tr.classList.toggle('rg-blank', !filled(rows[i]));
      const no = tr.querySelector<HTMLInputElement>('.rg-no input')!;
      no.placeholder = numbers[i];
      show(no);
    });
    calculated();
    clearTimeout(calcTimer);
    calcTimer = window.setTimeout(() => void calculate(), CALCULATE_AFTER);
  };

  // the calculated columns, a moment after the typing stops
  let calcTimer = 0, asked = 0, stale = true;
  const calculated = () => {
    for (const td of body.querySelectorAll<HTMLElement>('.rg-calc')) {
      const r = rowOf(Number(td.dataset.row)), c = cols.find((x) => x.id === Number(td.dataset.col))!;
      // (a compound with no group yet gets ? in the table, and so here)
      const m = r.values.some(groupGiven) ? masses.get(r.id) : null, given = filled(r);
      td.innerHTML = given && m !== undefined && c.is.kind !== 'custom' ? runsHtml(calculatedRuns(c.is.kind, m)) : '';
      td.title = given && m === null ? 'Not calculated: a group is empty, is not recognized or could be anything, or a repeat group has no count.' : '';
      td.classList.toggle('rg-stale', stale);
    }
  };
  const calculate = async () => {
    const mine = ++asked;
    if (!host.calculate || !shown().some((c) => c.is.kind !== 'custom')) return;
    const want = rows.filter((r) => r.values.some(groupGiven));
    const got = want.length ? await host.calculate(want.map((r) => r.values)).catch(() => null) : [];
    if (mine !== asked || !table.isConnected || !got) return;
    masses.clear();
    want.forEach((r, i) => masses.set(r.id, got[i] ?? null));
    stale = false;
    calculated();
  };

  const menu = (at: HTMLElement, items: MenuItem[]) => { hidePreview(); const r = at.getBoundingClientRect(); showContextMenu(r.left, r.bottom + 2, items, { run: () => {} }); };
  /** A grip: dragged it moves its row or column, clicked it opens a menu, and the arrow keys move it. */
  const grip = (across: boolean, title: string, of: () => HTMLElement, all: () => HTMLElement[], index: number, count: number, move: (from: number, to: number) => void, items: () => MenuItem[]) => {
    let down = [0, 0];
    const b = button(`rg-grip ${across ? 'rg-grip-col' : 'rg-grip-row'}`, title, dots(across), (e) => {
      // (not at the end of a drag, also one let go where it began; a click from the keyboard has no place)
      if (!e.detail || Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 4) menu(b, items());
    });
    b.title = `${title} (drag, or click for more)`;
    b.setAttribute('aria-haspopup', 'menu');
    b.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; hidePreview(); dragRow(e, of(), all, move, across ? 'x' : 'y'); });
    b.addEventListener('keydown', (e) => {
      const to = e.key === (across ? 'ArrowLeft' : 'ArrowUp') ? index - 1 : e.key === (across ? 'ArrowRight' : 'ArrowDown') ? index + 2 : -1;
      if (to < 0 || to > count) return;
      e.preventDefault();
      e.stopPropagation();
      move(index, to);
    });
    return b;
  };

  // columns
  const colAt = (from: number, to: number, focus: string) => { const all = moved(shown(), from, to); change({ cols: [...all, ...cols.filter((c) => !c.is.on)] }, [0, focus]); };
  const putCol = (c: Col, at: number, focus: string) => { const all = shown().filter((x) => x.id !== c.id); all.splice(at, 0, { ...c, is: { ...c.is, on: true } }); change({ cols: [...all, ...cols.filter((x) => !x.is.on && x.id !== c.id)] }, [0, focus + c.id]); };
  const newCol = (at: number) => { if (!full()) putCol({ id: nextId++, is: { kind: 'custom', name: '', on: true } }, at, 'c'); };
  const dropCol = (c: Col) => change({ cols: [...shown().filter((x) => x.id !== c.id), { ...c, is: { ...c.is, on: false } }, ...cols.filter((x) => !x.is.on)] }, [0, 'add']);
  const full = () => shown().filter((c) => c.is.kind === 'custom').length >= CUSTOM_MAX;
  const nameOf = (c: Col) => (c.is.kind === 'custom' ? c.is.name.trim() || 'New column' : CALCULATED_COLUMNS[c.is.kind]);
  /** The calculated columns not on the table (each one's own, or a new one). */
  const unused = (): Col[] => (Object.keys(CALCULATED_COLUMNS) as (keyof typeof CALCULATED_COLUMNS)[]).flatMap((kind) => { const c = cols.find((x) => x.is.kind === kind); return c?.is.on ? [] : [c ?? { id: nextId++, is: { kind, on: false } }]; });
  const hidden = () => cols.filter((c) => !c.is.on && c.is.kind === 'custom' && c.is.name.trim()).slice(0, HIDDEN_MAX);
  const addMenu = (): MenuItem[] => [
    ...unused().map((c): MenuItem => ({ label: nameOf(c), run: () => putCol(c, shown().length, 'c') })), null,
    ...hidden().map((c): MenuItem => ({ label: nameOf(c), run: () => putCol(c, shown().length, 'c'), disabled: full() })), null,
    { label: 'Custom Column', run: () => newCol(shown().length), disabled: full(), ...(full() ? { title: `Up to ${CUSTOM_MAX} custom columns` } : {}) },
  ];
  const heading = (c: Col, k: number): HTMLElement => {
    const th = make('th', 'rg-extra');
    const n = shown().length;
    th.append(grip(true, `Move ${nameOf(c)}`, () => th, () => [...table.tHead!.rows[0].cells].filter((x) => x.classList.contains('rg-extra')), k, n, (from, to) => colAt(from, to, `g${shown()[from].id}`), () => [
      { label: 'Insert Column Left', run: () => newCol(k), disabled: full() }, { label: 'Insert Column Right', run: () => newCol(k + 1), disabled: full() }, null,
      { label: 'Move Left', run: () => colAt(k, k - 1, `g${c.id}`), disabled: k === 0 }, { label: 'Move Right', run: () => colAt(k, k + 2, `g${c.id}`), disabled: k === n - 1 }, null,
      { label: 'Delete Column', run: () => dropCol(c) },
    ]));
    th.querySelector<HTMLElement>('.rg-grip')!.dataset.at = `g${c.id}`;
    if (c.is.kind === 'custom') {
      const el = textBox(c.is.name, 'Column heading', (v) => [{ text: v || 'Heading' }], (v) => { cols = cols.map((x) => (x.id === c.id && x.is.kind === 'custom' ? { ...x, is: { ...x.is, name: v } } : x)); el.classList.toggle('rg-hint', !v); });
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
    for (const [v, t] of [...(Object.entries(CALCULATED_COLUMNS) as [string, string][]).filter(([v]) => v === c.is.kind || free.some((x) => x.is.kind === v)), ['custom', 'Custom…']]) { const o = make('option', '', t); o.value = v; o.selected = v === c.is.kind; pick.append(o); }
    pick.addEventListener('change', () => {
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
  const putRow = (at: number, r = blankRow(), focus = 'v0') => change({ rows: [...rows.slice(0, at), r, ...rows.slice(at)] }, [r.id, focus]);
  const moveRow = (from: number, to: number) => change({ rows: moved(rows, from, to) }, [rows[from].id, 'grip']);
  const dropRow = (id: number) => { const at = rows.findIndex((r) => r.id === id), rest = rows.filter((r) => r.id !== id); if (!rest.length) rest.push(blankRow()); change({ rows: rest }, [rest[Math.min(at, rest.length - 1)].id, 'grip']); };
  const setValue = (id: number, k: number, v: GroupValue, focus: string) => { const all = rows.map((r) => (r.id === id ? { ...r, values: r.values.map((x, j) => (j === k ? v : x)) } : r)); change({ rows: all }, [id, focus]); };
  const drawIn = async (id: number, k: number) => {
    hidePreview();
    const v = rowOf(id).values[k];
    const got = await host.draw?.(labels[k], typeof v === 'string' ? { typed: v } : { group: v });
    if (!table.isConnected || !rows.some((r) => r.id === id)) return;
    if (got) setValue(id, k, got, `v${k}`); else focusAt(id, `v${k}`);
  };
  const groupCell = (r: Row, i: number, k: number): HTMLElement => {
    const td = make('td', 'rg-val'), v = r.values[k], name = `Compound ${i + 1} ${labels[k]}`;
    if (isDrawnGroup(v)) {
      const pic = button('rg-pic', 'Edit Drawing', '', () => void drawIn(r.id, k));
      const text = groupText(v);
      pic.setAttribute('aria-label', `${name}, drawn${text ? ` (${text})` : ''}. Edit Drawing`);
      if (text || !host.picture) pic.innerHTML = runsHtml(formula(text)); else pic.append(host.picture(v));
      pic.dataset.at = `v${k}`;
      td.append(pic, button('rg-over rg-undraw', 'Remove Drawing', '×', () => setValue(r.id, k, '', `v${k}`)));
      return td;
    }
    const el = textBox(v, name, formula, (t) => setRow(r.id, (x) => ({ values: x.values.map((y, j) => (j === k ? t.trim() : y)) })));
    el.querySelector('input')!.dataset.at = `v${k}`;
    td.append(el);
    if (host.draw) {
      const why = host.cantDraw?.(labels[k]) ?? null;
      const b = button('rg-over rg-draw', `Draw ${name}`, PENCIL, () => void drawIn(r.id, k));
      b.title = why ?? `Draw ${labels[k]}`;
      b.disabled = !!why;
      td.append(b);
    }
    return td;
  };
  const rowEl = (r: Row, i: number): HTMLTableRowElement => {
    const tr = make('tr');
    const side = make('td', 'rg-side');
    const g = grip(false, `Move compound ${i + 1}`, () => tr, () => [...body.rows], i, rows.length, moveRow, () => [
      { label: 'Insert Row Above', run: () => putRow(i) }, { label: 'Insert Row Below', run: () => putRow(i + 1) }, { label: 'Duplicate Row', run: () => putRow(i + 1, { ...rowOf(r.id), id: nextId++, number: '' }) }, null,
      { label: 'Move Up', run: () => moveRow(i, i - 1), disabled: i === 0 }, { label: 'Move Down', run: () => moveRow(i, i + 2), disabled: i === rows.length - 1 }, null,
      { label: 'Delete Row', run: () => dropRow(r.id) },
    ]);
    g.dataset.at = 'grip';
    side.append(g);
    const no = make('td', 'rg-no');
    const noBox = textBox(r.number, `Compound ${i + 1} number`, (v) => [{ text: v.trim() || noBox.querySelector('input')!.placeholder, bold: true }], (t) => setRow(r.id, () => ({ number: t })));
    noBox.querySelector('input')!.dataset.at = 'no';
    no.append(noBox);
    tr.append(side, no, ...labels.map((_, k) => groupCell(r, i, k)), ...shown().map((c) => {
      const td = make('td', c.is.kind === 'custom' ? 'rg-own' : 'rg-calc');
      td.dataset.row = String(r.id);
      td.dataset.col = String(c.id);
      if (c.is.kind === 'custom') {
        const el = textBox(r.own.get(c.id) ?? '', `Compound ${i + 1} ${nameOf(c)}`, (v) => [{ text: v.trim() }], (t) => setRow(r.id, (x) => ({ own: new Map([...x.own, [c.id, t]]) })));
        el.querySelector('input')!.dataset.at = `c${c.id}`;
        td.append(el);
      }
      return td;
    }), make('td', 'rg-side'));
    // (where the window starts: the first group, or the number when that is a drawing)
    if (i === 0) (tr.querySelector<HTMLElement>('.rg-val:nth-child(3) input') ?? noBox.querySelector('input')!).dataset.first = '';
    return tr;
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
    looks.clear();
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
    body.append(...rows.map(rowEl));
    const at = [scroll.scrollLeft, scroll.scrollTop];
    table.replaceChildren(thead, body, foot);
    [scroll.scrollLeft, scroll.scrollTop] = at;
    for (const box of looks.keys()) show(box);
    refresh();
    if (focus) focusAt(...focus);
  };

  // the whole structure of the compound the pointer rests on, beside the window where there is room
  let timer = 0, tip: HTMLElement | null = null, over: HTMLTableRowElement | null = null;
  function hidePreview(): void { clearTimeout(timer); tip?.remove(); tip = null; }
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
    for (const t of ['pointerdown', 'keydown', 'input'] as const) table.addEventListener(t, hidePreview, true);
    // (touch has no pointer to rest: a press held on the row)
    table.addEventListener('pointerdown', (e) => {
      const tr = rowAt(e);
      if (e.pointerType === 'touch' && tr) timer = window.setTimeout(() => showPreview(tr), PREVIEW_AFTER);
    });
    for (const t of ['pointerup', 'pointercancel'] as const) table.addEventListener(t, (e) => { if (e.pointerType === 'touch' && !tip) clearTimeout(timer); });
    table.addEventListener('pointerleave', (e) => { over = null; if (e.pointerType !== 'touch') hidePreview(); });
  }

  table.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement, box = t instanceof HTMLInputElement ? t : null;
    if (e.isComposing) return;
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 'z' || key === 'y')) {
      e.preventDefault();
      if (key === 'y' || e.shiftKey) step(future, past); else step(past, future);
      return;
    }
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
    const row0 = tr.sectionRowIndex, col0 = t.closest('td')!.cellIndex - 1, extra = shown();
    // (one row's empty cells at its end are not written: Me then a tab leaves the next box as it was)
    let lines = withoutTrailingBlanks(text.replace(/\r/g, '').split('\n').filter((l, i, a) => l.trim() || i < a.length - 1).map((l) => l.split('\t').map((c) => c.trim())), (c) => c === '');
    if (lines.length > 1 && isHeader(lines[0], labels, col0)) lines = lines.slice(1);
    const all = rows.slice();
    while (all.length < row0 + lines.length) all.push(blankRow());
    lines.forEach((cells, i) => {
      const r = { ...all[row0 + i], values: all[row0 + i].values.slice(), own: new Map(all[row0 + i].own) };
      cells.forEach((c, k) => {
        const at = col0 + k, x = extra[at - 1 - labels.length];
        if (at === 0) r.number = c;
        // (an empty cell leaves a drawing alone: it is empty where a drawing was copied from)
        else if (at <= labels.length) { if (c || !isDrawnGroup(r.values[at - 1])) r.values[at - 1] = c; }
        // (a calculated column is never pasted over)
        else if (x?.is.kind === 'custom') r.own.set(x.id, c);
      });
      all[row0 + i] = r;
    });
    change({ rows: all }, [all[row0].id, t.dataset.at!]);
  });
  scroll.addEventListener('scroll', hidePreview);
  scroll.append(table);
  wrap.append(head, scroll);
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
