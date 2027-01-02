// An Attachment section's page in the SI Project tab: a whole PDF or picture printed as a section
// of its own (a crystal report, a page of HPLC traces). Its file (a copy kept in the section's
// folder; the one it replaces goes to the Trash), the heading printed over it ('' = none) and the
// caption under it, as SI Assistant keeps them in section.json ("file", "heading", "caption"). The
// preview shows the pages as they print: a PDF's pages fill the text width, a picture prints at
// its own size, shrunk to fit.

import { markField, refusalsOf, type SaveTyped } from './si-typed';
import { dropFailureMessage, dropFailureReason, markFilesTaken } from './window-drop';
import { ChangedOutsideError, isSectionAttachment, SiProjectError, type SiProject, type SiSection } from '../si/project';
import { fileFingerprint, type PdfPageReader } from '../render/pdf-page';
import { sniffPicture } from '../io/picture-parts';
import { addInfo } from './info-tip';
import { asPrinted } from '../render/images';

/**
 * The pages of the PDFs shown last (picture URLs by page, drawn when first scrolled to), so
 * going back to an Attachment section doesn't draw its pages again. Two files at most; the
 * URLs of one dropped are revoked.
 */
const drawnPdfs = new Map<string, (string | undefined)[]>();
/** Which of them (from 0) lack a picture that could not be decoded. */
const lacking = new WeakMap<(string | undefined)[], Set<number>>();
function drawnPages(key: string, count: number): (string | undefined)[] {
  let got = drawnPdfs.get(key);
  if (got) { drawnPdfs.delete(key); drawnPdfs.set(key, got); return got; }
  got = new Array<string | undefined>(count);
  drawnPdfs.set(key, got);
  while (drawnPdfs.size > 2) {
    const [old, urls] = drawnPdfs.entries().next().value!;
    for (const u of urls) if (u) URL.revokeObjectURL(u);
    drawnPdfs.delete(old);
  }
  return got;
}

/** The pages drawn of a file of a section are forgotten (it was replaced or removed). */
function forgetDrawn(prefix: string): void {
  for (const [k, urls] of [...drawnPdfs]) {
    if (!k.startsWith(prefix)) continue;
    for (const u of urls) if (u) URL.revokeObjectURL(u);
    drawnPdfs.delete(k);
  }
}

export interface SiAttachmentHost {
  project: SiProject;
  section: SiSection;
  flash(text: string, ms?: number): void;
  pickFiles(label: string, exts: string[]): Promise<{ name: string; bytes: Uint8Array }[]>;
  pdfPages(bytes: Uint8Array): Promise<{ src: string; w: number; h: number }[] | null>;
  /** A PDF opened to draw its pages one at a time (by default PDF.js, loaded when first needed). */
  openPdf?(bytes: Uint8Array): Promise<PdfPageReader | null>;
  /** A change to the project as one named step of Undo, after the project's changes on their way. */
  change?<T>(label: string, f: () => Promise<T>): Promise<T>;
  /** What is typed in the page's boxes, as its save starts: given back to the person when it can't be saved and its box is gone. */
  saveTyped?: SaveTyped;
  /** The page is drawn again (after a new file). */
  redraw(): void;
}

export const ATTACHMENT_EXTS = ['pdf', 'png', 'jpg', 'jpeg', 'svg', 'gif', 'bmp', 'tif', 'tiff'];
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', gif: 'image/gif', bmp: 'image/bmp' };
/** The kinds of picture a browser shows and the document takes. */
const SHOWN = new Set([...Object.values(MIME), 'image/webp']);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export class SiAttachmentPage {
  readonly el = el('div', 'si-card si-attach');
  private urls: string[] = [];
  private disposed = false;
  private reader: PdfPageReader | null = null;
  private observer: IntersectionObserver | null = null;
  /** Each heading and caption box's save of what it holds. */
  private flushers: (() => void)[] = [];
  private saving: Promise<void> = Promise.resolve();
  /** The heading and caption whose saves are on their way (the same text isn't asked for twice). */
  private asked = new Map<string, string>();

  /** What the heading and caption boxes held when drawn or last saved (null: a save failed): a box still holding it was not typed in, and another program's text may be in the section by now. */
  private held = new Map<string, string | null>();

  /** The boxes whose text was refused over another program's change. */
  private refused = new Set<string>();
  private why: unknown = null;

  constructor(private host: SiAttachmentHost) {
    void this.draw();
  }

  private get s(): SiSection { return this.host.section; }

  /** Attachment ▸ Choose File (or a file dropped or pasted on the page). */
  async choose(): Promise<void> {
    const [f] = await this.host.pickFiles('The file to print as this section (PDF or picture)', ATTACHMENT_EXTS);
    if (f) await this.use(f.name, f.bytes);
  }

  /**
   * `f` after this page's saves on their way (and before those that come after it): one save of
   * section.json at a time, each one step of Undo called `label`. `refused`: when it was never run.
   */
  private queued(label: string, f: () => Promise<void>, refused?: (e: unknown) => void): Promise<void> {
    const change = this.host.change;
    // (the project's queue is asked at once: waiting for this page's own saves first, a change asked for meanwhile would go before it)
    const run = change ? Promise.all([this.saving, change(label, f)]) : this.saving.then(f);
    this.saving = run.then(() => {}, (e: unknown) => { refused?.(e); this.host.flash(e instanceof SiProjectError ? e.message : `Could not save: ${e instanceof Error ? e.message : String(e)}`, 8000); });
    return this.saving;
  }

  /** Done when every save of this page so far has been written. */
  settled(): Promise<void> { return this.saving; }
  /** Whether the text of this box was refused over another program's change: the page drawn again shows that program's. */
  wasRefused(x: Element, text: string): boolean { return [...this.refused].some((key) => this.inputs.get(key) === x && this.held.get(key) === text); }
  private inputs = new Map<string, HTMLInputElement>();
  /** Whether a file of this name can be printed as the section (said when not). */
  private usable(name: string): boolean {
    if (ATTACHMENT_EXTS.includes((/\.([^.]+)$/.exec(name)?.[1] ?? '').toLowerCase())) return true;
    this.host.flash(`${name} is not a PDF or a picture, so it can't be printed as a section.`, 6000);
    return false;
  }

  /** Use a file: copied into the section's folder; the one it replaces goes to the Trash. */
  use(name: string, bytes: Uint8Array): Promise<void> { return this.queued('Choose File', () => this.useNow(name, bytes)); }
  private async useNow(name: string, bytes: Uint8Array): Promise<void> {
    if (!this.usable(name)) return;
    try {
      forgetDrawn(`${this.s.folder}/`);
      const kept = await this.host.project.attachSectionFile(this.s, name, bytes);
      this.host.flash(`${kept} is this section's file now (a copy is kept in the project folder).`);
    } catch (e) {
      this.host.flash(`The file could not be used: ${e instanceof Error ? e.message : String(e)}`, 8000);
    }
    this.host.redraw();
  }

  /** Attachment ▸ Remove File: the file goes to the Trash (Project ▸ Trash puts it back). */
  remove(): Promise<void> { return this.queued('Remove File', () => this.removeNow()); }
  private async removeNow(): Promise<void> {
    const p = this.host.project;
    const file = str(this.s.data.file);
    if (!file) return;
    // (the section is saved without the file first: a failed save leaves the file where it is, and a
    // failed move to the Trash puts the file's name back)
    this.s.data.file = null;
    forgetDrawn(`${this.s.folder}/`);
    try {
      await p.saveSection(this.s);
    } catch (e) {
      this.s.data.file = file;
      this.host.flash(`The file could not be removed: ${e instanceof Error ? e.message : String(e)}`, 8000);
      this.host.redraw();
      return;
    }
    try {
      // (a hand-edited or damaged section can name a folder or its own file: only the name goes)
      if (!isSectionAttachment(file)) { this.host.flash('The section names no file of its own now.'); this.host.redraw(); return; }
      await p.trashFiles([`${this.s.folder}/${file}`], 'file', file, { section_id: this.s.id, section_name: this.s.name });
      this.host.flash(`${file} went to the Trash.`);
    } catch (e) {
      this.s.data.file = file;
      await p.saveSection(this.s).catch(() => {});
      this.host.flash(`The file could not be removed: ${e instanceof Error ? e.message : String(e)}`, 8000);
    }
    this.host.redraw();
  }

  /**
   * Save the heading or caption (when it differs from what is saved). A save that fails leaves
   * the section as it was, so the box's text is still unsaved and is saved again at the next
   * Save or change.
   */
  private save(key: 'heading' | 'caption', value: string): Promise<void> {
    if (this.host.project.readOnly || this.disposed) return this.saving;
    if ((this.asked.get(key) ?? str(this.s.data[key])) === value) return this.saving;
    this.asked.set(key, value);
    this.held.set(key, value);
    const unsaved = (): void => { if (this.held.get(key) === value) this.held.set(key, null); };
    let why: unknown;
    const done = (): void => { if (this.asked.get(key) === value) this.asked.delete(key); };
    const write = refusalsOf(this.host.project).guard([`${this.s.id}/${key}`], () => this.host.project.saveSection(this.s), this.inputs.get(key));
    const saving = this.queued('Edit', async () => {
      done();
      // (asked for before the one ahead of it was refused)
      if (this.refused.has(key)) { why = this.why; return; }
      if (str(this.s.data[key]) === value) return;
      const had = key in this.s.data, before = this.s.data[key];
      this.s.data[key] = value;
      try {
        await write();
      } catch (e) {
        // (refused over another program's change: what is in memory may be that program's now)
        if (this.s.data[key] === value) { if (had) this.s.data[key] = before; else delete this.s.data[key]; }
        // (refused over another program's text: saved again only once it is typed in again)
        if (e instanceof ChangedOutsideError) { this.refused.add(key); this.why = e; } else unsaved();
        why = e;
        // (what a save of the project made now lacks)
        this.host.project.refusals++;
        this.host.flash(`Could not save: ${e instanceof Error ? e.message : String(e)}`, 6000);
      }
      // (never run, the project read again meanwhile: the same text can be asked for again)
    }, (e) => { done(); unsaved(); why = e; });
    const box = this.inputs.get(key);
    if (box) this.host.saveTyped?.({ field: `${this.s.id}/${key}`, box, text: value, name: key === 'heading' ? 'Heading' : 'Caption', saved: () => this.s.data[key] }, saving.then(() => why));
    return saving;
  }

  /** Save the heading and caption still being typed (Save, Undo, another page chosen); done when their saves are written. */
  commit(): Promise<void> {
    for (const f of this.flushers) f();
    return this.saving;
  }

  /** The page is gone: its pictures are let go, and a PDF's pages still to be drawn are not. */
  dispose(): void {
    this.disposed = true;
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls = [];
    this.observer?.disconnect();
    this.observer = null;
    this.reader?.close();
    this.reader = null;
  }

  /**
   * A PDF's pages, each drawn when it is first scrolled near (a long PDF is not drawn whole each
   * time the page shows); pages drawn before are shown again at once. Null when it can't be read.
   */
  private async pdfStage(stage: HTMLElement, bytes: Uint8Array, file: string): Promise<number | null> {
    const open = this.host.openPdf ?? ((b: Uint8Array) => import('../render/pdf-page').then((m) => m.openPdf(b)));
    const reader = await open(bytes).catch(() => null);
    if (this.disposed) { reader?.close(); return 0; }
    if (!reader || !reader.count) { reader?.close(); return null; }
    this.reader = reader;
    const first = await reader.size(1).catch(() => ({ w: 595, h: 842 }));
    if (this.disposed) return 0;
    // (the whole file is in the key: a picture changed in the middle of a PDF of the same length draws it again)
    const key = `${this.s.folder}/${file}\0${bytes.length}\0${fileFingerprint(bytes)}`;
    const drawn = drawnPages(key, reader.count);
    const imgs: HTMLImageElement[] = [];
    for (let i = 0; i < reader.count; i++) {
      const paper = el('div', 'si-attach-paper');
      const img = el('img');
      img.alt = `Page ${i + 1} of ${file}`;
      img.dataset.page = String(i);
      // (the size of the first page until it is drawn)
      img.style.aspectRatio = `${first.w} / ${first.h}`;
      paper.append(img);
      stage.append(paper);
      imgs.push(img);
    }
    // (a page not drawn, or drawn without a picture on it, says so under it, once)
    const note = (i: number, text: string): void => { const at = imgs[i].parentElement!; if (!at.querySelector('.si-note')) at.append(el('p', 'muted si-note', text)); };
    const show = (i: number): void => {
      imgs[i].src = drawn[i]!;
      imgs[i].style.aspectRatio = '';
      if (lacking.get(drawn)?.has(i)) note(i, `A picture on page ${i + 1} could not be read and is missing.`);
    };
    drawn.forEach((url, i) => { if (url && imgs[i]) show(i); });
    // one page drawn at a time, those scrolled near first
    const queue: number[] = [];
    let busy = false;
    const pump = async (): Promise<void> => {
      if (busy) return;
      busy = true;
      while (queue.length && !this.disposed && this.reader === reader) {
        const i = queue.shift()!;
        if (drawn[i]) { show(i); continue; }
        const blob = await reader.picture(i + 1);
        if (!blob && !this.disposed) note(i, `Page ${i + 1} could not be drawn.`);
        if (blob && reader.incomplete?.has(i + 1)) lacking.set(drawn, new Set(lacking.get(drawn)).add(i));
        if (!blob || this.disposed || drawnPdfs.get(key) !== drawn) continue;
        drawn[i] = URL.createObjectURL(blob);
        show(i);
      }
      busy = false;
    };
    const want = (i: number): void => { if (!drawn[i] && !queue.includes(i)) { queue.push(i); void pump(); } };
    if (typeof IntersectionObserver === 'undefined') imgs.forEach((_, i) => want(i));
    else {
      this.observer = new IntersectionObserver((seen) => { for (const e of seen) if (e.isIntersecting) want(Number((e.target as HTMLElement).dataset.page)); }, { rootMargin: '800px 0px' });
      for (const img of imgs) this.observer.observe(img);
    }
    return reader.count;
  }

  private async draw(): Promise<void> {
    const p = this.host.project;
    const file = str(this.s.data.file);
    const h = el('h3', 'si-sub', 'Attachment');
    addInfo(h, 'A whole PDF or image printed as its own section. PDF pages fill the text width; an image prints at its natural size, scaled down to fit the page. The heading prints above it (leave empty for none) and the caption below it. Attachment ▸ Choose File selects the file (a copy is stored in the project folder; any replaced file moves to Trash); you can also drop a file onto the preview.');
    const rows = el('div', 'si-attach-fields');
    const field = (key: 'heading' | 'caption', label: string, placeholder: string): void => {
      const lab = el('label', 'si-attach-row');
      const input = el('input');
      input.value = str(this.s.data[key]);
      input.placeholder = placeholder;
      input.readOnly = p.readOnly;
      input.addEventListener('change', () => void this.save(key, input.value));
      this.held.set(key, input.value);
      this.inputs.set(key, input);
      markField(input, `${this.s.id}/${key}`);
      input.addEventListener('input', () => { if (this.refused.delete(key)) this.held.set(key, null); });
      this.flushers.push(() => { if (this.held.get(key) !== input.value) void this.save(key, input.value); });
      lab.append(el('span', 'si-attach-name', label), input);
      rows.append(lab);
    };
    field('heading', 'Heading', 'None (e.g. HPLC traces)');
    field('caption', 'Caption', 'None');
    const fileRow = el('div', 'si-attach-file');
    fileRow.append(el('span', 'si-attach-name', 'File'), el('span', file ? '' : 'muted', file || 'No file yet: Attachment ▸ Choose File.'));
    const stage = el('div', 'si-attach-stage');
    stage.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); stage.classList.add('drop'); } });
    stage.addEventListener('dragleave', () => stage.classList.remove('drop'));
    stage.addEventListener('drop', (e) => {
      stage.classList.remove('drop');
      const f = e.dataTransfer?.files[0];
      if (!f) return;
      // (the window's own drop handler opens files or places pictures: not for a file dropped here, even when refused)
      e.preventDefault();
      markFilesTaken(e);
      if (p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
      // (one of another kind is refused before it is read into memory)
      if (!this.usable(f.name)) return;
      // (a file that can't be read, deleted meanwhile or a folder dropped on Linux, says so)
      void f.arrayBuffer().then((b) => this.use(f.name, new Uint8Array(b)), (err) => this.host.flash(dropFailureMessage([{ name: f.name, why: dropFailureReason(err) }])!, 8000));
    });
    this.el.replaceChildren(h, rows, fileRow, stage);
    if (!file) { stage.append(el('p', 'muted si-note', 'Drop a PDF or picture here, or choose one with Attachment ▸ Choose File.')); return; }
    const bytes = await p.readSectionFile(this.s, file).catch(() => null);
    if (this.disposed) return;
    if (!bytes) { stage.append(el('p', 'muted si-note', `${file} can’t be read just now (it may be open in another program, or not downloaded by OneDrive).`)); return; }
    const ext = (/\.([^.]+)$/.exec(file)?.[1] ?? '').toLowerCase();
    if (ext === 'pdf') {
      const count = await this.pdfStage(stage, bytes, file);
      if (count === null) stage.append(el('p', 'muted si-note', `${file} could not be shown.`));
      else if (count > 1) fileRow.append(el('span', 'muted', `· ${count} pages`));
      return;
    }
    let pages: { src: string }[] | null = null;
    // (its kind by what is in it, whatever its name)
    const own = sniffPicture(bytes), tiff = own === 'image/tiff', type = own && SHOWN.has(own) ? own : MIME[ext];
    if (type && !tiff) {
      const shown = await asPrinted(bytes, type), u = URL.createObjectURL(new Blob([shown.bytes as BlobPart], { type: shown.mime }));
      this.urls.push(u);
      pages = [{ src: u }];
    }
    if (!pages?.length) { stage.append(el('p', 'muted si-note', tiff ? 'TIFF pictures can’t be shown here or placed in the document. Save the picture as PNG and attach that.' : `${file} could not be shown.`)); return; }
    pages.forEach((pg, i) => {
      const paper = el('div', 'si-attach-paper');
      const img = el('img');
      img.src = pg.src;
      img.alt = `Page ${i + 1} of ${file}`;
      if (ext !== 'pdf') img.classList.add('natural');
      img.addEventListener('error', () => { if (!this.disposed) paper.replaceWith(el('p', 'muted si-note', `${file} could not be shown.`)); });
      paper.append(img);
      stage.append(paper);
    });
    if (pages.length > 1) fileRow.append(el('span', 'muted', `· ${pages.length} pages`));
  }
}
