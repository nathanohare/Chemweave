// Chemistry ▸ Polymers and R-Groups ▸ R-Group Table…'s compounds (retrospective audit G5-10): a small grid, one row per
// compound and one column per R group, with an optional number of its own, in place of typed
// lines. Cells pasted from Excel (tabs and new lines) fill the grid from the cell pasted into.

import { addInfo } from './info-tip';
import { copyWasRefused } from '../io/clipboard';
import { isCellBlock, withoutTrailingBlanks } from './paste-cells';

export interface RGroupRow { number?: string; values: string[] }

export interface RGroupGrid {
  el: HTMLElement;
  /** The rows with any group filled in, in order. */
  read(): RGroupRow[];
  /** Show the numbers the rows will get (after the compound number prefix changes). */
  refresh(): void;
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

export function rGroupGrid(labels: readonly string[], start: readonly RGroupRow[], numberHint: (i: number) => string): RGroupGrid {
  const wrap = document.createElement('div');
  wrap.className = 'rg-grid-wrap';
  const head = document.createElement('h3');
  head.className = 'rg-grid-title';
  head.textContent = 'Compounds';
  addInfo(head, 'One row per compound. Type each group as you would label an atom (Me, Ph, OMe, CO₂Et, Cl, H), or paste cells from Excel. No. gives a compound its own number; leave it empty to number them in order.');
  const table = document.createElement('table');
  table.className = 'rg-grid';
  const hr = table.createTHead().insertRow();
  for (const t of ['No.', ...labels, '']) { const th = document.createElement('th'); th.textContent = t; hr.append(th); }
  const body = table.createTBody();
  const cellInput = (value: string, label: string) => {
    const i = document.createElement('input');
    i.type = 'text';
    i.value = value;
    i.spellcheck = false;
    i.setAttribute('aria-label', label);
    return i;
  };
  const filled = (tr: HTMLTableRowElement) => [...tr.querySelectorAll<HTMLInputElement>('td.rg-val input')].some((x) => x.value.trim());
  const renumber = () => {
    // a compound's number counts only the rows with a group filled in (read() leaves blank ones out),
    // and the blank rows after the last of them, which are the next compounds
    const rows = [...body.rows];
    const last = rows.map(filled).lastIndexOf(true);
    let before = 0;
    rows.forEach((tr, i) => {
      const no = tr.cells[0].querySelector('input')!;
      no.placeholder = numberHint(before);
      if (i > last || filled(tr)) before++;
      label(tr, no, i);
    });
  };
  const label = (tr: HTMLTableRowElement, no: HTMLInputElement, i: number) => {
    no.setAttribute('aria-label', `Compound ${i + 1} number`);
    [...tr.querySelectorAll<HTMLInputElement>('td.rg-val input')].forEach((x, k) => x.setAttribute('aria-label', `Compound ${i + 1} ${labels[k]}`));
  };
  const addRow = (r: RGroupRow = { values: [] }, at = body.rows.length): HTMLTableRowElement => {
    const tr = body.insertRow(at);
    tr.insertCell().append(cellInput(r.number ?? '', ''));
    labels.forEach((l, k) => { const td = tr.insertCell(); td.className = 'rg-val'; td.append(cellInput(r.values[k] ?? '', l)); });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'plate-x';
    del.textContent = '×';
    del.title = 'Delete compound';
    del.setAttribute('aria-label', 'Delete compound');
    del.addEventListener('click', () => { tr.remove(); if (!body.rows.length) addRow(); renumber(); });
    tr.insertCell().append(del);
    return tr;
  };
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
      cells.forEach((c, k) => { const box = row.cells[col0 + k]?.querySelector('input'); if (box) box.value = c; });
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
  scroll.append(table);
  wrap.append(head, scroll, add);
  return {
    el: wrap,
    read: () => [...body.rows].map((tr) => {
      const n = tr.cells[0].querySelector('input')!.value.trim();
      const values = [...tr.querySelectorAll<HTMLInputElement>('td.rg-val input')].map((x) => x.value.trim());
      return { ...(n ? { number: n } : {}), values };
    }).filter((r) => r.values.some((v) => v)),
    refresh: renumber,
  };
}
