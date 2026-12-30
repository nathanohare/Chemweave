// The panel on the right in Document mode: the formatting of the paragraph the caret is in,
// its named style (change it, and every paragraph in that style changes), the page (paper
// and margins), the header and footer with the page numbers, and the figure picked. Every
// value can be typed in; lengths take inches, cm, mm or pt ("2.5 cm").

import { isInkObject } from '../document/ink-objects';
import { addInfo, setInfo } from './info-tip';
import type { Justify, ParaStyle } from '../model';
import { groupOf, unaligned, withFloats } from '../document/arrange';
import { floatTop } from '../document/doc-layout';
import { FloatBox, PINNED_ICON } from './float-box';
import type { DocFile } from '../document/doc-file';
import {
  A4, BOX_PAD, COL_GAP, LETTER, FLOAT_GAP, MAX_PAPER, MIN_PAPER, MIN_TEXT, PAGE_NO_ROOM, columnsOf, defaultStyles, pageRefusal, floatOf, lookExtent, lookOf, changeStyle, setParaStyle, styleOf, wholeLines,
  type DocText, type FigureLook, type Float, type WrapKind, type HeaderFooter, type NamedStyle, type NumberPlace, type PageSetup,
} from '../document/document';
import { changeAllSections, changeSection, differentFirstPage, hasOddEven, numberFirstPage, pageNumText, sectionAt, sectionsOf, setOddEven, type Section, type SectionPatch } from '../document/sections';
import { cleanBorders } from '../document/para-borders';
import { spanOf } from '../table';
import * as rt from '../richtext';
import { fitParas, paraAt, paraCount } from '../text/paragraphs';
import { ALIGNS, PanelFields, buildParaRows, fieldLength, indentsFit, parseLength, showLength } from './para-rows';
import { inchesText, lengthUnit } from './length-unit';

export interface DocPanelHost {
  file(): DocFile | null;
  run(cmd: string): boolean;
  focus(): void;
  flash?(message: string, ms?: number): void;
  /** Make a change while a header or footer may be typed in: it is finished first (so it doesn't put back what was there when typing began), then typing goes on there. */
  hfChange?(change: () => void): void;
  /** The same for a change to a style, which reaches the text of the cell, box, note or header typed into. */
  styleChange?(change: () => void): void;
  editFigure(id: number): void;
  /** The cells of a table dragged across, whose text the paragraph settings change together (null: only where the caret is). */
  block?(): { id: number; cells: { r: number; c: number }[] } | null;
  /** The settings of every paragraph the paragraph settings change (none: only the one the caret is in). */
  pickedParas?(): ParaStyle[];
  /** Change the paragraphs of every cell dragged across; false (nothing done) with none. */
  onBlock?(change: (ed: DocFile['ed']) => void): boolean;
  /** The figure or picture picked on its own. */
  picked(): number | null;
  setScale(id: number, scale: number): void;
  setLook(id: number, patch: Partial<FigureLook>): void;
  lookOf(id: number): FigureLook | undefined;
  setWrap(id: number, wrap: WrapKind | 'inline'): void;
  setFloat(id: number, fl: Float): void;
  setBoxWidth(id: number, w: number): void;
  setFill(id: number, fill: string | undefined): void;
}

const PLACES: [NumberPlace, string][] = [
  ['none', 'None'], ['footer-center', 'Bottom, center'], ['footer-right', 'Bottom, right'], ['footer-left', 'Bottom, left'],
  ['header-right', 'Top, right'], ['header-center', 'Top, center'], ['header-left', 'Top, left'],
];

/** Lengths typed and shown in the panel (para-rows.ts). */
export { parseLength, showLength };

/** The settings boxes: each floats (opened from its ribbon group's corner button) or is pinned in the panel. */
export { DOC_BOXES, docBoxPrefs, parseDocPins, type DocBoxKey } from './mode-prefs';
import { DOC_BOXES, docBoxPrefs, type DocBoxKey } from './mode-prefs';
import { scrollToItem } from './motion';
import { pictureScale } from '../document/picture-scale';
const BOX_TITLES: Record<DocBoxKey, string> = { para: 'Paragraph', style: 'Style', page: 'Page Setup', hf: 'Header, Footer and Page Numbers' };

export class DocPanel {
  private kit: PanelFields;
  private fields: PanelFields['fields'];
  private updatePara: () => void = () => {};
  private sections: Record<'para' | 'style' | 'page' | 'hf' | 'figure', HTMLElement>;
  private styleTitle!: HTMLElement;
  private figureInfo!: HTMLElement;
  /** The "i" on the Figure heading, saying how to work with the kind of figure picked. */
  private figureTip: HTMLElement | null = null;
  private figButtons!: HTMLElement;
  private floats = {} as Record<DocBoxKey, FloatBox>;
  private emptyNote: HTMLElement;

  constructor(private body: HTMLElement, private host: DocPanelHost) {
    this.kit = new PanelFields(() => this.host.focus());
    this.fields = this.kit.fields;
    const sec = (title: string, box?: DocBoxKey) => {
      const s = document.createElement('div');
      s.className = 'dp-section';
      const h = document.createElement('h3');
      const t = document.createElement('span');
      t.textContent = title;
      h.append(t);
      if (box) {
        const unpin = document.createElement('button');
        unpin.type = 'button';
        unpin.className = 'dp-unpin';
        unpin.innerHTML = PINNED_ICON;
        unpin.title = 'Unpin: return to opening from its ribbon button';
        unpin.addEventListener('click', () => this.pin(box, false));
        h.append(unpin);
        this.floats[box] = new FloatBox(title, () => this.pin(box, true));
      }
      s.append(h);
      body.append(s);
      return s;
    };
    this.sections = { figure: sec('Figure'), para: sec(BOX_TITLES.para, 'para'), style: sec(BOX_TITLES.style, 'style'), page: sec(BOX_TITLES.page, 'page'), hf: sec(BOX_TITLES.hf, 'hf') };
    this.styleTitle = this.sections.style.querySelector('h3 > span')!;
    this.emptyNote = document.createElement('p');
    this.emptyNote.className = 'muted small dp-note';
    // (UI rule 2: the how-to sits behind an "i", not on lines of its own)
    this.emptyNote.textContent = 'Nothing pinned here.';
    addInfo(this.emptyNote, 'The Paragraph, Style, Page Setup and Header settings open from the Dialog Box Launcher, the small arrow in the corner of each of their ribbon groups. Pin one with its pin button to keep it here.');
    body.append(this.emptyNote);
    this.buildFigure();
    this.buildPara();
    this.buildStyle();
    this.buildPage();
    this.buildHeaderFooter();
    this.placeBoxes();
  }

  // ---------------------------------------------------------------- the boxes

  /** Pinned boxes go in the panel (in a fixed order), the others into their floating windows. */
  placeBoxes(): void {
    for (const k of DOC_BOXES) {
      const pinned = docBoxPrefs.pinned.includes(k);
      const sec = this.sections[k];
      sec.classList.toggle('dp-pinned', pinned);
      if (pinned) { this.body.append(sec); this.floats[k].close(); }
      else this.floats[k].body.append(sec);
    }
    this.body.append(this.emptyNote);
    this.emptyNote.hidden = docBoxPrefs.pinned.length > 0;
  }

  /** Pin a box to the panel, or unpin it (it then floats, open, so it doesn't vanish). */
  pin(key: DocBoxKey, on: boolean): void {
    const was = this.floats[key].open;
    docBoxPrefs.pinned = on ? [...new Set([...docBoxPrefs.pinned, key])] : docBoxPrefs.pinned.filter((k) => k !== key);
    this.placeBoxes();
    if (on) this.reveal(key);
    else if (!was) this.floats[key].show();
    this.update();
    docBoxPrefs.changed?.();
  }

  /** Open a box (a ribbon group's corner button): float it, or show it in the panel when pinned there. */
  open(key: DocBoxKey, near?: HTMLElement | null, focus?: string): void {
    const sec = this.sections[key];
    if (docBoxPrefs.pinned.includes(key) && sec.offsetParent !== null) this.reveal(key);
    else {
      // pinned but the panel is folded away: float it this time
      if (sec.parentElement !== this.floats[key].body) this.floats[key].body.append(sec);
      this.update();
      this.floats[key].show(near);
    }
    if (focus) this.fields.get(focus)?.focus();
  }

  /** Close the floating boxes (another kind of tab is showing). */
  closeBoxes(): void {
    for (const k of DOC_BOXES) this.floats[k].close();
  }

  isOpen(key: DocBoxKey): boolean {
    return this.floats[key].open;
  }

  private reveal(key: DocBoxKey): void {
    const sec = this.sections[key];
    scrollToItem(sec);
    sec.classList.remove('dp-flash');
    void sec.offsetWidth;
    sec.classList.add('dp-flash');
  }

  // ---------------------------------------------------------------- building

  private row(sec: HTMLElement, label: string, el: HTMLElement, title?: string): void { this.kit.row(sec, label, el, title); }
  private check(sec: HTMLElement, key: string, label: string, on: (v: boolean) => void, title?: string): void { this.kit.check(sec, key, label, on, title); }
  /**
   * A text field that acts on Enter or when left; Escape goes back to the document. After a value
   * is typed the field shows what the document now has: a value it can't take (0 for Size, "abc")
   * is not kept in the box, and one taken in part (-5 for Space before, which is 0) shows what was taken.
   */
  private input(key: string, on: (v: string) => void, opts: { list?: string; placeholder?: string } = {}): HTMLInputElement {
    return this.kit.input(key, (v) => {
      try { on(v); } finally { this.kit.reshow(key, () => this.update()); }
    }, opts);
  }
  /** A list of choices; one the document didn't take goes back to what it has. */
  private select(key: string, options: [string, string][], on: (v: string) => void): HTMLSelectElement {
    return this.kit.select(key, options, (v) => { try { on(v); } finally { this.kit.reshow(key, () => this.update()); } });
  }
  private buttons(sec: HTMLElement, list: [string, string, () => void][]): HTMLElement { return this.kit.buttons(sec, list); }

  /** Change the document as one undo step. */
  private change(kind: string, f: (t: DocText) => DocText): void {
    const file = this.host.file();
    if (!file) return;
    const run = () => file.ed.update(f(file.t), kind);
    if (file.box && / Style$/.test(kind) && this.host.styleChange) this.host.styleChange(run);
    else if (file.box && this.host.hfChange) this.host.hfChange(run);
    else run();
  }

  private buildFigure(): void {
    const s = this.sections.figure;
    this.figureInfo = document.createElement('p');
    this.figureInfo.className = 'muted small dp-note';
    s.append(this.figureInfo);
    this.figureTip = addInfo(s.querySelector('h3'), ' ');
    this.row(s, 'Size (%)', this.input('fig-scale', (v) => {
      const id = this.host.picked();
      const n = Number(v.replace('%', ''));
      // (not a number, or too large to be one, isn't taken; below 5%, the least dragging its handles gives, is 5%)
      if (id !== null && Number.isFinite(n) && n > 0) this.host.setScale(id, Math.min(10000, Math.max(5, n)) / 100);
    }), 'Its own size is 100%. A figure wider than the space between the margins is made to fit.');
    this.row(s, 'Width (in)', this.input('fig-width', (v) => {
      const id = this.host.picked();
      const n = fieldLength(v, lengthUnit());
      if (id !== null && n !== null && n > 0) this.host.setBoxWidth(id, n);
    }), 'The text box\'s width; it grows down to fit its text');
    const fill = document.createElement('input');
    fill.type = 'color';
    fill.addEventListener('change', () => { const id = this.host.picked(); if (id !== null) this.host.setFill(id, fill.value); this.host.focus(); });
    this.fields.set('fig-fill', fill);
    this.row(s, 'Fill', fill, 'The text box\'s background');
    this.buttons(s, [['No Fill', 'No fill: a transparent text box', () => { const id = this.host.picked(); if (id !== null) this.host.setFill(id, undefined); }]]).dataset.key = 'fig-nofill';
    // where it sits: in the line, or on the page with the text wrapping round it
    this.row(s, 'Wrap text', this.select('fig-wrap', [['inline', 'In Line with Text'], ['square', 'Square'], ['topBottom', 'Top and Bottom'], ['behind', 'Behind Text'], ['front', 'In Front of Text']], (v) => {
      const id = this.host.picked();
      if (id !== null) this.host.setWrap(id, v as WrapKind | 'inline');
    }), 'In the line like a letter, or on the page with the text going around it (or under or over it). Drag it on the page to move it');
    const fl = (patch: Partial<Float>) => {
      const id = this.host.picked();
      const f = this.host.file();
      const cur = id !== null ? floatOf(f?.t.objects[id]) : undefined;
      if (id !== null && cur) this.host.setFloat(id, { ...cur, ...patch });
    };
    // Across and Down: a group's other figures move as far as the one picked, as when it is dragged
    const move = (axis: 'x' | 'y', to: number) => {
      const id = this.host.picked();
      const f = this.host.file();
      const cur = id !== null ? floatOf(f?.t.objects[id]) : undefined;
      if (!f || id === null || !cur) return;
      const others = groupOf(f.t, id).filter((x) => x !== id);
      const by = to - (axis === 'x' ? this.across(f, id, cur).x : cur.y);
      if (!others.length) { fl(axis === 'x' ? { x: to, align: undefined } : { y: to }); return; }
      if (!by) return;
      this.change('Move', (t) => withFloats(t, [id, ...others].map((x): [number, Partial<Float>] => {
        const g = floatOf(t.objects[x])!;
        return [x, axis === 'x' ? { x: x === id ? to : this.across(f, x, g).x + by, align: undefined } : { y: x === id ? to : g.y + by }];
      })));
    };
    this.row(s, 'Across (in)', this.input('fig-x', (v) => { const n = fieldLength(v, lengthUnit()); if (n !== null) move('x', n); }), 'From the left of the margin (or of the page)');
    this.row(s, '… from', this.select('fig-xfrom', [['margin', 'Margin'], ['page', 'Page']], (v) => this.refrom('x', v)));
    this.row(s, 'Down (in)', this.input('fig-y', (v) => { const n = fieldLength(v, lengthUnit()); if (n !== null) move('y', n); }), 'From the top of its paragraph (it moves with that text), of the margin, or of the page');
    this.row(s, '… from', this.select('fig-yfrom', [['para', 'Paragraph'], ['margin', 'Margin'], ['page', 'Page']], (v) => this.refrom('y', v)));
    this.row(s, 'Text gap (pt)', this.input('fig-gap', (v) => { const n = fieldLength(v, 'pt'); if (n !== null) fl({ gap: Math.max(0, n), gapTop: undefined, gapBottom: undefined, gapRight: undefined }); }), `Room kept between it and the text around it (Word's is ${FLOAT_GAP} pt)`);
    const look = (patch: Partial<FigureLook>) => { const id = this.host.picked(); if (id !== null) this.host.setLook(id, patch); };
    this.row(s, 'Frame (pt)', this.input('fig-frame', (v) => {
      const n = v.trim() === '' || /^none$/i.test(v.trim()) ? 0 : parseLength(v, 'pt');
      if (n !== null) look({ frame: n > 0 ? Math.min(n, 20) : undefined });
    }, { list: 'dp-frames', placeholder: 'None' }), 'A line around it, this many points wide (0.5 is a hairline, 0.75 thin, 1.5 medium, 3 thick). Clear it for none');
    const frames = document.createElement('datalist');
    frames.id = 'dp-frames';
    for (const v of ['0.5', '0.75', '1', '1.5', '2.25', '3']) frames.append(new Option(v));
    s.append(frames);
    const fc = document.createElement('input');
    fc.type = 'color';
    fc.addEventListener('change', () => { look({ frameColor: fc.value.toLowerCase() === '#000000' ? undefined : fc.value }); this.host.focus(); });
    this.fields.set('fig-frame-colour', fc);
    this.row(s, 'Frame color', fc);
    this.row(s, 'Shadow', this.select('fig-shadow', [['none', 'None'], ['soft', 'Soft'], ['hard', 'Sharp']], (v) => look({ shadow: v === 'none' ? undefined : v as 'soft' | 'hard' })),
      'Down and to the right; the figure gets a white background so the shadow is a box\'s');
    this.figButtons = this.buttons(s, [
      ['Edit Drawing', 'Change it with the drawing tools (or double-click it)', () => { const id = this.host.picked(); if (id !== null) this.host.editFigure(id); }],
      ['Own Size', 'Back to 100%', () => { const id = this.host.picked(); if (id !== null) this.host.setScale(id, 1); }],
      ['Picture Format…', 'Brightness, contrast, sharpen, recolor, transparency, Remove Background, crop to a shape or proportions', () => this.host.run('picture-format')],
    ]);
  }

  /** Measure a floating figure's place from somewhere else, keeping it where it is on the page. */
  private refrom(axis: 'x' | 'y', from: string): void {
    const id = this.host.picked();
    const f = this.host.file();
    const cur = id !== null ? floatOf(f?.t.objects[id]) : undefined;
    if (!f || id === null || !cur) return;
    // (the printed pages, whatever view shows: a view without pages has one long page of its own)
    const lay = f.printLayout();
    const placed = lay.objects.find((o) => o.id === id);
    if (!placed) return;
    // the margins of the page the figure is on (its section's own), as the layout measures them
    const pg = lay.pages[placed.page]?.setup ?? f.t.page;
    const pageTop = lay.pages[placed.page]?.top ?? 0;
    if (axis === 'x') {
      const at = this.across(f, id, cur);
      const abs = cur.xFrom === 'page' ? at.x : at.x + pg.left;
      this.host.setFloat(id, { ...at, xFrom: from === 'page' ? 'page' : undefined, x: from === 'page' ? abs : abs - pg.left });
      return;
    }
    const at = [...lay.paraTops.entries()].find(([, t]) => t.page === placed.page);
    // y on the page, then from the new place
    const at0 = (() => {
      if (cur.yFrom === 'page') return cur.y;
      if (cur.yFrom === 'margin') return cur.y + pg.top;
      const para = this.anchorPara(f, id);
      const top = para !== null ? floatTop(lay, para, id) : at?.[1];
      return (top ? top.y - pageTop : pg.top) + cur.y;
    })();
    if (from === 'page') this.host.setFloat(id, { ...cur, yFrom: 'page', y: at0 });
    else if (from === 'margin') this.host.setFloat(id, { ...cur, yFrom: 'margin', y: at0 - pg.top });
    else {
      const para = this.anchorPara(f, id);
      const top = para !== null ? floatTop(lay, para, id) : null;
      this.host.setFloat(id, { ...cur, yFrom: undefined, y: at0 - (top ? top.y - pageTop : pg.top) });
    }
  }

  /** A floating figure's place with its `x` where it is shown: one lined up in the margins or on the page keeps an old one. */
  private across(f: DocFile, id: number, fl: Float): Float {
    if (!fl.align) return fl;
    const lay = f.layout();
    const placed = lay.objects.find((o) => o.id === id);
    const [l, , r] = lookExtent(lookOf(f.t.objects[id]));
    const page = (placed ? lay.pages[placed.page]?.setup : undefined) ?? f.t.page;
    return unaligned(fl, (lay.sizes.get(id)?.w ?? 0) + l + r, page);
  }

  /** The paragraph a floating figure belongs to (where its character is). */
  private anchorPara(f: DocFile, id: number): number | null {
    let at = 0;
    for (const r of f.t.runs) {
      if (r.obj === id) return f.ed.text.slice(0, at).split('\n').length - 1;
      at += r.text.length;
    }
    return null;
  }

  private buildPara(): void {
    const s = this.sections.para;
    const paras = (patch: Parameters<DocFile['ed']['setSelectedParas']>[0], kind = 'para') => { if (!this.host.onBlock?.((ed) => ed.setSelectedParas(patch, kind))) this.host.file()?.textEd.setSelectedParas(patch, kind); };
    this.row(s, 'Style', this.select('p-style', [], (id) => {
      const f = this.host.file();
      if (!f) return;
      const [a, b] = wholeLines(f.t, ...f.ed.selectedParas());
      this.change('Style', (t) => setParaStyle(t, a, b, id));
    }), 'Normal, headings, and Caption (Home ▸ Styles); edit style formatting below');
    // Word's Paragraph settings, shared with the SI's Live Preview (para-rows.ts)
    this.updatePara = buildParaRows(s, this.kit, {
      para: () => this.host.file()?.textEd.currentPara() ?? null,
      all: () => this.host.pickedParas?.() ?? [],
      apply: (patch, kind) => paras(patch, kind),
      indentsOk: (patch) => { const f = this.host.file(); return !f || this.indentsOk(f, patch); },
    }, { colBreak: true, linesId: 'dp-lines' });
  }

  private buildStyle(): void {
    const s = this.sections.style;
    const note = document.createElement('p');
    note.className = 'muted small dp-note';
    note.textContent = 'Changes here update every paragraph using this style and the styles based on it, except manually formatted text.';
    addInfo(s.querySelector(':scope > h3 > span'), note.textContent);
    const set = (patch: Partial<NamedStyle>) => {
      const f = this.host.file();
      if (!f) return;
      const cur = styleOf(f.t, f.ed.currentPara());
      this.change('Change Style', (t) => changeStyle(t, { ...cur, ...patch }));
    };
    const indent = (patch: Pick<Partial<NamedStyle>, 'indent' | 'firstLine'>) => {
      const f = this.host.file();
      if (!f) return;
      const cur = styleOf(f.t, f.ed.currentPara());
      // (in the section the caret is in, and in every other that the style is used in, or one based on it that changes too)
      const secs = sectionsOf(f.t), next = { ...cur, ...patch };
      let ok = indentsFit(this.columnRoom(this.section(f.t, secs).page), cur, next);
      if (ok && secs.length > 1) {
        const then = changeStyle(f.t, next), seen = new Set<string>();
        ok = f.t.paras.every((p, i) => {
          const sec = sectionAt(secs, i), was = styleOf(f.t, p), now = styleOf(then, p), key = `${secs.indexOf(sec)} ${was.id}`;
          if (seen.has(key)) return true;
          seen.add(key);
          return (was.indent === now.indent && was.firstLine === now.firstLine) || indentsFit(this.columnRoom(sec.page), was, now);
        });
      }
      if (ok) set(patch);
    };
    this.row(s, 'Font', this.input('s-font', (v) => { if (v.trim()) set({ font: v.trim() }); }, { list: 'ci-fonts' }));
    this.row(s, 'Size (pt)', this.input('s-size', (v) => {
      const pt = parseLength(v, 'pt');
      // (to the half point, as Word's files keep sizes)
      const n = pt === null ? 0 : Math.round(pt * 2) / 2;
      if (n > 0 && n <= 1638) set({ size: n });
    }));
    this.check(s, 's-bold', 'Bold', (v) => set({ bold: v }));
    this.check(s, 's-italic', 'Italic', (v) => set({ italic: v }));
    const colour = document.createElement('input');
    colour.type = 'color';
    colour.addEventListener('change', () => { set({ color: colour.value.toLowerCase() === '#000000' ? undefined : colour.value }); this.host.focus(); });
    this.fields.set('s-colour', colour);
    this.row(s, 'Color', colour);
    this.row(s, 'Alignment', this.select('s-align', ALIGNS, (v) => set({ align: v as Justify })));
    this.row(s, 'Space before (pt)', this.input('s-before', (v) => { const n = fieldLength(v, 'pt'); if (n !== null) set({ spaceBefore: Math.max(0, n) }); }));
    this.row(s, 'Space after (pt)', this.input('s-after', (v) => { const n = fieldLength(v, 'pt'); if (n !== null) set({ spaceAfter: Math.max(0, n) }); }));
    this.row(s, 'Line spacing', this.input('s-line', (v) => { const n = Number(v); if (n > 0 && n <= 10) set({ line: n }); }, { list: 'dp-lines' }));
    this.row(s, 'Indent (in)', this.input('s-indent', (v) => { const n = fieldLength(v, lengthUnit()); if (n !== null) indent({ indent: n }); }));
    this.row(s, 'First line (in)', this.input('s-first', (v) => { const n = fieldLength(v, lengthUnit()); if (n !== null) indent({ firstLine: n }); }));
    this.check(s, 's-keep', 'Keep with next', (v) => set({ keepNext: v }));
    this.buttons(s, [
      ['Match This Paragraph', 'Update the style to match the current paragraph (and update all other paragraphs using this style)', () => this.matchParagraph()],
      ['Reset Style', 'Restore the style to its default formatting', () => {
        const f = this.host.file();
        if (!f) return;
        const cur = styleOf(f.t, f.ed.currentPara());
        const all = defaultStyles(), orig = Object.hasOwn(all, cur.id) ? all[cur.id] : undefined;
        if (orig) this.change('Reset Style', (t) => changeStyle(t, orig));
      }],
    ]);
  }

  /** Word's "Update Heading 1 to Match Selection": the style takes the look of the paragraph the caret is in. */
  private matchParagraph(): void {
    const f = this.host.file();
    if (!f) return;
    const ed = f.ed;
    const p = ed.currentPara();
    const cur = styleOf(f.t, p);
    const look = ed.currentStyle();
    const next: NamedStyle = {
      ...cur,
      font: look.font ?? cur.font,
      size: look.size ?? cur.size,
      bold: !!look.bold,
      italic: !!look.italic,
      color: look.color,
      align: p.align ?? 'left',
      spaceBefore: p.spaceBefore ?? 0,
      spaceAfter: p.spaceAfter ?? 0,
      line: p.line ?? 1,
      indent: p.indent ?? 0,
      firstLine: p.firstLine ?? 0,
      keepNext: !!p.keepNext,
      keepLines: p.keepLines,
      noWidow: p.noWidow,
      rtl: p.rtl,
      border: cleanBorders(p.border),
      shade: p.shade,
    };
    this.change('Change Style', (t) => changeStyle(t, next));
  }

  /** The section the caret is in (sections have their own page setup, header and footer). */
  private section(t: DocText, secs = sectionsOf(t)): Section {
    const f = this.host.file();
    // typing into a header or footer: the section of the page it is on (the body's caret may be in
    // another; a header kept from the section before, Link to Previous, belongs to that one, but
    // the page's own paper and margins are this section's)
    const hf = f?.box?.hf;
    if (hf) return secs[f!.layout().pages[hf.page]?.section ?? hf.section] ?? secs[0];
    return sectionAt(secs, f ? paraAt(f.ed.text, f.ed.focus) : 0);
  }

  /** Whether these indents leave each selected paragraph room for its text where it is. */
  indentsOk(f: DocFile, patch: Partial<ParaStyle>): boolean {
    return this.indentRoom(f, () => patch).every(Boolean);
  }

  /** For each selected paragraph (each of every cell dragged across), whether its new indents leave room for its text where it is: a column, or the table cell, text box, note, header or footer typed into. */
  indentRoom(f: DocFile, patch: (p: ParaStyle) => Partial<ParaStyle>): boolean[] {
    const fits = (width: number | null, paras: ParaStyle[]) => paras.map((p) => width === null || indentsFit(width, p, { ...p, ...patch(p) }));
    const block = this.host.block?.(), o = block ? f.t.objects[block.id] : undefined;
    if (block && o?.kind === 'table') {
      return block.cells.flatMap(({ r, c }) => { const x = o.table.rows[r][c]; return fits(this.cellRoom(f, block.id, r, c), fitParas(x.paras, paraCount(rt.plainText(x.runs)))); });
    }
    const ed = f.textEd, [a, b] = ed.selectedParas(), paras = fitParas(ed.t.paras, paraCount(ed.text)).slice(a, b + 1);
    if (f.box) return fits(this.textRoom(f), paras);
    // (each in the columns of the section it is in: a selection can go over several)
    const secs = sectionsOf(f.t);
    return paras.flatMap((p, i) => fits(this.columnRoom(sectionAt(secs, a + i).page), [p]));
  }

  /** How wide the text typed into is: the column's, or the table cell's, text box's, note's, header's or footer's. */
  private textRoom(f: DocFile): number {
    const b = f.box, o = b ? f.t.objects[b.id] : undefined;
    if (b?.hf) { const p = this.section(f.t).page; return Math.max(MIN_TEXT, p.w - p.left - p.right); }
    const cell = b?.cell ? this.cellRoom(f, b.id, b.cell.r, b.cell.c) : null;
    if (cell !== null) return cell;
    if (b && o?.kind === 'textbox') return o.w - 2 * BOX_PAD.x;
    if (b && o?.kind === 'note') return f.layout().notes.get(b.id)?.w ?? f.layout().textW;
    return this.columnRoom(this.section(f.t).page);
  }

  /** How wide the text of a table's cell is; null when it isn't on the pages. */
  private cellRoom(f: DocFile, id: number, r: number, c: number): number | null {
    const o = f.t.objects[id], tb = f.layout().tables.get(id), m = tb?.pads[r]?.[c];
    return o?.kind === 'table' && tb && m ? tb.xs[c + spanOf(o.table, r, c)] - tb.xs[c] - m.left - m.right : null;
  }

  /** How wide a column is on a page set up so. */
  private columnRoom(p: PageSetup): number {
    const w = p.w - p.left - p.right;
    // (with the space as it is set: columnsOf narrows one that leaves no room, and never gives less than it lays text out in)
    const { n } = columnsOf(p, w), gap = n > 1 ? Math.max(0, p.colGap ?? COL_GAP) : 0;
    return (w - gap * (n - 1)) / n;
  }

  /** Change the section the caret is in (or, for the page setup, every section when Apply to says so). */
  private changeSec(kind: string, patch: (s: Section) => SectionPatch, all = false): void {
    // (the section worked out now: a header being typed in is finished before the change)
    const file = this.host.file();
    if (!file) return;
    const index = this.section(file.t).index;
    this.change(kind, (t) => (all ? changeAllSections(t, patch) : changeSection(t, index, patch(sectionsOf(t)[index] ?? this.section(t)))));
  }

  /** Notes saying which section the page setup and the header and footer are for (when there are several). */
  private secNotes: HTMLElement[] = [];

  private secNote(s: HTMLElement): void {
    const p = document.createElement('p');
    p.className = 'muted small dp-note';
    p.hidden = true;
    s.append(p);
    this.secNotes.push(p);
  }

  private buildPage(): void {
    const s = this.sections.page;
    this.secNote(s);
    this.row(s, 'Apply to', this.select('pg-apply', [['section', 'This section'], ['all', 'Whole document']], () => {}), 'With section breaks, each section has its own paper, margins and columns');
    const all = () => (this.fields.get('pg-apply') as HTMLSelectElement | undefined)?.value === 'all';
    const page = (change: Partial<PageSetup> | ((pg: PageSetup) => Partial<PageSetup>)) => {
      const patch = typeof change === 'function' ? change : () => change;
      const f = this.host.file();
      if (!f) return;
      const secs = sectionsOf(f.t);
      if (secs.every((x) => !Object.keys(patch(x.page)).length)) return;
      const why = (all() ? secs : [this.section(f.t, secs)]).map((x) => pageRefusal(x.page, { ...x.page, ...patch(x.page) })).find((x) => x);
      if (why) refuse(why);
      else this.changeSec('Page Setup', (x) => ({ page: { ...x.page, ...patch(x.page) } }), all());
    };
    // (the boxes go back to what the page has)
    const refuse = (why: string) => { this.host.flash?.(why, 6000); this.update(); };
    this.row(s, 'Paper', this.select('pg-size', [['letter', 'Letter (8.5 × 11 in)'], ['a4', 'A4 (21 × 29.7 cm)'], ['custom', 'Other size']], (v) => {
      const f = this.host.file();
      if (!f) return;
      const pg = this.section(f.t).page;
      const land = pg.w > pg.h;
      const size = v === 'a4' ? A4 : v === 'letter' ? LETTER : null;
      if (size) page(land ? { w: size.h, h: size.w } : { ...size });
    }));
    this.row(s, 'Orientation', this.select('pg-orient', [['portrait', 'Portrait'], ['landscape', 'Landscape']], (v) => {
      // (each section turned its own way, when applied to them all)
      page((pg) => ((v === 'landscape') !== (pg.w > pg.h) ? { w: pg.h, h: pg.w } : {}));
    }));
    const len = (key: keyof PageSetup, label: string, title?: string) =>
      this.row(s, label, this.input('pg-' + key, (v) => {
        const n = parseLength(v, lengthUnit());
        const paper = key === 'w' || key === 'h';
        if (n === null || n < 0) return;
        if (paper && (n < MIN_PAPER - 0.2 || n > MAX_PAPER + 0.01)) refuse(`A page can be ${inchesText(0.1)} to ${inchesText(22)} wide and high.`);
        // (the smallest and largest as the message rounds them)
        else page({ [key]: paper ? Math.min(MAX_PAPER, Math.max(MIN_PAPER, n)) : n });
      }), title);
    len('w', 'Width (in)');
    len('h', 'Height (in)');
    len('top', 'Top margin (in)');
    len('bottom', 'Bottom margin (in)');
    len('left', 'Left margin (in)');
    len('right', 'Right margin (in)');
    len('header', 'Header from top (in)', 'How far the header sits from the top of the page');
    len('footer', 'Footer from bottom (in)', 'How far the footer and page numbers sit from the bottom of the page');
    this.row(s, 'Columns', this.select('pg-cols', [['1', 'One'], ['2', 'Two'], ['3', 'Three'], ['4', 'Four']], (v) => page({ cols: Number(v) > 1 ? Number(v) : undefined })),
      'Text runs down one column, then the next (Layout ▸ Column Break starts the next one early)');
    this.row(s, 'Column spacing (in)', this.input('pg-colGap', (v) => {
      const n = fieldLength(v, lengthUnit());
      if (n === null || n < 0) return;
      // (with one column it is kept for when more are chosen: no wider than two columns have room for)
      const f = this.host.file();
      const wide = (x: Section) => n > (x.page.colGap ?? COL_GAP) && this.columnRoom({ ...x.page, cols: 2, colGap: n }) < MIN_TEXT;
      if (f && (all() ? sectionsOf(f.t) : [this.section(f.t)]).some(wide)) refuse(PAGE_NO_ROOM);
      else page({ colGap: Math.abs(n - COL_GAP) < 0.01 ? undefined : n });
    }),
      'Space between columns (Word\'s is 0.5 in, 1.27 cm)');
  }

  private buildHeaderFooter(): void {
    const s = this.sections.hf;
    this.secNote(s);
    const hf = (f: (h: HeaderFooter) => HeaderFooter) => this.changeSec('Header and Footer', (x) => ({ hf: f(x.hf) }));
    this.check(s, 'hf-link', 'Same as previous section', (v) => this.changeSec('Header and Footer', () => ({ linked: v })),
      'Word\'s Link to Previous: this section shows the header and footer of the one before. Turn it off to give this section its own');
    this.row(s, 'Page numbers', this.select('hf-numbers', PLACES, (v) => hf((h) => ({ ...h, numbers: v as NumberPlace }))));
    this.row(s, 'Before the number', this.input('hf-prefix', (v) => hf((h) => ({ ...h, prefix: v })), { placeholder: 'S for S1, S2…' }), 'Supporting Information pages are numbered S1, S2…: type S here');
    const FORMATS = ['decimal', 'lowerRoman', 'upperRoman', 'lowerLetter', 'upperLetter'] as const;
    this.row(s, 'Number format', this.select('hf-format', FORMATS.map((v) => [v, [1, 2, 3].map((n) => pageNumText(n, v)).join(', ')]), (v) => this.changeSec('Page Numbers', () => ({ format: v as Section['format'] }))),
      'Front matter is often numbered i, ii, iii, and the text after a section break 1, 2, 3');
    this.check(s, 'hf-continue', 'Continue from previous section', (v) => this.changeSec('Page Numbers', (x) => ({ restart: v ? undefined : x.restart ?? 1 })));
    this.row(s, 'First page number', this.input('hf-start', (v) => {
      // (0 is allowed, as in Word: the page after a cover is then 1; a box cleared or not a number goes back to what the section has)
      const n = Math.round(Number(v));
      if (v.trim() !== '' && Number.isFinite(n) && n >= 0) this.changeSec('Page Numbers', () => ({ restart: n }));
      else this.update();
    }));
    this.check(s, 'hf-first', 'Number the first page', (v) => this.changeSec('Header and Footer', (x) => numberFirstPage(x, v)), 'Leave off for a title page');
    // a first page and even pages of their own (Word's Different First Page and Different Odd & Even Pages)
    this.check(s, 'hf-diffFirst', 'Different first page', (v) => this.changeSec('Header and Footer', (x) => differentFirstPage(x, v)),
      'The first page of the section has its own header and footer (a title page\'s); "Number the first page" puts the number on it');
    this.check(s, 'hf-oddEven', 'Different odd and even pages', (v) => this.change('Header and Footer', (t) => setOddEven(t, v)),
      'For the whole document, as in Word: even pages have their own header and footer, and the page number on the other side (the outside edge of a bound thesis)');
    const note = document.createElement('p');
    note.className = 'dp-note';
    note.dataset.key = 'hf-rich';
    s.append(note);
    this.buttons(s, [
      ['Edit Header', 'Type into the header on the page (or double-click it)', () => this.host.run('header-edit')],
      ['Edit Footer', 'Type into the footer on the page (or double-click it)', () => this.host.run('footer-edit')],
    ]);
    this.buttons(s, [
      ['Picture…', 'Put a picture (a logo or crest) in the header or footer', () => this.host.run('hf-picture')],
      ['Plain Text', 'Remove pictures, tables, and formatting from this section\'s headers and footers', () => this.host.run('hf-plain')],
    ]);
  }

  // ---------------------------------------------------------------- showing the values

  /** Show the values for where the caret is (leaving alone the field being typed in). */
  update(): void {
    const f = this.host.file();
    if (!f) return;
    const t = f.t;
    const ed = f.textEd;
    // (not the field being typed in, unless it is being shown again after a value typed in it)
    const put = (key: string, v: string | boolean) => this.kit.put(key, v);
    // the figure picked
    const id = this.host.picked();
    this.sections.figure.hidden = id === null;
    if (id !== null) {
      const o = t.objects[id];
      const lay = f.layout();
      const sz = lay.sizes.get(id);
      const scale = o && (o.kind === 'drawing' || o.kind === 'picture') ? pictureScale(o.scale) : 1;
      const isBox = o?.kind === 'textbox', isInk = isInkObject(o);
      const fl = floatOf(o);
      const show = (key: string, on: boolean) => { const el = this.fields.get(key); const row = el?.closest('label'); if (row) row.style.display = on ? '' : 'none'; };
      show('fig-scale', !isBox);
      show('fig-width', isBox);
      show('fig-fill', isBox);
      const nofill = this.sections.figure.querySelector<HTMLElement>('[data-key="fig-nofill"]');
      if (nofill) nofill.style.display = isBox && !isInk ? '' : 'none';
      for (const k of ['fig-x', 'fig-xfrom', 'fig-y', 'fig-yfrom', 'fig-gap']) show(k, !!fl);
      const wrapSel = this.fields.get('fig-wrap') as HTMLSelectElement | undefined;
      const inl = wrapSel?.querySelector<HTMLOptionElement>('option[value="inline"]');
      if (inl) inl.disabled = isBox;
      put('fig-wrap', fl?.wrap ?? 'inline');
      if (isBox) { put('fig-width', showLength(o.w, lengthUnit())); put('fig-fill', o.fill ?? '#ffffff'); }
      if (fl) {
        put('fig-x', showLength(this.across(f, id, fl).x, lengthUnit()));
        put('fig-xfrom', fl.xFrom ?? 'margin');
        put('fig-y', showLength(fl.y, lengthUnit()));
        put('fig-yfrom', fl.yFrom ?? 'para');
        put('fig-gap', String(Math.round((fl.gap ?? FLOAT_GAP) * 10) / 10));
      }
      const fitted = sz && o?.kind === 'drawing' ? lay.textW < sz.w + 0.01 && scale > 0 : false;
      put('fig-scale', String(Math.round(scale * 1000) / 10));
      const lk = this.host.lookOf(id);
      put('fig-frame', lk?.frame ? String(lk.frame) : '');
      put('fig-frame-colour', lk?.frameColor ?? '#000000');
      put('fig-shadow', lk?.shadow ?? 'none');
      // how to work with it goes behind the "i" on the heading; the line keeps only the size
      if (this.figureTip) setInfo(this.figureTip, isInk ? 'A line of ink: drag it to move it. The Draw tab changes its color, thickness and transparency.' : isBox ? 'A text box: click inside it to type, drag its edge to move it.' : o?.kind === 'picture' ? '' : o?.kind === 'drawing' && o.contents.shapes.some((x) => x.diagram) ? 'A diagram: double-click it to change its text, layout or colors (Edit Drawing opens the drawing tools on it).' : 'A drawing: double-click it to change it with the drawing tools.');
      this.figureInfo.textContent = (o?.kind === 'picture' ? 'A picture. ' : '') + (sz ? `Shown ${showLength(sz.w, lengthUnit())} × ${showLength(sz.h, lengthUnit())} ${lengthUnit()}${fitted ? ', made smaller to fit between the margins' : ''}.` : '');
      const [edit, own, format] = this.figButtons.querySelectorAll('button');
      edit.style.display = o?.kind === 'drawing' ? '' : 'none';
      format.style.display = o?.kind === 'picture' && !o.chart ? '' : 'none';
      own.style.display = isBox ? 'none' : '';
    }
    // the paragraph
    const p = ed.currentPara();
    const st = styleOf(t, p);
    const sel = this.fields.get('p-style') as HTMLSelectElement;
    const ids = Object.keys(t.styles);
    if ([...sel.options].map((o) => o.value).join() !== ids.join()) sel.replaceChildren(...ids.map((k) => new Option(t.styles[k].name, k)));
    put('p-style', st.id);
    this.updatePara();
    // named styles belong to the document's own paragraphs: while a table cell, text box or note is
    // typed in, they are left alone (not applied to the paragraph that holds the box) until the text is clicked
    // (after the paragraph rows, which turn their whole section, Style box included, back on)
    const inBox = !!f.box;
    const why = 'Styles are for the text of the document: click it first (not inside a table cell, text box or note)';
    for (const [k, el] of this.fields) if (k === 'p-style' || k.startsWith('s-')) { (el as HTMLInputElement).disabled = inBox; el.title = inBox ? why : ''; }
    this.sections.style.querySelectorAll('button').forEach((b) => { b.disabled = inBox; });
    // its style
    this.styleTitle.textContent = `Style: ${st.name}`;
    this.floats.style.title = `Style: ${st.name}`;
    put('s-font', st.font);
    put('s-size', String(st.size));
    put('s-bold', st.bold);
    put('s-italic', st.italic);
    put('s-colour', st.color ?? '#000000');
    put('s-align', st.align);
    put('s-before', showLength(st.spaceBefore, 'pt'));
    put('s-after', showLength(st.spaceAfter, 'pt'));
    put('s-line', String(st.line));
    put('s-indent', showLength(st.indent, lengthUnit()));
    put('s-first', showLength(st.firstLine, lengthUnit()));
    put('s-keep', st.keepNext);
    // the section the caret is in: its page and its header and footer
    const secs = sectionsOf(t);
    const sec = this.section(t, secs);
    for (const n of this.secNotes) {
      n.hidden = secs.length < 2;
      n.textContent = `Section ${sec.index + 1} of ${secs.length} (the one the cursor is in).`;
    }
    const showRow = (key: string, on: boolean) => { const row = this.fields.get(key)?.closest('label'); if (row) (row as HTMLElement).style.display = on ? '' : 'none'; };
    showRow('pg-apply', secs.length > 1);
    showRow('hf-link', sec.index > 0);
    showRow('hf-continue', sec.index > 0);
    showRow('hf-start', sec.index === 0 || sec.restart !== undefined);
    const pg = sec.page;
    const same = (a: { w: number; h: number }) => (Math.abs(pg.w - a.w) < 0.5 && Math.abs(pg.h - a.h) < 0.5) || (Math.abs(pg.w - a.h) < 0.5 && Math.abs(pg.h - a.w) < 0.5);
    put('pg-size', same(LETTER) ? 'letter' : same(A4) ? 'a4' : 'custom');
    put('pg-orient', pg.w > pg.h ? 'landscape' : 'portrait');
    for (const k of ['w', 'h', 'top', 'bottom', 'left', 'right', 'header', 'footer'] as const) put('pg-' + k, showLength(pg[k], lengthUnit()));
    put('pg-cols', String(pg.cols ?? 1));
    put('pg-colGap', showLength(pg.colGap ?? COL_GAP, lengthUnit()));
    // header and footer
    const hf = sec.hf;
    put('hf-link', sec.linked);
    put('hf-format', sec.format);
    put('hf-continue', sec.restart === undefined);
    put('hf-numbers', hf.numbers);
    put('hf-prefix', hf.prefix);
    put('hf-start', String(sec.restart ?? 1));
    put('hf-first', hf.onFirst);
    put('hf-diffFirst', !!hf.firstPage);
    put('hf-oddEven', hasOddEven(t));
    const rich = Object.keys(hf.bodies ?? {});
    const note = this.sections.hf.querySelector<HTMLElement>('[data-key="hf-rich"]');
    if (note) {
      const names: Record<string, string> = { header: 'header', footer: 'footer', firstHeader: 'first page header', firstFooter: 'first page footer', evenHeader: 'even page header', evenFooter: 'even page footer' };
      note.hidden = !rich.length;
      note.textContent = rich.length ? `The ${rich.map((k) => names[k] ?? k).join(', ')} ${rich.length > 1 ? 'have' : 'has'} pictures, tables or formatting (from Word, or a picture added here), shown and saved as is. Plain Text reverts to text.` : '';
    }
  }
}

