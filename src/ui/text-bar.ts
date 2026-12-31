// The text formatting bar: the buttons and boxes that show above text while it is typed (the
// caption editor's bar), and the same bar in the Text Formatting toolbox (View > Toolboxes). Both
// are built here, so they stay exactly alike: bold, italic, underline; sub- and superscript, a
// formula in one click, stereodescriptors in italics in one click; font, size and color; lining
// up; bullets, numbering and indents; line and paragraph spacing and the text box width; links;
// and the Greek letters and symbols chemists type. The Canvas ribbon's Font and Paragraph groups are
// built here too, from the same buttons and boxes (`ribbon`), so they work and look as these do.

import type { Justify } from '../model';
import * as rt from '../richtext';
import type { TextFormat } from '../text/format';
import { FONT_LOOK, FONT_SIZE_LIST } from './font-group';
import { isModal } from './popup-host';
import { chargeNote } from '../text/charge-digits';
import { FIRST_HIGHLIGHT, HIGHLIGHT_LOOK, showHighlightMenu } from './highlight-menu';

/** Sizes offered in the size box. */
export const TEXT_SIZES = [5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
/** Line spacings offered in the spacing panel. */
export const LINE_SPACINGS = [1, 1.15, 1.5, 2, 2.5, 3];

/** Greek letters and signs chemists put in text, a row each; all of them can be saved for ChemDraw. */
export const TEXT_SYMBOL_ROWS: string[][] = [
  'αβγδεζηθικλμνξπρστυφχψω',
  'ΓΔΘΛΞΠΣΦΨΩ',
  '°±×÷·•→←↑↓↔⇒≤≥≠≈≡∞′″…–—‡†‰Å',
].map((row) => [...row].filter(rt.savableChar));

/** What a symbol is called on its button's tip. */
const SYMBOL_NAMES: Record<string, string> = {
  '‡': 'Double dagger (transition state, ΔG‡)', '°': 'Degree', '±': 'Plus or minus (racemic)', '×': 'Times', '÷': 'Divided by', '·': 'Middle dot (solvates, ·HCl)',
  '•': 'Bullet (radical)', '→': 'Arrow', '←': 'Arrow back', '↔': 'Resonance arrow', '⇒': 'Retrosynthesis arrow', '↑': 'Gas evolved', '↓': 'Precipitate', 'Δ': 'Delta (heat)',
  'ν': 'Nu (frequency)', 'λ': 'Lambda (wavelength)', 'μ': 'Mu (micro)', 'Å': 'Ångström', '≈': 'About', '≤': 'At most', '≥': 'At least', '≠': 'Not equal', '≡': 'Triple bond',
  '∞': 'Infinity', '′': 'Prime', '″': 'Double prime', '…': 'Ellipsis', '–': 'En dash (ranges)', '—': 'Em dash', '†': 'Dagger', '‰': 'Per mille',
};

/** How the text the bar works on looks now. */
export interface TextBarState {
  style: rt.RunStyle;
  align?: Justify;
  list?: 'bullet' | 'number';
  /** Line spacing (1 = single). */
  line: number;
  /** Space before and after the paragraphs, in points; null where those selected differ. */
  before: number | null;
  after: number | null;
  /** Width the lines wrap to (none: they break only at Enter). */
  wrap?: number;
  /** The caret is in a link. */
  link: boolean;
  /** The font of text without its own. */
  defaultFont?: string;
  /** The color of text without its own (a slide's placeholder can have white or colored text); black when left out. */
  defaultColor?: string;
}

export interface TextBarOps {
  /** Make the change; false when there is no text to change. */
  format(f: TextFormat): boolean;
  /** Type a character where the caret is; false when it can't go anywhere. */
  type(ch: string): boolean;
  /** Add, change or take off a link. */
  link(): void;
  /** How the text looks now (null: no text to work on). */
  state(): TextBarState | null;
  /** After a click or a box is set: the keyboard back to the text. */
  back(): void;
  /** A panel opened or closed (so a floating bar can be placed again). */
  resized?(): void;
  /** Nothing to change (no text being typed or picked). */
  nothing?(): void;
  /** Tell the person something in the status bar. */
  say?(msg: string): void;
}

export interface TextBar {
  /** Show which buttons are on and the text's font, size and spacing. */
  refresh(): void;
  /** Close the symbols and spacing panels. */
  closePanels(): void;
}

const r2 = (v: number) => String(Math.round(v * 100) / 100);

const svg = (body: string) => `<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">${body}</svg>`;

const lineIcon = (j: string) => {
  const rows = [14, 9, 14, 9].map((w0, i) => {
    const w = j === 'justify' ? 14 : w0;
    const left = j === 'left' || j === 'justify' ? 0 : j === 'center' ? (14 - w) / 2 : 14 - w;
    return `<rect x="${left + 1}" y="${2 + i * 3.5}" width="${w}" height="1.6"/>`;
  });
  return svg(rows.join(''));
};
const listIcon = (marks: string[]) => svg(marks.map((m, i) => `${m.replace(/Y/g, String(3 + i * 5))}<rect x="6" y="${2 + i * 5}" width="9" height="1.6"/>`).join(''));

export interface TextBarOptions {
  /**
   * As a ribbon's Font and Paragraph groups, two rows each, as the Spreadsheet's Font group has them.
   * `bar` gets the font and size, then bold, italic, underline, sub- and superscript, formula,
   * stereodescriptors and color; `paragraph` gets bullets, numbering, indents and spacing, then lining
   * up, links and symbols. The symbols and spacing panels drop down under their buttons.
   */
  ribbon?: { paragraph: HTMLElement };
}

/** Fill `bar` with the text formatting bar. Its groups, then the two panels, go straight into it. */
export function buildTextBar(bar: HTMLElement, ops: TextBarOps, opts: TextBarOptions = {}): TextBar {
  const d = bar.ownerDocument;
  const buttons = new Map<string, HTMLButtonElement>();
  const inputs = {} as Record<'font' | 'size' | 'color' | 'line' | 'before' | 'after' | 'wrap', HTMLInputElement>;
  const symbols = d.createElement('div');
  symbols.className = 'caption-symbols';
  symbols.hidden = true;
  const spacing = d.createElement('div');
  spacing.className = 'caption-spacing';
  spacing.hidden = true;

  const run = (f: TextFormat) => {
    chargeNote.text = '';
    const ok = ops.format(f);
    // (an ion Raise Charge Digits left as typed, and why)
    if (chargeNote.text) ops.say?.(chargeNote.text); else if (!ok) ops.nothing?.();
  };
  const after = () => { refresh(); ops.back(); };
  // Enter or Escape in a box hands the keyboard back to the text. The box then loses focus and the browser
  // fires its own 'change' for what was typed, which must not apply it again (Enter) or at all (Escape).
  let leaving = false;
  const leave = (box: HTMLInputElement) => {
    leaving = true;
    try { box.blur(); after(); } finally { leaving = false; }
  };
  // (ribbon: two rows in each group; which row each part goes in is said as it is made)
  const rib = opts.ribbon;
  const twoRows = (into: HTMLElement) => [0, 1].map(() => { const r = d.createElement('div'); r.className = 'cb-row'; into.appendChild(r); return r; });
  const rows = rib ? twoRows(bar) : null;
  const prows = rib ? twoRows(rib.paragraph) : null;
  let into: HTMLElement = rows ? rows[1] : bar;
  const group = () => { const g = d.createElement('span'); g.className = 'cb-group'; into.appendChild(g); return g; };
  const button = (g: HTMLElement, id: string, html: string, title: string, on: () => void) => {
    const b = d.createElement('button');
    b.type = 'button';
    b.className = 'cb-btn';
    b.innerHTML = html;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.setAttribute('aria-pressed', 'false');
    // (these two open a panel of their own: a ribbon group dropped down around them stays down)
    if (id === 'spacing' || id === 'symbols') b.setAttribute('aria-haspopup', 'dialog');
    // keep the caret in the text while clicking
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => { on(); after(); });
    g.appendChild(b);
    buttons.set(id, b);
    return b;
  };
  const number = (g: HTMLElement, id: keyof typeof inputs, title: string, opts: { min: number; max: number; step: number; list?: number[]; cls: string; blank?: string }, apply: (v: number | null) => void) => {
    const input = d.createElement('input');
    input.type = 'number';
    input.min = String(opts.min);
    input.max = String(opts.max);
    input.step = String(opts.step);
    input.className = opts.cls;
    input.title = title;
    input.setAttribute('aria-label', title);
    if (opts.blank) input.placeholder = opts.blank;
    if (opts.list) {
      const list = d.createElement('datalist');
      list.id = `cb-${id}-${Math.random().toString(36).slice(2)}`;
      for (const v of opts.list) { const o = d.createElement('option'); o.value = String(v); list.appendChild(o); }
      input.setAttribute('list', list.id);
      g.appendChild(list);
    }
    const go = () => {
      const v = input.value.trim() === '' ? null : Number(input.value);
      // (left empty where the paragraphs differ: nothing to set)
      if (v === null && (id === 'before' || id === 'after') && ops.state()?.[id] === null) return;
      if (v === null || (Number.isFinite(v) && v >= opts.min)) {
        apply(v === null ? null : Math.min(opts.max, v));
        // a number above the top is applied as the top: the box says so
        if (v !== null && v > opts.max) input.value = String(opts.max);
      } else {
        // a number the box can't take changes nothing: the box shows what the text has
        const shown = stateValues()[id as 'line' | 'before' | 'after' | 'wrap'];
        if (shown !== undefined) input.value = shown;
      }
    };
    input.addEventListener('change', () => { if (!leaving) go(); });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); go(); leave(input); }
      if (e.key === 'Escape') { e.preventDefault(); leave(input); }
    });
    g.appendChild(input);
    inputs[id] = input;
    return input;
  };
  const panel = (open: HTMLDivElement, shut: HTMLDivElement, id: string) => () => {
    open.hidden = !open.hidden;
    shut.hidden = true;
    // (in a ribbon the panel drops down under its button, kept on the screen)
    const b = buttons.get(id);
    if (rib && b && !open.hidden) {
      const r = b.getBoundingClientRect();
      open.style.left = `${Math.max(4, Math.min(r.left, innerWidth - open.offsetWidth - 4))}px`;
      open.style.top = `${Math.max(4, Math.min(r.bottom + 2, innerHeight - open.offsetHeight - 4))}px`;
    }
    if (rib && !open.hidden) watchCover();
    ops.resized?.();
  };
  // a drop-down whose button goes out of view (another ribbon tab, the File page) or under a window
  // closes with it, so it neither stays over them nor takes the Esc meant for the window
  // (modal-guard marks every window opened with showModal(); a tool window opened with show() is not one)
  const covered = (): boolean => {
    const id = !symbols.hidden ? 'symbols' : !spacing.hidden ? 'spacing' : null;
    const b = id ? buttons.get(id) : undefined;
    return !b?.isConnected || !!b.closest('[hidden], [inert]') || [...d.querySelectorAll('dialog[open]')].some(isModal);
  };
  let cover: MutationObserver | null = null;
  const shutPanels = () => {
    cover?.disconnect();
    cover = null;
    symbols.hidden = spacing.hidden = true;
    refresh();
  };
  function watchCover(): void {
    if (cover || typeof MutationObserver === 'undefined') return;
    // (a ribbon collapsed already drops its buttons down over the work and puts them away again as one is
    // used, Symbol's too: only collapsing it with the drop-down open closes that)
    const folded = () => d.body.classList.contains('ribbon-collapsed');
    let was = folded();
    // (only changes on a button's ribbon or around it, or a window opening, are looked at)
    cover = new MutationObserver((records) => {
      if (symbols.hidden && spacing.hidden) { cover?.disconnect(); cover = null; return; }
      const now = folded();
      if (!was && now) { shutPanels(); return; }
      was = now;
      const mine = [...buttons.values()];
      if (records.some((r) => r.target instanceof HTMLDialogElement || mine.some((b) => r.target.contains(b))) && covered()) shutPanels();
    });
    cover.observe(d.documentElement, { subtree: true, attributes: true, attributeFilter: ['hidden', 'inert', 'open'] });
    cover.observe(d.body, { attributes: true, attributeFilter: ['class'] });
  }

  // the Font group's controls, in the order and with the pictures every mode has (font-group.ts, G5-26):
  // Font, Size, A⁺, A⁻, Clear Formatting; then B, I, U, abc, x₂, x², C₉H₈, Text Color; then (R)
  const keys: Partial<Record<keyof typeof FONT_LOOK, string>> = { sub: ' (Ctrl+=)', sup: ' (Ctrl+Shift+=)' };
  const fontButton = (g: HTMLElement, id: keyof typeof FONT_LOOK, on: () => void) => button(g, id, FONT_LOOK[id].html, FONT_LOOK[id].title + (keys[id] ?? ''), on);
  if (rows) into = rows[0];
  let g = group();
  const font = d.createElement('input');
  font.type = 'text';
  font.className = 'cb-font font-box';
  font.title = 'Font: free fonts that come with the app, or any font on this computer';
  font.setAttribute('aria-label', 'Font');
  font.setAttribute('list', 'ci-fonts');
  font.spellcheck = false;
  const setFont = () => { const v = font.value.trim(); run({ kind: 'style', patch: { font: v && v !== ops.state()?.defaultFont ? v : undefined } }); };
  font.addEventListener('change', () => { if (!leaving) setFont(); });
  font.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); setFont(); leave(font); }
    if (e.key === 'Escape') { e.preventDefault(); leave(font); }
  });
  g.appendChild(font);
  inputs.font = font;
  // the size box as every mode has it: any size typed, or one from the list
  const size = d.createElement('input');
  size.type = 'text';
  size.className = 'cb-size';
  size.title = 'Font size in points';
  size.setAttribute('aria-label', 'Font size');
  size.setAttribute('list', FONT_SIZE_LIST);
  size.spellcheck = false;
  const setSize = () => { const v = Number(size.value); if (v >= 1 && v <= 400) run({ kind: 'style', patch: { size: v } }); else refresh(); };
  size.addEventListener('change', () => { if (!leaving) setSize(); });
  size.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); setSize(); leave(size); }
    if (e.key === 'Escape') { e.preventDefault(); leave(size); }
  });
  g.appendChild(size);
  inputs.size = size;
  g = group();
  fontButton(g, 'grow', () => run({ kind: 'grow', by: 1 }));
  fontButton(g, 'shrink', () => run({ kind: 'grow', by: -1 }));
  fontButton(g, 'clear', () => run({ kind: 'clear' }));

  if (rows) into = rows[1];
  g = group();
  fontButton(g, 'bold', () => run({ kind: 'toggle', key: 'bold' }));
  fontButton(g, 'italic', () => run({ kind: 'toggle', key: 'italic' }));
  fontButton(g, 'underline', () => run({ kind: 'toggle', key: 'underline' }));
  fontButton(g, 'strike', () => run({ kind: 'toggle', key: 'strike' }));
  g = group();
  fontButton(g, 'sub', () => run({ kind: 'toggle', key: 'sub' }));
  fontButton(g, 'sup', () => run({ kind: 'toggle', key: 'sup' }));
  fontButton(g, 'formula', () => run({ kind: 'toggle', key: 'formula' }));
  fontButton(g, 'charges', () => run({ kind: 'charges' }));
  // Text Color: an A over a bar of the color, as in every mode's Font group
  const colorBox = d.createElement('label');
  colorBox.className = 'rb-sq rb-colour cb-colour';
  colorBox.title = FONT_LOOK.color.title;
  colorBox.innerHTML = FONT_LOOK.color.html;
  const color = d.createElement('input');
  color.type = 'color';
  color.setAttribute('aria-label', FONT_LOOK.color.title);
  // (black is "no color of its own" only where the text is black without one: over white or colored
  // default text, black is kept as the text's own color)
  color.addEventListener('change', () => {
    const base = ops.state()?.defaultColor;
    run({ kind: 'style', patch: { color: color.value.toLowerCase() === '#000000' && (!base || base.toLowerCase() === '#000000') ? undefined : color.value } });
    after();
  });
  colorBox.appendChild(color);
  g.appendChild(colorBox);
  inputs.color = color;
  // Text Highlight Color, as in Document mode: the color under the letters, or off again; ▾ picks another
  let hlColor = FIRST_HIGHLIGHT;
  const highlight = (c: string | undefined) => {
    if (c) { hlColor = c; hl.querySelector<HTMLElement>('.hl-bar')!.style.background = c; }
    run({ kind: 'style', patch: { highlight: c } });
  };
  const hl = button(g, 'highlight', HIGHLIGHT_LOOK, 'Text Highlight Color', () => highlight(ops.state()?.style.highlight === hlColor ? undefined : hlColor));
  hl.classList.add('rb-hl');
  const hlMore = button(g, 'highlight-colors', '▾', 'Highlight Colors', () => showHighlightMenu(hlMore, { now: ops.state()?.style.highlight, other: hlColor }, (c) => { highlight(c); after(); }));
  hlMore.classList.add('rb-drop');
  hlMore.setAttribute('aria-haspopup', 'menu');
  // (what only the Canvas has, at the end)
  button(g, 'stereo', '(<i>R</i>)', 'Stereodescriptors in italics: (2R,3S)-, (E)-, cis-, tert-, n-Bu, p- (again: back to upright)', () => run({ kind: 'stereo' }));

  if (prows) into = prows[1];
  g = group();
  button(g, 'left', lineIcon('left'), 'Align Left', () => run({ kind: 'align', j: 'left' }));
  button(g, 'center', lineIcon('center'), 'Center', () => run({ kind: 'align', j: 'center' }));
  button(g, 'right', lineIcon('right'), 'Align Right', () => run({ kind: 'align', j: 'right' }));
  button(g, 'justify', lineIcon('justify'), 'Justify', () => run({ kind: 'align', j: 'justify' }));

  if (prows) into = prows[0];
  g = group();
  button(g, 'bullet', listIcon(['<circle cx="2.5" cy="Y" r="1.4"/>', '<circle cx="2.5" cy="Y" r="1.4"/>', '<circle cx="2.5" cy="Y" r="1.4"/>']),
    'Bullets', () => run({ kind: 'list', list: 'bullet' }));
  button(g, 'number', svg('<text x="0" y="5" font-size="5.5" font-family="Arial">1</text><text x="0" y="10" font-size="5.5" font-family="Arial">2</text><text x="0" y="15" font-size="5.5" font-family="Arial">3</text><rect x="6" y="2" width="9" height="1.6"/><rect x="6" y="7" width="9" height="1.6"/><rect x="6" y="12" width="9" height="1.6"/>'),
    'Numbering', () => run({ kind: 'list', list: 'number' }));
  button(g, 'outdent', svg('<rect x="1" y="2" width="14" height="1.6"/><rect x="7" y="6" width="8" height="1.6"/><rect x="7" y="10" width="8" height="1.6"/><rect x="1" y="14" width="14" height="1.6"/><path d="M5 6.5v4.5L1.5 8.75z"/>'),
    'Decrease Indent (Shift+Tab)', () => run({ kind: 'indent', by: -1 }));
  button(g, 'indent', svg('<rect x="1" y="2" width="14" height="1.6"/><rect x="7" y="6" width="8" height="1.6"/><rect x="7" y="10" width="8" height="1.6"/><rect x="1" y="14" width="14" height="1.6"/><path d="M1.5 6.5v4.5L5 8.75z"/>'),
    'Increase Indent (Tab)', () => run({ kind: 'indent', by: 1 }));
  button(g, 'spacing', svg('<rect x="7" y="2" width="8" height="1.6"/><rect x="7" y="7.2" width="8" height="1.6"/><rect x="7" y="12.4" width="8" height="1.6"/><path d="M3 1l2.5 3h-5zM3 15l2.5-3h-5z"/><rect x="2.4" y="3.5" width="1.2" height="9"/>'),
    'Line and Paragraph Spacing, Text Box Width', panel(spacing, symbols, 'spacing'));

  if (prows) into = prows[1];
  g = group();
  button(g, 'link', svg('<path d="M6.6 9.4a.8.8 0 0 1 0-1.1l1.7-1.7a.8.8 0 1 1 1.1 1.1L7.7 9.4a.8.8 0 0 1-1.1 0z"/><path d="M8.9 3.2a3 3 0 0 1 4.2 4.2l-1.6 1.6a.8.8 0 1 1-1.1-1.1L12 6.3a1.4 1.4 0 0 0-2-2L8.4 5.9a.8.8 0 1 1-1.1-1.1zM4 9.7l1.6-1.6a.8.8 0 1 1 1.1 1.1L5.1 10.8a1.4 1.4 0 0 0 2 2l1.6-1.6a.8.8 0 1 1 1.1 1.1l-1.6 1.6a3 3 0 0 1-4.2-4.2z"/>'),
    'Link to a web page, DOI, file or slide (Ctrl+K)', () => ops.link());
  button(g, 'symbols', '<span aria-hidden="true">αΩ</span>', 'Symbol', panel(symbols, spacing, 'symbols'));
  for (const row of TEXT_SYMBOL_ROWS) {
    const r = d.createElement('div');
    r.className = 'cs-row';
    for (const ch of row) {
      const b = d.createElement('button');
      b.type = 'button';
      b.textContent = ch;
      b.title = SYMBOL_NAMES[ch] ? `${SYMBOL_NAMES[ch]}: ${ch}` : `Insert ${ch}`;
      b.setAttribute('aria-label', b.title);
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => { if (!ops.type(ch)) ops.nothing?.(); ops.back(); });
      r.appendChild(b);
    }
    symbols.appendChild(r);
  }

  // the spacing panel: every value here can be typed in
  const row = (label: string) => {
    const l = d.createElement('label');
    l.className = 'csp-row';
    const s = d.createElement('span');
    s.textContent = label;
    l.appendChild(s);
    spacing.appendChild(l);
    return l;
  };
  number(row('Line spacing'), 'line', 'Line spacing (1 = single)', { min: 0.5, max: 10, step: 0.05, list: LINE_SPACINGS, cls: 'cb-num' }, (v) => run({ kind: 'line', v: v ?? 1 }));
  number(row('Space before (pt)'), 'before', 'Space before the selected paragraphs, in points', { min: 0, max: 200, step: 1, cls: 'cb-num' }, (v) => run({ kind: 'para', patch: { spaceBefore: v ?? 0 } }));
  number(row('Space after (pt)'), 'after', 'Space after the selected paragraphs, in points', { min: 0, max: 200, step: 1, cls: 'cb-num' }, (v) => run({ kind: 'para', patch: { spaceAfter: v ?? 0 } }));
  number(row('Box width (pt)'), 'wrap', 'Width the lines wrap to, in points (blank: lines break only where you press Enter)', { min: 4, max: 5000, step: 1, cls: 'cb-num', blank: 'none' }, (v) => run({ kind: 'wrap', w: v ?? undefined }));
  if (rib) {
    // drop-downs over the window, which a click anywhere else closes; clicks in them keep the text open
    for (const p of [symbols, spacing]) { p.classList.add('cb-pop'); p.dataset.keepsTyping = ''; d.body.append(p); }
    // (pointerdown: a touch or a pen too, not only the mouse)
    d.addEventListener('pointerdown', (e) => {
      const at = e.target as Node;
      let shut = false;
      for (const [p, id] of [[symbols, 'symbols'], [spacing, 'spacing']] as const) {
        if (!p.hidden && !p.contains(at) && !buttons.get(id)!.contains(at)) { p.hidden = true; shut = true; }
      }
      if (shut) refresh();
    }, true);
    // Esc closes an open drop-down first, as a drop-down list takes Esc before what is under it
    // (one whose button is out of view or under a window closes, and the Esc goes on to what is on top)
    d.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || (symbols.hidden && spacing.hidden)) return;
      const under = covered() || !!(e.target as Element | null)?.closest?.('dialog');
      shutPanels();
      if (under) return;
      e.preventDefault();
      e.stopPropagation();
    }, true);
  } else bar.append(symbols, spacing);
  return finish();

  function press(id: string, on: boolean): void {
    const b = buttons.get(id);
    if (!b) return;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  }

  function refresh(): void {
    const s = ops.state();
    const st = s?.style ?? {};
    for (const k of ['bold', 'italic', 'underline', 'strike', 'sub', 'sup', 'formula'] as const) press(k, !!st[k]);
    press('highlight', !!st.highlight);
    press('link', !!s?.link);
    for (const j of ['left', 'center', 'right', 'justify'] as const) press(j, !!s && s.align === j);
    press('bullet', s?.list === 'bullet');
    press('number', s?.list === 'number');
    press('symbols', !symbols.hidden);
    press('spacing', !spacing.hidden);
    const active = d.activeElement;
    const show = (k: keyof typeof inputs, v: string) => { if (inputs[k] && active !== inputs[k]) inputs[k].value = v; };
    const num = stateValues();
    show('font', st.font ?? '');
    inputs.font.placeholder = st.font === undefined ? s?.defaultFont ?? 'Font' : '';
    show('size', st.size !== undefined ? r2(st.size) : '');
    inputs.size.placeholder = st.size === undefined ? '—' : '';
    show('color', st.color ?? (s?.defaultColor && /^#[0-9a-f]{6}$/i.test(s.defaultColor) ? s.defaultColor : '#000000'));
    show('line', num.line);
    show('before', num.before);
    show('after', num.after);
    show('wrap', num.wrap);
  }
  /** What the spacing boxes show for the text as it is now. */
  function stateValues(): Record<'line' | 'before' | 'after' | 'wrap', string> {
    const s = ops.state();
    return { line: s ? r2(s.line) : '', before: s && s.before !== null ? r2(s.before) : '', after: s && s.after !== null ? r2(s.after) : '', wrap: s?.wrap !== undefined ? r2(s.wrap) : '' };
  }
  function finish(): TextBar {
    refresh();
    return { refresh, closePanels: shutPanels };
  }
}
