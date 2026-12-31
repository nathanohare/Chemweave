// The Settings window: every setting in one place, with a list of pages on the left and a search
// box, as in Office. Each page is one of the program's settings windows shown inside this one
// (the menu items that used to open them now open their page here). Saving or cancelling a
// page shows it again with what it now holds.
//
// Every page ends the same way, in a bar along the window's foot: Apply uses the page's
// settings now and keeps them. On a page about the open file (Drawing Style), Apply is for that
// file and Set as Default is for new files too; elsewhere the two do the same. Leaving a page, or the
// window, with changes not yet applied asks whether to apply them or throw them away.

import { hostNextDialog, setPreviewSlot } from './dialog-host';
import { fadeContent } from './motion';

export interface SettingsPage {
  id: string;
  title: string;
  /** The heading it sits under in the list of pages (pages of a group are listed together). */
  group?: string;
  /** Words to find it by (the names of its settings). */
  words: string;
  /** Open the page's settings window (it opens inside this one). */
  open: () => void | Promise<void>;
  /** A page of buttons that do things (export, file types), with no settings to apply: no Apply bar. */
  actions?: boolean;
  /** A page about the open file (Drawing Style): Apply is for that file, Set as Default for new files too. */
  perFile?: boolean;
  /** Optional handler to restore all settings on this page to Chemweave defaults. */
  reset?: () => void | Promise<void>;
  /** Wider layout for pages without a preview aside (such as Keyboard Shortcuts). */
  wide?: boolean;
}

/** Redirects a retired or merged page ID to its consolidated page and optional `[data-sec]` section. */
export interface SettingsAlias {
  page: string;
  section?: string;
}

/** How a page's settings were put to use: for now, or kept as the default. */
export type ApplyMode = 'apply' | 'default';

/** What the window needs from the program: the settings as they stand, and what to do once a page is applied. */
export interface SettingsHost {
  /** Every setting now, as plain data (compared before and after a page, and put back on Discard). */
  snapshot(): Record<string, unknown>;
  /** Put settings back as they were (Discard on a page that changes things as you go). */
  restore(s: Record<string, unknown>): void;
  /** A page was applied: `before` is how the settings stood before it. */
  applied(page: string, mode: ApplyMode, before: Record<string, unknown>): void;
}

/** The pages whose title or words have every word of `q`, best first (title matches before word matches). */
export function findPages(pages: SettingsPage[], q: string): SettingsPage[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return pages;
  const has = (s: string) => words.every((w) => s.toLowerCase().includes(w));
  return [...pages.filter((p) => has(p.title)), ...pages.filter((p) => !has(p.title) && has(`${p.title} ${p.words}`))];
}

/** The settings that differ between two snapshots (by key). */
export function changedKeys(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

/** The values of a page's boxes and on/off format buttons (Bold, Italic), to tell whether anything was changed in it. */
function formState(root: HTMLElement): string {
  // (a control that keeps its value outside any field, such as a color button, says it in data-state;
  // coordinators #796, from #521)
  return [...root.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | HTMLButtonElement>('input, select, textarea, button.md-toggle[aria-pressed], [data-state]')]
    .filter((el) => !el.closest('.sw-foot, [data-no-dirty]') && el.type !== 'search')
    .map((el) => (el.dataset.state !== undefined ? el.dataset.state : el instanceof HTMLButtonElement ? String(el.getAttribute('aria-pressed'))
      : el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') ? String(el.checked) : el.value))
    .join('\u0001');
}

const isCancel = (b: HTMLButtonElement) => /^(Cancel|Close)$/.test(b.textContent?.trim() ?? '');

export class SettingsWindow {
  private d: HTMLDialogElement | null = null;
  private list!: HTMLElement;
  private pane!: HTMLElement;
  private aside!: HTMLElement;
  private foot!: HTMLElement;
  private applyBtn!: HTMLButtonElement;
  private defaultBtn!: HTMLButtonElement;
  private resetBtn!: HTMLButtonElement;
  private scopeBadge!: HTMLElement;
  private search!: HTMLInputElement;
  private page = '';
  private targetSection: string | undefined;
  private reopen = 0;
  /** The page's own window, shown in the pane. */
  private current: HTMLDialogElement | null = null;
  /** The page's own button that applies it (its Save, OK or Apply), when it has one. */
  private submit: HTMLButtonElement | null = null;
  /** How things stood as the page opened: the settings, and its boxes. */
  private start: { settings: Record<string, unknown>; form: string } | null = null;
  /** The page's open() still running, with the way it is being applied once it is. */
  private running: Promise<void> = Promise.resolve();
  private pending: { mode: ApplyMode; before: Record<string, unknown> } | null = null;
  /** A question about unapplied changes is showing. */
  private asking = false;

  /** While a page is being applied: whether as the default (a page about the open file reads this). */
  mode: ApplyMode = 'apply';

  /** Watches the page's pane for the page's own window (disconnected when a window made for one opening closes). */
  private watcher: MutationObserver | null = null;

  /** `title`: the window's name (Settings); `noDefault`: Apply only, with no Set as Default (settings kept in a file, such as an SI project's); `once`: made for one opening, so closing it takes it out of the page. */
  constructor(
    private pages: SettingsPage[],
    private host: SettingsHost | null = null,
    private opts: { title?: string; noDefault?: boolean; once?: boolean; aliases?: Record<string, SettingsAlias> } = {},
  ) {}

  get isOpen(): boolean { return !!this.d?.open; }

  /** The pane on the right where a page shows a preview (empty for pages without one). */
  get previewPane(): HTMLElement | null { return this.d?.open ? this.aside : null; }

  /** Open at a page (by id, or an alias of a consolidated page), or at the first. */
  open(id = this.pages[0].id): void {
    const resolved = this.resolveTarget(id);
    this.targetSection = resolved.section;
    this.build();
    if (!this.d!.open) this.d!.showModal();
    this.search.value = '';
    this.fillList();
    void this.go(resolved.page, resolved.section);
    // keep initial focus on the window itself (not the search box or a page's first box) so opening Settings doesn't draw a heavy focus ring in the header; typing still searches (keydown above)
    requestAnimationFrame(() => { if (this.d?.open) this.d.focus({ preventScroll: true }); });
  }

  /**
   * Settings were changed from outside the page showing (Import Settings): the page is built again
   * from them, so they are what it starts from, and Discard or closing doesn't put the old ones back.
   * True when a page was showing. `pages`: only these pages are built again (settings that touch no
   * other page, as a file of shortcuts only), so what is typed on another page is kept; `keys`, the
   * settings imported, become the starting point of the page left as it is, so its Discard or closing
   * doesn't put them back.
   */
  reloadPage(pages?: readonly string[], keys?: readonly string[]): boolean {
    if (!this.d?.open || !this.current) return false;
    if (pages && !pages.includes(this.page)) {
      if (this.start && keys) {
        const now = this.snap();
        const settings = { ...this.start.settings };
        for (const k of keys) settings[k] = now[k];
        this.start = { ...this.start, settings };
        this.refreshBar();
      }
      return true;
    }
    this.show(this.page);
    return true;
  }

  private resolveTarget(id: string): { page: string; section?: string } {
    const alias = this.opts.aliases?.[id];
    if (alias) return { page: alias.page, section: alias.section };
    return { page: id };
  }

  private build(): void {
    if (this.d) return;
    const d = document.createElement('dialog');
    const title = this.opts.title ?? 'Settings';
    d.className = 'settings-window' + (this.opts.noDefault ? ' sw-no-default' : '');
    d.tabIndex = -1;
    d.setAttribute('aria-label', title);
    d.innerHTML = `<div class="sw-head"><h2>${title.replace(/[<&]/g, '')}</h2><span class="sw-scope-badge" hidden>Applies to active file</span><div class="sw-search-wrap"><svg class="sw-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg><input type="search" class="sw-search" placeholder="Find a setting" aria-label="Find a setting"></div><button type="button" class="sw-close" title="Close (Esc)">×</button></div>`
      + `<div class="sw-body"><nav class="sw-list" aria-label="Pages"></nav><div class="sw-pane"></div><div class="sw-aside" role="complementary" aria-label="Preview" hidden></div></div>`
      + `<div class="sw-foot"><button type="button" class="sw-reset" title="Restore the settings on this page to Chemweave defaults" hidden>Reset Page</button><span class="sw-note muted"></span><button type="button" class="sw-close-btn" title="Close (Esc)">Close</button><button type="button" class="sw-default" title="Use these settings now and keep them: for next time, and for new files">Set as Default</button><button type="button" class="primary sw-apply" title="Use these settings now and keep them for next time">Apply</button></div>`;
    this.list = d.querySelector('.sw-list')!;
    this.pane = d.querySelector('.sw-pane')!;
    this.aside = d.querySelector('.sw-aside')!;
    this.foot = d.querySelector('.sw-foot')!;
    this.applyBtn = d.querySelector('.sw-apply')!;
    this.defaultBtn = d.querySelector('.sw-default')!;
    this.resetBtn = d.querySelector('.sw-reset')!;
    this.scopeBadge = d.querySelector('.sw-scope-badge')!;
    this.search = d.querySelector('.sw-search')!;
    d.querySelector('.sw-close')!.addEventListener('click', () => void this.close());
    d.querySelector('.sw-close-btn')!.addEventListener('click', () => void this.close());
    this.applyBtn.addEventListener('click', () => void this.commit('apply'));
    this.defaultBtn.addEventListener('click', () => void this.commit('default'));
    this.resetBtn.addEventListener('click', () => void this.resetPage());
    d.addEventListener('cancel', (e) => { e.preventDefault(); void this.close(); });
    // (a click outside closes it as Esc does: close() asks about changes not yet applied itself)
    d.dataset.outsideClick = 'cancel';
    // Esc closes the whole window, wherever the focus is: a page would otherwise take it as its
    // own Cancel and simply be shown again
    // typing a letter with no text box in hand (the window itself, a page name, an "i") goes into Find a setting
    d.addEventListener('keydown', (e) => {
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey || e.key === ' ' || e.defaultPrevented) return;
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"], .kb-remap-search, .recording, .sw-unapplied')) return;
      this.search.focus({ preventScroll: true });
    });
    d.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      // An open list, palette, shortcut search or key recording takes Esc first.
      // The confirmation dialog also handles Esc itself so the person can keep editing.
      if (t?.closest('select, [aria-expanded="true"], .colour-pop, .kb-remap-search, .recording, .sw-unapplied')) return;
      e.preventDefault();
      e.stopPropagation();
      // (Esc in the search box clears it first, as in the shortcut search)
      if (t === this.search && this.search.value) {
        this.search.value = '';
        this.search.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      // (and so does Esc in a page's own search box, such as Find a warning)
      if (t instanceof HTMLInputElement && t.type === 'search' && t.value) {
        t.value = '';
        t.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      void this.close();
    }, true);
    this.search.addEventListener('input', () => {
      const found = this.fillList();
      // (a page with changes not yet applied stays while typing: Enter or a click on a page leaves it,
      // asking about them first, rather than a question popping up in the middle of a word)
      if (found.length && !found.some((p) => p.id === this.page) && !this.dirty()) void this.go(found[0].id);
      else this.highlightSearch();
    });
    this.search.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const found = findPages(this.pages, this.search.value);
      if (this.search.value.trim() && found.length && !found.some((p) => p.id === this.page)) void this.go(found[0].id).then((there) => { if (there) this.enterPage(); });
      else this.enterPage();
    });
    // (typing on, or going elsewhere, before the page is there: the keys stay where the person has them)
    for (const type of ['input', 'blur']) this.search.addEventListener(type, () => { this.entering = false; });
    // a page's own Save (or the bar's Apply, which presses it) applies it: note how things stood first
    this.pane.addEventListener('submit', () => {
      if (!this.pending) this.pending = { mode: this.mode, before: this.snap() };
    }, true);
    // the bar shows whether there is anything to apply
    const changed = () => this.refreshBar();
    this.pane.addEventListener('input', changed);
    this.pane.addEventListener('change', changed);
    this.pane.addEventListener('click', () => setTimeout(changed, 0));
    // a page saved or cancelled closes its window: show the page again, with its new values
    this.watcher = new MutationObserver((records) => {
      for (const r of records) {
        for (const n of r.addedNodes) if (n instanceof HTMLDialogElement) { this.current = n; this.fitPage(n); if (this.entering) this.enterPage(); }
        for (const n of r.removedNodes) if (n === this.current) this.pageClosed();
      }
    });
    this.watcher.observe(this.pane, { childList: true });
    this.pane.addEventListener('close', (e) => { if (e.target === this.current) this.pageClosed(); }, true);
    document.body.append(d);
    this.d = d;
  }

  /** Enter was pressed in Find a setting while the page was still opening. */
  private entering = false;

  /** Put the keys in the page showing, or in the one opening once it is there. */
  private enterPage(): void {
    this.entering = !this.current;
    this.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
  }

  private snap(): Record<string, unknown> {
    return this.host ? this.host.snapshot() : {};
  }

  /** A page's window has come into the pane: its own buttons give way to the bar's. */
  private fitPage(dlg: HTMLDialogElement): void {
    const p = this.pageOf(this.page);
    const buttons = [...dlg.querySelectorAll<HTMLButtonElement>('button')];
    this.submit = buttons.find((b) => b.type === 'submit') ?? null;
    if (!p.actions) {
      // the page's Save and Cancel (or Close) are the bar's Apply and the window's close now
      if (this.submit) this.submit.classList.add('sw-hidden');
      for (const b of buttons) if (isCancel(b)) b.classList.add('sw-hidden');
      for (const row of dlg.querySelectorAll<HTMLElement>('.ask-buttons, .dialog-buttons, .buttons')) {
        if ([...row.children].every((c) => c.classList.contains('sw-hidden'))) row.classList.add('sw-hidden');
      }
    }
    // a frame later, once the page has filled its boxes
    requestAnimationFrame(() => {
      this.start = { settings: this.snap(), form: formState(dlg) };
      this.refreshBar();
      if (this.targetSection) {
        const sec = this.pane.querySelector<HTMLElement>(`[data-sec="${CSS.escape(this.targetSection)}"]`);
        this.targetSection = undefined;
        sec?.scrollIntoView({ block: 'start' });
      }
      this.highlightSearch();
    });
  }

  private pageOf(id: string): SettingsPage {
    return this.pages.find((x) => x.id === id) ?? this.pages[0];
  }

  /** Changes on the page not yet applied. */
  private dirty(): boolean {
    if (!this.start || this.pageOf(this.page).actions) return false;
    if (this.current && formState(this.current) !== this.start.form) return true;
    // (a page can say it has something to apply with nothing changed: a test that did not work, to run again)
    if (this.current?.querySelector('[data-unapplied]')) return true;
    return !!this.host && changedKeys(this.start.settings, this.snap()).length > 0;
  }

  private refreshBar(): void {
    const page = this.pageOf(this.page);
    const actions = page.actions;
    this.foot.classList.toggle('sw-actions', !!actions);
    this.scopeBadge.hidden = !page.perFile;
    this.defaultBtn.hidden = !page.perFile || !!this.opts.noDefault;
    this.resetBtn.hidden = !!actions || !page.reset;
    this.applyBtn.title = page.perFile ? 'Use these settings in the open file' : 'Use these settings now and keep them for next time';
    this.defaultBtn.title = page.perFile ? 'Use these settings in the open file, and for new files too' : 'Use these settings now and keep them: for next time, and for new files';
    const dirty = this.dirty();
    this.applyBtn.disabled = !dirty;
    const note = this.foot.querySelector('.sw-note')!;
    note.textContent = actions ? '' : dirty ? 'Changes not applied yet' : '';
  }

  private async resetPage(): Promise<void> {
    const p = this.pageOf(this.page);
    if (!p.reset) return;
    const answer = await askResetPage(this.d!, p.title);
    if (!answer) return;
    const before = this.snap();
    await p.reset();
    this.host?.applied(p.id, 'apply', before);
    clearTimeout(this.reopen);
    this.show(p.id);
  }

  /** Highlight individual rows on the active page matching the search query, scrolling the first hit into view. */
  private highlightSearch(): void {
    for (const el of this.pane.querySelectorAll('.sw-match')) el.classList.remove('sw-match');
    const words = this.search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return;
    let first: HTMLElement | null = null;
    const candidates = this.pane.querySelectorAll<HTMLElement>('.ask-row, .md-row, .hk-opt, .ty-row, .as-item, .mc-item, h3');
    for (const row of candidates) {
      const hay = `${row.textContent ?? ''} ${row.getAttribute('title') ?? ''} ${row.dataset.words ?? ''}`.toLowerCase();
      if (words.every((w) => hay.includes(w))) {
        row.classList.add('sw-match');
        first ??= row;
      }
    }
    first?.scrollIntoView({ block: 'nearest' });
  }

  /**
   * Apply the page (Apply, or Set as Default): its own Save does the work where it has one;
   * a page that changes things as you go has already done it.
   */
  private async commit(mode: ApplyMode): Promise<void> {
    const p = this.pageOf(this.page);
    if (p.actions) return;
    this.mode = mode;
    try {
      if (this.submit?.isConnected) {
        this.pending = { mode, before: this.start?.settings ?? this.snap() };
        const form = this.submit.form;
        if (form) form.requestSubmit(this.submit); else this.submit.click();
        await this.running;
        // (the page shows again with what it now holds)
      } else {
        this.host?.applied(p.id, mode, this.start?.settings ?? this.snap());
        if (this.current) this.start = { settings: this.snap(), form: formState(this.current) };
      }
    } finally {
      this.mode = 'apply';
    }
    this.refreshBar();
  }

  private pageClosed(): void {
    this.current = null;
    this.submit = null;
    clearTimeout(this.reopen);
    // once the page has finished applying what it was given
    void this.running.then(() => {
      clearTimeout(this.reopen);
      this.reopen = window.setTimeout(() => { if (this.d?.open && !this.current) this.show(this.page); }, 30);
    });
  }

  /**
   * Changes not applied: ask what to do with them. Resolves true to carry on (applied or
   * thrown away), false to stay on the page.
   */
  private async settle(): Promise<boolean> {
    if (!this.dirty()) return true;
    if (this.asking) return false;
    this.asking = true;
    const title = this.pageOf(this.page).title;
    const answer = await askUnapplied(this.d!, title, this.opts.noDefault || !this.pageOf(this.page).perFile);
    this.asking = false;
    if (answer === 'stay') return false;
    if (answer === 'discard') {
      // a page that changes things as you go is put back as it was
      if (this.host && this.start && changedKeys(this.start.settings, this.snap()).length) this.host.restore(this.start.settings);
      return true;
    }
    await this.commit(answer);
    return true;
  }

  async close(): Promise<void> {
    if (!(await this.settle())) return;
    clearTimeout(this.reopen);
    hostNextDialog(null);
    setPreviewSlot(null);
    const was = this.current;
    this.current = null;
    this.start = null;
    this.d?.close();
    this.pane?.replaceChildren();
    this.aside?.replaceChildren();
    was?.close();
    // (a window made for one opening, as each Project Settings is: taken out of the page with its watcher, not left behind closed)
    if (this.opts.once && this.d) {
      this.watcher?.disconnect();
      this.watcher = null;
      this.d.remove();
      this.d = null;
    }
  }

  private fillList(): SettingsPage[] {
    const found = findPages(this.pages, this.search.value);
    // the whole list sits under its group headings; a search shows its matches alone, best first
    const grouped = !this.search.value.trim();
    let group = '';
    this.list.replaceChildren(...found.flatMap((p) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.page = p.id;
      b.textContent = p.title;
      // (the name in full where a narrow window cuts it short)
      b.title = p.title;
      b.classList.toggle('on', p.id === this.page);
      b.addEventListener('click', () => void this.go(p.id));
      if (!grouped || !p.group || p.group === group) return [b];
      group = p.group;
      const h = document.createElement('h3');
      h.className = 'sw-group';
      h.textContent = group;
      return [h, b];
    }));
    if (!found.length) {
      const none = document.createElement('p');
      none.className = 'muted';
      none.textContent = 'No settings match.';
      this.list.append(none);
    }
    return found;
  }

  /** Move to a page, after asking about changes left on this one. False when they are kept, and the page with them. */
  private async go(id: string, section?: string): Promise<boolean> {
    const resolved = this.resolveTarget(id);
    const targetId = resolved.page;
    const sec = section ?? resolved.section;
    if (this.page === targetId && this.current) {
      // the page already showing: keep what is typed on it (building it again would drop unapplied changes), only move to the section asked for
      // (and the section asked for is not kept for the page's next rebuild, after Apply, to jump to)
      this.targetSection = undefined;
      if (sec) this.pane.querySelector<HTMLElement>(`[data-sec="${CSS.escape(sec)}"]`)?.scrollIntoView({ block: 'start' });
      return true;
    }
    if (this.page && this.page !== targetId && this.current && !(await this.settle())) {
      for (const b of this.list.querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('on', b.dataset.page === this.page);
      return false;
    }
    this.targetSection = sec;
    this.show(targetId);
    return true;
  }

  private show(id: string): void {
    // (a window made for one opening that has closed meanwhile shows nothing)
    if (!this.d) return;
    const p = this.pageOf(id);
    this.page = p.id;
    for (const b of this.list.querySelectorAll<HTMLButtonElement>('button')) b.classList.toggle('on', b.dataset.page === p.id);
    // a page left unsaved is dropped, as Cancel would
    const was = this.current;
    this.current = null;
    this.submit = null;
    this.start = null;
    this.pane.replaceChildren();
    this.aside.replaceChildren();
    this.aside.hidden = true;
    this.d!.classList.remove('with-preview');
    this.d!.classList.toggle('sw-wide', !!p.wide);
    if (was) was.close();
    clearTimeout(this.reopen);
    hostNextDialog(this.pane);
    setPreviewSlot(this.aside);
    this.refreshBar();
    // (a page that can't open is said nowhere else, whether it fails at once or later)
    let opening: void | Promise<void>;
    try { opening = p.open(); } catch (e) { opening = Promise.reject(e); }
    // the new page fades in, once it is built (before it is first drawn)
    const pane = this.pane;
    requestAnimationFrame(() => { if (this.page === p.id) fadeContent(pane); });
    this.running = Promise.resolve(opening).then(() => {
      const done = this.pending;
      this.pending = null;
      if (done && this.host) this.host.applied(p.id, done.mode, done.before);
    }, () => { this.pending = null; });
  }
}

/** Apply, Set as Default, Discard, or stay on the page. */
function askUnapplied(over: HTMLDialogElement, title: string, noDefault = false): Promise<ApplyMode | 'discard' | 'stay'> {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'ask sw-unapplied';
    d.innerHTML = `<form method="dialog"><h2>Apply your changes?</h2><p class="muted"></p><p class="ask-buttons">`
      + `<button type="button" data-a="stay">Keep Editing</button><button type="button" data-a="discard">Discard</button>`
      + (noDefault ? '' : `<button type="button" data-a="default">Set as Default</button>`) + `<button type="button" class="primary" data-a="apply">Apply</button></p></form>`;
    d.querySelector('p.muted')!.textContent = `${title} has changes that haven't been applied.`;
    let done = false;
    const finish = (a: ApplyMode | 'discard' | 'stay') => { if (done) return; done = true; d.close(); d.remove(); resolve(a); };
    for (const b of d.querySelectorAll<HTMLButtonElement>('button')) b.addEventListener('click', () => finish(b.dataset.a as ApplyMode | 'discard' | 'stay'));
    d.addEventListener('cancel', (e) => { e.preventDefault(); finish('stay'); });
    over.append(d);
    d.showModal();
    d.querySelector<HTMLButtonElement>('.primary')!.focus();
  });
}

function askResetPage(over: HTMLDialogElement, title: string): Promise<boolean> {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'ask sw-unapplied';
    d.innerHTML = `<form method="dialog"><h2>Reset ${title.replace(/[<&]/g, '')}?</h2><p class="muted">Restore every setting on ${title.replace(/[<&]/g, '')} to its Chemweave default?</p><p class="ask-buttons"><button type="button" data-a="cancel">Cancel</button><button type="button" class="primary" data-a="reset">Reset Page</button></p></form>`;
    let done = false;
    const finish = (ok: boolean) => { if (done) return; done = true; d.close(); d.remove(); resolve(ok); };
    d.querySelector('[data-a="cancel"]')!.addEventListener('click', () => finish(false));
    d.querySelector('[data-a="reset"]')!.addEventListener('click', () => finish(true));
    d.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
    over.append(d);
    d.showModal();
    d.querySelector<HTMLButtonElement>('[data-a="cancel"]')!.focus();
  });
}
