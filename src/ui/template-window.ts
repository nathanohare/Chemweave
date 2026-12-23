// The template window that opens over a new file (File > New, the + tab menu, the start view):
// categories in a list on the left, the chosen category's templates as cards on the right. It
// doesn't block the file: the new, blank file is already open behind it, and a click anywhere
// outside the window (or Esc, or ×) closes it and keeps the blank file. A checkbox at the bottom
// turns it off for that kind of file (the same setting as in Settings ▸ Preferences ▸ New Files).
// Shared by Document, Spreadsheet, Presentation and Design; each mode supplies its own cards.

import { foldIntoInfo } from './info-tip';
import { fadeContent } from './motion';
import { keyForWindowOver } from './window-drop';

/** One template: a small picture, a name, and what picking it does. */
export interface TemplateCard {
  id: string;
  name: string;
  /** A short second line (a size, the fonts). */
  detail?: string;
  /** Longer words, shown when the pointer rests on the card. */
  tip?: string;
  /** What the template is for, in two lines under its name (the whole of it in the card's tip). */
  about?: string;
  /** A small icon (SVG markup) in place of the picture, beside the name and the whole description. */
  icon?: string;
  /** A larger picture shown beside the card while the pointer rests on it (the template's top rows, explained), its description under it. */
  zoom?(): HTMLElement | null | Promise<HTMLElement | null>;
  /** Draw the card's picture into `host`; called when the card first scrolls into view. */
  preview(host: HTMLElement): void | Promise<void>;
  pick(): void | Promise<void>;
}

export interface TemplateCategory {
  id: string;
  name: string;
  cards(): TemplateCard[] | Promise<TemplateCard[]>;
}

export interface TemplateWindowOptions {
  /** The mode the window is for: its edge and the picked category take that mode's color. */
  mode: 'drawing' | 'slides' | 'sheet' | 'document' | 'design';
  title: string;
  /** Help behind the "i" beside the title. */
  note?: string;
  categories: TemplateCategory[];
  /** An "All" category first: every category's cards in one scrolling list, a labeled divider before each category. */
  all?: boolean;
  /** The category shown first (else the first). */
  initial?: string;
  /** The card chosen when the window opens (the blank file): marked, and focused so Enter picks it. */
  initialCard?: string;
  /** The "Show templates when creating new …" checkbox. */
  showPref?: { label: string; get(): boolean; set(on: boolean): void };
  /** Block the program until a card is picked or the window closed (Design's New window). */
  modal?: boolean;
  /** Gives the new file the keyboard when the window closes, so the first key typed goes in it. */
  focusFile?(): void;
}

export interface TemplateWindow {
  close(): void;
  /** True when a card was picked, false when closed without one. */
  closed: Promise<boolean>;
}

/** The window open now (one at a time: opening another closes it). */
let current: TemplateWindow | null = null;

export function closeTemplateWindow(): void {
  current?.close();
}

export function showTemplateWindow(o: TemplateWindowOptions): TemplateWindow {
  current?.close();
  let done: (picked: boolean) => void = () => {};
  const closed = new Promise<boolean>((r) => { done = r; });
  const root = document.createElement(o.modal ? 'dialog' : 'div');
  root.className = `template-window tw-${o.mode}${o.modal ? ' tw-modal' : ''}`;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', o.title);
  root.tabIndex = -1;

  const head = document.createElement('div');
  head.className = 'tw-head';
  const h = document.createElement('h2');
  h.textContent = o.title;
  head.append(h);
  if (o.note) {
    const note = document.createElement('p');
    note.textContent = o.note;
    head.append(note);
    foldIntoInfo(note, h);
  }
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'tw-close';
  x.title = o.modal ? 'Close (Esc)' : 'Close (Esc): keep the blank file';
  x.setAttribute('aria-label', 'Close');
  x.textContent = '×';
  head.append(x);

  const body = document.createElement('div');
  body.className = 'tw-body';
  const list = document.createElement('div');
  list.className = 'tw-cats';
  list.setAttribute('role', 'tablist');
  list.setAttribute('aria-orientation', 'vertical');
  const grid = document.createElement('div');
  grid.className = 'tw-grid';
  grid.setAttribute('role', 'tabpanel');
  body.append(list, grid);
  root.append(head, body);

  if (o.showPref) {
    const foot = document.createElement('label');
    foot.className = 'tw-foot';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = o.showPref.get();
    const pref = o.showPref;
    box.addEventListener('change', () => pref.set(box.checked));
    foot.append(box, document.createTextNode(` ${pref.label}`));
    root.append(foot);
  }

  let isOpen = true;
  let workSeen: ResizeObserver | null = null;
  const finish = (picked: boolean) => {
    if (!isOpen) return;
    isOpen = false;
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', escAnywhere, true);
    removeEventListener('resize', place);
    io?.disconnect();
    workSeen?.disconnect();
    hideZoom();
    if (root instanceof HTMLDialogElement && root.open) root.close();
    root.remove();
    if (current === win) current = null;
    // (what the window held went with it; a box already clicked or typed in keeps the keyboard)
    if (!document.activeElement || document.activeElement === document.body) o.focusFile?.();
    done(picked);
  };
  x.addEventListener('click', () => finish(false));
  root.addEventListener('keydown', (e: Event) => {
    if ((e as KeyboardEvent).key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    finish(false);
  });
  if (root instanceof HTMLDialogElement) root.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
  // Esc closes the window wherever the keyboard is (the new file's page or grid may have taken it)
  const escAnywhere = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !isOpen || root.contains(e.target as Node | null) || keyForWindowOver(e, root)) return;
    if ((e.target as Element | null)?.closest?.('dialog, .info-pop, .menu, #backstage')) return;
    e.preventDefault();
    e.stopPropagation();
    finish(false);
  };
  document.addEventListener('keydown', escAnywhere, true);

  /** A press outside the window closes it (not one on a tip the window opened). */
  function outside(e: Event): void {
    const t = e.target as Element | null;
    if (!t || root.contains(t) || t.closest?.('.info-pop, dialog')) return;
    finish(false);
  }

  /** Over the work area (the page, sheet or slide), in the middle. */
  function place(): void {
    if (o.modal) return;
    const work = document.getElementById('work')?.getBoundingClientRect();
    const r = work && work.width > 200 && work.height > 200 ? work : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    const w = Math.min(r.width - 24, 900), hgt = Math.min(r.height - 24, 580);
    root.style.left = `${Math.round(r.left + (r.width - w) / 2)}px`;
    root.style.top = `${Math.round(r.top + Math.max(12, (r.height - hgt) / 2))}px`;
    root.style.width = `${Math.round(w)}px`;
    root.style.height = `${Math.round(hgt)}px`;
  }

  // pictures are drawn as their cards come into view
  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((seen) => {
      for (const s of seen) {
        if (!s.isIntersecting) continue;
        io!.unobserve(s.target);
        (s.target as HTMLElement & { draw?: () => void }).draw?.();
      }
    }, { root: grid, rootMargin: '120px' })
    : null;

  // a card's larger picture, beside it while the pointer rests on it
  let zoomEl: HTMLElement | null = null;
  let zoomTimer = 0;
  function hideZoom(): void {
    clearTimeout(zoomTimer);
    zoomEl?.remove();
    zoomEl = null;
  }
  const showZoom = (card: HTMLElement, c: TemplateCard) => {
    hideZoom();
    const asked = zoomTimer = window.setTimeout(async () => {
      if (!isOpen || !card.isConnected) return;
      let pic: HTMLElement | null = null;
      try { pic = (await c.zoom?.()) ?? null; } catch { pic = null; }
      // still resting on the same card
      if (!pic || asked !== zoomTimer || !isOpen || !card.isConnected || !card.matches(':hover')) return;
      const pop = document.createElement('div');
      pop.className = `tw-zoom tw-${o.mode}`;
      pop.setAttribute('role', 'tooltip');
      pop.append(pic);
      const about = c.about ?? c.tip;
      if (about) {
        const d = document.createElement('div');
        d.className = 'tw-zoom-about';
        d.textContent = about;
        pop.append(d);
      }
      document.body.append(pop);
      // fit the window: shrunk if wider than the room there is, beside the card where it fits
      const pad = 12, room = innerWidth - 2 * pad;
      const w = pop.offsetWidth, h = pop.offsetHeight;
      const k = Math.min(1, room / w, (innerHeight - 2 * pad) / h);
      if (k < 1) pic.style.zoom = String(k);
      // the description wraps at the picture's width (or a readable width under a narrow one)
      const text = pop.querySelector<HTMLElement>('.tw-zoom-about');
      if (text) text.style.maxWidth = `${Math.max(360, Math.round(pic.getBoundingClientRect().width))}px`;
      const pw = pop.offsetWidth, ph = pop.offsetHeight;
      const r = card.getBoundingClientRect();
      let left = r.right + 8;
      if (left + pw > innerWidth - pad) left = r.left - 8 - pw;
      if (left < pad) left = Math.max(pad, Math.min(innerWidth - pad - pw, r.left + r.width / 2 - pw / 2));
      let top = r.top;
      if (left === r.right + 8 || left === r.left - 8 - pw) top = Math.min(Math.max(pad, r.top), innerHeight - pad - ph);
      else top = r.bottom + 8 + ph < innerHeight - pad ? r.bottom + 8 : Math.max(pad, r.top - 8 - ph);
      Object.assign(pop.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` });
      zoomEl = pop;
    }, 450);
  };
  grid.addEventListener('scroll', hideZoom);
  // the default card's mark goes once another card takes the keyboard (one card looks chosen); the cards
  // are one Tab stop, the card last focused (the arrow keys move among them), so Tab reaches the checkbox
  grid.addEventListener('focusin', (e) => {
    const to = (e.target as HTMLElement).closest?.<HTMLElement>('.tw-card');
    if (!to) return;
    if (!to.classList.contains('tw-default')) grid.querySelector('.tw-default')?.classList.remove('tw-default');
    for (const c of grid.querySelectorAll<HTMLElement>('.tw-card')) c.tabIndex = c === to ? 0 : -1;
    // a card in a section's first row brings the section's name into view with it
    let before = to.previousElementSibling as HTMLElement | null;
    while (before?.classList.contains('tw-card') && before.offsetTop === to.offsetTop) before = before.previousElementSibling as HTMLElement | null;
    if (before?.classList.contains('tw-section')) before.scrollIntoView?.({ block: 'nearest' });
  });

  const makeCard = (c: TemplateCard): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = c.icon ? 'tw-card tw-card-icon' : 'tw-card';
    b.dataset.id = c.id;
    if (c.tip) b.title = c.tip;
    const pic = document.createElement('span') as HTMLElement & { draw?: () => void };
    pic.className = c.icon ? 'tw-icon' : 'tw-thumb';
    pic.setAttribute('aria-hidden', 'true');
    if (c.icon) pic.innerHTML = c.icon;
    else pic.draw = () => { try { void c.preview(pic); } catch { /* the card stays plain */ } };
    const name = document.createElement('strong');
    name.textContent = c.name;
    b.append(pic, name);
    if (c.detail) {
      const d = document.createElement('span');
      d.className = 'tw-detail';
      d.textContent = c.detail;
      b.append(d);
    }
    if (c.about) {
      const d = document.createElement('span');
      d.className = 'tw-about';
      d.textContent = c.about;
      b.append(d);
    }
    if (c.zoom) {
      b.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'touch') showZoom(b, c); });
      b.addEventListener('pointerleave', hideZoom);
      b.addEventListener('pointerdown', hideZoom);
    }
    b.addEventListener('click', async () => {
      if (!isOpen) return;
      try { await c.pick(); } finally { finish(true); }
    });
    // the arrow keys move from card to card; Left from a row's first card goes back to the categories
    b.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
      const cards = [...grid.querySelectorAll<HTMLButtonElement>('.tw-card')];
      const i = cards.indexOf(b);
      e.preventDefault();
      if (e.key === 'Home' || e.key === 'End') { cards[e.key === 'Home' ? 0 : cards.length - 1]?.focus(); return; }
      // (rows can be short where a section ends, so Up and Down go to the nearest card in the row above or below)
      if (e.key === 'ArrowLeft' && (i === 0 || cards[i - 1].offsetTop !== b.offsetTop)) { tabs.get(showing)?.focus(); return; }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { cards[Math.min(cards.length - 1, Math.max(0, i + (e.key === 'ArrowLeft' ? -1 : 1)))]?.focus(); return; }
      const down = e.key === 'ArrowDown';
      const rows = cards.filter((c) => down ? c.offsetTop > b.offsetTop : c.offsetTop < b.offsetTop);
      if (!rows.length) return;
      const top = down ? Math.min(...rows.map((c) => c.offsetTop)) : Math.max(...rows.map((c) => c.offsetTop));
      const row = rows.filter((c) => c.offsetTop === top);
      row.reduce((a, c) => Math.abs(c.offsetLeft - b.offsetLeft) < Math.abs(a.offsetLeft - b.offsetLeft) ? c : a).focus();
    });
    if (pic.draw) { if (io) io.observe(pic); else pic.draw(); }
    return b;
  };

  /** A category's cards, or (All) every category's under its name. */
  type Section = { name: string; cards: TemplateCard[] };
  type Cat = { id: string; name: string; cards: () => Promise<TemplateCard[]>; sections?: () => Promise<Section[]> };
  const load = (c: TemplateCategory) => async () => c.cards();
  const cats: Cat[] = o.categories.map((c) => ({ id: c.id, name: c.name, cards: load(c) }));
  if (o.all) {
    // (made once for the window: the All count and the list share it)
    let made: Promise<Section[]> | null = null;
    const sections = (): Promise<Section[]> => made ??= (async () => {
      const seen = new Set<string>();
      const lists = await Promise.all(o.categories.map((c) => c.cards()));
      return o.categories.map((c, i) => ({ name: c.name, cards: lists[i].filter((t) => !seen.has(t.id) && !!seen.add(t.id)) })).filter((x) => x.cards.length);
    })();
    cats.unshift({ id: 'all', name: 'All', sections, cards: async () => (await sections()).flatMap((x) => x.cards) });
  }
  /** The divider before a category's cards in All: its name (a heading, for screen readers) and a line, across the whole row. */
  const divider = (name: string): HTMLElement => {
    const d = document.createElement('div');
    d.className = 'tw-section';
    d.setAttribute('role', 'heading');
    d.setAttribute('aria-level', '3');
    d.textContent = name;
    return d;
  };
  const tabs = new Map<string, HTMLButtonElement>();
  let showing = '';
  const show = async (id: string, focus = false, opening = false) => {
    // (a card's larger picture goes with its category: a card taken away hears no pointerleave)
    hideZoom();
    showing = id;
    for (const [k, b] of tabs) { b.setAttribute('aria-selected', String(k === id)); b.tabIndex = k === id ? 0 : -1; }
    if (focus) tabs.get(id)?.focus();
    const cat = cats.find((c) => c.id === id)!;
    grid.setAttribute('aria-label', cat.name);
    const another = grid.childElementCount > 0;
    const parts = cat.sections ? await cat.sections() : [{ name: '', cards: await cat.cards() }];
    if (showing !== id || !isOpen) return;
    io?.disconnect();
    grid.replaceChildren(...parts.flatMap((x) => [...(x.name ? [divider(x.name)] : []), ...x.cards.map(makeCard)]));
    // one Tab stop in the cards: the default card where there is one, else the first
    const all = [...grid.querySelectorAll<HTMLButtonElement>('.tw-card')];
    const stop = all.find((b) => b.dataset.id === o.initialCard) ?? all[0];
    for (const b of all) b.tabIndex = b === stop ? 0 : -1;
    // another category's templates fade in (the maintainer's note on Motion Choices); the first ones come with the window's own fade
    if (another) fadeContent(grid);
    grid.scrollTop = 0;
    // the default choice (the blank file) stands out, and takes the keyboard when the window opens
    const chosen = o.initialCard ? [...grid.querySelectorAll<HTMLButtonElement>('.tw-card')].find((b) => b.dataset.id === o.initialCard) : undefined;
    if (chosen) {
      chosen.classList.add('tw-default');
      if (opening) chosen.focus();
    }
  };
  for (const c of cats) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tw-cat';
    b.setAttribute('role', 'tab');
    const n = document.createElement('span');
    n.textContent = c.name;
    const k = document.createElement('span');
    k.className = 'tw-count';
    b.append(n, k);
    void c.cards().then((list) => { k.textContent = list.length ? String(list.length) : ''; });
    b.addEventListener('click', () => void show(c.id));
    b.addEventListener('keydown', (e) => {
      const i = cats.indexOf(c);
      // Right (or Enter) goes into the cards, where the arrows move and Enter picks
      if (e.key === 'ArrowRight' || e.key === 'Enter') { const card = grid.querySelector<HTMLButtonElement>('.tw-card'); if (card) { e.preventDefault(); card.focus(); } return; }
      const j = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? cats.length - 1 : -1;
      if (j < 0 || j >= cats.length || j === i) return;
      e.preventDefault();
      void show(cats[j].id, true);
    });
    tabs.set(c.id, b);
    list.append(b);
  }

  const win: TemplateWindow = { close: () => finish(false), closed };
  current = win;
  document.body.append(root);
  if (root instanceof HTMLDialogElement) root.showModal();
  else {
    place();
    addEventListener('resize', place);
    // the new file's ribbon and panes settle after the window opens (New Design sat over the ribbon): follow the work area
    const work = document.getElementById('work');
    if (work && typeof ResizeObserver === 'function') { workSeen = new ResizeObserver(() => { if (isOpen) place(); }); workSeen.observe(work); }
    setTimeout(() => { if (isOpen) place(); }, 300);
    // (added after the click that opened the window has finished)
    setTimeout(() => { if (isOpen) document.addEventListener('pointerdown', outside, true); }, 0);
  }
  let first = o.initial ?? '';
  if (!tabs.has(first)) first = cats[0]?.id ?? '';
  if (first) void show(first, true, true);
  // the new file's own view takes the keyboard as it opens: take it back (to the blank file's card when
  // it is showing), so Enter, the arrow keys and Esc work at once
  const refocus = () => {
    if (!isOpen || root.contains(document.activeElement)) return;
    (grid.querySelector<HTMLButtonElement>('.tw-card.tw-default') ?? tabs.get(showing) ?? root).focus();
  };
  setTimeout(refocus, 0);
  setTimeout(refocus, 250);
  return win;
}
