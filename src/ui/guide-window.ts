// The User Guide, inside the program: the same pages as the guide on the project's GitHub page
// (docs/), built in so they open without a network connection. A window that floats over the
// drawing (moved by its title bar, sized from its corner) with the list of pages on the left,
// a search box, and Back. F1 opens it at the part about the tool or mode in use.

import { Marked } from 'marked';
import { REPO_URL } from '../feedback';
import { scrollToItem } from './motion';
import { dragPress } from './drag-press';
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
  let fence = false, pageTitle = '';
  for (const line of md.split('\n')) {
    if (/^\s*```/.test(line)) { fence = !fence; continue; }
    const m = !fence && /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const title = m[2].replace(/\*\*|`|\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
    if (m[1].length === 1 && !pageTitle) { pageTitle = title; out.push({ page, anchor: '', title, pageTitle }); continue; }
    out.push({ page, anchor: slug(title), title, pageTitle: pageTitle || page });
  }
  return out;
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


export class GuideWindow {
  private el: HTMLDivElement | null = null;
  private article!: HTMLElement;
  private list!: HTMLElement;
  private search!: HTMLInputElement;
  private back!: HTMLButtonElement;
  private texts = new Map<string, string>();
  private titles = new Map<string, string>();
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
    await this.loadAll();
    this.history = [];
    await this.show(page, anchor);
  }

  close(): void {
    if (this.el) this.el.hidden = true;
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
  }

  private async loadAll(): Promise<void> {
    if (this.texts.size) return;
    await Promise.all(Object.entries(PAGES).map(async ([path, load]) => {
      const page = path.slice(ROOT.length);
      const text = await load();
      this.texts.set(page, text);
      this.titles.set(page, /^#\s+(.+)$/m.exec(text)?.[1].trim() ?? page);
    }));
    this.titles.set('README.md', 'Contents');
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
    this.article.innerHTML = await this.md.parse(this.texts.get(page)!);
    const seen = new Map<string, number>();
    for (const h of this.article.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
      const s = slug(h.textContent ?? '');
      const n = seen.get(s) ?? 0;
      seen.set(s, n + 1);
      h.id = n ? `${s}-${n}` : s;
    }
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
    for (const [page, text] of this.texts) {
      let heading = this.titles.get(page)!, anchor = '', body = '';
      const flush = () => {
        // (nothing before the page's "# Title" line: the title is searched with the section it heads)
        if (!anchor && !body.trim()) return;
        const lower = (heading + ' ' + body).toLowerCase();
        if (!words.every((w) => lower.includes(w))) return;
        // (what comes before the "# Title" line, as front matter or a comment, is listed under the
        // page's title: the title's own section, found too, is the same entry, not a second one)
        const last = hits[hits.length - 1];
        if (last && last.page === page && !last.anchor && last.heading === heading) { last.anchor = anchor; return; }
        hits.push({ page, heading, anchor });
      };
      let fence = false;
      for (const line of text.split('\n')) {
        if (/^\s*```/.test(line)) fence = !fence;
        // a `#` line inside a code block is a comment, not a heading
        const h = fence ? null : /^#{1,6}\s+(.+)$/.exec(line);
        if (h) { flush(); heading = h[1].trim(); anchor = slug(heading); body = ''; }
        else body += line + '\n';
      }
      flush();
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
        el.style.top = `${Math.max(0, Math.min(innerHeight - 40, m.clientY - dy))}px`;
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
