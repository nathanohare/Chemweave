// Data validation in Sheet mode, as Excel offers it: the Data Validation window (Settings, Input
// Message and Error Alert, as Excel's three tabs), the drop-down list of a cell with a list rule
// (or, in any cell, the entries already in its column: Excel's Pick From Drop-down List), the
// alert when typing breaks a rule, and Circle Invalid Data.

import { addInfo, setInfo } from './info-tip';
import { popupMenu } from './sheet-view';
import type { SheetView } from './sheet-view';
import type { Sheet } from '../sheet/workbook';
import { Range, cellName, rangesOverlap, rangeMinus as subtract } from '../sheet/refs';
import { CellError, readTyped } from '../sheet/values';
import { formatValue } from '../sheet/numfmt';
import { valueInput } from '../sheet/workbook';
import {
  Validation, ValidationKind, ValidationOp, AlertStyle, KIND_NAMES, OP_NAMES, newValidation, listItems, listSourceCells, describeValidation, typedListItems,
  limitNumber, twoLimits,
} from '../sheet/validation';
import { parseRanges, rangesText } from './sheet-format-ui';
import { ruleOutside, VALIDATION } from '../sheet/rule-moves';

export interface ValidationUiHost {
  readonly view: SheetView;
  /** One undoable change to the sheet showing. */
  edit(label: string, fn: (s: Sheet) => void): void;
  flash(msg: string, ms?: number): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** A labelled row of the window. */
function row(label: string, input: HTMLElement): HTMLLabelElement {
  const r = el('label', 'ask-row');
  r.append(el('span', undefined, label), input);
  return r;
}

function check(label: string, on: boolean): { row: HTMLLabelElement; box: HTMLInputElement } {
  const r = el('label', 'ask-row ask-check');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = on;
  r.append(box, el('span', undefined, label));
  return { row: r, box };
}

/**
 * A list item as typed into a cell: its own text, unless reading it as typing would change it. An item
 * starting with = stays text, not a formula, and so does anything whose reading shows as something else
 * (00123, 1E5, 1.50, 001,234, a code of more than 15 digits, TRUE, and 3/4 or 1-2, which would be dates).
 * Numbers that show as typed (12, 0.5, 5%) and dates with a year (2024-01-02) are read.
 */
export const asInput = (t: string): string => {
  if (t.startsWith("'")) return `'${t}`;
  const typed = readTyped(t);
  if (typed.formula || typeof typed.value === 'boolean' || typed.value instanceof CellError) return `'${t}`;
  if (typeof typed.value !== 'number') return t;
  const trimmed = t.trim();
  const dated = !!typed.format && /[dmyh]/i.test(typed.format.replace(/"[^"]*"|\[[^\]]*\]/g, ''));
  if (dated) return /\d{4}/.test(trimmed) ? t : `'${t}`;
  return formatValue(typed.value, typed.format).text === trimmed ? t : `'${t}`;
};

/**
 * What picks from lists brought to a sheet: each value and number format a pick gave a cell (not by cell, as Undo and
 * rows put in move cells about), and by "row,column" the format of its own a cell had when something was picked in it, and
 * the last one a pick gave it, for once it is emptied.
 */
const picked = new WeakMap<Sheet, { brought: Set<string>; own: Map<string, string>; last: Map<string, string> }>();

export class SheetValidation {
  constructor(private host: ValidationUiHost) {}

  private get sheet(): Sheet {
    return this.host.view.sheet!;
  }

  // ---------------------------------------------------------------- the drop-down

  /** The cell's list (its rule's, or the entries above and below it in its column), under a point. */
  dropDown(r: number, c: number, at: { x: number; y: number }): void {
    const s = this.sheet;
    const wb = this.host.view.wb!;
    const rule = s.validationAt(r, c);
    const fromRule = rule?.kind === 'list' && !rule.noDropDown;
    const items = fromRule ? listItems(rule!, s, wb.validationHost(s), r, c) : this.columnEntries(s, r, c);
    if (!items.length) {
      this.host.flash(fromRule ? 'The list for this cell is empty: check its source in Data Validation.' : 'There is no text above or below this cell to choose from.');
      return;
    }
    const now = s.shownText(r, c);
    // (from a block of cells, the cell's own value; from a typed list, the item's text read as typing)
    const cells = fromRule ? listSourceCells(rule!, s, wb.validationHost(s), r, c) : [];
    const m = popupMenu(at.x, at.y, items.map((t, i) => [t, () => {
      // (two cells can show the same: 121.93 and 121.94 as 121.9)
      const src = cells[i]?.text === t ? cells[i] : cells.find((x) => x.text === t);
      const value = src?.sheet.value(src.row, src.col);
      const input = src ? valueInput(value!) : asInput(t);
      // a date or a percentage is a number shown by its cell's format, which comes with it when this cell has none
      const plain = (f: string | undefined) => !f || f === '@' || /^general$/i.test(f);
      const format = src && typeof value === 'number' ? src.sheet.styleAt(src.row, src.col)?.numFmt : undefined;
      this.host.edit('Pick From Drop-down List', (sh) => {
        const cell = { r1: r, c1: c, r2: r, c2: c }, key = `${r},${c}`;
        const own = sh.styleAt(r, c)?.numFmt, held = sh.value(r, c);
        const picks = picked.get(sh) ?? { brought: new Set<string>(), own: new Map<string, string>(), last: new Map<string, string>() };
        picked.set(sh, picks);
        // (a format an earlier pick brought isn't the cell's own, so it goes with what it came for: 12 after 5% is not
        // 1200%, nor 500 µL after 1 mL 500 mL. Remembered, as its item may be gone from the list; in a file opened
        // since, a cell that shows an item as the list does)
        // (and in a cell emptied since, which keeps the format, the one the last pick there brought)
        const brought = !plain(own) && picks.own.get(key) !== own && (typeof held === 'number'
          ? picks.brought.has(`${held} ${own}`) || cells.some((x) => x.sheet.value(x.row, x.col) === held && x.sheet.styleAt(x.row, x.col)?.numFmt === own)
          : held === null && picks.last.get(key) === own);
        if (brought) sh.patchStyle(cell, { numFmt: undefined }); else if (!plain(own)) picks.own.set(key, own!);
        sh.setTyped(r, c, input);
        if (!plain(format) && (plain(own) ? own !== '@' : brought)) sh.patchStyle(cell, { numFmt: format });
        const now = sh.styleAt(r, c)?.numFmt, typed = readTyped(input).value, is = typeof value === 'number' ? value : typed;
        if (now && !plain(now) && typeof is === 'number' && (brought || plain(own))) { picks.brought.add(`${is} ${now}`); picks.last.set(key, now); }
        // (a date wider than a column of the first width, as when it is typed)
        this.host.view.widenForDate(sh, r, c, input);
      });
      this.host.view.focus();
    }] as [string, () => void]), { asTyped: true });
    m.classList.add('sh-drop');
    m.style.minWidth = `${Math.max(80, (this.host.view.screenRect(r, c)?.width ?? 80))}px`;
    // the cell's own value starts picked
    const own = [...m.querySelectorAll<HTMLButtonElement>('button')], v = s.value(r, c);
    const cur = own.find((b, i) => b.textContent === now && !!cells[i] && cells[i].sheet.value(cells[i].row, cells[i].col) === v) ?? own.find((b) => b.textContent === now);
    if (cur) { cur.classList.add('picked'); cur.focus(); cur.scrollIntoView?.({ block: 'nearest' }); }
  }

  /** The different text entries in a cell's column, in the block of filled cells around it (as Excel's Pick From Drop-down List). */
  private columnEntries(s: Sheet, r: number, c: number): string[] {
    const region = s.currentRegion(r, c);
    const seen = new Set<string>();
    for (let row = region.r1; row <= region.r2; row++) {
      if (row === r) continue;
      const v = s.value(row, c);
      if (typeof v === 'string' && v.trim()) seen.add(s.shownText(row, c));
    }
    return [...seen].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }

  // ---------------------------------------------------------------- the alert

  /** Typing broke a rule: show its alert (Stop: Retry or Cancel; Warning: go on, retry, cancel; Information: OK or Cancel). */
  alert(rule: Validation, text: string): Promise<'retry' | 'keep' | 'cancel'> {
    return new Promise((resolve) => {
      const style: AlertStyle = rule.alertStyle ?? 'stop';
      const d = el('dialog', 'ask sh-alert');
      d.setAttribute('role', 'alertdialog');
      const h = el('h2', undefined, rule.alertTitle || (style === 'stop' ? 'Not allowed here' : style === 'warning' ? 'Check this value' : 'About this value'));
      const icon = el('span', `sh-alert-icon ${style}`, style === 'stop' ? '✕' : style === 'warning' ? '!' : 'i');
      icon.setAttribute('aria-hidden', 'true');
      h.prepend(icon);
      const msg = el('p', 'sh-alert-text', rule.alert || `"${text}" isn't allowed in this cell: it takes ${describeValidation(rule)}.`);
      const buttons = el('p', 'ask-buttons');
      let answered = false;
      const done = (v: 'retry' | 'keep' | 'cancel') => {
        if (answered) return;
        answered = true;
        if (d.open) d.close();
        d.remove();
        resolve(v);
      };
      const btn = (label: string, v: 'retry' | 'keep' | 'cancel', primary = false) => {
        const b = el('button', primary ? 'primary' : undefined, label);
        b.type = 'button';
        b.addEventListener('click', () => done(v));
        buttons.append(b);
        return b;
      };
      let first: HTMLButtonElement;
      if (style === 'stop') { first = btn('Retry', 'retry', true); btn('Cancel', 'cancel'); }
      else if (style === 'warning') {
        msg.append(el('br'), el('span', 'muted', 'Keep it anyway?'));
        first = btn('Keep Value', 'keep', true); btn('Retry', 'retry'); btn('Cancel', 'cancel');
      } else { first = btn('Keep Value', 'keep', true); btn('Cancel', 'cancel'); }
      d.append(h, msg, buttons);
      // Escape is Cancel (for Stop, back to typing as Excel's Retry would leave it is the safer choice)
      d.addEventListener('cancel', (e) => { e.preventDefault(); done(style === 'stop' ? 'retry' : 'cancel'); });
      d.addEventListener('close', () => done('retry'));
      document.body.append(d);
      d.showModal();
      first.focus();
    });
  }

  // ---------------------------------------------------------------- Circle Invalid Data

  /** Data > Circle Invalid Data (again: Clear Validation Circles). */
  toggleCircles(on = !this.host.view.circleInvalid): void {
    const v = this.host.view;
    v.circleInvalid = on;
    v.refresh();
    if (!on) return;
    const n = v.invalidCount();
    this.host.flash(n ? `${n} cell${n > 1 ? 's break their' : ' breaks its'} data validation rule${n > 1 ? 's' : ''} (circled in red).` : 'Every cell with a rule passes it.');
  }

  // ---------------------------------------------------------------- the window

  /** The rule on the selected cells (Data > Data Validation…). */
  dialog(): void {
    const v = this.host.view;
    const s = this.sheet;
    if (!s || s.dashboard) return;
    v.commitEdit();
    // every block selected (Ctrl+click), not only the last
    const areas = v.areas();
    const rule = s.validationAt(v.sel.active.r, v.sel.active.c);
    const others = s.validations.filter((x) => x !== rule && x.ranges.some((rr) => areas.some((a) => rangesOverlap(rr, a))));

    const d = el('dialog', 'ask dv-dialog');
    const form = el('form');
    form.append(el('h2', undefined, 'Data Validation'));
    const tabs = el('div', 'dv-tabs');
    tabs.setAttribute('role', 'tablist');
    const pages: HTMLElement[] = [];
    const tabBtns: HTMLButtonElement[] = [];
    const page = (name: string) => {
      const b = el('button', undefined, name);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      const p = el('div', 'dv-page');
      p.setAttribute('role', 'tabpanel');
      const i = pages.length;
      b.addEventListener('click', () => pick(i));
      tabs.append(b);
      tabBtns.push(b);
      pages.push(p);
      return p;
    };
    const pick = (i: number) => {
      pages.forEach((p, j) => { p.hidden = j !== i; });
      tabBtns.forEach((b, j) => b.setAttribute('aria-selected', String(j === i)));
    };

    // Settings
    const settings = page('Settings');
    const kind = el('select');
    for (const k of Object.keys(KIND_NAMES) as ValidationKind[]) kind.add(new Option(KIND_NAMES[k], k, false, k === (rule?.kind ?? 'any')));
    const op = el('select');
    for (const o of Object.keys(OP_NAMES) as ValidationOp[]) op.add(new Option(OP_NAMES[o], o, false, o === (rule?.op ?? 'between')));
    const v1 = el('input');
    v1.value = rule?.value1 ?? '';
    const v2 = el('input');
    v2.value = rule?.value2 ?? '';
    const blank = check('Ignore blank', !rule?.noBlank);
    addInfo(blank.row.querySelector('span'), 'Empty cells pass, and when a limit is an empty cell only the type is checked. Uncheck Ignore blank and an empty limit counts as 0.');
    const drop = check('In-cell drop-down', !rule?.noDropDown);
    const rows = { op: row('Data', op), v1: row('Minimum', v1), v2: row('Maximum', v2) };
    const where = el('input');
    // the rule's own cells first (its formulas are written for the first of them), then the selected cells it isn't on
    const start = rangesText(areas.reduce((have, a) => [...have, ...have.reduce((left, rr) => left.flatMap((x) => subtract(x, rr)), [a])], rule?.ranges ?? []));
    where.value = start;
    const allow = row('Allow', kind);
    // the help follows the kind of rule, in an "i" beside Allow
    const allowInfo = addInfo(allow.firstElementChild, ' ');
    settings.append(allow, rows.op, rows.v1, rows.v2, blank.row, drop.row, row('Applies to', where));
    const sync = () => {
      const k = kind.value as ValidationKind;
      // the cell a formula is written for: the first of "Applies to", which may not be the one selected
      const first = (parseRanges(where.value) ?? areas)[0], home = cellName(first.r1, first.c1);
      const comparing = k !== 'any' && k !== 'list' && k !== 'custom';
      const two = comparing && twoLimits({ op: op.value as ValidationOp });
      rows.op.hidden = !comparing;
      rows.v1.hidden = k === 'any';
      rows.v2.hidden = !two;
      drop.row.hidden = k !== 'list';
      blank.row.hidden = k === 'any';
      const unit = k === 'date' ? ' date' : k === 'time' ? ' time' : k === 'length' ? ' length' : '';
      const o = op.value as ValidationOp;
      (rows.v1.firstChild as HTMLElement).textContent = k === 'list' ? 'Source' : k === 'custom' ? 'Formula' : two ? `Minimum${unit}` : o === 'greaterThan' || o === 'greaterThanOrEqual' ? `Minimum${unit}` : o === 'lessThan' || o === 'lessThanOrEqual' ? `Maximum${unit}` : `Value${unit}`;
      (rows.v2.firstChild as HTMLElement).textContent = `Maximum${unit}`;
      v1.placeholder = k === 'list' ? 'Pd(OAc)2, PdCl2, Pd(PPh3)4  or  =$H$2:$H$20' : k === 'custom' ? `=ISNUMBER(${home})` : k === 'date' ? '2026-01-31 or =TODAY()' : k === 'time' ? '08:00' : '0 or =B1';
      v2.placeholder = k === 'date' ? '2026-12-31' : k === 'time' ? '18:00' : '100';
      if (allowInfo) {
        setInfo(allowInfo, k === 'list' ? 'Items separated by commas (an item with a comma in it goes in double quotes: "Run 1, repeat"), or a reference to cells holding them (=$H$2:$H$20, or =Reagents!$A$2:$A$40). A list Excel can\'t hold typed (with such an item, or over 255 characters) is saved for Excel on a hidden sheet.'
          : k === 'custom' ? `A formula for the first cell of Applies to (${home}) that is TRUE for values to allow; it moves to each other cell as a copied formula does.`
            : k === 'any' ? 'Anything can be typed. An input message can still be shown.' : `A limit can be a number or a formula (=B1, =TODAY()). A formula is written for the first cell of Applies to (${home}) and moves to each other cell as a copied formula does.`);
      }
    };
    kind.addEventListener('change', sync);
    op.addEventListener('change', sync);
    where.addEventListener('input', sync);

    // Input Message
    const input = page('Input Message');
    const showPrompt = check('Show input message when the cell is selected', !rule?.hidePrompt);
    const pTitle = el('input');
    pTitle.value = rule?.promptTitle ?? '';
    pTitle.maxLength = 32;
    const pText = el('textarea');
    pText.rows = 4;
    pText.value = rule?.prompt ?? '';
    pText.maxLength = 255;
    pText.placeholder = 'e.g. Equivalents relative to the limiting reagent';
    input.append(showPrompt.row, row('Title', pTitle), row('Message', pText));

    // Error Alert
    const alert = page('Error Alert');
    const showAlert = check('Show error alert after invalid data is entered', !rule?.noAlert);
    const style = el('select');
    for (const [k, label] of [['stop', 'Stop'], ['warning', 'Warning'], ['information', 'Information']] as const) style.add(new Option(label, k, false, k === (rule?.alertStyle ?? 'stop')));
    const aTitle = el('input');
    aTitle.value = rule?.alertTitle ?? '';
    aTitle.maxLength = 32;
    const aText = el('textarea');
    aText.rows = 4;
    aText.value = rule?.alert ?? '';
    aText.maxLength = 255;
    aText.placeholder = 'Left empty, the alert says what the cell takes.';
    const styleRow = row('Style', style);
    addInfo(styleRow.firstElementChild, 'Stop: the value can\'t be typed. Warning: asks whether to keep it. Information: says so, and keeps it.');
    alert.append(showAlert.row, styleRow, row('Title', aTitle), row('Message', aText));

    const problem = el('p', 'dv-problem');
    problem.hidden = true;
    const buttons = el('p', 'ask-buttons');
    const clearAll = el('button', 'dv-clear', 'Clear All');
    clearAll.type = 'button';
    clearAll.title = 'Remove validation rules from the selected cells (or from the cells in Applies to, when it was changed)';
    const cancel = el('button', undefined, 'Cancel');
    cancel.type = 'button';
    const ok = el('button', 'primary', 'Apply');
    ok.type = 'submit';
    buttons.append(clearAll, cancel, ok);
    form.append(tabs, ...pages, problem, buttons);
    d.append(form);
    pick(0);
    sync();
    if (others.length) {
      const note = el('p', 'muted small', 'Some of the selected cells already have a different rule: Apply replaces it with this one.');
      settings.append(note);
    }

    const finish = () => { if (d.open) d.close(); d.remove(); v.focus(); };
    const fail = (msg: string, tab = 0) => { problem.textContent = msg; problem.hidden = false; pick(tab); };
    cancel.addEventListener('click', finish);
    d.addEventListener('close', () => d.remove());
    clearAll.addEventListener('click', () => {
      // the selected cells, not all the others the rule is on, unless other cells were typed in Applies to
      const ranges = (where.value.trim() !== start && parseRanges(where.value)) || areas;
      this.apply(ranges, null, 'Clear Data Validation');
      finish();
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const k = kind.value as ValidationKind;
      const ranges = parseRanges(where.value);
      if (!ranges) return fail('"Applies to" doesn\'t read as cells (like B2:B20, D2:D20).');
      const comparing = k !== 'any' && k !== 'list' && k !== 'custom';
      const o = op.value as ValidationOp;
      const two = comparing && twoLimits({ op: o });
      const reads = (t: string) => t.trim().startsWith('=') ? t.trim().length > 1 : limitNumber(k, t) !== null;
      if (comparing && !reads(v1.value)) return fail(`The ${k === 'date' ? 'date' : k === 'time' ? 'time' : 'limit'} "${v1.value}" doesn't read${k === 'date' ? ' (type it as 2026-01-31)' : k === 'time' ? ' (type it as 13:30)' : ' as a number or a formula'}.`);
      if (two && !reads(v2.value)) return fail(`The maximum "${v2.value}" doesn't read as a ${k === 'date' ? 'date' : k === 'time' ? 'time' : 'number or a formula'}.`);
      // (a list longer than Excel's 255 characters, or with an item holding a comma, goes to Excel on a hidden sheet)
      if (k === 'list' && !v1.value.trim().startsWith('=') && !typedListItems(v1.value).length) return fail('Give the list: items separated by commas, or a reference like =$H$2:$H$20.');
      if (k === 'custom' && !v1.value.trim()) return fail('Give a formula that is TRUE for the values to allow.');
      // ("Any value" keeps no limits: a formula left in its hidden boxes is not checked)
      if (k !== 'any' && (k === 'custom' || v1.value.trim().startsWith('=') || v2.value.trim().startsWith('='))) {
        for (const t of [v1.value, two ? v2.value : '']) {
          const f = t.trim();
          if (!f || (!f.startsWith('=') && k !== 'custom')) continue;
          const p = v.wb!.formulaProblem(f.startsWith('=') ? f : '=' + f);
          if (p) return fail(`That formula can't be read: ${p}`);
        }
      }
      const next: Omit<Validation, 'id' | 'ranges'> = {
        kind: k,
        ...(comparing && o !== 'between' ? { op: o } : {}),
        ...(k !== 'any' ? { value1: k === 'custom' && !v1.value.trim().startsWith('=') ? '=' + v1.value.trim() : v1.value.trim() } : {}),
        ...(two ? { value2: v2.value.trim() } : {}),
        ...(k !== 'any' && !blank.box.checked ? { noBlank: true } : {}),
        ...(k === 'list' && !drop.box.checked ? { noDropDown: true } : {}),
        ...(pTitle.value.trim() ? { promptTitle: pTitle.value.trim() } : {}),
        ...(pText.value.trim() ? { prompt: pText.value.trim() } : {}),
        ...(!showPrompt.box.checked ? { hidePrompt: true } : {}),
        ...(style.value !== 'stop' ? { alertStyle: style.value as AlertStyle } : {}),
        ...(aTitle.value.trim() ? { alertTitle: aTitle.value.trim() } : {}),
        ...(aText.value.trim() ? { alert: aText.value.trim() } : {}),
        ...(!showAlert.box.checked ? { noAlert: true } : {}),
      };
      // "any value" with no message is no rule at all
      const keep = k !== 'any' || !!next.prompt || !!next.promptTitle;
      this.apply(ranges, keep ? next : null, rule ? 'Change Data Validation' : 'Data Validation', rule?.id);
      finish();
    });
    document.body.append(d);
    d.showModal();
    kind.focus();
  }

  /**
   * Put a rule on some cells (null: take the rules off them), taking those cells out of other
   * rules. `replaces`: the rule being changed, which goes from all its old cells (its "Applies to"
   * may now name fewer).
   */
  private apply(ranges: Range[], rule: Omit<Validation, 'id' | 'ranges'> | null, label: string, replaces?: number): void {
    this.host.edit(label, (s) => {
      const list = s.validations
        .filter((x) => replaces === undefined || x.id !== replaces)
        .flatMap((x) => ranges.reduce<Validation | null>((left, cut) => left && ruleOutside(VALIDATION, left, cut), x) ?? []);
      if (rule) list.push(newValidation(ranges, rule));
      s.setValidations(list);
    });
  }
}
