// An X-ray structure section's page in an SI project (SPEC §13v): its CIF and the compound it
// shows, the structure as it prints (turned and styled in Chemweave's crystal structure window,
// its view saved back as SI Assistant stores it), the figure caption, and the crystal data table
// (printed or not, its width, its caption, each row's value typed over or left out). The ribbon's
// Crystal Structure tab chooses the CIF, opens the window, and copies or saves the picture.

import { markField, refusalsOf, whyNot, type SaveTyped } from './si-typed';
import { ChangedOutsideError, type Json, type SiProject, type SiSection } from '../si/project';
import { copyFloats } from '../si/pyjson';
import type { CifBlock } from '../chem/cif';
import type { CrystalSpec } from '../design/xray';
import { SiRichBox, savedWhenTypedIn } from './si-rich';
import { addInfo } from './info-tip';
import { fitStem } from '../si/ids';
import { marksHtml, marksPlain } from '../chem/crystal';
import { svgDataUrl } from '../io/xml';

export interface SiXrayHost {
  project: SiProject;
  section: SiSection;
  flash(msg: string, ms?: number): void;
  pickFiles(label: string, exts: string[]): Promise<{ name: string; bytes: Uint8Array }[]>;
  label(ref: string): string;
  mentionable(): { id: string; label: string; text: string }[];
  /** The project's compounds for the "Shows" list: id and how it is listed. */
  compounds(): { id: string; label: string }[];
  /** A compound's ID as shown now ("2a"), or '??'. */
  idOf(id: string): string;
  /** The page is drawn again after a change of file, block or compound. */
  redraw(): void;
  /** Put text on the clipboard as plain text and HTML (the crystal data table); false when the clipboard couldn't be used (the app has said so). */
  copyRich(text: string, html: string): Promise<boolean | void>;
  /** What is typed in the page's boxes, as its save starts: given back to the person when it can't be saved and its box is gone. */
  saveTyped?: SaveTyped;
  /** A change to the project's files, run with the project's other changes in order (when the host keeps them in order). */
  change?<T>(f: () => Promise<T>, label?: string): Promise<T>;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const dict = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
/** Most of the text's width the page shows the drawing at (points), as the compiled SI does. */
const PAGE_W = 460;

/** The saves on their way of one section, whichever of its pages asked for them. */
const SAVES = new WeakMap<SiSection, { waiting: Json[]; saved: Map<string, unknown> }>();
function savesOf(s: SiSection): { waiting: Json[]; saved: Map<string, unknown> } {
  let x = SAVES.get(s);
  if (!x) SAVES.set(s, x = { waiting: [], saved: new Map() });
  return x;
}

export class SiXrayPage {
  readonly el = el('div', 'si-xray');
  readonly boxes: SiRichBox[] = [];

  /** Inputs saved on 'change', and saved too when the page's typing is saved (commit): Save, Undo, another page chosen. */
  private flushers = new Map<HTMLInputElement, () => void>();
  private onChange(input: HTMLInputElement, field: string, save: (box: HTMLElement) => Promise<boolean>, saved?: () => unknown): void {
    let last = input.value;
    const run = (): void => { if (input.value === last) return; const now = last = input.value, done = whyNot(save(input), () => this.why); this.host.saveTyped?.({ field: `${this.s.id}/${field}`, box: input, text: now, name: input.getAttribute('aria-label') ?? '', saved }, done); };
    markField(input, `${this.s.id}/${field}`);
    input.addEventListener('change', run);
    this.flushers.set(input, run);
  }

  /** Save what is typed in its boxes and not saved yet. */
  commit(): void {
    for (const b of this.boxes) b.commit();
    for (const [input, run] of [...this.flushers]) { if (input.isConnected) run(); else this.flushers.delete(input); }
  }
  /** The box of a caption typed; `show` draws its place again. */
  private captionBox(typed: string, key: 'caption' | 'table_caption', name: string, show: () => void): SiRichBox {
    const box = new SiRichBox(typed, {
      label: this.host.label, mentionable: this.host.mentionable, refused: (m) => this.host.flash(m),
      changed: (v) => {
        const save = this.save({ [key]: v.trim() || undefined }, 'kept', undefined, box.el);
        this.host.saveTyped?.({ field: `${this.s.id}/${key}`, box: box.el, text: v, saved: () => this.data[key] }, whyNot(save, () => this.why));
        void save.then((ok) => {
          if (ok) { emptied(); return; }
          if (!box.el.isConnected) { show(); return; }
          if (this.why instanceof ChangedOutsideError) savedWhenTypedIn(box); else box.unsaved();
        });
      },
    }, false, name);
    const emptied = this.whenEmptied(box, key, show);
    this.boxes.push(box);
    markField(box.el, `${this.s.id}/${key}`);
    return box;
  }
  /** Why the last save failed. */
  private why: unknown = null;
  private block: CifBlock | null = null;
  private drawn: { spec: CrystalSpec; w: number; h: number } | null = null;

  constructor(private host: SiXrayHost) {
    this.el.addEventListener('pointerdown', (e) => {
      // (a right-click's menu can take the release of its button)
      if (e.button) return;
      this.pressed = true;
      const up = (): void => { this.pressed = false; removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
      addEventListener('pointerup', up);
      addEventListener('pointercancel', up);
    });
    void this.build();
  }

  /** A button or finger is down on the page. */
  private pressed = false;
  /** The automatic captions shown, with what makes each. */
  private automatic = new Map<HTMLElement, () => string>();
  private automaticCaption(text: () => string): HTMLElement {
    const p = el('p', 'si-xray-caption muted', this.mentionsShown(text()));
    for (const at of this.automatic.keys()) if (!at.isConnected) this.automatic.delete(at);
    this.automatic.set(p, text);
    return p;
  }

  private get s(): SiSection { return this.host.section; }
  private get data(): Json { return this.s.data; }

  /**
   * Save a change to the section; false when it could not be (said to the person). The page is
   * drawn again after it (and after `first`, a new CIF put in place in the same step of Undo) when `redraw` is true, and after a change refused or put back unless it is
   * 'kept' (a caption box, which keeps its typing to try again), so no control shows a value that
   * isn't saved.
   */
  private async save(change: Json, redraw: boolean | 'kept' = false, first?: () => Promise<unknown>, typedIn?: HTMLElement): Promise<boolean> {
    // (nothing is changed in a project open read-only, not even the section as it is held here)
    if (this.readOnly()) { if (redraw !== 'kept') this.host.redraw(); return false; }
    const data = this.data;
    const keys = Object.keys(change);
    const now = (k: string): unknown => (Object.hasOwn(data, k) ? data[k] : undefined);
    // (what is saved of each key, kept while saves overlap: a failed save goes back to it, not to
    // a value an earlier save still being written set, which may fail too)
    for (const k of keys) if (!this.saved.has(k)) this.saved.set(k, now(k));
    this.waiting.push(change);
    const set = (to: Json): void => { for (const [k, v] of Object.entries(to)) { if (v === undefined) delete data[k]; else data[k] = v; } };
    set(change);
    const s = this.s;
    let failed = 'The change could not be saved';
    const write = async (): Promise<void> => {
      if (first) {
        failed = 'The CIF could not be used';
        await first();
        failed = 'The change could not be saved';
        // (a new CIF starts with its own first block and view: saved so, then with this change)
        for (const k of keys) this.saved.set(k, now(k));
        set(change);
      }
      // (this change alone: one made since, waiting for its own save, isn't written with it, so each is a step of Undo)
      const later = new Set(this.waiting.slice(this.waiting.indexOf(change) + 1).flatMap((c) => Object.keys(c)));
      const to: Json = { ...data };
      copyFloats(data, to);
      const put = (k: string, v: unknown): void => { if (v === undefined) delete to[k]; else to[k] = v; };
      for (const k of later) put(k, this.saved.get(k));
      for (const k of keys) put(k, change[k]);
      try { await this.host.project.saveSection(s, to); } catch (e) {
        // (refused over another program's change: `to` is then what the file has, and the page shows that)
        if (e instanceof ChangedOutsideError) for (const k of keys) this.saved.set(k, Object.hasOwn(to, k) ? to[k] : undefined);
        throw e;
      }
      for (const k of keys) this.saved.set(k, change[k]);
      // (another program's change to a key a later change is to save came in with this one: that later one would go over it unseen)
      const outside = [...later].filter((k) => !keys.includes(k) && JSON.stringify(to[k]) !== JSON.stringify(this.saved.get(k)));
      if (!outside.length) return;
      for (const k of outside) this.saved.set(k, to[k]);
      const p = this.host.project;
      p.refusals++;
      refusalsOf(p).found(outside.map((k) => `${s.id}/${k}`), new ChangedOutsideError(`${s.folder}/section.json`, 'Another program changed the same thing in the project’s folder since it was read here, so your change was not saved over it. Make the change again to replace the other version.'));
    };
    const guarded = refusalsOf(this.host.project).guard(keys.map((k) => `${this.s.id}/${k}`), write, typedIn);
    let ok = true;
    try { await (this.host.change ? this.host.change(guarded, first ? 'Choose CIF' : undefined) : guarded()); } catch (e) {
      ok = false;
      this.why = e;
      // (as it is saved, so the page shows that; a key changed again since, by a later change
      // still being saved, keeps that one)
      set(Object.fromEntries(keys.filter((k) => data[k] === change[k]).map((k) => [k, this.saved.get(k)])));
      this.host.flash(`${failed}: ${e instanceof Error ? e.message : String(e)}`, 8000);
    } finally {
      this.waiting.splice(this.waiting.indexOf(change), 1);
      if (!this.waiting.length) this.saved.clear();
    }
    if (redraw === true || (!ok && redraw !== 'kept')) this.host.redraw();
    return ok;
  }
  /** Changes still being saved, in order, and what is saved of the keys they change (see save): the section's, as its page can be drawn again meanwhile. */
  private get waiting(): Json[] { return savesOf(this.s).waiting; }
  private get saved(): Map<string, unknown> { return savesOf(this.s).saved; }

  /** Whether the project is open read-only (said to the person when it is). */
  private readOnly(): boolean {
    if (!this.host.project.readOnly) return false;
    this.host.flash('This SI project is open read-only.');
    return true;
  }

  private async build(): Promise<void> {
    const p = this.host.project;
    const fig = el('div', 'si-card');
    const h = el('h3', 'si-sub', 'X-ray structure');
    addInfo(h, 'The structure as it prints, with its figure caption. Double-click it to rotate it or change its style, labels and what is shown; Choose CIF uses another file (the one it replaces goes to the Trash).');
    fig.append(h);
    this.el.append(fig);
    // the file, the structure in it, the compound it shows
    const row = el('div', 'si-parts');
    const file = str(this.data.file);
    const fileBit = el('span', 'si-part');
    fileBit.append(el('span', 'muted', 'CIF'), el('b', '', file || 'none chosen yet'));
    const blockSel = el('select');
    blockSel.setAttribute('aria-label', 'Structure in the file');
    const blockBit = el('label', 'si-part');
    blockBit.append('Structure', blockSel);
    blockBit.hidden = true;
    const cpd = el('select');
    cpd.add(new Option('(none)', ''));
    for (const c of this.host.compounds()) cpd.add(new Option(c.label, c.id));
    cpd.value = str(this.data.compound);
    cpd.addEventListener('change', () => void this.save({ compound: cpd.value }, true));
    const cpdBit = el('label', 'si-part');
    cpdBit.title = 'The compound the structure shows: its ID is in the automatic captions, and follows renumbering';
    cpdBit.append('Shows', cpd);
    row.append(fileBit, blockBit, cpdBit);
    fig.append(row);
    if (!file) { fig.append(el('p', 'muted si-note', 'No CIF file yet: Crystal Structure ▸ Choose CIF on the ribbon.')); return; }
    const pic = el('div', 'si-xray-pic');
    pic.title = 'Double-click to rotate it or change its style';
    pic.addEventListener('dblclick', () => void this.command('edit'));
    fig.append(pic);
    const capRow = el('div', 'si-xray-caprow');
    const auto = el('input');
    auto.type = 'checkbox';
    const autoLab = el('label', 'si-part');
    autoLab.append(auto, 'Automatic caption');
    autoLab.title = 'Made from how it is drawn and the CCDC number; uncheck to type a custom one (it starts from the automatic one)';
    capRow.append(autoLab);
    fig.append(capRow);
    const capBox = el('div');
    fig.append(capBox);

    const [{ xrayBlock, xrayDrawing, xrayAutoCaption, xrayCompound, xrayTableCaption, xrayTableRows }, { crystalSvg, crystalPartialNote }, { crystalTable }, { readCif }] = await Promise.all([import('../si/xray'), import('../design/xray'), import('../chem/crystal'), import('../chem/cif')]);
    const cif = await p.folder.readText(`${this.s.folder}/${file}`);
    if (cif === null) { pic.replaceWith(el('p', 'muted si-note', `${file} is no longer in the project.`)); return; }
    const blocks = readCif(cif).filter((b) => b.rows('_atom_site_label').length);
    const { block, error } = xrayBlock(cif, str(this.data.block));
    // (also for the only one, where the section names another, which is no longer there)
    if (blocks.length > 1 || (blocks.length && !block)) {
      blocks.forEach((b, i) => blockSel.add(new Option(b.name || `(structure ${i + 1})`, b.name)));
      blockSel.selectedIndex = block ? blocks.findIndex((b) => b.name === block.name) : -1;
      // (the table's typed values are the other structure's, as with another CIF)
      blockSel.addEventListener('change', () => void this.save({ block: blockSel.value, view: {}, table_values: {} }, true));
      blockBit.hidden = false;
    }
    this.block = block;
    const got = block ? xrayDrawing(block, dict(this.data.view), PAGE_W) : { error };
    if ('error' in got) { pic.replaceWith(el('p', 'muted si-note', `It can’t be drawn: ${got.error}.`)); return; }
    this.drawn = got;
    const img = el('img');
    img.alt = `Crystal structure ${this.s.name}`;
    img.src = svgDataUrl(crystalSvg(got.spec, got.w, got.h));
    img.style.width = `${got.w * (96 / 72)}px`;
    pic.append(img);
    // (a structure cut short says so under it, as the Crystal Structure window does)
    const cut = crystalPartialNote(got.spec);
    if (cut) pic.append(el('p', 'muted si-note', cut));

    // the figure caption: automatic, or typed
    const ref = xrayCompound(this.data, (id) => p.compounds.some((c) => c.id === id));
    const typedValues = dict(this.data.table_values);
    const cifRows = crystalTable(block!, true);
    // (the CCDC number as it prints now: one typed over the CIF's in the table below, or its row left out, shows at once)
    const autoText = (): string => xrayAutoCaption(got.spec.view, ref, xrayTableRows(this.data, block!).find(([k]) => k === 'ccdc')?.[2] ?? '');
    const showCaption = (): void => {
      const typed = str(this.data.caption).trim();
      auto.checked = !typed;
      if (typed && this.typingIn(capBox)) return;
      this.emptySlot(capBox);
      if (!typed) { capBox.append(this.automaticCaption(autoText)); return; }
      capBox.append(this.captionBox(typed, 'caption', 'The figure caption', showCaption).el);
    };
    auto.addEventListener('change', () => void this.setCaption('caption', auto.checked ? undefined : autoText()).then(showCaption));
    showCaption();

    // the crystal data table
    const tc = el('div', 'si-card');
    const th = el('h3', 'si-sub', 'Crystal data table');
    addInfo(th, 'Printed under the figure with its own label (Table S…). Type over a value to change it (shown in bold; empty it to go back to the CIF’s); uncheck a row to leave it out. A row with no value is not printed.');
    tc.append(th);
    const opts = el('div', 'si-parts');
    const print = el('input');
    print.type = 'checkbox';
    print.checked = this.data.table !== false;
    print.addEventListener('change', () => void this.save({ table: print.checked }));
    const printLab = el('label', 'si-part');
    printLab.append(print, 'Print the table');
    // its width: as its contents need (the default), the text's width, or a share of it
    const widthSel = el('select');
    widthSel.setAttribute('aria-label', 'Table width');
    for (const [v, l] of [['fit', 'Fit to contents'], ['full', 'Full text width'], ['pct', 'Percent of text width']]) widthSel.add(new Option(l, v));
    const pct = el('input', 'si-num');
    pct.type = 'number';
    pct.min = '20';
    pct.max = '100';
    pct.step = '5';
    pct.setAttribute('aria-label', 'Percent of the text width');
    const w = Number(this.data.table_width) || 0;
    widthSel.value = !w ? 'fit' : w >= 100 ? 'full' : 'pct';
    pct.value = w && w < 100 ? String(w) : '70';
    pct.hidden = widthSel.value !== 'pct';
    const saveWidth = (typedIn?: HTMLElement): Promise<boolean> => {
      pct.hidden = widthSel.value !== 'pct';
      const n = Math.max(20, Math.min(100, Number(pct.value) || 70));
      return this.save({ table_width: widthSel.value === 'fit' ? undefined : widthSel.value === 'full' ? 100 : n }, false, undefined, typedIn);
    };
    widthSel.addEventListener('change', () => void saveWidth());
    this.onChange(pct, 'width', saveWidth, () => this.data.table_width);
    const widthLab = el('label', 'si-part');
    widthLab.title = 'How wide the table prints';
    widthLab.append('Width', widthSel, pct);
    opts.append(printLab, widthLab);
    tc.append(opts);
    // its caption
    const tcapAuto = el('input');
    tcapAuto.type = 'checkbox';
    const tcapLab = el('label', 'si-part');
    tcapLab.append(tcapAuto, 'Automatic caption');
    const tcapBox = el('div');
    const tAutoText = xrayTableCaption({}, ref);
    const showTableCaption = (): void => {
      const typed = str(this.data.table_caption).trim();
      tcapAuto.checked = !typed;
      if (typed && this.typingIn(tcapBox)) return;
      this.emptySlot(tcapBox);
      if (!typed) { tcapBox.append(this.automaticCaption(() => tAutoText)); return; }
      tcapBox.append(this.captionBox(typed, 'table_caption', 'The table caption', showTableCaption).el);
    };
    tcapAuto.addEventListener('change', () => void this.setCaption('table_caption', tcapAuto.checked ? undefined : tAutoText).then(showTableCaption));
    showTableCaption();
    tc.append(tcapLab, tcapBox);
    // its rows
    const grid = el('div', 'si-xray-rows');
    const hidden = new Set(Array.isArray(this.data.table_hidden) ? (this.data.table_hidden as unknown[]).map(String) : []);
    for (const [key, label, cifValue] of cifRows) {
      const r = el('div', 'si-xray-row');
      const tick = el('input');
      tick.type = 'checkbox';
      tick.checked = !hidden.has(key);
      tick.title = 'Print this row';
      tick.addEventListener('change', () => {
        const now = new Set(Array.isArray(this.data.table_hidden) ? (this.data.table_hidden as unknown[]).map(String) : []);
        if (tick.checked) now.delete(key); else now.add(key);
        void this.save({ table_hidden: now.size ? [...now] : undefined });
        if (key === 'ccdc' && !str(this.data.caption).trim()) showCaption();
      });
      const name = el('span', 'si-xray-label');
      name.innerHTML = marksHtml(label);
      const value = el('input', 'si-xray-value');
      value.value = str(typedValues[key]);
      value.placeholder = cifValue ? marksPlain(cifValue) : '(none in the CIF: type it)';
      value.classList.toggle('si-typed', !!value.value);
      value.setAttribute('aria-label', marksPlain(label));
      this.onChange(value, `value ${key}`, (box) => {
        const typed = { ...dict(this.data.table_values) };
        const v = value.value.trim();
        // (typing the CIF's own value back stores nothing)
        if (v && v !== cifValue && v !== marksPlain(cifValue)) typed[key] = v; else delete typed[key];
        value.classList.toggle('si-typed', key in typed);
        const saved = this.save({ table_values: typed }, false, undefined, box);
        // (the automatic figure caption names the CCDC number)
        if (key === 'ccdc' && !str(this.data.caption).trim()) showCaption();
        return saved;
      }, () => dict(this.data.table_values)[key]);
      r.append(tick, name, value);
      grid.append(r);
    }
    tc.append(grid);
    this.el.append(tc);
  }

  /**
   * A caption box emptied and left: the automatic caption prints then, so it is shown, with its box
   * checked (`show`). Gives what to run once a change is saved; not while the box is still typed in.
   */
  private whenEmptied(box: SiRichBox, key: 'caption' | 'table_caption', show: () => void): () => void {
    const check = (): void => {
      // (a click on Automatic caption leaves the box first: what it does comes before this)
      if (this.pressed) { const later = (): void => { removeEventListener('pointerup', later); removeEventListener('pointercancel', later); setTimeout(check, 0); }; addEventListener('pointerup', later); addEventListener('pointercancel', later); return; }
      // (nor while the change is still being saved: it may be refused, and the box keeps its typing then)
      if (this.waiting.some((c) => Object.hasOwn(c, key))) return;
      if (box.el.isConnected && !box.text.trim() && !str(this.data[key]).trim() && !box.el.contains(document.activeElement)) show();
    };
    box.el.addEventListener('focusout', () => setTimeout(check, 0));
    return check;
  }

  /** A caption typed over the automatic one, or none (undefined). Emptied already, as leaving its box does, there is nothing to save: one step of Undo, not two. */
  private async setCaption(key: 'caption' | 'table_caption', to: string | undefined): Promise<void> {
    if (to !== undefined || str(this.data[key]).trim()) await this.save({ [key]: to });
  }

  /** Whether a caption's box is being typed in: a save that is done meanwhile must not put another in its place. */
  private typingIn(slot: HTMLElement): boolean { return this.boxes.some((b) => slot.contains(b.el) && b.el.contains(document.activeElement)); }

  /** Empty a caption's place: the box that was there is gone for good. */
  private emptySlot(slot: HTMLElement): void {
    for (const b of [...this.boxes]) if (slot.contains(b.el)) { b.dispose(); this.boxes.splice(this.boxes.indexOf(b), 1); }
    slot.replaceChildren();
  }

  /** The compounds' IDs as they are now, in the captions typed in and in the automatic ones. */
  relabel(): void {
    for (const b of this.boxes) b.relabel();
    for (const [at, text] of this.automatic) if (at.isConnected) at.textContent = this.mentionsShown(text());
  }

  /** Mentions in stored text as the compounds' IDs (for a caption shown as text). */
  private mentionsShown(text: string): string {
    return text.replace(/@\{(c-[^}]*)\}/g, (_m, id: string) => this.host.idOf(id)).replace(/\*\*/g, '');
  }

  /** The ribbon's Crystal Structure commands. */
  async command(cmd: string): Promise<void> {
    if (cmd === 'choose-cif') { if (this.readOnly()) return; return this.chooseCif(); }
    if (cmd === 'copy-table') return this.copyTable();
    if (!this.drawn) { this.host.flash(str(this.data.file) ? 'The structure can’t be drawn, so there is nothing to show.' : 'Choose the CIF file first (Crystal Structure ▸ Choose CIF).'); return; }
    if (cmd === 'edit') return this.edit();
    const { crystalSvg, crystalItems } = await import('../design/xray');
    const { spec, w, h } = this.drawn;
    const svg = crystalSvg(spec, w, h);
    if (cmd === 'copy-svg') {
      const { copySvg } = await import('../io/clipboard');
      this.host.flash(await copySvg(svg, 'Save as Picture').catch((e: unknown) => `Could not copy: ${String(e)}`));
    } else if (cmd === 'copy-picture') {
      const { copyPictureItems } = await import('../io/clipboard');
      const canvas = await svgCanvas(svg, w, h, 300);
      this.host.flash(await copyPictureItems(crystalItems(spec, w, h), { x1: 0, y1: 0, x2: w, y2: h }, canvas, 300, 'Save as Picture').catch((e: unknown) => `Could not copy: ${String(e)}`));
    } else if (cmd === 'save-picture') {
      const [{ writeFile, SVG, PICTURE }, { saveCopy }] = await Promise.all([import('../io/files'), import('../io/save-copy')]);
      // (made before the file is asked for, whose name says which of the two it is: a browser empties the file as it is chosen, and a PNG that can't be made, which is then not offered, would leave it so)
      const png = await svgCanvas(svg, w, h, 300).then((canvas) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/png'))).then(async (blob) => (blob ? new Uint8Array(await blob.arrayBuffer()) : null)).catch(() => null);
      await saveCopy(`${fitStem(this.s.name || 'crystal structure', '.svg')}.svg`, [SVG, ...(png ? [PICTURE] : [])], async (got) => {
        if (!png && /\.png$/i.test(got.name)) { this.host.flash('The PNG picture could not be made. Save it as an SVG instead.', 8000); return; }
        if (png && /\.png$/i.test(got.name)) await writeFile(got.ref, got.name, png, PICTURE);
        else await writeFile(got.ref, got.name, svg, SVG);
        this.host.flash(`Saved ${got.name}.${png ? '' : ' A PNG picture could not be made.'}`);
      }).catch((e: unknown) => this.host.flash(`Could not save the picture: ${e instanceof Error ? e.message : String(e)}`, 8000));
    }
  }

  private async chooseCif(): Promise<void> {
    const [f] = await this.host.pickFiles('The structure’s CIF file', ['cif']);
    if (!f) return;
    try {
      // (in the project's queue, after the saves on their way)
      const attach = (): Promise<string> => this.host.project.attachSectionFile(this.s, f.name, f.bytes);
      const name = await (this.host.change ? this.host.change(attach, 'Choose CIF') : attach());
      this.host.flash(`${name} is the structure’s CIF now (a copy is kept in the project folder).`);
    } catch (e) {
      this.host.flash(`The CIF could not be used: ${e instanceof Error ? e.message : String(e)}`, 8000);
    }
    this.host.redraw();
  }

  /** The crystal data table as printed (rows left out stay out), for Word or Excel. */
  private async copyTable(): Promise<void> {
    if (!this.block) { this.host.flash('Choose the CIF file first (Crystal Structure ▸ Choose CIF).'); return; }
    const { xrayTableRows } = await import('../si/xray');
    const rows = xrayTableRows(this.data, this.block);
    // (false: the clipboard couldn't be used, and the host has said so)
    if (await this.host.copyRich(rows.map(([, l, v]) => `${marksPlain(l)}\t${marksPlain(v)}`).join('\n'), `<table>${rows.map(([, l, v]) => `<tr><td>${marksHtml(l)}</td><td>${marksHtml(v)}</td></tr>`).join('')}</table>`) === false) return;
    this.host.flash('Copied the crystal data table: paste it into Word, Excel or a document here.');
  }

  /** Chemweave's crystal structure window on this structure; its view is saved back, at the size chosen there. */
  private async edit(): Promise<void> {
    if (!this.drawn || !this.block) return;
    const [{ askCrystal }, { newPlate }, { fittingZoom }, { storedView }, { crystalTable }, { readCif }] = await Promise.all([import('./crystal-dialog'), import('../design/plates'), import('../design/xray'), import('../si/xray'), import('../chem/crystal'), import('../chem/cif')]);
    let picked: { name: string; text: string; bytes: Uint8Array } | null = null;
    const { spec, w, h } = this.drawn;
    const editing = { ...newPlate('crystal', 14.4), w, h, crystal: { ...structuredClone(spec), table: crystalTable(this.block).map(([, l, v]) => [l, v] as [string, string]) } };
    const got = await askCrystal(editing, 14.4, {
      pickFile: async () => {
        const [f] = await this.host.pickFiles('The structure’s CIF file', ['cif']);
        if (!f) return null;
        picked = { name: f.name, text: new TextDecoder().decode(f.bytes), bytes: f.bytes };
        return { name: f.name, text: picked.text };
      },
      copy: (text, html) => this.host.copyRich(text, html),
    });
    if (!got?.crystal) return;
    // (the window can be looked at and copied from; nothing it changed is kept in a project open read-only)
    if (this.readOnly()) return;
    const c = got.crystal;
    let block: string | undefined;
    let attach: (() => Promise<unknown>) | undefined;
    if (picked) {
      const file = picked as { name: string; text: string; bytes: Uint8Array };
      // (with the view, as one step of Undo)
      attach = () => this.host.project.attachSectionFile(this.s, file.name, file.bytes);
      const first = readCif(file.text).filter((b) => b.rows('_atom_site_label').length)[0]?.name ?? '';
      if (c.name !== first) block = c.name;
    } else if (c.name && c.name !== (this.block.name ?? '')) block = c.name;
    // (the typed values of the table are the other structure's, as when it is chosen on the page)
    await this.save({ view: storedView(c.view, fittingZoom(c, c.view, got.w, got.h)), ...(block !== undefined ? { block, table_values: {} } : {}) }, true, attach);
  }
}

/** An SVG drawn on a canvas at `dpi` (for a bitmap copy of the picture). */
async function svgCanvas(svg: string, w: number, h: number, dpi: number): Promise<HTMLCanvasElement> {
  const k = dpi / 72;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const img = new Image();
  img.src = svgDataUrl(svg);
  await img.decode();
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
