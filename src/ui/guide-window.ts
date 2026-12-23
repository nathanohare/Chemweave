// The User Guide, inside the program: the same pages as the guide on the project's GitHub page
// (docs/), built in so they open without a network connection. A window that floats over the
// drawing (moved by its title bar, sized from its corner) with the list of pages on the left,
// a search box, and Back. F1 opens it at the part about the tool or mode in use.

import { Marked, type Token, type Tokens } from 'marked';
import { REPO_URL } from '../feedback';
import { scrollToItem } from './motion';
import { dragPress } from './drag-press';
import { onFootChange, placeAboveFoot } from './float-box';
import { windowOpened } from './window-open';
export { guideSpot } from './guide-spot';

// the pages load the first time the guide opens; pictures are files beside the program. Only the
// guide's own pages: contributor notes in docs/ (the UI style guide, code signing) stay out of the
// program and its search.
const PAGES = import.meta.glob(['../../docs/README.md', '../../docs/guide/*.md', '../../docs/developers.md'], { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;
const PICTURES = import.meta.glob('../../docs/images/*', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

const ROOT = '../../docs/';
/** The pages in the order the contents list shows them. */
const ORDER = ['README.md', 'guide/getting-started.md', 'guide/keyboard-and-mouse.md', 'guide/drawing.md', 'guide/slides.md', 'guide/sheets.md',
  'guide/documents.md', 'guide/design.md', 'guide/si-project.md', 'guide/si-import-for-ai.md', 'guide/libraries.md', 'guide/files-and-sharing.md', 'guide/troubleshooting.md', 'guide/feedback.md', 'developers.md'];

/** Short names for the navigation list only; search results keep each page's title (the README's is "Contents"). */
const NAV_TITLES: Record<string, string> = {
  'README.md': 'Overview',
  'guide/drawing.md': 'Canvas',
  'guide/slides.md': 'Presentation',
  'guide/sheets.md': 'Spreadsheet',
  'guide/documents.md': 'Document',
  'guide/design.md': 'Design',
  'guide/si-project.md': 'SI Project',
  'guide/si-import-for-ai.md': 'Import an SI',
  'guide/libraries.md': 'Libraries',
  'guide/feedback.md': 'Feedback',
};

/** A section of the guide, for Search Commands. */
export interface GuideHeading { page: string; anchor: string; title: string; pageTitle: string }

/** The headings of a page's Markdown (the page's own title first), leaving out code blocks. */
export function headingsOf(page: string, md: string): GuideHeading[] {
  const out: GuideHeading[] = [];
  let pageTitle = '';
  for (const h of pageHeadings(md)) {
    if (h.depth > 3) continue;
    if (h.depth === 1 && !pageTitle) { pageTitle = h.title; out.push({ page, anchor: '', title: h.title, pageTitle }); continue; }
    out.push({ page, anchor: h.anchor, title: h.title, pageTitle: pageTitle || page });
  }
  return out;
}

/** A heading of a page: its level, its words as the page shows them, and its anchor there. */
export interface PageHeading { depth: number; title: string; anchor: string }

/** (read only, for the headings: the window's own Marked shows the pages) */
const reader = new Marked({ gfm: true });

/** The few character references a heading may hold, as the page shows them. */
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const unescapeHtml = (t: string): string => t.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
});

/** A heading's words as the page shows them: no emphasis marks, link targets or pictures. */
function inlineText(tokens: readonly Token[] | undefined): string {
  let out = '';
  for (const t of tokens ?? []) {
    if (t.type === 'image' || t.type === 'html') continue;
    if (t.type === 'codespan') out += (t as Tokens.Codespan).text;
    else if ('tokens' in t && t.tokens?.length) out += inlineText(t.tokens);
    else if (t.type === 'text' || t.type === 'escape') out += unescapeHtml((t as Tokens.Text).text);
  }
  return out;
}

/**
 * Anchors for headings, in the page's order, made the way GitHub makes them: the second heading
 * with the same words gets "-1" after its name, and a heading whose own name is taken that way
 * ("Setup 1" after two "Setup"s) gets a further number, so no two are the same.
 */
export function anchorsFor(titles: readonly string[]): string[] {
  const used = new Set<string>(), counts = new Map<string, number>();
  return titles.map((title) => {
    const s = slug(title);
    let n = counts.get(s) ?? 0, a = s;
    while (used.has(a)) a = `${s}-${++n}`;
    counts.set(s, n);
    used.add(a);
    return a;
  });
}

/** Every heading of a page's Markdown, in order, with its anchor: the one reckoning the page, its search and Search Commands all use. */
export function pageHeadings(md: string): PageHeading[] {
  return headingParts(md).all;
}

/** A page's headings (`all`, nested ones too) and its parts: what comes before the first heading, then each heading with what follows it. */
function headingParts(md: string): { all: PageHeading[]; parts: { heading: PageHeading | null; body: string }[] } {
  const tokens = reader.lexer(md);
  const found: Tokens.Heading[] = [];
  reader.walkTokens(tokens, (t) => { if (t.type === 'heading') found.push(t as Tokens.Heading); });
  const titles = found.map((t) => inlineText(t.tokens).trim());
  const anchors = anchorsFor(titles);
  const all = found.map((t, i) => ({ depth: t.depth, title: titles[i], anchor: anchors[i] }));
  const of = new Map(found.map((t, i) => [t, all[i]]));
  const parts: { heading: PageHeading | null; body: string }[] = [{ heading: null, body: '' }];
  for (const t of tokens) {
    const h = t.type === 'heading' ? of.get(t as Tokens.Heading) : undefined;
    if (h) parts.push({ heading: h, body: '' });
    else parts[parts.length - 1].body += t.raw;
  }
  return { all, parts };
}

/** A page's parts for searching: what comes before the first heading, then each heading (nested ones in their part's body) with what follows it. */
export function pageParts(md: string): { heading: PageHeading | null; body: string }[] {
  return headingParts(md).parts;
}

/** Every section of the guide's pages, in the contents' order. */
export async function guideHeadings(): Promise<GuideHeading[]> {
  const out: GuideHeading[] = [];
  for (const page of ORDER) {
    const load = PAGES[ROOT + page];
    if (load) out.push(...headingsOf(page, await load()));
  }
  return out;
}

/** A heading's anchor, made the way GitHub makes them, so links such as design.md#icons work in both places. */
export function slug(text: string): string {
  return text.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
}

/** `href` (relative to the page `from`, such as "guide/drawing.md") as a page of the guide and a heading, or null for a link elsewhere. */
export function resolveLink(from: string, href: string): { page: string; anchor: string; outside?: string } | null {
  if (/^[a-z]+:/i.test(href)) return null;
  const [path, anchor = ''] = href.split('#');
  if (!path) return { page: from, anchor };
  const parts = from.split('/').slice(0, -1);
  // a link that climbs out of docs/ (../CONTRIBUTING.md) names a file elsewhere in the repository
  let climbed = false;
  for (const p of path.split('/')) {
    if (p === '..') { if (parts.pop() === undefined) climbed = true; }
    else if (p !== '.') parts.push(p);
  }
  if (!climbed) return { page: parts.join('/'), anchor };
  // `parts` lost the climbs above docs/, so work the repository path out again from the repository root
  const repo = ['docs', ...from.split('/').slice(0, -1)];
  for (const p of path.split('/')) {
    if (p === '..') repo.pop();
    else if (p !== '.') repo.push(p);
  }
  return { page: parts.join('/'), anchor, outside: repo.join('/') };
}

/** One section of a page, with the text a search looks in. */
interface GuideSection { heading: string; anchor: string; lower: string }

/** The least height it is given (its min-height in app.css). */
const LEAST_H = 240;

export class GuideWindow {
  private el: HTMLDivElement | null = null;
  private article!: HTMLElement;
  private list!: HTMLElement;
  private search!: HTMLInputElement;
  private back!: HTMLButtonElement;
  private texts = new Map<string, string>();
  private titles = new Map<string, string>();
  /** The sections of the pages searched so far (a page's Markdown is read once, not at each letter typed). */
  private sections = new Map<string, GuideSection[]>();
  private history: { page: string; anchor: string }[] = [];
  private page = '';
  private md = new Marked({ gfm: true });

  /** `openLink` opens a web address in the browser. */
  constructor(private openLink: (url: string) => void) {}

  get isOpen(): boolean { return !!this.el && !this.el.hidden; }

  /** Open at a page ("guide/drawing.md") and heading anchor. */
  async open(page = 'README.md', anchor = ''): Promise<void> {
    this.build();
    this.el!.hidden = false;
    this.keepAboveBar();
    windowOpened(this.el!);
    await this.loadAll();
    this.history = [];
    await this.show(page, anchor);
  }

  close(): void {
    if (this.el) this.el.hidden = true;
  }

  /** Not over the status bar, where it is now. */
  private keepAboveBar(): void {
    if (this.el && this.isOpen) placeAboveFoot(this.el, this.el.getBoundingClientRect().top, LEAST_H);
  }

  private build(): void {
    if (this.el) return;
    const el = document.createElement('div');
    el.className = 'guide-window';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'User Guide');
    el.innerHTML = `<div class="gw-head"><span class="gw-title">User Guide</span><button type="button" class="gw-back" title="Back (Alt+Left)" disabled>‹ Back</button>`
      + `<input type="search" class="gw-search" placeholder="Search the guide" aria-label="Search the guide"><button type="button" class="gw-close" title="Close (Esc)">×</button></div>`
      + `<div class="gw-body"><nav class="gw-list" aria-label="Pages"></nav><article class="gw-page" tabindex="-1"></article></div>`;
    this.article = el.querySelector('.gw-page')!;
    this.list = el.querySelector('.gw-list')!;
    this.search = el.querySelector('.gw-search')!;
    this.back = el.querySelector('.gw-back')!;
    el.querySelector('.gw-close')!.addEventListener('click', () => this.close());
    this.back.addEventListener('click', () => this.goBack());
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); this.close(); }
      else if (e.key === 'ArrowLeft' && e.altKey) { e.preventDefault(); this.goBack(); }
      // the guide's keys are its own, not the drawing's
      e.stopPropagation();
    });
    this.search.addEventListener('input', () => this.find(this.search.value));
    this.article.addEventListener('click', (e) => {
      const a = (e.target as HTMLElement).closest('a');
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute('href') ?? '';
      const to = resolveLink(this.page, href);
      if (!to) { this.openLink(href); return; }
      // a file above docs/ (the contributing notes, the change files) is on GitHub, at its own place
      if (to.outside !== undefined) { this.openLink(`${REPO_URL}/blob/main/${to.outside}${to.anchor ? '#' + to.anchor : ''}`); return; }
      if (to.page.endsWith('.md') && this.texts.has(to.page)) void this.go(to.page, to.anchor);
      // a contributor page that isn't built in (the UI style guide, code signing) opens on GitHub
      else if (to.page.endsWith('.md')) this.openLink(`${REPO_URL}/blob/main/docs/${to.page}${to.anchor ? '#' + to.anchor : ''}`);
    });
    this.wireDrag(el.querySelector('.gw-head')!, el);
    document.body.append(el);
    this.el = el;
    onFootChange(() => this.keepAboveBar());
  }

  private async loadAll(): Promise<void> {
    if (this.texts.size) return;
    await Promise.all(Object.entries(PAGES).map(async ([path, load]) => {
      const page = path.slice(ROOT.length);
      const text = await load();
      this.texts.set(page, text);
      this.titles.set(page, /^#\s+(\S.*)$/m.exec(text)?.[1].trim() ?? page);
    }));
    this.titles.set('README.md', 'Contents');
    // (a search made while the pages were loading kept their sections under the titles of then)
    this.sections.clear();
    const pages = [...ORDER.filter((p) => this.texts.has(p)), ...[...this.texts.keys()].filter((p) => !ORDER.includes(p))];
    this.list.replaceChildren(...pages.map((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.page = p;
      b.textContent = NAV_TITLES[p] ?? this.titles.get(p)!;
      b.addEventListener('click', () => { this.search.value = ''; void this.go(p, ''); });
      return b;
    }));
  }

  private async go(page: string, anchor: string): Promise<void> {
    // a jump to a heading on the page already open is not a step Back has to undo
    if (this.page && page !== this.page) this.history.push({ page: this.page, anchor: '' });
    await this.show(page, anchor);
  }

  private goBack(): void {
    const to = this.history.pop();
    if (to) void this.show(to.page, to.anchor);
  }

  private async show(page: string, anchor: string, focus = true): Promise<void> {
    if (!this.texts.has(page)) page = 'README.md';
    const samePage = page === this.page;
    this.page = page;
    this.back.disabled = !this.history.length;
    for (const b of this.list.querySelectorAll<HTMLButtonElement>('button')) {
      const current = b.dataset.page === page;
      b.classList.toggle('on', current);
      if (current) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    const md = this.texts.get(page)!;
    this.article.innerHTML = await this.md.parse(md);
    // (the anchors as search and Search Commands reckon them; a heading the Markdown doesn't make,
    // as one written in HTML, has them reckoned from the page's own headings instead)
    const shown = [...this.article.querySelectorAll('h1, h2, h3, h4, h5, h6')];
    const reckoned = pageHeadings(md);
    const ids = shown.length === reckoned.length ? reckoned.map((h) => h.anchor) : anchorsFor(shown.map((h) => h.textContent ?? ''));
    shown.forEach((h, i) => { h.id = ids[i]; });
    for (const img of this.article.querySelectorAll('img')) {
      const to = resolveLink(page, img.getAttribute('src') ?? '');
      const url = to && PICTURES[ROOT + to.page];
      if (url) img.src = url; else img.remove();
      img.loading = 'lazy';
    }
    const target = anchor ? this.article.querySelector<HTMLElement>(`#${CSS.escape(anchor)}`) : null;
    if (target) {
      // a jump within the page glides; another page opens at its place at once
      if (samePage) scrollToItem(target, 'start'); else target.scrollIntoView({ block: 'start' });
      target.classList.add('gw-here');
    }
    else this.article.scrollTop = 0;
    if (focus) this.article.focus({ preventScroll: true });
  }

  /** A page's sections as a search looks through them, worked out the first time the page is searched. */
  private sectionsOf(page: string): GuideSection[] {
    const had = this.sections.get(page);
    if (had) return had;
    const out: GuideSection[] = [];
    let heading = this.titles.get(page)!, anchor = '';
    // (the page's top, before its "# Title" line and the title's own section, is found by its name
    // in the list on the left too, as Overview for the Contents page)
    let top = true;
    const nav = NAV_TITLES[page] ?? '';
    // (headings as the page shows them, code blocks left out, each with its place on the page)
    for (const part of pageParts(this.texts.get(page)!)) {
      if (part.heading) {
        // (the page's top runs on through its "# Title" section, if the page starts with one)
        top = !anchor && part.heading.depth === 1;
        heading = part.heading.title;
        anchor = part.heading.anchor;
      }
      // (nothing before the page's "# Title" line: the title is searched with the section it heads)
      if (!anchor && !part.body.trim()) continue;
      out.push({ heading, anchor, lower: `${heading} ${top ? `${nav} ` : ''}${part.body}`.toLowerCase() });
    }
    this.sections.set(page, out);
    return out;
  }

  /** Searching: the pages with the words, each with the headings whose sections have them. */
  private find(q: string): void {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    // emptying the box shows the page again but leaves the cursor in the box, so typing carries on
    if (!words.length) { void this.show(this.page, '', false); return; }
    for (const b of this.list.querySelectorAll<HTMLButtonElement>('button')) {
      b.classList.remove('on');
      b.removeAttribute('aria-current');
    }
    const hits: { page: string; heading: string; anchor: string }[] = [];
    for (const page of this.texts.keys()) {
      for (const { heading, anchor, lower } of this.sectionsOf(page)) {
        if (!words.every((w) => lower.includes(w))) continue;
        // (what comes before the "# Title" line, as front matter or a comment, is listed under the
        // page's title: the title's own section, found too, is the same entry, not a second one)
        const last = hits[hits.length - 1];
        if (last && last.page === page && !last.anchor && last.heading === heading) { last.anchor = anchor; continue; }
        hits.push({ page, heading, anchor });
      }
    }
    this.article.replaceChildren();
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = hits.length ? `${hits.length} section${hits.length === 1 ? '' : 's'} mention “${q.trim()}”.` : `Nothing in the guide mentions “${q.trim()}”.`;
    const ul = document.createElement('ul');
    ul.className = 'gw-hits';
    for (const h of hits.slice(0, 80)) {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = `#${h.anchor}`;
      a.textContent = h.heading;
      a.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); void this.go(h.page, h.anchor); });
      const where = document.createElement('span');
      where.className = 'muted';
      where.textContent = ` (${this.titles.get(h.page)})`;
      li.append(a, where);
      ul.append(li);
    }
    this.article.append(p, ul);
  }

  private wireDrag(head: HTMLElement, el: HTMLElement): void {
    head.addEventListener('pointerdown', (e) => {
      // (the main button only: a right-click, or Control-click on a Mac, doesn't carry the window along)
      if (!dragPress(e) || (e.target as HTMLElement).closest('button, input')) return;
      const r = el.getBoundingClientRect();
      const dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      const move = (m: PointerEvent) => {
        el.style.left = `${Math.max(0, Math.min(innerWidth - 80, m.clientX - dx))}px`;
        placeAboveFoot(el, m.clientY - dy, LEAST_H);
        el.style.right = 'auto';
      };
      // (a drag the browser takes over, as a touch gesture, ends in pointercancel and not pointerup)
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
      head.addEventListener('pointercancel', up);
    });
  }
}
