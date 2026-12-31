// The Find and Replace box of Document mode (Ctrl+F, Ctrl+H): it floats over the top right of
// the pages, lights up every place the words are found, steps through them, and replaces one or
// all of them, optionally changing how they look (make every CH2Cl2 a formula, every "in vacuo"
// italic). Every replacement is one step to undo.

import type { DocFile } from '../document/doc-file';
import { OBJECT_CHAR } from '../document/document';
import { trackFormattingIn, trackingFormatting } from '../document/revisions';
import type { TextRun } from '../model';
import * as rt from '../richtext';
import { type Skip, findIn, findToReplace, lookPatch, replaceRanges, trackedReplaceRanges, type FindOptions, type ReplaceLook } from '../document/find';
import { fieldKeepsUndo, historyKeys, isTypingField, settleField } from '../editor/field-keys';
import { byText, changeCells, flatText, type CellPlace, type OwnText, type TextPlace } from '../document/flat-text';
import { addInfo } from './info-tip';

export interface DocFindHost {
  file(): DocFile | null;
  /** Put the keyboard back in the document. */
  focus(): void;
  flash(msg: string, ms?: number): void;
  /** The found places changed (draw them). */
  redraw(): void;
  /** A found place was just selected (Enter, ↑ or ↓, or typing what to find): bring it into view, if the host doesn't by itself. */
  found?(): void;
  /**
   * Finding in the cells of tables too, for a host that can type into them: select a found place,
   * in the text or in a cell. (Without it, only the document's own text is searched.)
   */
  select?(place: TextPlace): void;
  /** The cell typed into, when it is one, and what is selected in it. */
  inCell?(): Required<TextPlace> | null;
  /** Stop typing into a cell or a box, before a change to the whole document. */
  settle?(): void;
  /** Words were just replaced in the document's text (one step of Undo). */
  changed?(): void;
}

const LOOKS: { key: keyof ReplaceLook; label: string; title: string }[] = [
  { key: 'formula', label: 'CH₂', title: 'Chemical formula: numbers as subscripts, charges as superscripts (CH₂Cl₂)' },
  { key: 'bold', label: '<b>B</b>', title: 'Bold' },
  { key: 'italic', label: '<i>I</i>', title: 'Italic' },
  { key: 'underline', label: '<u>U</u>', title: 'Underline' },
  { key: 'sub', label: 'x₂', title: 'Subscript' },
  { key: 'sup', label: 'x²', title: 'Superscript' },
  { key: 'plain', label: 'Plain', title: 'Remove bold, italic, underline, subscript, superscript and formula first' },
];
/** These each set where characters sit, so choosing one turns the others off. */
const POSITION: (keyof ReplaceLook)[] = ['formula', 'sub', 'sup'];

export class DocFind {
  readonly el: HTMLDivElement;
  /** The places found in the document's own text, in order. */
  hits: [number, number][] = [];
  /** The places found in the cells of its tables. */
  cellHits: (CellPlace & { start: number; end: number })[] = [];
  /** All of them, in the order they are read (places in the document's words, its cells' with them: see flat-text). */
  private places: [number, number][] = [];
  private look: ReplaceLook = {};
  /** Where the caret was when the box opened: typing finds the first place from there. */
  private origin = 0;
  private findBox: HTMLInputElement;
  private withBox: HTMLInputElement;
  private countEl: HTMLElement;
  private replaceEl: HTMLElement;
  private toggleEl: HTMLButtonElement;

  /** Finding only: no Replace row, and Ctrl+H does nothing. */
  private findOnly: boolean;
  /** Replacing done by the host (SI mode's Live Preview writes the fields the words come from): no look buttons. */
  private replacer: ((ranges: [number, number][], with_: string, also?: string) => Promise<number>) | null;
  /** The host's text shown is its stored text again (false: it said why not). */
  private ready: () => Promise<boolean>;
  /** Something was replaced since the box opened: Undo puts it back from here too. */
  private replaced = false;
  /** A replacement was made: what the boxes hold was used, so Undo is the text's until something is typed in them. */
  private didReplace(): void {
    this.replaced = true;
    settleField(this.findBox);
    settleField(this.withBox);
  }
  /** A host Replace is under way: another waits for it, never acting on text it has changed. */
  private busy = false;

  constructor(parent: HTMLElement, private host: DocFindHost, opts: { findOnly?: boolean; replace?: (ranges: [number, number][], with_: string, also?: string) => Promise<number>; ready?: () => Promise<boolean> } = {}) {
    this.findOnly = !!opts.findOnly;
    this.replacer = opts.replace ?? null;
    this.ready = opts.ready ?? (async () => true);
    const el = document.createElement('div');
    el.className = 'doc-find';
    el.setAttribute('role', 'search');
    el.hidden = true;
    el.innerHTML = `
      <div class="df-row">
        <button type="button" class="df-toggle" data-act="toggle" title="Show or hide Replace (Ctrl+H)" aria-expanded="false">›</button>
        <input type="search" class="df-find" placeholder="Find" aria-label="Find in the document" spellcheck="false" />
        <span class="df-count muted" aria-live="polite"></span>
        <button type="button" data-act="prev" title="The one before (Shift+Enter)">↑</button>
        <button type="button" data-act="next" title="The next one (Enter)">↓</button>
        <button type="button" data-act="close" title="Close (Esc)">×</button>
      </div>
      <div class="df-row df-opts">
        <label class="check small"><input type="checkbox" class="df-case" /> Match case</label>
        <label class="check small"><input type="checkbox" class="df-word" /> Whole words</label>
      </div>
      <div class="df-replace" hidden>
        <div class="df-row">
          <input type="text" class="df-with" placeholder="Replace with" aria-label="Replace with" spellcheck="false" />
          <button type="button" data-act="one" title="Replace this one and go to the next (Enter in this box)">Replace</button>
          <button type="button" data-act="all" title="Replace every one (one step to undo)">Replace All</button>
        </div>
        <div class="df-row df-look" role="group" aria-label="Replacement formatting">
          <span class="muted">Make it</span>
          ${LOOKS.map((l) => `<button type="button" data-look="${l.key}" aria-pressed="false" title="${l.title}">${l.label}</button>`).join('')}
        </div>
      </div>`;
    parent.append(el);
    this.el = el;
    this.findBox = el.querySelector('.df-find')!;
    this.withBox = el.querySelector('.df-with')!;
    this.countEl = el.querySelector('.df-count')!;
    this.replaceEl = el.querySelector('.df-replace')!;
    this.toggleEl = el.querySelector('.df-toggle')!;
    if (this.findOnly) { this.toggleEl.remove(); this.replaceEl.remove(); }
    if (this.replacer) el.querySelector('.df-look')?.remove();
    else addInfo(el.querySelector('.df-look > span'), 'Leave “Replace with” empty to change only the formatting of matched text.');

    this.findBox.addEventListener('input', () => { this.refresh(); this.go(0); });
    for (const c of el.querySelectorAll<HTMLInputElement>('input[type=checkbox]')) c.addEventListener('change', () => { this.refresh(); this.go(0); });
    el.addEventListener('keydown', (e) => this.key(e));
    // a press on a blank part leaves the keys in the bar (in the Find box if they were elsewhere), so typing, Escape and Ctrl+V still have a place to go
    el.addEventListener('mousedown', (e) => {
      if ((e.target as HTMLElement).closest('button, input, select, textarea, label, a, [tabindex]')) return;
      e.preventDefault();
      if (!el.contains(document.activeElement)) this.findBox.focus();
    });
    el.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b) return;
      const look = b.dataset.look as keyof ReplaceLook | undefined;
      if (look) { this.toggleLook(look); this.withBox.focus(); return; }
      switch (b.dataset.act) {
        case 'toggle': this.showReplace(!!this.replaceEl.hidden); break;
        case 'prev': this.go(-1); break;
        case 'next': this.go(1); break;
        case 'close': this.close(); break;
        case 'one': this.replaceOne(); break;
        case 'all': this.replaceAll(); break;
      }
    });
  }

  get open(): boolean {
    return !this.el.hidden;
  }

  /** Ctrl+F (find) or Ctrl+H (find and replace). Short selected text becomes what is looked for. */
  show(replace: boolean): void {
    const f = this.host.file();
    if (!f) return;
    // (what is selected in the table cell typed into, when it is one that is searched)
    const ed = this.host.inCell?.() ? f.textEd : f.ed;
    const sel = ed.text.slice(ed.start, ed.end);
    if (sel && sel.length <= 80 && !sel.includes('\n') && !sel.includes(OBJECT_CHAR)) this.findBox.value = sel;
    this.origin = this.spot(f)[0];
    if (this.el.hidden) this.replaced = false;
    this.el.hidden = false;
    if (replace) this.showReplace(true);
    this.refresh();
    this.findBox.focus();
    this.findBox.select();
  }

  /** Hide the box (and put the keyboard back in the document, unless another tab is coming). */
  close(focus = true): void {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.hits = [];
    this.cellHits = [];
    this.places = [];
    this.host.redraw();
    if (focus) this.host.focus();
  }

  private showReplace(on: boolean): void {
    if (this.findOnly) return;
    this.replaceEl.hidden = !on;
    this.toggleEl.setAttribute('aria-expanded', String(on));
    this.toggleEl.textContent = on ? '⌄' : '›';
    if (on && this.open) this.withBox.focus();
  }

  private options(): FindOptions {
    return {
      matchCase: this.el.querySelector<HTMLInputElement>('.df-case')!.checked,
      wholeWord: this.el.querySelector<HTMLInputElement>('.df-word')!.checked,
    };
  }

  /** Look again (the words or the text changed). */
  refresh(): void {
    const f = this.host.file();
    this.hits = [];
    this.cellHits = [];
    this.places = [];
    if (f && this.open) {
      if (this.host.select) {
        const flat = flatText(f.t);
        this.places = findIn(flat.runs, flat.text, this.findBox.value, this.options(), f.ed.isAnchor);
        for (const [a, b] of this.places) {
          const { cell, start, end } = flat.placeOf(a, b);
          if (cell) this.cellHits.push({ ...cell, start, end }); else this.hits.push([start, end]);
        }
      } else this.places = this.hits = findIn(f.t.runs, f.ed.text, this.findBox.value, this.options(), f.ed.isAnchor);
    }
    this.showCount();
    this.host.redraw();
  }

  /** What is selected now (in the text, or in the cell typed into), as places in the words searched. */
  private spot(f: DocFile): [number, number] {
    const c = this.host.inCell?.();
    if (!this.host.select) return [f.ed.start, f.ed.end];
    const flat = flatText(f.t);
    if (c) return [flat.at(c.cell, c.start), flat.at(c.cell, c.end)];
    return [flat.at(null, f.ed.start), flat.at(null, f.ed.end)];
  }

  /** The found place that is selected now, if any. */
  private current(): number {
    const f = this.host.file();
    if (!f) return -1;
    const [start, end] = this.spot(f);
    return this.places.findIndex(([a, b]) => a === start && b === end);
  }

  /** Select a found place. */
  private pick(i: number): void {
    const f = this.host.file();
    if (!f) return;
    const [a, b] = this.places[i];
    if (this.host.select) this.host.select(flatText(f.t).placeOf(a, b)); else f.ed.select(a, b);
  }

  showCount(): void {
    if (!this.findBox.value) { this.countEl.textContent = ''; return; }
    const n = this.places.length, i = this.current();
    this.countEl.textContent = !n ? 'Not found' : i >= 0 ? `${i + 1} of ${n}` : `${n} found`;
  }

  /** Select the next (1) or previous (-1) place, or (0) the first from where the box opened. */
  go(dir: -1 | 0 | 1): void {
    const f = this.host.file();
    const h = this.places, n = h.length;
    if (!f || !n) { this.showCount(); return; }
    const [start, end] = this.spot(f);
    const cur = this.current();
    let i: number;
    if (dir === 0) i = cur >= 0 ? cur : Math.max(0, h.findIndex(([a]) => a >= this.origin));
    else if (cur >= 0) i = (cur + dir + n) % n;
    else if (dir > 0) i = Math.max(0, h.findIndex(([a]) => a >= end));
    else { const j = h.map(([, b]) => b <= start).lastIndexOf(true); i = j >= 0 ? j : n - 1; }
    this.pick(i);
    this.showCount();
    this.host.found?.();
  }

  private toggleLook(key: keyof ReplaceLook): void {
    const on = !this.look[key];
    this.look = { ...this.look, [key]: on || undefined };
    if (on && POSITION.includes(key)) for (const k of POSITION) if (k !== key) delete this.look[k];
    for (const b of this.el.querySelectorAll<HTMLButtonElement>('[data-look]')) b.setAttribute('aria-pressed', String(!!this.look[b.dataset.look as keyof ReplaceLook]));
  }

  /** A change of look only (no replacement text), marked as a formatting change when changes are tracked and so are formatting changes (as formatting by hand is). */
  private formatTracked(before: TextRun[], after: TextRun[], hits: [number, number][], keep: boolean): TextRun[] {
    const who = keep && trackingFormatting() ? this.host.file()?.ed.track?.() : null;
    return who ? trackFormattingIn(before, after, hits, who) : after;
  }

  /** A text (the document's own, or a cell's) with places in it replaced, and where the text after the last of them now starts. */
  private replacedIn<T extends OwnText>(t: T, hits: [number, number][], with_: string): { t: T; after: number } {
    const f = this.host.file()!;
    const keep = !with_ && lookPatch(this.look) !== null;
    const who = keep ? null : f.ed.track?.();
    if (who) {
      // tracked: the old words stay, struck through, with the new ones after them
      const got = trackedReplaceRanges(t, hits, with_, this.look, f.ed.defaults, who, f.ed.isAnchor);
      return { t: got.t, after: got.caret };
    }
    const runs = this.formatTracked(t.runs, replaceRanges(t.runs, hits, with_, this.look, f.ed.defaults, f.ed.isAnchor), hits, keep);
    const [a, b] = hits[0];
    return { t: { ...t, runs }, after: keep ? b : a + with_.length };
  }

  /** Replace the selected place, then go to the next. */
  private replaceOne(): void {
    if (this.findOnly) return;
    const f = this.host.file();
    if (!f) return;
    if (this.replacer) { void this.hostReplace(false); return; }
    const i = this.current();
    if (i < 0) { this.go(1); return; }
    // (finishing the word last typed in a cell can change the text: the places are then found again)
    this.host.settle?.();
    if (!this.places[i]) return;
    const at: TextPlace = this.host.select ? flatText(f.t).placeOf(...this.places[i]) : { start: this.places[i][0], end: this.places[i][1] };
    const was = f.t, with_ = this.withBox.value;
    let after = 0;
    if (at.cell) {
      const next = changeCells(f.t, [at.cell], (x) => { const got = this.replacedIn(x, [[at.start, at.end]], with_); after = got.after; return got.t; });
      f.ed.update(next, 'Replace');
    } else {
      const got = this.replacedIn(f.t, [[at.start, at.end]], with_);
      after = got.after;
      f.ed.update(got.t, 'Replace', after, after);
    }
    if (f.t !== was) this.didReplace();
    this.host.changed?.();
    // the text changed (not in a protected document), so the places were found again; go to the next one from here
    this.refresh();
    if (f.t === was) return;
    if (this.host.select) after = flatText(f.t).at(at.cell, after);
    const h = this.places;
    if (!h.length) return;
    this.pick(Math.max(0, h.findIndex(([x]) => x >= after)));
    this.showCount();
  }

  /**
   * Replace done by the host, which writes where the words come from: the text is looked at again
   * once it shows what is stored (before and after), and one Replace at a time.
   */
  private async hostReplace(all: boolean): Promise<void> {
    if (this.busy || !this.replacer) return;
    this.busy = true;
    try {
      if (!(await this.ready())) return;
      this.refresh();
      const f = this.host.file();
      if (!f || !this.hits.length) { this.host.flash('Nothing to replace: no matches found.'); return; }
      const with_ = this.withBox.value;
      if (all) {
        const { hits, left } = this.toReplace(f.t.runs, f.ed.text, f.ed.isAnchor);
        if (!hits.length) { this.host.flash(`Nothing replaced. ${left}`, 6000); return; }
        const n = await this.replacer(hits, with_, left);
        if (n) this.didReplace();
        await this.ready();
        this.refresh();
        // (the host says so itself, with this, when it left any of these)
        if (left && n === hits.length) this.host.flash(`Replaced ${n === 1 ? 'one match' : `${n} matches`}. ${left}`, 6000);
        return;
      }
      const i = this.current();
      if (i < 0) { this.go(1); return; }
      const [a, b] = this.hits[i];
      const n = await this.replacer([[a, b]], with_);
      if (n) this.didReplace();
      await this.ready();
      this.refresh();
      // the next place from after this one (the text before it is as it was)
      const from = n ? a + with_.length : b;
      const h = this.hits, g = this.host.file()?.ed;
      if (!h.length || !g) return;
      const j = h.findIndex(([x]) => x >= from);
      const k = j >= 0 ? j : 0;
      g.select(h[k][0], h[k][1]);
      this.showCount();
      this.host.found?.();
    } finally {
      this.busy = false;
    }
  }

  /** What Replace All changes, and what to say of the matches it leaves (Replace still changes those, one at a time). */
  private toReplace(runs: TextRun[], text: string, skip?: Skip): { hits: [number, number][]; left: string } {
    const hits = findToReplace(runs, text, this.findBox.value, this.options(), skip);
    // (left: those found that nothing replaced overlaps; both lists are in text order)
    let k = 0;
    const n = this.places.filter(([a, b]) => { while (k < hits.length && hits[k][1] <= a) k++; return !(k < hits.length && hits[k][0] < b); }).length;
    return { hits, left: !n ? '' : `${n === 1 ? 'One match with a raised or lowered letter was' : `${n} matches with raised or lowered letters were`} left as ${n === 1 ? 'it is' : 'they are'}: use Replace to change ${n === 1 ? 'it' : 'them one at a time'}.` };
  }

  private replaceAll(): void {
    if (this.findOnly) return;
    const f = this.host.file();
    if (!f || !this.places.length) { this.host.flash('Nothing to replace: no matches found.'); return; }
    if (this.replacer) { void this.hostReplace(true); return; }
    this.host.settle?.();
    if (!this.places.length) return;
    const flat = this.host.select ? flatText(f.t) : null;
    const { hits, left } = this.toReplace(flat?.runs ?? f.t.runs, flat?.text ?? f.ed.text, f.ed.isAnchor), n = hits.length;
    if (!n) { this.host.flash(`Nothing replaced. ${left}`, 6000); return; }
    const with_ = this.withBox.value;
    const keep = !with_ && lookPatch(this.look) !== null;
    // the places in the text and in the tables' cells, all in one step
    const was = f.t;
    const { body, cells } = flat ? byText(flat, hits, (x) => x, (_x, a, b): [number, number] => [a, b]) : { body: hits, cells: [] };
    const inCells = new Map(cells.map((x) => [x.cell, x.list]));
    let next = changeCells(was, inCells.keys(), (x, cell) => this.replacedIn(x, inCells.get(cell)!, with_).t);
    if (body.length) next = this.replacedIn(next, body, with_).t;
    const at = Math.min(f.ed.start, rt.plainText(next.runs).length);
    f.ed.update(next, 'Replace All', at, at);
    if (f.t !== was) this.didReplace();
    this.host.changed?.();
    this.refresh();
    // (turned away in a protected document, which says so)
    if (f.t === was) return;
    const what = n === 1 ? 'one match' : `${n} matches`, them = n === 1 ? 'it' : 'them';
    const said = `${keep ? 'Changed the style of' : with_ ? 'Replaced' : 'Deleted'} ${what}. Ctrl+Z restores ${them}.`;
    if (left) this.host.flash(`${said} ${left}`, 8000);
    else this.host.flash(said);
  }

  private key(e: KeyboardEvent): void {
    const ctrl = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    // the document's own keys don't act while typing here; Undo and Redo do after a Replace, until something else is typed in the box (main.ts runs them)
    const history = this.replaced ? historyKeys.of(e) : null;
    if (history && !(isTypingField(e.target) && fieldKeepsUndo(e.target, history === 'redo'))) return;
    e.stopPropagation();
    // (Enter and Escape while an input method puts a word together are the word's)
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') { e.preventDefault(); this.close(); return; }
    if (ctrl && k === 'f') { e.preventDefault(); this.findBox.focus(); this.findBox.select(); return; }
    if (ctrl && k === 'h') { e.preventDefault(); this.showReplace(true); return; }
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement) || e.target.type === 'checkbox') return;
    e.preventDefault();
    if (e.target === this.withBox && !this.findOnly) {
      if (ctrl) this.replaceAll();
      else this.replaceOne();
    } else this.go(e.shiftKey ? -1 : 1);
  }
}
