// A scheme page of an SI project (SI Assistant's scheme editor, SPEC §13n.4), edited in Chemweave:
// the scheme as it prints (drawn by Chemweave's scheme layout, as the compiled SI draws it), and
// under it the scheme to edit, laid out as it prints: the starting materials, then each step's
// arrow with its conditions above and below it (formatted text, with structures in them) and its
// products. A box's structure is drawn with the drawing tools (double-click it); its ID and yield
// are typed under it. The ribbon's Scheme tab adds, moves and removes boxes and steps, marks a box
// as a compound (a page with an ID and data), puts a structure in the conditions and opens the
// scheme's Layout.

import { markField, refusalsOf, type SaveTyped } from './si-typed';
import type { Contents, TextRun } from '../model';
import { pastedElementLists, type Pasted } from '../io/clipboard';
import { pastedDrawingRefusal } from '../si/live-si';
import type { Json, SiCompound, SiProject, SiScheme } from '../si/project';
import { ChangedOutsideError, fieldKeys, valuesOf, compoundName } from '../si/project';
import { parseMarkup, MENTION, STRUCT } from '../si/markup';
import { partText, percentText } from '../si/fields';
import { newId } from '../si/ids';
import { siDrawingStyle } from '../si/drawing-style';
import { textWidthOf } from '../si/page-setup';
import { sectionLandscape } from '../si/compile-doc';
import { drawScheme, SCHEME_DEFAULTS, type DrawBox, type DrawStep, type SchemeLayout } from '../si/scheme-draw';
import { putSelection, selectionIn } from './si-spell';
import * as E from '../si/scheme-edit';
import { journalOf } from '../si/journal';
import { pictureStep } from './si-picture';
import { SiRichBox, savedWhenTypedIn } from './si-rich';
import { addInfo } from './info-tip';
import { ask, askChoice, type Field } from './ask';

export interface SiSchemeHost {
  project: SiProject;
  scheme: SiScheme;
  flash(msg: string, ms?: number): void;
  label(ref: string): string;
  mentionable(): { id: string; label: string; text: string }[];
  contentsOf(mol: string): Contents | null;
  molfileOf(c: Contents): { molblock: string | null; problem?: string; notes?: string[] };
  pictureOf(mol: string): string | null;
  /** A drawing as SVG markup (its size in points). */
  drawingSvg(c: Contents): string | null;
  /** `place`: the box it is drawn in, where its title names no one place (BoxOwners). */
  editStructure(contents: Contents | null, title: string, done: (c: Contents | null) => void, place?: string): void;
  readClipboard(): Promise<Pasted>;
  idOf(c: SiCompound): string;
  /** A box or step was picked: the Scheme tab shows what it can do. */
  chosen(page: SiSchemePage): void;
  /** Run `f` as one named step of Undo ("Undo Move Box"), after the saves on their way have landed. */
  step?<T>(label: string, f: () => Promise<T>): Promise<T>;
  /** A structure drawn here was changed by another program too: ask whose stays (`mine`: save this one again). */
  whose?(e: ChangedOutsideError, mine: () => void): void;
  /** What is typed in the page's boxes, as its save starts: given back to the person when it can't be saved and its box is gone. */
  saveTyped?: SaveTyped;
  /** The tree and the page are drawn again (the scheme's compounds changed). */
  redraw(): void;
  /** The scheme has another name: the tree shows it (the page stays, as a command may be about to act on it). */
  renamed?(): void;
  openCompound(id: string): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const PX = 96 / 72;

/** A drawing's SVG markup, sized `scale` times its own size in points, as screen pixels. */
function sized(svg: string, scale: number): string {
  return svg.replace(/<svg\b([^>]*)>/, (whole, attrs: string) => {
    const w = /\swidth="([\d.]+)(pt|px)?"/.exec(attrs), h = /\sheight="([\d.]+)(pt|px)?"/.exec(attrs);
    if (!w || !h) return whole;
    const f = (w[2] === 'px' ? 1 : PX) * scale;
    return whole.replace(w[0], ` width="${(+w[1] * f).toFixed(1)}px"`).replace(h[0], ` height="${(+h[1] * f).toFixed(1)}px"`);
  });
}

/** How a save went: done, not done (tried again later), or refused over another program's change (then it is for the person to make it again). */
type Saved = 'saved' | 'failed' | 'refused';

export type SchemePick = { kind: 'box'; id: string; where: string } | { kind: 'step'; id: string; which: 'top' | 'bottom' } | null;

export class SiSchemePage {
  readonly el = el('div', 'si-scheme-page');
  readonly boxes: SiRichBox[] = [];
  picked: SchemePick = null;

  /** Inputs saved on 'change', and saved too when the page's typing is saved (commit): Save, Undo, another page chosen. */
  private flushers = new Map<HTMLInputElement, () => void>();
  /** `f` saves what was typed in `box`; `again`: it is to be saved the next time the page's typing is. */
  private saveTyped(field: string, label: string, box: HTMLElement, text: string, f: () => Promise<unknown>, saved: () => unknown, again: () => void): Promise<Saved> {
    let why: unknown;
    const save = this.tried(label, refusalsOf(this.p).guard([`${this.k.id}/${field}`], f, box), true, false, (e) => { why = e; }).then((got) => {
      // (what was refused over another program's change only once it is typed in again)
      if (got === 'failed') again(); else if (got === 'refused') box.addEventListener('input', again, { once: true });
      return got;
    });
    this.host.saveTyped?.({ field: `${this.k.id}/${field}`, box, text, name: box instanceof HTMLInputElement ? box.getAttribute('aria-label') ?? '' : '', saved }, save.then(() => why));
    this.typed(save);
    return save;
  }
  private onChange(input: HTMLInputElement, field: string, label: string, f: () => Promise<unknown>, saved: () => unknown): void {
    let last: string | null = input.value;
    const run = (): void => {
      if (input.value === last) return;
      const now = last = input.value;
      void this.saveTyped(field, label, input, now, f, saved, () => { if (last === now) last = null; });
    };
    markField(input, `${this.k.id}/${field}`);
    input.addEventListener('change', run);
    this.flushers.set(input, run);
  }

  /** The saves of what was typed in the strip, still on their way. */
  private typing = new Set<Promise<Saved>>();
  private typed(save: Promise<Saved>): void {
    const s = save.catch((): Saved => 'failed').finally(() => this.typing.delete(s));
    this.typing.add(s);
    // (a change that could not be drawn over typing not saved then is drawn now)
    void s.then((got) => { if (got === 'saved' && this.undrawn) void this.paint(); });
  }
  /** The strip shows typing that could not be saved, and something else has changed since: drawn once it is saved. */
  private undrawn = false;

  /**
   * What is typed in the strip saved, and waited for: a command then comes after it in Undo, and the
   * strip is drawn again with it. Gives how that went.
   */
  private async typingSaved(): Promise<Saved> {
    // (more can be typed while it is saved; one that can't be saved has said so, and isn't tried over and over)
    for (let n = 0; n < 8; n++) {
      this.commit();
      if (!this.typing.size) return 'saved';
      const got = await Promise.all(this.typing), bad = got.find((x) => x === 'failed') ?? got.find((x) => x === 'refused');
      if (bad) return bad;
    }
    return 'saved';
  }

  /** Every conditions box, and the name, ID and yield boxes, save what was typed. */
  commit(): void {
    for (const b of this.boxes) b.commit();
    for (const [input, run] of [...this.flushers]) { if (input.isConnected) run(); else this.flushers.delete(input); }
  }
  private preview = el('div', 'si-scheme-preview');
  private strip = el('div', 'si-scheme-strip');
  private conds = new Map<string, SiRichBox>();
  /** Structures in the conditions as pictures, by id (filled before the strip is drawn). */
  private inlinePics = new Map<string, string>();
  /** Pictures already drawn, by the structure's text: a change to a label or yield draws only what is new. */
  private svgs = new Map<string, string | null>();
  private picture(mol: string): string | null {
    if (!this.svgs.has(mol)) this.svgs.set(mol, this.host.pictureOf(mol));
    return this.svgs.get(mol) ?? null;
  }
  /** Each paint is made after the one before it: two at once would put the boxes of both on the page's lists. */
  private painting: Promise<void> = Promise.resolve();

  constructor(private host: SiSchemeHost) {
    // a scheme made as one pasted picture opens as an editor scheme with its compounds as the first step's products (written with the next change)
    const k = host.scheme;
    if (k.data.mode !== 'editor') {
      const d = E.editorData(k);
      if (!d.starting.length && !d.steps.length) {
        d.starting.push({ id: newId('b') });
        d.steps.push({ id: newId('st'), top: '', bottom: '', products: k.children.map((c) => ({ id: newId('b'), compound: c.id })) });
      }
      k.data.mode = 'editor';
    }
    this.build();
  }

  private get p(): SiProject { return this.host.project; }
  private get k(): SiScheme { return this.host.scheme; }
  get layout(): SchemeLayout { return E.layoutOf(this.p, this.k); }
  /** The text width the scheme is laid out in (points), as the compiled SI's: Project Settings ▸ Page's paper less its margins, turned with its section's pages. */
  get textW(): number {
    const p = this.p;
    const find = (id: string | null | undefined) => { try { return id ? p.section(id) : null; } catch { return null; } };
    const s = find(this.k.sectionId);
    return textWidthOf(p.settings, !!s && sectionLandscape(s, (x) => find(x.parentId)));
  }

  private build(): void {
    const head = el('div', 'si-card');
    const h = el('h3', 'si-sub', 'Scheme');
    addInfo(h, 'The scheme as it prints, drawn as the compiled SI draws it (Scheme ▸ Layout sets its text size, arrows, structures in the conditions and how it fits the page). Edit it below: double-click a box to draw its structure; type the conditions above and under each arrow. The Scheme tab on the ribbon adds and removes boxes and steps and marks a box as a compound.');
    const name = el('input', 'si-scheme-name');
    name.value = str(this.k.data.name);
    name.setAttribute('aria-label', 'Scheme name');
    name.title = 'The scheme’s name (in the tree; printed as “Scheme S1. Name” when its Layout shows a label)';
    this.onChange(name, 'name', 'Rename Scheme', async () => { await E.renameScheme(this.p, this.k, name.value); this.host.renamed?.(); }, () => this.k.data.name);
    const top = el('div', 'si-scheme-head');
    top.append(h, name);
    head.append(top, this.preview);
    const edit = el('div', 'si-card');
    const h2 = el('h3', 'si-sub', 'Edit');
    addInfo(h2, 'Double-click a box to draw its structure. Click a box, then use the Scheme tab: Paste Structure, Add Starting Material or Product, Move Left or Right, Remove, Mark as Compound. Click in the conditions to type them (Home ▸ Font formats them; Insert Structure puts a structure in them, printed at the Layout’s size).');
    edit.append(h2, this.strip);
    this.el.append(head, edit);
    void this.paint();
  }

  /** Draw the strip and the preview again. */
  paint(): Promise<void> {
    const run = this.painting.then(() => this.paintNow());
    this.painting = run.catch(() => {});
    return run;
  }

  private async paintNow(): Promise<void> {
    // (typing that could not be saved is only in its boxes: they stay, and the preview shows the rest)
    const keep = async (): Promise<boolean> => {
      this.undrawn = await this.typingSaved() === 'failed';
      if (this.undrawn) { await this.drawPreview(); this.host.chosen(this); }
      return this.undrawn;
    };
    if (await keep()) return;
    const d = E.editorData(this.k);
    // pictures of the structures in the conditions
    const pics = new Map<string, string>();
    const sids = Object.keys(d.inline);
    const inlineMols = await Promise.all(sids.map((sid) => E.inlineMol(this.p, this.k, sid)));
    sids.forEach((sid, i) => {
      const svg = inlineMols[i] ? this.picture(inlineMols[i]) : null;
      if (svg) pics.set(sid, sized(svg, this.layout.cond_structure_pct / 100 * 0.75));
    });
    // (every box's structure is read at once, not one after another)
    const every = [...d.starting, ...d.steps.flatMap((st) => st.products)];
    const boxMols = new Map<Json, string>(await Promise.all(every.map(async (b): Promise<[Json, string]> => [b, await E.boxMol(this.p, this.k, b)])));
    // (what was typed while they were read too; the page's lists change only now, so the boxes shown until then work as they did)
    if (await keep()) return;
    this.boxes.length = 0;
    this.conds.clear();
    this.inlinePics = pics;
    const parts: HTMLElement[] = [];
    // (all drawn in one go: a command between would find no conditions)
    const side = (boxes: Json[], where: string): void => {
      for (let i = 0; i < boxes.length; i++) {
        if (i) parts.push(el('div', 'si-scheme-plus', '+'));
        const mol = boxMols.get(boxes[i]) ?? '';
        this.shownMols.set(str(boxes[i].id), mol);
        parts.push(this.boxEl(boxes[i], where, mol));
      }
    };
    side(d.starting, E.START);
    if (!d.starting.length) parts.push(this.emptySlot(E.START));
    for (const st of d.steps) {
      parts.push(this.stepEl(st));
      side(st.products, st.id);
      if (!st.products.length) parts.push(this.emptySlot(st.id));
    }
    this.strip.replaceChildren(...parts);
    this.mark();
    await this.drawPreview();
    this.host.chosen(this);
  }

  private emptySlot(where: string): HTMLElement {
    const b = el('button', 'si-scheme-empty', where === E.START ? '+ Starting material' : '+ Product');
    b.type = 'button';
    b.addEventListener('click', () => void this.typingSaved().then((got) => got === 'saved' && this.act('Add Structure', () => E.addBox(this.p, this.k, where).then(() => {}))));
    return b;
  }

  private boxEl(box: Json, where: string, mol: string): HTMLElement {
    const id = str(box.id);
    const c = E.boxCompound(this.k, box);
    const wrap = el('div', 'si-scheme-box');
    wrap.tabIndex = 0;
    wrap.dataset.box = id;
    const pic = el('div', 'si-scheme-pic');
    const svg = mol ? this.picture(mol) : null;
    if (svg) pic.innerHTML = sized(svg, 0.9);
    else pic.append(el('span', 'muted', str(box.picture) ? 'Pasted picture (draw it to replace)' : 'Double-click to draw'));
    pic.title = 'Double-click to draw the structure';
    pic.addEventListener('dblclick', () => void this.command('draw'));
    const idRow = el('div', 'si-scheme-id');
    if (c) {
      const link = el('button', 'si-scheme-cpd', this.host.idOf(c));
      link.type = 'button';
      link.title = `${compoundName(c) || 'Compound'}: its ID and data page (click to open it)`;
      link.addEventListener('click', () => this.host.openCompound(c.id));
      idRow.append(link);
    } else {
      const lab = el('input', 'si-scheme-label');
      lab.value = str(box.label).startsWith('@{') ? this.host.label(MENTION + str(box.label).slice(2, -1)) : str(box.label);
      lab.readOnly = str(box.label).startsWith('@{');
      lab.placeholder = 'ID';
      lab.setAttribute('aria-label', 'ID label');
      lab.title = 'The ID printed under the structure (bold). Mark as Compound gives it an ID from the ID table and a data page instead.';
      // (only the preview is drawn again: the strip, with the box the person went on to, stays as it is)
      this.onChange(lab, `${id}/label`, 'Edit Label', () => E.setBoxValues(this.p, this.k, id, { label: lab.value }), () => E.findBox(this.k, id)?.box.label);
      idRow.append(lab);
    }
    const yl = el('input', 'si-scheme-yield');
    const auto = c && fieldKeys(c).includes('yield') ? partText((valuesOf(c).yield as Json | undefined)?.percent) : '';
    yl.value = 'yield' in box ? str(box.yield) : '';
    yl.placeholder = auto ? `auto: ${percentText(auto)}` : 'yield';
    yl.setAttribute('aria-label', 'Yield');
    yl.title = c ? 'The yield printed under it: empty uses the compound’s Yield field; type to print something else' : 'The yield printed under it (empty: none)';
    this.onChange(yl, `${id}/yield`, 'Edit Yield', () => E.setBoxValues(this.p, this.k, id, { yield: yl.value.trim() ? yl.value : c ? null : '' }), () => E.findBox(this.k, id)?.box.yield);
    idRow.append(yl);
    wrap.append(pic, idRow);
    const pick = (): void => { this.picked = { kind: 'box', id, where }; this.mark(); this.host.chosen(this); };
    wrap.addEventListener('mousedown', pick);
    wrap.addEventListener('focusin', pick);
    return wrap;
  }

  private stepEl(st: E.Step): HTMLElement {
    const wrap = el('div', 'si-scheme-step');
    wrap.dataset.step = st.id;
    const box = (which: 'top' | 'bottom'): HTMLElement => {
      const rb = new SiRichBox(st[which], {
        label: (ref) => (ref.startsWith(STRUCT) ? '[structure]' : this.host.label(ref)),
        mentionable: () => this.host.mentionable(),
        refused: (m) => this.host.flash(m),
        picture: (ref) => this.inlinePics.get(ref.slice(STRUCT.length)) ?? null,
        // (a structure of this scheme's own: one copied from another scheme lives in that one's folder)
        hasStructure: (ref) => Object.hasOwn(E.editorData(this.k).inline, ref.slice(STRUCT.length)),
        changed: (t) => void this.saveTyped(`${st.id}/${which}`, 'Edit Conditions', rb.el, t, () => E.setConditions(this.p, this.k, st.id, which, t), () => E.findStep(this.k, st.id)?.[which], () => rb.unsaved()),
      }, true, which === 'top' ? 'Conditions above' : 'Conditions below');
      rb.el.classList.add('si-scheme-cond', `si-cond-${which}`);
      const align = st[`${which}_align`] || this.layout[`${which}_align`];
      rb.el.style.textAlign = align;
      rb.el.addEventListener('focus', () => { this.picked = { kind: 'step', id: st.id, which }; this.mark(); this.host.chosen(this); });
      this.boxes.push(rb);
      markField(rb.el, `${this.k.id}/${st.id}/${which}`);
      this.conds.set(`${st.id}:${which}`, rb);
      return rb.el;
    };
    const arrow = el('div', 'si-scheme-arrow');
    arrow.innerHTML = '<svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 5H94" stroke="currentColor" stroke-width="1.2" vector-effect="non-scaling-stroke"/><path d="M92 1.5L100 5L92 8.5Z" fill="currentColor"/></svg>';
    wrap.append(box('top'), arrow, box('bottom'));
    return wrap;
  }

  /** Show which box or step is picked. */
  private mark(): void {
    const p = this.picked;
    for (const b of this.strip.querySelectorAll<HTMLElement>('.si-scheme-box')) b.classList.toggle('on', p?.kind === 'box' && b.dataset.box === p.id);
    for (const s of this.strip.querySelectorAll<HTMLElement>('.si-scheme-step')) s.classList.toggle('on', p?.kind === 'step' && s.dataset.step === p.id);
  }

  // ---------------------------------------------------------------- the preview

  private runs(markup: string, bold = false): TextRun[] {
    const out: TextRun[] = [];
    parseMarkup(markup).filter((x) => x.runs.length).forEach((para, i) => {
      if (i) out.push({ text: '\n' });
      for (const r of para.runs) {
        if (r.ref?.startsWith(STRUCT)) continue;
        const text = r.ref ? (r.ref.startsWith(MENTION) ? this.host.label(r.ref) : '') : r.text;
        if (!text) continue;
        const t: TextRun = { text };
        if (bold || r.bold) t.bold = true;
        if (r.italic) t.italic = true;
        if (r.underline) t.underline = true;
        if (r.valign === 'sub') t.sub = true;
        if (r.valign === 'super') t.sup = true;
        out.push(t);
      }
    });
    return out;
  }

  /** The scheme drawn as the compiled SI draws it; `lay` instead of its Layout (the Layout window's preview). */
  async drawPreview(lay: SchemeLayout = this.layout, into: HTMLElement = this.preview): Promise<void> {
    const d = E.editorData(this.k);
    const box = async (b: Json): Promise<DrawBox | null> => {
      const mol = await E.boxMol(this.p, this.k, b);
      const contents = mol ? this.host.contentsOf(mol) : null;
      if (!contents) return null;
      const c = E.boxCompound(this.k, b);
      let label = this.runs(str(b.label), true);
      if (!label.length && c) label = [{ text: this.host.idOf(c), bold: true }];
      let yieldText = '';
      if ('yield' in b) yieldText = str(b.yield).trim();
      else if (c && fieldKeys(c).includes('yield')) { const pct = partText((valuesOf(c).yield as Json | undefined)?.percent).trim(); if (pct) yieldText = percentText(pct); }
      return { contents, label, yieldText, dx: Number(b.label_dx) || 0, dy: Number(b.label_dy) || 0 };
    };
    const structures = async (markup: string): Promise<Contents[]> => {
      const out: Contents[] = [];
      for (const sid of E.inlineIds(markup)) { const m = await E.inlineMol(this.p, this.k, sid); const c = m ? this.host.contentsOf(m) : null; if (c) out.push(c); }
      return out;
    };
    const starting = (await Promise.all(d.starting.map(box))).filter((x): x is DrawBox => !!x);
    const steps: DrawStep[] = [];
    const align = (v: unknown) => (v === 'left' || v === 'center' || v === 'right' ? v : undefined);
    for (const st of d.steps) {
      steps.push({
        top: this.runs(st.top), bottom: this.runs(st.bottom), topAlign: align(st.top_align), bottomAlign: align(st.bottom_align),
        products: (await Promise.all(st.products.map(box))).filter((x): x is DrawBox => !!x),
        topStructures: await structures(st.top), bottomStructures: await structures(st.bottom),
      });
    }
    const got = drawScheme(starting, steps, lay, this.textW, siDrawingStyle(this.p.settings));
    const svg = got ? this.host.drawingSvg(got.contents) : null;
    into.replaceChildren();
    if (!svg || !got) { into.append(el('p', 'muted si-note', 'Nothing to print yet: draw the structures below.')); return; }
    const page = el('div', 'si-scheme-paper');
    page.style.width = `${Math.round(this.textW * PX)}px`;
    page.innerHTML = sized(svg, got.scale);
    into.append(page);
    const notes: string[] = [];
    if (got.rows > 1) notes.push(`${got.rows} rows`);
    if (got.scale < (lay.scale_pct / 100) - 1e-6) notes.push(`shrunk to ${Math.round(got.scale * 100)} % to fit the page`);
    if (got.textPt < 6) notes.push(`its conditions print at only ${got.textPt.toFixed(1)} pt`);
    if (notes.length) into.append(el('p', 'muted si-note', `As it prints: ${notes.join(', ')}.`));
  }

  // ---------------------------------------------------------------- commands

  /** `f` as one named step of Undo: through the host when it offers that (after pending saves), else the project's own history. */
  private step<T>(label: string, f: () => Promise<T>): Promise<T> {
    const host = this.host as SiSchemeHost & { step?<R>(label: string, f: () => Promise<R>): Promise<R> };
    if (host.step) return host.step(label, f);
    const j = journalOf(this.p.folder);
    return j ? j.step(label, f) : f();
  }

  /** Each box's structure as it is shown (its id → the MOL file). */
  private shownMols = new Map<string, string>();
  /** A refusal the person is being asked about: not said as well. */
  private asked: unknown = null;
  /** Save a box's structure drawn or pasted here over `was`, the one it showed (another program's by now: whose stays is asked), then say the `notes` on it. */
  private async putStructure(label: string, id: string, mol: string, was: string | undefined, linked: boolean, notes: string[]): Promise<void> {
    const ok = await this.act(label, async () => {
      try { await E.setBoxStructure(this.p, this.k, id, mol, was); } catch (e) {
        if (e instanceof ChangedOutsideError && e.path.endsWith('.mol') && this.host.whose) {
          this.asked = e;
          this.host.whose(e, () => void this.putStructure(label, id, mol, was, linked, notes));
        }
        throw e;
      }
      this.shownMols.set(id, mol);
    }, linked);
    if (ok && notes.length) this.host.flash(notes.join(' '), 8000);
  }

  /** A change to the scheme, as one step of Undo called `label`. */
  private async act(label: string, f: () => Promise<unknown>, redraw = false): Promise<boolean> { return await this.tried(label, f, false, redraw) === 'saved'; }
  /** The same, giving how it went. `quiet`: only the preview is drawn again. */
  private async tried(label: string, f: () => Promise<unknown>, quiet: boolean, redraw = false, failed?: (e: unknown) => void): Promise<Saved> {
    let got: Saved = 'saved';
    try { await this.step(label, f); } catch (e) { got = e instanceof ChangedOutsideError ? 'refused' : 'failed'; failed?.(e); if (e !== this.asked) this.host.flash(`The scheme could not be changed: ${e instanceof Error ? e.message : String(e)}`, 8000); }
    if (redraw) { this.host.redraw(); return got; }
    // (a preview that can't be drawn, its files unreadable say, changes nothing about how the save went)
    if (quiet) await this.drawPreview().catch(() => {}); else await this.paint();
    this.host.chosen(this);
    return got;
  }

  /** What the selected box is: to grey out the Scheme tab's commands that don't apply. */
  get state(): { box: boolean; step: boolean; linked: boolean; canLeft: boolean; canRight: boolean; stepLeft: boolean; stepRight: boolean; align: string } {
    const p = this.picked;
    const f = p?.kind === 'box' ? E.findBox(this.k, p.id) : null;
    const stepId = p?.kind === 'step' ? p.id : f && f.where !== E.START ? f.where : '';
    const st = p?.kind === 'step' ? E.findStep(this.k, p.id) : null;
    const steps = E.editorData(this.k).steps, si = steps.findIndex((x) => x.id === stepId);
    return {
      stepLeft: si > 0, stepRight: si >= 0 && si < steps.length - 1,
      box: !!f, step: !!stepId, linked: !!(f && E.boxCompound(this.k, f.box)),
      canLeft: !!f && f.list.indexOf(f.box) > 0, canRight: !!f && f.list.indexOf(f.box) < f.list.length - 1,
      align: st && p?.kind === 'step' ? str(st[`${p.which}_align`]) : '',
    };
  }

  private pickedBox(): { box: Json; list: Json[]; where: string } | null {
    const p = this.picked;
    const f = p?.kind === 'box' ? E.findBox(this.k, p.id) : null;
    if (!f) this.host.flash('Click a box of the scheme first.');
    return f;
  }

  private pickedStep(): string {
    const p = this.picked;
    if (p?.kind === 'step') return p.id;
    if (p?.kind === 'box') { const f = E.findBox(this.k, p.id); if (f && f.where !== E.START) return f.where; }
    return '';
  }

  async command(cmd: string, arg = ''): Promise<void> {
    if (this.p.readOnly) { this.host.flash('This SI project is open read-only.'); return; }
    // (a ribbon button leaves the typing where it is, so what is typed isn't saved by leaving its box; not saved, it has said why, and the command waits: it would draw over the typing)
    const chosen = this.picked;
    if (await this.typingSaved() !== 'saved') return;
    // (for the box it was chosen for: it takes that as it starts, before it waits for anything, and what was clicked while the typing was being
    // saved is selected again at once, for the next command)
    const clicked = this.picked;
    this.picked = chosen;
    const done = this.run(cmd, arg);
    if (this.picked === chosen) this.picked = clicked;
    await done;
  }

  /** A command, for what is selected as it starts (`picked` is read before anything is waited for: command). */
  private async run(cmd: string, arg: string): Promise<void> {
    const p = this.p, k = this.k;
    const box = (): Json | null => this.pickedBox()?.box ?? null;
    switch (cmd) {
      case 'draw': {
        const b = box();
        if (!b) return;
        const mol = await E.boxMol(p, k, b);
        const c = E.boxCompound(k, b);
        this.host.editStructure(mol ? this.host.contentsOf(mol) : null, c ? `${this.host.idOf(c)} ${compoundName(c)}`.trim() : str(b.label) ? `${str(b.label)} (Scheme)` : 'Scheme structure', (got) => {
          if (!got) return;
          if (!got.atoms.length) { this.host.flash('Nothing was drawn, so the structure was left unchanged.'); return; }
          const m = this.host.molfileOf(got);
          if (!m.molblock) { this.host.flash(m.problem ?? 'The drawing could not be read as a structure.'); return; }
          void this.putStructure('Draw Structure', str(b.id), m.molblock, mol, !!c, m.notes ?? []);
        }, c ? undefined : `box ${str(b.id)} of ${k.id}`);
        return;
      }
      case 'paste': {
        const b = box();
        if (!b) return;
        const shown = this.shownMols.get(str(b.id));
        let got: Pasted;
        try { got = await this.host.readClipboard(); } catch (e) { this.host.flash(`The clipboard could not be read: ${e instanceof Error ? e.message : String(e)}`); return; }
        if (got.kind !== 'drawing') { this.host.flash('The clipboard has no structure. Copy one in ChemDraw or Chemweave first.'); return; }
        // (an element list, [C,N], is a query with no formula: refused, as on the compound's page)
        const listed = pastedDrawingRefusal(pastedElementLists(got.doc));
        if (listed) { this.host.flash(listed, 8000); return; }
        const m = this.host.molfileOf(got.doc.contents());
        if (!m.molblock) { this.host.flash(m.problem ?? 'The copied drawing could not be read as one structure.'); return; }
        await this.putStructure('Paste Structure', str(b.id), m.molblock, shown, !!E.boxCompound(k, b), m.notes ?? []);
        return;
      }
      case 'add-start': {
        const f = this.picked?.kind === 'box' ? E.findBox(k, this.picked.id) : null;
        const at = f && f.where === E.START ? f.list.indexOf(f.box) + 1 : undefined;
        await this.act('Add Starting Material', async () => { const b = await E.addBox(p, k, E.START, at); this.picked = { kind: 'box', id: str(b.id), where: E.START }; });
        return;
      }
      case 'add-product': {
        let where = this.pickedStep();
        const d = E.editorData(k);
        if (!where) where = d.steps[d.steps.length - 1]?.id ?? '';
        if (!where) { this.host.flash('Add a step first: a product follows a step’s arrow.'); return; }
        const f = this.picked?.kind === 'box' ? E.findBox(k, this.picked.id) : null;
        const at = f && f.where === where ? f.list.indexOf(f.box) + 1 : undefined;
        await this.act('Add Product', async () => { const b = await E.addBox(p, k, where, at); this.picked = { kind: 'box', id: str(b.id), where }; });
        return;
      }
      case 'add-step': {
        const d = E.editorData(k);
        const cur = this.pickedStep();
        const at = cur ? d.steps.findIndex((s) => s.id === cur) + 1 : undefined;
        await this.act('Add Step', async () => { const st = await E.addStep(p, k, at); this.picked = { kind: 'box', id: str(st.products[0].id), where: st.id }; });
        return;
      }
      case 'move-left': case 'move-right': {
        const b = box();
        if (b) await this.act('Move Structure', () => E.moveBox(p, k, str(b.id), cmd === 'move-left' ? -1 : 1), !!E.boxCompound(k, b));
        return;
      }
      case 'step-left': case 'step-right': {
        const st = this.pickedStep();
        if (!st) { this.host.flash('Click a step’s conditions or one of its products first.'); return; }
        await this.act('Move Step', () => E.moveStep(p, k, st, cmd === 'step-left' ? -1 : 1), true);
        return;
      }
      case 'remove': {
        const b = box();
        if (!b) return;
        const c = E.boxCompound(k, b);
        const go = await askChoice('Remove Structure', c ? `This removes the box from the scheme; ${this.host.idOf(c)}’s compound page stays on this scheme page (delete it from the tree if not needed).` : 'This removes the box from the scheme; its structure moves to the project Trash and can be restored.', [{ value: 'go', label: 'Remove', primary: true }, { value: 'no', label: 'Cancel' }], 'no');
        if (go !== 'go') return;
        this.picked = null;
        await this.act('Remove Structure', () => E.removeBox(p, k, str(b.id)), !!c);
        return;
      }
      case 'remove-step': {
        const st = this.pickedStep();
        if (!st) { this.host.flash('Click a step’s conditions or one of its products first.'); return; }
        const go = await askChoice('Remove Step', 'The arrow, its conditions and its products go; the products’ structures go to the project’s Trash. Compound pages they showed stay compounds of this scheme page.', [{ value: 'go', label: 'Remove', primary: true }, { value: 'no', label: 'Cancel' }], 'no');
        if (go !== 'go') return;
        this.picked = null;
        await this.act('Remove Step', () => E.removeStep(p, k, st), true);
        return;
      }
      case 'mark-compound': {
        const b = box();
        if (!b) return;
        if (E.boxCompound(k, b)) { this.host.flash('This box is already a compound.'); return; }
        await this.act('Mark as Compound', () => E.markAsCompound(p, k, str(b.id)), true);
        return;
      }
      case 'show-compound': {
        const b = box();
        if (!b) return;
        const shown = new Set(E.allBoxes(k).map(([x]) => str(x.compound)));
        const free = k.children.filter((c) => !shown.has(c.id));
        if (!free.length) { this.host.flash('Every compound of this scheme page is already shown by a box. Mark as Compound makes a new one.'); return; }
        const got = await ask('Show Compound', [{ name: 'c', label: 'Compound', value: free[0].id, options: free.map((c) => ({ value: c.id, label: `${this.host.idOf(c)} ${compoundName(c) || 'unnamed compound'}` })) }], { ok: 'Show', note: 'The box shows the compound’s structure and ID (a compound with no structure takes the box’s).' });
        if (got) await this.act('Show Compound', () => E.linkCompound(p, k, str(b.id), got.c), true);
        return;
      }
      case 'unlink': {
        const b = box();
        if (b && E.boxCompound(k, b)) await this.act('Unlink Compound', () => E.unlinkBox(p, k, str(b.id)), true);
        return;
      }
      case 'open-compound': {
        const b = box();
        const c = b ? E.boxCompound(k, b) : null;
        if (c) this.host.openCompound(c.id); else if (b) this.host.flash('This box isn’t a compound: Mark as Compound gives it a page.');
        return;
      }
      case 'insert-structure': {
        let at = this.picked?.kind === 'step' ? { step: this.picked.id, which: this.picked.which } : null;
        let target = at ? this.conds.get(`${at.step}:${at.which}`) : undefined;
        if (!target) { const st = this.pickedStep(); at = st ? { step: st, which: 'top' as const } : null; target = st ? this.conds.get(`${st}:top`) : undefined; }
        if (!target || !at) { this.host.flash('Click in the conditions above or under an arrow first.'); return; }
        const where = at;
        this.host.editStructure(null, 'Structure in the conditions', (got) => {
          if (!got || !got.atoms.length) return;
          const m = this.host.molfileOf(got);
          if (!m.molblock) { this.host.flash(m.problem ?? 'The drawing could not be read as a structure.'); return; }
          void (async () => {
            let stale = false, later: unknown = null;
            // (the stored structure and the conditions that show it are one step of Undo)
            await pictureStep(p.folder, (f) => this.step('Insert Structure', f), async () => {
              // (the strip can have been drawn again, or the step removed, while the structure was drawn)
              const into = this.conds.get(`${where.step}:${where.which}`);
              const st = E.findStep(k, where.step);
              if (!into || !st) throw new Error('its arrow is no longer in the scheme.');
              const before = st[where.which];
              // (this page itself drawn anew meanwhile: its box is no longer the one shown, so the structure goes after the conditions saved)
              let box = into, was = '', text: string | null = null;
              try {
                await E.insertInlineStructure(p, k, where.step, where.which, m.molblock!, (sid) => {
                  const svg = this.picture(m.molblock!);
                  if (svg) this.inlinePics.set(sid, sized(svg, this.layout.cond_structure_pct / 100 * 0.75));
                  box = this.conds.get(`${where.step}:${where.which}`) ?? into;
                  if (!box.el.isConnected) { stale = true; return `${E.findStep(k, where.step)?.[where.which] ?? ''}@struct{${sid}}`; }
                  was = box.text;
                  return text = box.insertRef(STRUCT + sid, false);
                }, () => text !== null && box.text !== text);
              } catch (e) {
                if (text === null) throw e;
                // (typed in meanwhile: what is in the box, with the structure, is saved later, so its file and the step stay)
                // (refused over another program's change: not until something more is typed, or it would replace that)
                if (box.text !== text) { if (e instanceof ChangedOutsideError) savedWhenTypedIn(box); else box.unsaved(); later = e; return; }
                const now = E.findStep(k, where.step)?.[where.which];
                // (nothing typed before: the conditions as they are now, another program's when it changed them)
                box.set(was === before && now !== undefined ? now : was);
                // (typed before and not saved yet: saved with what is typed next, or when the box is left)
                if (was !== before && was !== now) {
                  // (refused over another program's change: not until something is typed, or leaving the box would replace that)
                  if (e instanceof ChangedOutsideError) savedWhenTypedIn(box); else box.unsaved();
                }
                throw e;
              }
            });
            if (later) throw later;
            if (stale) this.host.redraw(); else await this.drawPreview();
            if (m.notes?.length) this.host.flash(m.notes.join(' '), 8000);
          })().catch((e) => this.host.flash(`The structure could not be added: ${e instanceof Error ? e.message : String(e)}`));
        });
        return;
      }
      case 'align': {
        const pk = this.picked;
        if (pk?.kind !== 'step') { this.host.flash('Click in the conditions above or under an arrow first.'); return; }
        const key = `${pk.id}:${pk.which}`, from = this.conds.get(key)?.el, place = from ? selectionIn(from) : null;
        await this.act('Align Conditions', () => E.setConditionsAlign(p, k, pk.id, pk.which, (arg as '' | 'left' | 'center' | 'right')));
        // (not when something else was clicked meanwhile: that stays selected)
        const at = this.picked;
        if (at?.kind === 'step' && at.id === pk.id && at.which === pk.which) {
          const box = this.conds.get(key)?.el;
          box?.focus();
          if (box && place) putSelection(box, place);
        }
        return;
      }
      case 'layout': await this.layoutWindow(); return;
    }
  }

  /** Scheme ▸ Layout: every layout setting of this scheme, with the scheme drawn again as they change; or the project's defaults. */
  private async layoutWindow(): Promise<void> {
    const p = this.p, k = this.k;
    const now = this.layout;
    const fields: Field[] = [
      ...schemeLayoutFields(now),
      { name: 'scope', label: 'Use for', value: 'scheme', options: [{ value: 'scheme', label: 'This scheme' }, { value: 'project', label: 'Every scheme of the project (its defaults)' }] },
    ];
    const read = readSchemeLayout;
    const got = await ask('Scheme Layout', fields, { ok: 'Apply', preview: { title: 'As it prints', below: true, draw: (v) => { const box = el('div', 'si-scheme-preview'); void this.drawPreview({ ...now, ...read(v) }, box); return box; } } });
    if (!got) return;
    const values = { ...now, ...read(got) };
    await this.act('Scheme Layout', async () => {
      if (got.scope === 'project') {
        await E.setProjectLayout(p, values);
        // this scheme follows the project's defaults now
        await E.setSchemeLayout(p, k, values);
      } else await E.setSchemeLayout(p, k, values);
    });
  }
}

const ALIGN_OPTS = [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }];

/** Scheme ▸ Layout's settings (and Project Settings ▸ Schemes'), filled from `now`. */
export function schemeLayoutFields(now: SchemeLayout): Field[] {
  return [
    { name: 'h1', label: 'Text', value: '', type: 'heading' },
    { name: 'cond_size_pt', label: 'Conditions text size', value: String(now.cond_size_pt), type: 'number', unit: 'pt', min: 5, max: 20, step: 0.5, help: 'The conditions above and under the arrows; the IDs are 1 pt larger (bold).' },
    { name: 'top_align', label: 'Conditions above the arrow', value: now.top_align, options: ALIGN_OPTS },
    { name: 'bottom_align', label: 'Conditions under the arrow', value: now.bottom_align, options: ALIGN_OPTS },
    { name: 'cond_structure_pct', label: 'Structures in the conditions', value: String(now.cond_structure_pct), type: 'number', unit: '% of the scheme’s structures', min: 10, max: 300, step: 5, help: 'Structures put in the conditions (Insert Structure) are drawn this much of the size of the scheme’s own structures, over the text above the arrow or under the text below it. Chemweave starts at 70 %.' },
    { name: 'h2', label: 'Arrows and spacing', value: '', type: 'heading', help: 'The arrows’ line width and heads, and the structures’ bonds and labels, follow the project’s drawing style (Project Settings ▸ Structures).' },
    { name: 'arrow_before_mm', label: 'Arrow before the text', value: String(now.arrow_before_mm), type: 'number', unit: 'mm', min: 0, max: 50, step: 0.5 },
    { name: 'arrow_after_mm', label: 'Arrow after the text (head)', value: String(now.arrow_after_mm), type: 'number', unit: 'mm', min: 0, max: 50, step: 0.5 },
    { name: 'arrow_min_mm', label: 'Shortest arrow', value: String(now.arrow_min_mm), type: 'number', unit: 'mm', min: 2, max: 150, step: 1 },
    { name: 'gap_mm', label: 'Gap between structures, + and arrows', value: String(now.gap_mm), type: 'number', unit: 'mm', min: 0, max: 20, step: 0.2 },
    { name: 'h3', label: 'IDs and yields', value: '', type: 'heading' },
    { name: 'align_ids', label: 'Align Row IDs', value: String(now.align_ids), type: 'checkbox', help: 'Every ID of a row on one line, under its lowest structure; otherwise each ID sits right under its structure.' },
    { name: 'yields', label: 'Yields', value: now.yields, options: [{ value: 'product', label: 'Under each product' }, { value: 'conditions', label: 'Under the step’s conditions' }, { value: 'none', label: 'Not printed' }] },
    { name: 'h4', label: 'Page', value: '', type: 'heading' },
    { name: 'scale_pct', label: 'Size', value: String(now.scale_pct), type: 'number', unit: '%', min: 20, max: 300, step: 5 },
    { name: 'fit', label: 'Too wide for the page', value: now.fit, options: [{ value: 'wrap', label: 'Start a new row at an arrow' }, { value: 'shrink', label: 'Shrink it to one line' }] },
    { name: 'show_label', label: 'Print “Scheme S1. Name” under it', value: String(now.show_label), type: 'checkbox', help: 'Numbered with the SI’s schemes and listed; off by default, as a data section’s scheme stands alone.' },
  ];
}

/** The layout values typed into those settings. */
export function readSchemeLayout(v: Record<string, string>): Partial<SchemeLayout> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(SCHEME_DEFAULTS) as (keyof SchemeLayout)[]) {
    const x = v[key];
    if (x === undefined) continue;
    const def = SCHEME_DEFAULTS[key];
    // (a number box left empty, or holding no number, keeps the value it had rather than becoming 0)
    if (typeof def === 'number' && (!x.trim() || !Number.isFinite(Number(x)))) continue;
    out[key] = typeof def === 'boolean' ? x === 'true' : typeof def === 'number' ? Number(x) : x;
  }
  return out as Partial<SchemeLayout>;
}
