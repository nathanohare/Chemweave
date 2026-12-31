// Word's Paragraph settings as rows of fields: alignment, the left, right and first-line indents,
// the space before and after, line spacing (a multiple, at least or exactly so many points), and
// the line and page breaks (start on a new page or column, keep with next, keep lines together).
// Document mode's side panel (doc-panel.ts) and the SI's Live Preview (Home ▸ Paragraph's corner
// box) both build them here, each with hooks for the paragraph they show and how a change is made.
// Every value can be typed in; lengths take inches, cm, mm or pt ("2.5 cm").

import type { Justify, ParaStyle } from '../model';
import { CM, INCH, MIN_TEXT } from '../document/document';
import { lengthUnit, unitLabel, type LengthUnit } from './length-unit';

/**
 * A length typed by the person, in points: "1", "1 in", '1"', "2.5 cm", "20 mm", "12 pt".
 * A bare number is in `unit`. Null when it isn't a length.
 */
export function parseLength(text: string, unit: 'in' | 'pt' | 'cm'): number | null {
  const m = /^\s*(-?(?:\d+[.,]?\d*|[.,]\d+))\s*(in|inch|inches|"|”|cm|mm|pt|points?)?\s*$/i.exec(text);
  if (!m) return null;
  // (a decimal comma too, "2,5 cm")
  const v = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(v)) return null;
  const u = (m[2] ?? unit).toLowerCase();
  if (u === 'cm') return v * CM;
  if (u === 'mm') return (v * CM) / 10;
  if (u.startsWith('p')) return v;
  return v * INCH;
}

/** The longest length a field takes: 22 inches, the largest page Word takes. */
export const MAX_LENGTH = 22 * INCH;

/** parseLength for a field: null too for a length past MAX_LENGTH either way, which no page has room for. */
export function fieldLength(text: string, unit: 'in' | 'pt' | 'cm'): number | null {
  const n = parseLength(text, unit);
  return n !== null && Math.abs(n) <= MAX_LENGTH + 0.01 ? n : null;
}

/**
 * Do a paragraph's new indents leave room for its text in a column (or cell) `width` wide? Ones that left
 * less before (from a file) can still be changed, as long as it doesn't get worse.
 */
export function indentsFit(width: number, was: Indents, now: Indents): boolean {
  const room = (p: Indents) => { const w = width - (p.indent ?? 0) - (p.indentRight ?? 0); return [w, w - (p.firstLine ?? 0)]; };
  const a = room(was), b = room(now);
  // (in a narrow table cell, half of it)
  const least = Math.min(MIN_TEXT, width / 2);
  return b.every((x, i) => x >= Math.min(least, a[i]) - 0.01);
}
type Indents = Pick<ParaStyle, 'indent' | 'indentRight' | 'firstLine'>;

/** A length in points shown in a unit, without needless decimals. */
export function showLength(pt: number, unit: 'in' | 'pt' | 'cm'): string {
  const v = unit === 'in' ? pt / INCH : unit === 'cm' ? pt / CM : pt;
  return String(Math.round(v * 100) / 100);
}

export const ALIGNS: [Justify, string][] = [['left', 'Left'], ['center', 'Center'], ['right', 'Right'], ['justify', 'Justified']];

type Field = HTMLInputElement | HTMLSelectElement;

/** A settings panel's fields, each by its key: labeled rows, check boxes, text fields that act on Enter or when left, lists and buttons. */
export class PanelFields {
  readonly fields = new Map<string, Field>();
  /** A field shown again although it is the one being typed in (a value it just refused). */
  private forced: Field | null = null;

  /** `focus`: back to the text (after a change, Enter or Escape). */
  constructor(private readonly focus: () => void) {}

  row(sec: HTMLElement, label: string, el: HTMLElement, title?: string): void {
    const l = document.createElement('label');
    l.className = 'style-row';
    const s = document.createElement('span');
    s.append(...unitLabel(label));
    l.append(s, el);
    if (title) l.title = title;
    sec.append(l);
  }

  check(sec: HTMLElement, key: string, label: string, on: (v: boolean) => void, title?: string): void {
    const l = document.createElement('label');
    l.className = 'style-row check';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.addEventListener('change', () => { on(box.checked); this.focus(); });
    l.append(box, document.createTextNode(label));
    if (title) l.title = title;
    this.fields.set(key, box);
    sec.append(l);
  }

  /** A text field that acts on Enter or when left; Escape goes back to the text. */
  input(key: string, on: (v: string) => void, opts: { list?: string; placeholder?: string } = {}): HTMLInputElement {
    const el = document.createElement('input');
    el.type = 'text';
    el.className = 'dp-input';
    el.spellcheck = false;
    if (opts.list) el.setAttribute('list', opts.list);
    if (opts.placeholder) el.placeholder = opts.placeholder;
    let before = '';
    el.addEventListener('focus', () => { before = el.value; });
    // (`before` after the change: a refused value may have put the field back)
    const apply = () => { if (el.value !== before) { on(el.value); before = el.value; } };
    el.addEventListener('change', apply);
    el.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); apply(); this.focus(); }
      if (e.key === 'Escape') { e.preventDefault(); el.value = before; this.focus(); }
    });
    this.fields.set(key, el);
    return el;
  }

  select(key: string, options: [string, string][], on: (v: string) => void): HTMLSelectElement {
    const el = document.createElement('select');
    for (const [v, label] of options) el.append(new Option(label, v));
    el.addEventListener('change', () => { on(el.value); this.focus(); });
    el.addEventListener('keydown', (e) => e.stopPropagation());
    this.fields.set(key, el);
    return el;
  }

  buttons(sec: HTMLElement, list: [string, string, () => void][]): HTMLElement {
    const box = document.createElement('div');
    box.className = 'style-buttons';
    for (const [label, title, on] of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => { on(); this.focus(); });
      box.append(b);
    }
    sec.append(box);
    return box;
  }

  /** Show a value in a field (not the one being typed in, unless it is being shown again). */
  put(key: string, v: string | boolean): void {
    const el = this.fields.get(key);
    if (!el || (el === document.activeElement && el !== this.forced)) return;
    if (el instanceof HTMLInputElement && el.type === 'checkbox') { el.checked = !!v; el.indeterminate = false; }
    else if (el.value !== String(v)) el.value = String(v);
  }

  /** Show that what is selected differs in a field: empty, or a box neither on nor off. */
  putMixed(key: string): void {
    this.put(key, '');
    const el = this.fields.get(key);
    if (el instanceof HTMLInputElement && el.type === 'checkbox') el.indeterminate = true;
  }

  /** Run `show` with the field `key` shown again even though it is the one being typed in. */
  reshow(key: string, show: () => void): void {
    this.forced = this.fields.get(key) ?? null;
    try { show(); } finally { this.forced = null; }
  }
}

export interface ParaRowsHooks {
  /** The paragraph's settings now (the first one selected), or null when there is none. */
  para(): ParaStyle | null;
  /** Every paragraph selected, as `para` gives one: a field they differ in is shown empty (left out: the first one's settings are shown). */
  all?(): ParaStyle[];
  /** Change the selected paragraphs: a value left undefined takes that setting off (`kind`: what Undo calls it). */
  apply(patch: Partial<ParaStyle>, kind: string): void;
  /** Whether these indents leave every selected paragraph room for its text (left out: not checked). */
  indentsOk?(patch: Partial<ParaStyle>): boolean;
}

export interface ParaRowsOptions {
  /** Start a new column (documents set in columns). */
  colBreak?: boolean;
  /** The id of the line spacings' list of choices (one per panel on the page). */
  linesId: string;
}

/** Word's Paragraph settings in `sec`; returns what shows the paragraph's settings again. */
export function buildParaRows(sec: HTMLElement, kit: PanelFields, hooks: ParaRowsHooks, opts: ParaRowsOptions): () => void {
  let applied = false;
  const paras = (patch: Partial<ParaStyle>, kind = 'para') => { applied = true; hooks.apply(patch, kind); };
  // a value the paragraph can't take (0 for At, "12px") is not kept in its field: the field shows
  // the paragraph's own value again
  // (a value taken in part, as -5 for Space before, which is 0, shows what was taken)
  let clamped = false;
  const atLeast0 = (n: number) => { if (n < 0) clamped = true; return Math.max(0, n); };
  const field = (key: string, on: (v: string) => void, o?: { list?: string }) => kit.input(key, (v) => {
    applied = clamped = false;
    on(v);
    if (!applied || clamped) kit.reshow(key, show);
  }, o);
  // (an indent that leaves the text no room is not taken)
  const indent = (patch: Partial<ParaStyle>) => {
    if (hooks.indentsOk?.(patch) ?? true) paras(patch, 'indent');
  };
  const heading = (text: string) => {
    const h = document.createElement('h4');
    h.className = 'para-subhead';
    h.textContent = text;
    sec.append(h);
  };
  kit.row(sec, 'Alignment', kit.select('p-align', ALIGNS, (v) => paras({ align: v === 'left' ? undefined : (v as Justify) }, 'align')));
  heading('Indentation');
  kit.row(sec, 'Left indent (in)', field('p-indent', (v) => { const n = fieldLength(v, lengthUnit()); if (n !== null) indent({ indent: n || undefined }); }), 'From the left margin; less than 0 goes into it');
  kit.row(sec, 'First line (in)', field('p-first', (v) => { const n = fieldLength(v, lengthUnit()); if (n !== null) indent({ firstLine: n || undefined }); }), 'The first line\'s indent from the rest; less than 0 hangs it out to the left');
  kit.row(sec, 'Right indent (in)', field('p-right', (v) => { const n = fieldLength(v, lengthUnit()); if (n !== null) indent({ indentRight: n || undefined }); }), 'From the right margin; less than 0 goes into it');
  heading('Paragraph Spacing');
  kit.row(sec, 'Space before (pt)', field('p-before', (v) => { const n = fieldLength(v, 'pt'); if (n !== null) paras({ spaceBefore: atLeast0(n) }, 'spacing'); }));
  kit.row(sec, 'Space after (pt)', field('p-after', (v) => { const n = fieldLength(v, 'pt'); if (n !== null) paras({ spaceAfter: atLeast0(n) }, 'spacing'); }));
  heading('Line Spacing');
  kit.row(sec, 'Line spacing', kit.select('p-rule', [['multiple', 'Multiple'], ['atLeast', 'At least'], ['exact', 'Exactly']], (v) => {
    const p = hooks.para();
    if (v === 'multiple') paras({ linePt: undefined, lineRule: undefined }, 'spacing');
    else paras({ linePt: p?.linePt ?? 12, lineRule: v as 'exact' | 'atLeast', line: undefined }, 'spacing');
  }), 'Multiple: times single spacing. At least or Exactly: a height in points (Exactly can cut off tall figures, as in Word)');
  kit.row(sec, 'At', field('p-line', (v) => {
    const p = hooks.para();
    if (p?.linePt) { const n = parseLength(v, 'pt'); if (n !== null && n > 0 && n <= 1584) paras({ linePt: n }, 'spacing'); return; }
    const n = Number(v);
    if (n > 0 && n <= 10) paras({ line: Math.abs(n - 1) < 1e-6 ? undefined : n }, 'spacing');
  }, { list: opts.linesId }), 'Times single spacing (1, 1.15, 1.5, 2…), or points for At least and Exactly');
  const lines = document.createElement('datalist');
  lines.id = opts.linesId;
  for (const v of ['1', '1.15', '1.5', '2', '2.5', '3']) lines.append(new Option(v));
  sec.append(lines);
  heading('Pagination');
  kit.check(sec, 'p-break', 'Start on a new page', (v) => paras({ pageBreak: v || undefined }, 'break'), 'A page break before this paragraph (Word\'s Page break before; Ctrl+Enter makes one at the cursor)');
  if (opts.colBreak) kit.check(sec, 'p-colbreak', 'Start a new column', (v) => paras({ colBreak: v || undefined }, 'break'), 'In a page of columns: this paragraph starts the next column (Ctrl+Shift+Enter makes one at the cursor)');
  kit.check(sec, 'p-keep', 'Keep with next', (v) => paras({ keepNext: v || undefined }, 'keep'), 'On the same page as the paragraph after it (headings do this)');
  kit.check(sec, 'p-keeplines', 'Keep lines together', (v) => paras({ keepLines: v || undefined }, 'keep'), 'All of the paragraph\'s lines on one page: it is not split across pages');
  const show = () => {
    const p = hooks.para();
    for (const el of kit.fields.values()) if (sec.contains(el)) el.disabled = !p;
    if (!p) return;
    const all = hooks.all?.() ?? [];
    // (`pt`: the length itself, as two that differ can round to one text in the unit shown)
    const put = (key: string, of: (x: ParaStyle) => string | boolean, pt?: (x: ParaStyle) => number) => {
      const v = of(p), n = pt?.(p) ?? 0;
      if (all.some((x) => (pt ? Math.abs(pt(x) - n) >= 0.01 : of(x) !== v))) kit.putMixed(key); else kit.put(key, v);
    };
    const length = (key: string, of: (x: ParaStyle) => number | undefined, unit: LengthUnit | 'pt') => put(key, (x) => showLength(of(x) ?? 0, unit), (x) => of(x) ?? 0);
    put('p-align', (x) => x.align ?? 'left');
    length('p-indent', (x) => x.indent, lengthUnit());
    length('p-first', (x) => x.firstLine, lengthUnit());
    length('p-before', (x) => x.spaceBefore, 'pt');
    length('p-after', (x) => x.spaceAfter, 'pt');
    length('p-right', (x) => x.indentRight, lengthUnit());
    const rule = (x: ParaStyle) => (x.linePt ? x.lineRule ?? 'atLeast' : 'multiple');
    put('p-rule', rule);
    // (points for one and times for another: nothing to type until they have one rule)
    if (all.some((x) => rule(x) !== rule(p))) { kit.putMixed('p-line'); const at = kit.fields.get('p-line'); if (at) at.disabled = true; }
    else if (p.linePt) length('p-line', (x) => x.linePt, 'pt');
    else put('p-line', (x) => String(x.line ?? 1));
    put('p-break', (x) => !!x.pageBreak);
    put('p-colbreak', (x) => !!x.colBreak);
    put('p-keep', (x) => !!x.keepNext);
    put('p-keeplines', (x) => !!x.keepLines);
  };
  return show;
}
