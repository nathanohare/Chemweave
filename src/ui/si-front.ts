// An SI project's front matter (SPEC §13k.4), on the project's own page: the cover page (its
// heading, the title, authors with the marks of their notes and who is corresponding, the
// author notes (affiliations or notes such as "contributed equally") and an extra text; its
// spacing is on the ribbon's Cover Page tab), the table of contents (its title and what it
// lists) and the text block (General Information unless its heading is changed). Kept in project.json
// and front/*.txt as SI Assistant keeps them.

import { savingField } from '../editor/field-keys';
import { ChangedOutsideError, type Json, type SiProject } from '../si/project';
import { COVER_HEADINGS } from '../si/compile-doc';
import { COVER_GAP_KEYS, COVER_GAP_LABELS, TOC_LIST_LABELS, TOC_TREE, coverGaps, textBlockName, storeCoverGaps, storeTocLists, tocLists, type TocLists } from '../si/front-layout';
import { SiRichBox } from './si-rich';
import { frontSrc } from '../si/source-map';
import { addInfo } from './info-tip';

export interface SiFrontHost {
  project: SiProject;
  flash(msg: string, ms?: number): void;
  label(ref: string): string;
  mentionable(): { id: string; label: string; text: string }[];
  /** Saved: the tab's name follows the title. */
  titleChanged(): void;
  /** Draw the page again (an author or author note added, moved or taken off). */
  redraw(): void;
  /** Another program changed what `box` could not save: the person is asked whose version stays. */
  whose?(e: ChangedOutsideError, box: SiRichBox): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const dict = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const rows = (v: unknown): Json[] => (Array.isArray(v) ? v.filter((x): x is Json => !!x && typeof x === 'object' && !Array.isArray(x)) : []);

export class SiFrontPage {
  readonly el = el('div', 'si-front');
  readonly boxes: SiRichBox[] = [];
  /** The cover page's spacing boxes, shown in the ribbon's Cover Page tab (SiMode puts them there). */
  readonly coverSpacing = el('div', 'rb-row si-cover-spacing');

  constructor(private host: SiFrontHost) { this.build(); }

  private get p(): SiProject { return this.host.project; }
  private get s(): Json { return this.p.settings; }

  /** The page's saves, one after another (never rejected). */
  private pending: Promise<void> = Promise.resolve();
  private flushers: (() => void)[] = [];
  private track(f: () => Promise<unknown>): Promise<void> {
    this.pending = this.pending.then(f).then(() => {}, () => {});
    return this.pending;
  }

  /** Done when every save of this page so far has been written (what is still being typed in a box is left there). */
  settled(): Promise<void> { return this.pending; }

  /** What is typed in a box that still has the keys is saved; done when every save of this page has been written. */
  commit(): Promise<void> {
    for (const f of this.flushers) f();
    return this.pending;
  }

  /**
   * An author or affiliation moved or taken off, and the page drawn again once saved. The buttons
   * of the page as it was stay live until then: a second click is not another move or removal.
   */
  private listEdit(change: () => void): void {
    if (this.listBusy) return;
    this.listBusy = true;
    change();
    void this.save(true).then(() => { this.listBusy = false; });
  }
  private listBusy = false;

  private notSaved(box: SiRichBox, e: unknown): void {
    box.unsaved();
    if (e instanceof ChangedOutsideError && this.host.whose) { this.host.whose(e, box); return; }
    this.host.flash(`Not saved: ${e instanceof Error ? e.message : String(e)}`);
  }

  private save(redraw = false): Promise<void> {
    return this.track(async () => {
      try { await this.p.saveSettings(); } catch (e) {
        this.host.flash(`The change could not be saved: ${e instanceof Error ? e.message : String(e)}`, 8000);
        // (the page shows what is saved)
        if (e instanceof ChangedOutsideError) redraw = true;
      }
      if (redraw) this.host.redraw();
    });
  }

  /** A text box saved as it is typed in (0.7 s after the last key, so the live preview follows it) and as you leave it. */
  private input(value: string, placeholder: string, label: string, save: (v: string) => void, cls = ''): HTMLInputElement {
    const i = el('input', cls);
    i.value = value;
    i.placeholder = placeholder;
    i.setAttribute('aria-label', label);
    let last = i.value;
    let timer = 0;
    const flush = (): void => { clearTimeout(timer); timer = 0; if (i.value === last) return; last = i.value; savingField(i); save(i.value.trim()); };
    i.addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(flush, 700); });
    i.addEventListener('change', flush);
    this.flushers.push(flush);
    return i;
  }

  /** A number box (points) saved as it is typed in and as you leave it; an empty or unreadable box is put back. */
  private number(value: number, label: string, save: (v: number) => void): HTMLInputElement {
    const i = el('input', 'si-front-num');
    i.type = 'number';
    i.min = '0';
    i.max = '400';
    i.step = '1';
    i.value = String(value);
    i.disabled = this.p.readOnly;
    i.setAttribute('aria-label', `${label} (points)`);
    let last = i.value;
    let timer = 0;
    const flush = (): void => {
      clearTimeout(timer);
      timer = 0;
      if (i.value === last) return;
      const v = Number(i.value);
      if (i.value.trim() === '' || !Number.isFinite(v) || v < 0) { i.value = last; return; }
      // (more than the most is put back as the most, in the box as well as in the file)
      i.value = String(Math.min(400, v));
      last = i.value;
      savingField(i);
      save(Math.min(400, v));
    };
    i.addEventListener('input', () => { clearTimeout(timer); timer = window.setTimeout(flush, 700); });
    i.addEventListener('change', flush);
    this.flushers.push(flush);
    return i;
  }

  /** "+ Add Author" under a list (the same as Insert ▸ Author). */
  private addButton(text: string, act: () => void): HTMLButtonElement {
    const b = el('button', 'si-link si-front-add', `+ ${text}`);
    b.type = 'button';
    b.disabled = this.p.readOnly;
    b.addEventListener('click', act);
    return b;
  }

  private mini(text: string, title: string, act: () => void, disabled = false): HTMLButtonElement {
    const b = el('button', 'si-mini', text);
    b.type = 'button';
    b.title = title;
    b.disabled = disabled;
    b.addEventListener('click', act);
    return b;
  }

  private build(): void {
    const p = this.p;
    // ---- the cover page (its spacing is on the ribbon's Cover Page tab: coverSpacing)
    const cover = el('div', 'si-card si-front-cover');
    cover.append(el('h3', 'si-sub', 'Cover page'));
    const grid = el('div', 'si-front-grid');
    const coverSet = dict(this.s.cover);
    const auto = COVER_HEADINGS[str(this.s.journal_style)] ?? 'Supporting Information';
    grid.append(el('span', 'si-front-lab', 'Heading'), this.input(str(coverSet.heading), auto, 'Cover heading', (v) => {
      const c = { ...dict(this.s.cover) };
      if (v && v !== auto) c.heading = v; else delete c.heading;
      if (Object.keys(c).length) this.s.cover = c; else delete this.s.cover;
      void this.save();
    }));
    grid.append(el('span', 'si-front-lab', 'Title'), this.input(str(this.s.title), 'The title of the paper', 'Title', (v) => { this.s.title = v; void this.save().then(() => this.host.titleChanged()); }, 'si-front-title'));
    cover.append(grid);
    // the space above the heading and after each part, in points (SI Assistant gets the nearest single spacing)
    const now = coverGaps(this.s);
    const cols: HTMLElement[] = [];
    COVER_GAP_KEYS.forEach((g, i) => {
      const box = this.number(now[g], COVER_GAP_LABELS[g], (v) => { const all = coverGaps(this.s); all[g] = v; storeCoverGaps(this.s, all); void this.save(); });
      box.classList.add('rb-num');
      const lab = el('label', 'rb-field si-front-gap');
      lab.title = i === 0 ? 'Space above the cover heading, in points (to start it further down the page)' : `Space ${COVER_GAP_LABELS[g].toLowerCase()}, in points`;
      lab.append(el('span', 'si-front-gap-name', COVER_GAP_LABELS[g]), box, 'pt');
      if (i % 2 === 0) cols.push(el('div', 'rb-col'));
      cols[cols.length - 1]!.append(lab);
    });
    this.coverSpacing.append(...cols);

    // authors
    const authors = rows(this.s.authors);
    cover.append(el('div', 'si-front-head', 'Authors'));
    const aList = el('div', 'si-front-list');
    authors.forEach((a, i) => {
      const r = el('div', 'si-front-author');
      const name = this.input(str(a.name), 'Name', `Author ${i + 1}`, (v) => { a.name = v; void this.save(); }, 'si-front-name');
      const affs = this.input((Array.isArray(a.affiliations) ? a.affiliations : []).map(String).join(', '), 'a, b', `Author ${i + 1}'s note marks`, (v) => { a.affiliations = v.split(/[\s,;]+/).filter(Boolean); void this.save(); }, 'si-front-marks');
      affs.title = 'The marks of the author’s notes (as in Author Notes below), printed after the name';
      const corr = el('input');
      corr.type = 'checkbox';
      corr.checked = !!a.corresponding;
      const corrLab = el('label', 'si-part');
      corrLab.title = 'Corresponding author: * after the name, the email printed on the cover';
      corrLab.append(corr, 'Corresponding');
      const email = this.input(str(a.email), 'Email', `Author ${i + 1}'s email`, (v) => { a.email = v; void this.save(); }, 'si-front-email');
      email.hidden = !corr.checked;
      corr.addEventListener('change', () => { a.corresponding = corr.checked; email.hidden = !corr.checked; void this.save(); });
      const up = this.mini('▲', 'Move up', () => this.listEdit(() => { authors.splice(i - 1, 0, ...authors.splice(i, 1)); this.s.authors = authors; }), i === 0);
      const rm = this.mini('✕', 'Remove this author', () => this.listEdit(() => { authors.splice(i, 1); this.s.authors = authors; }));
      r.append(name, affs, corrLab, email, el('span', 'si-fill'), up, rm);
      aList.append(r);
    });
    cover.append(aList, this.addButton('Add Author', () => this.add('author')));

    // author notes: affiliations, "these authors contributed equally", a present address… (kept as SI Assistant's affiliations)
    const affs = rows(this.s.affiliations);
    cover.append(el('div', 'si-front-head', 'Author Notes'));
    const fList = el('div', 'si-front-list');
    affs.forEach((f, i) => {
      const r = el('div', 'si-front-aff');
      const mark = this.input(str(f.marker), 'a', `Author note ${i + 1}'s mark`, (v) => { f.marker = v; void this.save(); }, 'si-front-mark');
      const text = this.input(str(f.text), 'An affiliation, or a note such as “These authors contributed equally.”', `Author note ${i + 1}`, (v) => { f.text = v; void this.save(); }, 'si-front-afftext');
      const up = this.mini('▲', 'Move up', () => this.listEdit(() => { affs.splice(i - 1, 0, ...affs.splice(i, 1)); this.s.affiliations = affs; }), i === 0);
      const rm = this.mini('✕', 'Remove this note', () => this.listEdit(() => { affs.splice(i, 1); this.s.affiliations = affs; }));
      r.append(mark, text, up, rm);
      fList.append(r);
    });
    cover.append(fList, this.addButton('Add Author Note', () => this.add('affiliation')));

    // the cover's extra text
    const extraHead = el('div', 'si-front-head', 'Extra text');
    addInfo(extraHead, 'Printed under the emails on the cover page (a note, a list of contents…).');
    cover.append(extraHead);
    const extra = new SiRichBox('', { label: this.host.label, mentionable: this.host.mentionable, refused: (m) => this.host.flash(m), changed: (v, was) => void this.track(() => p.writeFrontText('cover', v, was).catch((e: unknown) => this.notSaved(extra, e))) }, true, 'Anything else for the cover page (optional)');
    this.boxes.push(extra);
    extra.el.dataset.src = frontSrc('cover');
    void extra.load(p.readFrontText('cover'));
    cover.append(extra.el);
    this.el.append(cover);

    // ---- the table of contents
    const toc = el('div', 'si-card');
    const th = el('h3', 'si-sub', 'Table of contents');
    th.dataset.siToc = '';
    toc.append(th);
    const tg = el('div', 'si-front-grid');
    const tocSet = dict(this.s.toc);
    const setToc = (k: string, v: unknown): void => { this.s.toc = { ...dict(this.s.toc), [k]: v }; void this.save(); };
    tg.append(el('span', 'si-front-lab', 'Title'), this.input(typeof tocSet.title === 'string' ? tocSet.title : 'Table of Contents', 'No title', 'Contents title', (v) => setToc('title', v)));
    // a switch for each kind of heading, as a tree: a child kind is listed only when its parent is (SI Assistant gets the nearest of its depths)
    const lists = el('div', 'si-front-lists');
    const on = tocLists(this.s);
    const ticks = new Map<keyof TocLists, HTMLInputElement>();
    const info = dict(this.s.general_information);
    const blockName = textBlockName(this.s);
    const tick = (k: keyof TocLists, cls: string): HTMLLabelElement => {
      const c = el('input');
      c.type = 'checkbox';
      c.checked = on[k];
      c.addEventListener('change', () => { const l = tocLists(this.s); l[k] = c.checked; storeTocLists(this.s, l); paint(); void this.save(); });
      ticks.set(k, c);
      const lab = el('label', `si-part ${cls}`);
      lab.append(c, k === 'general' ? blockName : TOC_LIST_LABELS[k]);
      if (k === 'general') lab.dataset.siTocBlock = '';
      // (two kinds read "Headings in text": the screen reader hears whose)
      if (k === 'headings') c.setAttribute('aria-label', 'Headings in section text');
      if (k === 'generalHeadings') c.setAttribute('aria-label', 'Headings in the text block');
      return lab;
    };
    const paint = (): void => {
      for (const [parent, kids] of TOC_TREE) {
        const off = !ticks.get(parent)!.checked;
        for (const k of kids) {
          const c = ticks.get(k)!;
          c.disabled = off || this.p.readOnly;
          const lab = c.parentElement!;
          lab.classList.toggle('si-toc-off', off);
          lab.title = off ? `Listed only when ${ticks.get(parent)!.parentElement!.textContent} is listed` : '';
        }
      }
    };
    for (const [parent, kids] of TOC_TREE) {
      lists.append(tick(parent, 'si-toc-parent'));
      const sub = el('div', 'si-toc-kids');
      for (const k of kids) sub.append(tick(k, 'si-toc-kid'));
      lists.append(sub);
    }
    paint();
    const lLab = el('span', 'si-front-lab si-front-top', 'Lists');
    addInfo(lLab, 'Headings included in the table of contents. Indented items are listed only when their parent is checked: a subsection cannot appear without its parent section. Headings in text are headings typed inside a section or the text block.');
    tg.append(lLab, lists);
    const linkTick = el('input');
    linkTick.type = 'checkbox';
    linkTick.checked = tocSet.links !== false;
    linkTick.addEventListener('change', () => { const t = { ...dict(this.s.toc) }; if (linkTick.checked) delete t.links; else t.links = false; this.s.toc = t; void this.save(); });
    const linkLab = el('label', 'si-part');
    linkLab.append(linkTick, 'Link to sections');
    const lkLab = el('span', 'si-front-lab', 'Links');
    addInfo(lkLab, 'Each line of the table of contents links to its heading, in Chemweave (Ctrl+click), the PDF and the Word file. Turn it off for plain lines.');
    tg.append(lkLab, linkLab);
    toc.append(tg);
    this.el.append(toc);

    // ---- the text block (General Information by default: its heading names it)
    const gi = el('div', 'si-card');
    const gh = el('h3', 'si-sub', 'Text block');
    addInfo(gh, 'Printed after the table of contents, before the first section: materials, instruments and general methods, or anything else. Its heading names it; leave the heading empty to print the text without one. Mention compounds with @ and cite references as in other texts.');
    gi.append(gh);
    const gg = el('div', 'si-front-grid');
    gg.append(el('span', 'si-front-lab', 'Heading'), this.input(info.heading === undefined ? 'General Information' : str(info.heading), 'No heading', 'Text block heading', (v) => {
      const g = { ...dict(this.s.general_information) };
      if (v === 'General Information') delete g.heading; else g.heading = v;
      if (Object.keys(g).length) this.s.general_information = g; else delete this.s.general_information;
      // (the contents' switch for it is named by its heading)
      const lab = lists.querySelector<HTMLElement>('[data-si-toc-block]');
      if (lab?.lastChild) lab.lastChild.textContent = v || 'Text block';
      paint();
      void this.save();
    }));
    gi.append(gg);
    const text = new SiRichBox('', { label: this.host.label, mentionable: this.host.mentionable, refused: (m) => this.host.flash(m), changed: (v, was) => void this.track(() => p.writeFrontText('general', v, was).catch((e: unknown) => this.notSaved(text, e))) }, true, 'Materials, instruments and general methods…');
    this.boxes.push(text);
    text.el.dataset.src = frontSrc('general');
    void text.load(p.readFrontText('general'));
    gi.append(text.el);
    this.el.append(gi);
  }

  /** Insert ▸ Author or Author Note: a new row at the end, its first box ready to type in. */
  add(what: 'author' | 'affiliation'): void {
    if (what === 'author') {
      const list = rows(this.s.authors);
      const firstAff = str(rows(this.s.affiliations)[0]?.marker);
      list.push({ name: '', affiliations: firstAff ? [firstAff] : [], corresponding: false, email: '' });
      this.s.authors = list;
    } else {
      const list = rows(this.s.affiliations);
      const used = new Set(list.map((a) => str(a.marker)));
      const marker = [...'abcdefghijklmnopqrstuvwxyz'].find((m) => !used.has(m)) ?? '';
      list.push({ marker, text: '' });
      this.s.affiliations = list;
    }
    void this.save(true).then(() => {
      const sel = what === 'author' ? '.si-front-author:last-child .si-front-name' : '.si-front-aff:last-child .si-front-afftext';
      document.querySelector<HTMLInputElement>(`#si-pane ${sel}`)?.focus();
    });
  }
}
