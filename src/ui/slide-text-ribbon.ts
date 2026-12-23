// The Font and Paragraph groups on the Slides ribbon's Home tab, as in PowerPoint: they change
// the selected text while typing, or the whole of each picked text box or shape otherwise, and
// show how that text looks now.

import { chargeNote } from '../text/charge-digits';
import type { Justify } from '../model';
import type * as rt from '../richtext';
import type { TextFormat } from '../text/format';
import type { TextBoxChange } from '../editor/editor';
import { ask } from './ask';
import { FontBox } from './font-box';
import { FIRST_HIGHLIGHT, showHighlightMenu } from './highlight-menu';


export interface TextLook {
  style: rt.RunStyle;
  align?: Justify;
  list?: 'bullet' | 'number';
  line: number;
  defaultSize: number;
  defaultFont?: string;
  /** The color text has where it gives none of its own (a placeholder's from the template). */
  defaultColor?: string;
}

export interface SlideTextHooks {
  /** Make the change; false when there is no text to change. */
  format(f: TextFormat): boolean;
  look(): TextLook | null;
  /** Put the keyboard back in the text being typed, if any. */
  refocus(): void;
  /** Nothing to change: tell the person what to pick. */
  nothing(): void;
  /** Tell the person something in the status bar (an ion Raise Charge Digits left as typed, and why). */
  say(msg: string): void;
  /** For a change made after a window: `left()` says whether another drawing or slide shows now, and tells the person. */
  sameDrawing?(what: string, done: string): { left(): boolean };
  /** Text Direction, Align Text, Columns or AutoFit on the picked text boxes; false when none is picked. */
  box(change: TextBoxChange): boolean;
  boxLook(): { dir: 'horz' | 'vert' | 'vert270'; cols: number; gap?: number; fit: 'grow' | 'shrink' | 'fixed'; ph: boolean } | null;
  /** Where the picked text box's or shape's text is, up and down in it. */
  alignLook?(): { at: 'top' | 'middle' | 'bottom'; grows?: boolean } | null;
}

const FORMATS: Record<string, TextFormat> = {
  grow: { kind: 'grow', by: 1 },
  shrink: { kind: 'grow', by: -1 },
  bold: { kind: 'toggle', key: 'bold' },
  italic: { kind: 'toggle', key: 'italic' },
  underline: { kind: 'toggle', key: 'underline' },
  sub: { kind: 'toggle', key: 'sub' },
  sup: { kind: 'toggle', key: 'sup' },
  formula: { kind: 'toggle', key: 'formula' },
  charges: { kind: 'charges' },
  strike: { kind: 'toggle', key: 'strike' },
  clear: { kind: 'clear' },
  bullets: { kind: 'list', list: 'bullet' },
  numbering: { kind: 'list', list: 'number' },
  outdent: { kind: 'indent', by: -1 },
  indent: { kind: 'indent', by: 1 },
  'align-left': { kind: 'align', j: 'left' },
  'align-center': { kind: 'align', j: 'center' },
  'align-right': { kind: 'align', j: 'right' },
  justify: { kind: 'align', j: 'justify' },
};

const ALIGN_TIP = 'Align Text: the text at the top, in the middle or at the bottom of the selected text boxes and shapes';
const ALIGN_GROWS = 'This text box is as tall as its text. Set AutoFit to Shrink text on overflow or Do Not AutoFit to align its text';

const r2 = (v: number) => String(Math.round(v * 100) / 100);

export class SlideTextRibbon {
  private font: HTMLInputElement;
  private size: HTMLInputElement;
  private colour: HTMLInputElement;
  private line: HTMLSelectElement;
  private spacing: HTMLSelectElement;
  private dir: HTMLSelectElement;
  private valign: HTMLSelectElement | null;
  private cols: HTMLSelectElement;
  private fit: HTMLSelectElement;
  private fontBox: FontBox | null = null;
  private highlighter = FIRST_HIGHLIGHT;
  /** The controls marked unavailable here while no text is selected (and only those are unmarked again). */
  private idleOff = new WeakSet<HTMLElement>();
  /** The Font or Size box that Esc was pressed in, until it is typed in or entered again. */
  private cancelled: HTMLInputElement | null = null;

  constructor(private root: HTMLElement, private hooks: SlideTextHooks) {
    const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
    this.font = q('[data-tx="font"]');
    this.size = q('[data-tx="size"]');
    this.colour = q('[data-tx="colour"]');
    this.line = q('[data-tx="line"]');
    this.spacing = q('[data-tx="spacing"]');
    this.dir = q('[data-tx="dir"]');
    this.valign = root.querySelector<HTMLSelectElement>('[data-tx="valign"]');
    this.cols = q('[data-tx="cols"]');
    this.fit = q('[data-tx="fit"]');
    const run = (f: TextFormat) => {
      chargeNote.text = '';
      if (!hooks.format(f)) { if (chargeNote.text) hooks.say(chargeNote.text); else hooks.nothing(); }
      else if (chargeNote.text) hooks.say(chargeNote.text);
      hooks.refocus();
      this.refresh();
    };
    // (heard on the ribbon, so a copy of a button in a group of your own runs as the button does)
    const fmtButton = (e: Event) => (e.target as Element | null)?.closest?.<HTMLButtonElement>('button[data-sl-fmt]') ?? null;
    // keep the caret (and the selection) in the text while clicking
    root.addEventListener('mousedown', (e) => { if (fmtButton(e)) e.preventDefault(); });
    root.addEventListener('click', (e) => {
      const k = fmtButton(e)?.dataset.slFmt;
      if (k && Object.prototype.hasOwnProperty.call(FORMATS, k)) run(FORMATS[k]);
    });
    const field = (el: HTMLInputElement, apply: () => void) => {
      // Esc puts the box back and gives the keyboard to the text: the box losing it then must not apply what was typed
      el.addEventListener('focus', () => { if (this.cancelled === el) this.cancelled = null; });
      el.addEventListener('input', () => { if (this.cancelled === el) this.cancelled = null; });
      el.addEventListener('change', () => { if (this.cancelled === el) { this.cancelled = null; return; } apply(); });
      el.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); this.cancelled = null; apply(); }
        if (e.key === 'Escape') { e.preventDefault(); this.cancelled = el; this.showFontSize(); hooks.refocus(); }
      });
    };
    field(this.font, () => {
      const v = this.font.value.trim();
      const look = hooks.look();
      run({ kind: 'style', patch: { font: v && v !== look?.defaultFont ? v : undefined } });
    });
    field(this.size, () => {
      // (the whole of what is typed, as the other modes read it: "12,5" isn't 12, nor "1,000" 1)
      const text = this.size.value.trim(), v = Number(text.replace(/\s*pt$/i, ''));
      if (v > 0) { run({ kind: 'style', patch: { size: Math.min(400, v) } }); return; }
      if (text) hooks.say('Type a font size from 1 to 400 points.');
      this.showFontSize(false);
    });
    // black is "no color of its own" only where the text is black anyway: on a template whose text is white, it has to be said
    this.colour.addEventListener('change', () => {
      const base = this.hooks.look()?.defaultColor;
      const black = this.colour.value.toLowerCase() === '#000000';
      run({ kind: 'style', patch: { color: black && (!base || base.toLowerCase() === '#000000') ? undefined : this.colour.value } });
    });
    // Text Highlight Color: the color under the letters, or off again; ▾ picks another (heard on the ribbon too)
    const hlButton = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>('button[data-tx="highlight"], button[data-tx="highlight-menu"]') ?? null;
    const highlight = (c: string | undefined) => {
      if (c) {
        this.highlighter = c;
        for (const bar of root.querySelectorAll<HTMLElement>('[data-tx="highlight"] .hl-bar')) bar.style.background = c;
      }
      run({ kind: 'style', patch: { highlight: c } });
    };
    root.addEventListener('mousedown', (e) => { if (hlButton(e)) e.preventDefault(); });
    root.addEventListener('click', (e) => {
      const b = hlButton(e), now = hooks.look()?.style.highlight;
      if (b?.dataset.tx === 'highlight') highlight(now === this.highlighter ? undefined : this.highlighter);
      else if (b) showHighlightMenu(b, { now, other: this.highlighter }, highlight);
    });
    this.line.addEventListener('change', () => { const v = parseFloat(this.line.value); if (v > 0) run({ kind: 'line', v }); });
    // the Font group's corner button: Change Case, spacing and kerning, and text effects
    const launch = root.querySelector<HTMLButtonElement>('[data-tx="font-box"]');
    launch?.addEventListener('mousedown', (e) => e.preventDefault());
    launch?.addEventListener('click', () => {
      this.fontBox ??= new FontBox({
        look: () => hooks.look()?.style ?? null,
        apply: (patch) => run({ kind: 'style', patch }),
        changeCase: (mode) => run({ kind: 'case', mode }),
        defaultColor: () => hooks.look()?.defaultColor,
      });
      this.fontBox.toggle(launch);
    });
    this.spacing.addEventListener('change', async () => {
      let v = this.spacing.value;
      if (v === 'more') {
        const now = this.hooks.look()?.style.spacing ?? 0;
        const here = hooks.sameDrawing?.('The character spacing', 'applied');
        const got = await ask('Character Spacing', [{ name: 'by', label: 'Spacing by', value: String(now), type: 'number', unit: 'pt', help: 'More than 0 spreads the letters out (expanded); less than 0 draws them closer (condensed).' }], { ok: 'Apply' });
        if (!got || here?.left()) { this.refresh(); hooks.refocus(); return; }
        v = got.by;
      }
      const by = Math.max(-50, Math.min(200, parseFloat(v) || 0));
      run({ kind: 'style', patch: { spacing: by || undefined } });
    });
    const boxRun = (c: TextBoxChange) => {
      if (!hooks.box(c)) hooks.nothing();
      this.refresh();
    };
    this.dir.addEventListener('change', () => boxRun({ kind: 'dir', dir: this.dir.value === 'horz' ? undefined : this.dir.value as 'vert' | 'vert270' }));
    this.valign?.addEventListener('change', () => boxRun({ kind: 'align', at: this.valign!.value as 'top' | 'middle' | 'bottom' }));
    this.cols.addEventListener('change', async () => {
      if (this.cols.value !== 'more') { boxRun({ kind: 'cols', cols: Number(this.cols.value) || 1 }); return; }
      const here = hooks.sameDrawing?.('The change to the columns', 'made');
      const got = await ask('Columns', [
        { name: 'n', label: 'Number', value: String(hooks.boxLook()?.cols ?? 2), type: 'number' },
        { name: 'gap', label: 'Spacing', value: String(hooks.boxLook()?.gap ?? 18), type: 'number', unit: 'pt' },
      ], { ok: 'Apply' });
      if (!got || here?.left()) { this.refresh(); return; }
      boxRun({ kind: 'cols', cols: Number(got.n) || 1, gap: Math.max(0, Number(got.gap) || 0) });
    });
    this.fit.addEventListener('change', () => boxRun({ kind: 'fit', fit: this.fit.value as 'grow' | 'shrink' | 'fixed' }));
  }

  /** The Font and Size boxes as the text in hand has them (each only when asked: the one being typed in is left alone). */
  private showFontSize(font = true, size = true): void {
    const look = this.hooks.look();
    const s = look?.style ?? {};
    if (font) {
      this.font.value = s.font ?? '';
      this.font.placeholder = look ? (s.font === undefined ? look.defaultFont ?? '' : '') : 'Font';
    }
    if (size) {
      const sz = s.size ?? look?.defaultSize;
      this.size.value = sz !== undefined ? r2(sz) : '';
    }
  }

  /** Show how the text looks now (call after the selection or the text changes). */
  refresh(): void {
    // (closed once its ribbon is no longer showing: another kind of tab)
    if (this.fontBox?.open) { if (this.root.offsetParent) this.fontBox.refresh(); else this.fontBox.close(); }
    const look = this.hooks.look();
    const s = look?.style ?? {};
    const press = (id: string, on: boolean) => {
      // (every button for it: a copy in a group of your own too, wherever it sits)
      for (const b of this.root.querySelectorAll(`[data-sl-fmt="${id}"]`)) {
        b.setAttribute('aria-pressed', String(on));
        b.classList.toggle('on', on);
      }
    };
    for (const k of ['bold', 'italic', 'underline', 'sub', 'sup', 'formula', 'strike'] as const) press(k, !!look && !!s[k]);
    for (const j of ['left', 'center', 'right'] as const) press(`align-${j}`, look?.align === j);
    press('justify', look?.align === 'justify');
    for (const b of this.root.querySelectorAll('[data-tx="highlight"]')) b.setAttribute('aria-pressed', String(!!s.highlight));
    press('bullets', look?.list === 'bullet');
    press('numbering', look?.list === 'number');
    const active = this.root.ownerDocument.activeElement;
    this.showFontSize(active !== this.font, active !== this.size);
    this.colour.value = s.color ?? look?.defaultColor ?? '#000000';
    const line = look ? r2(look.line) : '1';
    this.line.value = [...this.line.options].some((o) => o.value === line) ? line : '';
    const sp = String(s.spacing ?? 0);
    this.spacing.value = [...this.spacing.options].some((o) => o.value === sp) ? sp : '';
    const box = this.hooks.boxLook();
    this.dir.value = box?.dir ?? 'horz';
    if (this.valign) {
      const at = this.hooks.alignLook?.() ?? null;
      this.valign.value = at?.at ?? 'top';
      // a box as tall as its text has no room to put it lower
      this.valign.disabled = !!at?.grows;
      this.valign.title = at?.grows ? ALIGN_GROWS : ALIGN_TIP;
    }
    const cols = String(box?.cols ?? 1);
    this.cols.value = [...this.cols.options].some((o) => o.value === cols) ? cols : '';
    this.fit.value = box?.fit ?? 'grow';
    // a placeholder's AutoFit is the slide master's
    this.fit.disabled = !!box?.ph;
    const idle = new Set<HTMLElement>();
    for (const g of this.root.querySelectorAll<HTMLElement>('[data-sl-text]')) {
      g.classList.toggle('rb-idle', !look);
      for (const c of g.querySelectorAll<HTMLElement>('button, select, input')) idle.add(c);
    }
    // (a copy of a format button in a group of your own too)
    for (const c of this.root.querySelectorAll<HTMLElement>('button[data-sl-fmt]')) idle.add(c);
    // greyed out with no text to act on, as the screen says (a click still says why): screen readers
    // hear them as unavailable too. Only what this sets is taken off again.
    for (const c of idle) {
      if (!look && !c.hasAttribute('aria-disabled')) { c.setAttribute('aria-disabled', 'true'); this.idleOff.add(c); }
      else if (look && this.idleOff.has(c)) { c.removeAttribute('aria-disabled'); this.idleOff.delete(c); }
    }
  }
}
