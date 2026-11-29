// What the buttons in a dashboard's header open (SI Project tab): the ID table of a Data section,
// or of every Data section on the project's Dashboard, and the default fields, a section's or the
// project's. Each is edited in its window and saved when the window is, as one step of Undo.

import { fieldDef, type FieldEntry } from '../si/fields';
import { fieldLabelNodes } from './field-label';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** One Data section's ID table in the window. */
export interface IdGroup {
  /** Its heading (the project's window: the section's name; '' for none). */
  title: string;
  ids: string[];
  /** Who has each row: the compound's name (and its Manual ID), '' when no compound has it yet. */
  who: string[];
  /** A warning about a row's ID ('' for none). */
  warn(row: number): string;
}

/** The ID tables to edit: `read()` gives each group's IDs as typed (empty rows at the end left off). */
export function idTableBody(groups: IdGroup[]): { el: HTMLElement; read(): string[][] } {
  const box = el('div', 'si-iddlg');
  const inputs: HTMLInputElement[][] = [];
  for (const g of groups) {
    if (g.title) box.append(el('h3', 'si-iddlg-sec', g.title));
    const grid = el('div', 'si-idgrid');
    const list: HTMLInputElement[] = [];
    inputs.push(list);
    const addRow = (i: number): void => {
      const input = el('input');
      input.value = g.ids[i] ?? '';
      input.setAttribute('aria-label', `${g.title ? `${g.title}: ` : ''}ID for row ${i + 1}`);
      // (typing in the last row gives one more empty row under it)
      input.addEventListener('input', () => { if (list[list.length - 1] === input && input.value.trim()) addRow(list.length); });
      // (Enter goes to the next row, as in a spreadsheet's column, rather than saving the window; Shift+Enter goes back)
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
        e.preventDefault();
        const at = list.indexOf(input) + (e.shiftKey ? -1 : 1);
        if (at >= 0 && at === list.length) addRow(at);
        list[at]?.focus();
        list[at]?.select();
      });
      list.push(input);
      const r = el('div', 'si-idrow');
      const warn = g.warn(i);
      r.append(el('span', 'si-rown', String(i + 1)), input, el('span', 'si-idwho', g.who[i] ?? ''), warn ? el('span', 'si-chip warn', warn) : el('span'));
      grid.append(r);
    };
    const n = Math.max(g.ids.length + 1, g.who.length, 3);
    for (let i = 0; i < n; i++) addRow(i);
    box.append(grid);
  }
  return {
    el: box,
    read: () => inputs.map((list) => {
      const ids = list.map((i) => i.value.trim());
      while (ids.length && !ids[ids.length - 1]) ids.pop();
      return ids;
    }),
  };
}

/**
 * A list of fields to edit: which are required, their order, take one off, add one (`add` asks
 * which). `everySection`: the project's window, with a box to give the list to every Data section.
 */
export function fieldsBody(entries: FieldEntry[], add: (have: FieldEntry[]) => Promise<FieldEntry | null>, everySection = false): { el: HTMLElement; read(): { entries: FieldEntry[]; everySection: boolean } } {
  let list = entries.map((e) => ({ ...e }));
  const box = el('div', 'si-fielddlg');
  const rows = el('div', 'si-fieldlist');
  const draw = (): void => {
    rows.replaceChildren();
    list.forEach((e, i) => {
      const r = el('div', 'si-fieldrow');
      const req = el('input');
      req.type = 'checkbox';
      req.checked = !!e.required;
      req.title = 'Required';
      req.addEventListener('change', () => { list[i] = { ...list[i], required: req.checked }; });
      const lab = el('label', 'si-fieldname');
      const name = el('span');
      name.append(...fieldLabelNodes(fieldDef(e)?.label ?? e.custom?.label ?? e.key));
      lab.append(req, name);
      const up = el('button', 'si-mini', '▲');
      up.type = 'button';
      up.title = 'Move Up';
      up.setAttribute('aria-label', 'Move Up');
      up.disabled = i === 0;
      up.addEventListener('click', () => {
        [list[i - 1], list[i]] = [list[i], list[i - 1]];
        draw();
        // (the keys stay with the row moved: its ▲, or its box when it is first now and its ▲ is off)
        const moved = rows.querySelectorAll<HTMLElement>('.si-fieldrow')[i - 1];
        const upNow = moved?.querySelector<HTMLButtonElement>('button');
        (upNow && !upNow.disabled ? upNow : moved?.querySelector('input'))?.focus();
      });
      const rm = el('button', 'si-mini', '✕');
      rm.type = 'button';
      rm.title = 'Remove';
      rm.setAttribute('aria-label', 'Remove');
      rm.addEventListener('click', () => {
        list = list.filter((_, j) => j !== i);
        draw();
        // (the keys go to the row that took its place, or the one above when it was last, or Add Field…)
        const all = rows.querySelectorAll<HTMLElement>('.si-fieldrow');
        const next = all[Math.min(i, all.length - 1)];
        (next?.querySelectorAll<HTMLButtonElement>('button')[1] ?? addBtn).focus();
      });
      r.append(lab, up, rm);
      rows.append(r);
    });
    if (!list.length) rows.append(el('p', 'muted si-note', 'No fields: new compound pages start empty.'));
  };
  draw();
  const more = el('div', 'si-fielddlg-foot');
  const addBtn = el('button', 'si-btn', 'Add Field…');
  addBtn.type = 'button';
  addBtn.addEventListener('click', () => void add(list).then((got) => { if (got) { list.push({ ...got, required: got.required ?? false }); draw(); } }));
  more.append(addBtn);
  let all: HTMLInputElement | null = null;
  if (everySection) {
    const lab = el('label', 'si-fielddlg-all');
    all = el('input');
    all.type = 'checkbox';
    lab.append(all, document.createTextNode('Also apply to every Data section'));
    more.append(lab);
  }
  box.append(rows, more);
  return { el: box, read: () => ({ entries: list.map((e) => ({ ...e })), everySection: !!all?.checked }) };
}
