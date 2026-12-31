// A table in an SI project's text, edited in the SI tab (SPEC §13k.5, as SI Assistant's table
// editor does it): cells with their formatting and mentions, rows and columns, merged cells,
// header rows, cell and column alignment, footnotes, the label, and pictures in cells. A cell's
// picture comes from a file, from the clipboard (a ChemDraw or Chemweave drawing is kept as a
// vector SVG with its CDXML beside it, so it can be drawn again), from the drawing tools
// (Draw Structure…) or from a compound of the project. Cells copied from Excel or Word paste in
// as cells. Every change is saved to the table's file at once.

import { markField, whyNot, type SaveTyped } from './si-typed';
import type { ChangedOutsideError, Json } from '../si/project';
import { cloneJson } from '../si/pyjson';
import { blockAround, cellAt, colCount, deleteColumn, deleteRow, footnotesOf, insertColumn, insertRow, merge, ownerOf, pasteCells, pastedCells, rowsOf, setPicture, spans, split, squareUp, tableFileName, tableIds, type Align, type Span } from '../si/tables';
import { TooManyCells, mergeWhole, type Told } from '../si/table-merge';
import { SiRichBox, keysNow, refKeeper, selectIn, selectionIn, type BoxSelection } from './si-rich';
import { SiPictures, pictureStep, type SiPictureHost } from './si-picture';
import { cleanPastedHtml, hasFormatting } from './si-paste-html';
import { putHtml } from './si-insert';
import { addInfo } from './info-tip';
import { FORMAT_KEY, MAX_EDITED_CELLS, tableSize } from '../si/tables';
import type { TableIds } from '../si/ids';
import { captionPart, goToTextButton } from './si-object-parts';
import { scrollToItem } from './motion';
import type { BorderLine, TableData } from '../model';
import { PaintDrag, cellMargins, resolveTable, strokeOf, type CellBlock, type Edge, type ResolvedTable } from '../document/table-styles';
import { nearestSide, shadeCells, valignCells } from '../table';
import { autoFitContents, autoFitWindow, columnWidthsCm, distributeColumns, setColumnWidthCm, siTableData, storeTableData } from '../si/table-format';
import { isCellBlock, withoutTrailingBlanks } from './paste-cells';
import { copyWasRefused } from '../io/clipboard';
import { rowsLeftOut, type PastedRows } from '../io/table-clip';

/** Said of a change that would give a page's tables more than MAX_EDITED_CELLS. */
const PAGE_FULL = 'The tables on one page can have at most 20,000 cells.';

/** Pasted rows as the cells to write: a single row's empty cells at its end are left out (see withoutTrailingBlanks). */
function pastedBlock(rows: Parameters<typeof pastedCells>[0]): ReturnType<typeof pastedCells> {
  return withoutTrailingBlanks(pastedCells(rows), (c) => !!c && !(c as { text?: unknown }).text);
}

export interface SiTableHost extends SiPictureHost {
  label(ref: string): string;
  mentionable(): { id: string; label: string; text: string }[];
  /** The cell picked, or the table changed: the ribbon's Table Layout tab shows this table's state. */
  selectionChanged(t: SiTableEditor): void;
  /** Delete the table and its caption (its file goes to the Trash). */
  remove(t: SiTableEditor): Promise<void>;
  /** The width of the text, in points (what AutoFit to Window and Distribute Columns fit in). */
  textWidth(): number;
  /** The pen while Border Painter is on (a click on a cell's edge gives it the line), else null. */
  painter(): BorderLine | null;
  stopPainting(): void;
  /** How many cells the other tables open on the page have (SiTableEditor.size). */
  cellsBeside?(t: SiTableEditor): number;
  /** The table's label was typed and saved. */
  labelChanged?(): void;
  /** A change to the table's file as one named step of Undo. */
  step(label: string, f: () => Promise<void>): Promise<void>;
  /** The caption the table keeps (object-captions.ts); without it, its caption is its line in the text (an older project's, not yet moved). */
  caption?(id: string): string;
  /**
   * A typed caption's save (`save`), with any older caption still on a line of the text moved
   * first: one step of Undo, in the project's queue with the text's own saves.
   */
  captionStep?(save: () => Promise<void>): Promise<void>;
  /** Another program changed what a caption's box could not save: the person is asked whose version stays. */
  whose?(e: ChangedOutsideError, box: SiRichBox): void;
  /** What is typed in the page's boxes, as its save starts: given back to the person when it can't be saved and its box is gone. */
  saveTyped?: SaveTyped;
  /** Its caption was typed. */
  captionChanged?(id: string, caption: string): void;
  /** Show where the table is in the text (Go To Text). */
  goToText?(id: string): void;
  /** The caption's source in the compiled SI (source-map.ts), linking the Caption box to the Live Preview. */
  captionSrc?(id: string): string;
}

/** CSS pixels in a point. */
const PX = 96 / 72;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** The cell being typed in, and what is selected in its text. */
interface Typing { r: number; c: number; sel: BoxSelection | null }
/** The table as it was when a command was given, and how often it had got something from its file by then. */
interface Seen { t: Json; merges: number }
/** What a table's rows and columns are called now (a copy: the table's own lists change with it). */
const idsNow = (t: Json): TableIds | null => { const ids = tableIds(t); return ids && { rows: [...ids.rows], cols: [...ids.cols] }; };

/** One table's editor: its toolbar, grid, label and footnotes. */
export class SiTableEditor {
  readonly el: HTMLElement;
  private t: Json | null = null;
  /** The table as this editor last read or saved it (what it didn't change since is taken from the file when it saves). */
  private base: Json | null = null;
  private sel: Span = { r: 0, c: 0, rows: 1, cols: 1 };
  private anchor: { r: number; c: number } = { r: 0, c: 0 };
  private boxes: SiRichBox[] = [];
  private urls: string[] = [];
  private grid = el('table', 'si-tgrid');
  private notes: HTMLElement = el('div');
  private noteBox: SiRichBox | null = null;
  private captionBox: SiRichBox | null = null;
  private labelBox = el('input', 'si-label-input');
  private title = el('span');
  private pics: SiPictures;

  constructor(private host: SiTableHost, readonly id: string, title: string) {
    this.pics = new SiPictures(host, true);
    this.el = el('div', 'si-card si-table-card');
    this.el.dataset.table = id;
    const h = el('h3', 'si-sub');
    h.append(this.title);
    this.title.textContent = title;
    addInfo(h, `The table as it prints${host.caption ? ', with its label and caption above it' : ', with its caption on the line under it in the text'}. Click a cell to type in it; Shift+click another to select a block. The Table Layout tab on the ribbon adds rows and columns, merges cells and puts pictures in them. Ctrl+V in a cell pastes cells from Excel or Word, or a picture or ChemDraw drawing into the cell.`);
    if (host.goToText) h.append(goToTextButton('table', () => host.goToText!(id)));
    this.el.append(h);
  }

  /** How many cells it has here (none while it isn't open). */
  get size(): number { return this.t ? tableSize(this.t) : 0; }

  /** Read the table and show it. */
  async load(): Promise<void> {
    const t = await this.host.project.readTable(this.host.section, this.id);
    if (!t) { this.el.append(el('p', 'muted si-note', `This table’s file (${await tableFileName(this.host.project.folder, this.host.section.folder, this.id)}) is missing or could not be read.`)); return; }
    // (its file stays as it is)
    if (tableSize(t) + this.beside() > MAX_EDITED_CELLS) { this.el.append(el('p', 'muted si-note', `This table (${await tableFileName(this.host.project.folder, this.host.section.folder, this.id)}) is not opened here: the tables on this page would have more than 20,000 cells, too many to edit. It is kept in the project as it is.`)); return; }
    this.t = t;
    squareUp(t);
    // (its rows and columns are the same ones from now on, whatever is typed in them: said in the table once they change)
    tableIds(t);
    this.base = cloneJson(t);
    this.cache = null;
    this.el.append(this.grid, this.bottom());
    this.grid.addEventListener('paste', (e) => this.pasteEvent(e), true);
    this.grid.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.host.painter()) { e.preventDefault(); e.stopPropagation(); this.host.stopPainting(); } });
    this.grid.addEventListener('keydown', (e) => this.tab(e));
    this.paint();
  }

  /**
   * Tab and Shift+Tab go to the next cell and the one before with its text selected, as in Word:
   * typing replaces it. From the last cell (or the first) the key goes on out of the table.
   */
  private tab(e: KeyboardEvent): void {
    if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || e.isComposing) return;
    const i = this.boxes.findIndex((b) => b.el === e.target);
    const next = i < 0 ? undefined : this.boxes[i + (e.shiftKey ? -1 : 1)];
    if (!next) return;
    e.preventDefault();
    next.el.focus();
    getSelection()?.selectAllChildren(next.el);
  }

  /** Save what is being typed; done when every save of this table has been written. */
  commit(): Promise<void> {
    const saves = this.saves;
    for (const b of this.boxes) b.commit();
    this.noteBox?.commit();
    this.captionBox?.commit();
    // (a label typed and not left yet)
    if (this.t && !this.gone && this.labelBox.value.trim() !== String(this.t.label ?? '')) void this.saveLabel();
    // (typed in a cell that was drawn again since it could not be saved: its new box knows nothing of that)
    if (this.t && this.failed && saves === this.saves && JSON.stringify(this.t.rows) !== JSON.stringify(this.base?.rows)) void this.save();
    return this.pending;
  }
  /** How many saves were begun, and whether the last one failed. */
  private saves = 0;
  private failed = false;
  /** Why the last one failed. */
  private why: unknown = null;

  /** Done when every save of this table so far has been written. */
  settled(): Promise<void> { return this.pending; }

  /** The editor is leaving the page: its pictures' object URLs are given back. */
  dispose(): void {
    for (const u of this.urls) URL.revokeObjectURL(u);
    // (frozen: a picture still being read makes no URL for a list nobody keeps)
    Object.freeze(this.urls);
    this.urls = [];
    this.gone = true;
  }
  private gone = false;
  /** The table's saves, one after another, so an older one never lands on a newer (never rejected). */
  private pending: Promise<void> = Promise.resolve();

  /** Mentions show their compounds' IDs (and tables' labels) as they are now. */
  relabel(): void {
    for (const b of this.boxes) b.relabel();
    this.noteBox?.relabel();
    this.captionBox?.relabel();
  }

  /** The table's label as the compiled SI gives it; `auto`: the numbered one it gets without a typed label (the Label box's placeholder). */
  setTitle(label: string, auto = ''): void {
    if (label) this.title.textContent = label;
    this.autoLabel = auto;
    this.labelBox.placeholder = auto ? `${auto} (automatic)` : 'Automatic';
  }
  private autoLabel = '';

  focus(): void {
    scrollToItem(this.el);
    this.boxes[0]?.el.focus();
  }

  // ------------------------------------------------------------------ the parts

  /** The ribbon's Table Layout commands, for the selected cells. */
  async command(cmd: string): Promise<void> {
    if (cmd === 'del-table') { await this.host.remove(this); return; }
    if (!this.t) return;
    const r = this.sel;
    switch (cmd) {
      case 'row-above': return this.change(() => { this.checkRoom(1, 0); insertRow(this.t!, r.r); }, true, 'Insert Row Above');
      case 'row-below': return this.change(() => { this.checkRoom(1, 0); insertRow(this.t!, r.r + r.rows); }, true, 'Insert Row Below');
      case 'col-left': return this.change(() => { this.checkRoom(0, 1); insertColumn(this.t!, r.c); }, true, 'Insert Column Left');
      case 'col-right': return this.change(() => { this.checkRoom(0, 1); insertColumn(this.t!, r.c + r.cols); }, true, 'Insert Column Right');
      case 'del-rows': return this.change(() => { for (let i = r.rows - 1; i >= 0; i--) deleteRow(this.t!, r.r + i); }, true, 'Delete Rows');
      case 'del-cols': return this.change(() => { for (let i = r.cols - 1; i >= 0; i--) deleteColumn(this.t!, r.c + i); }, true, 'Delete Columns');
      case 'merge':
        if (r.rows * r.cols < 2) { this.host.flash('Shift+click a second cell to select the cells to merge.'); return; }
        return this.change(() => merge(this.t!, r), true, 'Merge Cells');
      case 'split': return this.change(() => split(this.t!, r.r, r.c), true, 'Split Cells');
      case 'align-left': case 'align-center': case 'align-right': return this.align(cmd.slice(6) as Align);
      case 'picture': return this.pictureFile();
      case 'paste-picture': return this.pasteButton();
      case 'draw-structure': return this.drawStructure();
      case 'compound': return this.fromCompound();
      case 'remove-picture': return this.change(() => setPicture(this.t!, r.r, r.c, ''), true, 'Remove Picture');
      case 'shade-none': return this.shade(undefined);
      case 'valign-top': case 'valign-center': case 'valign-bottom': {
        const v = cmd.slice(7) as 'top' | 'center' | 'bottom';
        return this.setData((t) => valignCells(t, (rr, cc) => this.inBlock(rr, cc), v), 'Cell Alignment');
      }
      case 'fit-contents': return this.change(() => autoFitContents(this.t!), true, 'AutoFit Contents');
      // (not a toggle, as in Word: AutoFit Contents or a typed width ends it)
      case 'fit-window': return this.change(() => autoFitWindow(this.t!), true, 'AutoFit Window');
      case 'distribute': return this.change(() => distributeColumns(this.t!, this.host.textWidth()), true, 'Distribute Columns');
      case 'select-table': {
        const n = rowsOf(this.t).length, m = colCount(this.t);
        this.anchor = { r: 0, c: 0 };
        this.sel = { r: 0, c: 0, rows: n, cols: m };
        this.showSel();
        return;
      }
    }
  }

  // ------------------------------------------------------------------ the look (Table Design, Cell Size)

  /** The table as a document's table (its cells' looks, no text), for the shared table commands; null before it is read. Made again after each change. */
  tableData(): TableData | null {
    if (!this.t) return null;
    const w = this.host.textWidth();
    if (!this.cache || this.cache.w !== w) this.cache = { w, td: siTableData(this.t, w), res: null };
    return this.cache.td;
  }

  /** Its lines and shading worked out (made again after each change). */
  private resolved(): ResolvedTable | null {
    const td = this.tableData();
    if (!td || !this.cache) return null;
    return (this.cache.res ??= resolveTable(td));
  }
  private cache: { w: number; td: TableData; res: ResolvedTable | null } | null = null;

  /** The selected cells, as rows and columns. */
  block(): CellBlock {
    const s = this.sel;
    return { r0: s.r, c0: s.c, r1: s.r + s.rows - 1, c1: s.c + s.cols - 1 };
  }

  /** The selected cell, in the table's rows and columns. */
  get at(): { r: number; c: number } { return { r: this.sel.r, c: this.sel.c }; }

  /** Only one cell (merged or not) is selected. */
  get oneCell(): boolean {
    if (!this.t) return false;
    const o = ownerOf(this.t, this.sel.r, this.sel.c);
    return !!o && o.rows === this.sel.rows && o.cols === this.sel.cols;
  }

  private inBlock(r: number, c: number): boolean {
    const b = this.block();
    return r >= b.r0 && r <= b.r1 && c >= b.c0 && c <= b.c1;
  }

  /** Change the table as a document's table (borders, shading, alignment down, margins) and keep what changed: one step of Undo. */
  setData(f: (t: TableData) => TableData, label: string, seen?: Seen): Promise<void> {
    const td = this.tableData();
    if (!td) return Promise.resolve();
    const next = f(td);
    return this.change(() => storeTableData(this.t!, next), true, label, seen);
  }

  /** Shade the selected cells with a color, or take their shading off. */
  shade(fill: string | undefined): Promise<void> {
    return this.setData((t) => shadeCells(t, (r, c) => this.inBlock(r, c), fill), fill ? 'Shading' : 'No Shading');
  }

  /** The selected cells' columns typed a width (cm), or (null) fitting their text again. */
  setColumnWidth(cm: number | null): Promise<void> {
    const s = this.sel;
    return this.change(() => { for (let c = s.c; c < s.c + s.cols; c++) setColumnWidthCm(this.t!, c, cm, this.host.textWidth()); }, true, 'Column Width');
  }

  /** What the ribbon shows for the selected cells: the header rows, and the picture's width (null: no picture). */
  get state(): { headRows: number; rows: number; width: number | null; colWidth: number | null; fill: string | null; valign: 'top' | 'center' | 'bottom' } {
    const cell = this.selected();
    const td = this.tableData();
    const own = td?.rows[this.sel.r]?.[this.sel.c];
    return {
      headRows: this.t ? Math.max(0, Math.round(Number(this.t.header_rows ?? 1)) || 0) : 0,
      rows: this.t ? rowsOf(this.t).length : 0,
      width: cell?.image ? Math.max(0, Number(cell.image_width) || 0) : null,
      colWidth: this.t ? columnWidthsCm(this.t, colCount(this.t))[this.sel.c] ?? null : null,
      fill: own?.fill ?? null,
      valign: own?.valign ?? 'top',
    };
  }

  setHeaderRows(n: number): Promise<void> {
    return this.change(() => { this.t!.header_rows = Math.max(0, Math.min(rowsOf(this.t!).length, Math.round(n) || 0)); }, true, 'Header Rows');
  }

  /** The selected cell's picture width in cm (0: its own size). */
  setPictureWidth(cm: number): Promise<void> {
    const cell = this.selected();
    if (!cell?.image) { this.host.flash('The selected cell has no picture.'); return Promise.resolve(); }
    // (the cell selected now: another may be by the time the change's turn comes)
    const { r, c } = this.sel;
    return this.change(() => setPicture(this.t!, r, c, String(cell.image), Math.max(0, cm || 0)), true, 'Picture Width');
  }

  /** What is typed in a box, as its save starts. */
  private field(what: string): string { return `${this.host.section.id}/table ${this.id}/${what}`; }
  private typed(what: string, box: HTMLElement, text: string, save: Promise<boolean>, saved: () => unknown, name = '', now?: () => HTMLElement | undefined): void {
    this.host.saveTyped?.({ field: this.field(what), box, text, name, saved, now }, whyNot(save, () => this.why));
  }
  /** The same for a cell, which can be on another row or in another column by the time it is saved. */
  private typedCell(box: SiRichBox, text: string, ids: TableIds | null, r: number, c: number, save: Promise<boolean>): void {
    const saved = (): unknown => {
      if (!this.base) return undefined;
      const now = idsNow({ ...this.base }), [i, j] = ids && now ? [now.rows.indexOf(ids.rows[r]), now.cols.indexOf(ids.cols[c])] : [r, c];
      return cellAt(this.base, i, j)?.text;
    };
    this.typed(`cell ${ids?.rows[r] ?? r} ${ids?.cols[c] ?? c}`, box.el, text, save, saved, '', () => this.boxNow(ids, r, c)?.el);
  }

  /** Save the label typed. One that could not be saved is not the table's yet: it is saved again when the page's typing next is. */
  private async saveLabel(): Promise<void> {
    if (!this.t) return;
    const now = this.labelBox.value.trim();
    const save = this.tryChange(() => { this.t!.label = now; }, false);
    this.typed('label', this.labelBox, now, save, () => this.base?.label, 'Label');
    if (await save) { this.host.labelChanged?.(); return; }
    if (this.t.label !== now) return;
    // (as the file has it, and not another label that could not be saved)
    if (this.base && 'label' in this.base) this.t.label = this.base.label; else delete this.t.label;
  }

  /** The footnotes as typed; put back as they were when they can't be saved, so nothing saved later takes them along (they stay in their box, saved with it). */
  private async saveNotes(v: string): Promise<void> {
    if (!this.t) return;
    const now = v.split('\n').filter((x) => x.trim());
    this.notesShown = v;
    const save = this.tryChange(() => { this.t!.footnotes = now; }, false);
    if (this.noteBox) this.typed('footnotes', this.noteBox.el, v, save, () => this.base && footnotesOf(this.base).join('\n'));
    if (await save) return;
    this.noteBox?.unsaved();
    // (what the box shows is not the table's: another program's footnotes are not put over it)
    // (the file's own: two typed one after the other may both have failed)
    if (this.notesShown === v) this.notesShown = this.base ? footnotesOf(this.base).join('\n') : '';
    // (typed or taken from the file since: that stays)
    if (JSON.stringify(this.t.footnotes) !== JSON.stringify(now)) return;
    // (as last saved, which may be another program's now, and not another text that could not be saved)
    if (this.base && 'footnotes' in this.base) this.t.footnotes = cloneJson(this.base.footnotes); else delete this.t.footnotes;
  }

  private bottom(): HTMLElement {
    const box = el('div', 'si-tbottom');
    const lab = el('label', 'si-part');
    this.labelBox.value = String(this.t!.label ?? '');
    this.labelBox.placeholder = this.autoLabel ? `${this.autoLabel} (automatic)` : 'Automatic';
    markField(this.labelBox, this.field('label'));
    this.labelBox.addEventListener('change', () => void this.saveLabel());
    lab.append('Label', this.labelBox);
    lab.title = 'The table’s label, typed over the automatic one (Table S1, S2…)';
    const row = el('div', 'si-objrow');
    row.append(lab);
    if (this.host.caption && this.host.captionChanged) {
      const changed = this.host.captionChanged;
      this.captionBox = new SiRichBox(this.host.caption(this.id), {
        label: this.host.label,
        mentionable: this.host.mentionable,
        refused: (m) => this.host.flash(m),
        changed: (v, knew) => {
          if (this.host.project.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
          for (const b of this.boxes) b.commit();
          const done = (ok: boolean): boolean => { if (ok) changed(this.id, v); else this.captionBox?.unsaved(); return ok; };
          const typed = (save: Promise<boolean>): void => this.typed('caption', this.captionBox!.el, v, save, () => this.host.caption!(this.id));
          if (!this.host.captionStep) { typed(this.save(v, knew).then(done)); return; }
          let ok = false;
          typed(this.host.captionStep(async () => { ok = await this.save(v, knew); }).then(() => done(ok), (e: unknown) => {
            this.why = e;
            this.host.flash(`The table could not be saved: ${e instanceof Error ? e.message : String(e)}`);
            return done(false);
          }));
        },
      }, false, 'Caption of the table');
      markField(this.captionBox.el, this.field('caption'));
      if (this.host.captionSrc) this.captionBox.el.dataset.src = this.host.captionSrc(this.id);
      row.append(captionPart(this.captionBox, 'table'));
    }
    const nh = el('div', 'si-sub', 'Footnotes');
    addInfo(nh, 'Printed under the table, one a line. Type a footnote mark as a superscript (Ctrl+Shift+=), as in the cells.');
    this.noteBox = new SiRichBox(footnotesOf(this.t!).join('\n'), {
      label: this.host.label,
      mentionable: this.host.mentionable,
      refused: (m) => this.host.flash(m),
      changed: (v) => void this.saveNotes(v),
    }, true, 'a) Isolated yield. b) Determined by ¹H NMR.');
    this.notesShown = this.noteBox.text;
    this.notes = el('div', 'si-tnotes');
    this.notes.append(nh, this.noteBox.el);
    box.append(row, this.notes);
    return box;
  }

  // ------------------------------------------------------------------ the grid

  private paint(): void {
    const t = this.t!;
    for (const u of this.urls) URL.revokeObjectURL(u);
    Object.freeze(this.urls);
    this.urls = [];
    if (this.gone) return;
    this.boxes = [];
    const head = Math.max(0, Math.round(Number(t.header_rows ?? 1)) || 0);
    const rows = rowsOf(t);
    const cols = (t.columns as unknown[]) ?? [];
    const byRow: Span[][] = rows.map(() => []);
    for (const s of spans(t)) byRow[s.r].push(s);
    const body = el('tbody');
    rows.forEach((_, r) => {
      const tr = el('tr');
      if (r < head) tr.className = 'si-thead';
      if (r === head - 1) tr.classList.add('si-thead-last');
      for (const s of byRow[r]) {
        const cell = cellAt(t, s.r, s.c)!;
        const td = el('td');
        if (s.rows > 1) td.rowSpan = s.rows;
        if (s.cols > 1) td.colSpan = s.cols;
        const align = ['left', 'center', 'right'].includes(String(cell.align)) ? String(cell.align) : String(cols[s.c] ?? 'center');
        td.style.textAlign = align;
        td.dataset.r = String(s.r);
        td.dataset.c = String(s.c);
        if (typeof cell.image === 'string' && cell.image) td.append(this.picture(cell));
        const box = new SiRichBox(typeof cell.text === 'string' ? cell.text : '', {
          label: this.host.label,
          mentionable: this.host.mentionable,
          refused: (m) => this.host.flash(m),
          changed: (v) => { const c = cellAt(this.t!, s.r, s.c); if (c) { c.text = v; const ids = idsNow(this.t!), save = this.save(); this.typedCell(box, v, ids, s.r, s.c, save); void save.then((ok) => { if (!ok) { box.unsaved(); if (!this.boxes.includes(box)) this.boxNow(ids, s.r, s.c)?.unsaved(); } }); } },
        }, true);
        box.el.addEventListener('focus', () => { if (!this.shift && !this.refocusing) this.pick(s.r, s.c, false); });
        td.addEventListener('mousedown', (e) => {
          // Border Painter: the edge of the cell nearest the click gets the pen's line (drag along several)
          if (this.host.painter() && e.button === 0) { e.preventDefault(); this.startPainting(); this.paintAt(td, s.r, s.c, e); return; }
          this.shift = e.shiftKey; if (e.shiftKey) { e.preventDefault(); this.pick(s.r, s.c, true); }
        });
        td.addEventListener('mousemove', (e) => { if (this.drag && e.buttons === 1) this.paintAt(td, s.r, s.c, e); });
        td.addEventListener('mouseup', () => { this.shift = false; });
        this.boxes.push(box);
        td.append(box.el);
        tr.append(td);
      }
      body.append(tr);
    });
    this.grid.replaceChildren(body);
    this.showLines();
    this.showSel();
  }

  /**
   * The table's lines as they print (the ACS rules and the cells' own borders), its shading, each
   * cell's alignment down and margins, and the columns' widths; the edges with no line show as
   * faint dashed lines, to see the cells. `td`: a look not kept yet (a Border Painter drag).
   */
  showLines(td: TableData | null = this.tableData()): void {
    if (!td) return;
    const res = td === this.cache?.td ? this.resolved()! : resolveTable(td);
    // (each line as it is drawn on the page: its width, dashes and double lines from strokeOf)
    const css = (e: Edge | null | undefined): string => {
      if (!e) return '1px dashed var(--line)';
      const s = strokeOf(e);
      const px = Math.max(1, Math.round(s.w * PX * 2) / 2);
      const color = e.color === '#000000' ? 'var(--text)' : e.color;
      const kind = s.double ? 'double' : !s.dash.length ? 'solid' : s.dash[0] <= s.w ? 'dotted' : 'dashed';
      return `${s.double ? Math.max(3, px * 3) : px}px ${kind} ${color}`;
    };
    for (const td0 of this.grid.querySelectorAll<HTMLElement>('td')) {
      const r = Number(td0.dataset.r), c = Number(td0.dataset.c);
      const cell = td.rows[r]?.[c];
      const rows = cell?.rowSpan ?? 1, cols = cell?.span ?? 1;
      td0.style.borderTop = css(res.h[r]?.[c]);
      td0.style.borderBottom = css(res.h[r + rows]?.[c]);
      td0.style.borderLeft = css(res.v[r]?.[c]);
      td0.style.borderRight = css(res.v[r]?.[c + cols]);
      td0.dataset.fill = res.fill[r]?.[c] ?? '';
      td0.style.verticalAlign = cell?.valign === 'center' ? 'middle' : cell?.valign ?? 'top';
      const m = cellMargins(td, r, c);
      td0.style.padding = `${m.top * PX}px ${m.right * PX}px ${m.bottom * PX}px ${m.left * PX}px`;
    }
    this.showSel(false);
    // the columns' widths, as shares of the text's width (the page here is as wide as the card):
    // every column with its width, or only those typed, the others fitting their text
    const textW = this.host.textWidth();
    const n = td.cols.length;
    const typed = this.t ? columnWidthsCm(this.t, n) : [];
    const fixed = !td.autofit;
    const total = td.cols.reduce((x, y) => x + y, 0);
    const some = typed.some((w) => w !== null);
    this.grid.style.width = fixed && total ? `${Math.min(100, Math.round((total / textW) * 1000) / 10)}%` : '';
    this.grid.style.tableLayout = fixed ? 'fixed' : '';
    let colgroup = this.grid.querySelector('colgroup');
    if (!fixed && !some) { colgroup?.remove(); return; }
    if (!colgroup) { colgroup = el('colgroup'); this.grid.prepend(colgroup); }
    colgroup.replaceChildren(...td.cols.map((w, k) => {
      const col = el('col');
      if (fixed) col.style.width = `${Math.round((w / total) * 1000) / 10}%`;
      else if (typed[k] !== null) col.style.width = `${Math.round(w * PX)}px`;
      return col;
    }));
  }
  private shift = false;
  /** A focus put back by the editor itself (it doesn't pick the cell again). */
  private refocusing = false;
  /** A Border Painter drag: the table with the edges painted so far (kept as one step of Undo when the button is let go). */
  private drag: { td: TableData; paint: PaintDrag } | null = null;

  private startPainting(): void {
    const td = this.tableData(), pen = this.host.painter();
    if (!td || !pen) return;
    if (this.host.project.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    this.drag = { td, paint: new PaintDrag(pen) };
    document.addEventListener('mouseup', () => {
      const d = this.drag;
      this.drag = null;
      if (d?.paint.count) void this.setData(() => d.td, 'Border Painter');
    }, { once: true });
  }

  private paintAt(td: HTMLElement, r: number, c: number, e: MouseEvent): void {
    const d = this.drag;
    if (!d) return;
    const b = td.getBoundingClientRect();
    const next = d.paint.paint(d.td, r, c, nearestSide(e.clientX, e.clientY, b.left, b.top, b.right, b.bottom));
    if (!next) return;
    d.td = next;
    this.showLines(next);
  }

  /** The width of the text this table is set in, in points. */
  textWidth(): number { return this.host.textWidth(); }

  /** Border Painter is on (the crosshair over the cells) or off. */
  showPainting(on: boolean): void { this.grid.classList.toggle('si-painting', on); }

  /** Put the typing back in the selected cell (after a command from the ribbon), the cells selected staying selected. */
  refocus(): void {
    const box = this.grid.querySelector<HTMLElement>(`td[data-r="${this.sel.r}"][data-c="${this.sel.c}"] .si-rich`);
    if (box) this.focusIn(box);
  }

  private picture(cell: Json): HTMLElement {
    return this.pics.preview(String(cell.image), this.urls, undefined, Number(cell.image_width) || 0);
  }

  private pick(r: number, c: number, extend: boolean): void {
    if (!extend) this.anchor = { r, c };
    const a = this.anchor;
    const o = ownerOf(this.t!, r, c) ?? { r, c, rows: 1, cols: 1 };
    this.sel = extend ? blockAround(this.t!, a.r, a.c, o.r + o.rows - 1, o.c + o.cols - 1) : blockAround(this.t!, r, c, r, c);
    if (extend) this.sel = blockAround(this.t!, Math.min(a.r, o.r), Math.min(a.c, o.c), Math.max(a.r, o.r + o.rows - 1), Math.max(a.c, o.c + o.cols - 1));
    this.showSel();
  }

  private showSel(tell = true): void {
    const s = this.sel;
    for (const td of this.grid.querySelectorAll<HTMLElement>('td')) {
      const r = Number(td.dataset.r), c = Number(td.dataset.c);
      const inSel = s.rows * s.cols > 1 && r >= s.r && r < s.r + s.rows && c >= s.c && c < s.c + s.cols;
      td.classList.toggle('si-tsel', inSel);
      // (the cell's shading, under the selection's color while selected)
      td.style.background = inSel ? '' : td.dataset.fill ?? '';
    }
    if (tell) this.host.selectionChanged(this);
  }

  private selected(): Json | null { return this.t ? cellAt(this.t, this.sel.r, this.sel.c) : null; }

  // ------------------------------------------------------------------ changes

  /** Save the table; false when it could not be (said to the person). */
  private save(caption?: string, captionWas?: readonly string[]): Promise<boolean> {
    let ok = true, ids: TableIds | null = null, typing: Typing | null = null;
    this.saves++;
    this.pending = this.pending.then(async () => {
      try {
        const was = this.base;
        // (what this editor didn't change is taken from the file: a change made in the Live Preview meanwhile stays)
        const saved = await this.host.project.saveTableEdits(this.host.section, this.id, this.t!, caption, this.base ?? undefined, {
          room: MAX_EDITED_CELLS - this.beside(),
          before: () => { for (const b of this.boxes) b.commit(); ids = idsNow(this.t!); typing = this.typingNow(); },
          // (from here on the table is an edit of what the file has now, also when it can't be written)
          changed: (told, file) => { this.base = cloneJson(file); this.merged(ids, told, typing); this.showNotes(was); },
          captionWas,
          replacedCaption: () => this.host.flash('This table’s caption was also changed in the project’s folder. The one entered here was kept.'),
        });
        // (as this table is when it is shown again: a file with short rows, or more columns than here, is no edit of this editor's)
        squareUp(saved);
        this.base = saved;
        this.failed = false;
        this.showNotes(was);
        // (the look of the whole table may be the file's)
        if (JSON.stringify(was?.[FORMAT_KEY]) !== JSON.stringify(saved[FORMAT_KEY])) this.cache = null;
      } catch (e) {
        ok = false;
        this.failed = true;
        this.why = e;
        // (what a save of the project made now lacks: it may have failed before anything was written)
        this.host.project.refusals++;
        this.host.flash(`The table could not be saved: ${e instanceof Error ? e.message : String(e)}`);
      }
    }).then(() => {}, () => {});
    return this.pending.then(() => ok);
  }

  /** The label and footnotes that were taken from the file (`was`: the table as it was saved before) in their boxes, unless something else is being typed there. */
  private showNotes(was: Json | null): void {
    const t = this.t!, label = String(t.label ?? ''), notes = footnotesOf(t).join('\n');
    if (this.labelBox.value.trim() === String(was?.label ?? '') && label !== this.labelBox.value.trim()) this.labelBox.value = label;
    if (was && notes !== footnotesOf(was).join('\n') && this.noteBox?.text === this.notesShown) { this.noteBox.set(notes); this.notesShown = this.noteBox.text; }
  }
  /** The Footnotes box's text as it was read or last saved. */
  private notesShown = '';

  /** How often the table got other rows or columns, or anything in them, from its file. */
  private merges = 0;

  /** What the person is told where both changed one thing. */
  private tell({ replaced, kept, isBoth, below }: Told): void {
    const list = (l: string[]): string => { const said = [...new Set(l)], shown = said.length > 6 ? [...said.slice(0, 5), `${said.length - 5} more`] : said; return shown.length < 2 ? shown.join('') : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`; };
    const say = [
      ...(isBoth ? [`Another program saved it, so its rows can’t be matched to yours: the file’s ${below?.includes('part') ? 'changed rows were' : 'table was'} added below yours. Delete the rows you don’t need.`] : []),
      ...(below?.includes('columns') ? ['Its columns are in another order than yours.'] : []),
      ...(below?.includes('count') ? ['The file’s table has another number of columns than before.'] : []),
      ...(below?.includes('shifted') ? ['Your table has other columns than the file, so the added rows don’t line up with yours.'] : []),
      ...(replaced.length ? [`What you entered was kept in place of ${list(replaced)}.`] : []),
      ...(kept?.length ? [`Your change to the ${list(kept)} was left out, because the file’s rows or columns are different now.`] : []),
    ];
    if (say.length) this.host.flash(`This table was also changed in the project’s folder. ${say.join(' ')}`);
  }

  /** The table got something from its file (`ids`: what its own rows and columns were called): shown again, with the cells that were selected still so, and what is selected in the text (`typing`). */
  private merged(ids: TableIds | null, told: Told, typing: Typing | null): void {
    this.merges++;
    this.cache = null;
    // (a line being painted is of the table as it was)
    this.drag = null;
    this.tell(told);
    if (this.gone) return;
    this.repaint(ids, typing);
  }

  /** Shown again after rows or columns came or went (`ids`: what they were called), the same cells selected. */
  private repaint(ids: TableIds | null, typing: Typing | null): void {
    const t = this.t!, s = this.sel, now = (squareUp(t), tableIds(t)), rows = rowsOf(t).length, cols = colCount(t);
    const at = (was: string[] | undefined, is: string[] | undefined, i: number, n: number): number => { const k = was && is ? is.indexOf(was[i]) : -1; return Math.max(0, Math.min(k < 0 ? i : k, n - 1)); };
    const [r0, r1] = [s.r, s.r + s.rows - 1].map((i) => at(ids?.rows, now?.rows, i, rows)), [c0, c1] = [s.c, s.c + s.cols - 1].map((i) => at(ids?.cols, now?.cols, i, cols));
    this.paint();
    if (!rows || !cols) return;
    this.pick(r0, c0, false);
    if (s.rows * s.cols > 1) { this.sel = blockAround(t, r0, c0, r1, c1); this.showSel(); }
    if (!typing) return;
    // (the caret in the cell it was in, which need not be the first one selected; in none when that one is gone)
    const [r, c] = [now && ids ? now.rows.indexOf(ids.rows[typing.r]) : typing.r, now && ids ? now.cols.indexOf(ids.cols[typing.c]) : typing.c];
    const box = this.grid.querySelector<HTMLElement>(`td[data-r="${r}"][data-c="${c}"] .si-rich`);
    if (!box) return;
    this.focusIn(box);
    if (typing.sel) selectIn(box, typing.sel);
  }

  /** The box of the cell that was at `r`, `c` when the rows and columns were called `ids`, in the table as it is shown now. */
  private boxNow(ids: TableIds | null, r: number, c: number): SiRichBox | undefined {
    const now = tableIds(this.t!), [i, j] = ids && now ? [now.rows.indexOf(ids.rows[r]), now.cols.indexOf(ids.cols[c])] : [r, c];
    const el = this.grid.querySelector(`td[data-r="${i}"][data-c="${j}"] .si-rich`);
    return this.boxes.find((b) => b.el === el);
  }

  /** The cell being typed in, and what is selected in its text. */
  private typingNow(): Typing | null {
    const box = this.boxes.find((b) => b.el === document.activeElement)?.el, td = box?.closest('td');
    return box && td ? { r: Number(td.dataset.r), c: Number(td.dataset.c), sel: selectionIn(box) } : null;
  }

  private focusIn(box: HTMLElement): void {
    this.refocusing = true;
    try { box.focus({ preventScroll: true }); } finally { this.refocusing = false; }
  }

  /**
   * The table as it is now, for a command that is given now and done later (after a save, or a
   * dialog): it is done to the cells that were there, wherever they are by then.
   */
  private seen(): Seen { return { t: cloneJson(this.t!), merges: this.merges }; }

  /**
   * Change the table, save it, and (`repaint`) show it again with the selection kept where it can
   * be. With a `label` (a command, not typing) it is one step of Undo, named for it:
   * what was typed is saved first, as its own step, and a change the project refuses (it was read
   * again meanwhile) is said and leaves the table as it was. `seen`: the table the command was
   * given for, when that was before now; `first`: what it needs written before (a picture), taken back
   * with the step when the table can't be saved. Whether it was saved.
   */
  private async tryChange(f: () => void, repaint = true, label = '', seen?: Seen, first?: () => Promise<void>): Promise<boolean> {
    if (!this.t) return false;
    // (nothing changes in a project open read-only: not the table shown either)
    if (this.host.project.readOnly) { this.why = null; this.host.flash('This SI project is open read-only.'); return false; }
    for (const b of this.boxes) b.commit();
    let ok = true;
    if (label) seen ??= this.seen();
    const n0 = rowsOf(this.t).length, m0 = colCount(this.t);
    const changed = (): void => { squareUp(this.t!); this.cache = null; };
    if (label) {
      await this.pending;
      try {
        const step = (f: () => Promise<void>): Promise<void> => this.host.step(label, f);
        const run = async (): Promise<void> => {
          await first?.();
          const before = cloneJson(this.t!), was = this.base, had = this.merges;
          if (seen && seen.merges !== this.merges) this.doneTo(seen, f, before);
          else f();
          changed();
          // (one that can't be saved, which save says, is not shown either)
          if (!(await this.save())) {
            // (what came from the file while it was tried stays)
            this.t = before;
            if (was && this.base && this.base !== was && this.merges !== had) {
              // (the two are too large together: the table as it was, still without the file's change, which the next save finds)
              try { this.t = mergeWhole(was, before, this.base).table; } catch (e) { if (!(e instanceof TooManyCells)) throw e; this.base = was; }
            }
            this.cache = null;
            ok = false;
            if (first) throw new Error('');
          }
        };
        await (first ? pictureStep(this.host.project.folder, step, run) : step(run));
      } catch (e) {
        // (a table that could not be saved has been said by save)
        if (ok) { this.host.flash(e instanceof Error ? e.message : String(e)); return false; }
      }
    } else {
      // (at once: commit() waits for the save this starts)
      f();
      changed();
      ok = await this.save();
    }
    if (!repaint || this.gone) return ok;
    // (rows or columns the save took from the file)
    squareUp(this.t);
    const rows = rowsOf(this.t).length, n = colCount(this.t);
    const was = this.sel;
    const typing = this.grid.contains(document.activeElement) || document.activeElement === document.body;
    const r = Math.min(was.r, rows - 1), c = Math.min(was.c, n - 1);
    this.paint();
    this.pick(r, c, false);
    // (a block selected stays selected after a command that changes no rows or columns: Borders, Shading, Select Table…)
    if (label && rows === n0 && n === m0 && was.r + was.rows <= rows && was.c + was.cols <= n && was.rows * was.cols > 1) {
      this.sel = blockAround(this.t, was.r, was.c, was.r + was.rows - 1, was.c + was.cols - 1);
      this.showSel();
    }
    // (the cells drawn again: the typing goes back to the cell it was in, not to the page)
    if (typing) this.refocus();
    return ok;
  }

  /** tryChange, for a command that does nothing more once it is done. */
  private change(...a: Parameters<SiTableEditor['tryChange']>): Promise<void> { return this.tryChange(...a).then(() => {}); }

  /** A command for the table as it was (`seen`), done to that and put together with the table as it is now. */
  private doneTo(seen: Seen, f: () => void, now: Json): void {
    const ids = idsNow(now);
    try {
      this.t = cloneJson(seen.t);
      f();
      squareUp(this.t);
      const got = mergeWhole(seen.t, this.t, now, MAX_EDITED_CELLS - this.beside());
      if (tableSize(got.table) + this.beside() > MAX_EDITED_CELLS) throw new Error(PAGE_FULL);
      this.t = got.table;
      this.tell(got);
      this.merges++;
      this.repaint(ids, null);
    } catch (e) { this.t = now; throw e instanceof TooManyCells ? new Error(PAGE_FULL) : e; }
  }

  private align(a: Align): Promise<void> {
    const s = this.sel;
    return this.change(() => {
      const t = this.t!;
      const whole = s.r === 0 && s.rows === rowsOf(t).length;
      for (const x of spans(t)) {
        if (x.r < s.r || x.r >= s.r + s.rows || x.c < s.c || x.c >= s.c + s.cols) continue;
        const cell = cellAt(t, x.r, x.c)!;
        if (whole) delete cell.align; else cell.align = a;
      }
      if (whole) for (let c = s.c; c < s.c + s.cols; c++) (t.columns as unknown[])[c] = a;
    }, true, a === 'center' ? 'Center' : a === 'right' ? 'Align Right' : 'Align Left');
  }

  // ------------------------------------------------------------------ pictures

  /** The picture just chosen (`got`: one was; written in this same step of Undo) into the cell selected when it was asked for; `id`: its compound, mentioned under it when the cell has no text yet. */
  private async put(at: Span, seen: Seen, got: string | null, what = 'Insert Picture', id = ''): Promise<void> {
    if (!got || !this.t) return;
    const cell = cellAt(seen.t, at.r, at.c);
    const w = cell && Number(cell.image_width) > 0 ? Number(cell.image_width) : 0;
    if (seen.merges === this.merges) this.sel = at;
    let file = '';
    await this.change(() => {
      setPicture(this.t!, at.r, at.c, file, w);
      const now = id ? cellAt(this.t!, at.r, at.c) : null;
      if (now && !String(now.text ?? '').trim()) now.text = `**@{${id}}**`;
    }, true, what, seen, async () => { file = await this.pics.writePending(got); });
  }

  private async pictureFile(): Promise<void> { if (!this.t) return; const at = { ...this.sel }, seen = this.seen(); await this.put(at, seen, await this.pics.fromFile('Picture for the cell')); }

  private beside(): number { return this.host.cellsBeside?.(this) ?? 0; }

  /** Refuse a change that gives the table this many more rows and columns, when the page would have too many cells (change says it and leaves the table as it was). */
  private checkRoom(rows: number, cols: number): void {
    const t = this.t!;
    if ((rowsOf(t).length + rows) * (colCount(t) + cols) + this.beside() > MAX_EDITED_CELLS) throw new Error(PAGE_FULL);
  }

  private async pasteBlock(at: Span, rows: PastedRows, seen?: Seen): Promise<void> {
    await this.change(() => {
      // (one cut to its first rows as it was read has too many as well)
      if (rowsLeftOut(rows)) throw new Error(PAGE_FULL);
      const cells = pastedBlock(rows), t = this.t!;
      this.checkRoom(Math.max(0, at.r + cells.length - rowsOf(t).length), Math.max(0, at.c + cells.reduce((n, r) => Math.max(n, r.length), 0) - colCount(t)));
      pasteCells(t, at.r, at.c, cells);
    }, true, 'Paste', seen);
  }

  private async pasteButton(): Promise<void> {
    if (!this.t) return;
    const at = { ...this.sel }, seen = this.seen();
    const p = await this.host.readClipboard().catch(() => null);
    if (p?.kind === 'table') { await this.pasteBlock(at, p.rows, seen); return; }
    await this.put(at, seen, p ? await this.pics.fromRead(p) : await this.pics.fromClipboard(), 'Paste');
  }

  private pasteEvent(e: ClipboardEvent): void {
    const d = e.clipboardData;
    if (!d) return;
    const text = d.getData('text/plain'), html = d.getData('text/html');
    const files = [...d.files].some((f) => f.type.startsWith('image/'));
    // (plain text, one cell's worth, is typed into the cell as usual)
    // (a tab it starts or ends with is an empty first or last cell, so it isn't trimmed off)
    const cells = /<table[\s>]/i.test(html) || isCellBlock(text);
    const refused = copyWasRefused();
    const drawing = refused || /<CDXML|^\s*<\?xml/i.test(text);
    if (!files && !cells && !drawing) return;
    e.preventDefault();
    e.stopPropagation();
    if (!this.t) return;
    const at = { ...this.sel }, seen = this.seen(), box = (e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement)?.closest<HTMLElement>('.si-rich') ?? null, chosen = box && selectionIn(box);
    void this.host.readClipboard(e).then(async (p) => {
      if (p.kind === 'table') { await this.pasteBlock(at, p.rows, seen); return; }
      const rel = await this.pics.fromPasted(p);
      if (rel) await this.put(at, seen, rel, 'Paste');
      else if (text && !refused) {
        // (with no box of its own, never into one of the page opened meanwhile)
        if (!box && this.gone) { this.host.flash('The table was drawn again or another page was opened while the clipboard was read, so nothing was pasted. Paste it again.'); return; }
        // (into the cell it was given for, also when another box has the keys by now)
        let back = (): void => {};
        if (box && document.activeElement !== box) {
          if (!box.isConnected) { this.host.flash('The table was drawn again while the clipboard was read, so nothing was pasted. Paste it again.'); return; }
          back = keysNow();
          this.focusIn(box);
          if (chosen) selectIn(box, chosen);
        }
        // (one cell copied from Excel or Word, or lines of a Word text: its bold, italics, sub- and superscripts kept, as in the page's other boxes)
        const left = { out: false }, clean = html ? cleanPastedHtml(html, false, refKeeper({}), left) : '';
        if (clean && (hasFormatting(clean) || left.out)) { if (box) putHtml(box, clean); else document.execCommand('insertHTML', false, clean); }
        else if (!left.out) document.execCommand('insertText', false, text.replace(/\s+/g, (run) => (run.includes('\n') ? ' ' : run)));
        // (the person went on typing elsewhere meanwhile: the keys go back there)
        back();
      }
    });
  }

  private async drawStructure(): Promise<void> {
    if (!this.t) return;
    const at = { ...this.sel }, seen = this.seen();
    const cell = this.selected();
    await this.put(at, seen, await this.pics.draw(typeof cell?.image === 'string' ? cell.image : '', 'Table cell picture'), 'Draw Structure');
  }

  private async fromCompound(): Promise<void> {
    if (!this.t) return;
    const at = { ...this.sel }, seen = this.seen();
    const got = await this.pics.fromCompound();
    if (!got) return;
    // (its ID in bold under the structure, when the cell has no text yet)
    await this.put(at, seen, got.rel, 'Insert Compound', got.id);
  }
}
