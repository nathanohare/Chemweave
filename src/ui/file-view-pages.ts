// Single-column File view (Backstage) sections and right-hand option panes.
// Left rail: New, Open, Save, Save As, Export, Print, Share, Settings (plus Help pinned at the
// bottom). Right pane: cards and option rows built from the canonical menu bar buttons in
// `header`, preserving their mode filters (`data-modes`), desktop-only flags, check states, and
// keyboard shortcuts, with vertical scrolling only so nothing overflows on web or compact ribbons.

import type { BackstageEntry } from './backstage';
import { addInfo } from './info-tip';

export interface FileItemSpec {
  cmd: string;
  title: string;
  sub: string;
}

export interface FileGroupSpec {
  label: string;
  layout: 'grid' | 'list';
  items: FileItemSpec[];
}

export interface FileSectionSpec extends BackstageEntry {
  id: string;
  subtitle: string;
  groups: FileGroupSpec[];
  recent?: boolean;
}

const ic = (body: string) =>
  `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const FILE_VIEW_SECTIONS: readonly FileSectionSpec[] = [
  {
    id: 'new',
    name: 'New',
    icon: ic('<path d="M3.5 2h6l3 3v9h-9z"/><path d="M9.5 2v3h3M8 7.5v4M6 9.5h4"/>'),
    subtitle: 'Start a blank drawing, document, presentation, spreadsheet, design or SI project',
    groups: [
      {
        label: 'Blank files',
        layout: 'grid',
        items: [
          { cmd: 'new', title: 'Blank canvas', sub: 'Chemical structures and reaction schemes (.cdxml)' },
          { cmd: 'new-document', title: 'Blank document', sub: 'Manuscript and Supporting Information text (.docx)' },
          { cmd: 'new-slides', title: 'Blank presentation', sub: 'Group meeting and lecture slides (.pptx)' },
          { cmd: 'new-sheet', title: 'Blank spreadsheet', sub: 'Stoichiometry tables, data and charts (.xlsx)' },
          { cmd: 'new-design', title: 'Blank design', sub: 'Posters, graphical abstracts and figures' },
          { cmd: 'new-si-project', title: 'SI Project…', sub: 'Supporting Information bundle (.chemsi)' },
        ],
      },
    ],
  },
  {
    id: 'open',
    name: 'Open',
    icon: ic('<path d="M2 4.5h4.2l1.4 1.5H14v6.5H2z"/>'),
    subtitle: 'Open a file from this device, import structures or choose a recent file',
    recent: true,
    groups: [
      {
        label: 'Open files',
        layout: 'grid',
        items: [
          { cmd: 'open', title: 'Open…', sub: 'CDXML, CDX, Molfile, SDF, Word, PowerPoint or Excel' },
          { cmd: 'open-si-project', title: 'Open SI Project…', sub: 'Open a .chemsi file or zipped project folder' },
          { cmd: 'open-si-folder', title: 'Convert SI Project Folder…', sub: 'Pack an SI folder into one .chemsi file' },
          { cmd: 'open-workspace', title: 'Open Workspace…', sub: 'Reopen every tab of a saved workspace' },
          { cmd: 'find-structure-files', title: 'Find Structure in Files…', sub: 'Search a folder of files by chemical structure' },
        ],
      },
      {
        label: 'Import and data',
        layout: 'grid',
        items: [
          { cmd: 'import-pdf', title: 'Structures from PDF…', sub: 'Extract editable structures from a paper or SI' },
          { cmd: 'import-picture', title: 'Structures from Picture…', sub: 'Recognize structures in an image or screenshot' },
          { cmd: 'import-paste', title: 'Paste Picture as Structure', sub: 'Read a structure image from the clipboard' },
          { cmd: 'from-text', title: 'From Text/CSV…', sub: 'Import delimited rows into the spreadsheet' },
          { cmd: 'from-json', title: 'From JSON…', sub: 'Import structured JSON data' },
          { cmd: 'from-workbook', title: 'From Workbook…', sub: 'Import sheets from another Excel workbook' },
          { cmd: 'from-web', title: 'From Web…', sub: 'Load tabular data from a URL' },
        ],
      },
    ],
  },
  {
    id: 'save',
    name: 'Save',
    icon: ic('<path d="M3 2.5h8l2.5 2.5v8.5H3z"/><path d="M5.5 2.5v3.5h5V2.5M5.2 13.5v-4h5.6v4"/>'),
    subtitle: 'Save changes, manage AutoSave snapshots and restore earlier versions',
    groups: [
      {
        label: 'Save and recovery',
        layout: 'list',
        items: [
          { cmd: 'save', title: 'Save', sub: 'Save changes to the active tab' },
          { cmd: 'autosave', title: 'AutoSave', sub: 'Save recovery snapshots automatically a few seconds after each change' },
          { cmd: 'version-history', title: 'Version History…', sub: 'Browse or restore earlier saved versions of this file' },
          { cmd: 'recover-work', title: 'Recover Unsaved Work…', sub: 'Reopen snapshots kept when the app closed unexpectedly' },
          { cmd: 'keep-options', title: 'AutoSave and Recovery Options…', sub: 'Recovery interval, versions kept and external-change alerts' },
          { cmd: 'save-workspace', title: 'Save Workspace', sub: 'Save all open tabs together' },
          { cmd: 'close-tab', title: 'Close', sub: 'Close the active tab' },
        ],
      },
    ],
  },
  {
    id: 'save-as',
    name: 'Save As',
    icon: ic('<rect x="4.5" y="4.5" width="8.5" height="9" rx="1"/><path d="M3 11V2.5h8.5"/>'),
    subtitle: 'Save a copy under a new file name or chemistry/Office format',
    groups: [
      {
        label: 'Save a copy',
        layout: 'grid',
        items: [
          { cmd: 'save-as', title: 'Save As…', sub: 'Choose a file name and format (.cdxml, .cdx, .mol, .docx, .pptx, .xlsx)' },
          { cmd: 'save-workspace-as', title: 'Save Workspace As…', sub: 'Save all open tabs as a new workspace bundle' },
        ],
      },
    ],
  },
  {
    id: 'export',
    name: 'Export',
    icon: ic('<path d="M3 10.5v3h10v-3M8 2.5v7.5M5.2 5.3L8 2.5l2.8 2.8"/>'),
    subtitle: 'Publication-ready vector graphics, high-DPI images, PDFs and journal checks',
    groups: [
      {
        label: 'Export formats',
        layout: 'grid',
        items: [
          { cmd: 'export-picture', title: 'Export Picture…', sub: 'Crisp SVG vector or high-resolution PNG image' },
          { cmd: 'export-pdf', title: 'Export PDF…', sub: 'Vector PDF for manuscripts and Supporting Information' },
          { cmd: 'export-mol', title: 'Export Molfile…', sub: 'Standard connection table (.mol)' },
          { cmd: 'batch-convert', title: 'Batch Convert…', sub: 'Convert a folder or zip of structure files in one step' },
        ],
      },
      {
        label: 'Submission checks',
        layout: 'list',
        items: [
          { cmd: 'preflight', title: 'Check Figure for Journal…', sub: 'Verify dimensions, text size and line width against ACS, RSC, Nature, Wiley or Elsevier rules' },
          { cmd: 'check-accessibility', title: 'Check Accessibility', sub: 'Find missing alt text, low contrast and reading-order issues' },
        ],
      },
    ],
  },
  {
    id: 'print',
    name: 'Print',
    icon: ic('<path d="M4.5 6V2.5h7V6"/><rect x="2.5" y="6" width="11" height="5" rx="0.8"/><path d="M4.5 9.5h7V14h-7z"/>'),
    subtitle: 'Print the active drawing, document, slides or spreadsheet and configure page setup',
    groups: [
      {
        label: 'Print options',
        layout: 'list',
        items: [
          { cmd: 'print', title: 'Print…', sub: 'Print the canvas, presentation, document or spreadsheet' },
          { cmd: 'print-preview', title: 'Print Preview', sub: 'Preview every printed page of the spreadsheet' },
          { cmd: 'page-setup', title: 'Page Setup…', sub: 'Paper size, orientation, margins and page boundaries' },
          { cmd: 'print-titles', title: 'Print Titles…', sub: 'Rows and columns repeated on every printed page' },
          { cmd: 'header-footer', title: 'Header & Footer…', sub: 'Page numbers, dates and file names at the top and bottom' },
          { cmd: 'print-gridlines', title: 'Print Gridlines', sub: 'Include cell gridlines on printed pages' },
          { cmd: 'print-headings', title: 'Print Headings', sub: 'Include row numbers and column letters on printed pages' },
        ],
      },
    ],
  },
  {
    id: 'share',
    name: 'Share',
    icon: ic('<circle cx="12" cy="3.5" r="1.7"/><circle cx="4" cy="8" r="1.7"/><circle cx="12" cy="12.5" r="1.7"/><path d="M5.5 7.1l4.9-2.7M5.5 8.9l4.9 2.7"/>'),
    subtitle: 'Copy chemical structures in portable formats or share settings — local-first, zero telemetry',
    groups: [
      {
        label: 'Copy and share',
        layout: 'grid',
        items: [
          { cmd: 'copy', title: 'Copy Editable Drawing', sub: 'Copy for Word, PowerPoint and chemistry programs' },
          { cmd: 'copy-svg', title: 'Copy as SVG', sub: 'Scalable vector graphics for figures and slides' },
          { cmd: 'copy-smiles', title: 'Copy as SMILES', sub: 'Line notation for notebooks and databases' },
          { cmd: 'copy-mol', title: 'Copy as Molfile Text', sub: 'Connection table text on the clipboard' },
          { cmd: 'copy-cdxml', title: 'Copy as CDXML Text', sub: 'Lossless CDXML markup on the clipboard' },
          { cmd: 'export-settings', title: 'Export Settings…', sub: 'Share drawing styles, toolboxes, palettes and shortcuts' },
          { cmd: 'send-feedback', title: 'Send Feedback…', sub: 'Report an issue or suggest a feature' },
        ],
      },
    ],
  },
  {
    id: 'settings',
    name: 'Settings',
    icon: ic('<circle cx="8" cy="8" r="2.2"/><path d="M8 2v1.8M8 12.2V14M2 8h1.8M12.2 8H14M3.8 3.8l1.3 1.3M10.9 10.9l1.3 1.3M12.2 3.8l-1.3 1.3M5.1 10.9l-1.3 1.3"/>'),
    subtitle: 'Drawing styles, keyboard shortcuts, interface look and settings files',
    groups: [
      {
        label: 'Preferences',
        layout: 'grid',
        items: [
          { cmd: 'preferences', title: 'Settings…', sub: 'Open the full Settings window (general, drawing, appearance, AI and files)' },
          { cmd: 'drawing-style', title: 'Drawing Style…', sub: 'Bond lengths, line widths, fonts and ACS/RSC/Wiley presets' },
          { cmd: 'typing-spelling', title: 'Typing and Spelling…', sub: 'Automatic chemical formulas, replacements and dictionary' },
          { cmd: 'hotkeys', title: 'Keyboard Shortcuts…', sub: 'View and customize keyboard shortcuts' },
          { cmd: 'edit-palettes', title: 'Color Palettes…', sub: 'Custom color rows in every mode' },
        ],
      },
      {
        label: 'Interface and backup',
        layout: 'list',
        items: [
          { cmd: 'menu-bar', title: 'Menu Bar', sub: 'Show the top menu bar above the ribbon' },
          { cmd: 'import-settings', title: 'Import Settings…', sub: 'Apply a saved settings bundle' },
          { cmd: 'export-settings', title: 'Export Settings…', sub: 'Save all settings, templates and palettes to a file' },
          { cmd: 'check-updates', title: 'Check for Updates…', sub: 'Check for a newer release' },
        ],
      },
    ],
  },
  {
    id: 'help',
    name: 'Help',
    foot: true,
    icon: ic('<circle cx="8" cy="8" r="6"/><path d="M6.4 6.2a1.7 1.7 0 0 1 3.2.8c0 1.1-1.6 1.4-1.6 2.5"/><circle cx="8" cy="11.8" r="0.6" fill="currentColor" stroke="none"/>'),
    subtitle: 'Built-in guide, release notes, command search, diagnostics and license',
    groups: [
      {
        label: 'Help and about',
        layout: 'grid',
        items: [
          { cmd: 'user-guide', title: 'User Guide', sub: 'Read the built-in Chemweave guide' },
          { cmd: 'help-here', title: 'Help on This Mode', sub: 'Open the guide to the active mode' },
          { cmd: 'whats-new', title: "What's New", sub: 'Recent changes and release notes' },
          { cmd: 'command-search', title: 'Search Commands…', sub: 'Find any command by name (Alt+Q)' },
          { cmd: 'send-feedback', title: 'Send Feedback…', sub: 'Send a note or suggestion' },
          { cmd: 'report-problem', title: 'Report a Problem…', sub: 'Report a bug with optional diagnostics' },
          { cmd: 'copy-diagnostics', title: 'Copy Diagnostics', sub: 'Copy version and system info to the clipboard' },
          { cmd: 'about', title: 'About Chemweave', sub: 'Version, GPLv3 license and third-party notices' },
        ],
      },
    ],
  },
];

export interface FilePaneContext {
  /** Active mode ('drawing', 'document', 'slides', 'sheet', 'design', 'si'). */
  mode: string;
  /** Canonical button lookup from `header .menu-wrap .menu`. */
  sourceButton(cmd: string): HTMLButtonElement | null;
  /** Why `cmd` is currently disabled, or null/undefined when runnable. */
  whyCannotRun(cmd: string): string | null | undefined;
  /** Recent files container (`#recent-files`), lent to the Open section when non-empty. */
  recentEl?: HTMLElement | null;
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

  for (const grp of section.groups) {
    const box = document.createElement('div');
    box.className = grp.layout === 'grid' ? 'bs-grid' : 'bs-list';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', grp.label);
    let count = 0;
    for (const item of grp.items) {
      const src = ctx.sourceButton(item.cmd);
      if (src) {
        if (src.classList.contains('desktop-only') && src.hidden) continue;
        const modes = src.closest<HTMLElement>('[data-modes]')?.dataset.modes ?? src.closest<HTMLElement>('[data-item-modes]')?.dataset.itemModes;
        if (modes !== undefined && !modes.split(/\s+/).includes(ctx.mode)) continue;
      }
      const b = document.createElement('button');
      b.type = 'button';
      const role = src?.getAttribute('role') || 'menuitem';
      b.setAttribute('role', role);
      if (role === 'menuitemcheckbox' || role === 'menuitemradio') {
        b.setAttribute('aria-checked', src?.getAttribute('aria-checked') ?? 'false');
      }
      b.setAttribute('data-cmd', item.cmd);
      const srcModes = src?.closest<HTMLElement>('[data-modes]')?.dataset.modes ?? src?.closest<HTMLElement>('[data-item-modes]')?.dataset.itemModes;
      if (srcModes) b.setAttribute('data-modes', srcModes);
      b.className = grp.layout === 'grid' ? 'bs-card' : 'bs-row-btn';
      const why = ctx.whyCannotRun(item.cmd);
      if (why) {
        b.disabled = true;
        b.title = why;
      } else {
        b.title = src?.title || `${item.title}: ${item.sub}`;
      }
      const keyTxt = src?.querySelector('.key')?.textContent?.trim() ?? '';
      const checkMark = role === 'menuitemcheckbox' || role === 'menuitemradio'
        ? `<span class="bs-check" aria-hidden="true">${b.getAttribute('aria-checked') === 'true' ? '✓' : ''}</span>`
        : '';
      const titleSpan = document.createElement('span');
      titleSpan.className = 'bs-item-title';
      titleSpan.textContent = item.title;
      const subSpan = document.createElement('span');
      subSpan.className = 'bs-item-sub';
      subSpan.textContent = item.sub;
      if (grp.layout === 'grid') {
        const topRow = document.createElement('span');
        topRow.className = 'bs-card-top';
        topRow.append(titleSpan);
        if (keyTxt) {
          const k = document.createElement('span');
          k.className = 'bs-key';
          k.textContent = keyTxt;
          topRow.append(k);
        }
        b.append(topRow, subSpan);
      } else {
        if (checkMark) b.insertAdjacentHTML('beforeend', checkMark);
        const main = document.createElement('span');
        main.className = 'bs-row-main';
        main.append(titleSpan, subSpan);
        b.append(main);
        if (keyTxt) {
          const k = document.createElement('span');
          k.className = 'bs-key';
          k.textContent = keyTxt;
          b.append(k);
        }
      }
      box.append(b);
      count++;
    }
    if (count > 0) menu.append(box);
  }

  if (section.recent && ctx.recentEl && !ctx.recentEl.hidden && ctx.recentEl.children.length > 0) {
    const recWrap = document.createElement('div');
    recWrap.className = 'bs-recent-wrap';
    recWrap.setAttribute('role', 'group');
    recWrap.setAttribute('aria-label', 'Recent files');
    recWrap.append(ctx.recentEl);
    menu.append(recWrap);
  }

  pane.append(head, menu);
  return menu;
}
