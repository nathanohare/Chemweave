// @vitest-environment jsdom
//
// Fixes to export, printing, copying and other screens: one describe per Fixed line of
// changes/b-shell-88.md. main.ts starts the app when imported, so a function of it is run from its
// source with what it uses from the rest of the app passed in. Everything read is made here.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

import * as ink from '../src/ai/ink-read';
import * as fragments from '../src/chem/fragments';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { smilesNamed } from '../src/io/batch-convert';
import { readRtf } from '../src/io/rtf';
import { Doc } from '../src/model';
import { mapAtoms } from '../src/morph/atom-map';
import { mapNotes } from '../src/morph/atom-map-note';
import { pagesToPrint, usedPages } from '../src/page-grid';
import { Renderer } from '../src/render/renderer';
import { closeRibbonFlyout, installRibbonFlyouts } from '../src/ui/ribbon-flyout';
import { SiMode } from '../src/ui/si-mode';

const measure = (t: string, size: number) => t.length * size * 0.5;
const noCanvas = { getContext: () => null, style: {} } as unknown as HTMLCanvasElement;
const main = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** A function of main.ts, run with `deps`; anything else it asks for gives nothing. */
function mainFn(head: string, name: string, deps: Record<string, unknown>): (...a: unknown[]) => Promise<void> {
  const at = main.indexOf(head);
  expect(at, head).toBeGreaterThan(-1);
  const scope = new Proxy(deps, {
    has: (_t, k) => typeof k === 'string' && !(k in globalThis) && k !== 'undefined',
    get: (t, k) => (typeof k === 'symbol' ? undefined : k in t ? t[k] : () => undefined),
  });
  const js = ts.transpileModule(main.slice(at, main.indexOf('\n}\n', at) + 3), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None, alwaysStrict: false } }).outputText.replace(/^"use strict";/, '');
  return new Function('scope', `with (scope) { ${js}; return ${name}; }`)(scope) as (...a: unknown[]) => Promise<void>;
}
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

type Slides = { slides: { n: number }[]; index: number; size: { w: number; h: number } };

describe('the slide that Export writes', () => {
  /** An export of the first of two slides, the other picked (or the first deleted) while its pictures are waited for. */
  const run = async (head: string, name: string, args: unknown[], meanwhile: (d: Slides) => void) => {
    const deck: Slides = { slides: [{ n: 1 }, { n: 2 }], index: 0, size: { w: 10, h: 10 } };
    const first = deck.slides[0], drawn: unknown[] = [], waited: unknown[] = [], said: string[] = [];
    const tab = { name: 'Presentation 1', mode: 'slides', deck };
    await mainFn(head, name, {
      ws: { active: tab }, focusTab: () => tab, docActive: () => false, preflightPane: { now: () => null },
      ask: async () => ({ format: 'svg', dpi: '300', bg: 'page' }), exportBgPref: 'white', exportDpiPref: 300, keepDrawingInPictures: false,
      zoomPicturesReady: async () => { meanwhile(deck); return true; }, drawnLabelsReady: async (_t: unknown, of: number[]) => { waited.push(deck.slides[of[0]]); return true; }, tabPictures: (_t: unknown, of: number[]) => { waited.push(deck.slides[of[0]]); return []; }, fxPicturesReady: async () => {},
      pickedPage: () => 0, slidePages: (d: Slides, i: number) => { drawn.push(d.slides[i]); return []; }, shownSlides: () => [0, 1],
      LeftOutPictures: class { count = 0; }, flash: (m: string) => { said.push(m); }, PDF: { extension: 'pdf' }, PICTURE: {}, SVG: { extension: 'svg' }, solid: () => ({}),
    })(...args);
    return { drawn: [...new Set(drawn)].map((s) => s === first), waited: waited.map((s) => s === first), said };
  };
  const other = (d: Slides) => { d.index = 1; }, deleted = (d: Slides) => { d.slides.splice(0, 1); d.index = 0; };
  it('is the one it was asked for, though another is picked while its pictures load', async () => {
    // (its pictures and stereo labels are the ones waited for too)
    expect(await run('async function exportPicture(', 'exportPicture', [], other)).toMatchObject({ drawn: [true], waited: [true, true] });
    expect(await run('async function exportPdf(', 'exportPdf', [undefined, true], other)).toMatchObject({ drawn: [true], waited: [true, true] });
  });
  it('is no other when it was deleted meanwhile, and that is said', async () => {
    for (const [head, name, args] of [['async function exportPicture(', 'exportPicture', []], ['async function exportPdf(', 'exportPdf', [undefined, true]]] as const) {
      const { drawn, said } = await run(head, name, [...args], deleted);
      expect(drawn).toEqual([]);
      expect(said).toEqual([expect.stringMatching(/^The slide was deleted/)]);
    }
  });
});

describe('the pages a large shape is on', () => {
  const p = { w: 540, h: 720, grow: true };
  it('are kept as one block, not listed one by one', () => {
    const used = usedPages(p, [{ x1: 1, y1: 1, x2: 540 * 90 - 1, y2: 719 }]);
    expect(used.size).toBe(0);
    expect(used.has('89,0')).toBe(true);
    expect(used.has('90,0')).toBe(false);
    // (and print in reading order, with a page on its own among them listed once)
    const two = usedPages(p, [{ x1: 1, y1: 1, x2: 540 * 90 - 1, y2: 719 }, { x1: 10, y1: 10, x2: 20, y2: 20 }, { x1: 10, y1: 1500, x2: 20, y2: 1510 }]);
    const list = pagesToPrint({ c0: 0, c1: 99, r0: 0, r1: 4 }, two, true);
    expect(list).toHaveLength(91);
    expect(list.slice(0, 2)).toEqual([{ c: 0, r: 0 }, { c: 1, r: 0 }]);
    expect(list.at(-1)).toEqual({ c: 0, r: 2 });
  });
});

describe('a poster resized in Page Setup', () => {
  const file = (w: number, h: number, across: number, down: number) => `<?xml version="1.0"?><CDXML><page id="1" BoundingBox="0 0 ${w} ${h}" Width="${w}" Height="${h}" DrawingSpace="poster" WidthPages="${across}" HeightPages="${down}"/></CDXML>`;
  const sheets = (text: string) => [/WidthPages="(\d+)"/, /HeightPages="(\d+)"/].map((k) => k.exec(text)?.[1]);
  it('is saved with the sheets of paper its new size takes', () => {
    const { doc } = readCdxml(file(1500, 1000, 3, 2));
    doc.edit('Page Setup', () => { doc.page = { w: 1000, h: 1500, grow: false, poster: true }; });
    expect(sheets(writeCdxml(doc, { name: 'p.cdxml', textMeasure: measure }))).toEqual(['2', '3']);
  });
  it('keeps the file’s own while its size is the same', () => {
    const { doc } = readCdxml(file(1500, 1000, 5, 4));
    doc.edit('draw', () => { doc.addAtom(10, 10); });
    expect(sheets(writeCdxml(doc, { name: 'p.cdxml', textMeasure: measure }))).toEqual(['5', '4']);
  });
});

describe('Mass Fragmentation', () => {
  const drawn = (make: (d: Doc) => void): Doc => { const d = new Doc(); d.edit('draw', () => make(d)); return d; };
  it('ends its line before the next structure, which it doesn’t break', () => {
    const d = drawn((x) => { for (const at of [0, 100]) { const a = x.addAtom(at, 0), b = x.addAtom(at, 20), c = x.addAtom(at + 20, 0); x.addBond(a.id, b.id); x.addBond(b.id, c.id); } });
    const p = { x: -5, y: 10 }, q = { x: 130, y: 10 };
    const line = fragments.brokenLine(d, p, q);
    // (the first structure's last bond is crossed at 10, the next's first at 100)
    expect(line.p).toEqual(p);
    expect(line.q.x).toBeCloseTo(55, 6);
    expect(fragments.crossedBonds(d, line.p, line.q)).toEqual(fragments.brokenBonds(d, p, q));
    // (across one structure: the whole line)
    expect(fragments.brokenLine(d, p, { x: 60, y: 10 })).toEqual({ p, q: { x: 60, y: 10 } });
    // (and where the two are drawn one on the other)
    const on = drawn((x) => { for (let k = 0; k < 2; k++) x.addBond(x.addAtom(0, 0).id, x.addAtom(0, 20).id); });
    expect(fragments.brokenLine(on, p, q)).toEqual({ p, q });
  });
  it('doesn’t show a metal’s bond to the middle of a ring as one that breaks', () => {
    const ids: number[] = [];
    const d = drawn((x) => {
      const ring = [0, 1, 2, 3, 4].map((k) => x.addAtom(20 * Math.cos(k * 1.2566), 20 * Math.sin(k * 1.2566)).id);
      ring.forEach((a, k) => x.addBond(a, ring[(k + 1) % 5]));
      const mid = x.addAtom(0, 0), fe = x.addAtom(0, 60, { z: 26 }), c = x.addAtom(30, 60);
      x.updateAtom(mid.id, { multi: ring });
      ids.push(x.addBond(mid.id, fe.id).id, x.addBond(fe.id, c.id).id);
    });
    // (across the metal's bond to the ring first, then its bond to a carbon)
    const p = { x: -10, y: 30 }, q = { x: 30, y: 75 };
    expect(fragments.brokenBonds(d, p, q)).toEqual([ids[1]]);
    // (it is still crossed, so that the reason can be said where nothing else is)
    expect(fragments.crossedBonds(d, p, q)).toEqual(ids);
    expect(fragments.brokenBonds(d, { x: -10, y: 40 }, { x: 10, y: 40 })).toEqual([]);
  });
});

describe('a name that starts with a space and a bar in a SMILES file', () => {
  it('is kept apart from the structure', () => {
    // no source needed: the text of the line, an empty block put before the name
    for (const name of ['|&1:1|', ' |&1:1|', '\t|&1:1|']) expect(smilesNamed('C[C@H](N)O', name)).toMatch(/^C\[C@H\]\(N\)O \|\|\t/);
    // no source needed: the text of the line
    expect(smilesNamed('CCO', ' a|b')).toBe('CCO\t a|b');
  });
});

describe('Map Atoms on a step too large to compare by reaction type', () => {
  it('says so', () => {
    const doc = new Doc(), lw = doc.style.lineWidth;
    doc.edit('draw', () => {
      for (const x of [0, 200]) { let last: number | null = null; for (let k = 0; k < 3001; k++) { const a = doc.addAtom(x + (k % 2) * 8, k * 12).id; if (last !== null) doc.addBond(last, a); last = a; } }
      doc.addArrow({ tail: { x: 40, y: 18000 }, head: { x: 160, y: 18000 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: lw * 10, headWidth: lw * 2.5, lineWidth: lw } as never);
    });
    const none = { keptNumbers: 0, keptColours: 0 };
    expect(mapNotes(mapAtoms(doc, new Renderer(noCanvas, noCanvas)), none)).toMatch(/\. The step was too large to compare by reaction type, so check the atoms of any ester, amide or acetal formed\.$/);
    const res = { numbers: new Map([[1, 1]]), steps: 3, made: [], broken: [], unmatched: 0, errors: [] };
    expect(mapNotes({ ...res, byBonds: 2 } as never, none)).toContain('2 steps were too large');
    expect(mapNotes(res, none)).not.toContain('too large');
  });
});

describe('an RTF file with a Windows Metafile too large to unpack', () => {
  it('says that once', () => {
    const SIDE = [0x10, 0x27], hex = (b: number[]) => b.map((x) => x.toString(16).padStart(2, '0')).join('');
    const record = (fn: number, rest: number[] = []) => { const n = 3 + Math.ceil(rest.length / 2); return [n & 255, n >> 8, 0, 0, fn & 255, fn >> 8, ...rest]; };
    // one 10,000 by 10,000 picture drawn whole (SRCCOPY)
    const wmf = [1, 0, 9, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      ...record(0x0f43, [0, 0, 0xcc, 0, 0, 0, ...SIDE, ...SIDE, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 12, 0, 0, 0, ...SIDE, ...SIDE, 1, 0, 24, 0, 0, 0, 0, 0]), ...record(0)];
    const text = `{\\rtf1\\ansi {\\pict\\wmetafile8\\picw1000\\pich1000\\picwgoal1440\\pichgoal1440 ${hex(wmf)}}\\par}`;
    const { warnings } = readRtf(Uint8Array.from(text, (c) => c.charCodeAt(0)));
    expect(warnings.filter((w) => w.includes('WMF'))).toEqual([expect.stringMatching(/too large to unpack/)]);
  });
});

describe('a ribbon menu near the bottom of a small window', () => {
  it('stays on the screen', () => {
    document.body.innerHTML = '<div class="ribbon"><div class="rb-fly"><button class="rb-fly-btn">Paste</button><div class="rb-fly-menu" hidden><button>One</button></div></div></div>';
    const fly = document.querySelector<HTMLElement>('.rb-fly')!, menu = document.querySelector<HTMLElement>('.rb-fly-menu')!;
    vi.spyOn(fly, 'getBoundingClientRect').mockReturnValue({ left: 10, right: 60, top: innerHeight - 60, bottom: innerHeight - 30 } as DOMRect);
    Object.defineProperty(menu, 'offsetHeight', { value: 200 });
    installRibbonFlyouts();
    document.querySelector<HTMLElement>('.rb-fly-btn')!.click();
    expect(menu.hidden).toBe(false);
    expect(parseFloat(menu.style.top)).toBe(innerHeight - 204);
    closeRibbonFlyout();
  });
});

describe('text too long to keep whole in Convert Ink with AI', () => {
  it('is cut between characters', () => {
    const marks = ink.inkMarks([{ id: 1, pts: [{ x: 0, y: 0 }, { x: 9, y: 9 }], width: 1 }]);
    const items = ink.readInkAnswer(JSON.stringify({ items: [{ type: 'text', marks: [1], text: 'a'.repeat(1999) + '😀 and more', sure: true }] }), marks)!;
    expect(JSON.stringify(items)).not.toMatch(/\\ud83d/);
    expect(JSON.stringify(items)).toContain('aaa');
  });
});

describe('Keep Text Only in an SI project', () => {
  it('pastes nowhere when another place is clicked while the clipboard is read', async () => {
    const put: string[] = [], pv = (name: string) => ({ pasteText: (t: string) => { put.push(`${name}: ${t}`); } });
    const mode = Object.create(SiMode.prototype) as Record<string, unknown> & { pasteTextOnly(): Promise<void>; clipboardCommand(cmd: string): Promise<void> };
    let typed: object | null = pv('preview'), project = { readOnly: false };
    Object.defineProperty(mode, 'previewTyped', { get: () => typed });
    Object.defineProperty(mode, 'project', { get: () => project });
    let meanwhile = () => {};
    Object.assign(mode, { host: { flash: () => {} }, plainTyped: () => null, boxLocked: () => false, clipboardText: async () => { meanwhile(); return 'δ 7.2'; } });
    await mode.pasteTextOnly();
    expect(put).toEqual(['preview: δ 7.2']);
    meanwhile = () => { typed = null; };
    await mode.pasteTextOnly();
    meanwhile = () => { project = { readOnly: false }; };
    typed = pv('preview');
    await mode.pasteTextOnly();
    // (a plain field clicked, the page's box typed in before left as it was)
    meanwhile = () => { Object.assign(mode, { plainTyped: () => document.createElement('input') }); };
    await mode.pasteTextOnly();
    expect(put).toHaveLength(1);
    // (and Paste on the ribbon, which keeps the formatting)
    Object.assign(mode, { plainTyped: () => null, clipboardRich: async () => { typed = null; return { plain: 'δ 7.2' }; } });
    await mode.clipboardCommand('paste');
    expect(put).toHaveLength(1);
  });
});
