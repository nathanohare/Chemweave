// @vitest-environment jsdom
//
// App shell lows (batch 1175): the Problems box and the journal check's resolution in a split screen,
// and a Windows copy that fails part way.

import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { checkDrawings, type FileProblems } from '../src/ui/mode-problems';
import { PreflightPane, type PreflightHost } from '../src/ui/preflight-pane';

// (loaded when needed, so the rest of this file runs without it)
const problemsPlaceAt = '../src/ui/problems-place';

describe('the Problems box in a split screen', () => {
  const methane = new Doc();
  methane.edit('d', () => { methane.addAtom(0, 0); });
  let tab: { mode: string };
  let shown: (FileProblems | null)[];
  let ProblemsPlace: typeof import('../src/ui/problems-place').ProblemsPlace;
  let place: InstanceType<typeof ProblemsPlace<{ mode: string }>>;
  const button = document.createElement('button');
  beforeEach(async () => {
    ({ ProblemsPlace } = await import(/* @vite-ignore */ problemsPlaceAt) as typeof import('../src/ui/problems-place'));
    document.body.innerHTML = '<div id="canvas-end"></div><div id="doc-ribbon"><div class="rb-tabs"><button class="rb-gear"></button></div></div>';
    tab = { mode: 'document' };
    shown = [];
    place = new ProblemsPlace({
      tab: () => tab, canvasEnd: document.getElementById('canvas-end')!, drawings: () => [{ where: 'Drawing 1', doc: methane }], check: checkDrawings,
      box: { button, setFile: (p) => { shown.push(p); } },
    });
    place.place();
  });
  it('goes to the canvas’s ribbon, with the drawing’s own count, when the canvas beside a document has the keys', () => {
    expect(button.nextElementSibling?.className).toBe('rb-gear');
    expect(shown.at(-1)?.structures).toBe(1);
    tab = { mode: 'drawing' };
    place.place();
    expect(button.parentElement?.id).toBe('canvas-end');
    expect(shown.at(-1)).toBeNull();
    // (the timer finds nothing to do for it there)
    place.check();
    expect(shown.at(-1)).toBeNull();
  });
  it('counts the document’s structures again on going back to it, though none changed', () => {
    const doc = tab;
    tab = { mode: 'drawing' };
    place.place();
    tab = doc;
    place.place();
    expect(shown.at(-1)?.structures).toBe(1);
    const n = shown.length;
    place.check();
    expect(shown.length).toBe(n);
  });
  it('tells drawings apart by more than their version and atom count', () => {
    const other = new Doc();
    other.edit('d', () => { other.addAtom(0, 0); });
    let now = methane;
    const p = new ProblemsPlace({ tab: () => tab, canvasEnd: document.body, drawings: () => [{ where: 'A1', doc: now }], check: checkDrawings, box: { button, setFile: (x) => { shown.push(x); } } });
    p.place();
    const n = shown.length;
    now = other;
    expect(other.version).toBe(methane.version);
    p.check();
    expect(shown.length).toBe(n + 1);
  });
  it('main.ts moves it when the split screen’s ribbon changes, for the side with the keys', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toContain('new ProblemsPlace<Tab>({ tab: () => focusTab(),');
    expect(main).toContain('if (ribbonChanged) problemsPlace.place();');
  });
  it('checks again when a slide\'s drawing holds another slide, which can have the same version, and a review reads the file as it is then', () => {
    const one = new Doc();
    one.edit('Draw', () => { one.addAtom(0, 0); });
    let checked = 0;
    document.body.innerHTML = '<div id="ribbon"><div class="rb-tabs"><button class="rb-gear"></button></div></div>';
    const p = new ProblemsPlace({ tab: () => ({ mode: 'slides' }), canvasEnd: document.body, box: { button: document.createElement('div'), setFile: () => {} }, drawings: () => [{ where: 'Slide 1', doc: one }], check: (l) => { checked++; return checkDrawings(l); } });
    p.place();
    p.check();
    expect(checked).toBe(1);
    const version = one.version;
    one.restores++;
    expect(one.version).toBe(version);
    p.check();
    expect(checked).toBe(2);
    expect(readFileSync('src/main.ts', 'utf8')).toContain('drawings: () => { problemsPlace.check(); return fileChecked; },');
  });
});

describe('Export Picture: the resolution Check Figure for Journal found', () => {
  it('is used only for the figure that was checked', () => {
    let front = 'figure A';
    const host = {
      figure: () => ({ items: [], box: { x1: 0, y1: 0, x2: 100, y2: 100 } }), select: () => {}, fix: () => false, styleFor: () => undefined,
      useStyle: () => {}, exportFor: () => {}, open: () => {}, whose: () => front,
    } as unknown as PreflightHost;
    const pane = new PreflightPane(host);
    pane.show();
    expect(pane.lastHere?.dpi).toBe(pane.last!.dpi);
    front = 'figure B';
    expect(pane.lastHere).toBeNull();
    pane.refresh();
    expect(pane.lastHere?.dpi).toBeGreaterThan(0);
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toContain('preflightPane.now()!.lastHere');
    expect(main).not.toMatch(/preflightPane\.now\(\)!\.last\b/);
  });
});

describe('a Windows copy that fails part way', () => {
  it('empties the clipboard again, once it was this copy that filled it', () => {
    const rust = readFileSync('src-tauri/src/clipboard.rs', 'utf8');
    const write = rust.slice(rust.indexOf('pub fn write(owner:'), rust.indexOf('fn read_ids('));
    const first = write.indexOf('EmptyClipboard()'), marked = write.indexOf('emptied = true;');
    expect(first).toBeGreaterThan(0);
    expect(marked).toBeGreaterThan(first);
    expect(write.slice(write.indexOf('})();'))).toMatch(/if result\.is_err\(\) && emptied \{\s*unsafe \{ EmptyClipboard\(\) \};\s*\}/);
  });
});
