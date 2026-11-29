// What the buttons in a dashboard's header open (SI Project tab): the ID table of a Data section,
// or of every Data section on the project's Dashboard, and the default fields, a section's or the
// project's. Each is edited in its window and saved when the window is, as one step of Undo.

import { patternIds, type IdPattern } from '../si/compound-ids';
import { CORE_FIELDS, LIBRARY_FIELDS, fieldDef, type FieldEntry } from '../si/fields';
import { MENTION } from '../si/markup';
import { ask } from './ask';
import { fieldLabelNodes } from './field-label';
import { MentionTip, type MentionInfo } from './si-mention-tip';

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
  /** A tooltip of its own for a compound's name (its structure): for a window, over the page and its own tooltip. On a page, the page's shows it. */
  tip?: (compoundId: string) => MentionInfo | null;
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
export function idTableBody(groups: IdGroup[], opts: IdTableOptions = {}): { el: HTMLElement; read(): string[][] } {
  const box = el('div', 'si-iddlg');
  const ids = groups.map((g) => g.ids.slice());
  const grids: HTMLElement[] = [];
  let cur: { g: number; i: number } | null = null;
  const read = (): string[][] => ids.map((list) => {
    const out = list.map((i) => i.trim());
    while (out.length && !out[out.length - 1]) out.pop();
    return out;
  });
  const changed = (): void => opts.onChange?.(read());
  // the commands, over the tables
  const bar = el('div', 'si-iddlg-bar');
  const cmd = (label: string, tip: string, run: () => void | Promise<void>): HTMLButtonElement => {
    const b = el('button', 'si-btn', label);
    b.type = 'button';
    b.title = tip;
    // (the row picked keeps the keys' place: the button is not focused by a mouse press)
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => void run());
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
  const deleteBtn = cmd('Delete Row', 'Take out the selected row: the IDs under it move up one row', () => {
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
  const enable = (): void => {
    insertBtn.disabled = deleteBtn.disabled = !cur;
    // (with one table there is only one to fill)
    fillBtn.disabled = !cur && groups.length > 1;
  };
  const pad = (g: number, n: number): void => { while (ids[g].length < n) ids[g].push(''); };
  const move = (g: number, from: number, to: number): void => {
    if (from === to || to < 0) return;
    pad(g, Math.max(from, to) + 1);
    const [x] = ids[g].splice(from, 1);
    ids[g].splice(to, 0, x);
    draw(g, to);
    changed();
  };
  const inputsOf = (g: number): HTMLInputElement[] => [...grids[g].querySelectorAll<HTMLInputElement>('input')];
  /** Draws a table again from its IDs, with the keys in row `focus` (none: where they were). */
  const draw = (g: number, focus?: number): void => {
    const grp = groups[g];
    const grid = grids[g];
    grid.replaceChildren();
    const n = Math.max(ids[g].length + 1, grp.who.length, 3);
    for (let i = 0; i < n; i++) {
      const input = el('input');
      input.value = ids[g][i] ?? '';
      input.setAttribute('aria-label', `${grp.title ? `${grp.title}: ` : ''}ID for row ${i + 1}`);
      input.addEventListener('focus', () => { cur = { g, i }; enable(); });
      input.addEventListener('input', () => {
        pad(g, i + 1);
        ids[g][i] = input.value;
        // (typing in the last row gives one more empty row under it)
        if (i === grid.querySelectorAll('input').length - 1 && input.value.trim()) {
          const at = input.selectionStart;
          draw(g, i);
          const again = inputsOf(g)[i];
          again.setSelectionRange(at, at);
        }
      });
      // (a typed ID counts once it is left, or Enter is pressed)
      input.addEventListener('change', changed);
      input.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        // (Alt+↑/↓ moves the row's ID, as a drag of its handle does)
        if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(g, i, i + (e.key === 'ArrowUp' ? -1 : 1)); return; }
        // (Enter goes to the next row, as in a spreadsheet's column, rather than saving the window; Shift+Enter goes back)
        if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
        const at = i + (e.shiftKey ? -1 : 1);
        if (at < 0) return;
        if (at >= inputsOf(g).length) { pad(g, at); draw(g, at); return; }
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
      // (marked as a compound's mention: the page's tooltip, or the one made below, shows its structure)
      if (c) { who.classList.add('si-mention'); who.dataset.ref = MENTION + c; }
      // (a warning is about the ID saved in that row: shown while the row still has it)
      const warn = (ids[g][i] ?? '') === (grp.ids[i] ?? '') ? grp.warn(i) : '';
      const r = el('div', 'si-idrow');
      r.append(grip, el('span', 'si-rown', String(i + 1)), input, who, warn ? el('span', 'si-chip warn', warn) : el('span'));
      grid.append(r);
    }
    if (focus !== undefined) {
      const f = inputsOf(g)[Math.min(focus, n - 1)];
      f.focus();
      cur = { g, i: Math.min(focus, n - 1) };
    }
    enable();
  };
  /** A row's handle pressed: the row under the pointer when it is let go gets the ID. */
  const dragFrom = (e: PointerEvent, g: number, from: number): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    const grip = e.currentTarget as HTMLElement;
    const rows = inputsOf(g);
    let to = from;
    const mark = (): void => rows.forEach((x, k) => {
      x.classList.toggle('si-iddrop-above', k === to && to < from);
      x.classList.toggle('si-iddrop-below', k === to && to > from);
    });
    const at = (y: number): number => {
      const k = rows.findIndex((x) => { const r = x.getBoundingClientRect(); return y < r.top + r.height / 2; });
      // (above a row's middle: that row; past the last: the last)
      const over = k < 0 ? rows.length - 1 : k;
      return over > from ? Math.max(from, over - 1) : over;
    };
    try { grip.setPointerCapture(e.pointerId); } catch { /* (no pointer capture: the moves still come while the button is down over the window) */ }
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
  if (opts.tip) {
    // (in the window, so it shows over it)
    const tip = new MentionTip(box, opts.tip);
    box.append(tip.el);
  }
  return { el: box, read };
}

/**
 * The fields to edit: every field there is, each with Use (a new compound page gets it) and
 * Required (it counts toward a page being complete; a required field is used); the fields used
 * first, in their order, which ▲ and ▼ change; the rest after them; Add Custom Field for one of
 * the person's own.
 */
export interface FieldsOptions {
  /** Asks for a field of the person's own (null: canceled). */
  addCustom(have: FieldEntry[]): Promise<FieldEntry | null>;
  /** Each change made: the fields used, in order, as `read()` gives them. */
  onChange?: (entries: FieldEntry[]) => void;
  /** The project's list: Apply to Every Data Section gives the list shown to every Data section. */
  applyAll?: (entries: FieldEntry[]) => void;
}

export function fieldsBody(entries: FieldEntry[], opts: FieldsOptions): { el: HTMLElement; read(): FieldEntry[] } {
  type Row = { e: FieldEntry; use: boolean };
  const known = new Set(entries.map((e) => e.key));
  let list: Row[] = [
    ...entries.map((e) => ({ e: { ...e, required: !!e.required }, use: true })),
    ...[...CORE_FIELDS, ...LIBRARY_FIELDS].filter((f) => !known.has(f.key)).map((f) => ({ e: { key: f.key, required: false }, use: false })),
  ];
  const box = el('div', 'si-fielddlg');
  const rows = el('div', 'si-fieldgrid');
  const used = (): Row[] => list.filter((r) => r.use);
  const read = (): FieldEntry[] => used().map((r) => ({ ...r.e }));
  const changed = (): void => opts.onChange?.(read());
  /** Puts a row where it goes (the end of the used ones, or the top of the rest), then draws again with the keys on `focusKey`'s `part`. */
  const place = (row: Row): void => {
    list = list.filter((r) => r !== row);
    const n = used().length;
    list.splice(n, 0, row);
  };
  const draw = (focusKey = '', part = ''): void => {
    rows.replaceChildren();
    const head = (t: string, cls = ''): HTMLElement => el('span', 'si-fieldgrid-h' + (cls ? ' ' + cls : ''), t);
    rows.append(head('Field'), head('Use', 'c'), head('Required', 'c'), head(''));
    const n = used().length;
    list.forEach((row, i) => {
      const label = fieldDef(row.e)?.label ?? row.e.custom?.label ?? row.e.key;
      const name = el('span', 'si-fieldgrid-name' + (row.use ? '' : ' muted'));
      name.append(...fieldLabelNodes(label));
      if (row.e.custom) name.append(el('span', 'si-fieldgrid-own muted', ' (custom)'));
      const check = (part: string, on: boolean, tip: string): HTMLInputElement => {
        const b = el('input');
        b.type = 'checkbox';
        b.checked = on;
        b.title = tip;
        b.dataset.part = part;
        b.setAttribute('aria-label', `${label}: ${tip}`);
        return b;
      };
      const use = check('use', row.use, 'Use by default');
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
      const moves = el('span', 'si-fieldgrid-moves');
      const arrow = (text: string, tip: string, to: number): HTMLButtonElement => {
        const b = el('button', 'si-mini', text);
        b.type = 'button';
        b.title = tip;
        b.setAttribute('aria-label', `${label}: ${tip}`);
        b.dataset.part = tip;
        b.disabled = !row.use || to < 0 || to >= n;
        b.addEventListener('click', () => {
          [list[i], list[to]] = [list[to], list[i]];
          // (the keys stay with the row moved: on the same arrow, or the other one when this one is off now)
          draw(row.e.key, tip);
          changed();
        });
        return b;
      };
      moves.append(arrow('▲', 'Move Up', i - 1), arrow('▼', 'Move Down', i + 1));
      rows.append(name, use, req, moves);
    });
    if (focusKey) {
      const at = list.findIndex((r) => r.e.key === focusKey);
      const cells = [...rows.children].slice(4 + at * 4, 8 + at * 4);
      const want: (HTMLInputElement | HTMLButtonElement)[] = [];
      for (const c of cells) if (c instanceof HTMLInputElement) want.push(c); else want.push(...c.querySelectorAll<HTMLButtonElement>('button'));
      const on = want.filter((x) => !x.disabled);
      (on.find((x) => x.dataset.part === part) ?? on[0])?.focus();
    }
  };
  draw();
  const more = el('div', 'si-fielddlg-foot');
  const addBtn = el('button', 'si-btn', 'Add Custom Field…');
  addBtn.type = 'button';
  addBtn.title = 'A custom field (Purity, for example): short or long text, a number with its unit, or files';
  addBtn.addEventListener('click', () => void opts.addCustom(list.map((r) => r.e)).then((got) => {
    if (!got) return;
    const row = { e: { ...got, required: !!got.required }, use: true };
    list.push(row);
    place(row);
    draw(row.e.key, 'use');
    changed();
  }));
  more.append(addBtn);
  if (opts.applyAll) {
    const all = el('button', 'si-btn', 'Apply to Every Data Section');
    all.type = 'button';
    all.title = 'Give this list to every Data section now (Undo takes it back); Project ▸ Apply Section Fields then gives the fields to the compounds already there';
    all.addEventListener('click', () => opts.applyAll!(read()));
    more.append(all);
  }
  box.append(more, rows);
  return { el: box, read };
}
