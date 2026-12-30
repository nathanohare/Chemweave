// @vitest-environment jsdom
//
// Fixes to the main program and the NMR panel: one describe per Fixed line of changes/c-main-2591.md.
// main.ts starts the app when imported, so a function of it is run from its source with what it uses
// from the rest of the app passed in. Everything read is made here.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const disk = new Map<string, Uint8Array>();
const reads: string[] = [];
/** A read or conversion that waits until it is let go, by the file's name. */
const slow = new Map<string, Promise<void>>();
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => false,
  invoke: async (cmd: string, args: unknown, opts?: { headers: Record<string, string> }) => {
    const a = args as Record<string, string>;
    if (cmd === 'write_text_file') { disk.set(a.path, new TextEncoder().encode(a.contents)); return; }
    if (cmd === 'write_binary_file') { disk.set(decodeURIComponent(opts!.headers.path), args as Uint8Array); return; }
    if (cmd === 'read_binary_file') {
      reads.push(a.path);
      const b = disk.get(a.path);
      if (!b) throw new Error('not found');
      return b.slice().buffer;
    }
    if (cmd === 'path_exists' || cmd === 'path_found') return disk.has(a.path);
    if (cmd === 'file_stamp') { const f = disk.get(a.path); return f ? { modified: 1, size: f.length } : null; }
    throw new Error('unexpected ' + cmd);
  },
}));
vi.mock('../src/chem/nmr/spectrum-client', () => ({ spectrumInBackground: () => new Promise(() => {}) }));

import { Doc, PAPER, keepOnPage, type PageSetup } from '../src/model';
import { Deck } from '../src/deck/deck';
import * as animation from '../src/deck/animation';
import * as canvasExport from '../src/deck/canvas-export';
import * as fragments from '../src/chem/fragments';
import type { NamerGraph } from '../src/chem/namer-graph';
import { checkData, parsePeakLists, type PredictedRow } from '../src/chem/nmr/check';
import { newDocument } from '../src/document/document';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { parseWorkspace, workspaceText } from '../src/io/workspace-file';
import { samePath } from '../src/io/same-path';
import * as clipboard from '../src/io/clipboard';
import { bracketsAround } from '../src/objects';
import { SIDES, SIDE_NAMES, fixedCount, pageCount, pageExtent, setWall, wallsOf } from '../src/page-grid';

import { Workbook } from '../src/sheet/workbook';
import { NmrPanel, measuredOverlay, type NmrHost } from '../src/ui/nmr-panel';
import * as sizes from '../src/ui/page-size-fields';
import { Workspace, type Tab, type WorkspaceHooks } from '../src/workspace';

const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** The text of main.ts from `start` to the first `end` after it. */
function part(start: string, end = '\n}\n'): string {
  const at = main.indexOf(start);
  expect(at, start).toBeGreaterThan(-1);
  return main.slice(at, main.indexOf(end, at) + end.length);
}
function run<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}
const noop = () => undefined;
const measure = (t: string, s: number) => t.length * s * 0.5;
const bytes = (s: string) => new TextEncoder().encode(s);
const drawn = (make: (d: Doc) => void): Doc => { const d = new Doc(); d.edit('draw', () => make(d)); return d; };
const drawingFile = () => bytes(writeCdxml(drawn((d) => d.addAtom(10, 10)), { name: 'a.cdxml', textMeasure: measure }));
beforeEach(() => { disk.clear(); reads.length = 0; slow.clear(); localStorage.clear(); document.body.replaceChildren(); });

describe('an accessibility issue about a structure, with Lock Structures on', () => {
  const go = (structuresLocked: boolean, place: object) => {
    const editor = { structuresLocked, reveal: vi.fn(), selectThese: vi.fn(), goToSelection: noop }, flash = vi.fn();
    run<(p: object) => void>(part('function goToIssue('), 'goToIssue', { sheetActive: () => false, docActive: () => false, deckNow: () => null, editor, flash, LOCKED_WHY: 'locked', selectionInView: () => true })({ kind: 'drawing', ...place });
    return { shown: editor.reveal.mock.calls, atoms: [...editor.selectThese.mock.calls[0][0].atoms], shapes: [...editor.selectThese.mock.calls[0][0].shapes], said: flash.mock.calls.length };
  };
  it('is shown and not selected, so Delete keeps the structure', () => {
    expect(go(true, { atoms: [1, 2] })).toEqual({ shown: [['atom', 1]], atoms: [], shapes: [], said: 1 });
    expect(go(false, { atoms: [1, 2] })).toEqual({ shown: [['atom', 1]], atoms: [1, 2], shapes: [], said: 0 });
    expect(go(true, { shapes: [3] })).toEqual({ shown: [], atoms: [], shapes: [3], said: 0 });
    // (nor picked by its row in the Selection pane)
    const editor = { structuresLocked: true, selectThese: vi.fn() };
    const pick = run<{ pick(w: object): void }>(`const pane = { ${part('  pick: (w) => { finishTyping(); const held', ' },\n')} };`, 'pane', { finishTyping: noop, flash: noop, LOCKED_WHY: '', editor });
    pick.pick({ atoms: [1], captions: [2], arrows: [], shapes: [] });
    expect(editor.selectThese.mock.calls[0][0]).toMatchObject({ atoms: new Set(), captions: new Set([2]) });
  });
});

function workspace(over: Partial<WorkspaceHooks> = {}) {
  const flashes: string[] = [];
  const hooks: WorkspaceHooks = {
    leave: noop, enter: noop, changed: noop, flash: (m) => { flashes.push(m); },
    pptx: { async picture() { return null; }, async svgToPng() { return new Uint8Array(4); } },
    measure,
    sheets: { read: async (_b, name) => { await slow.get(name); slow.delete(name); return { book: new Workbook(), warnings: [] }; }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
    ...over,
  };
  return { ws: new Workspace(new Doc(), hooks), flashes };
}

describe('leaving the web page with a cell’s typing held by a data validation alert', () => {
  it('asks first', () => {
    let held = true;
    const { ws } = workspace({ typingHeld: () => held });
    const leave = () => {
      const e = { preventDefault: vi.fn() };
      // (the web version's, after the desktop's)
      const src = part("window.addEventListener('beforeunload', (e) => {\n    // (a value typed in an SI project", '\n  });').replace("window.addEventListener('beforeunload', ", 'const leaving = (');
      run<(e: object) => void>(src, 'leaving', { finishTab: noop, flushSettings: async () => {}, webReloading: false, keeper: { workKept: () => true, end: async () => {} }, siWebDirty: () => false, siMode: null, library: { busy: false }, diagnostics: { write: async () => {} }, ws })(e);
      return e.preventDefault.mock.calls.length;
    };
    expect(leave()).toBe(1);
    held = false;
    expect(leave()).toBe(0);
  });
});

describe('a Mass Fragmentation line across two structures', () => {
  it('breaks the bonds of the one it meets first', () => {
    const ids: number[] = [];
    // (the one further along the line is drawn first)
    const d = drawn((x) => { for (const at of [100, 0]) { const a = x.addAtom(at, 0), b = x.addAtom(at, 20), c = x.addAtom(at + 20, 0); ids.push(x.addBond(a.id, b.id).id, x.addBond(b.id, c.id).id); } });
    expect(fragments.crossedBonds(d, { x: -5, y: 11 }, { x: 130, y: 9 })).toEqual([ids[2], ids[3], ids[0], ids[1]]);
    expect(fragments.crossedBonds(d, { x: 130, y: 9 }, { x: -5, y: 11 })).toEqual([ids[1], ids[0], ids[3], ids[2]]);
    // (nor one that isn't shown, as in a ChemDraw object hidden in PowerPoint)
    d.edit('hide', () => { for (const a of [...d.fragmentOf(d.bonds.get(ids[2])!.a1)]) d.updateAtom(a, { ole: { id: 1, hidden: true } } as never); });
    expect(fragments.brokenBonds(d, { x: -5, y: 11 }, { x: 130, y: 9 })).toEqual([ids[0], ids[1]]);
    d.undo();
    // (and only those are shown as breaking)
    expect(fragments.brokenBonds(d, { x: -5, y: 11 }, { x: 130, y: 9 })).toEqual([ids[2], ids[3]]);
  });
});

describe('Mass Fragmentation of a structure given a numbered repeat label while its masses are found', () => {
  it('labels nothing', () => {
    // CH3-[CH2]n-CH3, n not said yet (no source needed: the same drawing or not)
    let label = 0;
    const d = drawn((x) => {
      const a = [0, 20, 40].map((at) => x.addAtom(100 + at, 100).id);
      x.addBond(a[0], a[1]); x.addBond(a[1], a[2]);
      const [l, r] = bracketsAround({ x1: 113, y1: 80, x2: 127, y2: 120 }, 'square');
      x.addShape(l);
      label = x.addShape(r).id;
    });
    const frag = d.fragmentOf([...d.atoms.keys()][0]), root = [...frag][0], cut = [...d.bonds.keys()][0];
    const src = fragments.fragmentSource(d, frag, [cut]);
    if (src.refused) throw new Error(src.refused);
    expect(fragments.fragmentUnchanged(d, root, frag, src.ex.molblock, [cut])).toBe(true);
    d.edit('Label', () => d.updateShape(label, { repeat: '4' }));
    expect(fragments.fragmentUnchanged(d, root, frag, src.ex.molblock, [cut])).toBe(false);
  });
});

/** A canvas slide with a detour: keyframe 1, 2 (a detour, so the show goes back to 1), 3. */
function detour(): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  d.addCanvasSlide();
  d.setCanvas({ keys: [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 2000, y: 0, zoom: 1, detour: true }, { id: 3, x: 4000, y: 0, zoom: 1 }] });
  return d;
}
const slidePages = () => run<(d: Deck, i: number) => { doc: Doc }[]>(part('function slidePages('), 'slidePages', { splitCanvas: canvasExport.splitCanvas });
const pickedPage = (picked: number) => run<(d: Deck) => number>(part('function pickedPage('), 'pickedPage', { stopAtKey: canvasExport.stopAtKey, canvasKeys: { picked: () => picked } });

describe('Check Figure for Journal on a keyframe after a detour', () => {
  it('checks that keyframe', () => {
    const d = detour();
    expect(slidePages()(d, d.index)).toHaveLength(4);
    expect([0, 1, 2].map((k) => pickedPage(k)(d))).toEqual([0, 1, 3]);
    // (a keyframe the show never stops at: the last page there is, as before)
    expect(pickedPage(7)(d)).toBe(3);
    expect(part('figure: () => {', '\n    },')).toContain('pages[pickedPage(deck)]');
    expect(part('async function exportPicture(')).toContain('page: pickedPage(deck) }');
  });
});

describe('Export for Journal of a keyframe as a PDF', () => {
  it('has that keyframe alone', async () => {
    const d = detour(), tab = { deck: d, mode: 'slides', name: 'Talk' };
    const made: unknown[][] = [];
    const save = async (which: boolean) => {
      made.length = 0;
      await run<(w?: object, c?: boolean) => Promise<void>>(part('async function exportPdf('), 'exportPdf', {
        ws: { active: tab }, focusTab: () => tab, docActive: () => false, zoomPicturesReady: async () => true, fxPicturesReady: async () => {}, tabPictures: () => [], shownSlides: (s: unknown[]) => s.map((_, i) => i), drawnLabelsReady: async () => true,
        refreshZooms: noop, LeftOutPictures: class { count = 0; page() {} }, slidePages: slidePages(), pickedPage: (x: Deck) => pickedPage(2)(x), recordSlide: (_p: unknown, x: Doc) => [x], flash: noop,
        saveCopy: async (_n: string, _t: unknown, write: (t: object) => Promise<void>) => write({ name: 'Talk.pdf' }), withExtension: (n: string) => n, PDF: { extension: 'pdf' }, cropPagesForSvg: async () => 0, imagePixels: null, printCutProgress: noop, endPrintCutProgress: noop,
        writePdf: async (p: unknown[]) => { made.push(p); return new Uint8Array(); }, pdfImage: null, pdfFonts: null, pdfFallbackFonts: null, writeFile: async () => {}, showError: async (e: string) => { throw new Error(e); }, leftOutOfPages: () => '', STEREO_LEFT_OUT: '',
      })(undefined, which);
      return made[0].length;
    };
    expect(await save(true)).toBe(1);
    expect(await save(false)).toBe(d.slides.flatMap((_s, i) => slidePages()(d, i)).length);
  });
});

describe('Keep Text Only for a structure copied here, in a browser', () => {
  it('has the SMILES copied beside it', async () => {
    const doc = drawn((d) => d.addAtom(0, 0));
    const deps = {
      refusedCopyDrawing: () => null, nativeClipboard: false, looksLikeCdxml: () => false, fitPasted: noop, docStyle: () => doc.style, ownCopyStamp: () => null, pastedElementListNote: () => '',
      readPasteEvent: async () => ({ kind: 'drawing', doc }), readWebClipboard: async () => ({ kind: 'drawing', doc }), readMenuClipboard: async () => ({ text: 'CCO', html: async () => null }), mayHoldOwnDrawing: () => true,
    };
    const read = run<(e: object | null) => Promise<{ text?: string; drawing?: object }>>(part('async function readDocPaste('), 'readDocPaste', deps);
    for (const e of [null, { clipboardData: { getData: () => 'CCO' } }]) {
      const got = await read(e);
      expect(got.drawing).toBeTruthy();
      expect(got.text).toBe('CCO');
    }
  });
});

describe('Import Settings with a drawing open that has no structure in it', () => {
  it('leaves its page, as there is no Undo for it', () => {
    const page: PageSetup = { w: 540, h: 720, grow: true };
    const after = (doc: Doc) => { run<() => void>(part('function emptyDrawingTakesDefaultPage('), 'emptyDrawingTakesDefaultPage', { doc, deckNow: () => null, defaultPage: page, isEmpty: clipboard.isEmpty })(); return doc.page; };
    expect(after(drawn((d) => d.addCaption({ x: 0, y: 0, runs: [{ text: 'Scheme 1' }] })))).toBeNull();
    expect(after(new Doc())).toEqual(page);
  });
});

describe('Select Highlight in a drawing with thousands of highlights', () => {
  it('is quick, and finds the highlights of what is selected or right-clicked', () => {
    const bonds: number[] = [], atoms: number[] = [];
    const d = drawn((x) => { for (let i = 0; i < 6000; i++) { const a = x.addAtom(i * 40, 0).id, b = x.addAtom(i * 40 + 20, 0).id, c = x.addBond(a, b).id; x.updateBond(c, { highlight: '#ffff00' }); atoms.push(a, b); bonds.push(c); } });
    const t = performance.now();
    // (every atom selected, none of which is highlighted itself)
    expect(animation.highlightsPicked(d, { atoms: new Set(atoms), bonds: new Set() })).toHaveLength(0);
    expect(animation.highlightsPicked(d, { atoms: new Set(), bonds: new Set(bonds) })).toHaveLength(6000);
    expect(performance.now() - t).toBeLessThan(2000);
    expect(animation.highlightsPicked(d, { atoms: new Set(), bonds: new Set() }, bonds[7]).map((p) => [...p.sel.bonds])).toEqual([[bonds[7]]]);
    expect(part("'select-highlight': () => {", '\n  },')).toContain('highlightsPicked(doc, editor.sel, contextBond)');
  });
});

describe('Look Up after going to another tab while the structure is weighed', () => {
  it('looks up nothing', async () => {
    let left = false;
    const seen = vi.fn(() => ({ atoms: [], ions: [], groups: [] }));
    const look = run<(f: Set<number>) => Promise<string | null>>(part('async function chosenLookup('), 'chosenLookup', {
      weighed: async () => { left = true; return { r: { smiles: 'CCO' } }; }, sameDrawing: () => ({ left: () => left }), weighInputs: seen, doc: new Doc(), editor: { measure: noop }, addLookups: async () => {}, placeSpecies: noop, chem: {}, lookupOf: () => 'CCO', lookUpProblem: () => '', flash: noop,
    });
    expect(await look(new Set([1]))).toBeNull();
    expect(seen).not.toHaveBeenCalled();
  });
});

describe('Save Workspace with an SI project’s file open', () => {
  it('lists it, so opening the workspace opens it again', async () => {
    const { ws } = workspace();
    disk.set('/w/a.cdxml', drawingFile());
    await ws.openWorkspace(workspaceText({ tabs: [{ file: 'a.cdxml' }], active: 0 }), '/w/All.ciworkspace');
    const si = { ...ws.active, id: 999, mode: 'si', name: 'SI', ref: { kind: 'path', path: '/w/Paper.chemsi' }, deck: null, book: null, document: null } as Tab;
    // (and a project kept as a folder has no file to open it by)
    const folder = { ...si, id: 998, ref: { kind: 'path', path: '/w/Paper SI' } } as Tab;
    ws.tabs.unshift(folder, si);
    expect(await ws.saveWorkspace('/w/All.ciworkspace', { copyIn: true, saveChanges: true })).toBe(true);
    const list = parseWorkspace(new TextDecoder().decode(disk.get('/w/All.ciworkspace')!));
    expect(list.tabs.map((t) => t.file)).toEqual(['Paper.chemsi', 'a.cdxml']);
    expect(list.tabs[list.active].file).toBe('a.cdxml');
    expect(disk.has('/w/Paper.chemsi')).toBe(false);
  });
  it('saves its changes with those of the other tabs, only when asked to', async () => {
    const { ws } = workspace();
    disk.set('/w/a.cdxml', drawingFile());
    await ws.openWorkspace(workspaceText({ tabs: [{ file: 'a.cdxml' }], active: 0 }), '/w/All.ciworkspace');
    const save = vi.fn(async () => true);
    (ws as unknown as { hooks: { si: unknown } }).hooks.si = { save };
    const si = { ...ws.active, id: 999, mode: 'si', name: 'SI', dirty: true, ref: { kind: 'path', path: '/other/Paper.chemsi' }, deck: null, book: null, document: null } as Tab;
    ws.tabs.unshift(si);
    expect(await ws.saveWorkspace('/w/All.ciworkspace', { copyIn: true, saveChanges: false })).toBe(true);
    expect(save).not.toHaveBeenCalled();
    expect(await ws.saveWorkspace('/w/All.ciworkspace', { copyIn: true, saveChanges: true })).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
  });
  it('is opened again without being read whole first', async () => {
    const { ws, flashes } = workspace();
    const open = vi.fn(async () => {});
    (ws as unknown as { hooks: { si: unknown } }).hooks.si = { open };
    disk.set('/w/Paper.chemsi', bytes('x'));
    await ws.openWorkspace(workspaceText({ tabs: [{ file: 'Paper.chemsi' }, { file: 'Gone.chemsi' }], active: 0 }), '/w/All.ciworkspace');
    expect(open.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['/w/Paper.chemsi']);
    expect(reads).not.toContain('/w/Paper.chemsi');
    expect(flashes.join(' ')).toContain('Not found: Gone.chemsi');
  });
});

describe('Page Setup on a ChemDraw poster', () => {
  const poster = () => { const d = new Doc(); d.page = { w: 1500, h: 1000, grow: false, poster: true }; return d; };
  const setUp = async (doc: Doc, change: Record<string, string> = {}) => {
    const flash = noop, fields = { ...change };
    await run<() => Promise<void>>(part('async function pageSetup('), 'pageSetup', {
      doc, PAPER, wallsOf, pageCount, pageExtent, pageSizeFields: sizes.pageSizeFields, pageSizeOf: sizes.pageSizeOf, posterStill: sizes.posterStill, sameDrawing: () => ({ left: () => false }), SIDES, SIDE_NAMES, inchesText: String, setWall, fixedCount, keepOnPage,
      ask: async (_t: string, list: { name: string; value?: string }[]) => ({ ...Object.fromEntries(list.map((f) => [f.name, f.value ?? ''])), ...fields }),
      ws: { noteChange: noop }, defaultPage: null, storeSettings: noop, flash, editor: { changed: noop, requestScene: noop }, renderer: { repaintAll: noop },
    })();
    return doc.page!;
  };
  it('keeps it one unless paper or more pages are chosen', async () => {
    const d = poster();
    expect((await setUp(d)).poster).toBe(true);
    const text = writeCdxml(d, { name: 'p.cdxml', textMeasure: measure });
    expect(text).toContain('DrawingSpace="poster"');
    expect(readCdxml(text).doc.page).toMatchObject({ w: 1500, h: 1000, poster: true });
    // (a poster of another size is one still)
    expect((await setUp(poster(), { w: '30' })).poster).toBe(true);
    // (one of nearly a paper's size, shown as that paper, left as it is and turned)
    const near = () => { const x = new Doc(); x.page = { w: 540.4, h: 719.7, grow: false, poster: true }; return x; };
    expect(await setUp(near())).toMatchObject({ w: 540.4, h: 719.7, poster: true });
    expect(await setUp(near(), { way: 'landscape' })).toMatchObject({ w: 719.7, h: 540.4, poster: true });
    expect((await setUp(near(), { paper: 'a4' })).poster).toBeUndefined();
    for (const other of [{ paper: 'a4' }, { across: '2' }, { grow: 'grow' }]) expect((await setUp(poster(), other as Record<string, string>)).poster, JSON.stringify(other)).toBeUndefined();
  });
});

describe('a file opened again while it is still opening after half a minute', () => {
  it('has one tab', async () => {
    vi.useFakeTimers();
    try {
      const { ws } = workspace();
      const ref = { kind: 'path', path: '/w/Data.xlsx' } as const, data = bytes('x');
      const go: (() => void)[] = [];
      slow.set('Data.xlsx', new Promise<void>((r) => { go.push(r); }));
      const one = ws.openBytes(data, 'Data.xlsx', ref, 'Data.xlsx', { modified: 1, size: 1 });
      await vi.advanceTimersByTimeAsync(10);
      const first = slow.get('Data.xlsx')!;
      slow.set('Data.xlsx', first);
      const two = ws.openBytes(data, 'Data.xlsx', ref, 'Data.xlsx', { modified: 2, size: 1 });
      await vi.advanceTimersByTimeAsync(31_000);
      go[0]();
      await vi.advanceTimersByTimeAsync(10);
      expect(await Promise.all([one, two])).toEqual([true, true]);
      const tabs = ws.tabs.filter((t) => t.name === 'Data.xlsx');
      expect(tabs).toHaveLength(1);
      expect(ws.active).toBe(tabs[0]);
      // (with the stamp of the opening that made it)
      expect(tabs[0].stamp).toEqual({ modified: 1, size: 1 });
    } finally { vi.useRealTimers(); }
  });
});

describe('a file of the browser’s opened again while it is still opening after half a minute', () => {
  it('has one tab', async () => {
    vi.useFakeTimers();
    try {
      const { ws } = workspace();
      // (two handles for one file, as two picks of it give)
      const handle = (): object => { const h = { kind: 'file', name: 'Data.xlsx', n: 1, isSameEntry: async (o: { n: number }) => o.n === 1, getFile: async () => ({ lastModified: 1, size: 1, arrayBuffer: async () => bytes('x').buffer }) }; return h; };
      let go = noop as () => void;
      slow.set('Data.xlsx', new Promise<void>((r) => { go = r; }));
      const open = () => ws.openBytes(bytes('x'), 'Data.xlsx', { kind: 'handle', handle: handle() } as never, 'Data.xlsx', { modified: 1, size: 1 });
      const one = open();
      await vi.advanceTimersByTimeAsync(10);
      const two = open();
      await vi.advanceTimersByTimeAsync(31_000);
      go();
      await vi.advanceTimersByTimeAsync(10);
      expect(await Promise.all([one, two])).toEqual([true, true]);
      expect(ws.tabs.filter((t) => t.name === 'Data.xlsx')).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });
});

describe('workspaces that list each other many times over', () => {
  it('are told by where they are, however the path to them is written', async () => {
    const { ws, flashes } = workspace();
    disk.set('/w/a.cdxml', drawingFile());
    const text = workspaceText({ tabs: [{ file: 'a.cdxml' }, { file: 'x/../A.ciworkspace' }, { file: './A.ciworkspace' }], active: 0 });
    for (const at of ['/w/A', '/w/x/../A', '/w/./A', '/w/x/../x/../A']) disk.set(`${at}.ciworkspace`, bytes(text));
    await ws.openWorkspace(text, '/w/A.ciworkspace');
    expect(reads.filter((p) => p.endsWith('A.ciworkspace')).length).toBeLessThan(3);
    expect(flashes.join(' ')).toContain('already being opened');
    expect(ws.tabs.filter((t) => t.name === 'a.cdxml')).toHaveLength(1);
    expect(samePath('/a/b/../c', '/a/c', false)).toBe(true);
    expect(samePath('C:\\a\\.\\b\\\\c', 'c:/a/b/c')).toBe(true);
    // (a server's path is not one of this computer, and a name of dots is a name)
    expect(samePath('//a/c', '/a/c', false)).toBe(false);
    expect(samePath('/a/...', '/a', false)).toBe(false);
  });
  it('are each opened once, and the tab to show is still found', async () => {
    const { ws, flashes } = workspace();
    disk.set('/w/a.cdxml', drawingFile());
    disk.set('/w/b.cdxml', drawingFile());
    for (let k = 0; k < 7; k++) disk.set(`/w/${k}.ciworkspace`, bytes(workspaceText({ tabs: k < 6 ? [1, 2, 3].map(() => ({ file: `${k + 1}.ciworkspace` })) : [{ file: 'a.cdxml' }, { file: 'b.cdxml' }], active: k < 6 ? 2 : 1 })));
    await ws.openWorkspace(new TextDecoder().decode(disk.get('/w/0.ciworkspace')!), '/w/0.ciworkspace');
    expect(reads.length).toBeLessThan(30);
    expect(ws.tabs.map((t) => t.name).sort()).toEqual(['a.cdxml', 'b.cdxml']);
    expect(ws.active.name).toBe('b.cdxml');
    expect(flashes.join(' ')).not.toContain('already being opened');
    // (and again when it is asked for again)
    reads.length = 0;
    await ws.openWorkspace(new TextDecoder().decode(disk.get('/w/5.ciworkspace')!), '/w/5.ciworkspace');
    expect(reads).toContain('/w/a.cdxml');
  });
});

describe('a measured peak matched to an OH in the Spectrum window', () => {
  it('is named, with no line to a place where nothing is drawn', () => {
    // no source needed: which of these made-up rows are drawn
    const pred: PredictedRow[] = [{ shift: 3.7, spread: 0.1, n: 2, label: 'C1' }, { shift: 2.6, spread: 1, n: 1, exchangeable: true, range: [1, 5], label: 'OH' }];
    const [list] = parsePeakLists('1H NMR (400 MHz, CDCl3) δ 3.72 (q, 2H), 2.61 (br s, 1H)');
    const res = checkData(list, pred);
    expect(res.rows.map((r) => r.peak)).toEqual([0, 1]);
    const o = measuredOverlay({ list, res, pred, rowIdx: [0, 1], basis: [{}, { exch: { lo: 1, hi: 5 } }] } as never, '1H', 400);
    expect(o.links.map((l) => l.m)).toEqual([3.72]);
    expect(o.marks.filter((m) => m.ppm === 2.61).map((m) => m.text)).toEqual(['OH']);
    // (also where it is off from what was predicted)
    const off = { ...res, rows: res.rows.map((r) => ({ ...r, status: 'off' as const, delta: 0.5 })) };
    expect(measuredOverlay({ list, res: off, pred, rowIdx: [0, 1], basis: [{}, { exch: {} }] } as never, '1H', 400).marks.map((m) => m.text)).toEqual(['Δ 0.50', 'OH: Δ 0.50']);
  });
});

/** A table with no entries, in the shipped layout. */
function emptyTable(): ArrayBuffer {
  const head = bytes(JSON.stringify({ version: 1, scale: { '13C': 50, '1H': 1000 }, params: { '13C': { maxr: 5, depth: 0 }, '1H': { maxr: 4, depth: 0 } }, sections: [] }));
  const pre = new Uint8Array(12 + head.length + ((8 - ((12 + head.length) % 8)) % 8));
  pre.set(bytes('NMRH'));
  new DataView(pre.buffer).setUint32(4, 1, true);
  new DataView(pre.buffer).setUint32(8, head.length, true);
  pre.set(head, 12);
  return pre.buffer;
}
/** The NMR section of ethanol, open. */
async function nmrSection() {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class { observe() {} disconnect() {} };
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => emptyTable() })));
  const atom = (el: string, h: number) => ({ el, q: 0, iso: 0, legacy: null, cip: null, tag: null, arom: false, xh: 0, h, rad: 0, deg: 0 });
  const bond = (u: number, v: number) => ({ u, v, o: 1, ez: null, ring: false });
  const graph = { atoms: [atom('C', 3), atom('C', 2), atom('O', 1)], bonds: [bond(0, 1), bond(1, 2)] } as NamerGraph;
  const nmr = new NmrPanel({ url: 'nmr.bin', graph: async () => ({ graph }), redraw: noop, copy: async () => {}, flash: noop } as unknown as NmrHost);
  const root = document.createElement('div');
  root.innerHTML = '<div class="frag"><div class="an-buttons"></div></div>';
  document.body.append(root);
  const molblock = ['', '', '', '  3  2  0  0  0  0  0  0  0  0999 V2000', ...['C', 'C', 'O'].map((el, k) => `    ${k}.0000    0.0000    0.0000 ${el}   0  0`), '  1  2  1  0', '  2  3  1  0', 'M  END'].join('\n');
  nmr.attach(root, [{ molblock, map: [0, 1, 2] }] as never);
  const settle = async () => { for (let k = 0; k < 10; k++) await new Promise((r) => setTimeout(r, 0)); };
  const d = document.querySelector<HTMLDetailsElement>('details.nmr')!;
  d.scrollIntoView = noop;
  d.open = true;
  await settle();
  return { nmr, d, settle };
}

describe('the ¹³C command while the Peak Report shows', () => {
  it('shows the ¹³C list and spectrum', async () => {
    const { nmr, d, settle } = await nmrSection();
    const spec = () => (nmr as unknown as { specNuc(i: number): string }).specNuc(0);
    d.querySelector<HTMLButtonElement>('.nmr-view')!.click();
    expect(spec()).toBe('1H');
    nmr.ribbon('13C');
    await settle();
    expect(spec()).toBe('13C');
    expect(d.querySelector('.nmr-view')!.getAttribute('aria-pressed')).toBe('false');
    expect(d.querySelector('.nmr-nuc [data-nuc="13C"]')!.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('Check Data after the simulation quality is changed in the Spectrum window', () => {
  it('is matched again to the rows that quality gives', async () => {
    const { nmr, d, settle } = await nmrSection();
    d.querySelector<HTMLButtonElement>('.nmr-check')!.click();
    d.querySelector<HTMLTextAreaElement>('.ck-box textarea')!.value = '1H NMR (400 MHz, CDCl3) δ 3.72 (q, J = 7.0 Hz, 2H), 1.25 (t, J = 7.0 Hz, 3H)';
    d.querySelector<HTMLButtonElement>('.ck-run')!.click();
    await settle();
    const inner = nmr as unknown as { shown: Map<number, { rows: object[]; baseRows: object[]; splitRows?: object[]; splitRowOf?: number[]; baseRowOf: number[]; gap?: Promise<object>; netGap: object }>; checkState(i: number, make: boolean): { results: Map<string, { basis: unknown }> }; sectionsAgain(): void };
    const s = inner.shown.get(0)!, basis = () => inner.checkState(0, false).results.get('1H')!.basis;
    expect(basis()).toBe(s.baseRows);
    // (the CH2's two hydrogens told apart: other rows)
    s.gap = Promise.resolve({});
    s.netGap = { 1: 0.2 };
    s.splitRows = s.baseRows.map((r) => ({ ...r }));
    s.splitRowOf = s.baseRowOf;
    inner.sectionsAgain();
    await settle();
    expect(s.rows).toBe(s.splitRows);
    expect(basis()).toBe(s.splitRows);
  });
});
