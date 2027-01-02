// A compound's spectra page (under the Spectra section in the tree, SPEC §13k.12): its spectra
// listed (each page of a PDF on its own), the selected one drawn as it prints (its header line, the
// spectrum, auto-cropped when that is on, at the size of its place on the page, and the structure
// box on it), and that spectrum's own settings beside it. The box is dragged anywhere on the
// spectrum and resized by its corners; its parts move together, and Alt-drag moves the ID and
// caption on their own. Each setting shows whether it follows the Spectra section's (its name in
// plain type) or is the spectrum's own (in bold, with × to follow the section's again).
//
// Saved as SI Assistant saves them, on the spectrum's entry in compound.json: a dragged place
// always for its page ("pages"), the rest for the page or, for a PDF of several pages, every page
// of the file ("layout"), as the ribbon's Spectrum tab says. The order the files print in is kept
// in "spectra_order" (the ribbon's Move Up, Move Down and Automatic Order).

import { markField, refusalsOf, sameTyping, type SaveTyped } from './si-typed';
import { ChangedOutsideError, fieldKeys, valuesOf, type Json, type SiCompound, type SiProject, type SiSection } from '../si/project';
import { copyFloats } from '../si/pyjson';
import type { Contents } from '../model';
import {
  attachmentDir, captionText, clean, effective, headerParts, HEADER_PT, idSizeOf, POSITION_KEYS, SCALE_RANGE, sectionDefaults, shownSize, slotSize,
  spectrumItems, structureBoxAt, structureBoxSize, structureSize, BOX_PAD, DEFAULTS, autoPlace, boxSpot, cropInk, roomBeside, PLACE_GAP, type Crop, type InkMap, type SpectrumLayout,
} from '../si/spectra';
import { dataUrl, imageSize, pictureMime, shownDpi } from '../render/images';
import { leaveWords, structureFit, structurePicture } from '../si/compile-doc';
import { scriptText, spectrumRuns } from '../si/format';
import { nucleusLabel } from '../si/fields';
import { addInfo } from './info-tip';
import { textHeightOf, textWidthOf } from '../si/page-setup';
import { dragPress } from './drag-press';
import { pushAll } from '../io/min-max';

export interface SiSpectraHost {
  project: SiProject;
  compound: SiCompound;
  section: SiSection | null;
  flash(msg: string, ms?: number): void;
  /** The compound's ID as shown now ("2a"). */
  idOf(c: SiCompound): string;
  contentsOf(mol: string): Contents | null;
  /** A drawing's own size in points. */
  sizeOf(c: Contents): { w: number; h: number } | null;
  /** A structure as SVG markup, in the project's style. */
  pictureOf(mol: string): string | null;
  /** The pages of a PDF as pictures (null when it can't be read), the first `most` when given; `each` is given each as soon as it is drawn, with how many there are. */
  pdfPages(bytes: Uint8Array, most?: number, each?: (page: { src: string; w: number; h: number; failed?: boolean; of: number }) => void): Promise<{ src: string; w: number; h: number; failed?: boolean }[] | null>;
  /** The part of a picture that isn't blank margin (auto-crop). */
  contentBox(src: string): Promise<Crop | null>;
  /** Where a picture has ink (a structure box placed on blank space). */
  inkMap(src: string): Promise<InkMap | null>;
  /** Save a change (and say so when it can't be saved). */
  act(f: () => Promise<unknown>): Promise<void>;
  /** What is typed in the page's boxes, as its save starts: given back to the person when it can't be saved and its box is gone. */
  saveTyped?: SaveTyped;
  /** What can be done now changed (the Spectrum tab's buttons). */
  chosen(x: SiSpectraPage): void;
  /** Open the Spectra section's page. */
  openSection(): void;
  /** Open the compound's data page. */
  openData(): void;
}

interface Entry { key: string; item: Json; file: string; page: number; pages: number; src: string | null; aspect: number; crop: Crop | null; problem?: string; /** where the spectrum has ink: null while it's read, false when it can't be */ ink?: InkMap | null | false }

const PT_PX = 1.1;            // the preview: pixels to a point at 100 %
/** The spectrum last shown for each compound (its page opens on it again). */
const lastShown = new Map<string, string>();
type Pages = { src: string; w: number; h: number; failed?: boolean }[];
/**
 * Pages of spectrum files drawn lately, for each project open (forgotten with it), by the file's
 * path and its bytes' length and fingerprint: a file replaced under the same name (a corrected
 * spectrum added after the old one went to the Trash, or one SI Assistant wrote) is drawn again.
 * A file that couldn't be read isn't kept, so it is read again next time. At most PAGES_KEPT files.
 */
const pagesRead = new WeakMap<SiProject, Map<string, { key: string; pages: Pages }>>();
const PAGES_KEPT = 40;
/** Keep a file's pages (the most lately used last; the longest unused go). */
function keepPages(p: SiProject, path: string, pages: { key: string; pages: Pages }): void {
  let kept = pagesRead.get(p);
  if (!kept) pagesRead.set(p, (kept = new Map()));
  kept.delete(path);
  kept.set(path, pages);
  while (kept.size > PAGES_KEPT) kept.delete(kept.keys().next().value!);
}

/** A quick fingerprint of a file's bytes (FNV-1a) with its length. */
function bytesKey(b: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 0x01000193); }
  return `${b.length}:${(h >>> 0).toString(16)}`;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const same = (a: unknown, b: unknown): boolean => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-9 : a === b);

/** The settings that can be a spectrum's own, with how they are shown. */
type Kind = 'tick' | 'choice' | 'num' | 'color';
const SETTINGS: { key: keyof SpectrumLayout; label: string; kind: Kind; group: string; options?: [string, string][]; k?: number; min?: number; max?: number; step?: number; unit?: string; tip: string; when?: keyof SpectrumLayout; /** Its name on its × ("Reset Frame Width"), where the label alone doesn’t say which setting it is. */ reset?: string }[] = [
  { key: 'per_page', label: 'Per page', kind: 'choice', group: 'Page', options: [['1', '1'], ['2', '2'], ['4', '4']], tip: 'Spectra on its page (a spectrum that needs another number starts a new page).' },
  { key: 'orientation', label: 'Orientation', kind: 'choice', group: 'Page', options: [['portrait', 'Portrait'], ['landscape', 'Landscape']], tip: 'Its page portrait or landscape.' },
  { key: 'header_line', label: 'Header line', kind: 'tick', group: 'Page', tip: 'The line above the spectrum.' },
  { key: 'auto_crop', label: 'Auto-crop', kind: 'tick', group: 'Page', tip: 'Trim the white margins around the spectrum and scale it to fit.' },
  { key: 'spectrum_frame', label: 'Frame', kind: 'tick', group: 'Page', tip: 'Draw a frame around the spectrum.' },
  { key: 'spectrum_frame_width', label: 'Width', reset: 'Frame Width', kind: 'num', group: 'Page', k: 1, min: 0.1, max: 5, step: 0.1, unit: 'pt', tip: 'The frame’s line width in points.', when: 'spectrum_frame' },
  { key: 'spectrum_frame_color', label: 'Color', reset: 'Frame Color', kind: 'color', group: 'Page', tip: 'The frame’s color.', when: 'spectrum_frame' },
  { key: 'struct_box', label: 'Show', reset: 'Structure and ID', kind: 'tick', group: 'Structure and ID', tip: 'The compound’s structure and ID on a box over the spectrum.' },
  { key: 'struct_place', label: 'Place', kind: 'choice', group: 'Structure and ID', options: [['on', 'On the spectrum'], ['auto', 'On blank space'], ['above', 'Above the spectrum'], ['beside', 'Beside the spectrum']], tip: 'On the spectrum: in the selected corner. On blank space: over an empty region as close to that corner as possible (above the spectrum if none fits). Above or beside: outside the spectrum, scaling the spectrum to make room. Manual: placed by dragging on this page; choose another option to reset.' },
  { key: 'corner', label: 'Corner', kind: 'choice', group: 'Structure and ID', options: [['top-left', 'Top left'], ['top-right', 'Top right'], ['bottom-left', 'Bottom left'], ['bottom-right', 'Bottom right']], tip: 'The corner for the box unless dragged to a custom position.' },
  { key: 'struct_scale', label: 'Structure', reset: 'Structure Size', kind: 'num', group: 'Structure and ID', k: 100, min: 25, max: 400, unit: '%', tip: '100 % is the structure’s own size, no larger than 1.5 × 1.1 in; the box’s corners resize it too.' },
  { key: 'auto_shrink', label: 'Shrink to fit', kind: 'tick', group: 'Structure and ID', tip: 'On blank space only: when the structure doesn’t fit any blank space at its size, make it smaller step by step, down to the size beside.' },
  { key: 'auto_min_scale', label: 'Down to', reset: 'Smallest Size', kind: 'num', group: 'Structure and ID', k: 100, min: 25, max: 400, unit: '%', tip: 'On blank space only: the smallest the structure is made to fit.' },
  { key: 'id_size', label: 'ID size', kind: 'num', group: 'Structure and ID', k: 1, min: 0, max: 24, unit: 'pt', tip: 'The ID’s size in points; 0 is the text size.' },
  { key: 'id_bold', label: 'Bold ID', kind: 'tick', group: 'Structure and ID', tip: 'The ID in bold.' },
  { key: 'caption', label: 'Caption', kind: 'tick', group: 'Structure and ID', tip: 'A caption under the structure, such as “¹H NMR (CDCl₃, 500 MHz)”.' },
  { key: 'caption_size', label: 'Caption size', kind: 'num', group: 'Structure and ID', k: 1, min: 5, max: 18, step: 0.5, unit: 'pt', tip: 'The caption’s size in points.', when: 'caption' },
  { key: 'struct_bg', label: 'Background', reset: 'Box Background', kind: 'color', group: 'Structure and ID', tip: 'The box’s background, so the structure reads over the spectrum.' },
  { key: 'struct_frame', label: 'Box frame', kind: 'tick', group: 'Structure and ID', tip: 'Draw a frame around the box.' },
  { key: 'struct_frame_width', label: 'Width', reset: 'Box Frame Width', kind: 'num', group: 'Structure and ID', k: 1, min: 0.1, max: 5, step: 0.1, unit: 'pt', tip: 'The box frame’s line width in points.', when: 'struct_frame' },
  { key: 'struct_frame_color', label: 'Color', reset: 'Box Frame Color', kind: 'color', group: 'Structure and ID', tip: 'The box frame’s color.', when: 'struct_frame' },
];

export class SiSpectraPage {
  readonly el = el('div', 'si-card si-spectra-page');
  private entries: Entry[] = [];
  private index = 0;
  /** Spectra still being read (more join the list as they are). */
  private loading = true;
  /** Reading them stopped with an error. */
  private broke = false;
  /** A spectrum was picked from the list on this page, or the person is using the one shown: it stays the one shown. */
  private chosen = false;
  /** File (true) or page (false) settings, for a PDF of several pages. */
  private wholeFile = false;
  private list = el('div', 'si-spectra-list');
  /** The spectrum each of the list's buttons shows. */
  private listed = new WeakMap<Element, Entry>();
  private stage = el('div', 'si-spectra-stage');
  private settings = el('div', 'si-spectra-settings');
  /** The compound's structure as the box shows it: its drawing's SVG, or its picture's data URL (a picture-only compound). */
  private structure: { svg?: string; src?: string; own: { w: number; h: number } | null } | null = null;

  constructor(private host: SiSpectraHost) {
    const c = host.compound;
    const h = el('h2', 'si-title');
    h.append(el('b', 'si-cid', host.idOf(c)), document.createTextNode(' Spectra'));
    addInfo(h, 'Preview of this compound’s spectra as they print in the Spectra section. Select a spectrum on the left; drag the structure box anywhere on the spectrum and resize it by its corners (Alt-drag moves the ID and caption independently). Settings below override the Spectra section defaults; bold settings are overridden for this spectrum (click × to inherit again). Use the Spectrum ribbon tab to reorder spectra and switch between this page and the whole file.');
    // (back to the compound's data page: its fields, peak reports and spectra files)
    const data = el('button', 'si-chip si-chip-btn si-spectra-data', 'Go To Data Page');
    data.type = 'button';
    data.title = 'Open this compound’s data page: its fields, peak reports and spectra files';
    data.addEventListener('click', () => host.openData());
    h.append(data);
    const body = el('div', 'si-spectra-body');
    const right = el('div', 'si-spectra-right');
    right.append(this.stage, this.settings);
    body.append(this.list, right);
    this.el.append(h, body);
    this.list.append(el('p', 'muted si-note', 'Reading the spectra…'));
    // (from the first press, key or scroll on the spectrum or its settings, one read later doesn't take its place)
    for (const kind of ['pointerdown', 'keydown', 'wheel', 'input']) right.addEventListener(kind, () => { if (this.current) this.chosen = true; }, { capture: true, passive: true });
    void this.load();
    void leaveWords(this.p).then((w) => { this.words = w; if (w.size) this.renderStage(); }, () => {});
  }

  private get p(): SiProject { return this.host.project; }
  /** The project's own words, printed as written (its dictionary), once read. */
  private words: ReadonlySet<string> = new Set();
  /** A header line or caption with its superscripts, subscripts and italics, as Compile prints it. */
  private printed(parts: string[], made: boolean): Node[] {
    return spectrumRuns(parts, made, this.p.settings.format_text !== false, { words: this.words }).map((r) => {
      const t = document.createTextNode(r.text);
      const tag = r.valign === 'super' ? 'sup' : r.valign === 'sub' ? 'sub' : r.italic ? 'i' : null;
      if (!tag) return t;
      const x = el(tag);
      x.append(t);
      return x;
    });
  }
  private get defaults(): SpectrumLayout { return sectionDefaults(this.host.section, this.p.settings); }
  get current(): Entry | null { return this.entries[this.index] ?? null; }
  private get several(): boolean { return (this.current?.pages ?? 1) > 1; }
  get scope(): 'page' | 'file' { return this.several && this.wholeFile ? 'file' : 'page'; }

  /** What the ribbon needs: the file's place in the order, and the scope. */
  get state(): { up: boolean; down: boolean; manual: boolean; several: boolean; scope: 'page' | 'file'; own: boolean; moved: boolean } {
    const files = this.files();
    const at = this.fileIndex();
    const own = Object.keys(this.own()).length > 0;
    const page = this.pageOwn();
    return { up: !this.loading && at > 0, down: !this.loading && at >= 0 && at < files.length - 1, manual: Array.isArray(this.host.compound.data.spectra_order), several: this.several, scope: this.scope, own, moved: POSITION_KEYS.some((k) => k in page) };
  }

  // ------------------------------------------------------------------ reading

  private async load(): Promise<void> {
    try {
      await this.readAll();
    } catch (e) {
      // (what was read stays; the page doesn't go on saying that more is coming)
      this.broke = true;
      this.host.flash(`Not all of the spectra could be read: ${e instanceof Error ? e.message : String(e)}`, 8000);
    } finally {
      this.loading = false;
      // (the settings being changed meanwhile are left as they are)
      if (this.entries.length) { this.renderList(); this.host.chosen(this); } else this.render();
    }
  }

  private async readAll(): Promise<void> {
    const c = this.host.compound;
    const last = lastShown.get(c.id);
    const nameOf = (e: Entry) => `${e.key}/${e.file}/${e.page}`;
    // (each file's pages are shown as soon as they are drawn, the first at once: a compound with one long PDF
    // or several is not a blank page until the last page is there)
    const show = (more: Entry[]): void => {
      const cur = this.current;
      const first = !this.entries.length;
      pushAll(this.entries, more);
      this.inOrder();
      // (the one shown last time comes to the front when its file is read, unless another was picked meanwhile)
      const was = this.chosen ? -1 : this.entries.findIndex((e) => nameOf(e) === last);
      this.index = Math.max(0, was >= 0 ? was : cur && (this.chosen || last !== undefined) ? this.entries.indexOf(cur) : 0);
      if (first || this.current !== cur) this.render(); else this.renderList();
    };
    await this.loadStructure();
    for (const [key, item] of spectrumItems(c)) {
      const file = String(item.file ?? '');
      if (!file) continue;
      const path = `${c.folder}/${attachmentDir(c, key)}/${file}`;
      let kept = pagesRead.get(this.p);
      if (!kept) pagesRead.set(this.p, (kept = new Map()));
      const bytes = await this.p.folder.readBytes(path).catch(() => null);
      const bkey = bytes ? bytesKey(bytes) : '';
      let pages: Pages | null = null;
      // (a page that could not be drawn keeps its place and number, and says so)
      const entryOf = (pg: Pages[number], page: number, of: number): Entry => ({ key, item, file, page, pages: of, src: pg.failed ? null : pg.src, aspect: pg.h / pg.w, crop: null, ...(pg.failed ? { problem: `Page ${page} of this PDF could not be drawn; Compile prints a box in its place.` } : {}) });
      const drawn: Entry[] = [];
      const hit = kept.get(path);
      if (bytes && hit?.key === bkey) {
        pages = hit.pages;
        kept.delete(path);
        kept.set(path, hit);   // (the most lately used last)
      } else if (bytes) {
        if (/\.pdf$/i.test(file)) pages = await this.host.pdfPages(bytes, undefined, (pg) => { const e = entryOf(pg, drawn.length + 1, pg.of); drawn.push(e); show([e]); }).catch(() => null);
        else {
          const mime = pictureMime(file, bytes);
          const px = mime ? imageSize(bytes, mime) : null;
          // (its proportions as it prints: its resolution across and down can differ, as Compile reads it)
          const dpi = (mime && shownDpi(bytes, mime)) || { x: 1, y: 1 };
          pages = mime && px && px.w > 0 ? [{ src: dataUrl(bytes, mime), w: px.w / dpi.x, h: px.h / dpi.y }] : null;
        }
        kept.delete(path);
        // (pages that could not be drawn are tried again next time, not kept)
        if (pages && !pages.some((pg) => pg.failed)) {
          keepPages(this.p, path, { key: bkey, pages });
        }
      }
      // (a file given up on part of the way: its message in place of the pages shown so far)
      if (drawn.length && drawn.length !== pages?.length) { this.entries = this.entries.filter((e) => !drawn.includes(e)); drawn.length = 0; }
      if (!pages?.length) { show([{ key, item, file, page: 1, pages: 1, src: null, aspect: 1.3, crop: null, problem: pages === null ? 'This file is missing or can’t be read as a picture or PDF.' : 'This PDF has no pages.' }]); continue; }
      if (!drawn.length) show(pages.map((pg, i) => entryOf(pg, i + 1, pages!.length)));
    }
  }

  /** The compound's structure, as the box on each spectrum shows it. */
  private async loadStructure(): Promise<void> {
    const c = this.host.compound;
    const mol = this.p.hasStructure(c) ? await this.p.readStructure(c).catch(() => '') : '';
    const contents = mol ? this.host.contentsOf(mol) : null;
    const svg = mol ? this.host.pictureOf(mol) : null;
    this.structure = svg ? { svg, own: contents ? this.host.sizeOf(contents) : null } : null;
    // (a compound with only a picture for its structure: that picture, at the size Compile prints it; a PDF's first page)
    const st = valuesOf(c).structure;
    const file = svg || !st || typeof st !== 'object' ? '' : String((st as Json).image_override ?? '');
    if (file) {
      const path = `${c.folder}/${file}`;
      const bytes = await this.p.folder.readBytes(path).catch(() => null);
      const pdf = bytes && /\.pdf$/i.test(file) ? await this.structurePage(path, bytes) : null;
      const pic = pdf ? (pdf.failed ? null : { src: pdf.src, ...structureFit(pdf) }) : bytes ? structurePicture(file, bytes) : null;
      if (pic) this.structure = { src: pic.src, own: { w: pic.w, h: pic.h } };
    }
  }

  /** The first page of a structure kept as a PDF, drawn once for its bytes (pagesRead). */
  private async structurePage(path: string, bytes: Uint8Array): Promise<Pages[number] | null> {
    const key = bytesKey(bytes);
    path += '#1';   // (its first page only: never taken for the whole file's pages, should a spectrum name it too)
    const hit = pagesRead.get(this.p)?.get(path);
    if (hit?.key === key) return hit.pages[0];
    const page = (await this.host.pdfPages(bytes, 1).catch(() => null))?.[0] ?? null;
    if (page && !page.failed) keepPages(this.p, path, { key, pages: [page] });
    return page;
  }

  // ------------------------------------------------------------------ the spectrum's settings

  private pageOwn(e = this.current): Json {
    if (!e) return {};
    const pages = e.item.pages;
    return isObj(pages) ? clean(pages[String(e.page)], true) as Json : {};
  }
  private fileOwn(e = this.current): Json { return e ? clean(e.item.layout, false, true) as Json : {}; }
  /** This scope's own settings. */
  own(): Json { return this.ownOf(this.scope); }
  private ownOf(scope: 'file' | 'page', e = this.current): Json { return scope === 'file' ? this.fileOwn(e) : this.pageOwn(e); }
  /** What this scope would have without its own: the section's, and the file's when changing a page. */
  private inherited(scope = this.scope, e = this.current): SpectrumLayout { return scope === 'file' ? this.defaults : { ...this.defaults, ...(this.fileOwn(e) as Partial<SpectrumLayout>) }; }
  /** The structure box was dragged to a place of its own on this page (Place shows Manual). */
  private dragged(e = this.current): boolean { const eff = this.effective(e); return eff.struct_box && eff.x !== undefined && eff.y !== undefined; }
  private effective(e = this.current): SpectrumLayout { return e ? effective(this.defaults, e.item, String(e.page)) : this.defaults; }

  /**
   * Change something the compound keeps (`of`: the object it is in, a spectrum's entry or the compound's
   * own data) and save it, in its turn after the saves on their way. One that can't be saved is taken
   * back: it would show as saved, and go in with the next change of something else. `key`: the field a spectrum's entry is in.
   */
  private save(asked: Json, change: (of: Json) => void, key?: string): Promise<void> {
    const from = this.typedIn, text = from?.value ?? '', c = this.host.compound;
    // (never run: the project read again meanwhile)
    let why: unknown = 'not saved';
    const files = (): [string, Json][] => fieldKeys(c).flatMap((k) => { const l = valuesOf(c)[k]; return (Array.isArray(l) ? l : []).filter(isObj).map((i): [string, Json] => [k, i]); });
    // (the entry itself can have been replaced by another program's before this was asked for)
    const field = key ?? files().find(([, i]) => i === asked)?.[0];
    const guarded = refusalsOf(this.p).guard([c.id], async () => {
      // (another program's change that came in meanwhile puts its own entry in this one's place)
      const now = files(), of = !field || now.some(([, i]) => i === asked) ? asked : now.find(([k, i]) => k === field && i.file === asked.file)?.[1];
      if (!of) throw new Error('This spectrum is no longer in the project.');
      const was = { ...of };
      copyFloats(of, was);
      change(of);
      try { await this.p.saveCompound(c); } catch (err) {
        // (what another program changed too has the file's values already)
        if (!(err instanceof ChangedOutsideError)) {
          for (const k of Object.keys(of)) if (!Object.hasOwn(was, k)) delete of[k];
          Object.assign(of, was);
          copyFloats(was, of);
        }
        throw err;
      }
    }, from ?? undefined);
    const save = this.host.act(async () => { try { await guarded(); why = undefined; } catch (e) { why = e; throw e; } });
    if (from) this.host.saveTyped?.({ field: this.fieldOf(from), box: from, text, name: from.closest('label')?.querySelector('.si-plabel')?.textContent ?? '' }, save.then(() => why));
    return save;
  }
  /** Change a scope's own settings on the spectrum's entry (left with none, they are taken off), and save the compound. `everyPage`: a dragged place goes from every page too. */
  private async write(change: (own: Json, item: Json) => void, scope = this.scope, everyPage = false): Promise<void> {
    const e = this.current;
    if (!e) return;
    this.chosen = true;
    await this.save(e.item, (item) => {
      if (everyPage) this.dropDragged(item);
      const own = { ...this.ownOf(scope, { ...e, item }) };
      change(own, item);
      if (scope === 'file') {
        if (Object.keys(own).length) item.layout = own; else delete item.layout;
      } else {
        const pages: Json = isObj(item.pages) ? { ...item.pages } : {};
        if (Object.keys(own).length) pages[String(e.page)] = own; else delete pages[String(e.page)];
        if (Object.keys(pages).length) item.pages = pages; else delete item.pages;
      }
    }, e.key);
    this.render();
  }

  /** A setting changed: the scope's own when it differs from what it would follow. */
  private async set(key: keyof SpectrumLayout, value: unknown): Promise<void> {
    const scope = this.scope, e = this.current;
    await this.write((own) => {
      if (same((this.inherited(scope, e) as unknown as Json)[key], value)) delete own[key]; else own[key] = value;
      // (a place chosen takes the box from where it was dragged: on this page, or on every page of the file)
      if (key === 'struct_place') for (const k of ['x', 'y']) delete own[k];
    }, scope, key === 'struct_place' && scope === 'file');
  }

  /** Take the dragged place off every page of a spectrum's file (part of a write). */
  private dropDragged(item: Json): void {
    if (!isObj(item.pages)) return;
    const pages: Json = {};
    for (const [n, v] of Object.entries(item.pages)) {
      if (!isObj(v)) { pages[n] = v; continue; }
      const rest = { ...v };
      delete rest.x; delete rest.y;
      if (Object.keys(rest).length) pages[n] = rest;
    }
    if (Object.keys(pages).length) item.pages = pages; else delete item.pages;
  }

  /** Follow the section (and the file) again: one setting, or every one of this scope (with a dragged place). */
  async reset(key?: string): Promise<void> {
    await this.write((own) => {
      if (key) delete own[key];
      else for (const k of Object.keys(own)) if (!(POSITION_KEYS as readonly string[]).includes(k)) delete own[k];
    });
  }

  /** Take the dragged place off (this page, or every page of the file), the box going where its Place puts it. */
  private async undrag(): Promise<void> {
    await this.write((own) => { delete own.x; delete own.y; }, this.scope, this.scope === 'file');
  }

  /** Put the box back in its corner and the ID and caption under the structure. */
  async resetPlace(): Promise<void> {
    await this.write((page) => { for (const k of POSITION_KEYS) delete page[k]; }, 'page');
  }

  // ------------------------------------------------------------------ order

  private files(): [string, string][] {
    const seen = new Set<string>();
    const out: [string, string][] = [];
    for (const e of this.entries) { const k = `${e.key}\u0000${e.file}`; if (!seen.has(k)) { seen.add(k); out.push([e.key, e.file]); } }
    return out;
  }
  private fileIndex(): number { const e = this.current; return e ? this.files().findIndex(([k, f]) => k === e.key && f === e.file) : -1; }

  /** Moves are made one after another: a second one goes on from the order the first left. */
  private moves: Promise<void> = Promise.resolve();
  move(step: number): Promise<void> {
    // (the spectrum chosen now, whichever is when its turn comes)
    const e = this.current;
    return (this.moves = this.moves.then(() => this.moveNow(step, e), () => this.moveNow(step, e)));
  }

  private async moveNow(step: number, e: Entry | null | undefined): Promise<void> {
    // (an order kept now would leave out the files still being read; a page drawn anew since, after a move that failed, has another order)
    if (this.loading || !this.el.isConnected) return;
    const files = this.files();
    const at = e ? files.findIndex(([k, f]) => k === e.key && f === e.file) : -1;
    const to = at + step;
    if (at < 0 || to < 0 || to >= files.length) return;
    [files[at], files[to]] = [files[to], files[at]];
    this.remember();
    const data = this.host.compound.data;
    await this.save(data, () => { data.spectra_order = files.map(([k, f]) => [k, f]); });
    this.reorder();
  }

  async automaticOrder(): Promise<void> {
    this.remember();
    const data = this.host.compound.data;
    await this.save(data, () => { delete data.spectra_order; });
    this.reorder();
  }

  /**
   * The list in the order the compound's spectra now print in: only the order changed, so the files
   * are not read (and fingerprinted) again; the one shown stays the one shown.
   */
  private reorder(): void {
    const cur = this.current;
    this.inOrder();
    this.index = Math.max(0, cur ? this.entries.indexOf(cur) : 0);
    this.render();
  }

  private inOrder(): void {
    const order = spectrumItems(this.host.compound).map(([, i]) => i);
    const rank = (e: Entry): number => { const r = order.indexOf(e.item); return r < 0 ? order.length : r; };
    this.entries = this.entries.map((e, n) => ({ e, n })).sort((a, b) => rank(a.e) - rank(b.e) || a.n - b.n).map((x) => x.e);
  }

  setScope(file: boolean): void {
    // (what is being typed is saved for the scope it was typed in: the keyboard changes this without leaving the box)
    this.commit(true);
    this.wholeFile = file;
    this.render();
  }

  /** The ribbon's Spectrum tab. */
  async command(cmd: string): Promise<void> {
    if (this.p.readOnly && cmd !== 'section') { this.host.flash('This SI project is open read-only.'); return; }
    if (this.current) this.chosen = true;
    switch (cmd) {
      case 'up': await this.move(-1); return;
      case 'down': await this.move(1); return;
      case 'auto': await this.automaticOrder(); return;
      case 'scope-page': this.setScope(false); return;
      case 'scope-file': this.setScope(true); return;
      case 'reset': await this.reset(); return;
      case 'reset-place': await this.resetPlace(); return;
      case 'section': this.host.openSection(); return;
    }
  }

  private remember(): void { const e = this.current; if (e) lastShown.set(this.host.compound.id, `${e.key}/${e.file}/${e.page}`); }

  // ------------------------------------------------------------------ drawing

  private render(): void {
    this.renderList();
    this.renderStage();
    this.renderSettings();
    this.host.chosen(this);
  }

  private renderList(): void {
    // (made again as more spectra are read: the one with the keyboard's focus keeps it)
    const focused = this.listed.get(document.activeElement as Element);
    const keys = this.list.contains(document.activeElement);
    this.list.replaceChildren();
    if (!this.entries.length && this.loading) { this.list.append(el('p', 'muted si-note', 'Reading the spectra…')); return; }
    if (!this.entries.length) { this.list.append(el('p', 'muted si-note', this.broke ? 'The spectra could not be read.' : 'No spectra yet: add them in the compound’s Spectra field.')); return; }
    this.entries.forEach((e, i) => {
      const b = el('button', 'si-spectra-item');
      b.type = 'button';
      const type = e.item.type ? nucleusLabel(String(e.item.type)) : e.file;
      b.append(el('span', 'si-spectra-type', type), el('span', 'si-spectra-file', e.pages > 1 ? `${e.file} · page ${e.page}` : e.file));
      const has = Object.keys(this.pageOwn(e)).length + Object.keys(this.fileOwn(e)).length > 0;
      if (has) { const m = el('span', 'si-spectra-own', '•'); m.title = 'Has settings of its own'; b.append(m); }
      b.classList.toggle('on', i === this.index);
      b.setAttribute('aria-pressed', String(i === this.index));
      // (what is being typed is saved for the spectrum it was typed for: on a Mac a button takes no focus, so the box isn't left before)
      b.addEventListener('click', () => { this.commit(true); this.index = i; this.chosen = true; this.remember(); this.render(); });
      this.list.append(b);
      this.listed.set(b, e);
      if (e === focused) b.focus({ preventScroll: true });
    });
    if (this.loading) this.list.append(el('p', 'muted si-note', 'Reading more spectra…'));
    // (the keys stay in the list: on the spectrum they were on, or the one chosen when that one is gone)
    if (keys && !this.list.contains(document.activeElement)) this.list.querySelector<HTMLElement>('.on')?.focus({ preventScroll: true });
  }

  /**
   * The spectrum's place on the page (points), the spectrum in it, and the box on it or beside it,
   * as the compiled SI sets them out (SI Assistant's issue #1: on, on blank space, above, beside).
   * `eff` is the settings with an automatic place worked out.
   */
  private geometry(e: Entry, eff0: SpectrumLayout) {
    const landscape = eff0.orientation === 'landscape';
    // the page less its margins (Project Settings ▸ Page), as the compiled SI sets the spectra out;
    // upright, less room for the section's heading
    const settings = this.p.settings;
    const body = landscape ? { w: textWidthOf(settings, true), h: textHeightOf(settings, true) } : { w: textWidthOf(settings), h: textHeightOf(settings) - 40 };
    const slot = slotSize(body.w, body.h, eff0.per_page, landscape);
    const headH = eff0.header_line ? HEADER_PT * 1.25 + 2 * 3.6 + 3 : 0;
    const crop = eff0.auto_crop ? e.crop : null;
    const id = this.host.idOf(this.host.compound);
    const idSize = idSizeOf(eff0);
    const caption = eff0.caption ? captionText(this.host.compound, e.item) : '';
    const boxAt = (sc: number) => structureBoxSize(structureSize(this.structure?.own ?? null, sc), id, idSize, caption, eff0.caption_size);
    const room = { w: slot.w, h: Math.max(10, slot.h - headH) };
    let eff = eff0;
    let spot = eff0.struct_box ? boxSpot(eff0) : 'on';
    if (eff0.struct_box && eff0.struct_place === 'auto' && (eff0.x === undefined || eff0.y === undefined)) {
      // (where the spectrum has ink: read once, then drawn again)
      if (e.ink === undefined && e.src) {
        e.ink = null;
        void this.host.inkMap(e.src).catch(() => null).then((m) => { e.ink = m ?? false; if (this.current === e) this.renderStage(); });
      }
      const got = e.ink ? autoPlace(cropInk(e.ink, crop), shownSize(room, e.aspect, crop), boxAt, eff0.struct_scale, eff0.corner, eff0.auto_shrink, eff0.auto_min_scale) : null;
      if (got) eff = { ...eff0, x: got.x, y: got.y, struct_scale: got.scale };
      // (fits no blank space, or the spectrum couldn't be read: above it, as Compile puts it)
      else if (e.ink !== null && e.ink !== undefined) spot = 'above';
    }
    const size = structureSize(this.structure?.own ?? null, eff.struct_scale);
    const box = eff.struct_box ? boxAt(eff.struct_scale) : { w: 0, h: 0 };
    const shown = shownSize(roomBeside(room, spot, box), e.aspect, crop);
    const groupW = spot === 'beside' ? shown.w + PLACE_GAP + box.w : shown.w;
    const spec = { x: (slot.w - groupW) / 2, y: headH + (spot === 'above' ? box.h + PLACE_GAP : 0), w: shown.w, h: shown.h };
    const at = spot === 'above' ? { x: (slot.w - box.w) / 2, y: headH } : spot === 'beside' ? { x: spec.x + shown.w + PLACE_GAP, y: spec.y } : structureBoxAt(eff, spec, box);
    // (where the spectrum is once the box is on it: a box dragged from above lands where it is dropped)
    const shownOn = shownSize(room, e.aspect, crop);
    const specOn = spot === 'on' ? spec : { x: (slot.w - shownOn.w) / 2, y: headH, w: shownOn.w, h: shownOn.h };
    return { slot, headH, spec, specOn, size, id, idSize, caption, box: { ...box, ...at }, crop, eff, spot };
  }

  private renderStage(): void {
    const e = this.current;
    this.stage.replaceChildren();
    if (!e) return;
    if (e.problem) { this.stage.append(el('p', 'muted si-note', e.problem)); return; }
    const eff = this.effective(e);
    // auto-crop: find the spectrum's margins once
    if (eff.auto_crop && e.src && e.crop === null) {
      void this.host.contentBox(e.src).then((c) => { if (c) { e.crop = c; if (this.current === e) this.renderStage(); } }).catch(() => {});
    }
    const g = this.geometry(e, eff);
    // (as large as fits the stage's width too: a landscape page is wider than the stage in a narrow window)
    const pad = this.stage.isConnected ? parseFloat(getComputedStyle(this.stage).paddingLeft) + parseFloat(getComputedStyle(this.stage).paddingRight) : 0;
    const room = this.stage.clientWidth - (pad || 0);
    const k = Math.min(PT_PX, 520 / g.slot.h, room > 0 ? room / g.slot.w : Infinity);
    const paper = el('div', 'si-spectra-paper');
    paper.style.width = `${g.slot.w * k}px`;
    paper.style.height = `${g.slot.h * k}px`;
    if (eff.header_line) {
      const head = el('div', 'si-spectra-head');
      head.append(...this.printed(headerParts(this.host.compound, e.item, g.id, e.page), !String(e.item.title ?? '').trim()));
      head.style.fontSize = `${HEADER_PT * k}px`;
      paper.append(head);
    }
    // the spectrum (the part shown when cropped)
    const view = el('div', 'si-spectra-view');
    Object.assign(view.style, { left: `${g.spec.x * k}px`, top: `${g.spec.y * k}px`, width: `${g.spec.w * k}px`, height: `${g.spec.h * k}px` });
    if (eff.spectrum_frame) view.style.outline = `${Math.max(1, eff.spectrum_frame_width * k)}px solid ${eff.spectrum_frame_color}`;
    const img = el('img');
    img.src = e.src!;
    img.alt = '';
    img.draggable = false;
    const [l, t, r, b] = g.crop ?? [0, 0, 1, 1];
    /** The spectrum drawn at `sp` (its place with the box above it, or on it while that box is dragged there). */
    const showAt = (sp: { x: number; y: number; w: number; h: number }): void => {
      Object.assign(view.style, { left: `${sp.x * k}px`, top: `${sp.y * k}px`, width: `${sp.w * k}px`, height: `${sp.h * k}px` });
      const iw = (sp.w * k) / (r - l), ih = (sp.h * k) / (b - t);
      Object.assign(img.style, { width: `${iw}px`, height: `${ih}px`, left: `${-l * iw}px`, top: `${-t * ih}px` });
    };
    showAt(g.spec);
    view.append(img);
    paper.append(view);
    if (eff.struct_box) paper.append(this.boxEl(g.eff, g, k, () => showAt(g.specOn)));
    this.stage.append(paper);
  }

  /** The structure box, dragged and resized here. */
  private boxEl(eff: SpectrumLayout, g: ReturnType<SiSpectraPage['geometry']>, k: number, onSpectrum: () => void): HTMLElement {
    const box = el('div', 'si-spectra-box');
    const place = (bx: number, by: number, w: number, h: number) => Object.assign(box.style, { left: `${bx * k}px`, top: `${by * k}px`, width: `${w * k}px`, height: `${h * k}px` });
    place(g.box.x, g.box.y, g.box.w, g.box.h);
    box.style.background = eff.struct_bg;
    if (eff.struct_frame) box.style.outline = `${Math.max(1, eff.struct_frame_width * k)}px solid ${eff.struct_frame_color}`;
    // (whatever its Place, a box can be dragged: one above or beside the spectrum goes onto it, and Place shows Manual)
    box.title = 'Drag to move the structure, ID, and caption together (sets Place to Manual); Alt-drag the ID to move it independently; drag a corner to resize';
    const pic = el('div', 'si-spectra-struct');
    Object.assign(pic.style, { left: `${(g.box.w - g.size.w) / 2 * k}px`, top: `${BOX_PAD * k}px`, width: `${g.size.w * k}px`, height: `${g.size.h * k}px` });
    if (this.structure?.src) { const img = document.createElement('img'); Object.assign(img, { src: this.structure.src, alt: `Structure ${g.id}` }); Object.assign(img.style, { width: '100%', height: '100%' }); pic.append(img); }
    else if (this.structure?.svg) pic.innerHTML = this.structure.svg.replace(/<svg([^>]*?)\swidth="[^"]*"/, '<svg$1').replace(/<svg([^>]*?)\sheight="[^"]*"/, '<svg$1').replace('<svg', '<svg width="100%" height="100%"');
    else pic.append(el('span', 'muted', 'No structure'));
    const label = el('div', 'si-spectra-label');
    const dx = eff.label_dx ?? 0, dy = eff.label_dy ?? 0;
    Object.assign(label.style, { left: `${dx * k}px`, top: `${(BOX_PAD + g.size.h + dy) * k}px`, width: `${g.box.w * k}px` });
    const idEl = el('div', '', g.id);
    idEl.style.fontSize = `${g.idSize * k}px`;
    idEl.style.fontWeight = eff.id_bold ? '700' : '400';
    label.append(idEl);
    if (g.caption) { const cap = el('div'); cap.append(...this.printed([g.caption], !String(this.current?.item.struct_caption ?? '').trim())); cap.style.fontSize = `${eff.caption_size * k}px`; label.append(cap); }
    box.append(pic, label);
    for (const corner of ['nw', 'ne', 'sw', 'se']) { const hd = el('span', `si-spectra-handle ${corner}`); hd.dataset.corner = corner; box.append(hd); }
    if (this.p.readOnly) return box;

    // moving and resizing
    box.addEventListener('pointerdown', (ev) => {
      if (!dragPress(ev)) return;
      ev.preventDefault();
      const x0 = ev.clientX, y0 = ev.clientY;
      const corner = (ev.target as HTMLElement).dataset.corner;
      const labelOnly = !corner && ev.altKey && label.contains(ev.target as Node);
      box.setPointerCapture(ev.pointerId);
      let moved = false;
      let result: Json = {};
      let resizing = false;
      // resizing keeps the box's centre when it was dragged somewhere of its own, else its corner
      const dragged = eff.x !== undefined && eff.y !== undefined;
      // (that corner's own handle: from the corner across from it, as it can't be dragged away from itself)
      const [left, top] = corner && corner === `${eff.corner.startsWith('bottom') ? 's' : 'n'}${eff.corner.endsWith('right') ? 'e' : 'w'}` ? [eff.corner.endsWith('right'), eff.corner.startsWith('bottom')] : [!eff.corner.endsWith('right'), !eff.corner.startsWith('bottom')];
      const anchor = dragged ? { x: g.box.x + g.box.w / 2, y: g.box.y + g.box.h / 2 }
        : { x: left ? g.box.x : g.box.x + g.box.w, y: top ? g.box.y : g.box.y + g.box.h };
      const rect = (box.offsetParent as HTMLElement).getBoundingClientRect();
      const ptAt = (cx: number, cy: number) => ({ x: (cx - rect.left) / k, y: (cy - rect.top) / k });
      const startDist = Math.max(4, Math.hypot(ptAt(x0, y0).x - anchor.x, ptAt(x0, y0).y - anchor.y));
      const move = (m: PointerEvent): void => {
        const ddx = (m.clientX - x0) / k, ddy = (m.clientY - y0) / k;
        if (!moved && Math.hypot(ddx, ddy) * k < 3) return;
        moved = true;
        if (corner) {
          const now = ptAt(m.clientX, m.clientY);
          const scale = Math.round(Math.min(SCALE_RANGE[1], Math.max(SCALE_RANGE[0], eff.struct_scale * Math.hypot(now.x - anchor.x, now.y - anchor.y) / startDist)) * 100) / 100;
          result = { struct_scale: scale };
          resizing = true;
          const sw = g.size.w * scale / eff.struct_scale, sh = g.size.h * scale / eff.struct_scale;
          pic.style.width = `${sw * k}px`; pic.style.height = `${sh * k}px`;
        } else if (labelOnly) {
          result = { label_dx: Math.round((dx + ddx) * 10) / 10, label_dy: Math.round((dy + ddy) * 10) / 10 };
          label.style.left = `${(dx + ddx) * k}px`;
          label.style.top = `${(BOX_PAD + g.size.h + dy + ddy) * k}px`;
        } else {
          // (its place on the spectrum as it is with the box on it: one dragged from above stays where it's
          // dropped, the spectrum drawn there from the first move, as it is once dropped)
          const sp = g.specOn;
          if (g.spot !== 'on') onSpectrum();
          const cx = g.box.x + g.box.w / 2 + ddx, cy = g.box.y + g.box.h / 2 + ddy;
          const x = Math.round(Math.min(1, Math.max(0, (cx - sp.x) / sp.w)) * 10000) / 10000;
          const y = Math.round(Math.min(1, Math.max(0, (cy - sp.y) / sp.h)) * 10000) / 10000;
          // (a box placed on blank space and made smaller there keeps that size where it's dropped)
          result = g.eff.struct_scale !== this.effective().struct_scale ? { x, y, struct_scale: g.eff.struct_scale } : { x, y };
          place(sp.x + x * sp.w - g.box.w / 2, sp.y + y * sp.h - g.box.h / 2, g.box.w, g.box.h);
        }
      };
      const up = (): void => {
        box.removeEventListener('pointermove', move);
        box.removeEventListener('pointerup', up);
        box.removeEventListener('pointercancel', up);
        if (!moved) return;
        // (a box moved after it was made smaller on blank space keeps that size with its new place: its x and y are written too)
        // (one put on blank space that has none for the new size: it stays where it is, at that size, rather than being made small again)
        const scale = Number(result.struct_scale), own = this.effective(), e = this.current;
        const isAuto = resizing && !!e && dragged && (own.x === undefined || own.y === undefined);
        const again = isAuto ? this.geometry(e, { ...own, struct_scale: scale }) : null;
        if (e && again && (again.spot !== 'on' || again.eff.struct_scale !== scale)) {
          const ofFile = this.scope === 'file' && !('struct_scale' in this.pageOwn());
          void this.write((page, item = e.item) => {
            Object.assign(page, { x: eff.x, y: eff.y });
            const own: Json = ofFile ? { ...(isObj(item.layout) ? item.layout : {}) } : page;
            this.setScale(own, ofFile ? 'file' : 'page', scale, e);
            if (ofFile) { if (Object.keys(own).length) item.layout = own; else delete item.layout; }
          }, 'page');
        }
        else if (resizing) void this.resized(scale);
        else void this.write((page) => { Object.assign(page, result); if (result.struct_scale !== undefined) this.setScale(page, 'page', scale, e); }, 'page');
      };
      box.addEventListener('pointermove', move);
      box.addEventListener('pointerup', up);
      box.addEventListener('pointercancel', up);
    });
    return box;
  }

  /** The structure's size among a page's or a file's own settings (`own`): the size it has anyway is none of its own, as in set(). */
  private setScale(own: Json, scope: 'file' | 'page', scale: number, e: SiSpectraPage['current']): void {
    if (same(this.inherited(scope, e ?? undefined).struct_scale, scale)) delete own.struct_scale; else own.struct_scale = scale;
  }

  /** Resized by a corner: as typing the structure size (a page with a size of its own keeps it there, so the box keeps its new size). */
  private async resized(scale: number): Promise<void> {
    if (this.scope === 'file' && 'struct_scale' in this.pageOwn()) { const e = this.current; await this.write((page) => { this.setScale(page, 'page', scale, e); }, 'page'); }
    else await this.set('struct_scale', scale);
  }

  /** Saves of the settings' boxes typed in and not left yet (commit). */
  private flushers: ((left: boolean) => void)[] = [];
  /** Goes up each time the settings are drawn: a box of an earlier drawing saves nothing more. */
  private drawn = 0;
  private drawnFor = '';
  /** The box whose text is being given to be saved. */
  private typedIn: HTMLInputElement | null = null;

  /** Save what is being typed in the settings (Save, Undo, closing): the saves join the project's queue. `left`: its boxes go too (another page chosen), so a number cleared is set back. */
  commit(left = false): void { for (const f of [...this.flushers]) f(left); }

  private fieldOf(box: HTMLElement): string { return `${this.host.compound.id}/${this.drawnFor}/${box.dataset.key ?? ''}`; }
  /** A box saved when it is left, and by commit(). */
  private typed(box: HTMLInputElement, save: () => void): void {
    const drawn = this.drawn;
    markField(box, this.fieldOf(box));
    // (its default value: what is saved, or on its way to be)
    const flush = (left = false): void => {
      if (drawn !== this.drawn) return;
      // (a number not finished: "1e", or cleared to type another. It is saved when it is left, and what can't be read is put back then)
      if (box.type === 'number' && !box.value) {
        if (!left) return;
        if (box.validity?.badInput) { box.value = box.defaultValue; return; }
      }
      if (box.value === box.defaultValue) return;
      box.defaultValue = box.value;
      this.typedIn = box;
      try { save(); } finally { this.typedIn = null; }
    };
    box.addEventListener('change', () => flush(true));
    // (one drawn again while it was typed in has its text put back, which the browser reports no change for;
    // another window chosen leaves the box the keys' own, so it isn't left yet)
    box.addEventListener('blur', () => { if (document.activeElement !== box) flush(true); });
    this.flushers.push(flush);
  }

  /** The settings, drawn again; the keys stay in the control they were in, with what was typed in it and not saved yet. */
  private renderSettings(): void {
    const e = this.current;
    const at = document.activeElement;
    const on = at instanceof HTMLElement && this.settings.contains(at) ? at : null;
    const key = on?.dataset.key ?? '';
    const typing = on instanceof HTMLInputElement && (on.type === 'text' || on.type === 'number') ? { was: on.defaultValue, now: on.value, from: on.type === 'text' ? on.selectionStart : null, to: on.type === 'text' ? on.selectionEnd : null } : null;
    const shown = e ? `${e.key}/${e.file}/${e.page}/${this.scope}` : '';
    const stay = shown === this.drawnFor;
    this.drawnFor = shown;
    this.drawn++;
    this.flushers = [];
    this.drawSettings();
    if (!on || !stay) return;
    const control = (k: string): HTMLElement | undefined => [...this.settings.querySelectorAll<HTMLElement>('[data-key]')].find((x) => x.dataset.key === k);
    const back = control(key) ?? control(key.replace(/^reset:/, ''));
    back?.focus({ preventScroll: true });
    if (!typing || !(back instanceof HTMLInputElement)) return;
    // (text saved while it is typed: the space at its end, which isn't saved, stays in the box)
    if (typing.now !== typing.was || (back.type === 'text' && typing.now.trim() === back.value)) { back.value = typing.now; sameTyping(on, back); }
    if (typing.from !== null) back.setSelectionRange(typing.from, typing.to);
  }

  private drawSettings(): void {
    const e = this.current;
    this.settings.replaceChildren();
    if (!e) return;
    const own = this.own();
    const shown = { ...this.inherited(), ...(own as Partial<SpectrumLayout>) } as unknown as Json;
    const ro = this.p.readOnly;
    const groups = new Map<string, HTMLElement>();
    const scopeNote = this.several ? (this.scope === 'file' ? `Settings for every page of ${e.file}` : `Settings for page ${e.page} of ${e.file}`) : 'Settings for this spectrum';
    const h = el('h3', 'si-sub', scopeNote);
    addInfo(h, 'A setting in bold is this spectrum’s own; × makes it follow the Spectra section’s again. The Spectrum tab on the ribbon switches between this page and every page of a PDF, and puts everything back to the section’s.');
    this.settings.append(h);
    for (const s of SETTINGS) {
      // (a frame's width and color, the caption's size: only while there is one, unless set for this spectrum)
      if (s.when && !shown[s.when] && !(s.key in own)) continue;
      let row = groups.get(s.group);
      if (!row) { row = el('div', 'si-parts si-spectra-row'); row.append(el('span', 'si-spectra-group', s.group)); groups.set(s.group, row); this.settings.append(row); }
      const cell = el('label', 'si-part');
      cell.title = s.tip;
      // (a box dragged on this page, or for every page of a PDF on any of its pages: Place is Manual, its
      // own, × putting it back where the Place puts it, as choosing a place does)
      const manual = s.key === 'struct_place' && (this.scope === 'file' ? this.entries.some((x) => x.key === e.key && x.file === e.file && this.dragged(x)) : this.dragged());
      const isOwn = s.key in own || manual;
      cell.classList.toggle('si-own', isOwn);
      const name = el('span', 'si-plabel', s.label);
      let input: HTMLInputElement | HTMLSelectElement;
      const v = shown[s.key];
      if (s.kind === 'choice') {
        const sel = el('select');
        for (const [val, t] of s.options!) { const o = el('option', '', t); o.value = val; sel.append(o); }
        // (Manual until another place is chosen, which takes the box back from where it was put)
        if (manual) { const o = el('option', '', 'Manual'); o.value = 'manual'; o.title = 'Dragged to where it is on this page'; sel.append(o); }
        sel.value = manual ? 'manual' : String(v);
        sel.addEventListener('change', () => { if (sel.value !== 'manual') void this.set(s.key, s.key === 'per_page' ? Number(sel.value) : sel.value); });
        input = sel;
        cell.append(name, sel);
      } else if (s.kind === 'tick') {
        const box = el('input');
        box.type = 'checkbox';
        box.checked = !!v;
        box.addEventListener('change', () => void this.set(s.key, box.checked));
        input = box;
        cell.append(box, name);
      } else if (s.kind === 'num') {
        const box = el('input', 'si-num');
        box.type = 'number';
        box.min = String(s.min);
        box.max = String(s.max);
        if (s.step) box.step = String(s.step);
        box.defaultValue = String(Math.round(Number(v) * s.k! * 100) / 100);
        box.dataset.key = s.key;
        this.typed(box, () => {
          // (emptied: it follows the section again)
          if (!box.value.trim()) { void this.reset(s.key); return; }
          const n = Number(box.value);
          if (Number.isFinite(n)) void this.set(s.key, clean({ [s.key]: n / s.k! })[s.key] ?? DEFAULTS[s.key]);
        });
        input = box;
        cell.append(name, box, el('span', 'si-plabel', s.unit ?? ''));
      } else {
        const box = el('input');
        box.type = 'color';
        box.value = String(v);
        box.addEventListener('change', () => void this.set(s.key, box.value.toLowerCase()));
        input = box;
        cell.append(name, box);
      }
      input.disabled = ro;
      input.dataset.key = s.key;
      if (isOwn && !ro) {
        const x = el('button', 'si-spectra-reset', '×');
        x.type = 'button';
        x.dataset.key = `reset:${s.key}`;
        x.title = manual ? 'Put the box back in its automatic position' : 'Use the Spectra section’s setting';
        x.setAttribute('aria-label', `Reset ${s.reset ?? s.label.replace(/[ -](?!to )[a-z]/g, (w) => w.toUpperCase())}`);
        x.addEventListener('click', (ev) => { ev.preventDefault(); void (manual ? this.undrag() : this.reset(s.key)); });
        cell.append(x);
      }
      row.append(cell);
    }
    // the header line and caption typed for this spectrum (its file)
    const texts = el('div', 'si-parts si-spectra-row');
    texts.append(el('span', 'si-spectra-group', 'Text'));
    const text = (label: string, key: 'title' | 'struct_caption', auto: string, tip: string): void => {
      const cell = el('label', 'si-part si-spectra-text');
      cell.title = tip;
      const box = el('input');
      box.defaultValue = String(e.item[key] ?? '');
      box.placeholder = scriptText(spectrumRuns([auto], true, this.p.settings.format_text !== false, { words: this.words }));
      box.disabled = ro;
      box.dataset.key = `text:${key}`;
      this.typed(box, () => void (async () => {
        const v = box.value.trim();
        await this.save(e.item, (item) => { if (v) item[key] = v; else delete item[key]; }, e.key);
        this.render();
      })());
      cell.append(el('span', 'si-plabel', label), box);
      texts.append(cell);
    };
    const id = this.host.idOf(this.host.compound);
    text('Header', 'title', headerParts(this.host.compound, { ...e.item, title: '' }, id, 1).join(''), 'The line above the spectrum; empty: made from its type and peak report.');
    text('Caption', 'struct_caption', captionText(this.host.compound, { ...e.item, struct_caption: '' }) || 'none', 'The caption under the structure (when Caption is on); empty: made from the peak report.');
    this.settings.append(texts);
  }
}
