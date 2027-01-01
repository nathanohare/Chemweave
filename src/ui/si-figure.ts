// A figure in an SI project's Custom section (SPEC §13k.5): a picture in the section's images/
// folder, listed in section.json's "figures" with its label and printed width, and placed in the
// text as a `!figure{f-…} Caption` paragraph. Shown under the text with its picture at about
// printed size and its label; the ribbon's Figure tab changes its picture (a file, the
// clipboard, the drawing tools or a compound), its width, or removes it.

import { markField, refusalsOf, typedAt, whyNot, type SaveTyped } from './si-typed';
import { EDIT_KEY, isPlain, pictureEditOf, showsCopy, shownEdit } from '../si/picture-edit';
import { ChangedOutsideError, type Json } from '../si/project';
import { SiPictures, pictureStep, type SiPictureHost } from './si-picture';
import { addInfo } from './info-tip';
import { SiRichBox } from './si-rich';
import { CAPTION_KEY } from '../si/object-captions';
import { captionPart, goToTextButton } from './si-object-parts';
import { scrollToItem } from './motion';

export interface SiFigureHost extends SiPictureHost {
  /** The figure was picked, or changed: the ribbon's Figure tab shows its state. */
  chosen(f: SiFigureEditor): void;
  /** Whether this figure is still the one the ribbon is for (another figure or a table may have been clicked since). */
  isChosen?(f: SiFigureEditor): boolean;
  /** Run `f` as one named step of Undo, in the project's queue with every other change. */
  step?(label: string, f: () => Promise<void>): Promise<void>;
  /** Take the figure out of the text (its picture stays in images/). */
  remove(f: SiFigureEditor): Promise<void>;
  /** How a mention shows, and what can be mentioned, in the Caption box. */
  label?(ref: string): string;
  mentionable?(): { id: string; label: string; text: string }[];
  /** The caption the figure keeps (object-captions.ts); without it, its caption is its line in the text (an older project's, not yet moved). */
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
  /** A save of its own ended: what another program changed, and came in with it, is shown. */
  saved?(): void;
  /** Its caption was typed. */
  captionChanged?(id: string, caption: string): void;
  /** Its label was typed and saved. */
  labelChanged?(): void;
  /** Show where the figure is in the text (Go To Text). */
  goToText?(id: string): void;
  /** The caption's source in the compiled SI (source-map.ts), linking the Caption box to the Live Preview. */
  captionSrc?(id: string): string;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

export class SiFigureEditor {
  readonly el: HTMLElement;
  private pic = el('div', 'si-fig-pic');
  private title = el('span');
  private labelBox = el('input', 'si-label-input');
  private captionBox: SiRichBox | null = null;
  private urls: string[] = [];
  private pics: SiPictures;

  constructor(private host: SiFigureHost, readonly id: string, title: string) {
    // (a picture chosen is written with the figure's change, in one step of Undo)
    this.pics = new SiPictures(host, true);
    this.el = el('div', 'si-card si-figure-card');
    this.el.tabIndex = 0;
    this.el.dataset.figure = id;
    const h = el('h3', 'si-sub');
    h.append(this.title);
    this.title.textContent = title;
    addInfo(h, `The figure as it prints, about its printed size${host.caption ? '' : '; its caption is the line under it in the text'}. Double-click it to draw it again; click it for the Picture Format tab on the ribbon to change the picture or set its width.`);
    if (host.goToText) h.append(goToTextButton('figure', () => host.goToText!(id)));
    const lab = el('label', 'si-part');
    this.labelBox.placeholder = 'Automatic';
    // (refused over another program's label: saved again only once it is typed in again)
    this.labelBox.addEventListener('input', () => { if (this.labelRefused) { this.labelRefused = false; this.labelHeld = null; } });
    this.labelBox.addEventListener('change', () => void this.saveLabel().then((ok) => { if (ok) this.host.labelChanged?.(); }));
    markField(this.labelBox, this.field('label'));
    lab.append('Label', this.labelBox);
    lab.title = 'The figure’s label, typed over the automatic one (Figure S1, S2…)';
    const row = el('div', 'si-objrow');
    row.append(lab);
    if (host.caption && host.captionChanged) {
      this.captionBox = new SiRichBox(host.caption(id), {
        label: (ref) => host.label?.(ref) ?? ref,
        mentionable: () => host.mentionable?.() ?? [],
        refused: (m) => host.flash(m),
        changed: (v) => {
          if (host.project.readOnly) { host.flash('This SI project is open read-only.'); return; }
          let ok = false;
          const at = typedAt(this.captionBox!.el);
          const save = (): Promise<void> => this.save({ [CAPTION_KEY]: v }, at).then((done) => { ok = done; });
          const saved = (host.captionStep ? host.captionStep(save) : save()).catch((err: unknown) => {
            host.flash(`The figure could not be saved: ${err instanceof Error ? err.message : String(err)}`);
            this.captionBox?.unsaved();
            this.why = err;
          });
          this.typed('caption', this.captionBox!.el, v, saved.then(() => ok), () => this.entry[CAPTION_KEY]);
        },
      }, false, 'Caption of the figure');
      markField(this.captionBox.el, this.field('caption'));
      if (host.captionSrc) this.captionBox.el.dataset.src = host.captionSrc(id);
      row.append(captionPart(this.captionBox, 'figure'));
    }
    this.el.append(h, this.pic, row);
    this.el.addEventListener('focusin', () => this.host.chosen(this));
    this.el.addEventListener('mousedown', () => this.host.chosen(this));
    // (not a double-click on the Label box, to select a word in it, or on the heading's buttons)
    this.el.addEventListener('dblclick', (e) => { if (!(e.target as Element | null)?.closest?.('input, label, button, textarea, select, .si-rich, .info-icon, .info-pop')) void this.command('draw-structure'); });
    this.paint();
  }

  private get entry(): Json {
    const s = this.host.section;
    const figs = s.data.figures && typeof s.data.figures === 'object' && !Array.isArray(s.data.figures) ? (s.data.figures as Json) : {};
    const e = Object.hasOwn(figs, this.id) ? figs[this.id] : null;
    return e && typeof e === 'object' && !Array.isArray(e) ? (e as Json) : {};
  }

  /** The figure's file and printed width in cm (0: its own size). */
  get state(): { file: string; width: number; edited: boolean } {
    const e = this.entry;
    const file = typeof e.file === 'string' ? e.file : '';
    const was = pictureEditOf(e);
    // (edited: cropped or turned, or an older project's edited copy shown)
    return { file, width: Math.max(0, Number(e.width ?? e.width_cm ?? 0) || 0), edited: !!was && (!isPlain(was) || showsCopy(e)) };
  }

  /** The figure's label as the compiled SI gives it; `auto`: the numbered one it gets without a typed label (the Label box's placeholder). */
  setTitle(label: string, auto = ''): void {
    if (label) this.title.textContent = label;
    this.labelBox.placeholder = auto ? `${auto} (automatic)` : 'Automatic';
  }

  /** Done when every save of this figure so far has been written (what is still being typed is left in its box). */
  settled(): Promise<void> { return this.pending; }

  /** Save what is being typed; done when every save of this figure has been written. */
  commit(): Promise<void> {
    this.captionBox?.commit();
    // (a label typed and not left yet)
    if (!this.gone && this.labelBox.value.trim() !== this.labelHeld) void this.saveLabel();
    return this.pending;
  }
  /** What the Label box held when painted or last saved (null: that save failed): a box still holding it was not typed in, and another program's label may be in the section by now. */
  private labelHeld: string | null = '';
  private labelRefused = false;
  private labelWhy: unknown = null;
  /** Why the last save failed. */
  private why: unknown = null;
  /** What is typed in a box, as its save starts. */
  private field(what: string): string { return `${this.host.section.id}/figure ${this.id}/${what}`; }
  private typed(what: string, box: HTMLElement, text: string, save: Promise<boolean>, saved: () => unknown, name = ''): void {
    this.host.saveTyped?.({ field: this.field(what), box, text, name, saved }, whyNot(save, () => this.why));
  }
  private async saveLabel(): Promise<boolean> {
    const label = this.labelHeld = this.labelBox.value.trim();
    const save = this.save({ label }, typedAt(this.labelBox));
    this.typed('label', this.labelBox, label, save, () => this.entry.label, 'Label');
    const ok = await save;
    if (!ok && this.labelHeld === label && !this.labelRefused) this.labelHeld = null;
    return ok;
  }
  /** The figure's saves, one after another (never rejected). */
  private pending: Promise<void> = Promise.resolve();

  /** The editor is leaving the page: its picture's object URL is given back. */
  dispose(): void {
    for (const u of this.urls) URL.revokeObjectURL(u);
    // (frozen: a picture still being read makes no URL for a list nobody keeps)
    Object.freeze(this.urls);
    this.urls = [];
    this.gone = true;
  }
  private gone = false;

  focus(): void { scrollToItem(this.el); this.el.focus(); }

  /** Mentions in the caption show their compounds' IDs (and labels) as they are now. */
  relabel(): void { this.captionBox?.relabel(); }

  /** Its picture changed outside the editor (Crop, Rotate): painted again. */
  refresh(): void { this.paint(); }

  private paint(): void {
    for (const u of this.urls) URL.revokeObjectURL(u);
    Object.freeze(this.urls);
    this.urls = [];
    if (this.gone) return;
    const st = this.state;
    this.labelRefused = false;
    this.labelBox.value = String(this.entry.label ?? '');
    this.labelHeld = this.labelBox.value.trim();
    this.pic.replaceChildren(st.file ? this.pics.preview(st.file, this.urls, { w: 620, h: 420 }, st.width, shownEdit(this.entry)) : el('p', 'muted si-note', 'No picture yet: double-click to draw one, or use the Picture Format tab’s Change Picture or Paste Picture.'));
  }

  /** Change the figure's entry in section.json (a value of undefined takes it out). */
  // (whether it was saved: a failed save has said so in a flash already)
  private save(change: Json, asked?: number): Promise<boolean> {
    // (a label asked for before another program's was found is refused with the one that found it)
    let write = (): Promise<void> => Promise.resolve();
    const guarded = refusalsOf(this.host.project).guard('label' in change ? [this.field('label')] : [], () => write(), undefined, asked);
    const done = this.pending.then(() => this.saveNow(change, '', '', (f) => { write = f; return guarded(); }));
    this.pending = done.then(() => {}, () => {});
    void this.pending.then(() => this.host.saved?.());
    return done.catch(() => false);
  }

  /** `picture`: one chosen, to be written first, in the same step of Undo (called `label`), as the entry's file. */
  private async saveNow(change: Json, picture = '', label = '', guarded = (f: () => Promise<void>): Promise<void> => f()): Promise<boolean> {
    const s = this.host.section;
    const caption = change[CAPTION_KEY];
    // (asked for before the one ahead of it was refused)
    if ('label' in change && this.labelRefused) { this.why = this.labelWhy; return false; }
    const write = async (): Promise<void> => {
      if (picture) change = { ...change, file: await this.pics.writePending(picture) };
      await this.host.project.setFigureEntry(s, this.id, (current) => {
        const entry = current ?? {};
        const file = entry.file;
        // An explicitly cleared caption is saved as an empty string.
        for (const [k, v] of Object.entries(change)) {
          if (v === undefined || ((v === '' || v === 0) && k !== CAPTION_KEY)) delete entry[k];
          else entry[k] = v;
        }
        if (!entry.file && typeof file === 'string') entry.file = file;
        return entry;
      });
    };
    try {
      if (picture) await pictureStep(this.host.project.folder, (f) => (this.host.step ? this.host.step(label, f) : f()), write);
      else await guarded(write);
    } catch (err) {
      this.why = err;
      if (typeof caption === 'string' && err instanceof ChangedOutsideError && this.captionBox && this.host.whose) { this.host.whose(err, this.captionBox); return false; }
      if ('label' in change && err instanceof ChangedOutsideError) { this.labelRefused = true; this.labelWhy = err; }
      // (what a save of the project made now lacks: it may have failed before anything was written)
      this.host.project.refusals++;
      this.host.flash(`The figure could not be saved: ${err instanceof Error ? err.message : String(err)}`);
      if (typeof caption === 'string') this.captionBox?.unsaved();
      return false;
    }
    if (typeof caption === 'string') { this.host.captionChanged?.(this.id, caption); return true; }
    this.paint();
    // (the ribbon follows, unless the person has gone on to something else while it was saved)
    if (this.host.isChosen?.(this) ?? true) this.host.chosen(this);
    return true;
  }

  /** A width typed in cm; 0 clears it (the picture's own size), also an older project's "width_cm", which the figure falls back to. */
  setWidth(cm: number): Promise<void> {
    if (this.isLocked()) return Promise.resolve();
    return this.save(cm > 0 ? { width: Math.round(cm * 100) / 100 } : { width: undefined, width_cm: undefined }).then(() => {});
  }

  /** Whether the project is open read-only (said): nothing of the figure changes then, and no window opens to change it in. */
  private isLocked(): boolean {
    if (this.host.project.readOnly) this.host.flash('This SI project is open read-only.');
    return this.host.project.readOnly;
  }

  async command(cmd: string): Promise<void> {
    if (this.isLocked()) return;
    try { await this.commandNow(cmd); } catch (e) { this.host.flash(`The figure could not be changed: ${e instanceof Error ? e.message : String(e)}`); }
  }

  private async commandNow(cmd: string): Promise<void> {
    let rel: string | null = null;
    if (cmd === 'picture') rel = await this.pics.fromFile('Picture for the figure');
    else if (cmd === 'paste-picture') rel = await this.pics.fromClipboard();
    // (a cropped or turned picture is drawn again from its original: the new drawing replaces both)
    else if (cmd === 'draw-structure') rel = await this.pics.draw(pictureEditOf(this.entry)?.original ?? this.state.file, 'Figure');
    else if (cmd === 'compound') rel = (await this.pics.fromCompound())?.rel ?? null;
    else if (cmd === 'remove-figure') { await this.host.remove(this); return; }
    // (a new picture: the old one's crop and rotation go with it, and an older project's edited copy to the Trash)
    if (!rel) return;
    const was = pictureEditOf(this.entry);
    // (only once the new picture is saved: a failed save leaves the entry pointing at that copy)
    // (its turn in the project's queue comes with the step: not one of `pending`, which the queue may be waiting for)
    const picture = rel;
    await this.pending;
    const saved = await this.saveNow({ [EDIT_KEY]: undefined }, picture, cmd === 'draw-structure' ? 'Draw Structure' : cmd === 'compound' ? 'Insert Compound' : cmd === 'paste-picture' ? 'Paste' : 'Change Picture');
    if (saved && was?.copy && this.state.file !== was.copy) {
      try { await this.host.project.removeEditedCopy(this.host.section, this.id, was.copy, was.original); } catch { /* left where it is */ }
    }
  }
}
