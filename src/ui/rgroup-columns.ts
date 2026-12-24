// The R-Group Table's columns: one list of the calculated columns and the ones filled in by hand, each
// switched on or off by its box and moved by its grip (dragged, or with the arrow keys).

import { CALCULATED_COLUMNS, CUSTOM_MAX, NAME_MAX, type RGroupColumn } from '../chem/rgroup';
import { addInfo } from './info-tip';
import { dragRow, moved } from './row-drag';

const GRIP = '<svg viewBox="0 0 10 14" width="8" height="12" aria-hidden="true" fill="currentColor"><circle cx="3" cy="3" r="1.1"/><circle cx="7" cy="3" r="1.1"/><circle cx="3" cy="7" r="1.1"/><circle cx="7" cy="7" r="1.1"/><circle cx="3" cy="11" r="1.1"/><circle cx="7" cy="11" r="1.1"/></svg>';

/** The list, starting from `start`. `read` leaves out custom columns with no name. */
export function rGroupColumnList(start: readonly RGroupColumn[]): { el: HTMLElement; read(): RGroupColumn[] } {
  let cols: RGroupColumn[] = start.map((c) => ({ ...c }));
  const wrap = document.createElement('div');
  wrap.className = 'rg-cols';
  const head = document.createElement('h3');
  head.className = 'rg-grid-title';
  head.textContent = 'Columns';
  addInfo(head, 'The columns after the R groups, in this order. Check the ones to show; drag a grip, or press ↑ or ↓ on it, to move a column. Formula, MW and Exact mass are calculated. Columns you add are left empty to fill in.');
  const list = document.createElement('div');
  list.className = 'rg-col-list';
  list.setAttribute('role', 'list');
  const items = () => [...list.children] as HTMLElement[];
  const nameOf = (c: RGroupColumn) => (c.kind === 'custom' ? c.name.trim() || 'New column' : CALCULATED_COLUMNS[c.kind]);
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'plate-add';
  add.textContent = '+ Column';
  /** The rows drawn again, the focus on `focus` of row `at`. */
  const draw = (at = -1, focus = '') => {
    list.replaceChildren(...cols.map((c, i) => {
      const row = document.createElement('div');
      row.className = 'rg-col';
      row.setAttribute('role', 'listitem');
      const grip = document.createElement('button');
      grip.type = 'button';
      grip.className = 'rg-col-grip';
      grip.innerHTML = GRIP;
      grip.title = 'Drag to move, or press ↑ or ↓';
      const named = () => { grip.setAttribute('aria-label', `Move ${nameOf(c)}`); on.setAttribute('aria-label', `Show ${nameOf(c)}`); };
      grip.addEventListener('pointerdown', (e) => dragRow(e, row, items, (from, to) => { cols = moved(cols, from, to); draw(cols.indexOf(c), '.rg-col-grip'); }));
      grip.addEventListener('keydown', (e) => {
        const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 2 : -1;
        if (to < 0 || to > cols.length) return;
        e.preventDefault();
        cols = moved(cols, i, to);
        draw(cols.indexOf(c), '.rg-col-grip');
      });
      const on = document.createElement('input');
      on.type = 'checkbox';
      on.checked = c.on;
      on.addEventListener('change', () => { c.on = on.checked; });
      row.append(grip, on);
      if (c.kind === 'custom') {
        const name = document.createElement('input');
        name.type = 'text';
        name.value = c.name;
        name.maxLength = NAME_MAX;
        name.placeholder = 'e.g. ee (%)';
        name.setAttribute('aria-label', 'Column heading');
        name.addEventListener('input', () => { c.name = name.value; named(); });
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'plate-x';
        del.textContent = '×';
        del.title = 'Delete column';
        del.setAttribute('aria-label', 'Delete column');
        del.addEventListener('click', () => { cols = cols.filter((x) => x !== c); draw(Math.min(i, cols.length - 1), '.rg-col-grip'); });
        row.append(name, del);
      } else {
        const name = document.createElement('span');
        name.textContent = nameOf(c);
        name.addEventListener('click', () => on.click());
        row.append(name);
      }
      named();
      return row;
    }));
    items()[at]?.querySelector<HTMLElement>(focus)?.focus();
    add.disabled = cols.filter((c) => c.kind === 'custom').length >= CUSTOM_MAX;
    add.title = add.disabled ? `Up to ${CUSTOM_MAX} added columns` : '';
    if (at >= 0) wrap.dispatchEvent(new CustomEvent('rg-change', { bubbles: true }));
  };
  add.addEventListener('click', () => { cols.push({ kind: 'custom', name: '', on: true }); draw(cols.length - 1, 'input[type=text]'); });
  draw();
  wrap.append(head, list, add);
  return { el: wrap, read: () => cols.filter((c) => c.kind !== 'custom' || c.name.trim()).map((c) => (c.kind === 'custom' ? { ...c, name: c.name.trim() } : { ...c })) };
}
