// @vitest-environment jsdom
//
// The File tab (src/ui/backstage.ts): with the menu bar off, a File tab leads each ribbon's tabs and
// opens a page with the menus down the left; the chosen menu shows on the right, Esc closes it and
// the keys go back to where they were.
import { describe, expect, it, vi } from 'vitest';
import { Backstage, addFileTabs, fileTabs } from '../src/ui/backstage';

function ribbons(): void {
  document.body.innerHTML = `
    <header><button id="work">work</button></header>
    <div class="ribbon"><div class="rb-tabs"><div class="rb-tablist" role="tablist"><button role="tab">Home</button></div></div></div>
    <div class="ribbon"><div class="rb-tabs"><div class="rb-tablist" role="tablist"><button role="tab">Home</button></div></div></div>`;
}

describe('the File tab', () => {
  it('leads every ribbon\'s tabs once, outside the tab list', () => {
    ribbons();
    const open = vi.fn();
    addFileTabs(open);
    addFileTabs(open);
    const tabs = fileTabs();
    expect(tabs).toHaveLength(2);
    for (const b of tabs) {
      expect(b.textContent).toBe('File');
      expect(b.parentElement!.firstElementChild).toBe(b);
      expect(b.closest('[role="tablist"]')).toBeNull();
      expect(b.getAttribute('role')).toBeNull();
    }
    tabs[1].click();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('opens on a menu, moves between menus, and closes with Esc back to where the keys were', () => {
    ribbons();
    addFileTabs(() => {});
    const shown: number[] = [];
    const closed = vi.fn();
    const bs = new Backstage({ menus: () => [{ name: 'File' }, { name: 'Edit' }, { name: 'Help' }], show: (i) => shown.push(i), closed });
    const work = document.getElementById('work')!;
    work.focus();
    expect(bs.isOpen).toBe(false);
    bs.openAt(1, false);
    expect(bs.isOpen).toBe(true);
    expect(bs.current).toBe(1);
    expect(shown).toEqual([1]);
    expect(document.body.classList.contains('backstage-open')).toBe(true);
    for (const b of fileTabs()) expect(b.getAttribute('aria-expanded')).toBe('true');
    const nav = [...bs.el.querySelectorAll<HTMLButtonElement>('nav button[data-i]')];
    expect(nav.map((b) => b.textContent)).toEqual(['File', 'Edit', 'Help']);
    expect(nav[1].getAttribute('aria-current')).toBe('page');
    expect(document.activeElement).toBe(nav[1]);
    // the arrow keys go down the list, showing each menu
    nav[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(bs.current).toBe(2);
    // a click on a name shows that menu
    bs.el.querySelector<HTMLButtonElement>('nav button[data-i="0"]')!.click();
    expect(bs.current).toBe(0);
    expect(shown).toEqual([1, 2, 0]);
    // Esc on the list closes the page, and the keys go back
    bs.el.querySelector<HTMLButtonElement>('nav button[data-i="0"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(bs.isOpen).toBe(false);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(work);
    expect(document.body.classList.contains('backstage-open')).toBe(false);
    for (const b of fileTabs()) expect(b.getAttribute('aria-expanded')).toBe('false');
  });

  it('closes from its back button, and only once', () => {
    ribbons();
    const closed = vi.fn();
    const bs = new Backstage({ menus: () => [{ name: 'File' }], show: () => {}, closed });
    bs.openAt(0, false);
    bs.el.querySelector<HTMLButtonElement>('.bs-back')!.click();
    bs.close();
    expect(bs.isOpen).toBe(false);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('writes menu names as text', () => {
    ribbons();
    const bs = new Backstage({ menus: () => [{ name: '<img src=x onerror=alert(1)>' }], show: () => {}, closed: () => {} });
    bs.openAt(0, false);
    expect(bs.el.querySelector('img')).toBeNull();
  });
});

describe('the File tab\'s list of menus from the keyboard', () => {
  it('keeps the keys on the list as Down and Up move through it', () => {
    ribbons();
    const bs = new Backstage({ menus: () => [{ name: 'File' }, { name: 'Edit' }, { name: 'View' }], show: () => {}, closed: () => {} });
    bs.openAt(0, false);
    const at = () => (document.activeElement as HTMLElement).textContent;
    expect(at()).toBe('File');
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(at()).toBe('Edit');
    expect(bs.current).toBe(1);
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(at()).toBe('View');
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    expect(at()).toBe('Edit');
    expect(bs.el.querySelector('[aria-current="page"]')!.textContent).toBe('Edit');
  });

  it('puts what is under it out of the keys\' reach while it shows, and gives it back', () => {
    ribbons();
    const work = document.createElement('main');
    document.body.append(work);
    const bs = new Backstage({ menus: () => [{ name: 'File' }], show: () => {}, closed: () => {} });
    bs.openAt(0, false);
    expect(work.hasAttribute('inert')).toBe(true);
    expect(document.querySelector('header')!.hasAttribute('inert')).toBe(false);
    expect(bs.el.getAttribute('role')).toBe('dialog');
    bs.close();
    expect(work.hasAttribute('inert')).toBe(false);
  });
});

describe('the single-column File view sections (src/ui/file-view-pages.ts)', () => {
  const MODES = ['drawing', 'document', 'slides', 'sheet', 'design', 'si'];
  /** index.html as the app has it: the Insert menu is made from the command list. */
  async function page(): Promise<Document> {
    const { readFileSync } = await import('node:fs');
    const { INSERT_MENU, renderMenu } = await import('../src/commands/registry');
    const doc = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    renderMenu(doc.getElementById('insert-menu')!, INSERT_MENU);
    return doc;
  }
  async function lib() { return import('../src/ui/file-view-pages'); }
  async function render(id: string, mode: string, opts: { why?: (cmd: string) => string | null; root?: Document; recent?: HTMLElement } = {}) {
    const { fileViewSections, renderFileSection } = await lib();
    const root = opts.root ?? (await page());
    const pane = document.createElement('div');
    const sec = fileViewSections({ developer: true }).find((s) => s.id === id)!;
    const menu = renderFileSection(pane, sec, { mode, root, whyCannotRun: opts.why ?? (() => null), recentEl: opts.recent });
    return { pane, menu, cmds: [...menu.querySelectorAll<HTMLButtonElement>('button[data-cmd]')].map((b) => b.dataset.cmd!) };
  }

  it('lists the eight File sections, then the other menus, then Help at the foot', async () => {
    const { FILE_VIEW_SECTIONS, fileViewSections } = await lib();
    expect(FILE_VIEW_SECTIONS.filter((s) => !s.foot).map((s) => s.name)).toEqual([
      'New', 'Open', 'Save', 'Save As', 'Export', 'Print', 'Share', 'Settings',
    ]);
    expect(fileViewSections({ developer: false }).filter((s) => s.group === 'menus').map((s) => s.name)).toEqual(['Edit', 'View', 'Insert', 'Format', 'Chemistry']);
    expect(fileViewSections({ developer: true }).filter((s) => s.group === 'menus').map((s) => s.name)).toEqual(['Edit', 'View', 'Insert', 'Format', 'Chemistry', 'Developer']);
    expect(fileViewSections({ developer: false }).at(-1)!.name).toBe('Help');

    ribbons();
    const bs = new Backstage({ menus: () => fileViewSections({ developer: false }), show: () => {}, closed: () => {} });
    bs.openAt(0, false);
    expect(bs.el.querySelectorAll('.bs-nav-main button[data-i]')).toHaveLength(8);
    expect(bs.el.querySelectorAll('.bs-nav-menus button[data-i]')).toHaveLength(5);
    expect(bs.el.querySelectorAll('.bs-nav-foot button[data-i]')).toHaveLength(1);
    bs.close();
  });

  it('names every File section command in the header menus, and shows it by the menu\'s own name', async () => {
    const { FILE_VIEW_SECTIONS } = await lib();
    const doc = await page();
    for (const sec of FILE_VIEW_SECTIONS) {
      for (const grp of sec.groups) {
        for (const item of grp.items ?? []) {
          expect(doc.querySelector(`header .menu-wrap .menu [data-cmd="${item.cmd}"]`), `${sec.id}: ${item.cmd}`).not.toBeNull();
        }
      }
    }
    const { pane, menu } = await render('help', 'drawing', { root: doc });
    const name = (cmd: string) => menu.querySelector(`[data-cmd="${cmd}"] .bs-item-title`)?.textContent;
    expect(name('help-here')).toBe('Help on This Tool or Mode');
    expect(name('whats-new')).toBe('What’s New');
    expect(name('copy-ai-guide')).toBe('Copy Guide for AI Assistants');
    // no explanation on a line of its own: it is in the tooltip, and the section's behind its "i"
    expect(pane.querySelector('.bs-item-sub')).toBeNull();
    expect(menu.querySelector<HTMLButtonElement>('[data-cmd="report-problem"]')!.title).toBe('Report a bug or unexpected behavior');
    expect(pane.querySelector('.bs-sec-title .info-icon')).not.toBeNull();
    // each command once: Send Feedback… in Help, Export Settings… in Settings
    const all = await Promise.all(['new', 'open', 'save', 'save-as', 'export', 'print', 'share', 'settings', 'help'].map((id) => render(id, 'drawing', { root: doc })));
    const count = (cmd: string) => all.flatMap((r) => r.cmds).filter((c) => c === cmd).length;
    expect(count('send-feedback')).toBe(1);
    expect(count('export-settings')).toBe(1);
  }, 30_000); // (up to 4.2 s on a slow Checks machine, near the 5 s default; only the time limit changed)

  it('shows each kind of tab its own Print commands', async () => {
    const doc = await page();
    const canvas = await render('print', 'drawing', { root: doc });
    expect(canvas.cmds).toEqual(['print', 'page-setup']);
    const sheet = await render('print', 'sheet', { root: doc });
    for (const cmd of ['print', 'print-preview', 'page-setup', 'print-titles', 'header-footer', 'print-gridlines', 'print-headings',
      'sheet-margins-normal', 'sheet-margins-custom', 'sheet-landscape', 'sheet-paper-a4', 'sheet-fit-page', 'page-scale',
      'set-print-area', 'clear-print-area', 'insert-page-break', 'reset-page-breaks']) expect(sheet.cmds, cmd).toContain(cmd);
    // the sheet's own Print… and Page Setup…, with their tooltips
    expect(sheet.menu.querySelector<HTMLButtonElement>('[data-cmd="page-setup"]')!.title).toMatch(/^Paper, orientation, scaling/);
    expect(sheet.menu.querySelector<HTMLButtonElement>('[data-cmd="print"]')!.title).toMatch(/^Print the sheet/);
    expect([...sheet.menu.querySelectorAll('.bs-grp-head')].map((h) => h.textContent)).toEqual(
      ['Print Options', 'Margins', 'Orientation', 'Paper Size', 'Scaling', 'Print Area', 'Page Breaks']);
    expect((await render('print', 'document', { root: doc })).cmds).toEqual(['print']);
    // (a presentation's Header & Footer… is its own, from the Insert menu)
    expect((await render('print', 'slides', { root: doc })).cmds).toEqual(['print', 'header-footer']);
    expect((await render('print', 'design', { root: doc })).cmds).toEqual(['print']);
  });

  it('leaves a section with nothing for this kind of tab off the list (Print in an SI project)', async () => {
    const { fileViewSections, sectionShows } = await lib();
    const root = await page();
    const shown = fileViewSections({ developer: false }).filter((s) => sectionShows(s, { mode: 'si', root })).map((s) => s.id);
    expect(shown).not.toContain('print');
    expect(shown).toContain('new');
    expect(fileViewSections({ developer: false }).filter((s) => sectionShows(s, { mode: 'sheet', root })).map((s) => s.id)).toContain('print');
  }, 30_000); // (up to 3.2 s on a slow Checks machine, near the 5 s default; only the time limit changed)

  it('shows a command\'s shortcut and tick from the menu bar\'s own button', async () => {
    const root = await page();
    const save = root.querySelector('header [data-cmd="save"]')!;
    save.append(Object.assign(root.createElement('kbd'), { textContent: 'Ctrl+S' }));
    root.querySelector('header [data-cmd="print-gridlines"]')!.setAttribute('aria-checked', 'true');
    const { menu } = await render('save', 'drawing', { root });
    const row = menu.querySelector('[data-cmd="save"]')!;
    expect(row.querySelector('kbd.bs-key')!.textContent).toBe('Ctrl+S');
    expect(row.querySelector('.bs-item-title')!.textContent).toBe('Save');
    const sheet = await render('print', 'sheet', { root });
    const tick = sheet.menu.querySelector('[data-cmd="print-gridlines"]')!;
    expect(tick.getAttribute('role')).toBe('menuitemcheckbox');
    expect(tick.getAttribute('aria-checked')).toBe('true');
  });

  it('greys a command that cannot run with aria-disabled, keeping it in reach and its reason first in the tooltip', async () => {
    const root = await page();
    root.querySelector<HTMLButtonElement>('header [data-cmd="undo"]')!.disabled = true;
    const why = (cmd: string) => (cmd === 'version-history' ? 'Save the file first.' : null);
    const { menu } = await render('save', 'drawing', { root, why });
    const b = menu.querySelector<HTMLButtonElement>('[data-cmd="version-history"]')!;
    expect(b.disabled).toBe(false);
    expect(b.getAttribute('aria-disabled')).toBe('true');
    expect(b.dataset.why).toBe('Save the file first.');
    expect(b.title).toMatch(/^Save the file first\.\n\nEarlier versions of this file/);
    expect(menu.querySelector('[data-cmd="save"]')!.hasAttribute('aria-disabled')).toBe(false);
    const edit = await render('menu-edit', 'drawing', { root });
    const undo = edit.menu.querySelector<HTMLButtonElement>('[data-cmd="undo"]')!;
    expect(undo.disabled).toBe(false);
    expect(undo.getAttribute('aria-disabled')).toBe('true');
  });

  it('opens each menu\'s own section with Alt and its letter', async () => {
    const { fileViewSections, MNEMONIC_SECTIONS } = await lib();
    const root = await page();
    const ids = fileViewSections({ developer: true }).map((s) => s.id);
    const byLetter = new Map<string, string>();
    for (const b of root.querySelectorAll<HTMLButtonElement>('header > .menu-wrap > button[aria-keyshortcuts]')) {
      const sec = MNEMONIC_SECTIONS[b.id];
      expect(ids, b.id).toContain(sec);
      byLetter.set(b.getAttribute('aria-keyshortcuts')!, sec);
    }
    expect(Object.fromEntries(byLetter)).toEqual({
      'Alt+F': 'new', 'Alt+E': 'menu-edit', 'Alt+V': 'menu-view', 'Alt+I': 'menu-insert', 'Alt+O': 'menu-format', 'Alt+C': 'menu-chemistry', 'Alt+H': 'help',
    });
  });

  it('puts the recent files under a Recent heading in Open', async () => {
    const recent = document.createElement('div');
    recent.className = 'recent-files';
    recent.innerHTML = '<button data-recent="a.cdxml">a.cdxml</button><hr><button data-recent="">Clear Recent Files</button>';
    const { menu } = await render('open', 'drawing', { recent });
    expect([...menu.querySelectorAll('.bs-grp-head')].map((h) => h.textContent)).toContain('Recent');
    expect(menu.querySelector('.bs-recent-wrap')!.contains(recent)).toBe(true);
  });

  // The File view replaces the menu bar in the web app, so none of the menus' commands may be missed
  // (review2-shell-source.test.ts checks that main.ts draws the view from the menus).
  it('reaches every command in every header menu from some section, in every kind of tab', async () => {
    const { fileViewSections, sectionGroups, shownIn } = await lib();
    const root = await page();
    for (const mode of MODES) {
      const reached = new Set(fileViewSections({ developer: true }).flatMap((s) => sectionGroups(s, { mode, root }).flatMap((g) => g.rows.map((r) => r.cmd))));
      const missed = [...root.querySelectorAll<HTMLButtonElement>('header .menu-wrap .menu button[data-cmd]')]
        .filter((b) => shownIn(b, mode) && !reached.has(b.dataset.cmd!))
        .map((b) => b.dataset.cmd);
      expect(missed, mode).toEqual([]);
    }
  }, 30_000);
});
