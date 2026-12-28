// @vitest-environment jsdom
//
// App shell fixes: drawing commands run from a shortcut while an SI Project tab shows, Compile to
// PDF and Print before Document mode has loaded, and Find Structure in Files / Check Figure for
// Journal on a slide. main.ts runs the whole app when imported, so what it must do is checked by
// reading its source; the part that decides which commands belong to which tab is run for real.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { commandModes, onlyForOtherModes } from '../src/ui/command-modes';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fn = (head: string): string => {
  const at = main.indexOf(head);
  expect(at, head).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf('\n}\n', at) + 2);
};

describe('a command the menus give to other kinds of tab, run while an SI Project tab shows', () => {
  const modes = (html: string) => { document.body.innerHTML = html; return commandModes(document); };

  it('is not run on the hidden drawing behind the tab', () => {
    const m = modes(`<header>
      <div class="menu" data-item-modes="drawing slides design"><button data-cmd="rotate-90">Rotate</button></div>
      <button data-modes="drawing slides design document" data-cmd="print">Print</button>
      <div class="submenu" data-modes="sheet"><div class="menu sub"><button data-cmd="print">Print</button></div></div>
      <button data-cmd="save">Save</button>
    </header><div id="ribbon"><button data-cmd="rotate-90">Rotate</button></div>`);
    expect(onlyForOtherModes(m, 'rotate-90', 'si')).toBe(true);
    expect(onlyForOtherModes(m, 'rotate-90', 'drawing')).toBe(false);
    // Print is for drawings, slides, designs, documents and sheets: not the SI Project tab
    expect(onlyForOtherModes(m, 'print', 'si')).toBe(true);
    expect(onlyForOtherModes(m, 'print', 'sheet')).toBe(false);
    // a command for every tab, and one no menu names, are left alone
    expect(onlyForOtherModes(m, 'save', 'si')).toBe(false);
    expect(onlyForOtherModes(m, 'not-in-a-menu', 'si')).toBe(false);
  });

  it('on the real menus, the canvas-only commands are for other tabs and File commands are not', () => {
    const page = new DOMParser().parseFromString(readFileSync(join(__dirname, '..', 'index.html'), 'utf8'), 'text/html');
    const m = commandModes(page);
    expect(onlyForOtherModes(m, 'import-pdf', 'si')).toBe(true);
    expect(onlyForOtherModes(m, 'import-pdf', 'drawing')).toBe(false);
    expect(onlyForOtherModes(m, 'export-picture', 'si')).toBe(true);
  });

  it('runCommand asks before it runs one', () => {
    const b = fn('function runCommand(');
    expect(b).toContain("siActive() && !ANY_TAB.has(name) && onlyForOtherModes(menuCommandModes(document), name, 'si')");
    expect(b.indexOf("onlyForOtherModes(")).toBeLessThan(b.indexOf('const run = COMMANDS[name]'));
  });
});

describe('Compile to PDF and Print before Document mode has loaded', () => {
  it('Compile to PDF waits for Document mode before it lays the pages out', () => {
    const at = main.indexOf('openCompiled: async (doc, name, pdf, watch) => {');
    expect(at).toBeGreaterThan(-1);
    const b = main.slice(at, at + 700);
    expect(b.indexOf('await loadDocMode()')).toBeGreaterThan(-1);
    expect(b.indexOf('await loadDocMode()')).toBeLessThan(b.indexOf('await exportPdf(watch)'));
  });
  it('Export PDF and Print load the mode of a document or sheet tab first', () => {
    const e = fn('async function exportPdf(');
    expect(e.indexOf("ws.active.mode === 'document') await loadDocMode()")).toBeGreaterThan(-1);
    expect(e.indexOf('await loadDocMode()')).toBeLessThan(e.indexOf('const tab = focusTab()'));
    const p = fn('async function printNow(');
    expect(p.indexOf('await loadDocMode()')).toBeLessThan(p.indexOf('const tab = focusTab()'));
    expect(p.indexOf('await loadSheetMode()')).toBeLessThan(p.indexOf('const tab = focusTab()'));
  });
});

describe('Find Structure in Files and Check Figure for Journal on a slide', () => {
  it('the atoms to pick are those of the slide it goes to, not the slide showing before it', () => {
    const b = fn('async function openAt(');
    expect(b).toContain('deck.docOf(spot.slide)');
    expect(b).not.toContain('atoms.filter((a) => doc.atoms.has(a))');
  });
  it('the keyframe checked is kept within the pages the slide prints', () => {
    const at = main.indexOf('const pages = slidePages(deck, i);');
    expect(at).toBeGreaterThan(-1);
    // (the page of the keyframe picked, and failing that one within the pages the slide prints)
    expect(main.slice(at, at + 400)).toContain('const picked = deck.current?.canvas ? canvasKeys.picked(deck) : 0;');
    expect(main.slice(at, at + 500)).toContain('pages.find((p) => p.part?.key === picked) ?? pages[Math.min(picked, pages.length - 1)]');
  });
});
