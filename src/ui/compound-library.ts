// The Compound Library window (Chemistry > Compound Library, Insert > Compound from Library):
// your own compounds, kept between sessions and shared by every file: each one's number,
// structure, names, notes and tags, and the files it appears in (noted as files are saved and
// opened). Add the structures selected, or a name or SMILES, or every numbered structure in the
// file showing, or an SD file; find one by number, name, formula or tag, or by a drawn
// substructure; insert it into the drawing, slide, document or cell showing, as it was drawn.

import { ionLabel, repeatCount } from '../chem/polymer';
import { withInfo } from './info-tip';
import { formulaHtml } from './analysis-panel';
import { formulaCharacters } from '../chem/formula';
import { addCloseX } from './window-x';
import { splitPath } from '../io/path-name';
import { sdTitle, sdValue } from '../io/sd-text';
import {
  compoundText, compoundTitle, keptIsomers, sameIsomer, newId, formatTags, parseTags, tagsOf,
  type LibCompound, type LibraryData, type LibSpectrum,
} from '../library/library';
import { leftOutNotes, missedThem, type LeftOut } from '../library/left-out';
import type { Library } from '../library/library-store';
import { problemText, repairCompounds, undoRepair, withRepairs, type LibraryCheck, type Repaired } from '../library/repair';
import type { ImportProgress } from './si-import-dialog';
import { sayInWindow } from './window-drop';
import type { Contents } from '../model';
import { ask } from './ask';
import { typedChemistryText } from '../chem/text-molfile';
import { molfileToSave, molNoteSentences, type MolNoteSource } from '../io/chem-formats';
import { structureDoc } from '../sheet/structure-doc';
import { ACS_1996 } from '../style';
import { trimEndNewlines } from '../text/space-runs';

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

/** A structure ready to keep: what the chemistry engine made of it, and how it was drawn. */
export interface StructureIn {
  molfile: string;
  smiles: string;
  /** A polymer's repeat unit, *CC*: `smiles` is then its CXSMILES, and it has no formula or weight. */
  unit?: string;
  /** That unit and the end groups, each on its own, for a search. */
  parts?: string;
  formula: string;
  mw: number;
  drawing?: Contents;
  /** Its compound number in the file, when it has one. */
  label?: string;
  /** Its name, when it came from one. */
  name?: string;
  /** Its CAS RN, when it came from one. */
  cas?: string;
  /** Molfile export details for any notes shown when added to the library (not stored). */
  molSource?: MolNoteSource;
}

export interface CompoundLibraryHost {
  flash(msg: string, ms?: number): void;
  /** The structures selected in the file showing; a string says why there are none, and `said` takes how many were left out, and why. */
  selected(said?: LeftOut): Promise<StructureIn[] | string>;
  /** Every structure with a compound number in the file showing; a string says why there are none. */
  numbered(said?: LeftOut): Promise<StructureIn[] | string>;
  /** A structure from a name or SMILES (with the name as its name, when it was one). `notes`: what the drawing left out (CXSMILES extras) or the name reader said, told with the Added message. */
  fromText(text: string): Promise<(StructureIn & { notes?: string[] }) | { error: string }>;
  /** Structures from molfiles (an SD file's records); null for one that can't be read. What to say about the rest goes into `notes` when given (else it is flashed), and into `said` what the chemistry engine said when it stopped, and on how many. */
  fromMolfiles(molfiles: string[], notes?: string[], said?: LeftOut): Promise<(StructureIn | null)[]>;
  /** Put a compound into the file showing (with its number under it on a drawing or slide). Returns a message, or '' when done. */
  insert(c: LibCompound): string;
  /** What Insert puts it in ("the drawing", "the cell B4"), or null when it can't (nothing that takes a structure is showing). */
  insertsInto(): string | null;
  /** A picture of a compound (a data: URL), or null. */
  picture(c: LibCompound): string | null;
  /** Which of these SMILES contain the query (null for one that can't be read). Rejects, with the reason, when the query can't be searched for. */
  contains(query: string, smiles: string[]): Promise<(boolean | null)[]>;
  /** Open a file it appears in, at it when it can. */
  openFile(path: string, c: LibCompound): Promise<void>;
  /** Search a folder for files with this compound in (File > Find Structure in Files), desktop app only. */
  findInFiles?(c: LibCompound): void;
  /** Asks for an SD file; null when none is picked. Rejects when it can't be read. */
  pickSdf(): Promise<{ name: string; text: string } | null>;
  /**
   * Saves an SD file after asking where. Rejects, with the reason, when it can't be written (the window says so).
   * `notes`: sentences on what its molfiles hold differently from the compounds' drawings, for the message after it.
   */
  saveSdf(name: string, text: string, notes?: string[]): Promise<void>;
  /** The file showing's path or name (to say which file a structure was added from). */
  fileName(): string;
  /** Looks for entries older versions saved as another compound (library/check.ts); a string says why it can't, null that it was stopped (`progress` gives false). */
  check?(compounds: readonly LibCompound[], progress: (done: number, total: number) => boolean): Promise<LibraryCheck | string | null>;
  /** Library Location… */
  location(): Promise<void>;
}

/** Compare compound numbers as a reader would: 2 before 10, 3a before 3b, S1 after 12. */
export function compareLabels(a: string, b: string): number {
  if (!a !== !b) return a ? -1 : 1;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** A compound new to the library, from a structure. */
export function newCompound(s: StructureIn, taken: Iterable<string>, now = Date.now()): LibCompound {
  return {
    id: newId('c', taken), label: s.label ?? '', name: s.name ?? '', synonyms: [], smiles: s.smiles, molfile: s.molfile, ...(s.unit ? { unit: s.unit, parts: s.parts } : {}),
    ...(s.drawing ? { drawing: s.drawing } : {}),
    formula: s.formula, mw: s.mw, cas: s.cas ?? '', notes: '', tags: [], collections: [], files: [], added: now, modified: now,
  };
}

/**
 * Add structures to the library: one already there (the same structure: the same SMILES, and not surely another isomer) is left as it is, but
 * takes the number or name given when it had none. Gives what was added and what was there.
 */
export function addStructures(lib: LibraryData, list: StructureIn[], from: string, now = Date.now()): { lib: LibraryData; added: LibCompound[]; known: LibCompound[]; addedFrom: StructureIn[] } {
  const compounds = lib.compounds.slice();
  const added: LibCompound[] = [], known: LibCompound[] = [];
  // (the structures given that were added, in the same order: what their molfiles couldn't hold is said, not the others')
  const addedFrom: StructureIn[] = [];
  let filled = false;
  // (looked up by SMILES and id once for the whole list: an SD file of thousands of records is not
  // read once for each record, and as compoundBySmiles finds it)
  const at = new Map<string, number[]>();
  compounds.forEach((c, i) => { const l = at.get(c.smiles); if (l) l.push(i); else if (c.smiles) at.set(c.smiles, [i]); });
  // (what the SMILES leaves out, cis or trans at a metal or which way round an allene is, looked at only for one with the same SMILES)
  const isomer = keptIsomers();
  const place = (s: StructureIn): number | undefined => { const l = at.get(s.smiles); return l?.[sameIsomer(l.map((i) => compounds[i].molfile), s.molfile, isomer)]; };
  const taken = new Set(compounds.map((c) => c.id));
  for (const s of list) {
    if (!s.smiles) continue;
    const i = place(s);
    if (i !== undefined) {
      const had = compounds[i];
      const fill = (!had.label && s.label) || (!had.name && s.name);
      const next = fill ? { ...had, label: had.label || s.label || '', name: had.name || s.name || '', modified: now } : had;
      if (fill) { compounds[i] = next; filled = true; }
      known.push(next);
      continue;
    }
    const c = newCompound(s, taken, now);
    taken.add(c.id);
    if (from) c.files = [{ path: from, seen: now, ...(s.label ? { label: s.label } : {}) }];
    const l = at.get(s.smiles);
    if (l) l.push(compounds.length); else at.set(s.smiles, [compounds.length]);
    compounds.push(c);
    added.push(c);
    addedFrom.push(s);
  }
  return { lib: added.length || filled ? { ...lib, compounds } : lib, added, known, addedFrom };
}

/** The compounds an earlier version kept as one unit of a polymer (CH3–[CH2CH2]n–CH3 as butane): those drawn with brackets that aren't labeled with a count, or imported from a file with a repeat unit (holdsRepeatUnit), and not marked as polymers. */
export function polymersToMark(lib: LibraryData): LibCompound[] {
  return lib.compounds.filter((c) => !c.unit && (holdsRepeatUnit(c.molfile) || c.drawing?.shapes?.some((s) => s.kind === 'bracket' && !!s.repeat && repeatCount(s.repeat) === null && !ionLabel(s.repeat))));
}

/** Whether a molfile has a repeat unit (an SRU S-group), which an earlier version may have left out of the drawing it kept. */
export const holdsRepeatUnit = (molfile: string): boolean => /^M {2}(?:STY[ \dA-Z]{0,80}|V30 \d{1,6} )SRU\b/m.test(molfile);

/** One SD file record for a compound: its structure, with its number, names and notes as data items. */
export function compoundSdf(c: LibCompound): string {
  const lines = trimEndNewlines(c.molfile.replace(/\r\n?/g, '\n')).split('\n');
  lines[0] = sdTitle(c.label || c.name || '');
  // (each item's lines as SD export writes them: no blank line, none starting $$$$; sheet-files.ts sdValue)
  const item = (k: string, v: string) => (sdValue(v) ? `> <${k}>\n${sdValue(v)}\n\n` : '');
  return `${lines.join('\n')}\n${item('ID', c.label)}${item('Name', c.name)}${item('Synonyms', c.synonyms.join('\n'))}${item('CAS', c.cas)}${item('SMILES', c.smiles)}${item('Formula', c.formula)}${item('MW', c.mw ? c.mw.toFixed(2) : '')}${item('Tags', formatTags(c.tags))}${item('Notes', c.notes)}$$$$\n`;
}

/** Whether an SD record's title line is this text (as sdTitle writes it: on one line, cut to 80 characters). */
const sameTitle = (title: string, text: string) => title.trim().toLowerCase() === sdTitle(text).trim().toLowerCase();

/**
 * A compound's number and name from an SD record: its ID and Name items, else its title line (a
 * short one as the number, a long one as the name). A title that is the record's Name, as
 * compoundSdf writes for a compound with no number, is its name, not a number too; and one that is
 * the record's ID, however long, is its number, not a name too.
 */
export function sdLabelAndName(title: string, item: (...keys: string[]) => string): { label: string; name: string } {
  const named = item('name', 'iupac name', 'common name');
  const id = item('id', 'compound', 'compound id', 'number', 'no');
  const label = id || (title.length <= 12 && title.trim().toLowerCase() !== named.toLowerCase() ? title : '');
  return { label, name: named || (title.length > 12 && !(id && sameTitle(title, id)) ? title : '') };
}

/**
 * What the molfiles of these compounds hold differently from their kept drawings, in sentences (molNoteSentences): the
 * molfile kept with a compound was written for files when it was added, which writes quadruple bonds single and leaves
 * ionic and partial bonds out, so an SD file of them says so, as Export Molfile does. Labels and V3000 aren't said:
 * the kept molfile has its labels as groups, and an SD file takes either version.
 */
export function compoundSdfNotes(list: LibCompound[]): string[] {
  return molNoteSentences(list.flatMap((c) => {
    if (!c.drawing?.atoms.length) return [];
    const d = structureDoc(c.drawing, ACS_1996);
    const { quadrupleAsSingle, ionicLeft, partialLeft, wedgesUnsaid, partialAsHapto, dativeKept, haptoKept, repeatsDropped, repeatsDrawnOut, unitLabelsDropped } = molfileToSave(d, [...d.atoms.keys()]);
    return [{ quadrupleAsSingle, ionicLeft, partialLeft, wedgesUnsaid, partialAsHapto, dativeKept, haptoKept, repeatsDropped, repeatsDrawnOut, unitLabelsDropped }];
  }));
}

/** A path's file name. */
const fileOf = (p: string) => splitPath(p).name;

/** What an SD record gives a compound besides its structure. */
export interface SdDetails { cas: string; notes: string; synonyms: string[]; tags: string[] }

/** The details of two records for one compound: the first CAS number and note that isn't empty, every other name and tag (once). */
export function mergeDetails(a: SdDetails, b: SdDetails): SdDetails {
  return mergeAllDetails([a, b]);
}

/** The details of any number of records for one compound, as mergeDetails, going through each record's names and tags once. */
export function mergeAllDetails(list: SdDetails[]): SdDetails {
  let cas = '', notes = '';
  const synonyms = new Set<string>(), tags = new Set<string>();
  for (const x of list) {
    if (!cas.trim()) cas = x.cas;
    if (!notes.trim()) notes = x.notes;
    for (const s of x.synonyms) synonyms.add(s);
    for (const t of x.tags) tags.add(t);
  }
  return { cas, notes, synonyms: [...synonyms], tags: [...tags] };
}

/**
 * A compound with what an SD record gives it that it doesn't have yet: each of the CAS number,
 * notes, other names and tags is filled when it is empty, whatever the others hold (a note already
 * there doesn't keep out a CAS number). What is already written is never replaced. The same
 * compound object when nothing is filled.
 */
export function fillDetails<C extends { cas: string; notes: string; synonyms: string[]; tags: string[]; modified?: number }>(c: C, x: SdDetails, now: number): C {
  // (a note or CAS number of spaces alone is empty)
  const fill = {
    ...(!c.cas.trim() && x.cas.trim() ? { cas: x.cas.trim() } : {}),
    ...(!c.notes.trim() && x.notes.trim() ? { notes: x.notes.trim() } : {}),
    ...(!c.synonyms.length && x.synonyms.length ? { synonyms: x.synonyms } : {}),
    ...(!c.tags.length && x.tags.length ? { tags: x.tags } : {}),
  };
  return Object.keys(fill).length ? { ...c, ...fill, modified: now } : c;
}

export class CompoundLibraryWindow {
  private d: HTMLDialogElement | null = null;
  private body!: HTMLTableSectionElement;
  private search!: HTMLInputElement;
  private tagSel!: HTMLSelectElement;
  private queryNote!: HTMLElement;
  private problem!: HTMLElement;
  private count!: HTMLElement;
  private insertBtn!: HTMLButtonElement;
  private selectionButtons: HTMLButtonElement[] = [];
  private selected = new Set<string>();
  private anchor: string | null = null;
  /** A drawn structure the list is cut down to (compounds containing it): its SMILES, and the ids that match. */
  private query: { smiles: string; ids: Set<string>; /** How many hold a structure the engine can't read. */ unread: number } | null = null;
  private tag = '';
  private pictures = new Map<string, string | null>();
  private off: (() => void) | null = null;

  constructor(private lib: Library, private host: CompoundLibraryHost) {}

  get isOpen(): boolean { return !!this.d; }

  async open(select: string[] = []): Promise<void> {
    await this.lib.load();
    if (this.d) { this.selected = new Set(select.length ? select : this.selected); if (select.length) this.anchor = select[0]; this.reveal(select); this.fill(); return; }
    this.selected = new Set(select);
    this.anchor = select[0] ?? null;
    const d = (this.d = el('dialog', { className: 'refs-dialog compound-library' }));
    d.setAttribute('aria-label', 'Compound Library');
    d.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      // Select All works from a button too (its own keys are Enter, Space and the arrows)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); this.selected = new Set(this.shown().map((c) => c.id)); this.paintSelection(); return; }
      // a button (or link) has its own Enter, Space and arrow keys
      if (e.target instanceof Element && e.target.closest('button, a, [role="button"]')) return;
      if (e.key === 'Delete' && this.selected.size) { e.preventDefault(); void this.remove(); }
      else if (e.key === 'Enter' && this.selected.size) { e.preventDefault(); if (!this.insertBtn.disabled) this.insert(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); this.step(e.key === 'ArrowDown' ? 1 : -1); }
    });
    this.search = el('input', { type: 'search', placeholder: 'Find by number, name, formula, CAS, tag or note' });
    this.search.setAttribute('aria-label', 'Find a compound');
    this.search.addEventListener('input', () => this.fill());
    this.tagSel = el('select', { title: 'Show the compounds with one tag' });
    this.tagSel.setAttribute('aria-label', 'Tag');
    this.tagSel.addEventListener('change', () => { this.tag = this.tagSel.value; this.fill(); });
    this.queryNote = el('span', { className: 'muted' });
    this.problem = el('p', { className: 'refs-warning', role: 'status' });
    this.count = el('span', { className: 'muted' });
    this.body = el('tbody');
    const table = el('table', { className: 'refs-table compound-table' },
      el('thead', {}, el('tr', {}, ...['Structure', 'Number', 'Name', 'Formula', 'MW', 'Files'].map((h) => el('th', { textContent: h })))), this.body);
    // (a double-click is told by the click's count: the list is made again after the first click)
    this.body.addEventListener('click', (e) => {
      const tr = (e.target as HTMLElement).closest('tr');
      if (!tr?.dataset.id) return;
      if (e.detail === 2) { this.pick(tr.dataset.id, false, false); void this.edit(); }
      else if (e.detail < 2) this.pick(tr.dataset.id, e.ctrlKey || e.metaKey, e.shiftKey);
    });
    this.insertBtn = button('Insert', 'Insert the selected compound into the active file as drawn (Enter)', () => this.insert(), true);
    const edit = button('Edit…', 'The number, names, CAS number, tags and notes of the compound selected, and the files it appears in (or double-click it)', () => void this.edit());
    const find = this.host.findInFiles
      ? button('Find in Files…', 'Search a folder for files containing the selected compound', () => { const c = this.current(); if (c) this.host.findInFiles!(c); })
      : null;
    const remove = button('Delete…', 'Delete the compounds selected from your library (the files they are in are not changed)', () => void this.remove());
    this.undoRepairBtn = button('Undo Repair', 'Save the compounds Check Library repaired as they were before', () => void this.undoRepair());
    this.undoRepairBtn.hidden = !this.repaired;
    this.selectionButtons = [edit, ...(find ? [find] : []), remove];
    d.append(
      el('div', { className: 'refs-head' }, withInfo(el('h2', { textContent: 'Compound Library' }), 'Your compounds, shared across all files: number, structure, names, notes, and the files each appears in. Insert adds one to the current drawing, slide, document or cell.'), this.search),
      el('div', { className: 'refs-filter' }, el('span', { textContent: 'Show' }), this.tagSel,
        el('span', { className: 'compound-query' },
          button('Contains Drawn Structure', 'Show only the compounds that contain the structure selected in the drawing (a substructure search)', () => void this.findDrawn()),
          button('Show All', 'Show every compound again', () => { this.query = null; this.fill(); }),
          this.queryNote)),
      this.problem,
      el('div', { className: 'refs-table-wrap' }, table),
      el('div', { className: 'refs-buttons' },
        el('span', { className: 'refs-add' },
          button('Add Selected', 'Keep the structures selected in the drawing (or the cell or figure selected), with the numbers under them', () => void this.addSelected()),
          button('Add by Name or SMILES…', 'A systematic or common name, a SMILES string, a CAS RN or a pasted molfile', () => void this.addByText()),
          button('Add Numbered from File', 'Keep every structure with a compound number in the file showing', () => void this.addNumbered()),
          button('Import SD File…', 'Compounds from an SD file (each record\'s title or ID becomes its number)', () => void this.importSdf()),
          button('Export SD File…', 'The compounds selected (or all of them) as an SD file, with their numbers, names and notes', () => void this.exportSdf())),
        el('span', { className: 'refs-edit' },
          this.count,
          edit,
          ...(find ? [find] : []),
          remove,
          ...(this.host.check ? [button('Check Library…', 'Find compounds that older versions saved without their racemic or relative stereo, or without a repeat group\'s count, and choose which to repair', () => void this.check()), this.undoRepairBtn] : []),
          button('Location…', 'Where your library is kept: on this computer, or in a folder such as OneDrive to use it on other computers or share it', () => void this.host.location())),
        el('span', { className: 'refs-insert' }, this.insertBtn)),
    );
    d.addEventListener('close', () => { d.remove(); this.d = null; this.off?.(); this.off = null; this.seen?.disconnect(); this.seen = null; this.rowCache.clear(); });
    this.off = this.lib.onChange(() => this.fill());
    addCloseX(d, d.querySelector<HTMLElement>('.refs-head')!);
    document.body.append(d);
    this.reveal(select);
    this.fill();
    d.showModal();
    this.search.focus();
  }

  /** Compounds asked to be shown (Reveal, a compound just added) that the search, tag or structure filter hides: the filter is cleared, so they show and stay selected. */
  private reveal(ids: Iterable<string>): void {
    const want = [...ids];
    if (!want.length) return;
    const shown = new Set(this.shown().map((c) => c.id));
    if (want.every((id) => shown.has(id) || !this.lib.now.compounds.some((c) => c.id === id))) return;
    this.search.value = '';
    this.tag = '';
    this.query = null;
  }

  /** The compounds the list shows, in its order. */
  private shown(): LibCompound[] {
    // (compatibility form: a formula copied from the table, C₈H₁₀N₄O₂, finds C8H10N4O2; a charge as the table shows it, C₆H₁₆N₂²⁺,
    // finds C6H16N2 2+)
    const find = (t: string) => t.normalize('NFKC').toLowerCase().replaceAll('−', '-');
    const q = find(this.search.value.trim());
    // (with raised or lowered digits typed, O₂⁻ is not O²⁻: a charge's size is kept apart from the count before it, as the formula has it, also with its sign typed on the line: O²-)
    const typed = this.search.value.trim(), exact = /[₀-₉⁰-⁹²³¹⁺⁻]/.test(typed), apart = (t: string) => find(t.replace(/\s*([⁰¹²³⁴-⁹]+(?:[⁺⁻+−-]|$))/g, ' $1'));
    const formula = (c: LibCompound) => (exact ? apart(formulaCharacters(c.formula)).includes(apart(typed)) : find(formulaCharacters(c.formula)).includes(q));
    return this.lib.now.compounds
      .filter((c) => (!q || formula(c) || find(compoundText(exact ? { ...c, formula: '' } : c)).includes(q)) && (!this.tag || c.tags.includes(this.tag)) && (!this.query || this.query.ids.has(c.id)))
      .sort((a, b) => compareLabels(a.label, b.label) || a.name.localeCompare(b.name));
  }

  private picture(c: LibCompound): string | null {
    const key = `${c.id}@${c.modified}`;
    if (!this.pictures.has(key)) this.pictures.set(key, this.host.picture(c));
    return this.pictures.get(key)!;
  }

  /** A row's picture cell: its picture, or the SMILES where there is none. */
  private drawPicture(td: HTMLElement, c: LibCompound): void {
    const src = this.picture(c);
    td.className = '';
    td.replaceChildren(src ? el('img', { src, alt: c.smiles, className: 'compound-pic' }) : el('span', { className: 'muted', textContent: c.smiles }));
  }

  /** Pictures are drawn as their rows scroll into view (all at once where the browser can't tell), not for the whole library when it opens. */
  private seen: IntersectionObserver | null = null;
  private rowCache = new Map<string, { sig: string; tr: HTMLTableRowElement }>();
  private lazyPicture(td: HTMLElement, c: LibCompound): void {
    if (typeof IntersectionObserver === 'undefined') { this.drawPicture(td, c); return; }
    this.seen ??= new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const cell = en.target as HTMLElement;
        this.seen?.unobserve(cell);
        const id = cell.parentElement?.dataset.id;
        const comp = this.lib.now.compounds.find((x) => x.id === id);
        if (comp) this.drawPicture(cell, comp);
      }
    }, { root: this.body.closest('.refs-table-wrap'), rootMargin: '200px' });
    const key = `${c.id}@${c.modified}`;
    if (this.pictures.has(key)) { this.drawPicture(td, c); return; }
    td.className = 'compound-pic-cell';
    this.seen.observe(td);
  }

  /** Mark the rows picked and set Insert to match, without making the table again. */
  private paintSelection(): void {
    for (const tr of this.body.querySelectorAll<HTMLElement>('tr[data-id]')) tr.classList.toggle('picked', this.selected.has(tr.dataset.id!));
    this.body.querySelector('tr.picked')?.scrollIntoView({ block: 'nearest' });
    this.setInsert();
  }

  private setInsert(): void {
    for (const b of this.selectionButtons) {
      b.dataset.enabledTitle ??= b.title;
      b.disabled = this.selected.size === 0;
      b.title = b.disabled ? 'Select a compound first' : b.dataset.enabledTitle;
    }
    const into = this.host.insertsInto();
    this.insertBtn.disabled = !into || this.selected.size !== 1;
    this.insertBtn.title = !into ? 'Show a drawing, slide, document or spreadsheet to insert into'
      : this.selected.size !== 1 ? 'Select one compound first' : `Insert the selected compound into ${into} as drawn (Enter)`;
  }

  fill(): void {
    if (!this.d) return;
    const data = this.lib.now;
    const tags = tagsOf(data.compounds);
    if (this.tag && !tags.some(([t]) => t === this.tag)) this.tag = '';
    this.tagSel.replaceChildren(new Option('Any tag', ''), ...tags.map(([t, n]) => new Option(`${t} (${n})`, t)));
    this.tagSel.value = this.tag;
    this.tagSel.disabled = !tags.length;
    const list = this.shown();
    // (a compound the search, tag or structure filter hides is not selected: Insert and Edit act on what is shown)
    const showing = new Set(list.map((c) => c.id));
    for (const id of [...this.selected]) if (!showing.has(id)) this.selected.delete(id);
    if (this.anchor && !showing.has(this.anchor)) this.anchor = null;
    this.seen?.disconnect();
    // (pictures of compounds no longer there, or changed, are let go)
    const live = new Set(data.compounds.map((c) => `${c.id}@${c.modified}`));
    for (const k of this.pictures.keys()) if (!live.has(k)) this.pictures.delete(k);
    // (a row is made once for a compound as it is now and kept: typing in the search box shows and hides the rows it has already made)
    const live2 = new Set(data.compounds.map((c) => c.id));
    for (const id of this.rowCache.keys()) if (!live2.has(id)) this.rowCache.delete(id);
    const rows = list.map((c) => {
      const sig = [c.id, c.modified, c.label, c.name, c.synonyms[0] ?? '', c.tags.join(','), c.formula, c.mw, c.files.map((f) => `${f.path}|${f.label ?? ''}`).join(';'), c.notes, c.spectra?.length ?? 0, c.smiles, c.unit ?? ''].join('\u0001');
      const had = this.rowCache.get(c.id);
      if (had?.sig === sig) {
        const pic = had.tr.firstElementChild as HTMLElement;
        if (pic.className === 'compound-pic-cell') this.lazyPicture(pic, c);
        had.tr.classList.toggle('picked', this.selected.has(c.id));
        return had.tr;
      }
      const pic = el('td');
      this.lazyPicture(pic, c);
      const files = c.files.length ? `${c.files.length} file${c.files.length === 1 ? '' : 's'}` : '';
      const tr = el('tr', {},
        pic,
        el('td', { textContent: c.label }),
        el('td', { textContent: [c.name || c.synonyms[0] || '', c.tags.length ? `#${c.tags.join(' #')}` : ''].filter(Boolean).join('  ') }),
        c.unit ? el('td', { className: 'muted', textContent: 'Polymer' }) : el('td', { innerHTML: formulaHtml(c.formula) }),
        el('td', { textContent: c.mw ? c.mw.toFixed(2) : '' }),
        el('td', { textContent: files }));
      tr.dataset.id = c.id;
      tr.dataset.ownNames = '';
      tr.title = [compoundTitle(c), c.unit ? `Polymer: repeat unit ${c.unit}` : '', c.smiles, c.notes, c.spectra?.length ? `${c.spectra.length} NMR spectr${c.spectra.length === 1 ? 'um' : 'a'} saved` : '', ...c.files.slice(0, 8).map((f) => `• ${fileOf(f.path)}${f.label ? ` (as ${f.label})` : ''}`)].filter(Boolean).join('\n');
      if (this.selected.has(c.id)) tr.classList.add('picked');
      this.rowCache.set(c.id, { sig, tr });
      return tr;
    });
    // (a library that couldn't be read isn't an empty one: the line above the list says why)
    if (!data.compounds.length && this.lib.problem) rows.push(el('tr', {}, el('td', { colSpan: 6, className: 'muted', textContent: 'No compounds to show.' })));
    else if (!data.compounds.length) rows.push(el('tr', {}, withInfo(el('td', { colSpan: 6, className: 'muted', textContent: 'No compounds yet.' }), 'Add selected structures, a name or SMILES, numbered structures from a file, or compounds from an SD file using the buttons below.')));
    else if (!list.length) rows.push(el('tr', {}, el('td', { colSpan: 6, className: 'muted', textContent: 'No compound matches.' })));
    this.body.replaceChildren(...rows);
    this.body.querySelector('tr.picked')?.scrollIntoView({ block: 'nearest' });
    this.count.textContent = `${data.compounds.length} compound${data.compounds.length === 1 ? '' : 's'}`;
    this.queryNote.textContent = this.query ? `Containing ${this.query.smiles}: ${this.query.ids.size} found.${this.query.unread ? ` ${this.query.unread === 1 ? '1 compound' : `${this.query.unread} compounds`} could not be searched: the chemistry engine can\'t read ${this.query.unread === 1 ? 'its structure' : 'their structures'}.` : ''}` : '';
    this.setInsert();
    this.problem.textContent = this.lib.problem;
    this.problem.hidden = !this.lib.problem;
  }

  private pick(id: string, add: boolean, range: boolean): void {
    const ids = this.shown().map((c) => c.id);
    if (range && this.anchor && ids.includes(this.anchor)) {
      const [a, b] = [ids.indexOf(this.anchor), ids.indexOf(id)].sort((x, y) => x - y);
      if (!add) this.selected.clear();
      for (const x of ids.slice(a, b + 1)) this.selected.add(x);
    } else if (add) {
      if (this.selected.has(id)) this.selected.delete(id); else this.selected.add(id);
      this.anchor = id;
    } else {
      this.selected = new Set([id]);
      this.anchor = id;
    }
    // (the rows stay as they are: a click or arrow key only changes which are marked)
    this.paintSelection();
  }

  private step(dir: 1 | -1): void {
    const ids = this.shown().map((c) => c.id);
    if (!ids.length) return;
    const at = this.anchor ? ids.indexOf(this.anchor) : -1;
    this.pick(ids[Math.max(0, Math.min(ids.length - 1, at < 0 ? 0 : at + dir))], false, false);
  }

  private current(): LibCompound | null {
    const id = this.anchor && this.selected.has(this.anchor) ? this.anchor : [...this.selected][0];
    return this.shown().find((c) => c.id === id) ?? null;
  }

  private picked(): LibCompound[] {
    return this.shown().filter((c) => this.selected.has(c.id));
  }

  /** Keep structures; say what was added and what was there already. */
  /** `notes`: more to say after what was added (an import's skipped records), in the same message so neither hides the other. */
  private keep(list: StructureIn[], from: string, notes: string[] = []): ReturnType<typeof addStructures> | null {
    let res: ReturnType<typeof addStructures> | null = null;
    this.lib.change((l) => (res = addStructures(l, list, from)).lib);
    const r = res as ReturnType<typeof addStructures> | null;
    if (!r) return null;
    this.query = null;
    this.selected = new Set([...r.added, ...r.known].map((c) => c.id));
    this.anchor = [...this.selected][0] ?? null;
    this.reveal(this.selected);
    this.fill();
    const had = r.known.map((c) => c.label || c.name || formulaCharacters(c.formula)).filter(Boolean);
    const allNotes = [...molNoteSentences(r.addedFrom.flatMap((g) => (g.molSource ? [g.molSource] : [])), { v3000: false }), ...notes];
    this.host.flash([r.added.length
      ? `Added ${r.added.length} compound${r.added.length === 1 ? '' : 's'} to your library.${r.known.length ? ` ${r.known.length} ${r.known.length === 1 ? 'was' : 'were'} there already${had.length ? ` (${had.slice(0, 4).join(', ')})` : ''}.` : ''} Edit… gives ${r.added.length === 1 ? 'it' : 'each'} a name and notes.`
      : `${r.known.length === 1 ? 'This compound is' : 'These compounds are'} in your library already${had.length ? ` (${had.slice(0, 4).join(', ')})` : ''}.`, ...allNotes].join(' '), allNotes.length ? 12000 : 7000);
    return r;
  }

  private async addSelected(): Promise<void> {
    // (the file the structures are read from: another tab may be showing once they are)
    const from = this.host.fileName(), said: LeftOut = { stopped: '' };
    const got = await this.host.selected(said);
    if (typeof got === 'string') { this.host.flash(got, 7000); return; }
    this.keep(got, from, leftOutNotes(said));
  }

  private async addNumbered(): Promise<void> {
    const from = this.host.fileName(), said: LeftOut = { stopped: '' };
    const got = await this.host.numbered(said);
    if (typeof got === 'string') { this.host.flash(got, 7000); return; }
    this.keep(got, from, leftOutNotes(said));
  }

  private async addByText(): Promise<void> {
    const got = await ask('Add by Name or SMILES', [
      { name: 'text', label: 'Name, SMILES, CAS RN, or molfile', value: '', type: 'textarea', growRows: true, enterSubmits: true },
      { name: 'label', label: 'Number', value: '', placeholder: 'its compound number, if it has one' },
    ], { ok: 'Add', note: 'A systematic or common name (4-bromoanisole, caffeine), a SMILES string, a CAS RN (50-78-2), or a pasted molfile. Names are read on this computer; CAS RNs are looked up on PubChem.' });
    const text = typedChemistryText(got?.text ?? '');
    if (!got || !text) return;
    const s = await this.host.fromText(text);
    if ('error' in s) { this.host.flash(s.error, 8000); return; }
    const { notes = [], ...structure } = s;
    this.keep([{ ...structure, label: got.label.trim() || undefined }], '', notes);
  }

  private async findDrawn(): Promise<void> {
    const got = await this.host.selected();
    if (typeof got === 'string' || !got.length) { this.host.flash(typeof got === 'string' ? got : 'Select a structure in the drawing to search for.', 7000); return; }
    const q = got[0].smiles;
    const all = this.lib.now.compounds;
    // (a polymer is searched by its repeat unit and its end groups, each on its own, never by one unit with its ends: butane isn't in
    // CH3–[CH2CH2]n–CH3; and a polymer searched for finds those with the same unit)
    const unit = got[0].unit;
    let res: (boolean | null)[];
    try {
      res = unit ? all.map((c) => c.unit === unit) : await this.host.contains(q, all.map((c) => c.parts ?? c.smiles));
    } catch (e) {
      this.host.flash(`Could not search the library: ${e instanceof Error ? e.message : String(e)}`, 8000);
      return;
    }
    this.query = { smiles: q, ids: new Set(all.filter((_, i) => res[i]).map((c) => c.id)), unread: all.filter((_, i) => (res[i] ?? null) === null).length };
    this.fill();
  }

  private async importSdf(): Promise<void> {
    // (a file that can't be read or a structure the engine refuses is said, not left as a failed promise that nothing
    // waits for, with "Reading…" still showing)
    try {
      await this.readSdf();
    } catch (e) {
      this.host.flash(`Could not import the SD file: ${e instanceof Error ? e.message : String(e)}`, 8000);
    }
  }

  private async readSdf(): Promise<void> {
    const f = await this.host.pickSdf();
    if (!f) return;
    const { readSdRecords, truncatedNote } = await import('../io/sheet-files');
    const { records: recs, truncated } = readSdRecords(f.text);
    if (!recs.length) { this.host.flash(`No structures were found in ${f.name}.${truncated ? ` ${truncatedNote(truncated)}` : ''}`, truncated ? 9000 : undefined); return; }
    this.host.flash(`Reading ${recs.length} structure${recs.length === 1 ? '' : 's'}…`, 20000);
    const flatNotes: string[] = [], said: LeftOut = { stopped: '' };
    const made = await this.host.fromMolfiles(recs.map((r) => r.molblock), flatNotes, said);
    // (the first of these items that holds something: a blank one, <Name> with nothing under it, doesn't hide an <IUPAC Name> after it)
    const item = (r: (typeof recs)[number], ...keys: string[]) => r.data.find(([k, v]) => keys.includes(k.toLowerCase()) && v.trim())?.[1].trim() ?? '';
    const list: StructureIn[] = [];
    const given: SdDetails[] = [];
    recs.forEach((r, i) => {
      const s = made[i];
      if (!s) return;
      const { label, name } = sdLabelAndName(r.title, (...keys) => item(r, ...keys));
      list.push({ ...s, label: label || undefined, name: name || undefined });
      given.push({ cas: item(r, 'cas', 'cas number', 'cas no'), notes: item(r, 'notes', 'comment', 'comments'), synonyms: item(r, 'synonyms').split('\n').map((x) => x.trim()).filter(Boolean), tags: parseTags(item(r, 'tags')) });
    });
    // (one the engine stopped on may be a sound structure: said so, not counted among those that can't be read)
    // (one left out because only one unit of it is drawn is said by its own reason, as Add Selected says it)
    const missed = said.missed ?? 0, bad = made.filter((m) => !m).length - missed - (said.repeats ?? 0) - (said.long ?? 0);
    const notes = [
      ...(missed ? [missed === 1 ? `1 record of ${f.name} was skipped: ${said.stopped}` : `${missed} records of ${f.name} were skipped: ${missedThem(said.stopped)}`] : []),
      ...(said.repeats || said.long ? leftOutNotes({ stopped: '', long: said.long, repeats: said.repeats }) : []),
      ...(bad > 0 ? [`${bad} record${bad === 1 ? '' : 's'} of ${f.name} couldn't be read as structures and ${bad === 1 ? 'was' : 'were'} skipped.`] : []),
      ...flatNotes,
      ...(truncated ? [truncatedNote(truncated)] : []),
    ];
    // (what was added and what was skipped in one message, so neither replaces the other)
    const got = list.length ? this.keep(list, '', notes) : null;
    if (!got && notes.length) this.host.flash(notes.join(' '), 9000);
    // the CAS numbers, notes, other names and tags of those just added (by what was added, not by
    // what is selected: a search may hide some of them)
    // (each record's to the compound it became, by the isomer drawn too: cisplatin and transplatin have one SMILES)
    const became = new Map<string, LibCompound[]>(), isomer = keptIsomers();
    const ids = new Set(got ? [...got.added, ...got.known].map((c) => c.id) : []);
    // (in the library's order, as it looks for them itself: one drawn as neither isomer is the first)
    for (const c of this.lib.now.compounds) if (ids.has(c.id)) { const l = became.get(c.smiles); if (l) l.push(c); else became.set(c.smiles, [c]); }
    // (the same compound in two records: what each gives is kept, not only the last record's)
    const all = new Map<string, SdDetails[]>();
    list.forEach((s, i) => {
      const like = became.get(s.smiles) ?? [], c = like.length > 1 ? like[sameIsomer(like.map((x) => x.molfile), s.molfile, isomer)] : like[0];
      if (!c) return;
      const before = all.get(c.id);
      if (before) before.push(given[i]); else all.set(c.id, [given[i]]);
    });
    const extra = new Map([...all].map(([id, x]) => [id, mergeAllDetails(x)]));
    const now = Date.now();
    // (the library as it was when nothing is filled in, so an import that adds nothing new is no change: nothing saved, nothing marked modified)
    this.lib.change((l) => {
      let changed = false;
      const compounds = l.compounds.map((c) => {
        const x = extra.get(c.id);
        if (!x) return c;
        const filled = fillDetails(c, x, now);
        if (filled !== c) changed = true;
        return filled;
      });
      return changed ? { ...l, compounds } : l;
    });
  }

  private async exportSdf(): Promise<void> {
    const list = this.picked().length ? this.picked() : this.shown();
    if (!list.length) { this.host.flash('There are no compounds to export.'); return; }
    // (a file that can't be written is said, not left as a failed promise that nothing waits for)
    try {
      await this.host.saveSdf('Compound Library.sdf', list.map(compoundSdf).join(''), compoundSdfNotes(list));
    } catch (e) {
      this.host.flash(`Could not save the SD file: ${e instanceof Error ? e.message : String(e)}`, 8000);
    }
  }

  private insert(): void {
    const c = this.current();
    if (!c) { this.host.flash('Select a compound first.'); return; }
    const msg = this.host.insert(c);
    if (msg) { this.host.flash(msg, 6000); return; }
    this.d?.close();
  }

  private async remove(): Promise<void> {
    const list = this.picked();
    if (!list.length) { this.host.flash('Select a compound first.'); return; }
    const ok = await ask(list.length === 1 ? 'Delete Compound' : 'Delete Compounds', [], { ok: 'Delete', note: `Delete ${list.length === 1 ? compoundTitle(list[0]) : `${list.length} compounds`} from your library? The files ${list.length === 1 ? 'it is' : 'they are'} in are not changed. This can't be undone.` });
    if (!ok) return;
    const ids = new Set(list.map((c) => c.id));
    const now = Date.now();
    this.lib.change((l) => ({ ...l, compounds: l.compounds.filter((c) => !ids.has(c.id)), deleted: { ...l.deleted, ...Object.fromEntries([...ids].map((id) => [id, now])) } }));
    this.selected.clear();
    this.fill();
  }

  private checking = false;
  /** What Check Library repaired since the app was opened, for Undo Repair. */
  private repaired: Repaired[] | null = null;
  private undoRepairBtn: HTMLButtonElement | null = null;

  /** Said in the window, which the app's message line is behind. */
  private say(text: string): void {
    if (this.d) sayInWindow(this.d, text, 8000); else this.host.flash(text, 8000);
  }

  /** Reads the library as it is in its place now, as another computer may have changed it. False (and said why) when it can't be read: a change made then could replace one made there. */
  private async reread(): Promise<boolean> {
    await this.lib.reload();
    if (!this.lib.unreadWhy) return true;
    this.say(`${this.lib.unreadWhy.replace(/\.$/, '')}. Nothing was changed.`);
    return false;
  }

  /** Check Library: lists the entries that older versions may have saved as another compound, and repairs those left checked. */
  async check(): Promise<void> {
    if (this.checking || !this.host.check) return;
    this.checking = true;
    let busy: ImportProgress | null = null, timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!(await this.reread())) return;
      const before = new Map(this.lib.now.compounds.map((c) => [c.id, c]));
      if (!before.size) { this.say('There are no compounds to check.'); return; }
      const { importProgress } = await import('./si-import-dialog');
      let at = '';
      timer = setTimeout(() => { busy = importProgress('Check Library'); if (at) busy.say(at); }, 400);
      const got = await this.host.check([...before.values()], (done, total) => { busy?.say(at = `Checking the library: ${done} of ${total}…`); return !busy?.cancelled; });
      clearTimeout(timer);
      (busy as ImportProgress | null)?.close();
      if (!got) return;
      if (typeof got === 'string') { this.say(got); return; }
      const named = (id: string) => compoundTitle(before.get(id)!);
      const some = (all: string[]) => `${all.slice(0, 4).join(', ')}${all.length > 4 ? ` and ${all.length - 4} more` : ''}`;
      const left = [
        ...(got.unsure.length ? [`${some(got.unsure.map((u) => `${named(u.id)} (${fileOf(u.file)})`))} may be one of several structures: select the right one in the file and add it.`] : []),
        ...(got.damaged.length ? [`The saved structure of ${some(got.damaged.map(named))} couldn't be read.`] : []),
        ...(got.unanswered?.length ? [`The chemistry engine gave no answer for ${some(got.unanswered.map(named))}, so not everything about ${got.unanswered.length === 1 ? 'it' : 'them'} was checked: run Check Library again, after restarting Chemweave if it says so twice.`] : []),
        ...(got.unread.length ? [`${got.unread.length} file${got.unread.length === 1 ? '' : 's'} couldn't be read (moved, on another computer, an SI Project, or in a browser), so what was lost can't be seen there.`] : []),
      ];
      if (!got.problems.length) { await ask('Check Library', [], { ok: 'Close', noCancel: true, note: ['No compounds to repair were found.', ...left].join(' ') }); return; }
      const listed = new Set(got.problems.map((p) => p.id));
      // (the ids of each structure once repaired, those not listed first)
      const alike = new Map<string, string[]>();
      const same = (smiles: string, id: string) => { const had = alike.get(smiles); if (had) had.push(id); else alike.set(smiles, [id]); };
      for (const x of before.values()) if (!listed.has(x.id)) same(x.smiles, x.id);
      for (const x of got.problems) same(x.now.smiles, x.id);
      const v = await ask('Check Library', got.problems.map((p) => {
        const c = before.get(p.id)!;
        const twins = alike.get(p.now.smiles)!.filter((id) => id !== p.id);
        return {
          name: p.id, type: 'checkbox' as const, value: String(!p.doubt), label: `${compoundTitle(c)}: ${problemText(c, p)}${p.doubt ? ' (may be right)' : ''}`,
          help: [p.doubt ? `Not checked: ${p.doubt}.` : '', p.file ? `Drawn in ${fileOf(p.file)}.` : '', `Now: ${c.smiles}. Repaired: ${p.now.smiles}.`, twins.length ? `Then the same compound as ${some(twins.map(named))}: both stay, to edit or delete as you like.` : ''].filter(Boolean).join(' '),
        };
      }), {
        ok: 'Repair', className: 'library-check', ...(left.length ? { points: left } : {}),
        note: 'Older versions saved these compounds without part of their structure. The ones checked are saved again as they were drawn, and keep their number, names, notes and tags. Undo Repair in the Compound Library takes it back until the app is closed.',
      });
      if (!v) return;
      const chosen = new Set(got.problems.filter((p) => v[p.id] === 'true').map((p) => p.id));
      if (!chosen.size || !(await this.reread())) return;
      let done: Repaired[] = [];
      this.lib.change((l) => { const r = repairCompounds(l, got.problems, chosen, before); done = r.done; return r.lib; });
      if (!done.length) { this.say('Nothing was repaired: the library changed meanwhile.'); return; }
      this.repaired = withRepairs(this.repaired ?? [], done);
      const ids = done.map((x) => x.now.id);
      this.selected = new Set(ids);
      this.anchor = ids[0];
      this.reveal(ids);
      this.fill();
      if (this.undoRepairBtn) this.undoRepairBtn.hidden = false;
      this.say(`Repaired ${done.length} compound${done.length === 1 ? '' : 's'}${done.length < chosen.size ? `; ${chosen.size - done.length} changed meanwhile and left alone` : ''}.`);
    } catch (e) {
      this.say(`Could not check the library: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      clearTimeout(timer);
      (busy as ImportProgress | null)?.close();
      this.checking = false;
    }
  }

  /** Undo Repair: the entries Check Library repaired, as they were. */
  private async undoRepair(): Promise<void> {
    if (this.checking || !this.repaired) return;
    this.checking = true;
    try { if (!(await this.reread())) return; } finally { this.checking = false; }
    const done = this.repaired;
    let left = 0;
    this.lib.change((l) => { const back = undoRepair(l, done); left = back.left; return back.lib; });
    this.repaired = null;
    if (this.undoRepairBtn) this.undoRepairBtn.hidden = true;
    this.fill();
    this.say(!left ? 'The repair was undone.' : left === done.length ? 'The repair can\'t be undone: the compounds changed since.' : `The repair was undone, but for ${left} compound${left === 1 ? '' : 's'} changed since.`);
  }

  /** Edit one compound: its number, names, CAS number, tags and notes; and the files it is in, to open one. */
  private async edit(): Promise<void> {
    const c = this.current();
    if (!c) { this.host.flash('Select a compound first.'); return; }
    const got = await new Promise<Partial<LibCompound> | null>((resolve) => {
      const d = el('dialog', { className: 'ref-edit compound-edit' });
      let finished = false;
      const done = (v: Partial<LibCompound> | null) => { if (finished) return; finished = true; if (d.open) d.close(); d.remove(); resolve(v); };
      d.addEventListener('close', () => done(null));
      d.addEventListener('keydown', (e) => e.stopPropagation());
      const form = el('form');
      const src = this.picture(c);
      form.append(el('h2', { textContent: 'Edit Compound' }));
      if (src) form.append(el('p', {}, el('img', { src, alt: c.smiles, className: 'compound-pic large' })));
      form.append(el('p', { className: 'muted small' }, c.unit ? `Polymer, repeat unit ${c.unit}` : el('span', { innerHTML: formulaHtml(c.formula) }), `${c.mw ? `, ${c.mw.toFixed(2)} g/mol` : ''} · ${c.smiles}`));
      const row = (label: string, input: HTMLElement) => form.append(el('label', { className: 'ask-row ref-row' }, el('span', { textContent: label }), input));
      const text = (label: string, value: string, placeholder = '') => { const i = el('input', { type: 'text', value, placeholder }); row(label, i); return i; };
      const label = text('Number', c.label, '12a, S3');
      label.setAttribute('autofocus', '');
      const name = text('Name', c.name, 'common or systematic');
      const syn = el('textarea', { rows: 2, value: c.synonyms.join('\n'), placeholder: 'one per line: abbreviations, trade names' });
      row('Other names', syn);
      const cas = text('CAS number', c.cas, '64-17-5');
      const tags = text('Tags', formatTags(c.tags), 'separated by commas');
      const notes = el('textarea', { rows: 4, value: c.notes, placeholder: 'notebook page, where it is kept, how it was made…' });
      row('Notes', notes);
      form.append(withInfo(el('h3', { textContent: c.files.length ? 'Appears in' : 'Appears in no file yet' }), 'Files are noted as they are saved or opened with this structure in them.'));
      const files = el('ul', { className: 'compound-files' });
      for (const f of c.files) {
        const open = button('Open', `Open ${f.path}`, () => { done(null); void this.host.openFile(f.path, c); });
        open.dataset.ownNames = '';
        const name = el('span', { textContent: `${fileOf(f.path)}${f.label ? ` (as ${f.label})` : ''}`, title: `${f.path}\nseen ${new Date(f.seen).toLocaleString()}` });
        name.dataset.ownNames = '';
        files.append(el('li', {}, name, open));
      }
      form.append(files);
      // the NMR spectra saved with it
      let spectra: LibSpectrum[] = c.spectra ?? [];
      if (spectra.length) {
        form.append(withInfo(el('h3', { textContent: 'NMR spectra' }), 'Saved with Save to Library in the NMR section of the Analysis panel. Check Data offers the measured ones again when this compound is analyzed.'));
        const list = el('ul', { className: 'compound-files compound-spectra' });
        for (const sp of spectra) {
          const li = el('li', {},
            el('span', { textContent: `${sp.kind === 'measured' ? 'Measured' : `Predicted${sp.quality ? ` (${sp.quality})` : ''}`}, ${new Date(sp.saved).toLocaleDateString()}: ${sp.text.length > 90 ? `${sp.text.slice(0, 90)}…` : sp.text}`, title: sp.text }),
            button('Copy', 'Copy the report', () => void navigator.clipboard.writeText(sp.text).then(() => this.host.flash('Copied the report.'), () => this.host.flash('Couldn\'t copy: the system blocked clipboard access.'))),
            button('Remove', 'Remove it from the library (applied when you click Save)', () => { spectra = spectra.filter((x) => x !== sp); li.remove(); }));
          list.append(li);
        }
        form.append(list);
      }
      form.append(el('p', { className: 'ask-buttons' }, button('Cancel', '', () => done(null)), el('button', { type: 'submit', className: 'primary', textContent: 'Save' })));
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        done({ label: label.value.trim(), name: name.value.trim(), synonyms: syn.value.split('\n').map((x) => x.trim()).filter(Boolean), cas: cas.value.trim(), tags: parseTags(tags.value), notes: notes.value, ...(c.spectra ? { spectra } : {}) });
      });
      d.append(form);
      document.body.append(d);
      d.showModal();
      label.focus();
    });
    if (!got) return;
    const now = Date.now();
    this.lib.change((l) => ({ ...l, compounds: l.compounds.map((x) => (x.id === c.id ? { ...x, ...got, modified: now } : x)) }));
  }
}
