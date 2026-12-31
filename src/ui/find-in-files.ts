// File > Find Structure in Files (desktop app): search a folder of ChemDraw drawings (CDXML,
// CDX), Word documents, PowerPoint presentations and Excel workbooks for a structure drawn or
// typed (a name or SMILES): the same structure, or any structure containing it. Each find says
// the file and where in it (slide 3, figure 2, Sheet1!B4) and the number under it; Open opens
// the file there with the structure selected. Files that haven't changed since the last search
// aren't read again (the index, see file-index.ts).

import { emptyIndex, failedList, searchFiles, type FileIndex, type Hit, type SearchDeps, type SearchMode } from '../library/file-index';
import { addCloseX } from './window-x';
import { SEARCHED_EXTENSIONS, spotText } from '../library/structures';
import { queryNotes } from '../io/chem-formats';
import { withInfo } from './info-tip';
import { splitPath, trimEndSep } from '../io/path-name';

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

export interface ListedFile { path: string; size: number; modified: number }
/** The files of a folder; `complete` is false when some were left out, and `leftOut` says why, each cause once (src-tauri/src/folders.rs Walk). */
export interface Listing { files: ListedFile[]; complete: boolean; leftOut?: string[] }

export interface FindInFilesHost {
  flash(msg: string, ms?: number): void;
  pickFolder(start: string): Promise<string | null>;
  listFolder(path: string, extensions: string[], sub: boolean): Promise<Listing>;
  /** The structure selected in the drawing showing, as SMILES (`isomer`: its leftOutStereo); a string says why there is none. */
  selected(): Promise<{ smiles: string; label?: string; unit?: string; isomer?: string } | string>;
  /** RDKit's SMILES for a name or SMILES typed. */
  toSmiles(text: string): Promise<string | { error: string }>;
  /** How files are read and searched. */
  deps: Pick<SearchDeps, 'read' | 'found' | 'smiles' | 'polymer' | 'contains' | 'since'>;
  index: { read(): Promise<FileIndex>; write(ix: FileIndex): Promise<void> };
  /** Open a file found, at the structure. */
  open(h: Hit): Promise<void>;
  /** The folder last searched (kept on this computer). */
  lastFolder: { get(): string; set(path: string): void };
}

const fileOf = (p: string) => splitPath(p).name;

/** What is said for each cause a listing gives for files left out (src-tauri/src/folders.rs: its limits are MAX_FILES, MAX_SEEN and MAX_DEPTH). */
const LEFT_OUT: Record<string, string> = {
  files: 'Only the first 20,000 files were searched: choose a smaller folder.',
  entries: 'The folder holds too many files and folders to search whole: choose a smaller folder.',
  depth: 'Folders nested more than 12 deep were not searched.',
  device: 'Files and folders with a name Windows keeps for a device (such as NUL or AUX) were not searched.',
  link: 'Links to files and folders elsewhere were not followed, so what they point to was not searched.',
  unreadable: 'Some files or folders could not be opened, so they were not searched.',
};
/** What to say after a search of a folder's files that `listed` holds, when some were left out ('' when none were). */
export function partialNote(listed: Pick<Listing, 'complete' | 'leftOut'>): string {
  if (listed.complete) return '';
  const why = Object.keys(LEFT_OUT).filter((k) => listed.leftOut?.includes(k)).map((k) => LEFT_OUT[k]);
  return ` (${why.join(' ') || 'Some files were left out.'})`;
}

/** How many of the structures found are listed at first, and with each Show More. */
const ROWS_MORE = 1000;

export class FindInFilesWindow {
  private d: HTMLDialogElement | null = null;
  private folder!: HTMLInputElement;
  private sub!: HTMLInputElement;
  private query!: HTMLInputElement;
  private mode!: HTMLSelectElement;
  private status!: HTMLElement;
  private body!: HTMLTableSectionElement;
  private go!: HTMLButtonElement;
  private hits: Hit[] = [];
  private picked = -1;
  private running = false;
  private stop = false;
  /** The SMILES searched for, when it came from a drawing (else what is typed is read). */
  private drawn: { smiles: string; text: string; unit?: string; isomer?: string } | null = null;
  /** The name put in front of the structure in the box ("Compound 4" of "Compound 4: c1ccccc1"), kept while the box is edited. */
  private label: string | null = null;

  constructor(private host: FindInFilesHost) {}

  /** Show the window; `smiles` (a compound from the library, say) starts in the box. */
  async open(start?: { smiles: string; label?: string; unit?: string; isomer?: string }): Promise<void> {
    if (!this.d) this.build();
    if (start) this.setQuery(start.smiles, start.label, start.unit, start.isomer);
    else if (!this.query.value) {
      const sel = await this.host.selected();
      if (typeof sel !== 'string') this.setQuery(sel.smiles, sel.label, sel.unit, sel.isomer);
    }
    if (!this.d!.open) this.d!.showModal();
    (this.folder.value ? this.query : this.folder).focus();
  }

  private setQuery(smiles: string, label?: string, unit?: string, isomer?: string): void {
    const text = label ? `${label}: ${smiles}` : smiles;
    this.drawn = { smiles, text, ...(unit ? { unit } : {}), ...(isomer ? { isomer } : {}) };
    this.label = label ?? null;
    this.query.value = text;
  }

  private build(): void {
    const d = (this.d = el('dialog', { className: 'refs-dialog find-files' }));
    d.setAttribute('aria-label', 'Find Structure in Files');
    d.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); void this.search(); }
    });
    this.folder = el('input', { type: 'text', value: this.host.lastFolder.get(), placeholder: 'a folder: C:\\Users\\me\\OneDrive\\Group\\Projects' });
    this.folder.spellcheck = false;
    this.folder.setAttribute('aria-label', 'Folder');
    this.sub = el('input', { type: 'checkbox', checked: true });
    this.query = el('input', { type: 'text', placeholder: 'Name or SMILES, or select a structure and click Use Selected' });
    this.query.spellcheck = false;
    this.query.setAttribute('aria-label', 'Structure');
    this.query.addEventListener('input', () => { this.drawn = null; });
    this.mode = el('select');
    this.mode.add(new Option('Any structure containing it', 'contains'));
    this.mode.add(new Option('Only the same structure', 'exact'));
    this.mode.setAttribute('aria-label', 'Find');
    this.status = el('p', { className: 'muted', role: 'status' });
    this.body = el('tbody');
    const table = el('table', { className: 'refs-table find-table' }, el('thead', {}, el('tr', {}, ...['File', 'Where', 'Number', 'Found', 'Folder'].map((h) => el('th', { textContent: h })))), this.body);
    // (a double-click is told by the click's count)
    this.body.addEventListener('click', (e) => {
      const tr = (e.target as HTMLElement).closest('tr');
      if (tr && 'more' in tr.dataset) { this.most += ROWS_MORE; this.fill(); this.body.querySelector<HTMLElement>('tr[data-more] button')?.focus(); return; }
      if (!tr?.dataset.n) return;
      this.picked = Number(tr.dataset.n);
      if (e.detail === 2) { void this.openPicked(); return; }
      for (const x of this.body.querySelectorAll('tr.picked')) x.classList.remove('picked');
      tr.classList.add('picked');
    });
    this.go = button('Search', 'Search the folder (Enter)', () => void (this.running ? (this.stop = true) : this.search()), true);
    d.append(
      el('div', { className: 'refs-head' }, withInfo(el('h2', { textContent: 'Find Structure in Files' }), `Searches a folder for a structure in ChemDraw drawings (CDXML, CDX), Word, PowerPoint and Excel files, and other chemistry files (MOL, SDF, RXN, MRV, KET, CML). Unchanged files aren't read again, so repeat searches are fast.`)),
      el('div', { className: 'ask-row refs-style' }, el('label', { textContent: 'Folder' }), this.folder,
        button('Choose…', 'Choose the folder to search', () => void this.choose())),
      el('label', { className: 'ref-own' }, this.sub, el('span', { textContent: 'And the folders inside it' })),
      el('div', { className: 'ask-row refs-style' }, el('label', { textContent: 'Structure' }), this.query,
        button('Use Selected', 'Search for the structure selected in the drawing', () => void this.useSelected())),
      el('div', { className: 'ask-row refs-style' }, el('label', { textContent: 'Find' }), this.mode),
      this.status,
      el('div', { className: 'refs-table-wrap' }, table),
      el('div', { className: 'refs-buttons' },
        el('span', {}, this.go),
        el('span', {}, button('Open', 'Open the file selected at the structure found (or double-click it)', () => void this.openPicked()))),
    );
    d.addEventListener('close', () => { this.stop = true; });
    addCloseX(d, d.querySelector<HTMLElement>('.refs-head')!);
    document.body.append(d);
    this.fill();
  }

  private async choose(): Promise<void> {
    const p = await this.host.pickFolder(this.folder.value);
    if (p) { this.folder.value = p; this.query.focus(); }
  }

  private async useSelected(): Promise<void> {
    const sel = await this.host.selected();
    if (typeof sel === 'string') { this.host.flash(sel, 6000); return; }
    this.setQuery(sel.smiles, sel.label, sel.unit, sel.isomer);
  }

  /** The row for a structure found. */
  private rowFor(h: Hit, i: number): HTMLTableRowElement {
    const folder = trimEndSep(splitPath(h.path).folder);
    const tr = el('tr', {},
      el('td', { textContent: fileOf(h.path) }),
      el('td', { textContent: spotText(h.structure.spot) }),
      el('td', { textContent: h.structure.label ?? '' }),
      el('td', { textContent: h.exact ? 'the same' : 'containing it' }),
      el('td', { className: 'muted', textContent: folder }));
    tr.dataset.n = String(i);
    tr.dataset.ownNames = '';
    tr.title = `${h.path}\n${h.structure.smiles ?? ''}`;
    if (i === this.picked) tr.classList.add('picked');
    return tr;
  }

  /** How many of the hits have a row in the list now, and how many may (a folder can hold a hundred thousand: the last row shows more). */
  private rowsShown = 0;
  private most = ROWS_MORE;
  private moreRow(): HTMLTableRowElement[] {
    const left = this.hits.length - this.most;
    if (left <= 0) return [];
    const tr = el('tr', {}, el('td', { colSpan: 5 }, button(`Show More (${left.toLocaleString('en-US')} left)`, 'Show more of the structures found', () => {})));
    tr.dataset.more = '';
    return [tr];
  }

  /** Make the whole list again (the selection changed, or the search began or ended). */
  private fill(): void {
    const rows = this.hits.slice(0, this.most).map((h, i) => this.rowFor(h, i));
    if (!rows.length) rows.push(el('tr', {}, el('td', { colSpan: 5, className: 'muted', textContent: this.running ? 'Searching…' : 'Nothing found yet.' })));
    this.body.replaceChildren(...rows, ...this.moreRow());
    this.rowsShown = Math.min(this.most, this.hits.length);
  }

  /** While searching: add rows for the hits found since the last paint, leaving the rows already there. */
  private addRows(): void {
    const more = this.body.querySelector('tr[data-more]');
    if (this.rowsShown === Math.min(this.most, this.hits.length)) { if (this.hits.length > this.most) { more?.remove(); this.body.append(...this.moreRow()); } return; }
    more?.remove();
    if (this.rowsShown === 0) this.body.replaceChildren(); // ("Searching…")
    this.body.append(...this.hits.slice(this.rowsShown, this.most).map((h, k) => this.rowFor(h, this.rowsShown + k)), ...this.moreRow());
    this.rowsShown = Math.min(this.most, this.hits.length);
  }

  private async openPicked(): Promise<void> {
    const h = this.hits[this.picked];
    if (!h) { this.host.flash('Click a file found first.'); return; }
    this.d?.close();
    await this.host.open(h);
  }

  async search(): Promise<void> {
    if (this.running) return;
    const folder = this.folder.value.trim();
    if (!folder) { this.host.flash('Choose a folder to search first.'); return; }
    // running from here, so a second Enter or click while a typed name is being looked up does not start a second search
    this.running = true;
    this.stop = false;
    this.go.textContent = 'Stop';
    try {
      await this.run(folder);
    } finally {
      this.running = false;
      this.go.textContent = 'Search';
      this.fill();
    }
  }

  private async run(folder: string): Promise<void> {
    let smiles = this.drawn?.text === this.query.value ? this.drawn.smiles : '';
    // (a polymer's repeat unit, by which files are searched for it)
    const { unit, isomer } = (smiles && this.drawn) || { unit: undefined, isomer: undefined };
    if (!smiles) {
      if (!this.query.value.trim()) { this.host.flash('Type a name or SMILES, or select a structure and click Use Selected.', 6000); return; }
      const was = this.status.textContent;
      this.status.textContent = 'Reading the structure…';
      // (the name put in front is taken off, whatever its length or spaces; a name that was edited
      // too, "Compound 5 (crude): …", up to the last ": " when what follows it is a structure;
      // else a short one typed)
      const typed = this.query.value.trim();
      // (with the space setQuery writes: a SMILES typed over it that starts like the name, c1:ccccc1, keeps its start)
      const named = this.label ? `${this.label}: ` : '';
      const cut = named && !typed.startsWith(named) ? typed.lastIndexOf(': ') : -1;
      const tail = cut > 0 ? await this.host.toSmiles(typed.slice(cut + 2).trim()) : null;
      // (the name with only the space after it taken out: "Compound 5:CCO" loses the name, as a name
      // with a space can't start a SMILES; "c1:ccccc1" is read whole, as it can; nothing after the name
      // is nothing typed)
      const bare = this.label ? `${this.label}:` : '';
      const rest = bare && typed.startsWith(bare) && !typed.startsWith(named) ? typed.slice(bare.length).trim() : null;
      const text = named && typed.startsWith(named) ? typed.slice(named.length).trim()
        : rest !== null ? (!rest ? '' : /\s/.test(this.label!) ? rest : typed)
        : typed.replace(/^[^:\s]{1,12}:\s+/, '');
      const got = typeof tail === 'string' ? tail : await this.host.toSmiles(text);
      if (typeof got !== 'string') { this.host.flash(got.error, 8000); this.status.textContent = was; return; }
      if (this.stop) { this.status.textContent = 'Stopped.'; return; }
      smiles = got;
    }
    const mode = this.mode.value as SearchMode;
    this.hits = [];
    this.most = ROWS_MORE;
    this.picked = -1;
    this.status.textContent = 'Listing the files…';
    this.fill();
    try {
      const listed = await this.host.listFolder(folder, SEARCHED_EXTENSIONS, this.sub.checked);
      this.host.lastFolder.set(folder);
      if (!listed.files.length) { this.status.textContent = `No ChemDraw, Word, PowerPoint or Excel files are in that folder.${partialNote(listed)}`; return; }
      // (an index that is there but couldn't be read just now isn't written over with this search's files alone)
      let unread = false;
      const ix = await this.host.index.read().catch(() => { unread = true; return emptyIndex(); });
      const t0 = Date.now();
      let lastPaint = 0;
      const r = await searchFiles(listed.files, smiles, mode, ix, {
        ...this.host.deps,
        stopped: () => this.stop,
        progress: (done, total, path) => {
          if (Date.now() - lastPaint < 120 && done < total) return;
          lastPaint = Date.now();
          this.status.textContent = `Searching ${done} of ${total}: ${fileOf(path)}`;
          this.addRows();
        },
        hit: (h) => { this.hits.push(h); },
      }, unit, isomer);
      if (r.read && !unread) await this.host.index.write(ix).catch(() => {});
      const files = new Set(r.hits.map((h) => h.path)).size;
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      const narrowed = r.query ? queryNotes(r.query).map((n) => ` ${n.charAt(0).toUpperCase()}${n.slice(1)}.`).join('') : '';
      this.status.textContent = `${r.stopped ? 'Stopped. ' : ''}Found ${r.hits.length ? `${r.hits.length} structure${r.hits.length === 1 ? '' : 's'} in ${files} file${files === 1 ? '' : 's'}` : 'nothing'} (${listed.files.length} file${listed.files.length === 1 ? '' : 's'} searched, ${r.read} read, in ${secs} s).`
        + (r.failed.length ? ` ${r.failed.length} couldn't be read: ${failedList(r.failed, fileOf)}.` : '')
        + partialNote(listed)
        + narrowed;
      // (a hit clicked while the search ran stays the one Open opens)
      if (r.hits.length && this.picked < 0) this.picked = 0;
    } catch (e) {
      this.status.textContent = e instanceof Error ? e.message : String(e);
    }
  }
}
