// Help ▸ What's New: every change of an update, in a window that floats beside the work (moved by its
// title bar, sized from its corner). An update can bring hundreds of changes, nearly all of them fixes,
// so they are in groups by area of the app with the groups listed on the left, what was added or
// changed is open, and long lists of fixes start folded with their number showing.

import { CHANGE_TYPES, UNDER_THE_HOOD, bundledVersions, groupChanges, listChanges, mergeVersions, plainText, publishedVersions, versionsSince, type Change, type ChangeGroup, type ChangeType, type VersionNotes } from '../whats-new';
import { compareVersions } from '../updates';
import { dragByHead, keepOnScreen, listByRoom } from './window-drag';
import { onFootChange } from './float-box';
import { scrollToItem } from './motion';
import { windowOpened } from './window-open';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const button = (cls: string, text: string, fn: () => void): HTMLButtonElement => {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
};

/** The least height it is given (its min-height in app.css). */
const LEAST_H = 240;
/** An update of up to this many changes opens with all of them showing. */
export const SMALL_UPDATE = 40;
/** A list of fixes longer than this starts folded in a larger update. */
export const FEW_FIXES = 5;
/** How long the typing pauses before a search, in milliseconds. */
export const SEARCH_WAIT = 120;
/** The most a search shows of each list, until the rest is asked for: a letter can match thousands of changes. */
export const SEARCH_SHOWS = 50;
/** The value of All Versions in the Changes Since list: every version is newer. */
const EVERY = '0';
/** The value of Older Versions… in the Changes Since list. */
const OLDER = 'older';

const typeName = (t: string): string => (t === UNDER_THE_HOOD ? 'Under the Hood' : t);
const plural = (n: number, what: string): string => `${n.toLocaleString('en-US')} ${what}${n === 1 ? '' : 's'}`;
const shortDate = (d: string): string => {
  const t = /^\d{4}-\d\d-\d\d$/.test(d) ? new Date(`${d}T12:00:00Z`) : null;
  return t && !Number.isNaN(+t) ? t.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '';
};

export interface WhatsNewAsk {
  /** The newest version to show: the one running, or the one an update offers. '' for the web version. */
  upTo: string;
  /** The version before: every change since it is shown. '' for only the newest version. */
  after: string;
  /** What is known of a version this copy of the app doesn't carry (an update offered): its release notes. */
  offered?: VersionNotes;
}

export class WhatsNewWindow {
  private el: HTMLDivElement | null = null;
  private title!: HTMLElement;
  private search!: HTMLInputElement;
  private since!: HTMLSelectElement;
  private filters!: HTMLElement;
  private by!: HTMLElement;
  private foldAll!: HTMLButtonElement;
  private status!: HTMLElement;
  private nav!: HTMLElement;
  private page!: HTMLElement;

  private ask: WhatsNewAsk = { upTo: '', after: '' };
  private versions: VersionNotes[] = [];
  private changes: Change[] = [];
  /** Kinds of change unchecked in the filters. */
  private hidden = new Set<ChangeType>();
  private group: 'area' | 'type' = 'area';
  /** Groups and lists the person opened or folded, by name (the rest are as they start). */
  private folds = new Map<string, boolean>();
  /** CHANGELOG.md on GitHub: being read, read, or not read. */
  private older: 'no' | 'loading' | 'read' | 'failed' = 'no';
  /** The newest version GitHub's list has when it doesn't have the one offered yet, or ''. */
  private behind = '';
  /** Counts the openings, so what an earlier one was still waiting for is left alone. */
  private opening = 0;
  private typing = 0;

  /** `allNotes` opens every release's notes in the browser, and `changed` hears that the window opened or closed. */
  constructor(private allNotes: () => void, private changed: () => void = () => {}) {}

  get isOpen(): boolean { return !!this.el?.isConnected && !this.el.hidden; }

  /** Show it. False, with nothing shown, when no changes can be read at all. */
  async open(ask: WhatsNewAsk): Promise<boolean> {
    const mine = ++this.opening;
    const carried = await bundledVersions();
    if (mine !== this.opening) return true;
    this.ask = ask;
    this.older = 'no';
    this.behind = '';
    this.versions = ask.offered ? mergeVersions(carried, [ask.offered]) : carried;
    // (a copy run from the code carries no changes: all there is to show is what GitHub has)
    if (!this.versions.length) {
      await this.readOlder(mine);
      if (mine !== this.opening) return true;
      if (!this.versions.length) return false;
    }
    this.build();
    this.search.value = '';
    this.hidden.clear();
    this.folds.clear();
    this.el!.hidden = false;
    this.keepAboveBar();
    windowOpened(this.el!);
    this.changed();
    this.show();
    this.page.scrollTop = 0;
    this.page.focus({ preventScroll: true });
    if (this.lacking() && this.older === 'no') void this.readOlder(mine);
    return true;
  }

  close(): void {
    // (one still reading its changes doesn't open after all)
    this.opening++;
    if (this.el) this.el.hidden = true;
    this.changed();
  }

  /** Whether changes asked for are not here: versions before those the app carries, or ones the release notes left out. */
  private lacking(): boolean {
    const { after, offered } = this.ask;
    if (offered && (!!this.versions.find((v) => v.version === offered.version)?.missing || !!after)) return true;
    const oldest = this.versions.filter((v) => v.version).at(-1)?.version;
    return !!after && !!oldest && compareVersions(after, oldest) < 0;
  }

  /** Read every published version from GitHub, and show what it adds. */
  private async readOlder(mine = this.opening): Promise<void> {
    this.older = 'loading';
    if (this.isOpen) this.showStatus();
    let all: VersionNotes[] | null = null;
    try { all = await publishedVersions(this.ask.offered?.version); } catch { /* said in the window */ }
    if (mine !== this.opening) return;
    this.older = all?.length ? 'read' : 'failed';
    // (GitHub's list can be behind an update just offered: what lies between them is not known then)
    const { offered: want, after } = this.ask;
    this.behind = '';
    if (all?.length && want && after && !all.some((v) => v.version === want.version)) this.behind = compareVersions(all[0].version, after) > 0 ? all[0].version : after;
    if (all?.length) {
      const { offered } = this.ask;
      const carried = await bundledVersions();
      if (mine !== this.opening) return;
      this.versions = mergeVersions(carried, offered ? mergeVersions(all, [offered]) : all);
    }
    if (!this.isOpen) return;
    // (nothing new for the versions shown: what is being read stays as it is, folds, place and focus)
    if (JSON.stringify(listChanges(this.shown())) === JSON.stringify(this.changes)) { this.fillSince(); this.showStatus(); return; }
    const at = this.page.scrollTop, inPage = this.page.contains(document.activeElement);
    this.show();
    this.page.scrollTop = at;
    if (inPage) this.page.focus({ preventScroll: true });
  }

  private build(): void {
    if (this.el?.isConnected) return;
    const d = el('div', 'guide-window whats-new');
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-label', 'What’s New');
    const head = el('div', 'gw-head');
    this.title = el('span', 'gw-title');
    this.search = el('input', 'gw-search');
    this.search.type = 'search';
    this.search.placeholder = 'Search changes';
    this.search.setAttribute('aria-label', 'Search changes');
    // (once the typing pauses: a letter or two can match thousands of changes)
    this.search.addEventListener('input', () => {
      clearTimeout(this.typing);
      this.typing = window.setTimeout(() => { this.fill(); this.page.scrollTop = 0; }, SEARCH_WAIT);
    });
    const close = button('gw-close', '×', () => this.close());
    close.title = 'Close (Esc)';
    head.append(this.title, this.search, close);

    const bar = el('div', 'wn-bar');
    const since = el('label', '', 'Changes Since ');
    this.since = el('select');
    this.since.addEventListener('change', () => this.pickSince());
    since.append(this.since);
    this.filters = el('div', 'wn-types');
    this.filters.setAttribute('role', 'group');
    this.filters.setAttribute('aria-label', 'Kinds of change shown');
    const by = el('div', 'wn-by', 'Group By');
    this.by = el('div', 'seg');
    this.by.setAttribute('role', 'radiogroup');
    this.by.setAttribute('aria-label', 'Group By');
    for (const [k, name] of [['area', 'Area'], ['type', 'Type']] as const) {
      const b = button('', name, () => this.groupBy(k));
      b.setAttribute('role', 'radio');
      b.dataset.by = k;
      this.by.append(b);
    }
    this.by.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      this.groupBy(this.group === 'area' ? 'type' : 'area');
      this.by.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    });
    by.append(this.by);
    this.foldAll = button('wn-fold', '', () => this.foldEvery());
    this.status = el('span', 'wn-status muted');
    this.status.setAttribute('role', 'status');
    bar.append(since, this.filters, by, this.foldAll, this.status);

    const body = el('div', 'gw-body');
    this.nav = el('nav', 'gw-list');
    this.nav.setAttribute('aria-label', 'Groups of changes');
    this.page = el('div', 'gw-page wn-page');
    this.page.tabIndex = -1;
    body.append(this.nav, this.page);
    d.append(head, bar, body);
    d.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
      // the window's keys are its own, not the drawing's
      e.stopPropagation();
    });
    dragByHead(head, d, LEAST_H);
    listByRoom(d);
    document.body.append(d);
    // (once for the window's life: it is made again only if something took it off the page)
    if (!this.el) onFootChange(() => this.keepAboveBar());
    this.el = d;
  }

  /** Not over the status bar, where it is now. */
  private keepAboveBar(): void {
    if (this.el && this.isOpen) keepOnScreen(this.el, LEAST_H);
  }

  private shown(): VersionNotes[] {
    return versionsSince(this.versions, this.ask.after, this.ask.upTo);
  }

  /** The versions asked for: the title, the lists and the changes. */
  private show(): void {
    const { upTo } = this.ask;
    this.title.textContent = `What’s New in Chemweave${upTo ? ` ${upTo}` : ''}`;
    this.changes = listChanges(this.shown());
    this.fillSince();
    this.fillFilters();
    this.fill();
  }

  /** The versions to choose from in Changes Since. */
  private fillSince(): void {
    const { upTo } = this.ask;
    const shown = this.shown();
    const known = versionsSince(this.versions, '0', upTo);
    const name = (v: VersionNotes) => [v.version, shortDate(v.date)].filter(Boolean).join(', ');
    // (since the version before the newest is the newest version's changes, asked for with no version)
    const options = [new Option(known[1] ? name(known[1]) : 'Previous version', '')];
    for (const v of known.slice(2)) options.push(new Option(name(v), v.version));
    if (this.older !== 'read') options.push(new Option('Older Versions…', OLDER));
    else if (known.length > 1) options.push(new Option('All Versions', EVERY));
    this.since.replaceChildren(...options);
    const before = known[shown.length]?.version ?? '';
    // (more versions than are known here, while the rest are read or if they can't be)
    if (shown.length > 1 && !before && this.ask.after !== EVERY) this.since.prepend(new Option(this.ask.after, this.ask.after));
    this.since.value = shown.length > 1 ? before || this.ask.after : '';
  }

  private pickSince(): void {
    if (this.since.value === OLDER) {
      // (the list goes back to what is shown; the versions read are in it to choose from)
      if (this.older !== 'loading') void this.readOlder();
      this.show();
      return;
    }
    this.ask = { ...this.ask, after: this.since.value };
    this.show();
    this.page.scrollTop = 0;
  }

  private groupBy(by: 'area' | 'type'): void {
    this.group = by;
    this.fill();
    this.page.scrollTop = 0;
  }

  private fillFilters(): void {
    this.filters.replaceChildren(...CHANGE_TYPES.flatMap((t) => {
      const n = this.changes.filter((c) => c.type === t).length;
      if (!n) return [];
      const l = el('label'), box = el('input');
      box.type = 'checkbox';
      box.checked = !this.hidden.has(t);
      box.addEventListener('change', () => { if (box.checked) this.hidden.delete(t); else this.hidden.add(t); this.fill(); });
      l.append(box, `${typeName(t)} `, el('span', 'muted', n.toLocaleString('en-US')));
      return [l];
    }));
  }

  private words(): string[] {
    return this.search.value.toLowerCase().split(/\s+/).filter(Boolean);
  }

  /** How a list starts: open, unless it is a long one of fixes in a large update, or what people don't notice. */
  private startsOpen(name: string, part: { name: string; changes: Change[] } | null): boolean {
    if (name === UNDER_THE_HOOD) return false;
    if (!part || this.changes.length <= SMALL_UPDATE) return true;
    return part.changes[0].type !== 'Fixed' || part.changes.length <= FEW_FIXES;
  }

  private isOpenList(key: string, name: string, part: { name: string; changes: Change[] } | null): boolean {
    // (a search shows everything it found)
    return this.words().length > 0 || (this.folds.get(key) ?? this.startsOpen(name, part));
  }

  private groups: ChangeGroup[] = [];

  /** The highlights, groups and changes, as filtered and searched now. */
  private fill(): void {
    const words = this.words();
    const found = this.changes.filter((c) => !this.hidden.has(c.type) && words.every((w) => c.lower.includes(w)));
    this.groups = groupChanges(found, this.group);
    for (const b of this.by.querySelectorAll<HTMLButtonElement>('button')) {
      const on = b.dataset.by === this.group;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    const shown = this.shown(), tagged = shown.length > 1;
    const highlights = words.length ? [] : shown.flatMap((v) => v.highlights.map((text) => ({ text, version: v.version })));
    const out: HTMLElement[] = [];
    if (highlights.length) {
      const sec = el('section', 'wn-highlights');
      const ul = el('ul');
      ul.append(...highlights.map((h) => {
        const li = el('li', '', plainText(h.text));
        if (tagged && h.version) li.append(' ', el('span', 'wn-version', h.version));
        return li;
      }));
      sec.append(el('h3', '', 'Highlights'), ul);
      out.push(sec);
    }
    for (const g of this.groups) out.push(this.section(g, words, tagged));
    if (!found.length) {
      const p = el('p', 'muted', words.length ? `No changes match “${this.search.value.trim()}”. ` : this.changes.length ? 'No changes of the kinds checked. ' : 'No changes are listed for this version.');
      if (this.changes.length) p.append(button('', words.length ? 'Clear Search' : 'Show All', () => { this.search.value = ''; this.hidden.clear(); this.fillFilters(); this.fill(); this.page.focus({ preventScroll: true }); }));
      out.push(p);
    }
    this.page.replaceChildren(...out);
    this.fillNav(!!highlights.length);
    this.foldAll.hidden = !this.groups.length || words.length > 0;
    this.nameFoldAll();
    this.showStatus(found.length);
  }

  private section(g: ChangeGroup, words: readonly string[], tagged: boolean): HTMLElement {
    const sec = el('section', 'wn-group');
    sec.dataset.group = g.name;
    const parts = el('div');
    const single = g.name === UNDER_THE_HOOD;
    const fillParts = () => {
      parts.replaceChildren(...(single ? [this.list(g.parts[0].changes, words, tagged)] : g.parts.map((p) => {
        const box = el('div', 'wn-part');
        const list = el('div');
        const fillList = () => list.replaceChildren(this.list(p.changes, words, tagged));
        box.append(this.folder('h4', `${g.name}/${p.name}`, g.name, p, typeName(p.name), p.changes.length, list, fillList), list);
        return box;
      })));
    };
    sec.append(this.folder('h3', g.name, g.name, null, typeName(g.name), g.count, parts, fillParts), parts);
    return sec;
  }

  /** A heading that opens and folds what is under it, which is made when first opened. */
  private folder(tag: 'h3' | 'h4', key: string, group: string, part: ChangeGroup['parts'][number] | null, name: string, count: number, under: HTMLElement, fill: () => void): HTMLElement {
    const h = el(tag), b = el('button', 'wn-head');
    b.type = 'button';
    b.setAttribute('aria-label', `${name}, ${plural(count, 'change')}`);
    b.append(el('span', 'wn-arrow'), name, el('span', 'wn-count', count.toLocaleString('en-US')));
    let made = false;
    const set = (open: boolean) => {
      b.setAttribute('aria-expanded', String(open));
      under.hidden = !open;
      if (open && !made) { made = true; fill(); }
    };
    b.addEventListener('click', () => {
      const open = b.getAttribute('aria-expanded') !== 'true';
      this.folds.set(key, open);
      set(open);
      this.nameFoldAll();
    });
    set(this.isOpenList(key, group, part));
    h.append(b);
    return h;
  }

  private list(changes: readonly Change[], words: readonly string[], tagged: boolean): HTMLElement {
    const ul = el('ul');
    const items = (some: readonly Change[]) => some.map((c) => {
      const li = el('li');
      if (c.part) li.append(this.marked('b', `${c.part}: `, words));
      li.append(this.marked('span', c.text, words));
      if (tagged && c.version) li.append(' ', el('span', 'wn-version', c.version));
      return li;
    });
    // (a few over are shown rather than a button for them)
    const first = words.length && changes.length > SEARCH_SHOWS * 1.2 ? SEARCH_SHOWS : changes.length;
    ul.append(...items(changes.slice(0, first)));
    if (first < changes.length) {
      const more = el('li', 'wn-more');
      more.append(button('', `Show ${(changes.length - first).toLocaleString('en-US')} More`, () => {
        const rest = items(changes.slice(first));
        rest[0].tabIndex = -1;
        more.replaceWith(...rest);
        rest[0].focus({ preventScroll: true });
      }));
      ul.append(more);
    }
    return ul;
  }

  /** Text with the words searched for marked. */
  private marked(tag: 'b' | 'span', text: string, words: readonly string[]): HTMLElement {
    const out = el(tag);
    const lower = text.toLowerCase();
    // (a letter whose small form is longer would put the marks out of step: left unmarked)
    if (!words.length || lower.length !== text.length) { out.textContent = text; return out; }
    const on = new Array<boolean>(text.length).fill(false);
    for (const w of words) for (let i = lower.indexOf(w); i >= 0; i = lower.indexOf(w, i + w.length)) on.fill(true, i, i + w.length);
    for (let i = 0; i < text.length;) {
      let j = i;
      while (j < text.length && on[j] === on[i]) j++;
      out.append(on[i] ? el('mark', '', text.slice(i, j)) : text.slice(i, j));
      i = j;
    }
    return out;
  }

  private fillNav(highlights: boolean): void {
    const go = (name: string, to: () => HTMLElement | null, count?: number) => {
      const b = button('', name, () => { const t = to(); if (t) scrollToItem(t, 'start'); });
      if (count !== undefined) b.setAttribute('aria-label', `${name}, ${plural(count, 'change')}`);
      if (count !== undefined) b.append(el('span', 'muted', count.toLocaleString('en-US')));
      return b;
    };
    const section = (name: string) => () => {
      const sec = [...this.page.querySelectorAll<HTMLElement>('.wn-group')].find((s) => s.dataset.group === name) ?? null;
      const head = sec?.querySelector<HTMLButtonElement>('.wn-head');
      if (head?.getAttribute('aria-expanded') === 'false') head.click();
      return sec;
    };
    const all = button('wn-all', 'All Release Notes', () => this.allNotes());
    all.title = 'Open every version’s notes on GitHub';
    this.nav.replaceChildren(
      ...(highlights ? [go('Highlights', () => this.page.querySelector('.wn-highlights'))] : []),
      ...this.groups.map((g) => go(typeName(g.name), section(g.name), g.count)),
      all,
    );
  }

  /** Whether every list is open now, so the button folds them. */
  private everyOpen(): boolean {
    return this.groups.every((g) => this.isOpenList(g.name, g.name, null) && (g.name === UNDER_THE_HOOD || g.parts.every((p) => this.isOpenList(`${g.name}/${p.name}`, g.name, p))));
  }

  private nameFoldAll(): void {
    this.foldAll.textContent = this.everyOpen() ? 'Collapse All' : 'Expand All';
  }

  private foldEvery(): void {
    const open = !this.everyOpen();
    for (const g of this.groups) {
      this.folds.set(g.name, open);
      for (const p of g.parts) this.folds.set(`${g.name}/${p.name}`, open);
    }
    this.fill();
  }

  private showStatus(found?: number): void {
    const n = found ?? this.groups.reduce((s, g) => s + g.count, 0);
    const text = n === this.changes.length ? plural(n, 'change') : `${n.toLocaleString('en-US')} of ${plural(this.changes.length, 'change')}`;
    this.status.replaceChildren(text);
    const missing = this.shown().reduce((s, v) => s + (v.missing ?? 0), 0);
    if (this.older === 'loading') this.status.append(', loading more…');
    else if (this.older === 'failed' || missing || this.behind) {
      // (an update offered: the versions between it and the one running are what this copy can't know)
      const { offered, after } = this.ask;
      const between = offered && after ? `Any versions between ${this.behind || after} and ${offered.version}` : 'Older versions';
      const what = missing ? plural(missing, 'more change') + (this.behind ? `, and any versions between ${this.behind} and ${offered!.version},` : '') : between;
      this.status.append(this.older === 'failed' ? `. ${what} couldn’t be loaded from GitHub. ` : `. ${what} ${missing === 1 && !this.behind ? 'isn’t' : 'aren’t'} listed on GitHub yet. `,
        button('', 'Try Again', () => { this.page.focus({ preventScroll: true }); void this.readOlder(); }));
    }
  }
}
