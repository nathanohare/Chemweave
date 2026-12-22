// The editors on the tabs of a Data section's page and of the project's Dashboard (SI Project
// tab): the ID table of a Data section (or of every one), and the default fields, a section's or
// the project's. Each change is given to the page as it is made; the page saves it.

import { patternIds, type IdPattern } from '../si/compound-ids';
import { CORE_FIELDS, LIBRARY_FIELDS, fieldDef, type FieldEntry } from '../si/fields';
import { MENTION } from '../si/markup';
import { ask } from './ask';
import { fieldLabelNodes } from './field-label';
import { dragPress } from './drag-press';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** One Data section's ID table in the editor. */
export interface IdGroup {
  /** Its heading (the project's ID Tables: the section's name; '' for none). */
  title: string;
  ids: string[];
  /** Who has each row: the compound's name (and its Manual ID), '' when no compound has it yet. */
  who: string[];
  /** The compound in each row (its id), for the structure shown when the mouse rests on its name. */
  compounds?: string[];
  /** A warning about a row's ID as saved ('' for none). */
  warn(row: number): string;
}

/** Asks for a pattern (Fill from Pattern): the IDs it makes, a problem with what was typed, or null when canceled. */
export async function askPatternIds(count: number): Promise<{ ids: string[] } | { problem: string } | null> {
  const got = await ask('Fill from Pattern', [
    { name: 'prefix', label: 'Starts with', value: '', placeholder: 'e.g. 3 or S' },
    { name: 'style', label: 'Then', value: 'letters', options: [{ value: 'letters', label: 'letters (a, b, c…)' }, { value: 'numbers', label: 'numbers (1, 2, 3…)' }] },
    { name: 'start', label: 'From', value: 'a', placeholder: 'a or 1' },
    { name: 'count', label: 'How many', value: String(Math.max(count, 1)), type: 'number', min: 1, max: 999 },
  ], { ok: 'Fill', note: 'The ID table gets this many IDs, from row 1. Manual IDs on compounds stay as they are.' });
  if (!got) return null;
  try { return { ids: patternIds(got.prefix.trim(), got.style as IdPattern, got.start.trim(), Math.max(0, Math.round(Number(got.count) || 0))) }; } catch (e) { return { problem: e instanceof Error ? e.message : String(e) }; }
}

export interface IdTableOptions {
  /** The project is open read-only: everything shown, nothing changed. */
  readOnly?: boolean;
  /** Fill from Pattern's question (askPatternIds; a test gives its own answer). */
  pattern?: (count: number) => Promise<{ ids: string[] } | { problem: string } | null>;
  /** Each change made (an ID typed and left, a row moved, put in or taken out, a pattern): the tables as `read()` gives them. */
  onChange?: (tables: string[][]) => void;
}

/**
 * The ID tables to edit: type in a row, drag a row's handle (or Alt+↑/↓) to move its ID, Insert
 * Row and Delete Row at the row picked, Fill from Pattern for the table picked. The compounds stay
 * where they are: an ID moved, put in or taken out changes which compound has which ID. `read()`
 * gives each group's IDs, trimmed, with the empty rows at the end left off.
 */
export function idTableBody(groups: IdGroup[], opts: IdTableOptions = {}): { el: HTMLElement; read(): string[][]; flush(): void; repaint(): void } {
  const box = el('div', 'si-iddlg');
  const ids = groups.map((g) => g.ids.slice());
  const grids: HTMLElement[] = [];
  let cur: { g: number; i: number } | null = null;
  const read = (): string[][] => ids.map((list) => {
    const out = list.map((i) => i.trim());
    while (out.length && !out[out.length - 1]) out.pop();
    return out;
  });
  /** The tables as last given to the page (what the warnings are about). */
  let committed = groups.map((g) => g.ids.map((x) => x.trim()));
  const changed = (): void => { committed = read(); opts.onChange?.(committed); };
  /** Shows the warnings again (after the page has checked the IDs saved). */
  const repaint = (): void => grids.forEach((grid, g) => {
    for (const r of grid.querySelectorAll<HTMLElement>('.si-idrow')) r.lastElementChild!.replaceWith(chipOf(g, Number(r.dataset.row)));
  });
  // the commands, over the tables
  const bar = el('div', 'si-iddlg-bar');
  const cmd = (label: string, tip: string, run: () => void | Promise<void>): HTMLButtonElement => {
    const b = el('button', 'si-btn', label);
    b.type = 'button';
    b.title = tip;
    // (the row picked keeps the keys' place: the button is not focused by a mouse press)
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => { if (!opts.readOnly) void run(); });
    bar.append(b);
    return b;
  };
  const problem = el('span', 'si-iddlg-problem muted');
  const insertBtn = cmd('Insert Row', 'Put an empty row above the selected row: the IDs from there move down one row', () => {
    if (!cur) return;
    pad(cur.g, cur.i);
    ids[cur.g].splice(cur.i, 0, '');
    draw(cur.g, cur.i);
    changed();
  });
  const deleteBtn = cmd('Delete Row', 'Delete the selected row; the IDs below it shift up one row', () => {
    if (!cur) return;
    if (cur.i < ids[cur.g].length) ids[cur.g].splice(cur.i, 1);
    draw(cur.g, cur.i);
    changed();
  });
  const fillBtn = cmd('Fill from Pattern…', 'Fill the selected table from a pattern, from row 1: 3a, 3b, 3c… or S1, S2, S3…', async () => {
    const g = cur?.g ?? 0;
    const got = await (opts.pattern ?? askPatternIds)(Math.max(groups[g].who.length, 1));
    if (!got) return;
    if ('problem' in got) { problem.textContent = got.problem; return; }
    problem.textContent = '';
    ids[g] = got.ids.slice();
    draw(g, 0);
    changed();
  });
  bar.append(problem);
  box.append(bar);
  const tips = new Map([insertBtn, deleteBtn, fillBtn].map((b) => [b, b.title]));
  /** A button turned off says why in its tooltip (S15). */
  const able = (b: HTMLButtonElement, on: boolean, why: string): void => { b.disabled = !on; b.title = on ? tips.get(b)! : why; };
  const enable = (): void => {
    const locked = 'The project is open read-only';
    const why = opts.readOnly ? locked : 'Click a row first (its ID box)';
    able(insertBtn, !!cur && !opts.readOnly, why);
    able(deleteBtn, !!cur && !opts.readOnly, why);
    // (with one table there is only one to fill)
    able(fillBtn, !opts.readOnly && (!!cur || groups.length <= 1), opts.readOnly ? locked : 'Click a row of the table to fill first');
  };
  const pad = (g: number, n: number): void => { while (ids[g].length < n) ids[g].push(''); };
  const move = (g: number, from: number, to: number): void => {
    if (opts.readOnly || from === to || to < 0) return;
    pad(g, Math.max(from, to) + 1);
    const [x] = ids[g].splice(from, 1);
    ids[g].splice(to, 0, x);
    draw(g, to);
    changed();
  };
  const inputsOf = (g: number): HTMLInputElement[] => [...grids[g].querySelectorAll<HTMLInputElement>('input')];
  /** A row's warning chip: the report's warning about the ID saved in that row, while the row still has it. */
  const chipOf = (g: number, i: number): HTMLElement => {
    const v = (ids[g][i] ?? '').trim();
    const warn = v === (committed[g][i] ?? '') ? groups[g].warn(i) : '';
    return warn ? el('span', 'si-chip warn', warn) : el('span', 'si-idwarn');
  };
  /** Row `i` of table `g`, put at the end of its grid. */
  const addRow = (g: number, i: number): void => {
    const grp = groups[g];
    const grid = grids[g];
    const input = el('input');
    input.value = ids[g][i] ?? '';
    input.setAttribute('aria-label', `${grp.title ? `${grp.title}: ` : ''}ID for row ${i + 1}`);
    input.addEventListener('focus', () => { cur = { g, i }; enable(); });
    input.addEventListener('input', () => {
      pad(g, i + 1);
      ids[g][i] = input.value;
      // (typing in the last row gives one more empty row under it; the row typed in stays as it is)
      if (!e_composing && i === inputsOf(g).length - 1 && input.value.trim()) addRow(g, i + 1);
    });
    let e_composing = false;
    input.addEventListener('compositionstart', () => { e_composing = true; });
    input.addEventListener('compositionend', () => { e_composing = false; input.dispatchEvent(new Event('input')); });
    // (a typed ID counts once it is left, or Enter is pressed; the page saves only what differs)
    input.addEventListener('blur', changed);
    input.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      // (Alt+↑/↓ moves the row's ID, as a drag of its handle does)
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(g, i, i + (e.key === 'ArrowUp' ? -1 : 1)); return; }
      // (Enter goes to the next row, as in a spreadsheet's column, rather than leaving the table; Shift+Enter goes back)
      if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      changed();
      const at = i + (e.shiftKey ? -1 : 1);
      if (at < 0) return;
      if (at >= inputsOf(g).length && opts.readOnly) return;
      if (at >= inputsOf(g).length) { pad(g, at); addRow(g, at); }
      const next = inputsOf(g)[at];
      next.focus();
      next.select();
    });
    const grip = el('span', 'si-idgrip', '⠿');
    grip.title = 'Drag to move this ID to another row (or Alt+↑ and Alt+↓)';
    grip.setAttribute('aria-hidden', 'true');
    grip.addEventListener('pointerdown', (e) => dragFrom(e, g, i));
    const who = el('span', 'si-idwho', grp.who[i] ?? '');
    const c = grp.compounds?.[i];
    // (marked as a compound's mention: the page's tooltip shows its structure)
    if (c) { who.classList.add('si-mention'); who.dataset.ref = MENTION + c; }
    const r = el('div', 'si-idrow');
    r.dataset.row = String(i);
    r.append(grip, el('span', 'si-rown', String(i + 1)), input, who, chipOf(g, i));
    grid.append(r);
  };
  /** Draws a table again from its IDs, with the keys in row `focus` (none: where they were). */
  const draw = (g: number, focus?: number): void => {
    grids[g].replaceChildren();
    const n = Math.max(ids[g].length + 1, groups[g].who.length, 3);
    for (let i = 0; i < n; i++) addRow(g, i);
    if (focus !== undefined) {
      const at = Math.min(focus, n - 1);
      inputsOf(g)[at].focus();
      cur = { g, i: at };
    }
    enable();
  };
  /** A row's handle pressed: the row under the pointer when it is let go gets the ID. */
  const dragFrom = (e: PointerEvent, g: number, from: number): void => {
    if (!dragPress(e)) return;
    const rows = inputsOf(g);
    // (not in a locked table: a project open read-only)
    if (opts.readOnly || rows[from]?.disabled) return;
    e.preventDefault();
    const grip = e.currentTarget as HTMLElement;
    let to = from;
    const mark = (): void => rows.forEach((x, k) => {
      x.classList.toggle('si-iddrop-above', k === to && to < from);
      x.classList.toggle('si-iddrop-below', k === to && to > from);
    });
    const at = (y: number): number => {
      const k = rows.findIndex((x) => { const r = x.getBoundingClientRect(); return y < r.top + r.height / 2; });
      // (the gap the pointer is in: above a row's middle, before that row; past the last row's middle, after it)
      const gap = k < 0 ? rows.length : k;
      return gap > from ? gap - 1 : gap;
    };
    try { grip.setPointerCapture(e.pointerId); } catch { /* (no pointer capture: the moves still come while the button is down over the page) */ }
    grip.classList.add('si-idgrip-moving');
    const moved = (ev: PointerEvent): void => { to = at(ev.clientY); mark(); };
    const done = (ev: PointerEvent): void => {
      grip.removeEventListener('pointermove', moved);
      grip.removeEventListener('pointerup', done);
      grip.removeEventListener('pointercancel', done);
      grip.classList.remove('si-idgrip-moving');
      to = ev.type === 'pointercancel' ? from : to;
      rows.forEach((x) => x.classList.remove('si-iddrop-above', 'si-iddrop-below'));
      move(g, from, to);
    };
    grip.addEventListener('pointermove', moved);
    grip.addEventListener('pointerup', done);
    grip.addEventListener('pointercancel', done);
  };
  groups.forEach((g, gi) => {
    if (g.title) box.append(el('h3', 'si-iddlg-sec', g.title));
    const grid = el('div', 'si-idgrid si-iddlg-grid');
    grids.push(grid);
    box.append(grid);
    draw(gi);
  });
  /** Gives what was typed but not yet left to the page (before a save). */
  const flush = changed;
  return { el: box, read, flush, repaint };
}

/**
 * The fields to edit: every field there is, each with Use (a new compound page gets it) and
 * Required (it counts toward a page being complete; a required field is used); the fields used
 * first, in their order, which ▲ and ▼ change; the rest after them; Add Custom Field for one of
 * the person's own.
 */
export interface FieldsOptions {
  /** The project is open read-only: everything shown, nothing changed. */
  readOnly?: boolean;
  /** Asks for a field of the person's own (null: canceled). */
  addCustom(have: FieldEntry[]): Promise<FieldEntry | null>;
  /** Custom fields not used now, kept so they can be ticked again (they are listed after the others). */
  spare?: FieldEntry[];
  /** Each change made: the fields used, in order, as `read()` gives them, and the custom fields not used. */
  onChange?: (entries: FieldEntry[], spare: FieldEntry[]) => void;
  /** The project's list: Apply to Every Data Section gives the list shown to every Data section. */
  applyAll?: (entries: FieldEntry[]) => void;
}

export function fieldsBody(entries: FieldEntry[], opts: FieldsOptions): { el: HTMLElement; read(): FieldEntry[]; spare(): FieldEntry[] } {
  type Row = { e: FieldEntry; use: boolean };
  const known = new Set(entries.map((e) => e.key));
  let list: Row[] = [
    ...entries.map((e) => ({ e: { ...e, required: !!e.required }, use: true })),
    ...[...CORE_FIELDS, ...LIBRARY_FIELDS].filter((f) => !known.has(f.key)).map((f) => ({ e: { key: f.key, required: false }, use: false })),
    ...(opts.spare ?? []).filter((e) => e.custom && !known.has(e.key)).map((e) => ({ e: { ...e, required: false }, use: false })),
  ];
  const box = el('div', 'si-fielddlg');
  const rows = el('div', 'si-fieldgrid');
  const used = (): Row[] => list.filter((r) => r.use);
  const read = (): FieldEntry[] => used().map((r) => ({ ...r.e }));
  const spare = (): FieldEntry[] => list.filter((r) => !r.use && r.e.custom).map((r) => ({ key: r.e.key, custom: { ...r.e.custom } }));
  const changed = (): void => opts.onChange?.(read(), spare());
  /** Puts a row where it goes (the end of the used ones, or the top of the rest), then draws again with the keys on `focusKey`'s `part`. */
  const place = (row: Row): void => {
    list = list.filter((r) => r !== row);
    const n = used().length;
    list.splice(n, 0, row);
  };
  /** The row selected (by its key): the one Move Up and Move Down move. */
  let sel = '';
  const upBtn = el('button', 'si-btn si-fieldmove', '▲');
  const downBtn = el('button', 'si-btn si-fieldmove', '▼');
  const moveTips = new Map([[upBtn, 'Move Up: the selected field prints one place earlier (or Alt+↑)'], [downBtn, 'Move Down: the selected field prints one place later (or Alt+↓)']]);
  /** Moves the selected field one place (−1 up, +1 down) among the fields used. */
  const moveSel = (by: number, part = ''): void => {
    if (opts.readOnly) return;
    // (the keys stay on the field's box they were on, after the redraw)
    const on = document.activeElement;
    if (!part && on instanceof HTMLInputElement && rows.contains(on)) part = on.dataset.part ?? '';
    const i = list.findIndex((r) => r.e.key === sel);
    const to = i + by;
    if (i < 0 || !list[i].use || to < 0 || to >= used().length) return;
    [list[i], list[to]] = [list[to], list[i]];
    draw(sel, part);
    // (a button turned off now that had the keys gives them to the other one)
    if (document.activeElement instanceof HTMLButtonElement && document.activeElement.disabled) (document.activeElement === upBtn ? downBtn : upBtn).focus();
    changed();
  };
  /** Move Up and Move Down are on only for a used field that can go that way; off, their tooltip says why (S15). */
  const enableMoves = (): void => {
    const i = list.findIndex((r) => r.e.key === sel);
    const n = used().length;
    const why = opts.readOnly ? 'The project is open read-only' : i < 0 ? 'Select a field first (its name)' : !list[i].use ? 'Only fields used by default have an order' : '';
    for (const [b, to, end] of [[upBtn, i - 1, 'Already the first field'], [downBtn, i + 1, 'Already the last field used']] as const) {
      const on = !why && to >= 0 && to < n;
      b.disabled = !on;
      b.title = on ? moveTips.get(b)! : why || end;
    }
  };
  const draw = (focusKey = '', part = ''): void => {
    rows.replaceChildren();
    const head = (t: string, cls = ''): HTMLElement => el('span', 'si-fieldgrid-h' + (cls ? ' ' + cls : ''), t);
    rows.append(head('Field'), head('Use by Default', 'c'), head('Required', 'c'));
    list.forEach((row) => {
      const label = fieldDef(row.e)?.label ?? row.e.custom?.label ?? row.e.key;
      const name = el('span', 'si-fieldgrid-name' + (row.use ? '' : ' muted') + (row.e.key === sel ? ' sel' : ''));
      name.append(...fieldLabelNodes(label));
      if (row.e.custom) name.append(el('span', 'si-fieldgrid-own muted', ' (custom)'));
      const check = (part: string, on: boolean, tip: string): HTMLInputElement => {
        const b = el('input');
        b.type = 'checkbox';
        b.checked = on;
        b.title = tip;
        b.dataset.part = part;
        b.setAttribute('aria-label', `${label}: ${tip}`);
        b.disabled = !!opts.readOnly;
        // (a field's box focused or clicked selects the field (Safari doesn't focus a clicked box), for Move Up and Move Down; Alt+↑/↓ moves it)
        b.addEventListener('focus', () => pick(row.e.key));
        b.addEventListener('click', () => pick(row.e.key));
        b.addEventListener('keydown', (e) => {
          if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
          e.preventDefault();
          e.stopPropagation();
          pick(row.e.key);
          // (the keys stay on the box, in the row's new place)
          moveSel(e.key === 'ArrowUp' ? -1 : 1, part);
        });
        return b;
      };
      const use = check('use', row.use, 'Use by Default');
      const req = check('required', !!row.e.required, 'Required');
      use.addEventListener('change', () => {
        row.use = use.checked;
        // (a field not used can't be required)
        if (!row.use) row.e = { ...row.e, required: false };
        place(row);
        draw(row.e.key, 'use');
        changed();
      });
      req.addEventListener('change', () => {
        row.e = { ...row.e, required: req.checked };
        if (req.checked && !row.use) { row.use = true; place(row); draw(row.e.key, 'required'); }
        changed();
      });
      name.addEventListener('click', () => pick(row.e.key));
      name.dataset.key = row.e.key;
      rows.append(name, use, req);
    });
    enableMoves();
    if (focusKey && part) {
      const at = list.findIndex((r) => r.e.key === focusKey);
      const cells = [...rows.children].slice(3 + at * 3, 6 + at * 3);
      (cells.find((c) => c instanceof HTMLInputElement && c.dataset.part === part) as HTMLInputElement | undefined)?.focus();
    }
  };
  /** Selects a field (shown, and what Move Up and Move Down move). */
  const pick = (key: string): void => {
    if (sel === key) return;
    sel = key;
    for (const n of rows.querySelectorAll<HTMLElement>('.si-fieldgrid-name')) n.classList.toggle('sel', n.dataset.key === key);
    enableMoves();
  };
  draw();
  const more = el('div', 'si-fielddlg-foot');
  for (const [b, by] of [[upBtn, -1], [downBtn, 1]] as const) {
    b.type = 'button';
    b.setAttribute('aria-label', by < 0 ? 'Move Up' : 'Move Down');
    // (the field selected keeps its place: the button is not focused by a mouse press)
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => moveSel(by));
    // (Alt+↑/↓ here moves the selected field too, never the page's own Move Up and Move Down)
    b.addEventListener('keydown', (e) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      e.stopPropagation();
      moveSel(e.key === 'ArrowUp' ? -1 : 1);
    });
  }
  const addBtn = el('button', 'si-btn', 'Add Custom Field…');
  addBtn.type = 'button';
  addBtn.title = 'A custom field (Purity, for example): short or long text, a number with its unit, or files';
  addBtn.addEventListener('click', () => void opts.addCustom(list.map((r) => r.e)).then((got) => {
    if (!got) return;
    const row = { e: { ...got, required: !!got.required }, use: true };
    list.push(row);
    place(row);
    sel = row.e.key;
    draw(row.e.key, 'use');
    changed();
  }));
  addBtn.disabled = !!opts.readOnly;
  more.append(addBtn, upBtn, downBtn);
  if (opts.applyAll) {
    const all = el('button', 'si-btn', 'Apply to Every Data Section');
    all.type = 'button';
    all.title = 'Give this list to every Data section now (Undo takes it back); Project ▸ Apply Section Fields then gives the fields to the compounds already there';
    all.disabled = !!opts.readOnly;
    all.addEventListener('click', () => opts.applyAll!(read()));
    more.append(all);
  }
  box.append(more, rows);
  return { el: box, read, spare };
}
