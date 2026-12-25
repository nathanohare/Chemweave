// File > Print: the pages are put in the window (hidden on screen), the window's print style
// shows only them, and the system's Print dialog takes it from there (printer, copies, which
// pages, or Save as PDF). They are taken away again once printing is done.
// In the Windows app, WebView2's Print window doesn't follow the pages' size and orientation
// (a landscape page came out turned on portrait paper, and with the browser's header and
// footer), so the printer and copies are chosen on the Print screen (print-screen.ts), or asked here for
// what prints without it (the lab calculator), and the app prints with WebView2's own print
// settings (src-tauri/src/print.rs).

import { invoke, isTauri } from '@tauri-apps/api/core';
import { pageSizeCss } from '../print-layout';
import { ask } from './ask';
import { showError } from '../io/files';
import { inchesShown, lengthUnit } from './length-unit';
import type { PrintDevice } from './print-screen';

let root: HTMLDivElement | null = null;
let pageRule: HTMLStyleElement | null = null;

/** Take the pages away: whatever is there, or only `mine` (another print since then has its own). */
function clear(mine: HTMLDivElement | null = root): void {
  if (mine !== root) return;
  root?.remove();
  pageRule?.remove();
  root = pageRule = null;
  document.body.classList.remove('printing');
}

/**
 * Print pages of one size (w × h points), each an SVG or HTML laid out at that size. Fonts and
 * pictures are those of the window, so text prints as on screen.
 */
export function printPages(what: { pages: string[]; w: number; h: number }, device?: PrintDevice): void {
  clear();
  root = document.createElement('div');
  root.id = 'print-root';
  pageRule = document.createElement('style');
  pageRule.textContent = `@page { size: ${pageSizeCss(what.w, what.h)}; margin: 0; }`;
  for (const svg of what.pages) {
    const p = document.createElement('div');
    p.className = 'print-page';
    p.style.width = `${what.w}pt`;
    p.style.height = `${what.h}pt`;
    p.innerHTML = svg;
    root.append(p);
  }
  document.head.append(pageRule);
  document.body.append(root);
  document.body.classList.add('printing');
  // let pictures load before the dialog takes its copy
  // (a print started while this one waits takes its place: this one's pages are gone, so it stops)
  const mine = root;
  const pics = [...root.querySelectorAll('img')].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; }));
  void Promise.all(pics).then(() => {
    if (root !== mine) return;
    if (onWindows() && device?.printer) void printTo(what, device, mine);
    else if (onWindows() && !device) void printHere(what, mine);
    else systemPrint(mine);
  });
}

function systemPrint(mine: HTMLDivElement): void {
  if (root !== mine) return;
  window.addEventListener('afterprint', () => clear(mine), { once: true });
  requestAnimationFrame(() => { if (root === mine) window.print(); });
}

const onWindows = () => isTauri() && /Windows/.test(navigator.userAgent);

/** The printer last printed to (kept while the app is open). */
let lastPrinter = '';

/**
 * The pages asked for in the Print window, of `n` pages: '' for all of them, else page numbers and
 * ranges with no spaces ("1-3,5"), as WebView2 takes them; or the message that says what is wrong.
 * Spaces go only beside a hyphen or comma: "1 2" is a comma left out, not page 12.
 */
export function pageRange(typed: string, n: number): { pages: string } | { error: string } {
  const t = typed.trim();
  if (!t) return { pages: '' };
  if (!/^\d+(\s*-\s*\d+)?(\s*,\s*\d+(\s*-\s*\d+)?)*$/.test(t)) return { error: 'Pages are page numbers or ranges, separated by commas: 1-3, 5' };
  const pages = t.replace(/\s+/g, '');
  const wrong = pages.split(',').find((r) => { const [a, b = a] = r.split('-').map(Number); return a < 1 || b < a || b > n; });
  return wrong === undefined ? { pages } : { error: `Pages ${wrong} can't be printed: give page numbers from 1 to ${n}, each range with its first page before its last.` };
}

/** The Windows app: printer, copies and pages asked here, then printed at the pages' own size. */
async function printHere(what: { pages: string[]; w: number; h: number }, mine: HTMLDivElement): Promise<void> {
  const list = await invoke<{ names: string[]; default: string | null }>('printers').catch(() => null);
  if (!list?.names.length) { systemPrint(mine); return; }
  if (root !== mine) return;
  const printer = list.names.includes(lastPrinter) ? lastPrinter : list.default && list.names.includes(list.default) ? list.default : list.names[0];
  const n = what.pages.length;
  const v = await ask('Print', [
    { name: 'printer', label: 'Printer', value: printer, options: list.names.map((p) => ({ value: p, label: p })) },
    { name: 'copies', label: 'Copies', value: '1', type: 'number' },
    ...(n > 1 ? [{ name: 'pages', label: 'Pages', value: '', placeholder: `All ${n}`, help: 'Such as 1-3, 5' }] : []),
  ], { ok: 'Print', note: `${n} page${n > 1 ? 's' : ''}, ${inchesShown(what.w / 72)} × ${inchesShown(what.h / 72)} ${lengthUnit()}, ${what.w > what.h ? 'landscape' : 'portrait'}. Microsoft Print to PDF saves a PDF.` });
  if (!v) { clear(mine); return; }
  if (root !== mine) return;
  lastPrinter = v.printer;
  // (a range backward or past the last page is refused here, so the printer and copies picked aren't lost to the system's Print window)
  const range = pageRange(v.pages ?? '', n);
  if ('error' in range) { clear(mine); await showError(range.error); return; }
  const copies = Math.max(1, Math.min(999, Math.round(Number(v.copies) || 1)));
  try {
    await invoke('print_page', { printer: v.printer, w: what.w, h: what.h, copies, pages: range.pages, collate: true, duplex: 'default', color: 'default' });
    clear(mine);
  } catch (e) {
    // a WebView2 too old for its print settings: the system's Print window instead
    if (String(e).startsWith('unsupported')) { systemPrint(mine); return; }
    clear(mine);
    await showError(`Could not print to ${v.printer}: ${String(e)}`);
  }
}

/**
 * The Windows app, from the Print screen: the printer, copies, collation, sides and color chosen
 * there (the pages already picked, laid out and colored), printed at the pages' own size.
 */
async function printTo(what: { pages: string[]; w: number; h: number }, d: PrintDevice, mine: HTMLDivElement): Promise<void> {
  const printer = d.printer!;
  lastPrinter = printer;
  try {
    await invoke('print_page', { printer, w: what.w, h: what.h, copies: d.copies, pages: '', collate: d.collate, duplex: d.duplex, color: d.color });
    clear(mine);
  } catch (e) {
    // a WebView2 too old for its print settings: the system's Print window instead
    if (String(e).startsWith('unsupported')) { systemPrint(mine); return; }
    clear(mine);
    await showError(`Could not print to ${printer}: ${String(e)}`);
  }
}
