// The Formulas tab of Sheet mode, as Excel's: the Insert Function window (search, categories, and
// then a box for each argument with its help and what it works out to), the function category
// menus, and the defined names (Name Manager, Define Name, Use in Formula, Create from Selection,
// and the name box going to or giving names).

import { whyAway } from './sheet-away';
import { popupMenu } from './sheet-view';
import { addInfo } from './info-tip';
import { ask } from './ask';
import type { SheetView } from './sheet-view';
import type { Sheet, Workbook } from '../sheet/workbook';
import type { Value } from '../sheet/values';
import { formatValue } from '../sheet/numfmt';
import { isBlock, type Arg } from '../sheet/args';
import { Range, sameRange, rangeName, keyOf } from '../sheet/refs';
import { CATEGORIES, type Category, type FnHelp, functionHelp, searchFunctions, syntaxOf } from '../sheet/fn-help';
import { nameFormulaAt } from '../sheet/formula';
import { BUILT_IN } from '../sheet/array-formulas';
import {
  type DefinedName, nameProblem, findName, resolveName, isBuiltInName, isRelativeName, nameBlock, lambdaFinder, refersTo, renameInFormula, nameFromLabel,
} from '../sheet/names';

export interface FormulasUiHost {
  readonly view: SheetView;
  /** One undoable change to the sheet showing. */
  edit(label: string, fn: (s: Sheet) => void): boolean | void;
  flash(msg: string, ms?: number): void;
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

function button(text: string, cls?: string): HTMLButtonElement {
  const b = el('button', cls, text);
  b.type = 'button';
  return b;
}

/** A value as the Function Arguments window shows it: the number, "text", or {1, 2, 3…} for a block. */
export function previewText(v: Arg): string {
  const one = (x: Value): string => (typeof x === 'string' ? `"${x}"` : formatValue(x).text);
  if (!isBlock(v)) return one(v as Value);
  const cells = v.block.flat().slice(0, 6).map(one);
  const more = v.h * v.w > 6 ? ', …' : '';
  return v.h * v.w === 1 ? cells[0] : `{${cells.join(', ')}${more}} (${v.h}×${v.w})`;
}

type FnArg = FnHelp['args'][number];

/** One box of the Function Arguments window: an argument (the nth of a repeating one) and its text. */
export interface ArgSlot {
  arg: FnArg;
  n: number;
  value: string;
  /** The formula gave this argument empty, which isn't the same as leaving it out: =IF(A1,1,) gives 0, =IF(A1,1) FALSE. */
  blank?: true;
}

/**
 * A function's arguments as given, in the boxes the window shows. The repeating arguments are a
 * group (SUMIFS: criteria_range, criteria; LET: name, value) taken in turn, each turn numbered,
 * between the arguments before and after them (LET's calculation, LAMBDA's): those after go to
 * the last arguments given. A box for one more turn is added once the last turn has any text.
 */
export function argSlots(args: readonly FnArg[], given: readonly string[]): ArgSlot[] {
  const first = args.findIndex((a) => a.repeats);
  const slot = (arg: FnArg, n: number, i: number): ArgSlot => ({ arg, n, value: given[i] ?? '', ...(given[i] !== undefined && !given[i].trim() ? { blank: true } : {}) });
  if (first < 0) return args.map((arg, i) => slot(arg, 1, i));
  let end = first;
  while (end < args.length && args[end].repeats) end++;
  const pre = args.slice(0, first), group = args.slice(first, end), post = args.slice(end);
  const k = group.length;
  // the given values for the group: all but those of the arguments after it, and the first turn
  // before those (LET(x) is a name still being typed, not the calculation)
  const rest = given.length - pre.length;
  let mid = Math.max(Math.min(k, rest), rest - post.length, 0);
  // (a LAMBDA given one argument has no parameters: it is the calculation)
  if (k === 1 && post.length && rest === post.length) mid = 0;
  // the arguments after the group take the last ones only when the rest make whole turns (LET(x, 1,
  // y, 2) is two names and values still waiting for the calculation, not a calculation of 2)
  if (post.length && k > 1 && mid % k !== 0 && rest % k === 0) mid = rest;
  const out: ArgSlot[] = pre.map((arg, i) => slot(arg, 1, i));
  const turns = Math.max(1, Math.ceil(mid / k));
  for (let t = 0; t < turns; t++) group.forEach((arg, j) => { const g = t * k + j; out.push(g < mid ? slot(arg, t + 1, pre.length + g) : { arg, n: t + 1, value: '' }); });
  if (out.slice(-k).some((s) => s.value.trim())) group.forEach((arg) => out.push({ arg, n: turns + 1, value: '' }));
  post.forEach((arg, i) => out.push(slot(arg, 1, pre.length + mid + i)));
  return out;
}

/** A box's label: a repeating argument numbered (LET's name1… gives name1, name2), others by name. */
export function slotLabel(s: Pick<ArgSlot, 'arg' | 'n'>): string {
  return s.arg.repeats ? `${s.arg.name.replace(/1$/, '')}${s.n}` : s.arg.name;
}

/**
 * The call the boxes make. The repeating arguments' last turns, left wholly empty, are left out
 * (the box added for one more); an empty turn before a filled one stays, as an empty argument
 * (CHOOSE(3, "a", , "c")), and so does an argument the formula already gave empty at its end.
 */
export function slotsText(name: string, slots: readonly ArgSlot[]): string {
  const filled = (n: number) => slots.some((o) => o.arg.repeats && o.n === n && (o.value.trim() || o.blank));
  // (a LAMBDA may have no parameters at all; an empty first argument would be read as one with no name)
  const lastFilled = Math.max(name.toUpperCase() === 'LAMBDA' ? 0 : 1, ...slots.filter((o) => o.arg.repeats && filled(o.n)).map((o) => o.n));
  const given = slots.filter((s) => !(s.arg.repeats && s.n > lastFilled));
  let keep = given.length;
  while (keep && !given[keep - 1].blank) keep--;
  return callText(name, given.map((s) => s.value), keep);
}

/** A function and its arguments as the formula is written (empty arguments at the end left out, past the first `keep`). */
export function callText(name: string, args: string[], keep = 0): string {
  const a = args.map((x) => x.trim());
  while (a.length > keep && !a[a.length - 1]) a.pop();
  return `${name}(${a.join(', ')})`;
}

export class SheetFormulas {
  constructor(private host: FormulasUiHost) {}

  private get view(): SheetView {
    return this.host.view;
  }

  // ---------------------------------------------------------------- putting text in the cell

  /** Put text into the formula being typed, or start one with it in the active cell. */
  private put(text: string, caretBack = 0): void {
    const v = this.view;
    if (!v.sheet) return;
    if (v.editing) {
      const inp = v.input;
      const p = inp.selectionStart ?? inp.value.length;
      const before = inp.value.slice(0, p);
      const lead = before.trim() === '' ? '=' : '';
      inp.value = before + lead + text + inp.value.slice(inp.selectionEnd ?? p);
      v.setTyping(inp.value);
      inp.focus();
      const at = p + lead.length + text.length - caretBack;
      inp.setSelectionRange(at, at);
    } else {
      v.editCell(`=${text}`);
      const inp = v.input;
      const at = inp.value.length - caretBack;
      inp.setSelectionRange(at, at);
    }
  }

  /** The active cell's formula when it is one function call: its name and argument texts. */
  private callHere(): { name: string; args: string[] } | null {
    const v = this.view;
    const s = v.sheet;
    if (!s || v.editing) return null;
    const text = s.cell(v.sel.active.r, v.sel.active.c)?.input ?? '';
    const m = /^=\s*([A-Za-z_][\w.]*)\((.*)\)\s*$/s.exec(text);
    if (!m || !functionHelp().has(m[1].toUpperCase())) return null;
    // split at the commas that aren't inside brackets, braces or quotes; the call's own closing
    // bracket is the last character, so one that closes early (=IF(A1,1,2)+IF(B1,3,4)) means the
    // formula is more than one call
    const args: string[] = [];
    let depth = 0, quote = false, sheetQuote = false, cur = '';
    for (const ch of m[2]) {
      if (ch === '"' && !sheetQuote) quote = !quote;
      else if (ch === "'" && !quote) sheetQuote = !sheetQuote;
      const plain = !quote && !sheetQuote;
      if (plain && (ch === '(' || ch === '{' || ch === '[')) depth++;
      if (plain && (ch === ')' || ch === '}' || ch === ']')) depth--;
      if (depth < 0) return null;
      if (plain && depth === 0 && ch === ',') { args.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    if (cur.trim() || args.length) args.push(cur.trim());
    if (depth !== 0 || quote || sheetQuote) return null;
    return { name: m[1].toUpperCase(), args };
  }

  // ---------------------------------------------------------------- Insert Function

  /** The Insert Function window (fx, Shift+F3): find a function, then fill in its arguments. */
  insertFunction(category?: Category, picked?: string): void {
    const v = this.view;
    if (!v.sheet || v.sheet.dashboard) return;
    const here = !picked && !category ? this.callHere() : null;
    if (here) { this.argumentsWindow(functionHelp().get(here.name)!, here.args, true); return; }
    if (picked) { const h = functionHelp().get(picked); if (h) this.argumentsWindow(h, [], false); return; }

    const d = el('dialog', 'ask fx-dialog');
    const form = el('form');
    form.append(el('h2', undefined, 'Insert Function'));
    const search = el('input');
    search.type = 'search';
    search.placeholder = 'Describe what to calculate (e.g. “days between dates”, “molar mass”, SUMIF)';
    const cat = el('select');
    cat.add(new Option('All', ''));
    for (const c of CATEGORIES) cat.add(new Option(c, c, false, c === category));
    const list = el('select', 'fx-list');
    list.size = 10;
    const syntax = el('p', 'fx-syntax');
    const about = el('p', 'fx-about');
    form.append(row('Search', search), row('Category', cat), list, syntax, about);
    const buttons = el('p', 'ask-buttons');
    const cancel = button('Cancel');
    const ok = el('button', 'primary', 'Select Function');
    ok.type = 'submit';
    buttons.append(cancel, ok);
    form.append(buttons);
    d.append(form);

    const fill = () => {
      const was = list.value;
      list.replaceChildren();
      const found = searchFunctions(search.value, (cat.value || undefined) as Category | undefined);
      for (const h of found.slice(0, 400)) list.add(new Option(h.name, h.name, false, h.name === was));
      if (list.selectedIndex < 0 && list.options.length) list.selectedIndex = 0;
      show();
    };
    const show = () => {
      const h = functionHelp().get(list.value);
      syntax.textContent = h ? syntaxOf(h) : search.value ? 'No matching functions. Try different words or select All categories.' : '';
      about.textContent = h?.about ?? '';
      ok.disabled = !h;
    };
    search.addEventListener('input', fill);
    cat.addEventListener('change', fill);
    list.addEventListener('change', show);
    list.addEventListener('dblclick', () => form.requestSubmit());
    search.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        list.selectedIndex = Math.max(0, Math.min(list.options.length - 1, list.selectedIndex + (e.key === 'ArrowDown' ? 1 : -1)));
        show();
      }
    });
    const finish = () => { if (d.open) d.close(); d.remove(); };
    cancel.addEventListener('click', () => { finish(); v.focus(); });
    d.addEventListener('close', () => d.remove());
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const h = functionHelp().get(list.value);
      if (!h) return;
      finish();
      this.argumentsWindow(h, [], false);
    });
    document.body.append(d);
    fill();
    d.showModal();
    search.focus();
  }

  /** Function Arguments: a box for each argument, its help, what it is and what the whole works out to. */
  private argumentsWindow(h: FnHelp, given: string[], replace: boolean): void {
    const v = this.view;
    const s = v.sheet!;
    const wb = v.wb!;
    const { r, c } = v.sel.active;
    const d = el('dialog', 'ask fx-dialog');
    const form = el('form');
    form.append(el('h2', undefined, 'Function Arguments'), el('p', 'fx-syntax', syntaxOf(h)));
    const box = el('div', 'fx-args');
    const help = el('p', 'fx-arg-help');
    const about = el('p', 'fx-about', h.about);
    const result = el('p', 'fx-result');
    form.append(box, help, about, result);
    const buttons = el('p', 'ask-buttons');
    const cancel = button('Cancel');
    // (a formula already in the cell is changed, not inserted)
    const ok = el('button', 'primary', replace ? 'Update' : 'Insert');
    ok.type = 'submit';
    buttons.append(cancel, ok);
    form.append(buttons);
    d.append(form);

    const worked = (text: string): string => {
      if (!text.trim()) return '';
      const val = wb.formulaArg(s, '=' + text, r, c);
      return '= ' + previewText(val);
    };
    type Field = ArgSlot & { input: HTMLInputElement; shown: HTMLElement };
    const fields: Field[] = [];
    const label = slotLabel;
    /** Another turn of the repeating arguments, after the last (before the arguments that follow them). */
    const addTurn = () => {
      const lastRep = fields.reduce((at, f, i) => (f.arg.repeats ? i : at), -1);
      if (lastRep < 0 || fields.length >= 255) return;
      const n = fields[lastRep].n + 1;
      const before = fields[lastRep + 1];
      const group = fields.filter((f) => f.arg.repeats && f.n === 1).map((f) => f.arg);
      group.forEach((arg, j) => addField(arg, n, '', lastRep + 1 + j, before));
    };
    const addField = (arg: FnArg, n: number, value: string, at = fields.length, before?: Field) => {
      const input = el('input');
      input.spellcheck = false;
      input.value = value;
      const shown = el('span', 'fx-value');
      const f: Field = { input, shown, arg, n, get value() { return input.value; } };
      const rw = row(label(f), input);
      rw.append(shown);
      if (!arg.optional && !(arg.repeats && n > 1)) rw.classList.add('fx-needed');
      if (before) box.insertBefore(rw, before.input.closest('label')); else box.append(rw);
      fields.splice(at, 0, f);
      input.addEventListener('focus', () => { help.textContent = `${label(f)}: ${arg.help}${arg.optional || (arg.repeats && n > 1) ? ' (optional)' : ''}`; });
      input.addEventListener('input', () => {
        // the repeating arguments get another turn of boxes once their last turn is used
        const lastN = Math.max(0, ...fields.filter((o) => o.arg.repeats).map((o) => o.n));
        if (arg.repeats && n === lastN && input.value.trim()) addTurn();
        update();
      });
      return f;
    };
    for (const sl of argSlots(h.args, given)) addField(sl.arg, sl.n, sl.value).blank = sl.blank;
    if (!h.args.length) box.append(el('p', 'muted small', `${h.name} takes no arguments.`));

    const text = () => slotsText(h.name, fields);
    const update = () => {
      for (const f of fields) f.shown.textContent = worked(f.input.value);
      const missing = fields.some((f) => !f.arg.optional && !(f.arg.repeats && f.n > 1) && !f.input.value.trim());
      result.textContent = missing ? 'Formula result: (fill in the arguments in bold)' : `Formula result ${worked(text())}`;
    };
    update();

    const finish = () => { if (d.open) d.close(); d.remove(); };
    cancel.addEventListener('click', () => { finish(); v.focus(); });
    d.addEventListener('close', () => d.remove());
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const t = text();
      const p = wb.formulaProblem('=' + t);
      if (p) { result.textContent = `Invalid formula: ${p}`; return; }
      finish();
      if (replace || !v.editing) {
        this.host.edit(`${replace ? 'Edit' : 'Insert'} ${h.name}`, (sh) => sh.setInput(r, c, '=' + t));
        v.focus();
      } else this.put(t);
    });
    document.body.append(d);
    d.showModal();
    (fields[0]?.input ?? ok).focus();
  }

  /** A category's functions (the Function Library buttons); picking one opens its arguments. */
  categoryMenu(cat: Category, x: number, y: number): void {
    const list = searchFunctions('', cat);
    const m = popupMenu(x, y, [
      ...list.map((h) => [h.name, () => this.insertFunction(undefined, h.name)] as [string, () => void]),
      null,
      ['Insert Function…', () => this.insertFunction(cat)],
    ]);
    m.classList.add('fx-menu');
    for (const b of m.querySelectorAll('button')) {
      const h = functionHelp().get(b.textContent ?? '');
      if (h) b.title = `${syntaxOf(h)}\n${h.about}`;
    }
  }

  // ---------------------------------------------------------------- defined names

  /** The names shown to people (Excel's own print areas and filters, and hidden ones, left out). */
  private shownNames(): DefinedName[] {
    const wb = this.view.wb;
    return wb ? wb.liveNames().filter((n) => !n.hidden && !isBuiltInName(n.name)) : [];
  }

  /** The name for exactly these cells, if one is defined (for the name box). */
  nameFor(s: Sheet, r: Range): string | null {
    for (const n of this.shownNames()) {
      if (n.sheet && n.sheet !== s) continue;
      const t = isRelativeName(n) ? null : nameBlock(n.formula);
      if (t && t.sheet?.toLowerCase() === s.name.toLowerCase() && sameRange(t.range, r)) return n.name;
    }
    return null;
  }

  /** What a name refers to as the active cell reads it, as Excel's Name Manager shows it. */
  private shownFormula(n: DefinedName): string {
    const { r, c } = this.view.sel.active;
    return isRelativeName(n) ? nameFormulaAt(n.formula, r, c) : n.formula;
  }

  /** The name box: go to a name's cells, as the sheet `on` has it (the one shown). False when the text isn't a name of cells. */
  goToName(text: string, on?: Sheet): boolean {
    const v = this.view;
    const wb = v.wb;
    if (!wb || !v.sheet) return false;
    const home = on ?? v.sheet;
    const n = resolveName(wb.liveNames(), text, home);
    if (!n) {
      // a table's name selects its rows of data, as in Excel (its whole range when it has none);
      // a sheet of the same name still wins, as it did before tables were looked up here
      if (!on && wb.sheetNamed(text)) return false;
      const i = wb.sheets.findIndex((sh) => (!on || sh === on) && !!tableNamed(sh, text));
      const t = i >= 0 ? tableNamed(wb.sheets[i], text)! : null;
      if (!t) return false;
      const R = t.range;
      const body = { ...R, r1: R.r1 + (t.header ? 1 : 0), r2: R.r2 - (t.totals ? 1 : 0) };
      const to = body.r1 <= body.r2 ? body : R;
      v.goSheet(i);
      if (v.sheet !== wb.sheets[i]) return true;
      v.select(to, { r: to.r1, c: to.c1 });
      v.focus();
      return true;
    }
    const t = nameBlock(this.shownFormula(n));
    if (!t) { this.host.flash(`${n.name} is ${this.shownFormula(n)}, not a block of cells.`); return true; }
    const i = t.sheet ? wb.sheets.findIndex((sh) => sh.name.toLowerCase() === t.sheet!.toLowerCase()) : wb.sheets.indexOf(home);
    if (i < 0) { this.host.flash(`${n.name} refers to a sheet that isn't there (${this.shownFormula(n)}).`); return true; }
    v.goSheet(i);
    // (typing that broke its cell's rule keeps its sheet showing until its alert is answered)
    if (v.sheet !== wb.sheets[i]) return true;
    v.select(t.range, { r: t.range.r1, c: t.range.c1 });
    v.focus();
    return true;
  }

  /** The name box: a new name typed there names the selected cells (as in Excel). */
  nameSelection(text: string): boolean {
    const v = this.view;
    const wb = v.wb;
    if (!wb || !v.sheet || nameProblem(text)) return false;
    if (findName(wb.names, text, undefined)) return false;
    // (a name can't be a table's too: Edit Name refuses one the same way)
    if (wb.sheets.some((sh) => tableNamed(sh, text))) { this.host.flash(`${text} is already the name of a table. Choose a unique name.`); return true; }
    wb.edit(`Name ${text}`, () => wb.setNames([...wb.names, { name: text, formula: refersTo(v.sheet!.name, v.sel.range) }]), v.place());
    this.host.flash(`${text} now names ${rangeName(v.sel.range)}.`);
    v.focus();
    return true;
  }

  /** Why names aren't changed when their workbook (`wb`) was closed, or another came up, under their window. */
  private notShowing(wb: Workbook): string {
    const why = (whyAway(this.host, wb) ?? '').replace(/^its/, 'the');
    return `${why.charAt(0).toUpperCase()}${why.slice(1)}, so the names were not changed.`;
  }

  /** Change a workbook's names in one undoable step (renames carried into every formula); false when another workbook came up under the window. */
  private saveNames(wb: Workbook, label: string, next: DefinedName[], renames: { from: string; to: string; was: DefinedName }[] = []): boolean {
    const v = this.view;
    if (v.wb !== wb) return false;
    const before = wb.names.slice();
    wb.edit(label, () => {
      wb.setNames(next);
      // only the formulas that mean this name: a workbook name and a sheet's own name of the same
      // spelling are two names, and a formula follows the one it resolves to
      for (const { from, to, was } of renames) {
        // (which name a sheet's formulas mean, found once for the sheet)
        const means = new Map<string, boolean>(), calls = !BUILT_IN.has(from.toUpperCase());
        wb.rewriteAllFormulas((f, home) => {
          let mine = means.get(home);
          if (mine === undefined) means.set(home, (mine = resolveName(before, from, wb.sheetNamed(home)) === was));
          // (Data!Loc is the name formulas on Data mean by Loc, whatever sheet the formula is on)
          const own = mine;
          return own || f.includes('!') ? renameInFormula(f, from, to, calls, (sheet) => { const on = sheet === undefined ? undefined : wb.sheetNamed(sheet); return sheet === undefined ? own : !!on && resolveName(before, from, on) === was; }) : f;
        });
      }
    }, v.place());
    v.refresh();
    return true;
  }

  /** New Name / Edit Name: name, scope, comment and what it refers to. Resolves with the saved name, or null. */
  private editName(was: DefinedName | null, preset?: Partial<DefinedName>): Promise<boolean> {
    const v = this.view;
    const wb = v.wb!;
    return new Promise((done) => {
      const d = el('dialog', 'ask nm-edit');
      const form = el('form');
      form.append(el('h2', undefined, was ? 'Edit Name' : 'New Name'));
      const name = el('input');
      name.value = was?.name ?? preset?.name ?? '';
      name.spellcheck = false;
      const scope = el('select');
      scope.add(new Option('Workbook', ''));
      wb.sheets.forEach((sh, i) => scope.add(new Option(sh.name, String(i), false, sh === (was?.sheet ?? preset?.sheet))));
      scope.disabled = !!was;
      const comment = el('textarea');
      comment.rows = 2;
      comment.value = was?.comment ?? '';
      comment.style.fontFamily = 'inherit';
      const refers = el('input');
      refers.spellcheck = false;
      refers.value = (was && this.shownFormula(was)) ?? preset?.formula ?? refersTo(v.sheet!.name, v.sel.range);
      const refersRow = row('Refers to', refers);
      addInfo(refersRow.querySelector('span'), 'Cells (=Sheet1!$B$2:$B$20), a number (=0.082057), or a formula, including a LAMBDA (=LAMBDA(mass, mw, mass/mw)) to call it like a function. $ keeps the same cells in every formula. Without $, the cells depend on the cell using the name, counted from the active cell, as in Excel.');
      const problem = el('p', 'dv-problem');
      problem.hidden = true;
      form.append(row('Name', name), row('Scope', scope), row('Comment', comment), refersRow, problem);
      const buttons = el('p', 'ask-buttons');
      const cancel = button('Cancel');
      const ok = el('button', 'primary', was ? 'Save' : 'Create');
      ok.type = 'submit';
      buttons.append(cancel, ok);
      form.append(buttons);
      d.append(form);
      const finish = (saved: boolean) => { if (d.open) d.close(); d.remove(); done(saved); };
      cancel.addEventListener('click', () => finish(false));
      // (Esc closes the window, which then goes from the page as Cancel does)
      d.addEventListener('cancel', () => finish(false));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const nm = name.value.trim();
        const sheet = was ? was.sheet : scope.value ? wb.sheets[Number(scope.value)] : undefined;
        const fail = (msg: string) => { problem.textContent = msg; problem.hidden = false; };
        const why = nameProblem(nm);
        if (why) return fail(why);
        const clash = findName(wb.names, nm, sheet);
        if (wb.sheets.some((x) => tableNamed(x, nm))) return fail(`${nm} is already the name of a table. Choose a unique name.`);
        if (clash && clash !== was) return fail(`There is already a name ${clash.name} ${sheet ? `on ${sheet.name}` : 'in the workbook'}.`);
        let f = refers.value.trim();
        if (!f) return fail('Enter what the name refers to.');
        if (!f.startsWith('=')) f = '=' + f;
        const p = wb.formulaProblem(f);
        if (p) return fail(`"Refers to" can't be read: ${p}`);
        // (kept as cell A1 reads it: what was typed is what the active cell reads)
        const at = v.sel.active;
        if (isRelativeName({ name: nm, formula: f })) f = nameFormulaAt(f, -at.r, -at.c);
        const next: DefinedName = { name: nm, formula: f, ...(sheet ? { sheet } : {}), ...(comment.value.trim() ? { comment: comment.value.trim() } : {}), ...(was?.hidden ? { hidden: true } : {}) };
        const list = was ? wb.names.map((n) => (n === was ? next : n)) : [...wb.names, next];
        const renames = was && was.name !== nm ? [{ from: was.name, to: nm, was }] : [];
        if (!this.saveNames(wb, was ? `Edit name ${nm}` : `Define name ${nm}`, list, renames)) return fail(this.notShowing(wb));
        finish(true);
      });
      document.body.append(d);
      d.showModal();
      name.focus();
      name.select();
    });
  }

  /** Define Name: a new name for the selected cells (their column's heading suggested). */
  async defineName(): Promise<void> {
    const v = this.view;
    const s = v.sheet;
    if (!s || !v.wb) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    const R = v.sel.range;
    const above = R.r1 > 0 ? s.shownText(R.r1 - 1, R.c1) : '';
    const top = R.r2 > R.r1 ? s.shownText(R.r1, R.c1) : '';
    const guess = nameFromLabel(above) ?? nameFromLabel(top) ?? '';
    await this.editName(null, { name: guess });
    v.focus();
  }

  /** Name Manager: every name, with New, Edit and Delete. */
  nameManager(): void {
    const v = this.view;
    const wb = v.wb;
    if (!wb) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    const d = el('dialog', 'ask nm-dialog');
    const form = el('form');
    form.method = 'dialog';
    form.append(el('h2', undefined, 'Name Manager'));
    const tools = el('p', 'nm-tools');
    const add = button('New…'), change = button('Edit…'), del = button('Delete');
    const filter = el('input');
    filter.type = 'search';
    filter.placeholder = 'Filter';
    tools.append(add, change, del, filter);
    const table = el('table', 'nm-table');
    const head = el('tr');
    for (const t of ['Name', 'Value', 'Refers To', 'Scope', 'Comment']) head.append(el('th', undefined, t));
    const thead = el('thead');
    thead.append(head);
    const body = el('tbody');
    table.append(thead, body);
    const wrap = el('div', 'nm-wrap');
    wrap.append(table);
    const buttons = el('p', 'ask-buttons');
    const close = el('button', 'primary', 'Close');
    // (not a submit button: Enter in the Filter box would close the window)
    close.type = 'button';
    close.addEventListener('click', () => d.close());
    buttons.append(close);
    form.append(tools, wrap, buttons);
    d.append(form);

    let picked: DefinedName | null = null;
    /** Whether the names listed are still those of the workbook showing; the window closes, and says why, when they aren't. */
    const showing = (): boolean => {
      if (v.wb === wb) return true;
      this.host.flash(this.notShowing(wb), 6000);
      if (d.isConnected) d.close();
      return false;
    };
    const render = () => {
      if (!showing()) return;
      body.replaceChildren();
      const q = filter.value.trim().toLowerCase();
      const list = this.shownNames().filter((n) => !q || n.name.toLowerCase().includes(q) || this.shownFormula(n).toLowerCase().includes(q));
      list.sort((a, b) => a.name.localeCompare(b.name) || (a.sheet?.name ?? '').localeCompare(b.sheet?.name ?? ''));
      if (!list.includes(picked!)) picked = null;
      const isLambda = lambdaFinder(wb.names);
      for (const n of list) {
        const tr = el('tr');
        const home = n.sheet ?? v.sheet!;
        const shown = this.shownFormula(n);
        let val = '';
        try { val = previewText(wb.formulaArg(home, shown, v.sel.active.r, v.sel.active.c)); } catch { val = ''; }
        if (isLambda(n)) val = '(a function)';
        for (const t of [n.name, val, shown, n.sheet?.name ?? 'Workbook', n.comment ?? '']) tr.append(el('td', undefined, t));
        tr.tabIndex = 0;
        tr.setAttribute('aria-selected', String(n === picked));
        tr.addEventListener('click', () => { picked = n; render(); });
        tr.addEventListener('dblclick', () => { picked = n; void edit(); });
        tr.addEventListener('keydown', (e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          picked = n;
          render();
          // (the rows are made again: the keys stay on the one picked)
          body.querySelector<HTMLElement>('tr[aria-selected="true"]')?.focus();
        });
        body.append(tr);
      }
      if (!list.length) {
        const tr = el('tr');
        const td = el('td', 'muted', q ? 'No names match.' : 'No names yet. A name represents cells, a number, or a formula—for example, =SUM(Yields) instead of =SUM($C$2:$C$40).');
        td.colSpan = 5;
        tr.append(td);
        body.append(tr);
      }
      change.disabled = del.disabled = !picked;
    };
    const edit = async () => { if (picked && showing() && await this.editName(picked)) render(); };
    add.addEventListener('click', async () => { if (showing() && await this.editName(null)) render(); });
    change.addEventListener('click', () => void edit());
    del.addEventListener('click', () => {
      if (!picked) return;
      const gone = picked;
      if (!this.saveNames(wb, `Delete name ${gone.name}`, wb.names.filter((n) => n !== gone))) { this.host.flash(this.notShowing(wb), 6000); d.close(); return; }
      this.host.flash(`${gone.name} deleted: formulas using it show #NAME? (Undo brings it back).`);
      picked = null;
      render();
    });
    filter.addEventListener('input', render);
    filter.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
    d.addEventListener('close', () => { d.remove(); v.focus(); });
    document.body.append(d);
    render();
    d.showModal();
    add.focus();
  }

  /** Use in Formula: the names, to put in the formula being typed. */
  useInFormulaMenu(x: number, y: number): void {
    const v = this.view;
    const names = this.shownNames().filter((n) => !n.sheet || n.sheet === v.sheet);
    const isLambda = lambdaFinder(v.wb?.names ?? []);
    const items: ([string, () => void] | null)[] = names.sort((a, b) => a.name.localeCompare(b.name)).map((n) => {
      const fn = isLambda(n);
      return [fn ? `${n.name}(…)` : n.name, () => this.put(fn ? `${n.name}()` : n.name, fn ? 1 : 0)] as [string, () => void];
    });
    if (!items.length) items.push(['(no names yet)', () => {}]);
    items.push(null, ['Define Name…', () => void this.defineName()], ['Name Manager…', () => this.nameManager()]);
    popupMenu(x, y, items);
  }

  /** Create from Selection: name each column (or row) of the selection by its heading. */
  createFromSelection(): void {
    const v = this.view;
    const s = v.sheet;
    const wb = v.wb;
    if (!s || !wb) return;
    v.commitEdit();
    if (v.editing) return; // (refused by its cell's rule: the alert is answered first)
    const R = v.sel.range;
    if (R.r1 === R.r2 && R.c1 === R.c2) { this.host.flash('Select the headings and the cells under them (or beside them) first.'); return; }
    const d = el('dialog', 'ask');
    const form = el('form');
    const group = el('fieldset', 'sd-sub');
    group.append(el('legend', undefined, 'Create names from values in the:'));
    form.append(el('h2', undefined, 'Create Names from Selection'), group);
    const boxes: Record<'top' | 'left' | 'bottom' | 'right', HTMLInputElement> = {} as never;
    const labels = { top: 'Top row', left: 'Left column', bottom: 'Bottom row', right: 'Right column' } as const;
    // Excel's guess: headings along the top when the first row is text, down the left when the first column is
    const text = (r: number, c: number) => typeof s.values.get(keyOf(r, c)) === 'string';
    const topGuess = Array.from({ length: R.c2 - R.c1 + 1 }, (_, i) => text(R.r1, R.c1 + i)).every(Boolean);
    const leftGuess = Array.from({ length: R.r2 - R.r1 + 1 }, (_, i) => text(R.r1 + i, R.c1)).every(Boolean) && R.c2 > R.c1;
    for (const k of ['top', 'left', 'bottom', 'right'] as const) {
      const r = el('label', 'ask-row ask-check');
      const b = el('input');
      b.type = 'checkbox';
      b.checked = k === 'top' ? topGuess || !leftGuess : k === 'left' ? leftGuess : false;
      boxes[k] = b;
      r.append(b, el('span', undefined, labels[k]));
      group.append(r);
    }
    const buttons = el('p', 'ask-buttons');
    const cancel = button('Cancel');
    const ok = el('button', 'primary', 'Create Names');
    ok.type = 'submit';
    buttons.append(cancel, ok);
    form.append(buttons);
    d.append(form);
    const finish = () => { if (d.open) d.close(); d.remove(); v.focus(); };
    cancel.addEventListener('click', finish);
    d.addEventListener('close', () => d.remove());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const b = { top: boxes.top.checked, left: boxes.left.checked, bottom: boxes.bottom.checked, right: boxes.right.checked };
      // the cells left once the heading rows and columns are taken off
      const body: Range = { r1: R.r1 + (b.top ? 1 : 0), r2: R.r2 - (b.bottom ? 1 : 0), c1: R.c1 + (b.left ? 1 : 0), c2: R.c2 - (b.right ? 1 : 0) };
      if (body.r1 > body.r2 || body.c1 > body.c2) { finish(); this.host.flash('That leaves no cells to name.'); return; }
      const made: DefinedName[] = [], madeNames = new Set<string>();
      const skipped: string[] = [];
      const make = (label: string, range: Range) => {
        const nm = nameFromLabel(label);
        if (!nm) { if (label.trim()) skipped.push(label); return; }
        if (madeNames.has(nm.toLowerCase())) { skipped.push(label); return; }
        if (wb.sheets.some((sh) => tableNamed(sh, nm))) { skipped.push(label); return; }
        made.push({ name: nm, formula: refersTo(s.name, range) });
        madeNames.add(nm.toLowerCase());
      };
      if (b.top) for (let c = body.c1; c <= body.c2; c++) make(s.shownText(R.r1, c), { r1: body.r1, r2: body.r2, c1: c, c2: c });
      if (b.bottom) for (let c = body.c1; c <= body.c2; c++) make(s.shownText(R.r2, c), { r1: body.r1, r2: body.r2, c1: c, c2: c });
      if (b.left) for (let r = body.r1; r <= body.r2; r++) make(s.shownText(r, R.c1), { r1: r, r2: r, c1: body.c1, c2: body.c2 });
      if (b.right) for (let r = body.r1; r <= body.r2; r++) make(s.shownText(r, R.c2), { r1: r, r2: r, c1: body.c1, c2: body.c2 });
      finish();
      if (!made.length) { this.host.flash('No headings there could be made into names.'); return; }
      // a name already in the workbook is replaced only when asked, as Excel does
      const clash = (n: DefinedName, m: DefinedName) => !n.sheet && n.name.toLowerCase() === m.name.toLowerCase();
      const taken = made.filter((m) => wb.names.some((n) => clash(n, m)));
      let replaced: DefinedName[] = [];
      if (taken.length) {
        const list = taken.map((n) => n.name).join(', ');
        // (the names of the workbook they were asked for, still showing)
        const yes = await ask('Replace Names?', [], { ok: 'Replace', note: `${list} already ${taken.length === 1 ? 'names' : 'name'} cells in this workbook. Replace ${taken.length === 1 ? 'it' : 'them'}? Formulas that use ${taken.length === 1 ? 'it' : 'them'} will then read the new cells. Cancel keeps the names you have and makes only the others.` });
        if (yes) replaced = taken;
        else for (const n of taken) { made.splice(made.indexOf(n), 1); skipped.push(n.name); }
      }
      if (!made.length) { this.host.flash(`Nothing named: ${skipped.join(', ')} ${skipped.length === 1 ? 'is' : 'are'} already in use.`, 5000); return; }
      const kept = wb.names.filter((n) => !replaced.some((m) => clash(n, m)));
      if (!wb.sheets.includes(s) || !this.saveNames(wb, 'Create names from selection', [...kept, ...made])) { this.host.flash(`Create Names was not done: ${whyAway(this.host, s) ?? 'another sheet is showing now'}.`, 6000); return; }
      this.host.flash(`Named ${made.map((n) => n.name).join(', ')}.${replaced.length ? ` Replaced: ${replaced.map((n) => n.name).join(', ')}.` : ''}${skipped.length ? ` Skipped: ${skipped.join(', ')}.` : ''}`, 5000);
    });
    document.body.append(d);
    d.showModal();
    ok.focus();
  }
}

/** The table on a sheet with this name (capitals don't matter, as for any name), if any. */
function tableNamed(s: Sheet, name: string): Sheet['tables'][number] | undefined {
  const low = name.toLowerCase();
  return s.tables.find((t) => t.name.toLowerCase() === low);
}
