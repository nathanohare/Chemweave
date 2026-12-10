// Single-column File view (Backstage) sections and right-hand option panes.
// Left column: New, Open, Save, Save As, Export, Print, Share, Settings, then the other header menus
// (Edit, View, Insert, Format, Chemistry, and Developer while Developer Tools are on), with Help
// pinned at the bottom. Every row is drawn from the canonical menu bar button in `header` for its
// command: its name, mode filters (`data-modes`), desktop-only flags, check state, keyboard shortcut
// and tooltip, so nothing in the menus is left out of the File view or named differently there.

import type { BackstageEntry } from './backstage';
import { menuAsksLazily } from './can-run';
import { cmdSel } from './escape';
import { addInfo } from './info-tip';

export interface FileItemSpec {
  cmd: string;
  /** The tooltip when the menu's own button has none. */
  tip?: string;
}

export interface FileGroupSpec {
  label: string;
  layout: 'grid' | 'list';
  items?: FileItemSpec[];
  /** Submenus of a header menu (by id and their names), each shown as a list under its name. */
  subs?: { menu: string; names: string[] };
}

export interface FileSectionSpec extends BackstageEntry {
  id: string;
  subtitle: string;
  groups: FileGroupSpec[];
  recent?: boolean;
  /** A header menu (its id) shown whole, its submenus flattened under small headings. */
  menu?: string;
}

const ic = (body: string) =>
  `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

const it = (cmd: string, tip?: string): FileItemSpec => (tip ? { cmd, tip } : { cmd });

export const FILE_VIEW_SECTIONS: readonly FileSectionSpec[] = [
  {
    id: 'new',
    name: 'New',
    icon: ic('<path d="M3.5 2h6l3 3v9h-9z"/><path d="M9.5 2v3h3M8 7.5v4M6 9.5h4"/>'),
    subtitle: 'Start a blank file or a Supporting Information project',
    groups: [
      { label: 'Blank Files', layout: 'grid', items: [it('new'), it('new-document'), it('new-slides'), it('new-sheet'), it('new-design'), it('new-si-project')] },
    ],
  },
  {
    id: 'open',
    name: 'Open',
    icon: ic('<path d="M2 4.5h4.2l1.4 1.5H14v6.5H2z"/>'),
    subtitle: 'Open a file, import structures or data, or choose a recent file',
    recent: true,
    groups: [
      {
        label: 'Open Files',
        layout: 'grid',
        items: [it('open', 'Open a file from this device'), it('open-si-project'), it('open-si-folder'), it('open-workspace'), it('find-structure-files')],
      },
      {
        label: 'Import and Data',
        layout: 'grid',
        items: [
          it('import-pdf'), it('import-picture'), it('import-paste'),
          it('from-text', 'Import delimited text into the spreadsheet'), it('from-json', 'Import JSON data into the spreadsheet'),
          it('from-workbook', 'Import sheets from another workbook'), it('from-web', 'Import a table from a web address'),
          it('queries-pane', 'The data this workbook gets from files and the web'), it('refresh-all', 'Get the data for every query again'),
        ],
      },
    ],
  },
  {
    id: 'save',
    name: 'Save',
    icon: ic('<path d="M3 2.5h8l2.5 2.5v8.5H3z"/><path d="M5.5 2.5v3.5h5V2.5M5.2 13.5v-4h5.6v4"/>'),
    subtitle: 'Save changes, AutoSave, earlier versions and recovery',
    groups: [
      {
        label: 'Save and Recovery',
        layout: 'list',
        items: [it('save', 'Save changes to this file'), it('autosave'), it('version-history'), it('recover-work'), it('keep-options'), it('save-workspace'), it('close-tab', 'Close this file')],
      },
    ],
  },
  {
    id: 'save-as',
    name: 'Save As',
    icon: ic('<rect x="4.5" y="4.5" width="8.5" height="9" rx="1"/><path d="M3 11V2.5h8.5"/>'),
    subtitle: 'Save a copy under a new name or in another file type',
    groups: [
      { label: 'Save a Copy', layout: 'grid', items: [it('save-as', 'Choose a file name and file type'), it('save-workspace-as')] },
    ],
  },
  {
    id: 'export',
    name: 'Export',
    icon: ic('<path d="M3 10.5v3h10v-3M8 2.5v7.5M5.2 5.3L8 2.5l2.8 2.8"/>'),
    subtitle: 'Export pictures, PDFs and structure files, and check a figure before submitting it',
    groups: [
      {
        label: 'Export Formats',
        layout: 'grid',
        items: [it('export-picture', 'Save the drawing as an SVG or PNG picture'), it('export-pdf', 'Save as a PDF file'), it('export-mol', 'Save the structure as a molfile'), it('batch-convert')],
      },
      { label: 'Checks', layout: 'list', items: [it('preflight'), it('check-accessibility')] },
    ],
  },
  {
    id: 'print',
    name: 'Print',
    icon: ic('<path d="M4.5 6V2.5h7V6"/><rect x="2.5" y="6" width="11" height="5" rx="0.8"/><path d="M4.5 9.5h7V14h-7z"/>'),
    subtitle: 'Print the active file and set up its pages',
    groups: [
      {
        label: 'Print Options',
        layout: 'list',
        items: [it('print'), it('print-preview'), it('page-setup'), it('print-titles'), it('header-footer'), it('print-gridlines'), it('print-headings')],
      },
      // the spreadsheet's page layout (only shown for a spreadsheet: these submenus are sheet-only)
      { label: 'Page Layout', layout: 'list', subs: { menu: 'file-menu', names: ['Margins', 'Orientation', 'Paper Size', 'Scaling', 'Print Area', 'Page Breaks'] } },
    ],
  },
  {
    id: 'share',
    name: 'Share',
    icon: ic('<circle cx="12" cy="3.5" r="1.7"/><circle cx="4" cy="8" r="1.7"/><circle cx="12" cy="12.5" r="1.7"/><path d="M5.5 7.1l4.9-2.7M5.5 8.9l4.9 2.7"/>'),
    subtitle: 'Copy structures in formats that other programs read',
    groups: [
      {
        label: 'Copy',
        layout: 'grid',
        items: [
          it('copy', 'Copy the selection as a drawing for Word, PowerPoint and chemistry programs'), it('copy-svg'),
          it('copy-smiles', 'Copy the selected structures as SMILES text'), it('copy-mol', 'Copy the selected structure as molfile text'),
          it('copy-cdxml', 'Copy the selection as CDXML text'),
        ],
      },
    ],
  },
  {
    id: 'settings',
    name: 'Settings',
    icon: ic('<circle cx="8" cy="8" r="2.2"/><path d="M8 2v1.8M8 12.2V14M2 8h1.8M12.2 8H14M3.8 3.8l1.3 1.3M10.9 10.9l1.3 1.3M12.2 3.8l-1.3 1.3M5.1 10.9l-1.3 1.3"/>'),
    subtitle: 'Drawing styles, keyboard shortcuts, the menu bar and settings files',
    groups: [
      { label: 'Preferences', layout: 'grid', items: [it('preferences'), it('drawing-style'), it('typing-spelling'), it('hotkeys', 'See and change the keyboard shortcuts'), it('edit-palettes')] },
      { label: 'Interface and Backup', layout: 'list', items: [it('menu-bar'), it('import-settings'), it('export-settings'), it('check-updates')] },
    ],
  },
  {
    id: 'help',
    name: 'Help',
    foot: true,
    icon: ic('<circle cx="8" cy="8" r="6"/><path d="M6.4 6.2a1.7 1.7 0 0 1 3.2.8c0 1.1-1.6 1.4-1.6 2.5"/><circle cx="8" cy="11.8" r="0.6" fill="currentColor" stroke="none"/>'),
    subtitle: 'The User Guide, release notes, feedback and diagnostics',
    groups: [
      { label: 'Guides and Search', layout: 'grid', items: [it('help'), it('user-guide'), it('help-here'), it('whats-new'), it('command-search')] },
      { label: 'AI Assistants', layout: 'list', items: [it('copy-ai-guide'), it('save-ai-guide')] },
      {
        label: 'Feedback and Support',
        layout: 'list',
        items: [it('send-feedback'), it('report-problem'), it('copy-diagnostics'), it('open-log-folder'), it('support-project'), it('about', 'The version, license and third-party notices')],
      },
    ],
  },
];

/** The header menus that get a section of their own (File's and Help's commands are in the sections above). */
const MENU_SECTIONS: readonly { id: string; name: string; menu: string }[] = [
  { id: 'menu-edit', name: 'Edit', menu: 'edit-menu' },
  { id: 'menu-view', name: 'View', menu: 'view-menu' },
  { id: 'menu-insert', name: 'Insert', menu: 'insert-menu' },
  { id: 'menu-format', name: 'Format', menu: 'format-menu' },
  { id: 'menu-chemistry', name: 'Chemistry', menu: 'chemistry-menu' },
  { id: 'menu-developer', name: 'Developer', menu: 'developer-menu' },
];

/** The File view's sections in order: File's own, the other menus (Developer while Developer Tools are on), then Help. */
export function fileViewSections(opts: { developer: boolean }): FileSectionSpec[] {
  const main = FILE_VIEW_SECTIONS.filter((s) => !s.foot);
  const foot = FILE_VIEW_SECTIONS.filter((s) => s.foot);
  const menus = MENU_SECTIONS.filter((m) => opts.developer || m.id !== 'menu-developer').map((m): FileSectionSpec => ({
    id: m.id,
    name: m.name,
    group: 'menus',
    subtitle: `The ${m.name} menu's commands for this kind of file`,
    groups: [],
    menu: m.menu,
  }));
  return [...main, ...menus, ...foot];
}

/** The section that Alt and a menu's letter opens, by the menu bar button's id (File's letter opens New). */
export const MNEMONIC_SECTIONS: Readonly<Record<string, string>> = {
  'btn-file': 'new',
  'btn-edit': 'menu-edit',
  'btn-view': 'menu-view',
  'btn-insert': 'menu-insert',
  'btn-format': 'menu-format',
  'btn-chemistry': 'menu-chemistry',
  'btn-help': 'help',
  'btn-developer': 'menu-developer',
};

/** Where the header menus are, and the mode they serve now. */
export interface FileSourceContext {
  /** Active mode ('drawing', 'document', 'slides', 'sheet', 'design', 'si'). */
  mode: string;
  /** The document (or a parsed page) holding `header .menu-wrap .menu`. */
  root: ParentNode;
}

export interface FilePaneContext extends FileSourceContext {
  /** Why `cmd` is unavailable. With `lazy`, costly checks can use a cached answer. */
  whyCannotRun(cmd: string, lazy: boolean): string | null | undefined;
  /** Recent files container (`#recent-files`), lent to the Open section when non-empty. */
  recentEl?: HTMLElement | null;
}

const modesOf = (el: HTMLElement): string | undefined => el.dataset.modes ?? el.closest<HTMLElement>('[data-item-modes]')?.dataset.itemModes;

/**
 * Whether a menu item (or submenu) shows in `mode`: neither it nor a submenu it is in belongs to other
 * modes only (an item's own data-modes, else its menu's data-item-modes, as the menu bar decides),
 * and none of them is hidden for another reason (a desktop-only command in the web app). Menus that
 * are merely closed don't count.
 */
export function shownIn(el: Element, mode: string): boolean {
  for (let e: Element | null = el; e && !e.classList.contains('menu-wrap'); e = e.parentElement) {
    const h = e as HTMLElement;
    if (h.classList.contains('menu')) continue;
    if (h.tagName === 'BUTTON' || h.classList.contains('submenu')) {
      const modes = modesOf(h);
      if (modes !== undefined && !modes.split(/\s+/).includes(mode)) return false;
    }
    if (h.hidden && !h.dataset.modeHid) return false;
  }
  return true;
}

/** The menu bar's button for `cmd` that serves `mode` (a sheet has its own Print… and Page Setup…), or null. */
export function findSource(root: ParentNode, cmd: string, mode: string): HTMLButtonElement | null {
  const all = [...root.querySelectorAll<HTMLButtonElement>(`header .menu-wrap .menu ${cmdSel(cmd)}`)];
  return all.find((b) => shownIn(b, mode)) ?? null;
}

/** Whether `cmd` is in the header menus at all (in any mode). */
export function inMenus(root: ParentNode, cmd: string): boolean {
  return !!root.querySelector(`header .menu-wrap .menu ${cmdSel(cmd)}`);
}

/** A menu item's own words, without its shortcut. */
export function labelOf(b: Element): string {
  const c = b.cloneNode(true) as Element;
  for (const k of c.querySelectorAll('kbd')) k.remove();
  return (c.textContent ?? '').replace(/\s+/g, ' ').trim();
}

export interface FileRow { cmd: string; src: HTMLButtonElement | null; label: string; tip?: string }
export interface FileGroup { label: string; layout: 'grid' | 'list'; head: boolean; rows: FileRow[] }

/** A header menu's items as groups: a divider starts a new group, a submenu becomes groups under its name. */
function walkMenu(list: Element, heading: string, mode: string, out: FileGroup[]): void {
  let cur: FileGroup | null = null;
  let first = true;
  for (const c of [...list.children]) {
    if (c.tagName === 'HR') { cur = null; continue; }
    if (c.classList.contains('submenu')) {
      cur = null;
      if (!shownIn(c, mode)) continue;
      const head = c.querySelector(':scope > button.has-sub');
      const sub = c.querySelector(':scope > .menu.sub');
      if (!head || !sub) continue;
      const name = labelOf(head);
      walkMenu(sub, heading ? `${heading} ▸ ${name}` : name, mode, out);
      continue;
    }
    const cmd = (c as HTMLElement).dataset?.cmd;
    if (c.tagName !== 'BUTTON' || !cmd || !shownIn(c, mode)) continue;
    if (!cur) {
      cur = { label: heading, layout: 'list', head: first && !!heading, rows: [] };
      out.push(cur);
      first = false;
    }
    cur.rows.push({ cmd, src: c as HTMLButtonElement, label: labelOf(c) });
  }
}

/** The groups and rows `section` shows in the context's mode (empty groups left out). */
export function sectionGroups(section: FileSectionSpec, ctx: FileSourceContext): FileGroup[] {
  const out: FileGroup[] = [];
  const named: FileGroup[] = [];
  if (section.menu) {
    const list = ctx.root.querySelector(`header .menu-wrap #${section.menu}`);
    if (list) walkMenu(list, '', ctx.mode, out);
    return out;
  }
  for (const grp of section.groups) {
    if (grp.subs) {
      const menu = ctx.root.querySelector(`header .menu-wrap #${grp.subs.menu}`);
      for (const name of grp.subs.names) {
        const head = [...(menu?.querySelectorAll('.submenu > button.has-sub') ?? [])].find((h) => labelOf(h) === name);
        const sub = head?.parentElement;
        if (!sub || !shownIn(sub, ctx.mode)) continue;
        const g: FileGroup[] = [];
        walkMenu(sub.querySelector(':scope > .menu.sub')!, name, ctx.mode, g);
        out.push(...g);
      }
      continue;
    }
    const rows: FileRow[] = [];
    for (const item of grp.items ?? []) {
      const src = findSource(ctx.root, item.cmd, ctx.mode);
      // a command in the menus but not for this mode (or this app) is left out, as the menus leave it out
      if (!src && inMenus(ctx.root, item.cmd)) continue;
      rows.push({ cmd: item.cmd, src, label: src ? labelOf(src) : item.cmd, tip: item.tip });
    }
    if (rows.length) {
      const g: FileGroup = { label: grp.label, layout: grp.layout, head: false, rows };
      out.push(g);
      named.push(g);
    }
  }
  // a section with several groups names each one
  if (out.length > 1) for (const g of named) g.head = true;
  return out;
}

/** Whether `section` has anything to show in the context's mode (a section with none is left off the list). */
export function sectionShows(section: FileSectionSpec, ctx: FileSourceContext): boolean {
  return sectionGroups(section, ctx).length > 0;
}

function rowButton(r: FileRow, layout: 'grid' | 'list', ctx: FilePaneContext): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  const src = r.src;
  const srcRole = src?.getAttribute('role');
  const checkable = srcRole === 'menuitemcheckbox' || srcRole === 'menuitemradio';
  b.setAttribute('role', checkable ? srcRole! : 'menuitem');
  if (checkable) b.setAttribute('aria-checked', src?.getAttribute('aria-checked') ?? 'false');
  b.dataset.cmd = r.cmd;
  b.className = layout === 'grid' ? 'bs-card' : 'bs-row-btn';
  // a command that cannot run now is greyed as in the menus (can-run.ts): it keeps focus and its reason;
  // a submenu's commands are on show here, so they get the full check the menu bar makes when a submenu opens
  const lazy = menuAsksLazily(ctx.mode) && !src?.closest('.menu.sub');
  const why = ctx.whyCannotRun(r.cmd, lazy);
  if (why || src?.disabled) {
    b.setAttribute('aria-disabled', 'true');
    if (why) b.dataset.why = why;
  }
  const tip = (src ? src.dataset.canRunTitle ?? src.getAttribute('title') : null) || r.tip || '';
  const title = why ? (tip ? `${why}\n\n${tip}` : why) : tip;
  if (title) b.title = title;
  const name = document.createElement('span');
  name.className = 'bs-item-title';
  name.textContent = r.label;
  b.append(name);
  const key = src?.querySelector('kbd')?.textContent?.trim();
  if (key) {
    const k = document.createElement('kbd');
    k.className = 'bs-key';
    k.textContent = key;
    b.append(k);
  }
  return b;
}

/** Render `section` into `pane` as a heading + `div.menu.bs-page[role="menu"]` with zero horizontal overflow. */
export function renderFileSection(pane: HTMLElement, section: FileSectionSpec, ctx: FilePaneContext): HTMLDivElement {
  pane.replaceChildren();
  const head = document.createElement('div');
  head.className = 'bs-sec-head';
  const h2 = document.createElement('h2');
  h2.className = 'bs-sec-title';
  h2.textContent = section.name;
  addInfo(h2, section.subtitle);
  head.append(h2);

  const menu = document.createElement('div');
  menu.className = 'menu bs-page';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', section.name);

  const heading = (text: string) => {
    const h = document.createElement('h3');
    h.className = 'bs-grp-head';
    h.textContent = text;
    return h;
  };
  for (const grp of sectionGroups(section, ctx)) {
    if (grp.head) menu.append(heading(grp.label));
    const box = document.createElement('div');
    box.className = grp.layout === 'grid' ? 'bs-grid' : 'bs-list';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', grp.label || section.name);
    const rows = grp.rows.map((r) => rowButton(r, grp.layout, ctx));
    if (rows.some((b) => b.hasAttribute('aria-checked'))) box.classList.add('has-checks');
    box.append(...rows);
    menu.append(box);
  }

  if (section.recent && ctx.recentEl && !ctx.recentEl.hidden && ctx.recentEl.children.length > 0) {
    menu.append(heading('Recent'));
    const recWrap = document.createElement('div');
    recWrap.className = 'bs-recent-wrap';
    recWrap.setAttribute('role', 'group');
    recWrap.setAttribute('aria-label', 'Recent');
    recWrap.append(ctx.recentEl);
    menu.append(recWrap);
  }

  pane.append(head, menu);
  return menu;
}
