// The Knowledge Base window (Chemistry > Knowledge Base…, in every mode): reference tables to look
// things up in while working, without a drawing. One search box finds rows by name, CAS number,
// formula or SMILES, and a number typed alone (2.17) finds the chemical shifts near it. A SMILES
// (typed, or the structure selected in the drawing) finds that compound and then every compound
// containing it. Each table
// can be filtered by a column (Solvent, Kind), sorted by any column, and copied to paste into a
// sheet or document. Every abbreviation shows what it means when the mouse rests on it.
//
// Tables you import (a CSV or tab-separated file, or text pasted from a spreadsheet) are kept on
import { addCloseX } from './window-x';
// this computer only, for data you have a copy of but the program can't carry.

import { BUILT_IN_TABLES, LATER_ROWS, LATER_TABLES } from '../kb/data';
import { explainPieces, glossaryEntry } from '../kb/glossary';
import { CANONICAL_ROWS, COL_MAX, COL_MIN, LINKS_COL, PRESENT, filterValues, findRows, groupRows, inlineGroups, isCas, isKbTable, layoutId, looksLikeSmiles, moveColumn, orderColumns, parseUserTable, sortRows, tableTsv, type KbColumn, type KbLayout, type KbTable, type RowMatch } from '../kb/tables';
import { bestSolventHeading, isNmrSolventName, isSolventHeading, listsNmrSolvents, looksDeuterated, matchSolvent, namesSolvent } from '../chem/nmr/known-peaks';
import { showContextMenu } from './context-menu';
import { ask } from './ask';
import { drawToolsRow, type DrawToolsHost } from './draw-tools';
import { infoIcon, setInfo } from './info-tip';
import { templateIcon } from './template-icons';
import { svgNode } from './svg-node';
import { prettyChem } from '../kb/pretty';
import type { Template } from '../chem/templates';
import type { Contents } from '../model';
import { dragPress } from './drag-press';
import { windowOpened } from './window-open';
import { keepAboveFoot } from './float-box';

/** How long the engine is left alone before the rows it couldn't read are asked about again, when it has read none of them since. */
const UNREAD_AGAIN = 30_000;

/** A structure picture in a table cell, in pixels. */
const PIC = 48;
/** A series' parent compound on its group heading, in pixels. */
const GROUP_PIC = 40;
/** The structure shown beside a solvent's name, in pixels. */
const STRUCTURE_PIC = 120;

/** The Look up column (each row's links), placed and sized like the table's own columns. */
const LOOK_UP: KbColumn = { key: LINKS_COL, label: 'Look up' };

/** Rows built when a table is shown, and how many more each time it is scrolled near its end. */
const FIRST_ROWS = 60;
const MORE_ROWS = 300;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

const button = (label: string, title: string, on: () => void, primary = false): HTMLButtonElement => {
  const b = el('button', { type: 'button', textContent: label, title });
  if (primary) b.className = 'primary';
  b.addEventListener('click', on);
  return b;
};

/** Text with its abbreviations explained on hover (each one an <abbr> with its meaning as the tooltip). */
export function explained(text: string, nuclei = false): DocumentFragment {
  const f = document.createDocumentFragment();
  // formulas with real subscripts (CDCl₃), nuclei with superscripts (¹H): shown so (tooltips too), searched as typed
  for (const p of explainPieces(text)) { const t = prettyChem(p.text, nuclei); f.append(p.tip ? el('abbr', { title: prettyChem(p.tip) }, withSigma(t)) : withSigma(t)); }
  return f;
}

/** Text with the m and p of Hammett's σm and σp as italic subscripts. */
function withSigma(text: string): DocumentFragment | string {
  if (!/σ[mpoIR]/.test(text)) return text;
  const f = document.createDocumentFragment();
  for (const part of text.split(/(σ[mpoIR](?![A-Za-z]))/)) {
    if (/^σ[mpoIR]$/.test(part)) f.append('σ', el('sub', {}, el('i', { textContent: part[1] })));
    else if (part) f.append(part);
  }
  return f;
}

/**
 * Text with a minus sign for each hyphen before a number that is a sign ("-94.3", "(-0.17)",
 * "< -1", "≈-2", "ca. -40", "4.2 -1.3", "1 -2 -3") or an exponent's ("1.2e-5"), not a range
 * ("5-10", or "5 -10": two whole numbers, the second the larger, with a space before the hyphen
 * only, and no other number in the cell), a CAS RN ("64-17-5") or a name's hyphen ("(-)-menthol").
 */
const signed = (text: string): string => {
  const range = /^\s*(\d+)\s+-(\d+)(?![.,]?\d)\D*$/.exec(text);
  if (range && Number(range[2]) > Number(range[1])) return text;
  return text.replace(/(^|[\s(~<>=:;,/≈≤≥])-(?=\.?\d)/g, '$1−').replace(/(\d[eE])-(?=\d)/g, '$1−');
};

/**
 * A text cell with minus signs for its negative numbers when it reads as a number or numbers
 * ("-94.3", "-0.17", "~-2", "-1.7 (approx.)", "ca. -40"): the solvents', Hammett and pKa tables keep their
 * values as text. Other text (a name, a CAS RN) is left as it is.
 */
export function minusSigns(text: string): string {
  // (after a word or two first, "ca. -40" or "approx. -1.7", too; runs of spaces are read as one,
  // so a cell padded with thousands of them doesn't make the test try every split of the run)
  return /^(?:[A-Za-z]{1,8}\.? ){0,2}[~<>≈≤≥(]? ?-?\.?\d/.test(text.trim().replace(/\s+/g, ' ')) ? signed(text) : text;
}

/**
 * A cell's text with its abbreviations explained. A short list cell (multiplicities "sept, s")
 * is explained piece by piece, so a lone "s" or "t" gets its tooltip there and nowhere else.
 */
function cellExplained(text: string, list: boolean, nuclei = false): DocumentFragment {
  if (!list) return explained(text, nuclei);
  const f = document.createDocumentFragment();
  for (const part of text.split(/(,\s*)/)) f.append(/^,/.test(part) ? part : explained(part, nuclei));
  return f;
}

/** A table's NMR solvent filter column (an impurity table's), if it has one: a table of shifts with a Solvent column. */
function solventColumn(t: KbTable): KbColumn | undefined {
  const shiftCols = t.columns.filter((c) => c.shift);
  if (!shiftCols.length) return undefined;
  const multiPerNucleus = shiftCols.filter((c) => c.shift === '1H').length > 1 || shiftCols.filter((c) => c.shift === '13C').length > 1;
  // (two shift columns of one nucleus are one per solvent only when the first column doesn't list
  // NMR solvents: "Solvent, 1H observed, 1H literature" is a row per solvent)
  // (a first column of NMR solvents is a row per solvent: its shift columns are impurities, "13C
  // C5D5N" pyridine's, even when they name solvents; the rows are read only under a Solvent heading)
  const first = t.columns[0];
  // (or one whose names all say they are deuterated, CD3NO2 and other solvents not listed)
  const firstCells = () => t.rows.map((r) => r?.[first.key]).filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  const firstNamesSolvents = !!first && isSolventHeading(first.label)
    && (t.rows.some((r) => isNmrSolventName(r?.[first.key])) || listsNmrSolvents(firstCells()));
  const perSolvent = !firstNamesSolvents && (multiPerNucleus || shiftCols.some((c) => typeof c.label === 'string' && namesSolvent(c.label)));
  const isSolCol = (c: KbColumn) => !c.shift && !c.hidden && !c.picture && c.filter !== 'present' && isSolventHeading(c.label);
  // (the best such column, so a later Medium column never overrides an earlier Solvent one)
  // (a first column counts only when all it lists are NMR solvents: acetone, ethyl acetate and water (D2O) under "Solvent" are the impurities)
  return bestSolventHeading(t, (c, k) => isSolCol(c) && (k > 0 || (!perSolvent && listsNmrSolvents(firstCells()))))?.col;
}

export { matchSolvent };

const NMR_SOLVENT_KEY = 'chem-illustrator.kb.nmrSolvent';
/** Compact rows (one line each, structures behind the name): kept on this computer. */
const COMPACT_KEY = 'chem-illustrator.kb.compact';
function readCompact(): boolean {
  try { return localStorage.getItem(COMPACT_KEY) === '1'; } catch { return false; }
}
function writeCompact(on: boolean): void {
  try { if (on) localStorage.setItem(COMPACT_KEY, '1'); else localStorage.removeItem(COMPACT_KEY); } catch { /* not kept */ }
}
function readNmrSolvent(): string {
  try { return localStorage.getItem(NMR_SOLVENT_KEY) ?? ''; } catch { return ''; }
}
function writeNmrSolvent(v: string): void {
  try { if (v) localStorage.setItem(NMR_SOLVENT_KEY, v); else localStorage.removeItem(NMR_SOLVENT_KEY); } catch { /* not kept */ }
}

/** Tables imported in this session, to keep their ids apart. */
let importSeq = 0;

/** The last change to the imported tables still being saved in this window: each change waits for the one before. */
let savingImported: Promise<unknown> = Promise.resolve();

/** How long one change to the imported tables may take before its write starts (a store that never answers): the next then goes ahead. */
const SAVE_WAIT_MS = 15000;

/** A write in this window has gone on past SAVE_WAIT_MS and isn't done yet: a change asked for now waits for it, and says so. */
let writeIsSlow = false;

/** One change's turn: whether it was given up as too slow, and its start of writing. */
interface SaveTurn {
  isLate(): boolean;
  /** Call right before the write: false when the change was given up (write nothing). From here on it is never given up. */
  startWrite(): boolean;
}

/**
 * Run `job` once every change to the imported tables started before it is done: in this window by a
 * chain of saves, and across windows by a browser lock where the browser has locks (Web Locks API:
 * same-origin windows and tabs wait their turn). So two imports that both read the kept list before
 * either writes can't write over each other. A job that hasn't started to write after SAVE_WAIT_MS
 * gives `late()` (what the caller gets then) and lets the next change go ahead; `job` hears through
 * its turn that it is late, so it writes nothing after that. Once it has started to write it is
 * waited for however long it takes, as the write can still land: `slow()` then says it is still
 * being saved, and the next change waits.
 */
function oneAtATime<T>(job: (turn: SaveTurn) => Promise<T>, late: () => T, slow: () => void): Promise<T> {
  if (writeIsSlow) slow();
  const locks = typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : null;
  const timed = (): Promise<T> => {
    let over = false, writing = false, slowHere = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = new Promise<T>((resolve) => {
      timer = setTimeout(() => {
        if (writing) { writeIsSlow = slowHere = true; slow(); return; }
        over = true;
        resolve(late());
      }, SAVE_WAIT_MS);
    });
    let work: Promise<T>;
    try { work = job({ isLate: () => over, startWrite: () => (writing = !over) }); } catch (e) { work = Promise.reject(e); }
    return Promise.race([work, wait]).finally(() => { clearTimeout(timer); if (slowHere) writeIsSlow = false; });
  };
  const run = (): Promise<T> => {
    if (!locks?.request) return timed();
    // (no lock to be had, a browser refusing it, at once or later: the save goes ahead, as it did before)
    let ran = false;
    let asked: Promise<T>;
    try {
      asked = locks.request('chemweave-kb-imported', () => { ran = true; return timed(); }) as Promise<T>;
    } catch {
      return timed();
    }
    return Promise.resolve(asked).catch((e: unknown) => { if (ran) throw e; return timed(); });
  };
  const next = savingImported.then(run, run);
  savingImported = next.catch(() => {});
  return next;
}

export interface KnowledgeBaseHost {
  flash(msg: string, ms?: number): void;
  /** The canonical SMILES of a structure, or null when it can't be read. */
  canonical(smiles: string): Promise<string | null>;
  /** The tables imported before (JSON), or null when none are kept; rejects when they couldn't be read. */
  readImported(): Promise<string | null>;
  writeImported(json: string): Promise<void>;
  /** Keep a copy of a damaged imported-tables file beside it (never deleted); gives the copy's name. */
  keepDamaged?(text: string): Promise<string>;
  /** A text file the user picks (CSV or tab-separated), or null. */
  pickTable(): Promise<{ name: string; text: string } | null>;
  /** Copy text; false when the clipboard couldn't be used (the host has said so). */
  copyText(text: string): Promise<boolean | void>;
  openUrl(url: string): void;
  /** PubChem's compound number for a CAS number (the big tables carry no CAS numbers). */
  cidForCas?(cas: string): Promise<number | null>;
  /** Which of these SMILES contain the structure (a substructure search): their indexes, or null when the engine isn't ready. */
  contains?(query: string, smiles: string[]): Promise<number[] | null>;
  /** The SMILES of the structure selected in the drawing, or a sentence saying why there is none. */
  selected?(): Promise<{ smiles: string } | string>;
  /** Drawing the structure to search for with the program's drawing tools (the Draw window). */
  drawing?: KbDrawing;
  /** Where each table's column layout (widths, order) is kept: the settings file. Without it, only while the program runs. */
  layout?: { get(id: string): KbLayout | undefined; set(id: string, layout: KbLayout | null): void };
}

/** The program's drawing tools, working in the Draw window's box. */
export interface KbDrawing extends DrawToolsHost {
  /** Draw `contents` (null: start empty) in the box `area` gives the place of on screen; `done` hears the drawing when it ends (null: cancelled). */
  start(contents: Contents | null, area: () => DOMRect | null, done: (c: Contents | null) => void): void;
  /** End the drawing: true keeps it (Search), false cancels. */
  finish(keep: boolean): void;
  /** The structure selected in the drawing (read before the Draw window opens), or a sentence saying why there is none. */
  selection(): Contents | string;
  /**
   * A drawing's SMILES (several structures joined by "."), or a sentence saying why it can't be
   * read. With `on`, the drawing's attachment point (if it has one) is joined to that structure.
   */
  smiles(c: Contents, on?: string): Promise<{ smiles: string; /** What the drawing held that the search leaves out (a part the engine couldn't read), said once the search starts. */ left?: string } | string>;
  /** A drawing of an attachment point (a wavy line) on the end of a bond, to draw a group out from. */
  group(): Contents;
}

const DRAW_INFO = 'Draw the structure or substructure to find, using these buttons, the toolbox and the usual keys (point at an atom and type N, O, Cl…). Search finds that compound, then every compound containing it, in every table. Draw… reopens the drawing; Use Selected starts from the structure selected in the drawing.';
const GROUP_INFO = 'Draw the group outward from the attachment point (the wavy line): point at the carbon and type O, N, Cl…, or draw bonds from it. Search finds that group, then every group containing it. Without an attachment point, the drawing is searched as a whole substituted benzene. Draw… reopens the drawing.';

export { looksLikeSmiles };

export class KnowledgeBaseWindow {
  private d: HTMLDialogElement | null = null;
  private tables: KbTable[] = [...BUILT_IN_TABLES];
  private current: KbTable = BUILT_IN_TABLES[0];
  private search!: HTMLInputElement;
  /** Draw… (or Use Selected): hidden with the search box on a table that isn't searched. */
  private findBtn: HTMLButtonElement | null = null;
  private list!: HTMLDivElement;
  private filters!: HTMLDivElement;
  private about!: HTMLElement;
  private title!: HTMLHeadingElement;
  private titleText!: HTMLSpanElement;
  private wrap!: HTMLDivElement;
  /** The table's sources (links), in a card opened from the Sources button. */
  private sources!: HTMLElement;
  private sourcesBtn!: HTMLButtonElement;
  /** One line per row, structures behind the name (the Compact Rows box). */
  private compact = readCompact();
  private count!: HTMLSpanElement;
  private removeBtn!: HTMLButtonElement;
  private picked: Record<string, string> = {};
  /** The NMR solvent last picked in a Solvent filter: impurity tables open showing that solvent. */
  private nmrSolvent = readNmrSolvent();
  private sort: { key: string; down: boolean } | null = null;
  /** The groups folded away, by table (a table with `group`): kept while the program runs. A table whose groups start folded keeps the ones opened instead. */
  private folded = new Map<string, Set<string>>();
  /** The table showing last (a different one starts scrolled to its top). */
  private shownId = '';
  /** Canonical SMILES of each row's structure (worked out once, when a SMILES is first searched). */
  private canon = new Map<string, string | null>();
  /** The canonical form of the SMILES typed, when the search is one. */
  private queryCanon: string | null = null;
  /** The rows' SMILES that contain the structure searched for (null: not looked for yet). */
  private containing: Set<string> | null = null;
  /** Still looking for the structures containing the one searched for. */
  private lookingInside = false;
  /** The compounds containing the structure searched for could not be looked for (the chemistry engine failed). */
  private insideFailed = false;
  private searchToken = 0;
  /** The SMILES of a structure drawn or selected to search for: searched as a structure even when it reads like a word (CCO). */
  private structureText: string | null = null;
  /** Builds more rows of the table showing (as it is scrolled down). */
  private moreRows: ((n?: number) => void) | null = null;
  /** The big and imported tables being added (or added): a second Open waits for the same one, not a partial list. */
  private loading: Promise<void> | null = null;
  /** The PubChem compound a CAS number typed belongs to, for rows that carry no CAS number. */
  private casCid: number | null = null;
  /** The Draw window, while it is open, and its box (where the drawing tools work). */
  private drawWin: HTMLDivElement | null = null;
  private drawBox: HTMLDivElement | null = null;
  /** The drawing searched for last: Draw… opens it again. */
  private drawn: Contents | null = null;
  /** The group last searched for, on a table of groups (Hammett), and whether the Draw window is drawing one, on which structure. */
  private drawnGroup: Contents | null = null;
  private drawOn: string | null = null;
  /** The structure selected in the drawing when Draw… was pressed (or why there was none). */
  private drawSelected: Contents | string = '';
  /** Each drawing started (a newer one makes the older one's end not count). */
  private drawToken = 0;
  private drawTools: { stop: () => void } | null = null;
  /** The structure card showing beside a name (one at a time; see structureOnHover). */
  private structurePop: HTMLElement | null = null;
  /** Column layouts, when the host doesn't keep them. */
  private layouts = new Map<string, KbLayout>();
  /** A header was just dragged to move its column: the click that ends the drag doesn't sort. */
  private moved = false;

  constructor(private host: KnowledgeBaseHost) {}

  get isOpen(): boolean { return !!this.d; }

  async open(query = ''): Promise<void> {
    await (this.loading ??= this.loadImported());
    if (this.d) { if (query) { this.search.value = query; this.searchChanged(); } this.search.focus(); return; }
    // a new window starts with an empty search: nothing is left of the last one's structure or CAS search
    this.searchToken++;
    this.queryCanon = null;
    this.containing = null;
    this.lookingInside = false;
    this.casCid = null;
    this.structureText = null;
    const d = (this.d = el('dialog', { className: 'refs-dialog kb-window' }));
    d.setAttribute('aria-label', 'Knowledge Base');
    d.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' && this.structurePop) { e.preventDefault(); this.hideStructurePop(); }
      // (Esc on a button of the Draw window, Clear or Cancel, closes that window, as its own Esc does,
      // not the Knowledge Base; pressed anywhere else, as in the search box, it does what it did before)
      else if (e.key === 'Escape' && this.drawWin?.isConnected && this.drawWin.contains(e.target as Node) && this.host.drawing) { e.preventDefault(); this.host.drawing.finish(false); }
      else if (e.key === 'Escape' && !this.sources.hidden) { e.preventDefault(); this.sources.hidden = true; this.sourcesBtn.setAttribute('aria-expanded', 'false'); }
    });
    // a structure card never outlives the pointer resting on its name: a click, a dropdown or a key
    // moving the focus, scrolling, or leaving the window puts it away
    const hidePop = () => this.hideStructurePop();
    d.addEventListener('pointerdown', hidePop, true);
    d.addEventListener('focusin', hidePop);
    d.addEventListener('scroll', hidePop, { capture: true, passive: true });
    d.addEventListener('wheel', hidePop, { passive: true });
    window.addEventListener('blur', hidePop);
    this.search = el('input', { type: 'search', placeholder: 'Name, CAS, SMILES or a shift (2.17)', title: 'Search every table by name, CAS number, any word, or a chemical shift (2.17 finds peaks within 0.05 ppm in ¹H, 0.5 in ¹³C). A SMILES finds that compound, then every compound containing it', value: query });
    this.search.setAttribute('aria-label', 'Search the Knowledge Base');
    // a single letter matches most of every table (~110 ms): wait a moment for the next key first
    let wait = 0;
    this.search.addEventListener('input', () => {
      clearTimeout(wait);
      // (text typed over a structure drawn or selected is words again, whatever it reads like)
      if (this.search.value.trim() !== this.structureText) this.structureText = null;
      if (this.search.value.trim().length === 1) wait = window.setTimeout(() => this.searchChanged(), 200);
      else this.searchChanged();
    });
    this.list = el('div', { className: 'kb-list', role: 'tablist' });
    this.list.setAttribute('aria-label', 'Tables');
    this.filters = el('div', { className: 'refs-filter kb-filters' });
    // the table's name with its description behind an "i" (UI rule 2), and its filters, in the
    // title row above the table: no line of their own
    this.title = el('h3', { className: 'kb-title has-info' });
    this.titleText = el('span');
    this.about = infoIcon('');
    this.title.append(this.titleText, this.about);
    this.wrap = el('div', { className: 'refs-table-wrap kb-table-wrap' });
    this.wrap.addEventListener('scroll', () => { const w = this.wrap; if (w.scrollTop + w.clientHeight > w.scrollHeight - 600) this.moreRows?.(); }, { passive: true });
    // the sources sit behind a button by the row count (UI rule 2): a card, since they are links
    this.sources = el('div', { className: 'info-pop kb-sources', hidden: true });
    this.sourcesBtn = button('Sources', 'Where this table\'s values come from', () => { this.sources.hidden = !this.sources.hidden; if (!this.sources.hidden) this.fitSources(); this.sourcesBtn.setAttribute('aria-expanded', String(!this.sources.hidden)); });
    this.sourcesBtn.classList.add('kb-sources-btn');
    this.sourcesBtn.setAttribute('aria-expanded', 'false');
    d.addEventListener('pointerdown', (e) => { if (!this.sources.hidden && !(e.target as Element).closest('.kb-sources, .kb-sources-btn')) { this.sources.hidden = true; this.sourcesBtn.setAttribute('aria-expanded', 'false'); } });
    const compact = el('input', { type: 'checkbox', checked: this.compact });
    compact.addEventListener('change', () => { this.compact = compact.checked; writeCompact(this.compact); this.showTable(); });
    const compactBox = el('label', { className: 'kb-compact-box', title: 'One line per row: longer text shows when the pointer rests on it, and a structure when it rests on the name' }, compact, 'Compact Rows');
    this.count = el('span', { className: 'muted' });
    this.removeBtn = button('Remove Table…', 'Remove the imported table shown (from this computer only)', () => void this.removeImported());
    this.findBtn = this.host.drawing ? button('Draw…', 'Draw the structure to search for: that compound, then every compound containing it', () => this.openDraw())
      : this.host.selected ? button('Use Selected', 'Search for the structure selected in the drawing: that compound, then every compound containing it', () => void this.useSelected()) : null;
    d.append(
      el('div', { className: 'refs-head kb-head' }, el('h2', { textContent: 'Knowledge Base' }), el('div', { className: 'kb-top' }, this.title, this.filters), this.search,
        ...(this.findBtn ? [this.findBtn] : [])),
      el('div', { className: 'kb-body' },
        this.list,
        el('div', { className: 'kb-main' }, this.wrap)),
      el('div', { className: 'refs-buttons' },
        el('span', { className: 'refs-add' },
          button('Import Table…', 'Add a custom table from a CSV or tab-separated file (or paste one from a spreadsheet). It is kept on this computer only', () => void this.importTable()),
          this.removeBtn),
        el('span', { className: 'refs-edit kb-foot' },
          compactBox,
          el('span', { className: 'kb-sources-at' }, this.sourcesBtn, this.sources),
          this.count,
          button('Copy Table', 'Copy the rows showing, to paste into a sheet, a document table, Word or Excel', () => void this.copy()))),
    );
    addCloseX(d, d.querySelector<HTMLElement>('.refs-head')!);
    // (the card's room changes with the window: it is measured again while it stands open)
    const refit = () => { if (!this.sources.hidden) this.fitSources(); };
    window.addEventListener('resize', refit);
    d.addEventListener('close', () => { this.hideStructurePop(); window.removeEventListener('blur', hidePop); window.removeEventListener('resize', refit); this.closeDraw(true); d.remove(); this.d = null; });
    document.body.append(d);
    this.showList();
    this.showTable();
    d.show();
    keepAboveFoot(d);
    windowOpened(d);
    this.search.focus();
    if (query) this.searchChanged();
  }

  /**
   * The Sources card opens upward from its button, so in a short window its first lines would stand above the
   * window itself, where nothing can scroll to them. It is given the room there is between the window's top and
   * the button, and scrolls inside that.
   */
  private fitSources(): void {
    this.sources.style.maxHeight = '';
    if (!this.d) return;
    const room = Math.round(this.sourcesBtn.getBoundingClientRect().top - this.d.getBoundingClientRect().top - 12);
    if (room > 0) this.sources.style.maxHeight = `${room}px`;
  }

  close(): void { this.d?.close(); }

  /** The tables the window offers now (built in, then imported). */
  get allTables(): KbTable[] { return this.tables; }

  private async loadImported(): Promise<void> {
    // the big built-in tables go before the glossary, which stays last of the built-in ones
    for (const later of LATER_TABLES) {
      try {
        const t = await later();
        const at = this.tables.findIndex((x) => x.id === 'glossary');
        this.tables.splice(at < 0 ? this.tables.length : at, 0, t);
      } catch { /* not there (offline web build): the window works without it */ }
    }
    // more rows for built-in tables (the big Physical Constants table), merged in where they belong
    for (const later of LATER_ROWS) {
      try {
        const extra = await later.rows();
        const i = this.tables.findIndex((x) => x.id === later.table);
        if (i < 0) continue;
        const t = this.tables[i];
        const have = new Set(t.rows.map((r) => r.cid));
        const rows = [...t.rows, ...extra.filter((r) => !have.has(r.cid))];
        const merged = { ...t, rows: rows.sort((a, b) => String(a.name).localeCompare(String(b.name))) };
        this.tables[i] = merged;
        if (this.current === t) this.current = merged;
      } catch { /* not there (offline web build): the window works without it */ }
    }
    try {
      const text = await this.host.readImported();
      if (!text?.trim()) return;
      const got = JSON.parse(text) as unknown;
      if (!Array.isArray(got)) throw new Error('not a list of tables');
      const good = got.filter(isKbTable), bad = got.length - good.length;
      for (const t of good) this.tables.push({ ...t, personal: true });
      if (bad && got.length === 1) this.host.flash('The table you imported could not be read, so it isn\'t shown. It stays in the file.', 9000);
      else if (bad) this.host.flash(`${bad} of the ${got.length} tables you imported could not be read, so ${bad === 1 ? 'it isn\'t' : 'they aren\'t'} shown. ${bad === 1 ? 'It stays' : 'They stay'} in the file with the others.`, 9000);
    } catch {
      // (tables are kept but can't be read, or are damaged: said, so they don't seem never to have been imported)
      this.host.flash('The tables you imported could not be read, so they aren\'t shown. If their file is damaged, importing a table keeps a copy of it, then starts a new list.', 9000);
    }
  }

  /**
   * Change the imported tables kept on this computer: what is kept is read again first (another
   * window or session may have imported or removed tables since this one read them), changed, and
   * written back; this window's list then shows what is kept. Nothing is written when what is kept
   * couldn't be read, so tables saved elsewhere are never written over. A file that reads but is
   * damaged (cut short, not a list) is copied aside first and the person told where, then replaced.
   * An entry this version doesn't recognize as a table is written back as it was. False when nothing
   * was saved. One change at a time (oneAtATime), so a second import read before the first is written
   * doesn't write over it.
   */
  private saveImported(change: (kept: KbTable[]) => KbTable[]): Promise<boolean> {
    return oneAtATime((turn) => this.saveImportedNow(change, turn), () => {
      this.host.flash('Your imported tables couldn\'t be saved: the computer took too long to answer, so the change was not saved. Try again.', 9000);
      return false;
    }, () => {
      this.host.flash('Your imported tables are still being saved: the computer is taking a long time to answer. Changes to them are saved in turn, so don\'t make this one again.', 9000);
    });
  }

  private async saveImportedNow(change: (kept: KbTable[]) => KbTable[], turn: SaveTurn): Promise<boolean> {
    let text: string | null;
    try {
      text = await this.host.readImported();
    } catch {
      if (!turn.isLate()) this.host.flash('Your imported tables couldn\'t be read, so the change was not saved (the tables kept on this computer are left unchanged). Try again.', 9000);
      return false;
    }
    if (turn.isLate()) return false;
    let raw: unknown[] = [];
    if (text && text.trim()) {
      let got: unknown = null;
      try { got = JSON.parse(text); } catch { /* damaged: below */ }
      if (Array.isArray(got)) raw = got;
      else {
        let copy: string | null = null;
        try { copy = (await this.host.keepDamaged?.(text)) ?? null; } catch { copy = null; }
        // (given up while the copy was made: the person was told the change was not saved, and no new list is started)
        if (turn.isLate()) return false;
        if (!copy) {
          this.host.flash('Your imported tables file is damaged and a copy of it couldn\'t be kept, so the change was not saved (the file is left unchanged).', 9000);
          return false;
        }
        this.host.flash(`Your imported tables file was damaged: a copy is kept as ${copy}, and a new list of imported tables is started.`, 12000);
      }
    }
    const next = change(raw.filter(isKbTable));
    // (a change given up as too slow writes nothing: a later change may already have been saved)
    if (!turn.startWrite()) return false;
    // (entries not read as tables, perhaps from a later version, go back as they were)
    await this.host.writeImported(JSON.stringify([...raw.filter((t) => !isKbTable(t)), ...next], null, 1));
    // (a table this window shows already stays the same table, so what is showing stays put)
    const mine = new Map(this.tables.filter((t) => t.personal).map((t) => [t.id, t]));
    this.tables = [...this.tables.filter((t) => !t.personal), ...next.map((t) => mine.get(t.id) ?? { ...t, personal: true })];
    return true;
  }

  /** The table list on the left, each with how many rows match the search. */
  private showList(): void {
    const q = this.search.value.trim();
    const had = this.list.contains(document.activeElement);
    this.list.replaceChildren(...this.tables.map((t) => {
      const n = q && !t.noSearch ? this.matches(t, false).length : t.rows.length;
      const b = el('button', { type: 'button', className: `kb-tab${t === this.current ? ' on' : ''}`, title: prettyChem(t.about) },
        el('span', { textContent: prettyChem(t.title) }), el('span', { className: 'muted', textContent: String(n) }));
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(t === this.current));
      if (t.personal) b.classList.add('personal');
      if (q && !n) b.classList.add('none');
      b.addEventListener('click', () => { this.current = t; this.picked = {}; this.sort = null; this.showList(); this.showTable(); });
      return b;
    }));
    // (the list is made again: the keys stay on the table picked in it)
    if (had) this.list.querySelector<HTMLElement>('.on')?.focus({ preventScroll: true });
  }

  /** The rows matched for each table and search, so one key typed matches each table once (the counts on the left and the table showing ask for the same). */
  private matchMemo = new Map<string, readonly RowMatch[]>();

  private matches(t: KbTable, withFilters = true): RowMatch[] {
    const filters = withFilters ? this.filtersFor(t) : {};
    const key = JSON.stringify([t.id, t.personal === true, t.rows.length, this.search.value, this.queryCanon, this.casCid, this.canon.size, this.containing?.size ?? -1, filters]);
    const got = this.matchMemo.get(key);
    if (got) return [...got];
    if (this.matchMemo.size > 200) this.matchMemo.clear();
    const found = this.findMatches(t, filters);
    this.matchMemo.set(key, found);
    return [...found];
  }

  /** findRows, with the NMR solvent picked matching every spelling of it (CDCl3, CDCl₃; MeOD, CD3OD). */
  private findIn(t: KbTable, query: string, filters: Record<string, string>): RowMatch[] {
    const col = solventColumn(t);
    const v = col ? filters[col.key] : undefined;
    if (!col || !v || v === PRESENT) return findRows(t, query, filters);
    const { [col.key]: _picked, ...rest } = filters;
    // (each spelling checked once, not once per row)
    const seen = new Map<string, boolean>();
    const same = (c: string) => { let y = seen.get(c); if (y === undefined) seen.set(c, (y = c === v || matchSolvent([c], v) !== null)); return y; };
    return findRows(t, query, rest).filter((m) => { const c = m.row[col.key]; return typeof c === 'string' && same(c); });
  }

  private findMatches(t: KbTable, filters: Record<string, string>): RowMatch[] {
    // a table read whole: every row, whatever is typed
    if (t.noSearch) return this.findIn(t, '', filters);
    // a structure: the same compound first, then the ones containing it
    if (this.queryCanon) {
      const same: RowMatch[] = [], inside: RowMatch[] = [];
      for (const m of this.findIn(t, '', filters)) {
        const s = m.row.smiles;
        if (typeof s !== 'string') continue;
        if (this.canon.get(s) === this.queryCanon) same.push({ ...m, same: true });
        else if (this.containing?.has(s)) inside.push({ ...m, same: false });
      }
      return [...same, ...inside];
    }
    let found = this.findIn(t, this.search.value, filters);
    // a CAS number typed also finds rows without CAS numbers, by the compound PubChem gives it
    if (this.casCid !== null) {
      const seen = new Set(found.map((m) => m.row));
      found = [...found, ...this.findIn(t, '', filters).filter((m) => m.row.cid === this.casCid && !seen.has(m.row))];
    }
    // an abbreviation typed (THF, DCM, DMAP) also finds the rows that spell it out
    const full = !this.queryCanon && t.id !== 'glossary' ? glossaryEntry(this.search.value)?.full.replace(/\s*\(.*?\)/g, '').trim() : '';
    if (!full) return found;
    const seen = new Set(found.map((m) => m.row));
    return [...found, ...this.findIn(t, full, filters).filter((m) => !seen.has(m.row))];
  }

  /** Whether what is typed is searched for as a structure. */
  private isStructure(q: string): boolean {
    return (q !== '' && q === this.structureText) || looksLikeSmiles(q);
  }

  private searchChanged(): void {
    const q = this.search.value.trim();
    const token = ++this.searchToken;
    this.queryCanon = null;
    this.containing = null;
    this.lookingInside = false;
    this.casCid = null;
    const structure = this.isStructure(q);
    if (structure) void this.smilesSearch(q, token);
    if (isCas(q)) void this.casSearch(q, token);
    // (a structure moves to a table once its matches are in: its SMILES as words would match another table's)
    if (!structure) this.jumpToMatches();
    this.showList();
    this.showTable();
    // what was found starts at the top
    this.wrap.scrollTop = 0;
  }

  /** Move to the first table a search finds something in, when the one showing has nothing (or is read whole, unsearched). */
  private jumpToMatches(): void {
    if (!this.search.value.trim() || (!this.current.noSearch && this.matches(this.current).length)) return;
    // (one that has it, only not for the NMR solvent chosen: it stays, saying which solvents it has)
    if (!this.current.noSearch && this.absentSolvent(this.current) && this.matches(this.current, false).length) return;
    // (first one with rows to show, then one that has it for another NMR solvent)
    const searched = this.tables.filter((t) => !t.noSearch);
    // (the filters picked are this table's, not the others')
    const picked = this.picked;
    this.picked = {};
    const other = searched.find((t) => this.matches(t).length) ?? searched.find((t) => this.matches(t, false).length);
    if (other) this.current = other;
    else this.picked = picked;
  }

  /** A CAS number typed: ask PubChem which compound it is, to find rows that carry no CAS number. */
  private async casSearch(q: string, token: number): Promise<void> {
    const cid = await this.host.cidForCas?.(q).catch(() => null) ?? null;
    if (token !== this.searchToken || cid === null) return;
    this.casCid = cid;
    this.jumpToMatches();
    this.showList();
    this.showTable();
  }

  /**
   * A SMILES typed: match rows whose structure is the same compound (canonical SMILES equal), then
   * the rows whose structure contains it (a substructure search, shown when it comes back). `stay`
   * keeps the table showing, whatever is found in it.
   */
  private async smilesSearch(q: string, token: number, stay = false): Promise<void> {
    const c = await this.host.canonical(q);
    if (token !== this.searchToken) return;
    // not a structure after all: words, found as words
    if (!c) { this.showFound(stay); return; }
    for (const t of this.tables) for (const r of t.rows) if ((t.canonicalSmiles || CANONICAL_ROWS.has(r)) && typeof r.smiles === 'string') this.canon.set(r.smiles, r.smiles);
    await this.canonicalRows();
    if (token !== this.searchToken) return;
    this.queryCanon = c;
    this.lookingInside = !!this.host.contains;
    this.insideFailed = false;
    this.showFound(stay);
    if (!this.host.contains) return;
    const all = [...new Set(this.tables.flatMap((t) => t.rows.map((r) => r.smiles)).filter((s): s is string => typeof s === 'string'))];
    const hits = await this.host.contains(c, all).catch(() => null);
    if (token !== this.searchToken) return;
    this.lookingInside = false;
    this.insideFailed = !hits;
    this.containing = new Set((hits ?? []).map((i) => all[i]));
    this.showFound(stay);
  }

  /** The pass that works out every row's canonical SMILES (one at a time, shared by every search that wants it). */
  private canonPass: Promise<void> | null = null;

  /** When the rows the engine couldn't read were last asked about again. */
  private askedUnread = 0;

  /** Whether the last pass read a row it had failed on before: the engine is answering again, so the rest are worth asking about at the next search. */
  private unreadCameBack = true;

  private canonicalRows(): Promise<void> {
    // (cleared after it is stored: a pass with nothing to do ends at once, and must not stay stored for the tables imported later)
    // (one that couldn't be read is tried again: the engine may only have been starting again)
    // (but not before every search: with many rows it can't read, that is a question for each of them, one at a time, before the search shows anything.
    //  They are asked about again when the engine has just read one of them, and otherwise once in a while)
    const again = this.unreadCameBack || Date.now() - this.askedUnread >= UNREAD_AGAIN;
    const unread = new Set<string>();
    if (!this.canonPass && again) {
      // (and what the searches found without them is searched for again)
      for (const [s, c] of this.canon) if (c === null) { unread.add(s); this.canon.delete(s); this.matchMemo.clear(); }
      if (unread.size) { this.askedUnread = Date.now(); this.unreadCameBack = false; }
    }
    this.canonPass ??= (async () => {
      // (again until nothing is left: a table imported while the pass runs is taken in too)
      for (;;) {
        const todo = [...new Set(this.tables.flatMap((t) => t.rows.map((r) => r.smiles)).filter((s): s is string => typeof s === 'string' && !this.canon.has(s)))];
        if (!todo.length) break;
        for (const s of todo) {
          if (this.canon.has(s)) continue;
          const c = await this.host.canonical(s);
          this.canon.set(s, c);
          // (one it failed on before read now: it is answering again, so the rest are asked about at the next search)
          if (c !== null && unread.has(s)) this.unreadCameBack = true;
        }
      }
    })().finally(() => { this.canonPass = null; });
    return this.canonPass;
  }

  /** Show what a search found, moving to a table with matches when the one showing has none (unless it is to `stay`). */
  private showFound(stay = false): void {
    if (!stay) this.jumpToMatches();
    this.showList();
    this.showTable();
  }

  /** Draw…: a window with the drawing tools, over the table, to draw the structure to search for. */
  private openDraw(): void {
    const dr = this.host.drawing;
    if (!dr || !this.d || this.drawWin) return;
    this.drawOn = this.current.drawOn ?? null;
    this.drawSelected = dr.selection();
    const tools = (this.drawTools = drawToolsRow(dr));
    this.drawBox = el('div', { className: 'kb-draw-box' });
    const name = this.drawOn ? 'Draw a Group to Search' : 'Draw a Structure to Search';
    const title = el('h3', { className: 'kb-draw-title has-info', textContent: name });
    title.append(infoIcon(this.drawOn ? GROUP_INFO : DRAW_INFO));
    const w = (this.drawWin = el('div', { className: 'kb-draw', role: 'dialog' },
      el('div', { className: 'kb-draw-head' }, title, button('✕', 'Close without searching (Esc)', () => dr.finish(false))),
      tools.el,
      this.drawBox,
      el('div', { className: 'kb-draw-foot' },
        button('Clear', this.drawOn ? 'Start again from the attachment point' : 'Start again with an empty drawing', () => this.restartDrawing(this.drawStart())),
        button('Use Selected', 'Start from the structure selected in the drawing', () => {
          if (typeof this.drawSelected === 'string') this.host.flash(this.drawSelected || 'Select a structure in the drawing before opening Draw.', 6000);
          else this.restartDrawing(this.drawSelected);
        }),
        el('span', { className: 'kb-draw-gap' }),
        button('Cancel', 'Close without searching (Esc)', () => dr.finish(false)),
        button('Search', 'Find this compound, then every compound containing it (Ctrl+Enter)', () => dr.finish(true), true))));
    w.setAttribute('aria-label', name);
    this.d.append(w);
    this.startDrawing(this.drawOn ? this.drawnGroup ?? this.drawStart() : this.drawn);
  }

  /** What the Draw window starts from afresh: nothing, or an attachment point to draw a group out from. */
  private drawStart(): Contents | null {
    return this.drawOn ? this.host.drawing?.group() ?? null : null;
  }

  /** The drawing tools start on `c` in the Draw window's box. */
  private startDrawing(c: Contents | null): void {
    const token = ++this.drawToken;
    const box = this.drawBox;
    this.host.drawing?.start(c, () => (box?.isConnected ? box.getBoundingClientRect() : null), (got) => { if (token === this.drawToken) void this.drawEnded(got); });
  }

  /** Clear and Use Selected: the drawing starts again on `c`. */
  private restartDrawing(c: Contents | null): void {
    this.drawToken++;
    this.host.drawing?.finish(false);
    this.startDrawing(c);
  }

  /** The drawing ended: Search (with the drawing) or Cancel (null). */
  private async drawEnded(got: Contents | null): Promise<void> {
    const on = this.drawOn;
    this.closeDraw(false);
    if (!got) return;
    const r = await this.host.drawing!.smiles(got, on ?? undefined);
    if (typeof r === 'string') { this.host.flash(r, 6000); return; }
    if (on) this.drawnGroup = got; else this.drawn = got;
    // (a part of the drawing the engine couldn't read is searched without: said, so nobody takes the answer for the whole drawing)
    if (r.left) this.host.flash(r.left, 8000);
    if (!this.d) return;
    this.search.value = r.smiles;
    this.structureText = r.smiles.trim();
    this.searchChanged();
    this.search.focus();
  }

  /** The Draw window goes (`stop`: the drawing tools are still at work in it, and stop without searching). */
  private closeDraw(stop: boolean): void {
    if (!this.drawWin) return;
    this.drawTools?.stop();
    if (stop) { this.drawToken++; this.host.drawing?.finish(false); }
    this.drawWin.remove();
    this.drawWin = this.drawBox = null;
  }

  /** Use Selected: search for the structure selected in the drawing. */
  private async useSelected(): Promise<void> {
    const got = await this.host.selected?.();
    if (!got) return;
    if (typeof got === 'string') { this.host.flash(got, 6000); return; }
    this.search.value = got.smiles;
    this.structureText = got.smiles.trim();
    this.searchChanged();
    this.search.focus();
  }

  /** The filters picked, with the remembered NMR solvent in a Solvent column nobody has set yet, in the table's own spelling where it has it. */
  private filtersFor(t: KbTable): Record<string, string> {
    const col = solventColumn(t);
    if (!col || this.picked[col.key] !== undefined || !this.nmrSolvent) return this.picked;
    const has = filterValues(t, col.key), here = matchSolvent(has, this.nmrSolvent);
    // (a column that names no solvent, blank or all dashes, says nothing of the one a shift was taken in)
    if (here === null && !has.some((v) => namesSolvent(v) || looksDeuterated(v))) return this.picked;
    // (a table without that solvent shows no rows, as another solvent's shifts could pass for a match: showTable says which it has)
    return { ...this.picked, [col.key]: here ?? this.nmrSolvent };
  }

  /** What to say in place of the rows of an impurity table without the NMR solvent chosen: the solvents it has. */
  private absentSolvent(t: KbTable): string | null {
    const col = solventColumn(t), v = col && this.filtersFor(t)[col.key];
    if (!col || !v) return null;
    const has = filterValues(t, col.key);
    if (!has.length || has.includes(v) || matchSolvent(has, v)) return null;
    const names = has.slice(0, 12).map((x) => prettyChem(x)).join(', ');
    return `${prettyChem(t.title)} has no shifts in ${prettyChem(v)}. It has them in ${names}${has.length > 12 ? ` and ${has.length - 12} more` : ''}: choose one under NMR taken in.`;
  }

  /** A table's layout of its columns (widths, order) as the user left it. */
  private layout(id: string): KbLayout {
    return (this.host.layout ? this.host.layout.get(id) : this.layouts.get(id)) ?? {};
  }

  private saveLayout(id: string, l: KbLayout | null): void {
    const keep = l && (l.order?.length || Object.keys(l.widths ?? {}).length) ? l : null;
    if (this.host.layout) this.host.layout.set(id, keep);
    else if (keep) this.layouts.set(id, keep);
    else this.layouts.delete(id);
  }

  /** A column's width (null: as wide as its contents need), kept for the table. */
  private setWidth(id: string, key: string, w: number | null): void {
    const l = this.layout(id);
    const widths = { ...l.widths };
    if (w === null) delete widths[key]; else widths[key] = w;
    this.saveLayout(id, { ...l, widths: Object.keys(widths).length ? widths : undefined });
  }

  /** The columns shown, in the order the user put them (Look up, a table's links, is one of them). */
  private shownColumns(t: KbTable, columns: KbColumn[], id: string): KbColumn[] {
    const cols = columns.filter((c) => !c.hidden);
    if (t.links) cols.push(LOOK_UP);
    const by = new Map(cols.map((c) => [c.key, c]));
    return orderColumns(cols.map((c) => c.key), this.layout(id).order).map((k) => by.get(k)!);
  }

  /** A header cell or a cell set to a width the user dragged (none: its contents decide). */
  private sizeCell(cell: HTMLElement, w: number | undefined): void {
    cell.classList.toggle('kb-sized', !!w);
    cell.style.width = cell.style.minWidth = cell.style.maxWidth = w ? `${w}px` : '';
  }

  /**
   * A column's heading: a click sorts by it; dragging its right edge makes it wider or narrower
   * (a double-click there fits it to its contents); dragging the heading moves the column; a
   * right-click offers the same and Reset.
   */
  private header(c: KbColumn, id: string, keys: string[]): HTMLTableCellElement {
    const th = el('th', {}, c === LOOK_UP ? c.label : explained(c.label, true));
    th.dataset.col = c.key;
    if (c.numeric || c.shift) th.classList.add('num');
    if (c.narrow) th.classList.add('narrow');
    // (a column with notes keeps a slot for their "i" at the right: the heading lines up with the numbers)
    if (c.note) th.classList.add('kb-has-notes');
    // what the scale means: hover for the tip, a click pins it (and doesn't sort)
    if (c.info) th.append(' ', infoIcon(prettyChem(c.info)));
    const sortable = !c.picture && c !== LOOK_UP;
    const sort = (down?: boolean) => {
      this.sort = down !== undefined ? { key: c.key, down } : this.sort?.key === c.key ? { key: c.key, down: !this.sort.down } : { key: c.key, down: false };
      this.showTable();
    };
    if (c.picture) th.classList.add('kb-pic');
    else if (!sortable) th.classList.add('kb-nosort');
    if (sortable) {
      th.title = `Sort by ${prettyChem(c.label, true)}. Drag to move the column; right-click for more`;
      if (this.sort?.key === c.key) th.append(this.sort.down ? ' ▾' : ' ▴');
      th.addEventListener('click', () => { if (!this.moved) sort(); });
    }
    th.tabIndex = 0;
    th.addEventListener('keydown', (e) => {
      if (sortable && (e.key === 'Enter' || e.key === ' ') && e.target === th) { e.preventDefault(); sort(); }
    });
    this.sizeCell(th, this.layout(id).widths?.[c.key]);
    if (!c.picture) th.append(this.grip(th, c.key, id));
    this.dragToMove(th, c, id, keys);
    th.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const at = keys.indexOf(c.key);
      const l = this.layout(id);
      const r = th.getBoundingClientRect();
      // from the keyboard (the menu key), under the heading
      const [x, y] = e.clientX || e.clientY ? [e.clientX, e.clientY] : [r.left + 8, r.bottom];
      const order = (to: number) => () => { this.saveLayout(id, { ...l, order: moveColumn(keys, c.key, to) }); this.showTable(); };
      showContextMenu(x, y, [
        ...(sortable ? [{ label: 'Sort Ascending', run: () => sort(false) }, { label: 'Sort Descending', run: () => sort(true) }, null] : []),
        { label: 'Move Column Left', disabled: at <= 0, run: order(at - 1) },
        { label: 'Move Column Right', disabled: at >= keys.length - 1, run: order(at + 2) },
        null,
        { label: 'Fit Column to Contents', disabled: !!c.picture, run: () => { this.setWidth(id, c.key, null); this.showTable(); } },
        { label: 'Fit All Columns', run: () => { this.saveLayout(id, { ...l, widths: undefined }); this.showTable(); } },
        null,
        { label: 'Reset Column Widths and Order', disabled: !l.order && !l.widths, run: () => { this.saveLayout(id, null); this.showTable(); } },
      ], { run: () => {}, escaped: () => th.focus() });
    });
    return th;
  }

  /** The handle on a heading's right edge: drag to resize the column, double-click to fit it to its contents. */
  private grip(th: HTMLTableCellElement, key: string, id: string): HTMLElement {
    const g = el('span', { className: 'kb-col-grip', title: 'Drag to resize the column; double-click to fit its contents' });
    g.setAttribute('aria-hidden', 'true');
    g.addEventListener('click', (e) => e.stopPropagation());
    g.addEventListener('dblclick', (e) => { e.stopPropagation(); this.setWidth(id, key, null); this.showTable(); });
    g.addEventListener('pointerdown', (e) => {
      if (!dragPress(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const table = th.closest('table');
      if (!table) return;
      g.setPointerCapture?.(e.pointerId);
      const x0 = e.clientX, w0 = Math.round(th.getBoundingClientRect().width);
      let w = w0;
      table.classList.add('kb-resizing');
      const cells = () => [...table.querySelectorAll<HTMLElement>(`[data-col="${CSS.escape(key)}"]`)];
      const move = (ev: PointerEvent) => {
        w = Math.round(Math.max(COL_MIN, Math.min(COL_MAX, w0 + ev.clientX - x0)));
        for (const cell of cells()) this.sizeCell(cell, w);
      };
      const up = () => {
        g.removeEventListener('pointermove', move);
        g.removeEventListener('pointerup', up);
        g.removeEventListener('pointercancel', up);
        table.classList.remove('kb-resizing');
        if (w !== w0) this.setWidth(id, key, w);
      };
      g.addEventListener('pointermove', move);
      g.addEventListener('pointerup', up);
      g.addEventListener('pointercancel', up);
    });
    return g;
  }

  /** Dragging a heading sideways moves its column: a teal bar shows where it will land. */
  private dragToMove(th: HTMLTableCellElement, c: KbColumn, id: string, keys: string[]): void {
    const key = c.key;
    th.addEventListener('pointerdown', (e) => {
      if (!dragPress(e) || (e.target as Element).closest('.kb-col-grip, .info-icon')) return;
      const row = th.parentElement as HTMLTableRowElement;
      const host = th.closest('dialog') ?? document.body;
      const x0 = e.clientX, y0 = e.clientY;
      let ghost: HTMLElement | null = null, bar: HTMLElement | null = null, to = -1;
      const move = (ev: PointerEvent) => {
        if (!ghost) {
          if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
          ghost = el('div', { className: 'kb-col-ghost', textContent: prettyChem(c.label) });
          bar = el('div', { className: 'kb-col-drop' });
          host.append(ghost, bar);
          th.classList.add('kb-col-moving');
        }
        ghost.style.left = `${ev.clientX + 10}px`;
        ghost.style.top = `${ev.clientY + 6}px`;
        // the edge between two headings nearest the pointer
        const rects = [...row.cells].map((cell) => cell.getBoundingClientRect());
        const edges = [...rects.map((r) => r.left), rects[rects.length - 1].right];
        to = edges.reduce((b, x, i) => (Math.abs(x - ev.clientX) < Math.abs(edges[b] - ev.clientX) ? i : b), 0);
        const head = row.getBoundingClientRect(), box = this.wrap.getBoundingClientRect(), table = row.closest('table')!.getBoundingClientRect();
        const left = Math.max(box.left, Math.min(box.right - 2, edges[to] - 1));
        bar!.style.left = `${left}px`;
        bar!.style.top = `${Math.max(head.top, box.top)}px`;
        bar!.style.height = `${Math.max(0, Math.min(table.bottom, box.bottom) - Math.max(head.top, box.top))}px`;
      };
      const up = (ev?: Event) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        if (!ghost) return;
        ghost.remove();
        bar?.remove();
        th.classList.remove('kb-col-moving');
        // (a drag the system cancelled moves nothing)
        if (ev?.type === 'pointercancel') return;
        // the click this release makes doesn't sort
        this.moved = true;
        setTimeout(() => { this.moved = false; });
        const from = keys.indexOf(key);
        if (to < 0 || to === from || to === from + 1) return;
        this.saveLayout(id, { ...this.layout(id), order: moveColumn(keys, key, to) });
        this.showTable();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    });
  }

  private showTable(): void {
    if (!this.d) return;
    // the rows are about to be redrawn: a card left over one would never get its pointerleave
    this.hideStructurePop();
    const t = this.current;
    // another table starts at its top
    if (this.shownId !== t.id) { this.shownId = t.id; this.wrap.scrollTop = 0; this.wrap.scrollLeft = 0; }
    // a chart gets the room to show whole
    this.wrap.classList.toggle('kb-mx-host', !!t.matrix);
    this.titleText.textContent = prettyChem(t.title);
    setInfo(this.about, prettyChem(t.about));
    this.removeBtn.hidden = !t.personal;
    // a table read whole has no search box (nor Draw…)
    this.search.hidden = !!t.noSearch;
    if (this.findBtn) this.findBtn.hidden = !!t.noSearch;
    if (t.noSearch) this.closeDraw(true);
    // filter lists
    const solCol = solventColumn(t);
    this.filters.replaceChildren(...t.columns.filter((c) => c.filter || c === solCol).map((c) => {
      const s = el('select', { title: `Show only one ${prettyChem(c.label.toLowerCase())}` });
      s.append(el('option', { value: '', textContent: 'All' }));
      if (c.filter === 'present') s.append(el('option', { value: PRESENT, textContent: `With ${prettyChem(c.label.toLowerCase())}` }));
      else s.append(...filterValues(t, c.key).map((v) => el('option', { value: v, textContent: prettyChem(v, c.key === 'nucleus') })));
      const solvent = c === solCol;
      const now = (solvent ? this.filtersFor(t)[c.key] : this.picked[c.key]) ?? '';
      // (the solvent remembered from another table, which this one doesn't have)
      if (solvent && now && ![...s.options].some((o) => o.value === now)) s.append(el('option', { value: now, textContent: `${prettyChem(now)} (not in this table)` }));
      s.value = now;
      s.addEventListener('change', () => {
        this.picked = { ...this.picked, [c.key]: s.value };
        if (solvent) { this.nmrSolvent = s.value; writeNmrSolvent(s.value); }
        this.showTable();
      });
      if (solvent) s.title = 'The solvent your NMR was taken in: impurity shifts change with it. Remembered for the other impurity tables';
      return el('label', {}, el('span', { textContent: solvent ? 'NMR taken in' : prettyChem(c.label, true) }), ...(c.hidden && c.info ? [infoIcon(prettyChem(c.info))] : []), s);
    }));
    // a table in groups: fold or open every group at once
    if (t.group) {
      // (a table whose groups start folded keeps the groups opened: none when all are folded)
      const all = (fold: boolean) => { this.folded.set(t.id, new Set(fold === !t.groupInline ? t.rows.map((r) => String(r[t.group!] ?? '')) : [])); this.showTable(); };
      this.filters.append(el('span', { className: 'kb-fold-all' },
        button('Collapse All', 'Collapse all groups', () => all(true)),
        button('Expand All', 'Expand all groups', () => all(false))));
    }
    this.filters.hidden = !this.filters.childElementCount;
    const rows = this.sortedMatches(t);
    const structure = !!this.queryCanon && !t.noSearch;
    const id = layoutId(t);
    // compact rows: no picture column (the structure shows beside the name instead)
    const cols = this.shownColumns(t, t.columns, id).filter((c) => !(this.compact && c.picture));
    const span = cols.length;
    const sameCount = rows.filter((m) => m.same).length;
    // a table in groups (not while a structure search splits it its own way): a heading over each
    // group, sorted within it; a search shows its matches even in folded groups
    const marked = this.folded.get(t.id) ?? new Set<string>();
    const isFolded = (g: string) => (t.groupInline ? !marked.has(g) : marked.has(g));
    const searching = !!this.search.value.trim();
    const items: (RowMatch | { group: string; rows: RowMatch[] })[] = !t.group || structure ? rows
      : t.groupInline ? inlineGroups(t, rows, (g) => isFolded(g) && !searching)
      : groupRows(t, rows).flatMap((g) => [{ group: g.name, rows: g.rows }, ...(isFolded(g.name) && !searching ? [] : g.rows)]);
    // the first rows straight away and the rest as the table is scrolled down: building every
    // row of a big table (Physical Constants, pKa values) on each key typed took most of a second
    const body = el('tbody');
    let next = 0;
    let looking = false;
    // (one the chemistry engine could not read is in neither list; of the rows its filters leave, as the matches are)
    const hits = new Set(rows.map((m) => m.row));
    const missed = structure ? this.findIn(t, '', this.filtersFor(t)).filter(({ row: r }) => typeof r.smiles === 'string' && r.smiles.trim() && this.canon.get(r.smiles) === null && !hits.has(r)).length : 0;
    const unread = missed ? `${missed === 1 ? 'The structure of 1 compound' : `The structures of ${missed} compounds`} could not be read, so ${missed === 1 ? 'it was' : 'they were'} not searched.` : '';
    this.moreRows = (n = MORE_ROWS) => {
      const end = Math.min(items.length, next + n);
      for (; next < end; next++) {
        const it = items[next];
        if ('group' in it && !('row' in it)) { body.append(this.foldRow(t, span, it.group, it.rows, isFolded(it.group) && !searching)); continue; }
        const m = it as RowMatch;
        // a structure search: a heading over the same compound and over the ones containing it
        if (structure && (next === 0 || m.same !== rows[next - 1].same)) body.append(this.groupRow(span, m.same ? `This compound (${sameCount})` : `Containing it (${rows.length - sameCount})`));
        body.append(this.rowEl(t, m, cols, id));
      }
      // (once: scrolling asks for more rows again and again)
      if (structure && next === rows.length && this.lookingInside && !looking) { looking = true; body.append(this.groupRow(span, 'Looking for compounds containing it…')); }
      if (structure && next === rows.length && this.insideFailed && !looking) { looking = true; body.append(this.groupRow(span, ['Compounds containing it could not be looked for.', unread].filter(Boolean).join(' '))); }
      else if (structure && next === rows.length && unread && !this.lookingInside && !looking) { looking = true; body.append(this.groupRow(span, unread)); }
    };
    this.moreRows(FIRST_ROWS);
    const table = el('table', { className: 'refs-table kb-table' + (t.picture && !this.compact ? ' kb-pictures' : '') + (t.fit ? ' kb-fit' : '') + (this.compact ? ' kb-compact' : '') }, el('thead', {}, el('tr', {}, ...cols.map((c) => this.header(c, id, cols.map((x) => x.key))))), body);
    if (!rows.length) {
      const q = this.search.value.trim();
      const absent = this.absentSolvent(t);
      const empty = el('p', { className: 'muted kb-empty', textContent: absent ? absent : this.lookingInside ? `Looking for compounds containing ${q}…` : this.queryCanon && this.insideFailed ? `Nothing in ${prettyChem(t.title)} matches ${q}. Compounds containing it could not be looked for. Search again to try once more.` : this.queryCanon ? `Nothing in ${prettyChem(t.title)} matches or contains ${q}.${unread ? ` ${unread}` : ''}` : q ? `Nothing in ${prettyChem(t.title)} matches “${q}”.` : 'This table is empty.' });
      this.wrap.replaceChildren(empty);
    } else if (t.matrix) this.wrap.replaceChildren(this.matrixEl(t, rows));
    else if (t.parts) this.wrap.replaceChildren(...this.partsEl(t, rows));
    else this.wrap.replaceChildren(table);
    this.count.textContent = rows.length === t.rows.length ? `${t.rows.length} rows` : `${rows.length} of ${t.rows.length} rows`;
    // sources, each a link when it has one
    this.sourcesBtn.textContent = t.sources.length > 1 ? 'Sources' : 'Source';
    this.sourcesBtn.hidden = !t.sources.length;
    this.sources.hidden = true;
    this.sourcesBtn.setAttribute('aria-expanded', 'false');
    this.sources.replaceChildren();
    t.sources.forEach((s, i) => {
      if (i) this.sources.append(el('br'));
      if (s.url) {
        const a = el('a', { href: s.url, textContent: prettyChem(s.label) });
        a.addEventListener('click', (e) => { e.preventDefault(); this.host.openUrl(s.url!); });
        this.sources.append(a);
      } else this.sources.append(prettyChem(s.label));
    });
  }

  /** A heading row across the table (a structure search's two groups). */
  private groupRow(span: number, text: string): HTMLTableRowElement {
    const th = el('th', { colSpan: span, textContent: prettyChem(text) });
    th.scope = 'rowgroup';
    return el('tr', { className: 'kb-group' }, th);
  }

  /**
   * The heading of one group of a table in groups: its name and how many rows it holds, and a
   * click folds its rows away or opens them again. `extra` adds to the heading (after the count).
   */
  private foldRow(t: KbTable, span: number, name: string, rows: RowMatch[], closed: boolean, extra: Node[] = []): HTMLTableRowElement {
    // a series: its parent compound's drawing before the name, its range after the count
    const head = t.groupHeading?.(name, rows);
    const pic = head?.picture ? svgNode(templateIcon(head.picture, GROUP_PIC, 9)) : null;
    if (pic) pic.classList.add('kb-fold-pic');
    const note = head?.note ? [el('span', { className: 'kb-fold-note', textContent: prettyChem(head.note) })] : [];
    const th = el('th', { colSpan: span }, el('span', { className: 'kb-chev', textContent: closed ? '▸' : '▾' }), ...(pic ? [pic] : []), name ? prettyChem(name) : 'Other', el('span', { className: 'kb-fold-count', textContent: String(rows.length) }), ...note, ...extra);
    th.scope = 'rowgroup';
    th.tabIndex = 0;
    th.setAttribute('role', 'button');
    th.setAttribute('aria-expanded', String(!closed));
    th.title = closed ? `Expand the ${name} rows` : `Collapse the ${name} rows`;
    const toggle = () => {
      const set = new Set(this.folded.get(t.id) ?? []);
      if (set.has(name)) set.delete(name); else set.add(name);
      this.folded.set(t.id, set);
      this.showTable();
    };
    th.addEventListener('click', toggle);
    th.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    return el('tr', { className: 'kb-group kb-fold' }, th);
  }

  /** One row of the table: its cells in the columns' order (`cols`), at the widths kept under `id`. */
  private rowEl(t: KbTable, m: RowMatch, cols: KbColumn[], id: string): HTMLTableRowElement {
    const tr = el('tr');
    // a row of a series (under its heading): marked down its left edge
    if (t.groupInline && t.group && m.row[t.group]) tr.className = 'kb-in-group';
    const widths = this.layout(id).widths ?? {};
    // the table's first column (the name) wraps a long name rather than running into the next one
    const lead = t.columns.find((c) => !c.hidden && !c.picture)?.key;
    for (const c of cols) {
      const td = this.cellEl(t, m, c);
      td.dataset.col = c.key;
      if (c.key === lead) td.classList.add('kb-lead');
      if (!c.picture) this.sizeCell(td, widths[c.key]);
      if (this.compact) {
        // the whole text when the pointer rests on a cut-off cell; the structure beside the name
        const text = td.querySelector('.info-icon') ? '' : td.textContent ?? '';
        if (text.length > 20 && !td.title) td.title = text;
        if (c.key === lead && t.picture && !t.structure) this.structureOnHover(td, () => t.picture!(m.row) ?? null);
      }
      tr.append(td);
    }
    return tr;
  }

  /** One cell of a row. */
  private cellEl(t: KbTable, m: RowMatch, c: KbColumn): HTMLTableCellElement {
    if (c === LOOK_UP) {
      const td = el('td', { className: 'kb-links' });
      t.links?.(m.row).forEach((l, i) => {
        if (i) td.append(' · ');
        const a = el('a', { href: l.url ?? '#', textContent: l.label });
        a.addEventListener('click', (e) => { e.preventDefault(); if (l.url) this.host.openUrl(l.url); });
        td.append(a);
      });
      return td;
    }
    const v = m.row[c.key];
    const td = el('td');
    if (c.numeric || c.shift) td.className = 'num';
    if (c.narrow) td.classList.add('narrow');
    if (c.prose) td.classList.add('prose');
    if (c.key === 'cas') td.classList.add('cas');
    if (c.picture) {
      const tpl = t.picture?.(m.row);
      td.className = 'kb-pic';
      const icon = tpl ? svgNode(templateIcon(tpl, t.pictureSize ?? PIC, 14)) : null;
      if (icon) td.append(icon);
      if (t.pictureSize) td.style.width = td.style.minWidth = `${t.pictureSize}px`;
      return td;
    }
    // (a negative number shows a minus sign, not a hyphen, also one kept as text such as "-94.3"; it is copied as written)
    if (v !== null && v !== undefined && v !== '') td.append(typeof v === 'number' ? String(v).replace(/^-/, '−') : c.key === 'atom' ? v : cellExplained(minusSigns(v), !!c.narrow, c.key === 'nucleus')); // atom labels (H2, C3) are not formulas
    // the source's own words on the value (a pressure, "decomposes", a value given in °F) behind an "i"
    if (c.note) td.classList.add('kb-has-notes');
    if (c.estimate && m.row[c.estimate]) td.classList.add('kb-est');
    const note = c.note ? m.row[c.note] : null;
    // (shown with minus signs for negative values, S27; searched as the source wrote it)
    if (typeof note === 'string' && note) td.append(infoIcon(signed(note), 'kb-cell-info'));
    if (c.key === 'name' && t.structure) this.structureOnHover(td, () => t.structure!(m.row));
    return td;
  }

  /** The structure in a little card beside a name while the pointer rests on it (Solvents, pKa). */
  private structureOnHover(td: HTMLElement, tpl: () => Template | null): void {
    td.classList.add('kb-structure-name');
    td.addEventListener('pointerenter', (e) => {
      this.hideStructurePop();
      // a finger on the screen or a held mouse button is a tap or a drag, not a rest
      if (e.buttons) return;
      const t = tpl();
      const icon = t ? svgNode(templateIcon(t, STRUCTURE_PIC, 30)) : null;
      if (!icon) return;
      const pop = (this.structurePop = el('div', { className: 'info-pop kb-structure-pop' }));
      pop.setAttribute('role', 'tooltip');
      pop.append(icon);
      (td.closest('dialog') ?? document.body).append(pop);
      // just after the name, level with the row, kept on the screen
      const range = document.createRange();
      range.selectNodeContents(td);
      const r = td.getBoundingClientRect(), words = range.getBoundingClientRect(), size = STRUCTURE_PIC + 10;
      pop.style.left = `${Math.max(8, Math.min((words.width ? words.right : r.right) + 10, window.innerWidth - size - 8))}px`;
      pop.style.top = `${Math.max(8, Math.min(r.top + r.height / 2 - size / 2, window.innerHeight - size - 8))}px`;
    });
    td.addEventListener('pointerleave', () => this.hideStructurePop());
  }

  /** Put the structure card away (also when its row is redrawn, which would leave it orphaned). */
  private hideStructurePop(): void {
    this.structurePop?.remove();
    this.structurePop = null;
  }

  /**
   * A miscibility chart: the solvents down the side and across the top, a shaded square where a
   * pair forms two layers (picked out by a search, on a table that is searched); resting the pointer
   * on a square names the pair and lights up its row and column.
   */
  private matrixEl(t: KbTable, rows: RowMatch[]): HTMLElement {
    const m = t.matrix!;
    const q = t.noSearch ? '' : this.search.value.trim();
    const hit = new Set(q ? rows.map((r) => String(r.row.name)) : []);
    const marked = new Set(m.pairs.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
    const head = el('tr', {}, el('th', { className: 'kb-mx-corner' }));
    m.names.forEach((name, j) => {
      const th = el('th', { className: 'kb-mx-col' }, el('span', {}, prettyChem(name)));
      th.dataset.c = String(j);
      if (hit.has(name)) th.classList.add('hit');
      head.append(th);
    });
    const body = el('tbody');
    m.names.forEach((a, i) => {
      const th = el('th', { className: 'kb-mx-row', textContent: prettyChem(a) });
      th.dataset.r = String(i);
      if (hit.has(a)) th.classList.add('hit');
      const tr = el('tr', {}, th);
      m.names.forEach((b, j) => {
        const td = el('td');
        // the full square (the maintainer's pick): every pair twice, a solvent with itself shaded on the diagonal
        if (j === i) { td.className = 'kb-mx-self'; tr.append(td); return; }
        const two = marked.has(`${a}|${b}`);
        td.className = two ? 'kb-mx-two' : 'kb-mx-one';
        td.dataset.r = String(i);
        td.dataset.c = String(j);
        if (hit.has(a) || hit.has(b)) td.classList.add('hit');
        td.title = `${a} + ${b}: ${two ? `${m.mark.toLowerCase()} (two layers form in some proportions)` : `${m.other.toLowerCase()} in all proportions`}`;
        tr.append(td);
      });
      body.append(tr);
    });
    const table = el('table', { className: 'kb-matrix' }, el('thead', {}, head), body);
    // the row and column of the square under the pointer
    let lit: Element[] = [];
    table.addEventListener('pointerover', (e) => {
      const cell = (e.target as Element).closest('td[data-r]') as HTMLElement | null;
      lit.forEach((x) => x.classList.remove('lit'));
      lit = cell ? [...table.querySelectorAll(`[data-r="${cell.dataset.r}"], [data-c="${cell.dataset.c}"]`)] : [];
      lit.forEach((x) => x.classList.add('lit'));
    });
    table.addEventListener('pointerleave', () => { lit.forEach((x) => x.classList.remove('lit')); lit = []; });
    const key = el('div', { className: 'kb-mx-key' },
      el('span', { className: 'kb-mx-swatch two' }), el('span', { textContent: m.mark }), infoIcon(m.markInfo),
      el('span', { className: 'kb-mx-swatch one' }), el('span', { textContent: m.other }));
    return el('div', { className: 'kb-mx-wrap' }, table, key);
  }

  /** A table in parts (Acids and Bases): each part under its own heading, with its own columns. */
  private partsEl(t: KbTable, rows: RowMatch[]): HTMLElement[] {
    return t.parts!.flatMap((p) => {
      const mine = rows.filter((m) => m.row.part === p.key);
      if (!mine.length) return [];
      const shown: KbTable = { ...t, columns: p.columns, parts: undefined };
      const id = layoutId(t, p.key);
      const cols = this.shownColumns(shown, p.columns, id);
      const table = el('table', { className: 'refs-table kb-table kb-part' },
        el('thead', {}, el('tr', {}, ...cols.map((c) => this.header(c, id, cols.map((x) => x.key))))),
        el('tbody', {}, ...mine.map((m) => this.rowEl(shown, m, cols, id))));
      return [el('h4', { className: 'kb-part-title', textContent: p.title }), table];
    });
  }

  /** The rows a table shows, in the order shown (sorted by the column clicked). */
  private sortedMatches(t: KbTable): RowMatch[] {
    const rows = this.matches(t);
    const sortCol = this.sort && t.columns.find((c) => c.key === this.sort!.key);
    if (!sortCol) return rows;
    // a structure search (not on a table read whole) keeps the same compound above the ones containing it, each sorted
    const structure = !!this.queryCanon && !t.noSearch;
    return structure ? [...sortRows(rows.filter((m) => m.same), sortCol, this.sort!.down), ...sortRows(rows.filter((m) => !m.same), sortCol, this.sort!.down)] : sortRows(rows, sortCol, this.sort!.down);
  }

  private async copy(): Promise<void> {
    const t = this.current;
    // (nothing to copy: why the table shows no rows is said instead)
    const none = this.matches(t).length ? null : this.absentSolvent(t);
    if (none) { this.host.flash(none); return; }
    // the rows in the order shown and the columns in the order the user put them (Look up left out)
    const sorted = this.sortedMatches(t);
    // (a table in groups is copied group by group, as the window shows it: the rows of a folded
    // group are hidden, so they are left out, as the window shows them while searching; with every
    // group folded, nothing shows, and every row is copied)
    const marked = this.folded.get(t.id) ?? new Set<string>();
    const searching = !!this.search.value.trim();
    const isFolded = (g: string) => !searching && (t.groupInline ? !marked.has(g) : marked.has(g));
    const grouped = (closed: (g: string) => boolean) => (t.groupInline ? inlineGroups(t, sorted, closed).filter((x): x is RowMatch => 'row' in x)
      : groupRows(t, sorted).flatMap((g) => (closed(g.name) ? [] : g.rows)));
    const shown = !t.group || (!!this.queryCanon && !t.noSearch) ? sorted : grouped(isFolded);
    const all = !shown.length && sorted.length > 0;
    const rows = all ? grouped(() => false) : shown;
    const order = (columns: KbColumn[], part?: string) => this.shownColumns({ ...t, columns, parts: undefined }, columns, layoutId(t, part)).filter((c) => c !== LOOK_UP);
    if (await this.host.copyText(tableTsv(t, rows, order)) === false) return;
    this.host.flash(`Copied ${all ? 'all ' : ''}${rows.length} row${rows.length === 1 ? '' : 's'} of ${prettyChem(this.current.title)}${all ? ' (every group is folded)' : ''}: paste into a sheet or a table.`);
  }

  private async importTable(): Promise<void> {
    const how = await ask('Import Table', [
      { name: 'title', label: 'Name', value: '', placeholder: 'NMR impurities (my copy)' },
      { name: 'paste', label: 'Or paste the table', value: '', type: 'textarea', placeholder: 'Tab- or comma-separated; first line is the header', help: 'Leave this empty to choose a CSV or tab-separated file. Columns named "1H" or "13C" (ppm) are searched as chemical shifts.' },
    ], { ok: 'Import', note: 'A custom table, kept on this computer only and never shared with Chemweave. The first line names the columns.' });
    if (!how) return;
    // (the paste as it is, not trimmed: a leading tab is the heading of an unnamed first column, and
    // taking it off would move every heading one column left of its values)
    let text = how.paste.trim() ? how.paste : '', name = how.title.trim();
    if (!text) {
      const f = await this.host.pickTable();
      if (!f) return;
      text = f.text;
      if (!name) name = f.name.replace(/\.[^.]+$/, '');
    }
    // (unique even for two tables imported in the same millisecond, here or in another window)
    const id = `user-${Date.now().toString(36)}-${(++importSeq).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const t = parseUserTable(text, name || 'My table', id);
    if (!t) { this.host.flash('That table couldn\'t be read: the first line should name the columns, separated by tabs or commas.'); return; }
    if (!(await this.saveImported((kept) => [...kept.filter((x) => x.id !== t.id), { ...t, personal: true }]))) return;
    this.current = this.tables.find((x) => x.id === t.id) ?? this.tables[0];
    this.picked = {};
    this.sort = null;
    this.showList();
    this.showTable();
    this.structureAgain();
    this.host.flash(`Imported ${t.rows.length} rows into ${prettyChem(t.title)}.`);
  }

  /** A structure searched for is looked for again in the rows that came in (a table imported, here or in another window), with the table showing still showing. */
  private structureAgain(): void {
    const q = this.search.value.trim();
    if (this.isStructure(q)) void this.smilesSearch(q, ++this.searchToken, true);
  }

  private async removeImported(): Promise<void> {
    const t = this.current;
    if (!t.personal) return;
    const ok = await ask('Remove Table', [], { ok: 'Remove', note: `Remove ${prettyChem(t.title)} (${t.rows.length} rows) from this computer? The file it came from is not changed.` });
    if (!ok) return;
    if (!(await this.saveImported((kept) => kept.filter((x) => x.id !== t.id)))) return;
    this.tables = this.tables.filter((x) => x !== t && x.id !== t.id);
    this.current = this.tables[0];
    // (the removed table's filters and sort mean nothing to the one now showing)
    this.picked = {};
    this.sort = null;
    this.showList();
    this.showTable();
    // (saving read the tables again: one imported in another window may have come in)
    this.structureAgain();
  }
}
