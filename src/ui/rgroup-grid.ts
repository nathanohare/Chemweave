// Chemistry ▸ Polymers and R-Groups ▸ R-Group Table…'s compounds (retrospective audit G5-10): a small grid, one row per
// compound and one column per R group, with an optional number of its own, in place of typed
// lines. Cells pasted from Excel (tabs and new lines) fill the grid from the cell pasted into.

import { addInfo } from './info-tip';
import { copyWasRefused } from '../io/clipboard';
import { isCellBlock, withoutTrailingBlanks } from './paste-cells';
import { popupHost } from './popup-host';
import { seriesNumbers } from '../chem/rgroup';
import { groupGiven, groupText, type DrawnGroup, type GroupValue } from '../chem/rgroup-draw';

export interface RGroupRow { number?: string; values: GroupValue[] }

/** What the grid asks of the window it is in: drawing a group, and pictures. */
export interface RGroupGridHost {
  /** Draw what R group `label` is, starting from what is there; null when canceled. */
  draw?(label: string, start: { group?: DrawnGroup; typed?: string }): Promise<DrawnGroup | null>;
  /** Why the groups of a label can't be drawn, or null. */
  cantDraw?(label: string): string | null;
  /** A drawn group's small picture. */
  picture?(group: DrawnGroup): HTMLElement;
  /** The whole structure of a compound, shown when the pointer rests on its row; null for none. */
  preview?(values: GroupValue[]): HTMLElement | null;
}

/** How long the pointer rests on a row before its structure shows (ms). */
export const PREVIEW_AFTER = 1000;

const PENCIL = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><path d="M2.5 13.5l.8-3.2 7.6-7.6 2.4 2.4-7.6 7.6zM9.4 4.2l2.4 2.4"/></svg>';

export interface RGroupGrid {
  el: HTMLElement;
  /** The rows with any group filled in, in order. */
  read(): RGroupRow[];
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

export function rGroupGrid(labels: readonly string[], start: readonly RGroupRow[], host: RGroupGridHost = {}): RGroupGrid {
  const wrap = document.createElement('div');
  wrap.className = 'rg-grid-wrap';
  const head = document.createElement('h3');
  head.className = 'rg-grid-title';
  head.textContent = 'Compounds';
  addInfo(head, 'One row per compound. Type each group as you would label an atom (Me, Ph, OMe, CO₂Et, Cl, H), draw it with the pencil, or paste cells from Excel. The compounds are numbered in order from the number typed in the first row: 2a gives 2a, 2b, 2c…, and 5 gives 5, 6, 7… Type a number in any row to go on from there. Rest the pointer on a row to see the whole structure.');
  const table = document.createElement('table');
  table.className = 'rg-grid';
  const hr = table.createTHead().insertRow();
  for (const t of ['No.', ...labels, '']) { const th = document.createElement('th'); th.textContent = t; hr.append(th); }
  const body = table.createTBody();
  /** The groups that were drawn, by their cell. */
  const drawn = new WeakMap<HTMLTableCellElement, DrawnGroup>();
  const cellInput = (value: string, label: string) => {
    const i = document.createElement('input');
    i.type = 'text';
    i.value = value;
    i.spellcheck = false;
    i.setAttribute('aria-label', label);
    return i;
  };
  const groupCells = (tr: HTMLTableRowElement) => [...tr.querySelectorAll<HTMLTableCellElement>('td.rg-val')];
  const boxOf = (td: Element) => td.querySelector('input')!;
  const valueOf = (td: HTMLTableCellElement): GroupValue => drawn.get(td) ?? boxOf(td).value.trim();
  const valuesOf = (tr: HTMLTableRowElement) => groupCells(tr).map(valueOf);
  const filled = (tr: HTMLTableRowElement) => valuesOf(tr).some(groupGiven);
  const renumber = () => {
    // a compound's number counts only the rows with a group filled in (read() leaves blank ones out),
    // and the blank rows after the last of them, which are the next compounds
    const rows = [...body.rows];
    const last = rows.map(filled).lastIndexOf(true);
    const counted = rows.filter((tr, i) => i > last || filled(tr));
    const typed = counted.map((tr) => boxOf(tr.cells[0]).value), given = counted.filter(filled).length;
    // (a number typed in a blank row takes none from the compounds: the table won't have it)
    const numbers = [...seriesNumbers(typed.slice(0, given)), ...seriesNumbers(typed).slice(given)];
    let next = 0;
    rows.forEach((tr, i) => {
      const no = boxOf(tr.cells[0]);
      no.placeholder = numbers[next] ?? '';
      if (counted[next] === tr) next++;
      no.setAttribute('aria-label', `Compound ${i + 1} number`);
      groupCells(tr).forEach((td, k) => {
        const name = `Compound ${i + 1} ${labels[k]}`;
        boxOf(td).setAttribute('aria-label', name);
        td.querySelector('.rg-draw')?.setAttribute('aria-label', `Draw ${name}`);
        td.querySelector('.rg-pic')?.setAttribute('aria-label', `${name}, drawn${groupText(valueOf(td)) ? ` (${groupText(valueOf(td))})` : ''}. Edit Drawing`);
      });
    });
  };
  /** Show a cell as typed, or as the group drawn for it. */
  const show = (td: HTMLTableCellElement, v: GroupValue) => {
    const box = boxOf(td), pencil = td.querySelector<HTMLButtonElement>('.rg-draw');
    td.querySelectorAll('.rg-pic, .rg-undraw').forEach((x) => x.remove());
    const isDrawn = typeof v !== 'string';
    box.hidden = isDrawn;
    if (pencil) pencil.hidden = isDrawn;
    if (!isDrawn) { drawn.delete(td); box.value = v; return; }
    drawn.set(td, v);
    box.value = '';
    const pic = document.createElement('button');
    pic.type = 'button';
    pic.className = 'rg-pic';
    pic.title = 'Edit Drawing';
    if (host.picture) pic.append(host.picture(v));
    if (v.text) { const t = document.createElement('span'); t.textContent = v.text; pic.append(t); }
    pic.addEventListener('click', () => void draw(td));
    const off = document.createElement('button');
    off.type = 'button';
    off.className = 'plate-x rg-undraw';
    off.textContent = '×';
    off.title = 'Remove drawing';
    off.setAttribute('aria-label', 'Remove drawing');
    off.addEventListener('click', () => { show(td, ''); changed(); box.focus(); });
    td.firstElementChild!.append(pic, off);
  };
  const draw = async (td: HTMLTableCellElement) => {
    hidePreview();
    const v = valueOf(td);
    const got = await host.draw?.(labels[td.cellIndex - 1], typeof v === 'string' ? { typed: v } : { group: v });
    if (!td.isConnected) return;
    if (got) { show(td, got); changed(); }
    (td.querySelector<HTMLElement>('.rg-pic') ?? td.querySelector<HTMLElement>('.rg-draw'))?.focus();
  };
  const addRow = (r: RGroupRow = { values: [] }, at = body.rows.length): HTMLTableRowElement => {
    const tr = body.insertRow(at);
    tr.insertCell().append(cellInput(r.number ?? '', ''));
    labels.forEach((l, k) => {
      const td = tr.insertCell();
      td.className = 'rg-val';
      const line = document.createElement('div');
      line.append(cellInput('', l));
      if (host.draw) {
        const b = document.createElement('button'), why = host.cantDraw?.(l) ?? null;
        b.type = 'button';
        b.className = 'rg-draw';
        b.innerHTML = PENCIL;
        b.title = why ?? `Draw ${l}`;
        b.disabled = !!why;
        b.addEventListener('click', () => void draw(td));
        line.append(b);
      }
      td.append(line);
      show(td, r.values[k] ?? '');
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'plate-x';
    del.textContent = '×';
    del.title = 'Delete compound';
    del.setAttribute('aria-label', 'Delete compound');
    del.addEventListener('click', () => { hidePreview(); tr.remove(); if (!body.rows.length) addRow(); changed(); });
    tr.insertCell().append(del);
    return tr;
  };

  // the whole structure of the compound the pointer rests on, beside the window where there is room
  let timer = 0, tip: HTMLElement | null = null, over: HTMLTableRowElement | null = null;
  const hidePreview = () => { clearTimeout(timer); tip?.remove(); tip = null; };
  const showPreview = (tr: HTMLTableRowElement) => {
    hidePreview();
    if (!tr.isConnected || !filled(tr)) return;
    const pic = host.preview?.(valuesOf(tr));
    if (!pic) return;
    tip = document.createElement('div');
    tip.className = 'calc-mol-tip rg-preview';
    tip.setAttribute('role', 'tooltip');
    const paper = document.createElement('div');
    paper.className = 'calc-mol-tip-paper';
    paper.append(pic);
    const no = boxOf(tr.cells[0]), name = document.createElement('div');
    name.className = 'calc-mol-tip-cap';
    name.textContent = no.value.trim() || no.placeholder;
    tip.append(paper, name);
    popupHost(table).append(tip);
    const r = tr.getBoundingClientRect(), w = table.closest('dialog')?.getBoundingClientRect() ?? r, t = tip.getBoundingClientRect();
    const x = w.right + 8 + t.width <= innerWidth - 8 ? w.right + 8 : w.left - 8 - t.width >= 8 ? w.left - 8 - t.width : Math.max(8, Math.min(r.right + 8, innerWidth - t.width - 8));
    const y = Math.max(8, Math.min((r.top + r.bottom) / 2 - t.height / 2, innerHeight - t.height - 8));
    tip.style.left = `${Math.round(x)}px`;
    tip.style.top = `${Math.round(y)}px`;
  };
  if (host.preview) {
    body.addEventListener('pointermove', (e) => {
      const tr = (e.target as Element).closest('tr');
      if (e.pointerType === 'touch' || e.buttons || (tr === over && tip)) return;
      if (tr !== over) hidePreview();
      over = tr;
      clearTimeout(timer);
      if (tr) timer = window.setTimeout(() => showPreview(tr), PREVIEW_AFTER);
    });
    // (touch has no pointer to rest: a press held on the row)
    body.addEventListener('pointerdown', (e) => {
      const tr = (e.target as Element).closest('tr');
      if (e.pointerType === 'touch' && tr) timer = window.setTimeout(() => showPreview(tr), PREVIEW_AFTER);
    });
    for (const t of ['pointerup', 'pointercancel'] as const) body.addEventListener(t, (e) => { if (e.pointerType === 'touch' && !tip) clearTimeout(timer); });
    body.addEventListener('pointerleave', (e) => { over = null; if (e.pointerType !== 'touch') hidePreview(); });
    for (const t of ['pointerdown', 'keydown', 'input'] as const) table.addEventListener(t, hidePreview, true);
  }
  /** A change that no box tells of (a group drawn or taken away). */
  const changed = () => { renumber(); table.dispatchEvent(new CustomEvent('rg-change', { bubbles: true })); };

  for (const r of start) addRow(r);
  while (body.rows.length < 2) addRow();
  renumber();
  table.addEventListener('input', renumber);
  // paste a block of cells: fill across and down from the cell pasted into, adding rows as needed
  table.addEventListener('paste', (e) => {
    // (after a refused copy of a drawing the text on the clipboard is older than the copy: the window says so instead)
    if (copyWasRefused()) return;
    const t = e.target as HTMLElement;
    const text = e.clipboardData?.getData('text/plain') ?? '';
    // (a row that starts or ends with an empty cell has a tab at that end, which still makes it cells)
    if (!(t instanceof HTMLInputElement) || !isCellBlock(text)) return;
    e.preventDefault();
    const td = t.closest('td')!, tr = td.parentElement as HTMLTableRowElement;
    const col0 = td.cellIndex, row0 = tr.sectionRowIndex;
    // (one row's empty cells at its end are not written: Me then a tab leaves the next box as it was)
    let lines = withoutTrailingBlanks(text.replace(/\r/g, '').split('\n').filter((l, i, a) => l.trim() || i < a.length - 1).map((l) => l.split('\t').map((c) => c.trim())), (c) => c === '');
    if (lines.length > 1 && isHeader(lines[0], labels, col0)) lines = lines.slice(1);
    lines.forEach((cells, i) => {
      const row = body.rows[row0 + i] ?? addRow();
      cells.forEach((c, k) => {
        const at = row.cells[col0 + k], box = at?.querySelector('input');
        if (!box) return;
        // (an empty cell leaves a drawing alone: it is empty where a drawing was copied from)
        if (at.classList.contains('rg-val')) { if (c || !drawn.has(at as HTMLTableCellElement)) show(at as HTMLTableCellElement, c); } else box.value = c;
      });
    });
    renumber();
  });
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'plate-add';
  add.textContent = '+ Compound';
  add.addEventListener('click', () => { const tr = addRow(); renumber(); tr.querySelector<HTMLInputElement>('td.rg-val input')?.focus(); });
  const scroll = document.createElement('div');
  scroll.className = 'rg-grid-scroll';
  scroll.addEventListener('scroll', hidePreview);
  scroll.append(table);
  wrap.append(head, scroll, add);
  return {
    el: wrap,
    read: () => [...body.rows].map((tr) => {
      const n = boxOf(tr.cells[0]).value.trim();
      return { ...(n ? { number: n } : {}), values: valuesOf(tr) };
    }).filter((r) => r.values.some(groupGiven)),
  };
}
