// File > Print (Ctrl+P) and Print Preview: one screen over the whole window, as Word's and Excel's
// Print page, with the choices down the left and the pages as they will print on the right. The
// preview is made by the same steps as the printout (the mode's pages, the pages picked, laid out
// on the paper, the colors and the pictures), so what it shows is what prints.

import { invoke, isTauri } from '@tauri-apps/api/core';
import { addInfo } from './info-tip';
import { PAPERS, defaultPaper } from '../print-layout';
import { cleanOptions, layOutSheets, pickPages, sheetLayout, type LogicalPage, type PrintMode, type PrintOptions, type SheetLayout } from '../print-job';
import { recolorMarkup } from '../print-color';
import { forgetPictures, picturesForPrint } from './print-pictures';
import type { PageSetup, PaperName } from '../sheet/page-setup';
import { DEFAULT_MARGINS, SHEET_PAPERS, paperFromFile } from '../sheet/page-setup';
import { inchesRead, inchesShown, inchesStep, inchesText, lengthUnit } from './length-unit';

/** The pages a mode makes for the choices (at their own size), and what goes with them. */
export interface PrintJob {
  pages: LogicalPage[];
  /** The page the screen opens on (the one with the caret, the current slide). */
  current?: number;
  /** The paper the file is set up for, when it isn't the pages' own size (a drawing's). */
  setupPaper?: { w: number; h: number };
  /** The pages have margins of their own (a drawing's page grid). */
  ownMargins?: boolean;
  /** Said beside the page count (cropped pictures left out). */
  note?: string;
}

/** Spreadsheet mode: its page setup, changed in the sheet itself (one undo step each, saved in the file). */
export interface SheetControls {
  setup(): PageSetup | null;
  set(label: string, patch: Partial<PageSetup>): void;
  marginPreset(): 'normal' | 'wide' | 'narrow' | null;
  margins(k: 'normal' | 'wide' | 'narrow'): void;
  customMargins(): Promise<void>;
  scalingNow(): 'none' | 'page' | 'columns' | 'rows' | null;
  scaling(how: 'none' | 'page' | 'columns' | 'rows'): void;
  customScaling(): Promise<void>;
  /** Print Titles: the rows and columns repeated on every page. */
  titles(): Promise<void>;
  readonly hasArea: boolean;
  /** How many sheets the workbook has. */
  sheets: number;
}

/** What the screen prints: the tab's mode, and how its pages are made. */
export interface PrintSource {
  mode: PrintMode;
  /** The file's name, for the screen's title. */
  title: string;
  /** Presentation: the range counts slides, and the pages are made for the slides picked. */
  slides?: { count: number; current: number; hidden: number; comments: number; /** The slides selected in the slide list (0-based). */ selected?: number[] };
  /** Something is selected that Print Selection can print by itself. */
  hasSelection?: boolean;
  /** Document: whether there are tracked changes, which Print Markup shows or leaves out. */
  hasChanges?: boolean;
  /** A drawing on pages (Canvas mode's page grid): Print Layout offers each page, or the whole drawing. */
  pageGrid?: boolean;
  /** Spreadsheet mode: what can print and its page setup. */
  sheet?: SheetControls;
  /** Choices saved in the file itself, used in place of those last used in the mode. */
  fileOptions?: Partial<PrintOptions>;
  /** Save the choices in the file, on printing (one undo step). */
  keep?(o: PrintOptions): void;
  /** The pages for the choices; for slides, `slides` is the slides picked (0-based). */
  make(o: PrintOptions, slides?: number[]): Promise<PrintJob | { error: string }>;
  /** Which choices change the pages made (the rest only lay them out): a key, so they're made once for those. */
  makeKey(o: PrintOptions): string;
  /** Page Setup… (the mode's own window). */
  pageSetup?(): void | Promise<void>;
  /** Page Setup… is in the window behind (a panel), so the screen closes for it. */
  pageSetupLeaves?: boolean;
}

/** What the printer is given, with the pages. */
export interface PrintDevice {
  printer?: string;
  copies: number;
  collate: boolean;
  duplex: 'one' | 'long' | 'short';
  color: 'color' | 'gray';
}

export interface PrintScreenHost {
  print(what: { pages: string[]; w: number; h: number }, device: PrintDevice): void | Promise<void>;
  flash(msg: string, ms?: number): void;
}

const STORE = 'ci-print-';
const onWindowsApp = () => isTauri() && /Windows/.test(navigator.userAgent);

/** The choices last used in a mode (kept in the app's storage). */
function stored(mode: PrintMode): PrintOptions {
  let raw: unknown = null;
  try { raw = JSON.parse(localStorage.getItem(STORE + mode) ?? 'null'); } catch { /* none kept */ }
  return cleanOptions(mode, raw);
}
function store(mode: PrintMode, o: PrintOptions): void {
  const { range: _r, which: _w, copies: _c, parity: _p, ...keep } = o;
  try { localStorage.setItem(STORE + mode, JSON.stringify(keep)); } catch { /* not kept */ }
}

/** The most pages of a workbook made at once: a print area can reach far past what is in use, to a million rows. */
const MAX_SHEET_PAGES = 2000;
/** And the most cells on them: at 10% scale, or with thousands of rows of titles repeated, a page can hold a great many. */
const MAX_SHEET_CELLS = 1_000_000;

/** Whether odd and even count slides (a slide's own number), not the pages printed (handouts, the outline). */
const bySlide = (o: PrintOptions) => o.slideLayout === '1' || o.slideLayout === 'notes';

interface SheetFrom { place: number; page: LogicalPage }

/** The sheets as they print: the pages picked, on the paper, in the colors chosen (pictures apart). */
export function sheetsOf(job: PrintJob, o: PrintOptions, src: Pick<PrintSource, 'slides' | 'sheet'>): { pages: string[]; w: number; h: number; scale: number; layout: SheetLayout | null; /** The first page on each sheet, and its place among the pages made. */ from: SheetFrom[]; /** Said beside the page count. */ note: string } | { error: string } {
  let places = job.pages.map((_p, i) => i);
  // (slides were picked when the pages were made; a sheet's choices are its own page setup)
  if (!src.slides) {
    // (what is selected was made by itself: all its pages)
    const got = pickPages(places.length, o, job.current ?? 0);
    if ('error' in got) return got;
    places = got.pages;
  } else if (o.parity !== 'all' && !bySlide(o)) {
    places = places.filter((i) => (i % 2 === 0) === (o.parity === 'odd'));
  }
  const pages = places.map((i) => job.pages[i]);
  if (!pages.length) return { error: 'There are no pages to print with these choices.' };
  if (src.sheet && pages.length > MAX_SHEET_PAGES) return { error: `That is ${pages.length.toLocaleString('en-US')} pages, more than can be printed at once: set a smaller print area, or choose Custom Print and up to ${MAX_SHEET_PAGES.toLocaleString('en-US')} pages.` };
  if (src.sheet) {
    let cells = 0;
    for (const p of pages) if ((cells += p.cells ?? 0) > MAX_SHEET_CELLS) return { error: 'There are more cells on these pages than can be printed at once: set a smaller print area, repeat fewer rows and columns (Print Titles), or choose Custom Print and fewer pages.' };
  }
  const layout = src.sheet ? { ...sheetLayout({ ...o, paper: 'setup', margins: 'none', scaling: 'fit', orientation: 'auto' }), paper: null } : { ...sheetLayout(o, job.setupPaper), ownMargins: job.ownMargins };
  const out = layOutSheets(pages, layout);
  const from = out.pages.map((_p, i) => { const k = i * Math.max(1, layout.perSheet); return { place: places[k], page: pages[k] }; });
  // (every page of a workbook goes on the paper of the first one picked)
  const sizes = src.sheet ? new Set(pages.map((p) => [p.w, p.h].map(Math.round).sort((a, b) => a - b).join('×'))).size : 1;
  return { ...out, pages: out.pages.map((p) => recolorMarkup(p, o.color)), layout: src.sheet ? null : layout, from, note: sizes > 1 ? 'pages set up for another paper are scaled to fit the first page’s paper' : '' };
}

let open: PrintScreen | null = null;

/** Open the Print screen for `src` (replacing one already open). */
export function openPrintScreen(src: PrintSource, host: PrintScreenHost): PrintScreen {
  open?.close();
  open = new PrintScreen(src, host);
  return open;
}

export class PrintScreen {
  readonly el: HTMLDialogElement;
  private o: PrintOptions;
  /** The choices to keep for the mode: those last used, and those changed here (not the ones the file brought). */
  private kept: PrintOptions;
  /** Sets the number typed in a field not left yet, or null. */
  private typed: (() => void) | null = null;
  /** The pages are being made for the printer. */
  private busy = false;
  /** The page shown, with its pictures made, so zooming and resizing don't make them again. */
  private shown: { sheets: object; at: number; pick: string; from: SheetFrom; html: string } | null = null;
  private side: HTMLElement;
  private view: HTMLElement;
  private stage: HTMLElement;
  private status: HTMLElement;
  private pageNo: HTMLInputElement;
  private pageCount: HTMLElement;
  private zoom: HTMLSelectElement;
  private showMargins: HTMLInputElement;
  private printBtn: HTMLButtonElement;
  private printers: { names: string[]; default: string | null } | null = null;
  private printer = '';
  /** The pages made, for the choices they were made for (makeKey). */
  private made: { key: string; job: PrintJob } | null = null;
  private sheets: { pages: string[]; w: number; h: number; scale: number; layout: SheetLayout | null; from: SheetFrom[]; note: string } | null = null;
  private at = 0;
  private gen = 0;
  private timer = 0;
  private error = '';
  private drag: { edge: 'top' | 'right' | 'bottom' | 'left'; k: number; start: number; was: number; now: number; line: HTMLElement; /** The paper's size across the line, in points. */ size: number } | null = null;

  constructor(private src: PrintSource, private host: PrintScreenHost) {
    this.kept = stored(src.mode);
    this.o = { ...this.kept, ...src.fileOptions };
    this.el = document.createElement('dialog');
    this.el.className = 'print-screen';
    this.el.setAttribute('aria-label', 'Print');
    this.el.dataset.outsideClick = 'keep';
    this.side = document.createElement('div');
    this.side.className = 'ps-side';
    this.view = document.createElement('div');
    this.view.className = 'ps-view';
    // the preview's bar: page X of N, zoom, Show Margins, and what is being made
    const bar = document.createElement('div');
    bar.className = 'ps-bar';
    const prev = this.iconButton('Previous Page', '<path d="M10 3.5 5.5 8l4.5 4.5"/>', () => this.go(this.at - 1));
    const next = this.iconButton('Next Page', '<path d="M6 3.5 10.5 8 6 12.5"/>', () => this.go(this.at + 1));
    this.pageNo = document.createElement('input');
    this.pageNo.type = 'number';
    this.pageNo.min = '1';
    this.pageNo.className = 'ps-page-no';
    this.pageNo.setAttribute('aria-label', 'Page');
    this.pageNo.addEventListener('change', () => this.go(Math.round(Number(this.pageNo.value)) - 1));
    this.pageCount = document.createElement('span');
    this.pageCount.className = 'ps-count';
    this.zoom = document.createElement('select');
    this.zoom.setAttribute('aria-label', 'Zoom');
    for (const [v, t] of [['page', 'Fit Page'], ['width', 'Fit Width'], ['0.5', '50%'], ['0.75', '75%'], ['1', '100%'], ['1.5', '150%'], ['2', '200%']]) this.zoom.append(new Option(t, v));
    this.zoom.addEventListener('change', () => this.drawPage());
    const marg = document.createElement('label');
    marg.className = 'ps-check';
    this.showMargins = document.createElement('input');
    this.showMargins.type = 'checkbox';
    this.showMargins.addEventListener('change', () => this.drawPage());
    marg.append(this.showMargins, ' Show Margins');
    this.status = document.createElement('span');
    this.status.className = 'ps-status';
    this.status.setAttribute('role', 'status');
    bar.append(prev, this.pageNo, this.pageCount, next, this.zoom, marg, this.status);
    this.stage = document.createElement('div');
    this.stage.className = 'ps-stage';
    this.stage.tabIndex = 0;
    this.stage.setAttribute('aria-label', 'Preview');
    this.view.append(bar, this.stage);
    this.printBtn = document.createElement('button');
    this.el.append(this.side, this.view);
    this.el.addEventListener('keydown', (e) => this.key(e));
    this.el.addEventListener('close', () => { if (open === this) open = null; this.el.remove(); forgetPictures(); });
    new ResizeObserver(() => this.drawPage()).observe(this.stage);
    this.stage.addEventListener('pointermove', (e) => this.dragMove(e));
    this.stage.addEventListener('pointerup', () => this.dragEnd());
    this.stage.addEventListener('pointercancel', () => this.dragEnd());
    this.buildSide();
    const d = this.el;
    document.body.append(d);
    this.el.showModal();
    this.printBtn.focus();
    if (onWindowsApp()) {
      void invoke<{ names: string[]; default: string | null }>('printers').then((p) => {
        if (!this.el.open) return;
        this.printers = p.names.length ? p : null;
        const onPrint = document.activeElement === this.printBtn;
        this.buildSide();
        if (onPrint) this.printBtn.focus();
      }).catch(() => { /* the system's window then */ });
    }
    this.update();
  }

  close(): void {
    if (this.el.open) this.el.close();
  }

  // ------------------------------------------------------------------ the choices

  private iconButton(label: string, path: string, fn: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ps-icon';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
    b.addEventListener('click', fn);
    return b;
  }

  private head(text: string, info?: string): HTMLElement {
    const h = document.createElement('h3');
    h.className = 'ps-head';
    h.textContent = text;
    if (info) addInfo(h, info);
    return h;
  }

  /** A choice from a list, set into the options (`set`) or acted on at once. */
  private select(label: string, value: string, options: [string, string][], set: (v: string) => void, info?: string): HTMLElement {
    const row = document.createElement('label');
    row.className = 'ps-row';
    const name = document.createElement('span');
    name.className = 'ps-name';
    name.textContent = label;
    if (info) addInfo(name, info);
    const s = document.createElement('select');
    for (const [v, t] of options) s.append(new Option(t, v));
    s.value = value;
    if (s.selectedIndex < 0) s.selectedIndex = 0;
    s.addEventListener('change', () => set(s.value));
    row.append(name, s);
    return row;
  }

  private check(label: string, on: boolean, set: (v: boolean) => void, info?: string): HTMLElement {
    const row = document.createElement('label');
    row.className = 'ps-row ps-check';
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.checked = on;
    c.addEventListener('change', () => set(c.checked));
    const name = document.createElement('span');
    name.textContent = label;
    if (info) addInfo(name, info);
    row.append(c, name);
    return row;
  }

  private numberField(label: string, value: number, attrs: { min: number; max: number; step: number; unit?: string }, set: (v: number) => void): HTMLElement {
    const row = document.createElement('label');
    row.className = 'ps-row';
    const name = document.createElement('span');
    name.className = 'ps-name';
    name.textContent = label;
    const box = document.createElement('span');
    box.className = 'ps-num';
    const i = document.createElement('input');
    i.type = 'number';
    i.min = String(attrs.min);
    i.max = String(attrs.max);
    i.step = String(attrs.step);
    let was = i.value = String(value);
    // (Ctrl+P prints before the field is left: print sets what is typed)
    i.addEventListener('input', () => { this.typed = commit; });
    const commit = () => {
      this.typed = null;
      if (i.value === was) return;
      const v = i.value.trim() ? Number(i.value) : NaN;
      if (!Number.isFinite(v)) { i.value = was; return; }
      const c = Math.min(attrs.max, Math.max(attrs.min, v));
      was = i.value = String(c);
      set(c);
    };
    i.addEventListener('change', commit);
    box.append(i);
    if (attrs.unit) box.append(` ${attrs.unit}`);
    row.append(name, box);
    return row;
  }

  /** Change a choice: kept for next time, and the preview made again. */
  private change(patch: Partial<PrintOptions>, rebuild = false): void {
    Object.assign(this.o, patch);
    Object.assign(this.kept, patch);
    store(this.src.mode, this.kept);
    if (rebuild) this.buildSide();
    this.update();
  }

  private link(label: string, fn: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ps-link';
    b.textContent = label;
    b.addEventListener('click', fn);
    return b;
  }

  private buildSide(): void {
    const o = this.o, src = this.src, mode = src.mode;
    this.typed = null;
    const focusedName = (document.activeElement as HTMLElement | null)?.closest('.ps-row')?.querySelector('.ps-name')?.textContent ?? null;
    const els: HTMLElement[] = [];
    // title, Print and Copies (Word's Print page has them at the top)
    const top = document.createElement('div');
    top.className = 'ps-top';
    const back = this.iconButton('Close Print', '<path d="M13 8H3.5M7.5 4 3.5 8l4 4"/>', () => this.close());
    back.classList.add('ps-back');
    const title = document.createElement('h2');
    title.textContent = 'Print';
    top.append(back, title);
    els.push(top);
    const act = document.createElement('div');
    act.className = 'ps-act';
    this.printBtn = document.createElement('button');
    this.printBtn.type = 'button';
    this.printBtn.className = 'primary ps-print';
    this.printBtn.disabled = this.busy || !!this.error;
    const win = !!this.printers;
    this.printBtn.textContent = win ? 'Print' : 'Print…';
    this.printBtn.addEventListener('click', () => void this.print());
    act.append(this.printBtn);
    if (win) {
      let copiesSet = o.copies;
      const copies = this.numberField('Copies', o.copies, { min: 1, max: 999, step: 1 }, (v) => { copiesSet = this.o.copies = Math.round(v); });
      copies.classList.add('ps-copies');
      // (Ctrl+P with the number just typed prints that many; with the box emptied again, as many as it goes back to)
      copies.querySelector('input')!.addEventListener('input', (e) => { const n = Math.round(Number((e.target as HTMLInputElement).value)); this.o.copies = n >= 1 && n <= 999 ? n : copiesSet; });
      act.append(copies);
    }
    els.push(act);

    // the printer (where the system's own window asks for it, the "i" by the title says so)
    if (!win) addInfo(title, 'The printer, copies and printing on both sides are chosen in the system’s Print window, which opens next. Set its paper to match the paper chosen here, and its scale to 100%.');
    if (win && this.printers) {
      const p = this.printers;
      if (!p.names.includes(this.printer)) this.printer = p.default && p.names.includes(p.default) ? p.default : p.names[0];
      els.push(this.select('Printer', this.printer, p.names.map((n) => [n, n]), (v) => { this.printer = v; }, 'Microsoft Print to PDF saves the pages as a PDF.'));
    }

    // settings
    els.push(this.head('Settings'));
    const slides = src.slides;
    const unit = slides ? 'Slides' : 'Pages';
    if (src.sheet) {
      els.push(this.select('Print', o.sheetWhat, [
        ['area', src.sheet.hasArea ? 'Print Active Sheet (Print Area)' : 'Print Active Sheet'],
        ...(src.sheet.hasArea ? [['used', 'Ignore Print Area'] as [string, string]] : []),
        ['selection', 'Print Selection'],
        ...(src.sheet.sheets > 1 ? [['workbook', 'Print Entire Workbook'] as [string, string]] : []),
      ], (v) => this.change({ sheetWhat: v as PrintOptions['sheetWhat'] })));
    }
    const selectable = slides ? (slides.selected?.length ?? 0) > 1 : !!src.hasSelection;
    els.push(this.select(unit, o.which, [
      ['all', `Print All ${unit}`],
      ...(src.sheet ? [] : [['current', slides ? 'Print Current Slide' : 'Print Current Page'] as [string, string]]),
      ...(selectable ? [['selection', slides ? 'Print Selected Slides' : 'Print Selection'] as [string, string]] : []),
      ['custom', 'Custom Print'],
    ], (v) => this.change({ which: v as PrintOptions['which'], ...(v === 'current' || v === 'selection' ? { parity: 'all' as const } : {}) }, true)));
    if (o.which === 'custom') {
      const row = document.createElement('label');
      row.className = 'ps-row';
      const name = document.createElement('span');
      name.className = 'ps-name';
      name.textContent = 'Range';
      addInfo(name, `${unit.slice(0, -1)} numbers and ranges, separated by commas: 1-3, 5, 8- (8- prints from 8 to the end).`);
      const i = document.createElement('input');
      i.type = 'text';
      i.value = o.range;
      i.placeholder = '1-3, 5';
      i.className = 'ps-range';
      i.addEventListener('input', () => { this.o.range = i.value; this.update(); });
      row.append(name, i);
      els.push(row);
    }

    if (o.which !== 'current' && !(mode === 'drawing' && o.which === 'selection')) {
      els.push(this.select('Odd/Even', o.parity, [['all', `Odd and Even ${unit}`], ['odd', `Only Print Odd ${unit}`], ['even', `Only Print Even ${unit}`]], (v) => this.change({ parity: v as PrintOptions['parity'] })));
    }

    // what each mode prints
    if (mode === 'drawing' && src.pageGrid && o.which !== 'selection') {
      els.push(this.select('Layout', o.canvasLayout, [['pages', 'Each Page of the Grid'], ['one', 'Whole Drawing on One Page']], (v) => this.change({ canvasLayout: v as 'pages' | 'one' }, true)));
      if (o.canvasLayout === 'pages') els.push(this.check('Skip Blank Pages', o.skipBlank, (v) => this.change({ skipBlank: v })));
    }
    if (mode === 'slides' && slides) {
      els.push(this.select('Layout', o.slideLayout, [
        ['1', 'Full Page Slides'], ['notes', 'Notes Pages'], ['outline', 'Outline'], ['master', 'Handouts (Handout Master)'],
        ['2', 'Handouts: 2 Slides'], ['3', 'Handouts: 3 Slides'], ['4', 'Handouts: 4 Slides'], ['6', 'Handouts: 6 Slides'], ['9', 'Handouts: 9 Slides'],
      ], (v) => {
        // (frames start on for handouts and off for the rest, as in PowerPoint)
        const hand = (x: string) => !['1', 'notes', 'outline'].includes(x);
        this.change({ slideLayout: v as PrintOptions['slideLayout'], ...(hand(v) !== hand(this.o.slideLayout) ? { frame: hand(v) } : {}) }, true);
      }, 'Notes pages are laid out by the Notes Master, and handouts take their header and footer from Insert ▸ Header & Footer ▸ Notes and Handouts.'));
      if (o.slideLayout !== 'notes' && o.slideLayout !== 'outline') els.push(this.check('Frame Slides', o.frame, (v) => this.change({ frame: v })));
      if (o.slideLayout === 'notes') {
        els.push(this.select('Long Notes', o.longNotes, [['pages', 'Continue on More Pages'], ['shrink', 'Scale to Fit One Page'], ['cut', 'One Page, Cut Off']], (v) => this.change({ longNotes: v as PrintOptions['longNotes'] }),
          'Notes too long for the space under their slide. Scale to Fit One Page makes the type smaller, down to 6 points; notes still too long then go on to more pages.'));
        els.push(this.check('Notes Formatting', o.notesFormatting, (v) => this.change({ notesFormatting: v }), 'On: bold, italic, underlined and struck-through words, and bulleted lines set in. Off: plain text.'));
      }
      if (slides.hidden) els.push(this.check('Print Hidden Slides', o.hiddenSlides, (v) => this.change({ hiddenSlides: v })));
      if (o.slideLayout === '1' || o.slideLayout === 'notes') els.push(this.check('Print Comments', o.markup, (v) => this.change({ markup: v }), slides.comments ? 'A page listing a slide’s comments follows each slide that has them.' : 'There are no comments in this presentation.'));
    }
    if (mode === 'document') {
      els.push(this.check('Print Markup', o.markup, (v) => this.change({ markup: v }), src.hasChanges ? 'On: tracked changes print marked, as Review ▸ All Markup shows them. Off: the document prints as it would be with every change accepted.' : 'There are no tracked changes in this document.'));
    }
    if (src.sheet) {
      const ps = src.sheet.setup();
      els.push(this.check('Gridlines', !!ps?.gridlines, (v) => { src.sheet!.set('Print Gridlines', { gridlines: v || undefined }); this.remake(); }, 'Prints the lines between cells. Cell borders always print.'));
      els.push(this.check('Row and Column Headings', !!ps?.headings, (v) => { src.sheet!.set('Print Headings', { headings: v || undefined }); this.remake(); }));
      els.push(this.link('Print Titles…', () => void src.sheet!.titles().then(() => this.remake())));
    }

    // two-sided, collated (the printer's own: only where it is asked here)
    if (win) {
      els.push(this.select('Sides', o.duplex, [['one', 'Print One Sided'], ['long', 'Print on Both Sides (Flip on Long Edge)'], ['short', 'Print on Both Sides (Flip on Short Edge)']], (v) => this.change({ duplex: v as PrintOptions['duplex'] }), 'Both sides only where the printer can print on both sides.'));
      els.push(this.select('Collation', o.collate ? 'on' : 'off', [['on', 'Collated (1,2,3 1,2,3)'], ['off', 'Uncollated (1,1 2,2 3,3)']], (v) => this.change({ collate: v === 'on' })));
    }

    // color and pictures
    els.push(this.select('Color', o.color, [['color', 'Color'], ['gray', 'Grayscale'], ['bw', 'Pure Black and White']], (v) => this.change({ color: v as PrintOptions['color'] }, !!src.sheet), 'Pure Black and White prints text and lines black, dark fills black and light fills white; a fill with words on it prints white with an outline. Pictures print in gray in Grayscale and Pure Black and White.'));
    if (src.sheet && o.color === 'bw') els.push(this.check('Structures in Black and White', o.structuresBw, (v) => this.change({ structuresBw: v }), 'On: structures in cells print black and white, like the ones in a drawing, so a light bond prints black. Off: they print gray, as pictures do.'));
    els.push(this.select('Picture Quality', String(o.pictureDpi), [['300', '300 dpi'], ['600', '600 dpi'], ['1200', '1200 dpi']], (v) => this.change({ pictureDpi: Number(v) as PrintOptions['pictureDpi'] }), 'The most dots per inch a picture prints at: one with more is made smaller to this before printing, which keeps the printout quick. Drawings, text and lines always print sharp.'));

    // the paper
    els.push(this.head('Paper', src.sheet ? 'These change the active sheet’s page setup (each one undone in one step) and are saved with the workbook. With Print Entire Workbook, the other sheets keep their own, and one set up for another paper is scaled to fit the first page’s paper.' : mode === 'document' ? 'The document’s own paper and margins are in Page Setup…; Paper here scales its pages to another paper.' : undefined));
    if (src.sheet) {
      const sc = src.sheet, ps = sc.setup();
      els.push(this.select('Orientation', ps?.orientation ?? 'portrait', [['portrait', 'Portrait Orientation'], ['landscape', 'Landscape Orientation']], (v) => { sc.set('Orientation', { orientation: v === 'landscape' ? 'landscape' : undefined }); this.remake(true); }));
      const filePaper = paperFromFile(ps);
      els.push(this.select('Paper', filePaper ? 'file' : ps?.paper ?? defaultPaper(navigator.language), [...(filePaper ? [['file', 'From the Excel file'] as [string, string]] : []), ...(Object.keys(SHEET_PAPERS) as PaperName[]).map((k): [string, string] => [k, SHEET_PAPERS[k].name])], (v) => { if (v !== 'file') sc.set('Paper Size', { paper: v as PaperName, paperOwn: undefined }); this.remake(true); }));
      const mp = sc.marginPreset();
      els.push(this.select('Margins', mp ?? 'custom', [['normal', 'Normal Margins'], ['wide', 'Wide Margins'], ['narrow', 'Narrow Margins'], ['custom', 'Custom Margins…']], (v) => {
        if (v === 'custom') void sc.customMargins().then(() => this.remake(true));
        else { sc.margins(v as 'normal' | 'wide' | 'narrow'); this.remake(true); }
      }));
      const sn = sc.scalingNow();
      els.push(this.select('Scaling', sn ?? 'custom', [['none', 'No Scaling'], ['page', 'Fit Sheet on One Page'], ['columns', 'Fit All Columns on One Page'], ['rows', 'Fit All Rows on One Page'], ['custom', 'Custom Scaling…']], (v) => {
        if (v === 'custom') void sc.customScaling().then(() => this.remake(true));
        else { sc.scaling(v as 'none' | 'page' | 'columns' | 'rows'); this.remake(true); }
      }));
    } else {
      els.push(this.select('Paper', o.paper, [['setup', 'As Set Up'], ...Object.entries(PAPERS).map(([k, p]): [string, string] => [k, p.name])], (v) => this.change({ paper: v as PrintOptions['paper'] })));
      els.push(this.select('Orientation', o.orientation, [['auto', 'Automatic'], ['portrait', 'Portrait Orientation'], ['landscape', 'Landscape Orientation']], (v) => this.change({ orientation: v as PrintOptions['orientation'] }), 'Automatic turns the paper when the pages fit it better on their side.'));
      els.push(this.select('Margins', o.margins, [['none', 'No Margins'], ['narrow', `Narrow Margins (${inchesText(0.25)})`], ['normal', `Normal Margins (${inchesText(0.5)})`], ['wide', `Wide Margins (${inchesText(1)})`], ['custom', 'Custom Margins']], (v) => this.change({ margins: v as PrintOptions['margins'] }, true), mode === 'drawing' ? undefined : 'Space around the pages, in addition to their own margins.'));
      if (o.margins === 'custom') {
        const grid = document.createElement('div');
        grid.className = 'ps-margins';
        for (const edge of ['top', 'bottom', 'left', 'right'] as const) {
          grid.append(this.numberField(`${edge[0].toUpperCase() + edge.slice(1)} (${lengthUnit()})`, Number(inchesShown(o.marginIn[edge])), { min: 0, max: Number(inchesShown(5)), step: lengthUnit() === 'in' ? 0.05 : 0.1 }, (v) => this.change({ marginIn: { ...this.o.marginIn, [edge]: inchesRead(String(v), this.o.marginIn[edge]) ?? this.o.marginIn[edge] } })));
        }
        els.push(grid);
      }
      els.push(this.select('Scaling', o.scaling, [['actual', 'Actual Size'], ['fit', 'Fit to Paper'], ['custom', 'Custom Scaling']], (v) => this.change({ scaling: v as PrintOptions['scaling'] }, true), 'Actual Size prints at 100%, made smaller only when the page would not fit the paper. With several pages per sheet, Custom Scaling goes no larger than fits them side by side.'));
      if (o.scaling === 'custom') els.push(this.numberField('Scale', o.scalePct, { min: 10, max: 400, step: 5, unit: '%' }, (v) => this.change({ scalePct: Math.round(v) })));
    }
    els.push(this.select('Pages per Sheet', String(o.perSheet), [['1', '1 Page per Sheet'], ['2', '2 Pages per Sheet'], ['4', '4 Pages per Sheet'], ['6', '6 Pages per Sheet'], ['9', '9 Pages per Sheet'], ['16', '16 Pages per Sheet']], (v) => this.change({ perSheet: Number(v) as PrintOptions['perSheet'] })));
    if (src.pageSetup) {
      els.push(this.link('Page Setup…', () => {
        if (src.pageSetupLeaves) { this.close(); void src.pageSetup!(); return; }
        void Promise.resolve(src.pageSetup!()).then(() => this.remake(true));
      }));
    }
    this.side.replaceChildren(...els);
    // (the choice that was in use keeps the keys when the column is drawn again)
    if (focusedName) {
      const again = [...this.side.querySelectorAll<HTMLElement>('.ps-row')].find((r) => r.querySelector('.ps-name')?.textContent === focusedName);
      again?.querySelector<HTMLElement>('select, input')?.focus();
    }
  }

  // ------------------------------------------------------------------ the pages

  /** The sheet's page setup changed: its pages made again. */
  private remake(rebuild = false): void {
    this.made = null;
    if (rebuild) this.buildSide();
    this.update();
  }

  /** Make the preview again, soon (typing a range, several quick changes: once). */
  private update(): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.refresh(), 60);
  }

  /** The slides the choices pick (0-based), or what is wrong with the range typed. */
  private pickedSlides(o: PrintOptions): number[] | { error: string } {
    const s = this.src.slides!;
    const odd = bySlide(o) ? o.parity : 'all';
    if (o.which === 'selection') return (s.selected ?? []).filter((i) => odd === 'all' || (i % 2 === 0) === (odd === 'odd'));
    const got = pickPages(s.count, { ...o, parity: odd }, s.current, 'slide');
    if ('error' in got) return got;
    return got.pages;
  }

  /** The pages for the choices `o`: a copy (snapshot), as making them takes a while and the choices can change meanwhile. */
  private async job(o: PrintOptions): Promise<PrintJob | { error: string }> {
    let slides: number[] | undefined;
    if (this.src.slides) {
      const got = this.pickedSlides(o);
      if (!Array.isArray(got)) return got;
      slides = got;
    }
    const key = `${this.src.makeKey(o)}|${slides?.join(',') ?? ''}`;
    if (this.made?.key === key) return this.made.job;
    const job = await this.src.make(o, slides);
    if ('error' in job) return job;
    this.made = { key, job };
    return job;
  }

  /** The choices as they are now. */
  private snapshot(): PrintOptions {
    return { ...this.o, marginIn: { ...this.o.marginIn } };
  }

  private async refresh(): Promise<void> {
    const g = ++this.gen, o = this.snapshot();
    this.status.textContent = 'Making the pages…';
    let job: PrintJob | { error: string };
    try { job = await this.job(o); } catch (e) { job = { error: `The pages could not be made: ${e instanceof Error ? e.message : String(e)}` }; }
    if (g !== this.gen || !this.el.open) return;
    const sheets = 'error' in job ? job : sheetsOf(job, o, this.src);
    if ('error' in sheets) {
      this.error = sheets.error;
      this.sheets = null;
      this.status.textContent = '';
      this.printBtn.disabled = true;
      this.drawPage();
      return;
    }
    this.error = '';
    const first = !this.sheets;
    this.sheets = sheets;
    this.printBtn.disabled = this.busy;
    if (first && 'current' in job && job.current !== undefined && !this.src.slides && this.o.which === 'all' && this.o.perSheet === 1) this.at = job.current;
    this.at = Math.max(0, Math.min(this.at, sheets.pages.length - 1));
    const pct = Math.round(sheets.scale * 100);
    const said = [pct !== 100 && !this.src.sheet ? `printed at ${pct}%` : '', sheets.note, 'note' in job && job.note ? job.note : ''].filter(Boolean).join('; ');
    this.status.textContent = said.charAt(0).toUpperCase() + said.slice(1);
    await this.drawPage();
  }

  private go(i: number): void {
    if (!this.sheets) return;
    this.at = Math.max(0, Math.min(this.sheets.pages.length - 1, Number.isNaN(i) ? 0 : i));
    void this.drawPage();
  }

  private async drawPage(): Promise<void> {
    const s = this.sheets;
    const n = s?.pages.length ?? 0;
    this.pageNo.max = String(Math.max(1, n));
    this.pageNo.value = n ? String(this.at + 1) : '';
    this.pageNo.disabled = n < 2;
    this.pageCount.textContent = `of ${n}`;
    if (!s) {
      const msg = document.createElement('p');
      msg.className = 'ps-empty';
      msg.textContent = this.error || 'Making the pages…';
      this.stage.replaceChildren(msg);
      return;
    }
    const g = this.gen;
    const at = this.at;
    const html = s.pages[at];
    // whether another page shows than did: with the same choices of pages, one from another place; with others (Odd Pages puts
    // another page in the same place, or leaves the first where it was), one that isn't the same page
    const { which, range, parity, perSheet, slideLayout, hiddenSlides, skipBlank, canvasLayout, sheetWhat, markup, longNotes, notesFormatting } = this.o;
    const pick = JSON.stringify([which, range, parity, perSheet, slideLayout, hiddenSlides, skipBlank, canvasLayout, sheetWhat, this.src.slides && markup, slideLayout === 'notes' && [longNotes, notesFormatting]]);
    const from = s.from[at], was = this.shown;
    const turned = !was || (was.pick === pick ? was.from.place !== from.place : was.from.page.html !== from.page.html);
    if (this.shown?.sheets !== s || this.shown.at !== at) {
      const [made] = await picturesForPrint([html], s.w, s.h, this.o.pictureDpi, this.o.color);
      if (g !== this.gen || at !== this.at || s !== this.sheets || !this.el.open) return;
      this.shown = { sheets: s, at, pick, from, html: made };
    }
    const shown = this.shown.html;
    // the page at the zoom asked for (1 pt = 4/3 CSS px)
    // (clientWidth and clientHeight: inside the scroll bar, whose room is always kept, so Fit Width never scrolls sideways)
    const { clientWidth: width, clientHeight: height } = this.stage;
    const pw = s.w * 4 / 3, ph = s.h * 4 / 3, pad = 24;
    const z = this.zoom.value;
    const k = z === 'page' ? Math.max(0.05, Math.min((width - pad * 2) / pw, (height - pad * 2) / ph))
      : z === 'width' ? Math.max(0.05, (width - pad * 2) / pw) : Number(z);
    const frame = document.createElement('div');
    frame.className = 'ps-frame';
    frame.style.width = `${pw * k}px`;
    frame.style.height = `${ph * k}px`;
    const page = document.createElement('div');
    page.className = 'print-page ps-paper';
    page.style.width = `${s.w}pt`;
    page.style.height = `${s.h}pt`;
    page.style.transform = `scale(${k})`;
    page.innerHTML = shown;
    frame.append(page);
    const margins = s.layout?.margins ?? this.sheetMargins();
    if (this.showMargins.checked && margins) frame.append(...this.marginLines(margins, s.w, s.h, k));
    this.stage.replaceChildren(frame);
    // (another page starts at its top; a changed setting keeps the place)
    if (turned) this.stage.scrollTo?.(0, 0);
  }

  /** A sheet's own margins in points, where they can be shown: one page of the active sheet to a piece of paper. */
  private sheetMargins(): SheetLayout['margins'] | null {
    if (!this.src.sheet || this.o.perSheet !== 1 || this.o.sheetWhat === 'workbook') return null;
    const m = this.src.sheet.setup()?.margins ?? DEFAULT_MARGINS;
    return { top: m.top * 72, right: m.right * 72, bottom: m.bottom * 72, left: m.left * 72 };
  }

  /** The margins as lines on the page, each dragged to set Custom Margins. */
  private marginLines(m: SheetLayout['margins'], w: number, h: number, k: number): HTMLElement[] {
    const px = (v: number) => v * 4 / 3 * k;
    const out: HTMLElement[] = [];
    for (const edge of ['top', 'right', 'bottom', 'left'] as const) {
      const line = document.createElement('div');
      line.className = `ps-margin ps-margin-${edge}`;
      const across = edge === 'top' || edge === 'bottom';
      const at = edge === 'top' ? m.top : edge === 'bottom' ? h - m.bottom : edge === 'left' ? m.left : w - m.right;
      if (across) line.style.top = `${px(at)}px`;
      else line.style.left = `${px(at)}px`;
      line.title = `${edge[0].toUpperCase() + edge.slice(1)} margin: ${inchesText(m[edge] / 72)} (drag to change)`;
      line.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.stage.setPointerCapture(e.pointerId);
        this.drag = { edge, k, start: across ? e.clientY : e.clientX, was: m[edge] / 72, now: m[edge] / 72, line, size: across ? h : w };
      });
      out.push(line);
    }
    return out;
  }

  private dragMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d) return;
    const along = d.edge === 'top' || d.edge === 'bottom' ? e.clientY : e.clientX;
    const moved = (along - d.start) / (96 * d.k) * (d.edge === 'bottom' || d.edge === 'right' ? -1 : 1);
    const v = inchesStep(Math.min(5, Math.max(0, d.was + moved)));
    // (a sheet's margins are its page setup: the line follows the pointer, and letting go sets it in one step)
    if (this.src.sheet) {
      d.now = v;
      const at = (d.edge === 'bottom' || d.edge === 'right' ? d.size - v * 72 : v * 72) * 4 / 3 * d.k;
      d.line.style[d.edge === 'top' || d.edge === 'bottom' ? 'top' : 'left'] = `${at}px`;
      return;
    }
    const sides = this.o.margins === 'custom' ? this.o.marginIn : (() => { const s = sheetLayout(this.o).margins; return { top: s.top / 72, right: s.right / 72, bottom: s.bottom / 72, left: s.left / 72 }; })();
    if (this.o.margins === 'custom' && sides[d.edge] === v) return;
    const rebuild = this.o.margins !== 'custom';
    this.change({ margins: 'custom', marginIn: { ...sides, [d.edge]: v } }, rebuild);
  }

  private dragEnd(): void {
    if (!this.drag) return;
    const d = this.drag, sc = this.src.sheet;
    this.drag = null;
    if (sc) {
      if (d.now !== d.was) { sc.set('Margins', { margins: { ...(sc.setup()?.margins ?? DEFAULT_MARGINS), [d.edge]: d.now } }); this.remake(true); }
      return;
    }
    this.buildSide();
  }

  private key(e: KeyboardEvent): void {
    if (e.key === 'Escape') { e.preventDefault(); this.close(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); void this.print(); return; }
    const t = e.target as HTMLElement;
    if (t.matches('input, select, textarea')) return;
    if (e.key === 'PageDown' || (e.key === 'ArrowRight' && t === this.stage)) { e.preventDefault(); this.go(this.at + 1); }
    else if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && t === this.stage)) { e.preventDefault(); this.go(this.at - 1); }
    else if (e.key === 'Home' && t === this.stage) { e.preventDefault(); this.go(0); }
    else if (e.key === 'End' && t === this.stage) { e.preventDefault(); this.go(Infinity); }
  }

  // ------------------------------------------------------------------ printing

  private async print(): Promise<void> {
    if (this.printBtn.disabled || this.busy) return;
    this.busy = true;
    this.printBtn.disabled = true;
    this.typed?.();
    // (a margin being dragged stays where it is now)
    this.dragEnd();
    // (a sheet's paper choices are its own page setup, changed as they are picked: none can be meanwhile, nor its margins dragged)
    this.side.inert = this.stage.inert = true;
    // (the choices as they are now: one changed while the pages are made is for the next printout)
    const o = this.snapshot();
    // (and the printer: the list can arrive meanwhile, and Print… promised the system's window)
    const printer = this.printers ? { printer: this.printer } : {};
    try {
      let job: PrintJob | { error: string };
      try { job = await this.job(o); } catch (e) { job = { error: `The pages could not be made: ${e instanceof Error ? e.message : String(e)}` }; }
      // (closed meanwhile, with Escape or the back arrow: nothing prints)
      if (!this.el.open) return;
      const sheets = 'error' in job ? job : sheetsOf(job, o, this.src);
      if ('error' in sheets) { this.host.flash(sheets.error, 6000); return; }
      this.status.textContent = 'Getting the pictures ready…';
      const pages = await picturesForPrint(sheets.pages, sheets.w, sheets.h, o.pictureDpi, o.color);
      if (!this.el.open) return;
      const device: PrintDevice = { copies: Math.max(1, Math.min(999, Math.round(o.copies) || 1)), collate: o.collate, duplex: o.duplex, color: o.color === 'color' ? 'color' : 'gray', ...printer };
      this.src.keep?.(o);
      this.close();
      await this.host.print({ pages, w: sheets.w, h: sheets.h }, device);
    } finally {
      this.busy = false;
      this.side.inert = this.stage.inert = false;
      this.printBtn.disabled = !!this.error;
    }
  }
}
