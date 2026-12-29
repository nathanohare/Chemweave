// Sheet mode's Conditional Formatting and Format as Table, as Excel offers them: menus of
// ready-made rules and looks, a window for any rule, a list to reorder and change the rules,
// and the Table Design settings (header row, totals row, bands, first and last column).

import { whyAway } from './sheet-away';
import { closeOutside, dismissPopupMenu } from './popup-menu';
import { addInfo } from './info-tip';
import { popupMenu } from './sheet-view';
import type { SheetPlace, SheetView } from './sheet-view';
import { ask, Field } from './ask';
import type { Cell, CellStyle, Sheet, Workbook } from '../sheet/workbook';
import { calculatedAt, cellHoldsContent } from '../sheet/cell-holds';
import { criteriaNumber } from '../sheet/fn-criteria';
import { readTyped } from '../sheet/values';
import { pickedCells } from './picked-cells';
import { tableNames } from '../sheet/query-sheet';
import { Range, typedRange, rangeName, cellName, rangesOverlap, rangeMinus, keyOf, rowOf, colOf, inRange, MAX_ROWS, MAX_COLS, SHIFT_OFF_SHEET } from '../sheet/refs';
import { nameFormulaAt } from '../sheet/formula';
import {
  CondFormat, CfRule, CfLook, CfOp, CfValue, IconSetName, newCondFormat, scaleRule, describeRule,
  PRESET_LOOKS, PRESET_SCALES, PRESET_BARS, ICON_SETS, rulesAt, mixColour, ruleHome, betweenFormula,
  isTrueFalse,
} from '../sheet/conditional';
import { CONDITIONAL, ruleOutside } from '../sheet/rule-moves';
import { textInput } from '../io/xlsx';
import { TABLE_STYLES, TableDef, newTable, tableCellLook, tableColumnNames, DEFAULT_TABLE_STYLE, tableStyleInfo } from '../sheet/table-styles';
import { safeColor } from '../render/css-string';

export interface FormatHost {
  readonly view: SheetView;
  /** One undoable change to the sheet showing, or to the one a window was opened on (`on`: SheetView.place then), which may no longer be the one showing. */
  edit(label: string, fn: (s: Sheet) => void, on?: SheetPlace): boolean | void;
  flash(msg: string, ms?: number): void;
  /** Whether a workbook is still open, showing or not. */
  isOpen?(book: Workbook): boolean;
}

const LOOK_OPTIONS = [...PRESET_LOOKS.map((p, i) => ({ value: String(i), label: p.name })), { value: 'custom', label: 'Custom Format…' }];

/** A highlight's bold, italic and underline boxes: each left as the cell has it, turned on, or turned off over a cell that has it. */
const FONT_LOOKS = [['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline']] as const;
export const fontFields = (l?: CfLook): Field[] => FONT_LOOKS.map(([name, label]) => ({
  name, label, value: l?.[name] === undefined ? 'same' : l[name] ? 'on' : 'off',
  options: [{ value: 'same', label: 'As the cell' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }],
}));
/** What those boxes say, as part of a highlight. */
export const fontLook = (g: Record<string, string>): CfLook => Object.fromEntries(FONT_LOOKS.flatMap(([name]) => (g[name] === 'on' ? [[name, true]] : g[name] === 'off' ? [[name, false]] : [])));

/** What a rule compares with: a number when the text is one (a date, a percentage or 1,000 too), else the text. */
export const numOrText = (s: string): number | string => criteriaNumber(s) ?? s.trim();

const OP_SIGNS = { gt: '>', ge: '>=', lt: '<', le: '<=', eq: '=', ne: '<>' };

/**
 * The rule for cells whose value compares so with what was typed. A cell (=$D$1) or a formula there
 * makes it a formula rule, written for the first of the cells, as a file's is read.
 */
function compareRule(op: CfOp, typed: string[], look: CfLook, ranges: Range[]): CfRule {
  const given = typed.slice(0, op === 'between' || op === 'notBetween' ? 2 : 1);
  if (!given.some((t) => t.trim().startsWith('='))) {
    const [value, value2] = given.map(numOrText);
    return { kind: 'cells', op, value, ...(value2 !== undefined ? { value2 } : {}), look };
  }
  const operand = (t: string) => {
    if (t.trim().startsWith('=')) return t.trim().slice(1);
    const v = numOrText(t);
    return typeof v === 'number' ? String(v) : isTrueFalse(v) ? v.trim().toUpperCase() : `"${v.replace(/"/g, '""')}"`;
  };
  const home = ruleHome(ranges), x = cellName(home.row, home.col);
  const [a, b] = given.map((t) => `(${operand(t)})`);
  const formula = op === 'between' || op === 'notBetween' ? betweenFormula(op, x, a, b) : `=${x}${OP_SIGNS[op]}${a}`;
  return { kind: 'formula', formula, look };
}

const NOT_A_RANGE = 'The "Applies to" cells don\'t read as a range (like B2:B20).';

/** "B2:B20, D2:D20" → ranges (null if any part doesn't read). */
export function parseRanges(text: string): Range[] | null {
  const parts = text.split(/[,;\s]+/).filter(Boolean);
  if (!parts.length) return null;
  const out: Range[] = [];
  for (const p of parts) {
    const r = typedRange(p);
    if (!r) return null;
    out.push(r);
  }
  return out;
}

/** The number typed for an end of a scale, bar or icon set, as a cell's would be read (50% is 0.5, but 50 as a percent or percentile). */
function pointValue(type: string, typed: string): number {
  if (type !== 'num') return Number(typed.replace(/%\s*$/, '')) || 0;
  const v = readTyped(typed.trim()).value;
  return typeof v === 'number' ? v : 0;
}

export const rangesText = (rs: Range[]): string => rs.map(rangeName).join(', ');

/** What to type for a table's header: text, one like "5 g" too, which a column in mg would take for 5000. */
function headerInput(name: string): string {
  const t = textInput(name);
  return /^\s*[+\-−]?\.?\d/.test(t) ? `'${t}` : t;
}

export class SheetFormatting {
  constructor(private host: FormatHost) {}

  private get sheet(): Sheet {
    return this.host.view.sheet!;
  }

  /** Every block selected, as a rule takes them. */
  targets(): Range[] {
    return this.host.view.areas().map((R) => this.target(R));
  }

  /** A selected block (the one being worked in unless given) as a rule takes it. */
  target(R = this.host.view.sel.range): Range {
    if (R.r1 === R.r2 && R.c1 === R.c2) return R;
    // whole columns stop at the last row in use, and whole rows at the last column in use (an axis that is whole, and only that one);
    // any other cells are the cells selected, empty ones too (data typed there later is formatted)
    const s = this.sheet;
    const wholeCols = R.r1 === 0 && R.r2 >= MAX_ROWS - 1, wholeRows = R.c1 === 0 && R.c2 >= MAX_COLS - 1;
    return {
      ...R,
      r2: wholeCols ? Math.max(R.r1, Math.min(R.r2, Math.max(s.lastRow, s.lastDataRow))) : R.r2,
      c2: wholeRows ? Math.max(R.c1, Math.min(R.c2, s.lastCol)) : R.c2,
    };
  }

  /** The sheet currently showing a live conditional-format preview, if any. */
  private previewSheet: Sheet | null = null;

  /** Show a rule on the cells for now, without changing the sheet (null: back as they were). `instead` is a rule being changed, left out meanwhile. */
  private tryOut(rule: CfRule | null, ranges: Range[] | null = this.targets(), instead?: number, s = this.host.view.sheet): void {
    if (!rule || !ranges) {
      if (!this.previewSheet) return;
      this.previewSheet.setCondFormatPreview(null);
      this.previewSheet = null;
    } else {
      if (!s) return;
      if (this.previewSheet && this.previewSheet !== s) this.previewSheet.setCondFormatPreview(null);
      this.previewSheet = s;
      s.setCondFormatPreview([{ id: -1, ranges, rule }, ...s.condFormats.filter((cf) => cf.id !== instead)]);
    }
    this.host.view.draw();
  }

  /** A menu's choices tried out on the cells as the pointer goes over them (Excel's live preview). */
  private liveMenu(m: HTMLDivElement, rules: (CfRule | null)[]): void {
    const items = [...m.querySelectorAll<HTMLButtonElement>(':scope > button')];
    items.forEach((b, i) => {
      const rule = rules[i];
      if (!rule) return;
      b.addEventListener('pointerenter', () => this.tryOut(rule));
      b.addEventListener('focus', () => this.tryOut(rule));
      b.addEventListener('pointerleave', () => this.tryOut(null));
    });
    new MutationObserver((_, o) => { if (!m.isConnected) { o.disconnect(); this.tryOut(null); } }).observe(document.body, { childList: true });
  }

  private add(rule: CfRule, label: string, ranges = this.targets(), on?: SheetPlace): void {
    this.tryOut(null);
    this.host.edit(label, (s) => s.setCondFormats([newCondFormat(ranges, rule), ...s.condFormats]), on);
    this.host.view.focus();
  }

  // ---------------------------------------------------------------- the Conditional Formatting menu

  conditionalMenu(x: number, y: number): void {
    const sub = (items: ([string, () => void, boolean?] | null)[]) => () => popupMenu(x, y, items);
    popupMenu(x, y, [
      ['Highlight Cells Rules ▸', sub([
        ['Greater Than…', () => void this.highlight('gt')],
        ['Less Than…', () => void this.highlight('lt')],
        ['Between…', () => void this.highlight('between')],
        ['Equal To…', () => void this.highlight('eq')],
        ['Text that Contains…', () => void this.highlight('text')],
        ['Duplicate Values…', () => void this.highlight('duplicates')],
        ['Empty Cells…', () => void this.highlight('blank')],
      ])],
      ['Top/Bottom Rules ▸', sub([
        ['Top 10 Items…', () => void this.topBottom(false, false)],
        ['Top 10%…', () => void this.topBottom(false, true)],
        ['Bottom 10 Items…', () => void this.topBottom(true, false)],
        ['Bottom 10%…', () => void this.topBottom(true, true)],
        ['Above Average…', () => void this.average(false)],
        ['Below Average…', () => void this.average(true)],
      ])],
      ['Data Bars ▸', () => this.liveMenu(popupMenu(x, y, [
        ...PRESET_BARS.map((b) => [`${b.name}, shaded`, () => this.add(barRule(b.color, true), 'Data Bars'), true, barPic(b.color, true)] as MenuItem),
        null,
        ...PRESET_BARS.map((b) => [`${b.name}, solid`, () => this.add(barRule(b.color, false), 'Data Bars'), true, barPic(b.color, false)] as MenuItem),
        null,
        ['Custom…', () => void this.ruleDialog(barRule('#638ec6', true))],
      ]), [...PRESET_BARS.map((b) => barRule(b.color, true)), ...PRESET_BARS.map((b) => barRule(b.color, false))])],
      ['Color Scales ▸', () => this.liveMenu(popupMenu(x, y, [
        ...PRESET_SCALES.map((p) => [p.name, () => this.add(scaleRule(p.colors), 'Color Scale'), true, scalePic(p.colors)] as MenuItem),
        null,
        ['Custom…', () => void this.ruleDialog(scaleRule(['#f8696b', '#ffeb84', '#63be7b']))],
      ]), PRESET_SCALES.map((p) => scaleRule(p.colors)))],
      ['Icon Sets ▸', () => this.liveMenu(popupMenu(x, y, [
        ...(Object.keys(ICON_SETS) as IconSetName[]).map((k) => [ICON_SETS[k], () => this.add({ kind: 'icons', set: k }, 'Icon Set'), true, iconSetPic(k)] as MenuItem),
      ]), (Object.keys(ICON_SETS) as IconSetName[]).map((k): CfRule => ({ kind: 'icons', set: k })))],
      null,
      ['New Rule…', () => void this.ruleDialog(null)],
      ['Clear Rules from Selected Cells', () => this.clear('selection')],
      ['Clear Rules from Entire Sheet', () => this.clear('sheet'), this.sheet.condFormats.length > 0],
      ['Manage Rules…', () => this.manage()],
    ]);
  }

  /** Whether the sheet a rule is for was deleted or closed since its first window (which says so), so no second one is asked. */
  private gone(s: Sheet, label: string): boolean {
    // (as SheetMode's editOn, which puts the rule there also while another workbook is showing)
    const why = whyAway(this.host, s);
    if (!why || !/deleted|closed/.test(why)) return false;
    this.host.flash(`${label} was not done: ${why}.`, 6000);
    return true;
  }

  private async pickLook(values: Record<string, string>, s: Sheet, label: string): Promise<CfLook | null> {
    if (values.look !== 'custom') return { ...PRESET_LOOKS[Number(values.look)].look };
    if (this.gone(s, label)) return null;
    const got = await ask('Custom Format', [
      { name: 'fill', label: 'Fill', type: 'color', value: '#ffeb9c' },
      { name: 'nofill', label: 'No fill', type: 'checkbox', value: 'false' },
      { name: 'color', label: 'Text color', type: 'color', value: '#9c5700' },
      { name: 'nocolor', label: 'No text color', type: 'checkbox', value: 'false' },
      ...fontFields(),
    ]);
    if (!got) return null;
    return { ...(got.nofill === 'true' ? {} : { fill: got.fill }), ...(got.nocolor === 'true' ? {} : { color: got.color }), ...fontLook(got) };
  }

  private async highlight(kind: CfOp | 'text' | 'duplicates' | 'blank'): Promise<void> {
    const home = this.host.view.place(), sheet = this.sheet;
    const look: Field = { name: 'look', label: 'With', value: '0', options: LOOK_OPTIONS };
    const range: Field = { name: 'range', label: 'Applies to', value: rangesText(this.targets()) };
    const titles: Record<string, string> = { gt: 'Greater Than', lt: 'Less Than', between: 'Between', eq: 'Equal To', text: 'Text that Contains', duplicates: 'Duplicate Values', blank: 'Empty Cells' };
    const fields: Field[] = [];
    if (kind === 'between') fields.push({ name: 'a', label: 'From', value: '' }, { name: 'b', label: 'To', value: '' });
    else if (kind === 'text') fields.push({ name: 'a', label: 'Text', value: '' });
    else if (kind === 'duplicates') fields.push({ name: 'a', label: 'Show', value: 'dup', options: [{ value: 'dup', label: 'Duplicate values' }, { value: 'unique', label: 'Unique values' }] });
    else if (kind === 'blank') fields.push({ name: 'a', label: 'Show', value: 'blank', options: [{ value: 'blank', label: 'Empty cells' }, { value: 'filled', label: 'Non-blank cells' }] });
    else fields.push({ name: 'a', label: 'Value', value: '' });
    const ruleOf = (g: Record<string, string>, l: CfLook, ranges: Range[]): CfRule =>
      kind === 'text' ? { kind: 'text', op: 'contains', text: g.a, look: l }
        : kind === 'duplicates' ? { kind: 'duplicates', unique: g.a === 'unique', look: l }
          : kind === 'blank' ? { kind: 'blank', not: g.a === 'filled', look: l }
            : compareRule(kind, [g.a, g.b ?? ''], l, ranges);
    const got = await ask(titles[kind], [...fields, look, range], {
      onInput: (g) => {
        const on = parseRanges(g.range);
        const rule = !on || g.look === 'custom' || (g.a ?? '') === '' ? null : ruleOf(g, PRESET_LOOKS[Number(g.look)].look, on);
        this.tryOut(rule && this.problem(rule, undefined, sheet) ? null : rule, on, undefined, sheet);
      },
      check: (g) => { const on = parseRanges(g.range); return on ? this.problem(ruleOf(g, {}, on), undefined, sheet) : NOT_A_RANGE; },
    });
    this.tryOut(null);
    if (!got) return;
    const ranges = parseRanges(got.range);
    if (!ranges) { this.host.flash(NOT_A_RANGE); return; }
    const l = await this.pickLook(got, sheet, 'Highlight Cells');
    if (!l) return;
    this.add(ruleOf(got, l, ranges), 'Highlight Cells', ranges, home);
  }

  /** What is wrong with a rule's formula: it can't be read, or names something the workbook hasn't got (`was`: the rule being changed, whose own formula may, as one from a file can). */
  private problem(rule: CfRule, was?: CfRule, s = this.sheet): string | null {
    if (rule.kind !== 'formula') return null;
    const p = s.wb.formulaProblem(rule.formula);
    if (p !== null) return `The formula can't be read: ${p}`;
    const unknown = was?.kind === 'formula' && was.formula === rule.formula ? null : s.wb.formulaUnknown(rule.formula, s);
    return unknown && `The formula can't be calculated: ${unknown}.`;
  }

  private async topBottom(bottom: boolean, percent: boolean): Promise<void> {
    const home = this.host.view.place(), sheet = this.sheet;
    const got = await ask(`${bottom ? 'Bottom' : 'Top'} ${percent ? '10%' : '10 Items'}`, [
      { name: 'n', label: percent ? 'Percent' : 'How many', type: 'number', value: '10' },
      { name: 'look', label: 'With', value: '0', options: LOOK_OPTIONS },
      { name: 'range', label: 'Applies to', value: rangesText(this.targets()) },
    ]);
    if (!got) return;
    const ranges = parseRanges(got.range);
    if (!ranges) { this.host.flash(NOT_A_RANGE); return; }
    const l = await this.pickLook(got, sheet, `${bottom ? 'Bottom' : 'Top'} Values`);
    if (!l) return;
    this.add({ kind: 'top', n: Math.max(1, Number(got.n) || 10), percent, bottom, look: l }, `${bottom ? 'Bottom' : 'Top'} Values`, ranges, home);
  }

  private async average(below: boolean): Promise<void> {
    const home = this.host.view.place(), sheet = this.sheet;
    const got = await ask(`${below ? 'Below' : 'Above'} Average`, [
      { name: 'look', label: 'With', value: '0', options: LOOK_OPTIONS },
      { name: 'range', label: 'Applies to', value: rangesText(this.targets()) },
    ]);
    if (!got) return;
    const ranges = parseRanges(got.range);
    if (!ranges) { this.host.flash(NOT_A_RANGE); return; }
    const l = await this.pickLook(got, sheet, `${below ? 'Below' : 'Above'} Average`);
    if (!l) return;
    this.add({ kind: 'average', below, look: l }, `${below ? 'Below' : 'Above'} Average`, ranges, home);
  }

  private clear(where: 'selection' | 'sheet'): void {
    const areas = this.host.view.areas();
    this.host.edit('Clear Rules', (s) => {
      if (where === 'sheet') { s.setCondFormats([]); return; }
      // rules partly inside the selection keep the cells outside it
      s.setCondFormats(areas.reduce((left, R) => left.flatMap((cf) => ruleOutside(CONDITIONAL, cf, R) ?? []), s.condFormats));
    });
  }

  // ---------------------------------------------------------------- any rule

  /** The window for a new rule (or changing one): what kind, its settings, its look. */
  async ruleDialog(start: CfRule | null, existing?: CondFormat): Promise<void> {
    // (what is showing and selected now, not once the window is answered)
    const place = this.host.view.place(), sheet = this.sheet, targets = this.targets();
    const kinds = [
      { value: 'scale', label: 'Color scale' },
      { value: 'bar', label: 'Data bar' },
      { value: 'icons', label: 'Icon set' },
      { value: 'cells', label: 'Cells whose value is…' },
      { value: 'text', label: 'Cells whose text…' },
      { value: 'top', label: 'Top or bottom values' },
      { value: 'average', label: 'Above or below average' },
      { value: 'duplicates', label: 'Duplicate or unique values' },
      { value: 'blank', label: 'Blank or non-blank cells' },
      { value: 'formula', label: 'Use a formula' },
    ];
    let kind = start?.kind;
    if (!kind) {
      const k = await ask('New Formatting Rule', [{ name: 'kind', label: 'Format', value: 'cells', options: kinds }]);
      if (!k) return;
      if (this.gone(sheet, 'New Rule')) return;
      kind = k.kind as CfRule['kind'];
    }
    const r = start;
    const rangeField: Field = { name: 'range', label: 'Applies to', value: rangesText(existing?.ranges ?? targets) };
    const stopField: Field = { name: 'stop', label: 'Stop If True', type: 'checkbox', value: String(!!existing?.stop) };
    const pointOpts = [{ value: 'min', label: 'Lowest value' }, { value: 'max', label: 'Highest value' }, { value: 'num', label: 'Number' }, { value: 'percent', label: 'Percent' }, { value: 'percentile', label: 'Percentile' }, { value: 'auto', label: 'Automatic' }];
    const pt = (t: string, v: string): CfValue => (t === 'min' || t === 'max' || t === 'auto' ? { type: t } : { type: t as CfValue['type'], value: pointValue(t, v) });
    const lookFields = (l?: CfLook): Field[] => [
      { name: 'fill', label: 'Fill', type: 'color', value: l?.fill ?? '#ffc7ce' },
      { name: 'nofill', label: 'No fill', type: 'checkbox', value: String(!!l && !l.fill) },
      { name: 'color', label: 'Text color', type: 'color', value: l?.color ?? '#9c0006' },
      { name: 'nocolor', label: 'No text color', type: 'checkbox', value: String(!!l && !l.color) },
      ...fontFields(l),
      ...(l?.fileLook || l?.fileFill ? [{ name: 'more', label: 'Keep other formatting from the Excel file', type: 'checkbox' as const, value: 'true' }] : []),
    ];
    // (what an Excel file's look sets besides these stays with the rule, unless it is taken off)
    const { fileLook, fileFill } = (start && 'look' in start ? start.look : {}) as CfLook;
    const fillOf = (g: Record<string, string>) => (g.nofill === 'true' ? undefined : g.fill);
    const lookOf = (g: Record<string, string>): CfLook => ({ ...(g.more !== 'false' ? { ...(fileLook ? { fileLook } : {}), ...(fileFill && fileFill.fill === fillOf(g) ? { fileFill } : {}) } : {}), ...(g.nofill === 'true' ? {} : { fill: g.fill }), ...(g.nocolor === 'true' ? {} : { color: g.color }), ...fontLook(g) });
    const opOptions = [
      { value: 'gt', label: 'greater than' }, { value: 'ge', label: 'greater than or equal to' }, { value: 'lt', label: 'less than' },
      { value: 'le', label: 'less than or equal to' }, { value: 'eq', label: 'equal to' }, { value: 'ne', label: 'not equal to' },
      { value: 'between', label: 'between' }, { value: 'notBetween', label: 'not between' },
    ];
    let fields: Field[] = [];
    let build: (g: Record<string, string>, on: Range[]) => CfRule;
    switch (kind) {
      case 'scale': {
        const s = r?.kind === 'scale' ? r : (scaleRule(['#f8696b', '#ffeb84', '#63be7b']) as Extract<CfRule, { kind: 'scale' }>);
        const three = s.stops.length >= 3;
        const st = (i: number) => s.stops[Math.min(i, s.stops.length - 1)];
        fields = [
          { name: 'n', label: 'Colors', value: three ? '3' : '2', options: [{ value: '2', label: 'Two' }, { value: '3', label: 'Three' }] },
          { name: 't0', label: 'Lowest is', value: st(0).at.type, options: pointOpts }, { name: 'v0', label: 'Number', value: String(st(0).at.value ?? '') }, { name: 'c0', label: 'Color', type: 'color', value: st(0).color },
          { name: 't1', label: 'Middle is', value: three ? st(1).at.type : 'percentile', options: pointOpts }, { name: 'v1', label: 'Number', value: String(three ? st(1).at.value ?? 50 : 50) }, { name: 'c1', label: 'Color', type: 'color', value: three ? st(1).color : '#ffeb84' },
          { name: 't2', label: 'Highest is', value: st(2).at.type, options: pointOpts }, { name: 'v2', label: 'Number', value: String(st(2).at.value ?? '') }, { name: 'c2', label: 'Color', type: 'color', value: st(2).color },
        ];
        build = (g) => ({ kind: 'scale', stops: (g.n === '3' ? [0, 1, 2] : [0, 2]).map((i) => ({ at: pt(g[`t${i}`], g[`v${i}`]), color: g[`c${i}`] })) });
        break;
      }
      case 'bar': {
        const b = r?.kind === 'bar' ? r : { kind: 'bar' as const, color: '#638ec6', gradient: true };
        fields = [
          { name: 'color', label: 'Color', type: 'color', value: b.color },
          { name: 'gradient', label: 'Shaded (fades to white)', type: 'checkbox', value: String(b.gradient !== false) },
          { name: 'barOnly', label: 'Show the bar only (hide the value)', type: 'checkbox', value: String(!!b.barOnly) },
          { name: 'tmin', label: 'Shortest bar', value: b.min?.type ?? 'auto', options: pointOpts }, { name: 'vmin', label: 'Number', value: String(b.min?.value ?? '') },
          { name: 'tmax', label: 'Longest bar', value: b.max?.type ?? 'auto', options: pointOpts }, { name: 'vmax', label: 'Number', value: String(b.max?.value ?? '') },
        ];
        build = (g) => ({ kind: 'bar', color: g.color, gradient: g.gradient === 'true', ...(g.barOnly === 'true' ? { barOnly: true } : {}),
          ...(g.tmin !== 'auto' ? { min: pt(g.tmin, g.vmin) } : {}), ...(g.tmax !== 'auto' ? { max: pt(g.tmax, g.vmax) } : {}) });
        break;
      }
      case 'icons': {
        const ic = r?.kind === 'icons' ? r : { kind: 'icons' as const, set: 'arrows' as IconSetName };
        fields = [
          { name: 'set', label: 'Icons', value: ic.set, options: (Object.keys(ICON_SETS) as IconSetName[]).map((k) => ({ value: k, label: ICON_SETS[k] })) },
          { name: 'reverse', label: 'Reverse (low values get the best icon)', type: 'checkbox', value: String(!!ic.reverse) },
          { name: 'iconOnly', label: 'Show the icon only', type: 'checkbox', value: String(!!ic.iconOnly) },
          { name: 't1', label: 'Middle icon from', value: ic.limits?.[0].type ?? 'percent', options: pointOpts.slice(2, 5) }, { name: 'v1', label: 'Value', value: String(ic.limits?.[0].value ?? 33) },
          { name: 't2', label: 'Top icon from', value: ic.limits?.[1].type ?? 'percent', options: pointOpts.slice(2, 5) }, { name: 'v2', label: 'Value', value: String(ic.limits?.[1].value ?? 67) },
        ];
        build = (g) => ({ kind: 'icons', set: g.set as IconSetName, ...(g.reverse === 'true' ? { reverse: true } : {}), ...(g.iconOnly === 'true' ? { iconOnly: true } : {}),
          limits: [pt(g.t1, g.v1), pt(g.t2, g.v2)] });
        break;
      }
      case 'cells': {
        const c = r?.kind === 'cells' ? r : null;
        fields = [
          { name: 'op', label: 'Value is', value: c?.op ?? 'gt', options: opOptions },
          { name: 'a', label: 'Value', value: String(c?.value ?? '') },
          { name: 'b', label: 'And (for between)', value: String(c?.value2 ?? '') },
          ...lookFields(c?.look),
        ];
        build = (g, on) => compareRule(g.op as CfOp, [g.a, g.b], lookOf(g), on);
        break;
      }
      case 'text': {
        const t = r?.kind === 'text' ? r : null;
        fields = [
          { name: 'op', label: 'Text', value: t?.op ?? 'contains', options: [{ value: 'contains', label: 'contains' }, { value: 'notContains', label: 'does not contain' }, { value: 'begins', label: 'begins with' }, { value: 'ends', label: 'ends with' }] },
          { name: 'text', label: 'This', value: t?.text ?? '' },
          ...lookFields(t?.look),
        ];
        build = (g) => ({ kind: 'text', op: g.op as 'contains', text: g.text, look: lookOf(g) });
        break;
      }
      case 'top': {
        const t = r?.kind === 'top' ? r : null;
        fields = [
          { name: 'which', label: 'Show', value: t?.bottom ? 'bottom' : 'top', options: [{ value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }] },
          { name: 'n', label: 'How many', type: 'number', value: String(t?.n ?? 10) },
          { name: 'percent', label: 'As a percentage of the cells', type: 'checkbox', value: String(!!t?.percent) },
          ...lookFields(t?.look),
        ];
        build = (g) => ({ kind: 'top', n: Math.max(1, Number(g.n) || 10), ...(g.percent === 'true' ? { percent: true } : {}), ...(g.which === 'bottom' ? { bottom: true } : {}), look: lookOf(g) });
        break;
      }
      case 'average': {
        const a = r?.kind === 'average' ? r : null;
        fields = [{ name: 'which', label: 'Values', value: `${a?.below ? 'below' : 'above'}${a?.stdDev ? ` ${a.stdDev}` : a?.equal ? ' equal' : ''}`, options: [
          { value: 'above', label: 'Above average' }, { value: 'below', label: 'Below average' }, { value: 'above equal', label: 'Equal to or above average' }, { value: 'below equal', label: 'Equal to or below average' },
          ...[...new Set([1, 2, 3, ...(a?.stdDev ? [a.stdDev] : [])])].flatMap((n) => ['above', 'below'].map((side) => ({ value: `${side} ${n}`, label: `${n} standard deviation${n === 1 ? '' : 's'} ${side} average` }))),
        ] }, ...lookFields(a?.look)];
        build = (g) => {
          const [side, more] = g.which.split(' ');
          return { kind: 'average', ...(side === 'below' ? { below: true } : {}), ...(more === 'equal' ? { equal: true } : more ? { stdDev: Number(more), ...(a?.equal && a.stdDev === Number(more) ? { equal: true } : {}) } : {}), look: lookOf(g) };
        };
        break;
      }
      case 'duplicates': {
        const d = r?.kind === 'duplicates' ? r : null;
        fields = [{ name: 'which', label: 'Values', value: d?.unique ? 'unique' : 'dup', options: [{ value: 'dup', label: 'Duplicate' }, { value: 'unique', label: 'Unique' }] }, ...lookFields(d?.look)];
        build = (g) => ({ kind: 'duplicates', ...(g.which === 'unique' ? { unique: true } : {}), look: lookOf(g) });
        break;
      }
      case 'blank': {
        const b = r?.kind === 'blank' ? r : null;
        fields = [{ name: 'which', label: 'Cells', value: b?.not ? 'filled' : 'blank', options: [{ value: 'blank', label: 'Empty' }, { value: 'filled', label: 'Not blank' }] }, ...lookFields(b?.look)];
        build = (g) => ({ kind: 'blank', ...(g.which === 'filled' ? { not: true } : {}), look: lookOf(g) });
        break;
      }
      default: {
        const f = r?.kind === 'formula' ? r : null;
        const home = ruleHome(existing?.ranges ?? targets), first = cellName(home.row, home.col);
        fields = [{ name: 'formula', label: `Formula for ${first}`, value: f?.formula ?? `=${first}>0`, placeholder: '=B2>0.5' }, ...lookFields(f?.look)];
        build = (g, on) => {
          const typed = g.formula.startsWith('=') ? g.formula : '=' + g.formula, now = ruleHome(on);
          // (the rule put on other cells, its formula left as it was: each cell goes on reading what it did)
          const same = !!existing && !!f && g.formula === f.formula;
          return { kind: 'formula', formula: same ? nameFormulaAt(typed, now.row - home.row, now.col - home.col) : typed, look: lookOf(g) };
        };
      }
    }
    // (a formula left as it was may name what the workbook hasn't got, on other cells too)
    const problem = (rule: CfRule, g: Record<string, string>) => this.problem(rule, g.formula !== undefined && r?.kind === 'formula' && g.formula === r.formula && existing ? rule : existing?.rule, sheet);
    const got = await ask(existing ? 'Change Formatting Rule' : 'New Formatting Rule', [...fields, rangeField, stopField], {
      note: kind === 'formula' ? existing ? 'The formula is written for the top-left cell of all the cells in Applies to, and moves to each other cell the way a copied formula does. Change only Applies to, and it is kept right for the new cells.' : 'Write the formula for the top-left cell of all the cells in Applies to; it moves to each other cell the way a copied formula does.' : 'The cells show the rule as you set it.',
      onInput: (g) => {
        const on = parseRanges(g.range);
        let rule: CfRule | null = null;
        try { rule = on && build(g, on); } catch { rule = null; }
        this.tryOut(rule && problem(rule, g) ? null : rule, on, existing?.id, sheet);
      },
      check: (g) => { const on = parseRanges(g.range); return on ? problem(build(g, on), g) : NOT_A_RANGE; },
    });
    this.tryOut(null);
    if (!got) return;
    const ranges = parseRanges(got.range);
    if (!ranges) { this.host.flash(NOT_A_RANGE); return; }
    const rule = build(got, ranges);
    const stop = got.stop === 'true';
    this.host.edit(existing ? 'Change Rule' : 'New Rule', (s) => {
      if (existing) s.setCondFormats(s.condFormats.map((cf) => (cf.id === existing.id ? { ...cf, rule, ranges, stop: stop || undefined } : cf)));
      else s.setCondFormats([newCondFormat(ranges, rule, stop), ...s.condFormats]);
    }, place);
  }

  // ---------------------------------------------------------------- Manage Rules

  manage(): void {
    const home = this.host.view.sheet;
    // (after a rule's own window: on the sheet the list was for, not on another that came up meanwhile)
    const again = () => { if (home && this.host.view.sheet === home) this.manage(); };
    const d = document.createElement('dialog');
    d.className = 'ask cf-manage';
    const h = document.createElement('h2');
    h.textContent = 'Conditional Formatting Rules';
    addInfo(h, 'Rules higher in the list take precedence.');
    const show = document.createElement('select');
    show.add(new Option('Rules for the selected cells', 'sel'));
    show.add(new Option('Every rule on this sheet', 'all'));
    show.value = rulesAt(this.sheet.condFormats, this.host.view.sel.active.r, this.host.view.sel.active.c).length ? 'sel' : 'all';
    const list = document.createElement('div');
    list.className = 'cf-list';
    const buttons = document.createElement('p');
    buttons.className = 'ask-buttons';
    const btn = (label: string, fn: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', fn);
      return b;
    };
    let picked: number | null = null;
    /** Whether the sheet the list is for is still the one showing; the window closes, and says why, when it isn't. */
    const showing = (): boolean => {
      const why = home && whyAway(this.host, home);
      if (!why) return true;
      this.host.flash(`Manage Rules was closed: ${why}.`, 6000);
      if (d.isConnected) d.close();
      return false;
    };
    const rules = () => {
      const all = this.sheet.condFormats;
      const areas = this.host.view.areas();
      return show.value === 'all' ? all : all.filter((cf) => cf.ranges.some((r) => areas.some((R) => rangesOverlap(r, R))));
    };
    const render = () => {
      if (!showing()) return;
      list.replaceChildren();
      const rs = rules();
      const selectedIndex = rs.findIndex((cf) => cf.id === picked);
      if (selectedIndex < 0) picked = null;
      editButton.disabled = deleteButton.disabled = selectedIndex < 0;
      upButton.disabled = selectedIndex <= 0;
      downButton.disabled = selectedIndex < 0 || selectedIndex === rs.length - 1;
      editButton.title = deleteButton.title = selectedIndex < 0 ? 'Select a rule first.' : '';
      upButton.title = selectedIndex < 0 ? 'Select a rule first.' : selectedIndex === 0 ? 'This rule is already first.' : '';
      downButton.title = selectedIndex < 0 ? 'Select a rule first.' : selectedIndex === rs.length - 1 ? 'This rule is already last.' : '';
      if (!rs.length) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'No rules here yet.'; list.append(p); }
      for (const cf of rs) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'cf-row' + (cf.id === picked ? ' picked' : '');
        const sw = document.createElement('span');
        sw.className = 'cf-swatch';
        paintSwatch(sw, cf.rule);
        const what = document.createElement('span');
        what.textContent = describeRule(cf.rule) + (cf.stop ? ' (stop)' : '');
        const where = document.createElement('span');
        where.className = 'muted';
        where.textContent = rangesText(cf.ranges);
        row.append(sw, what, where);
        row.addEventListener('click', () => { picked = cf.id; render(); });
        row.addEventListener('dblclick', () => void change());
        list.append(row);
      }
    };
    const move = (step: number) => {
      if (picked === null || !showing()) return;
      // next to the rule shown above (below) it, whatever rules for other cells lie between them in the sheet's list
      const shown = rules();
      const k = shown.findIndex((x) => x.id === picked);
      const beside = shown[k + step];
      if (k < 0 || !beside) return;
      const all = this.sheet.condFormats.filter((x) => x.id !== picked);
      const j = all.findIndex((x) => x.id === beside.id);
      all.splice(step < 0 ? j : j + 1, 0, this.sheet.condFormats.find((x) => x.id === picked)!);
      this.host.edit('Reorder Rules', (s) => s.setCondFormats(all));
      render();
    };
    const change = async () => {
      if (!showing()) return;
      const cf = this.sheet.condFormats.find((x) => x.id === picked);
      if (!cf) return;
      d.close();
      await this.ruleDialog(cf.rule, cf);
      again();
    };
    const remove = () => {
      if (picked === null || !showing()) return;
      const id = picked;
      this.host.edit('Delete Rule', (s) => s.setCondFormats(s.condFormats.filter((x) => x.id !== id)));
      picked = null;
      render();
    };
    show.addEventListener('change', render);
    const spacer = document.createElement('span');
    spacer.style.flex = '1';
    const editButton = btn('Edit Rule…', () => void change());
    const deleteButton = btn('Delete', remove);
    const upButton = btn('▲', () => move(-1));
    const downButton = btn('▼', () => move(1));
    buttons.append(
      btn('New Rule…', () => { if (!showing()) return; d.close(); void this.ruleDialog(null).then(again); }),
      editButton,
      deleteButton,
      upButton,
      downButton,
      spacer,
      btn('Close', () => d.close()),
    );
    d.append(h, show, list, buttons);
    d.addEventListener('close', () => { d.remove(); this.host.view.focus(); });
    document.body.append(d);
    render();
    d.showModal();
  }

  // ---------------------------------------------------------------- Format as Table

  /** The gallery of table looks. */
  tableMenu(x: number, y: number, onPick?: (style: string) => void): void {
    dismissPopupMenu();
    const m = document.createElement('div');
    // (taken away with its listeners, so the next Esc or click goes on to what is there)
    let off = () => { /* (nothing listens yet) */ };
    const pick = (style: string) => { off(); m.remove(); (onPick ?? ((n) => this.formatAsTable(n)))(style); };
    m.className = 'menu popup-menu table-gallery';
    m.setAttribute('role', 'menu');
    for (const group of ['Light', 'Medium', 'Dark']) {
      const h = document.createElement('div');
      h.className = 'tg-head';
      h.textContent = group;
      m.append(h);
      const grid = document.createElement('div');
      grid.className = 'tg-grid';
      for (const st of TABLE_STYLES.filter((s) => s.group === group)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.title = `${st.label} (${st.name.replace('TableStyle', '')})`;
        b.append(tablePreview(st.name));
        b.addEventListener('click', () => pick(st.name));
        grid.append(b);
      }
      m.append(grid);
    }
    const none = document.createElement('button');
    none.type = 'button';
    none.className = 'tg-none';
    none.textContent = 'No style (plain table)';
    none.addEventListener('click', () => pick('none'));
    m.append(none);
    document.body.append(m);
    const r = m.getBoundingClientRect();
    m.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
    m.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
    // (Esc closes the gallery only: it doesn't go on to the cells, where it would also clear the
    // copied cells' moving border or let go of a picked chart)
    off = closeOutside(m);
  }

  /** Format the selection (or the table around the cell) as a table; a cell already in one changes its look. */
  async formatAsTable(style: string): Promise<void> {
    const v = this.host.view;
    const s = this.sheet, on = v.place();
    const { r, c } = v.sel.active;
    const already = s.tableAt(r, c);
    if (already) { this.setTable(already, { style }, 'Table Style'); return; }
    const R = pickedCells(s, v.sel.range);
    // (a selection running past the cells in use, everything selected say, as far as its last
    // filled cell, as Excel shrinks one to the used range; nothing on a blank sheet, to type in)
    const region = R.r1 !== R.r2 || R.c1 !== R.c2 ? s.chartableIn(R) : s.currentRegion(r, c);
    const got = await ask('Format as Table', [
      { name: 'range', label: 'Cells', value: region ? rangeName(region) : '' },
      { name: 'header', label: 'My table has headers', type: 'checkbox', value: 'true' },
    ]);
    if (!got) return;
    const typed = typedRange(got.range);
    // (whole rows: as far as the columns in use, not a header in all 16,384; Excel's tables take them all)
    const wide = typed && typed.c1 === 0 && typed.c2 === MAX_COLS - 1, range = wide ? { ...typed, c2: Math.max(0, s.clipToValues(typed)?.c2 ?? 0) } : typed;
    if (!range) { this.host.flash('The cells don\'t read as a range (like A1:D20).'); return; }
    if (s.tables.some((t) => rangesOverlap(t.range, range))) { this.host.flash('Those cells overlap a table already.'); return; }
    const header = got.header === 'true';
    // (table names are the workbook's, not a sheet's: Table1 on one sheet makes the next one Table2)
    const t0 = newTable(header ? range : { ...range, r1: range.r1 - 1 < 0 ? range.r1 : range.r1 }, s.wb.sheets.flatMap((x) => x.tables), style, header);
    // (and not a name a defined name has)
    const taken = new Set(tableNames(s.wb).map((n) => n.toLowerCase()));
    let k = Number(t0.name.slice(5));
    while (taken.has(`table${k}`)) k++;
    const t = { ...t0, name: `Table${k}` };
    // (a header row goes in above as a whole sheet row: not when it would part cells beside the table, or push cells off the sheet)
    if (!header && besideTable(s, range.r1, range.c1, range.c2, true)) {
      this.host.flash('The header row has no room: the rows would move down, and the cells beside the table with them. Include an empty row above the data in the cells and select My table has headers, or move the cells beside it first.', 8000);
      return;
    }
    if (!header && (range.r2 + 1 >= MAX_ROWS || s.insertLosesData('row', range.r1, 1))) { this.host.flash(SHIFT_OFF_SHEET, 8000); return; }
    const merged = s.merges.some((m) => rangesOverlap(m, range));
    if (this.host.edit('Format as Table', (sh) => {
      let tr = range;
      if (!header) {
        // a header row goes in above, named as Excel names them
        sh.insertRows(range.r1, 1);
        tr = { ...range, r2: range.r2 + 1 };
        const names = tableColumnNames(Array(range.c2 - range.c1 + 1).fill(''));
        names.forEach((n, i) => sh.setInput(range.r1, range.c1 + i, n));
      } else {
        // every header filled in and different, as Excel needs
        const heads: string[] = [];
        for (let col = tr.c1; col <= tr.c2; col++) heads.push(sh.shownText(tr.r1, col));
        tableColumnNames(heads).forEach((n, i) => { if (n !== heads[i]) sh.setInput(tr.r1, tr.c1 + i, headerInput(n)); });
      }
      // (Excel allows no merged cells in a table)
      sh.unmerge(tr);
      sh.setTables([...sh.tables, { ...t, range: tr, header: true }]);
      if (!sh.filter) sh.setFilter({ range: tr, conditions: {} });
    }, on) === false) return;
    this.host.flash(`Formatted as a table. Its settings are on the Table Design tab.${merged ? ' The merged cells in it were unmerged.' : ''}`);
  }

  setTable(t: TableDef, patch: Partial<TableDef>, label: string): void {
    this.host.edit(label, (s) => s.setTables(s.tables.map((x) => (x.id === t.id ? { ...x, ...patch } : x))));
  }

  /**
   * The tables whose totals row was put in as a whole sheet row since the workbook was opened, each with where the formatting
   * beside it was then: while it is still there, taking the row out puts everything back (also after Undo of taking it out).
   */
  private rowPutIn = new WeakMap<Sheet, Map<number, string>>();

  /**
   * Header Row turned on for a table whose header row was deleted: a row over its first record with
   * the names the table kept for its columns. It goes in the row above when that is free, else a row
   * is made for it, unless cells beside the table would move too (a message says so).
   */
  addHeaderRow(t: TableDef): void {
    const s = this.host.view.sheet, was = s?.tables.find((x) => x.id === t.id);
    if (!s || !was || was.header) return;
    const R = was.range, above = R.r1 - 1;
    const free = above >= 0 && !holdsAnything(s, { r1: above, c1: R.c1, r2: above, c2: R.c2 }, t.id, true);
    if (!free && besideTable(s, R.r1, R.c1, R.c2)) {
      this.host.flash('The header row has no room: the row above the table is in use, and cells beside the table would move too. Clear that row or move the cells beside the table first.', 6000);
      return;
    }
    if (!free && s.insertLosesData('row', R.r1, 1)) { this.host.flash(SHIFT_OFF_SHEET, 8000); return; }
    // (a filter from its first record on, over the same columns: its buttons go up to the new header row, its conditions kept)
    const F = s.filter?.range, own = !!F && F.r1 === R.r1 && F.c1 === R.c1 && F.c2 === R.c2;
    this.host.edit('Header Row', (sh) => {
      const row = free ? above : R.r1;
      if (!free) sh.insertRows(row, 1);
      const range = { ...R, r1: row, r2: free ? R.r2 : R.r2 + 1 };
      const names = tableColumnNames(Array.from({ length: R.c2 - R.c1 + 1 }, (_, i) => was.columns?.[i]?.name ?? ''));
      names.forEach((n, i) => sh.setInput(row, R.c1 + i, headerInput(n)));
      sh.setTables(sh.tables.map((x) => (x.id === t.id ? { ...x, header: true, range } : x)));
      // (the rows moved down, or a formula reading the new header, first: the conditions are tried on the values as they are now)
      if (own && sh.filter) this.host.view.wb?.recalc();
      if (own && sh.filter) sh.setFilter({ ...sh.filter, range: { ...sh.filter.range, r1: row } });
      else if (!sh.filter && !was.noFilter) sh.setFilter({ range, conditions: {} });
    });
  }

  /**
   * Header Row turned off, as in Excel: the header row's cells are cleared (nothing moves), and the table begins at its first record. It keeps
   * its columns' names, for formulas that use them and for Header Row turned on again, and has no filter buttons meanwhile.
   */
  removeHeaderRow(t: TableDef): void {
    const s = this.host.view.sheet, was = s?.tables.find((x) => x.id === t.id);
    if (!s || !was?.header) return;
    const R = was.range;
    if (R.r2 - R.r1 < (was.totals ? 2 : 1)) { this.host.flash('A table without a header row needs at least one row of data.'); return; }
    const names = tableColumnNames(Array.from({ length: R.c2 - R.c1 + 1 }, (_, i) => s.shownText(R.r1, R.c1 + i)));
    this.host.edit('Header Row', (sh) => {
      const F = sh.filter?.range;
      if (F && F.r1 === R.r1 && rangesOverlap(F, R)) sh.setFilter(null);
      sh.clear({ r1: R.r1, c1: R.c1, r2: R.r1, c2: R.c2 }, 'contents');
      const calc = (n: string) => was.columns?.find((x) => x.name.toLowerCase() === n.toLowerCase());
      sh.setTables(sh.tables.map((x) => (x.id === t.id ? { ...x, header: false, columns: names.map((name) => ({ ...calc(name), name })), range: { ...R, r1: R.r1 + 1 } } : x)));
    });
  }

  /**
   * Turn the totals row on or off: a row under the table with a sum for each column of numbers.
   * When the row under the table is free, the totals go there and nothing moves. Otherwise a
   * whole row is made (and taken out again when cells sit right under the totals) so merges,
   * tables, rules and formulas follow; that moves what is beside the table too, so when cells sit
   * beside it, turning on changes nothing (a message says why) and turning off only clears the row.
   */
  toggleTotals(t: TableDef): void {
    const moved = (s: Sheet) => { let of = this.rowPutIn.get(s); if (!of) this.rowPutIn.set(s, (of = new Map())); return of; };
    const s = this.host.view.sheet;
    if (!s) return;
    const cur0 = s.tables.find((x) => x.id === t.id);
    if (!cur0) return;
    const R0 = cur0.range;
    const on = !cur0.totals;
    let mode: 'place' | 'shift' | 'clear' | 'delete' | 'gap';
    if (on) {
      const row = R0.r2 + 1;
      if (row >= MAX_ROWS) { this.host.flash('There is no room under the table for a totals row.'); return; }
      const free = { r1: row, c1: R0.c1, r2: row, c2: R0.c2 };
      // (an array spilled down through that row: a row put in would only move its lower cells, and the totals would break it)
      const through = [...s.spills.values()].some((x) => x.r1 < row && rangesOverlap(x, free));
      if (!holdsAnything(s, free, t.id)) mode = 'place';
      else if (!through && !besideTable(s, row, R0.c1, R0.c2)) mode = 'shift';
      else {
        this.host.flash('The totals row has no room: the row under the table is in use, and cells beside the table would move too. Clear that row or move the cells under the table first.', 6000);
        return;
      }
    } else {
      const row = R0.r2;
      // (a note counts here: deleting the row would take a note beside the table with it)
      if (!holdsAnything(s, { r1: row + 1, c1: R0.c1, r2: row + 1, c2: R0.c2 }, t.id, true)) mode = 'clear';
      // (nor formatting, rules and sparklines, which would shift up from their cells, unless turning the row on moved them down)
      else if (!besideTable(s, row, R0.c1, R0.c2, true) && (!looksBeside(s, row, R0.c1, R0.c2) || moved(s).get(t.id) === looksBeside(s, row, R0.c1, R0.c2))) mode = 'delete';
      else mode = 'gap';
    }
    if (on && mode === 'shift' && s.insertLosesData('row', R0.r2 + 1, 1)) { this.host.flash(SHIFT_OFF_SHEET, 8000); return; }
    if (this.host.edit(on ? 'Totals Row' : 'No Totals Row', (sh) => {
      const x0 = sh.tables.find((x) => x.id === t.id)!, R = x0.range;
      if (on) {
        const row = R.r2 + 1;
        if (mode === 'shift') sh.insertRows(row, 1);
        sh.setInput(row, R.c1, 'Total');
        for (let col = R.c1 + 1; col <= R.c2; col++) {
          let numbers = false;
          // (a table read with its Header Row off starts with a record)
          const top = R.r1 + (x0.header ? 1 : 0);
          for (let rr = top; rr <= R.r2 && !numbers; rr++) numbers = typeof sh.values.get(keyOf(rr, col)) === 'number';
          if (numbers) sh.setInput(row, col, `=SUBTOTAL(109,${rangeName({ r1: top, c1: col, r2: R.r2, c2: col })})`);
        }
        sh.setTables(sh.tables.map((x) => (x.id === t.id ? { ...x, totals: true, range: { ...R, r2: row } } : x)));
      } else {
        const row = R.r2;
        sh.setTables(sh.tables.map((x) => (x.id === t.id ? { ...x, totals: false, range: { ...R, r2: row - 1 } } : x)));
        sh.clear({ r1: row, c1: R.c1, r2: row, c2: R.c2 }, 'all', true);
        if (mode === 'delete') sh.deleteRows(row, 1);
      }
    }) === false) return;
    if (mode === 'shift') moved(s).set(t.id, looksBeside(s, R0.r2 + 1, R0.c1, R0.c2));
    else if (on) moved(s).delete(t.id);
    if (mode === 'gap') this.host.flash('The totals row is cleared. The cells below it were not shifted up because adjacent cells contain data or formatting.', 6000);
  }

  /** Make the table plain cells again, keeping its look as ordinary formatting (Excel's Convert to Range). */
  convertToRange(t: TableDef): void {
    const R = t.range;
    // (a table of whole columns: millions of empty cells would each be given formatting of their own. Its first rows keep it, and below them each cell in use)
    const cols = R.c2 - R.c1 + 1;
    const last = (R.r2 - R.r1 + 1) * cols <= MOST_CELLS_STYLED ? R.r2 : Math.min(R.r2, R.r1 + Math.max(1, Math.floor(MOST_CELLS_STYLED / 5 / cols)) - 1);
    const done = this.host.edit('Convert to Range', (s) => {
      const keep = (row: number, col: number) => {
        const look = s.tableLookAt(t, row, col);
        if (!look) return;
        // (its column's, row's or block's formatting shows over the table's look too, shownStyleAt)
        const own = s.styleAt(row, col);
        s.patchStyle({ r1: row, c1: col, r2: row, c2: col }, {
          fill: own?.fill ?? look.fill, color: own?.color ?? look.color, bold: own?.bold ?? look.bold,
          borders: { ...look.borders, ...own?.borders },
        });
      };
      for (let row = R.r1; row <= last; row++) for (let col = R.c1; col <= R.c2; col++) keep(row, col);
      if (last < R.r2) for (const k of [...s.cells.keys()]) if (rowOf(k) > last && inRange(R, rowOf(k), colOf(k))) keep(rowOf(k), colOf(k));
      s.setTables(s.tables.filter((x) => x.id !== t.id));
    });
    if (last < R.r2 && done !== false) this.host.flash(`Below row ${last + 1}, only cells in use keep the table's formatting.`, 6000);
  }
}
/** The most cells, empty ones included, Convert to Range gives formatting of their own: a larger table's first fifth of that many. */
const MOST_CELLS_STYLED = 500_000;

/** Whether a cell holds something of its own: an entry, a drawn structure, a link, a compound card or an array formula. */
const holdsContent = (c: Cell): boolean => cellHoldsContent(c);

/** Whether the cells of a range hold anything: an entry, a drawing, a calculated value (a property column's, a spilled array's), a merged block or another table (and, with `notes`, a note). */
export function holdsAnything(s: Sheet, r: Range, ownTable: number, notes = false): boolean {
  if (s.merges.some((m) => rangesOverlap(m, r))) return true;
  // (a What-If data table's results have nothing typed in their cells)
  if (s.dataTables.some((x) => rangesOverlap(x.ref, r))) return true;
  if (s.tables.some((x) => x.id !== ownTable && rangesOverlap(x.range, r))) return true;
  for (const [k, c] of s.cells) if (holdsContent(c) && inRange(r, rowOf(k), colOf(k))) return true;
  // (the table's own property columns aside: they go on down beside whatever else is on the sheet)
  const own = s.tables.find((x) => x.id === ownTable)?.range;
  const ownColumn = (k: number) => {
    const def = own && colOf(k) >= own.c1 && colOf(k) <= own.c2 && !s.spillOwner.has(k) ? s.colDefs.get(colOf(k)) : undefined;
    return !!def && !!own && def.firstRow <= own.r2;
  };
  for (const k of s.values.keys()) if (inRange(r, rowOf(k), colOf(k)) && calculatedAt(s, k) && !ownColumn(k)) return true;
  if (notes) for (const k of s.notes.keys()) if (inRange(r, rowOf(k), colOf(k))) return true;
  return false;
}

/** Whether anything sits beside the columns c1 to c2 from a row down: an entry, a calculated value, or a merged block reaching out of them (and, with `notes`, a note). */
function besideTable(s: Sheet, from: number, c1: number, c2: number, notes = false): boolean {
  if (s.merges.some((m) => m.r2 >= from && (m.c1 < c1 || m.c2 > c2))) return true;
  if (s.dataTables.some(({ ref }) => ref.r2 >= from && (ref.c1 < c1 || ref.c2 > c2))) return true;
  for (const [k, c] of s.cells) {
    if (rowOf(k) >= from && (colOf(k) < c1 || colOf(k) > c2) && holdsContent(c)) return true;
  }
  for (const k of s.values.keys()) if (rowOf(k) >= from && (colOf(k) < c1 || colOf(k) > c2) && calculatedAt(s, k)) return true;
  if (notes) {
    for (const k of s.notes.keys()) {
      if (rowOf(k) >= from && (colOf(k) < c1 || colOf(k) > c2)) return true;
    }
  }
  return false;
}

/**
 * Where cells beside the columns c1 to c2 from a row down (or whole rows there) have a format, a data validation or conditional
 * formatting rule, or a sparkline of their own, which taking a row out would shift: '' for nowhere, else the looks, rules and places, counted
 * from that row and column. (A block that reaches the sheet's last row covers whole columns: it stays over its cells.)
 */
function looksBeside(s: Sheet, from: number, c1: number, c2: number): string {
  const out = (c: number) => c < c1 || c > c2;
  const beside = (r: Range) => r.r2 >= from && r.r2 < MAX_ROWS - 1 && (out(r.c1) || out(r.c2));
  const at: string[] = [];
  // (blocks of one rule or one look as the cells they cover, so one cut into pieces, or reaching up beside a table that grew,
  // is still the same, and another put inside it isn't)
  const block = (kind: string, blocks: Range[]) => {
    const parts = blocks.filter(beside).flatMap((r) => rangeMinus({ ...r, r1: Math.max(r.r1, from) }, { r1: 0, c1, r2: MAX_ROWS - 1, c2 }));
    for (const r of joined(parts)) at.push(`${kind}${r.r1 - from},${r.c1 - c1},${r.r2 - from},${r.c2 - c1}`);
  };
  // (a look as text: cells often share one)
  const texts = new Map<CellStyle, string>();
  const textOf = (st: CellStyle): string => { let x = texts.get(st); if (x === undefined) texts.set(st, (x = JSON.stringify(st))); return x; };
  for (const [k, c] of s.cells) if (c.style && rowOf(k) >= from && out(colOf(k))) at.push(`c${rowOf(k) - from},${colOf(k) - c1}${textOf(c.style)}`);
  for (const [r, st] of s.rowStyles) if (r >= from) at.push(`r${r - from}${textOf(st)}`);
  const looks = new Map<string, Range[]>();
  for (const x of s.rangeStyles) { const key = textOf(x.style), had = looks.get(key); if (had) had.push(x.range); else looks.set(key, [x.range]); }
  for (const [key, blocks] of looks) block(`s${key}`, blocks);
  for (const v of s.validations) block(`v${v.id}:`, v.ranges);
  for (const f of s.condFormats) block(`f${f.id}:`, f.ranges);
  for (const g of s.sparklines) for (const it of g.items) if (it.row >= from && out(it.col)) at.push(`l${it.row - from},${it.col - c1}`);
  return at.sort().join(' ');
}

/** The cells some blocks cover, as the fewest full-width bands of columns, the same however the blocks were cut (too many to compare that way: as they are). */
function joined(blocks: Range[]): Range[] {
  if (blocks.length > 500) return blocks;
  const rows = [...new Set(blocks.flatMap((r) => [r.r1, r.r2 + 1]))].sort((a, b) => a - b);
  const out: Range[] = [];
  let open: Range[] = [];
  for (let i = 0; i + 1 < rows.length; i++) {
    const here: [number, number][] = [];
    for (const r of blocks.filter((x) => x.r1 <= rows[i] && x.r2 >= rows[i]).sort((a, b) => a.c1 - b.c1)) {
      const last = here[here.length - 1];
      if (last && r.c1 <= last[1] + 1) last[1] = Math.max(last[1], r.c2);
      else here.push([r.c1, r.c2]);
    }
    if (open.length && open.length === here.length && open.every((r, j) => r.c1 === here[j][0] && r.c2 === here[j][1])) { for (const r of open) r.r2 = rows[i + 1] - 1; continue; }
    open = here.map(([a, b]) => ({ r1: rows[i], c1: a, r2: rows[i + 1] - 1, c2: b }));
    for (const r of open) out.push(r);
  }
  return out;
}

/** The parts of range a outside range b. */
export { rangeMinus as subtract } from '../sheet/refs';

/** A small picture of a rule, for the rules list. */
function paintSwatch(el: HTMLElement, rule: CfRule): void {
  if (rule.kind === 'scale') el.style.background = `linear-gradient(90deg, ${rule.stops.map((s) => safeColor(s.color) ?? 'transparent').join(', ')})`;
  else if (rule.kind === 'bar') {
    const c = safeColor(rule.color) ?? '#638ec6';
    el.style.background = rule.gradient === false ? c : `linear-gradient(90deg, ${c}, #ffffff)`;
  } else if (rule.kind === 'icons') { el.textContent = rule.set === 'arrows' ? '↑' : rule.set === 'lights' ? '●' : rule.set === 'marks' ? '✓' : rule.set === 'flags' ? '⚑' : '★'; }
  else {
    el.style.background = safeColor(rule.look.fill) ?? 'transparent';
    el.style.color = safeColor(rule.look.color) ?? 'inherit';
    el.style.fontWeight = rule.look.bold ? '700' : '400';
    el.style.fontStyle = rule.look.italic ? 'italic' : 'normal';
    el.style.textDecoration = rule.look.underline ? 'underline' : 'none';
    el.textContent = 'Ab';
  }
}

/** A small picture of a table look: five rows of four cells. */
export function tablePreview(style: string): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  const W = 56, H = 40, dpr = window.devicePixelRatio || 1;
  cv.width = W * dpr; cv.height = H * dpr;
  cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  const g = cv.getContext('2d')!;
  g.scale(dpr, dpr);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);
  const t: TableDef = { id: 0, name: '', range: { r1: 0, c1: 0, r2: 4, c2: 3 }, style, header: true, bandRows: true };
  const cw = (W - 4) / 4, rh = (H - 4) / 5;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 4; c++) {
      const look = tableCellLook(t, r, c);
      const x = 2 + c * cw, y = 2 + r * rh;
      if (look?.fill) { g.fillStyle = look.fill; g.fillRect(x, y, cw, rh); }
      g.fillStyle = look?.color ?? (tableStyleInfo(style) ? '#404040' : '#808080');
      g.fillRect(x + 2, y + rh / 2 - 0.5, cw - 5, look?.bold ? 1.6 : 1);
      g.strokeStyle = look?.borders?.bottom?.color ?? 'transparent';
      g.lineWidth = 1;
      if (look?.borders?.bottom) { g.beginPath(); g.moveTo(x, y + rh - 0.5); g.lineTo(x + cw, y + rh - 0.5); g.stroke(); }
      if (look?.borders?.top) { g.strokeStyle = look.borders.top.color ?? '#000'; g.beginPath(); g.moveTo(x, y + 0.5); g.lineTo(x + cw, y + 0.5); g.stroke(); }
      if (look?.borders?.left) { g.strokeStyle = look.borders.left.color ?? '#000'; g.beginPath(); g.moveTo(x + 0.5, y); g.lineTo(x + 0.5, y + rh); g.stroke(); }
      if (look?.borders?.right) { g.strokeStyle = look.borders.right.color ?? '#000'; g.beginPath(); g.moveTo(x + cw - 0.5, y); g.lineTo(x + cw - 0.5, y + rh); g.stroke(); }
    }
  }
  return cv;
}

export { DEFAULT_TABLE_STYLE };

type MenuItem = [string, () => void, boolean?, string?];

const barRule = (color: string, gradient: boolean): CfRule => ({ kind: 'bar', color, gradient });

/** Four cells with data bars of different lengths. */
function barPic(color: string, shaded: boolean): string {
  const id = `g${color.slice(1)}`;
  const fill = shaded ? `url(#${id})` : color;
  return `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${shaded ? `<defs><linearGradient id="${id}"><stop offset="0" stop-color="${color}"/><stop offset="1" stop-color="#fff"/></linearGradient></defs>` : ''}` +
    [16, 7, 12, 4].map((w, i) => `<rect x="2" y="${2 + i * 4.25}" width="${w}" height="3.25" fill="${fill}" stroke="${color}" stroke-width=".5"/>`).join('') + '</svg>';
}

/** A column of cells shading from one end of the scale to the other. */
function scalePic(colors: string[]): string {
  const n = 4;
  const at = (t: number) => {
    const seg = t * (colors.length - 1), i = Math.min(colors.length - 2, Math.floor(seg));
    return mixColour(colors[i], colors[i + 1], seg - i);
  };
  let o = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < 2; c++) o += `<rect x="${2 + c * 8.25}" y="${2 + r * 4.25}" width="7.75" height="3.75" fill="${at((r * 2 + c) / (n * 2 - 1))}"/>`;
  return `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${o}</svg>`;
}

/** The set's three icons, best to worst. */
function iconSetPic(set: IconSetName): string {
  const col = ['#3a9b4a', '#f2b81b', '#e0453a'];
  const one = (lv: number, x: number) => {
    const c = col[lv];
    if (set === 'arrows') return `<path d="${['M0 -3L3 0H1V3H-1V0H-3Z', 'M3 0L0 -3V-1H-3V1H0V3Z', 'M0 3L3 0H1V-3H-1V0H-3Z'][lv]}" transform="translate(${x + 3} 10)" fill="${c}"/>`;
    if (set === 'lights' || set === 'marks') return `<circle cx="${x + 3}" cy="10" r="2.75" fill="${c}"/>`;
    if (set === 'flags') return `<path d="M${x + 1} 13.5V6.5M${x + 1} 6.5l4.5 2-4.5 2z" stroke="#555" stroke-width=".6" fill="${c}"/>`;
    return `<path d="M${x + 3} 7l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z" fill="${lv === 2 ? 'none' : '#f2b81b'}" stroke="#c99200" stroke-width=".5"/>`;
  };
  return `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${one(0, 0)}${one(1, 7)}${one(2, 14)}</svg>`;
}
