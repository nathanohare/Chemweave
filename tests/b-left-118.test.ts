// @vitest-environment jsdom
//
// Small faults left over in SI Projects, references, PubMed IDs, Mass Fragmentation, printing and
// ribbon menus. Everything read is made here; no chemistry values are checked.
import { guessSpectrum } from '../src/ui/si-mode';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as fragments from '../src/chem/fragments';
import { cslFromRef, refFromCsl, withPeople } from '../src/document/live-cites';
import { nameParts, surname } from '../src/document/references';
import { Editor } from '../src/editor/editor';
import { parsePmids } from '../src/library/online';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { IDS_KEY } from '../src/si/ids';
import type { Json } from '../src/si/project';
import { findId, typeFromText } from '../src/si/si-import-spectra';
import { twoD } from '../src/si/spectrum-2d';
import { mergeTables } from '../src/si/table-merge';
import { deleteColumn, insertColumn, squareUp, tableIds } from '../src/si/tables';
import { AnalysisBox } from '../src/ui/canvas-ribbon-boxes';
import { FloatBox } from '../src/ui/float-box';
import { RibbonLive, type RibbonLiveHooks } from '../src/ui/ribbon-live';
import { watchFloatingWindows } from '../src/ui/window-drop';
import { browserParts, failing } from './c-si-helpers';
import './doc-mode-harness';
import { openProject } from './review-batch06-helpers';

beforeAll(browserParts);
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });
const src = (f: string): string => readFileSync(join(__dirname, '../src', f), 'utf8').replace(/\r\n/g, '\n');

describe('Mass Fragmentation along a line right through an atom', () => {
  it('breaks the bonds its preview showed', () => {
    // (the second structure cuts the drawn line short, which moves an atom on the line to its other side by a rounding)
    const p = { x: -4.259915175801325, y: 3.0739041036176786 }, q = { x: 202.09950004529674, y: 8.25408568351122 }, at = { x: 9.271315625749729, y: 3.4135747335057425 };
    const doc = new Doc();
    doc.edit('Draw', () => {
      const m = doc.addAtom(at.x, at.y).id;
      doc.addBond(m, doc.addAtom(at.x + 5, at.y - 12).id); doc.addBond(m, doc.addAtom(at.x + 5, at.y + 12).id);
      doc.addBond(doc.addAtom(120, -20).id, doc.addAtom(120, 20).id);
    });
    const host = document.createElement('div'), [scene, overlay] = [document.createElement('canvas'), document.createElement('canvas')];
    host.append(scene, overlay); document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host), got: number[][] = [];
    ed.paused = true;
    ed.onFragment = (_p, _q, ids) => { const one = doc.fragmentOf(doc.bonds.get(ids[0])?.a1 ?? -1); got.push(ids.filter((id) => one.has(doc.bonds.get(id)!.a1))); };
    (ed as unknown as { finishDraw(d: unknown, p: unknown): void; tool: unknown }).tool = { kind: 'fragment' };
    (ed as unknown as { finishDraw(d: unknown, p: unknown): void }).finishDraw({ kind: 'draw', start: p, last: q, hit: null, moved: true }, q);
    expect(fragments.brokenBonds(doc, p, q)).toHaveLength(1);
    expect(got).toEqual([fragments.brokenBonds(doc, p, q)]);
  });
});

describe('Delete after a click on a blank part of a floating window', () => {
  it('leaves what is selected in the drawing', () => {
    const doc = new Doc(), host = document.createElement('div'), [scene, overlay] = [document.createElement('canvas'), document.createElement('canvas')];
    host.append(scene, overlay); document.body.append(host);
    const ed = new Editor(doc, new Renderer(scene, overlay), host), off = watchFloatingWindows();
    doc.edit('Draw', () => { doc.addAtom(0, 0); });
    const box = new FloatBox('Lab Calculator', () => {}), blank = document.createElement('p');
    box.body.append(blank); box.show();
    const del = () => { ed.selectAll(); document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true, cancelable: true })); return doc.atoms.size; };
    blank.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(del()).toBe(1);
    host.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(del()).toBe(0);
    box.close(); off(); ed.paused = true;
  });
});

describe('Print Current Slide', () => {
  it('is the slide shown when Print was chosen, though another is chosen while its pictures load', async () => {
    const main = src('main.ts'), at = main.indexOf('async function printNow(');
    const deck = { slides: [{ n: 1 }, { n: 2 }], index: 0, size: { w: 10, h: 10 }, settings: {}, master: {} }, tab = { name: 'Presentation 1', mode: 'slides', deck }, opened: { slides: { current: number } }[] = [];
    const deps: Record<string, unknown> = {
      ws: { active: tab }, focusTab: () => tab, sheetActive: () => false, tabPictures: () => [], fxPicturesReady: async () => { deck.index = 1; }, zoomPicturesReady: async () => true, drawnLabelsReady: async () => true,
      openPrintScreen: (s: { slides: { current: number } }) => { opened.push(s); }, handoutSetup: () => ({ perPage: 6 }), pickedSlides: () => [], docActive: () => false,
    };
    const scope = new Proxy(deps, { has: (_t, k) => typeof k === 'string' && !(k in globalThis) && k !== 'undefined', get: (t, k) => (typeof k === 'symbol' ? undefined : k in t ? t[k] : () => undefined) });
    const part = (from: number): string => main.slice(from, main.indexOf('\n}\n', from) + 3);
    const js = ts.transpileModule(part(at) + part(main.indexOf('function printSource(')), { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None, alwaysStrict: false } }).outputText.replace(/^"use strict";/, '');
    // (what printSource asks of the modes: none is open but the presentation)
    Object.assign(deps, { docFile: null, docMode: null, sheetMode: null });
    await (new Function('scope', `with (scope) { ${js}; return printNow; }`)(scope) as () => Promise<void>)();
    expect(opened.map((s) => s.slides.current)).toEqual([0]);
  });
});

describe('ribbon menus in a short window', () => {
  it('the Analysis box and the Commands list stay above its bottom edge', () => {
    const low = { left: 10, right: 60, top: innerHeight - 60, bottom: innerHeight - 30 } as DOMRect;
    const box = new AnalysisBox(document.createElement('div'));
    document.body.append(box.el);
    vi.spyOn(box.button, 'getBoundingClientRect').mockReturnValue(low);
    vi.spyOn(box.el, 'getBoundingClientRect').mockReturnValue(low);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(160);
    box.open();
    const pop = document.querySelector<HTMLElement>('.cr-analysis-pop')!;
    expect(parseFloat(pop.style.top) + 160).toBeLessThanOrEqual(innerHeight);
    const live = new RibbonLive({ ribbons: () => [], get: () => ({}), set: () => {}, customize: () => {}, saveText: async () => {}, openText: async () => null, flash: () => {}, menus: () => [] } as unknown as RibbonLiveHooks) as unknown as { editing: unknown; bar: HTMLElement; togglePalette(): void };
    const bar = document.createElement('div'), ribbon = document.createElement('div');
    document.body.append(ribbon, bar);
    vi.spyOn(bar, 'getBoundingClientRect').mockReturnValue(low);
    live.bar = bar; live.editing = { key: 'x', el: ribbon, groups: new Map(), tabs: new Map() };
    live.togglePalette();
    const list = document.querySelector<HTMLElement>('.rb-live-palette')!;
    expect(parseFloat(list.style.top) + parseFloat(list.style.maxHeight)).toBeLessThanOrEqual(innerHeight);
    live.togglePalette();
  });
  it('keep a height limit of their own', () => {
    const css = src('app.css'), rule = (s: string): string => { const i = css.indexOf(`\n${s} {`); return css.slice(i, css.indexOf('}', i)); };
    for (const s of ['.cell-styles-menu', '.rb-gal-menu']) expect(rule(s)).toContain('max-height');
    // (a rule of the same weight further down would win over them)
    expect(rule('.rb-fly-menu')).not.toContain('max-height');
    expect(rule(':where(.rb-fly-menu)')).toContain('max-height: calc(100vh - 8px)');
  });
});

type Table = Json & { rows: { text: string }[][] };
const table = (rows: string[][]): Table => { const t = { header_rows: 0, rows: rows.map((r) => r.map((text) => ({ text }))), columns: rows[0].map(() => 'center') } as unknown as Table; squareUp(t); tableIds(t); return t; };

describe('a table with no headings that another program gave another column', () => {
  it('is said to have other columns than before', () => {
    const base = table([['Toluene', '81', 'a'], ['Benzene', '74', 'b'], ['Anisole', '92', 'c']]);
    for (const change of [insertColumn, deleteColumn]) {
      const mine = structuredClone(base), theirs = structuredClone(base);
      mine.rows[1][1].text = '75'; change(theirs, 0); theirs.rows[0][1].text = '85'; delete theirs[IDS_KEY]; squareUp(theirs);
      const got = mergeTables(base, mine, theirs);
      expect([got.isBoth, got.below]).toEqual([true, ['count']]);
    }
  });
});

describe('Import SI', () => {
  it('takes a 1-D NOESY with its decoupled nucleus in other brackets, or first, for a 1-D spectrum', () => {
    for (const s of ['1D 19F[1H] NOESY', '1D 19F(1H) NOESY', '1D {1H}19F NOESY', '1D {1H} 19F NOESY']) expect([s, twoD(s), typeFromText(s), guessSpectrum(`${s}.pdf`)]).toEqual([s, false, '19F', '19F']);
    for (const s of ['2D 19F NOESY', '11D {1H}19F NOESY', '{1H}19F NOESY']) expect([s, twoD(s)]).toEqual([s, true]);
  });
  it('finds a compound’s number before “K salt”, and still no temperature', () => {
    expect(findId('1H NMR of 18 K salt', ['2', '18'])).toBe('18');
    for (const s of ['18 K Salt, 1H NMR', '1H NMR of 18 K⁺ salt']) expect(findId(s, ['2', '18'])).toBe('18');
    for (const s of ['1H NMR, 298 K, 2', '1H NMR at 298 K salt 2', '400 MHz, 298 K complex 2', '1H NMR at 298.15 K complex 2', '1H NMR, 298.15 K salt 2']) expect(findId(s, ['2', '15', '298'])).toBe('2');
    expect(findId('Figure 2. 18 K salt, 1H NMR', ['18'])).toBe('18');
  });
});

describe('X-ray structures under the compounds of a page that stays in the Trash', () => {
  it('are in the section list', async () => {
    for (const all of [false, true]) {
      const { p } = await openProject(), page = p.schemes.find((k) => k.children.length)!, x = await p.addSection('xray', 'X-ray');
      x.data.compound = page.children[0].id;
      await p.saveSection(x);
      await p.setXrayUnderCompound(x.id, true);
      expect(p.top).not.toContain(x);
      const at = p.section(page.sectionId), real = p.folder.move.bind(p.folder), stuck = all ? at.folder : page.folder;
      const open = vi.spyOn(p.folder, 'move').mockImplementation((from, to) => (from.startsWith('trash/') && to === stuck ? Promise.reject(new Error('It is open.')) : real(from, to)));
      const full = failing(p, all ? 'project.json' : `${at.folder}/section.json`);
      const message = await (all ? p.deleteSection(at.id) : p.deleteScheme(page.id)).then(() => '', (e: Error) => e.message);
      full(); open.mockRestore();
      expect(message).toContain('still in the Trash');
      expect([all, p.top.includes(x)]).toEqual([all, true]);
    }
  });
});

describe('PubMed IDs in a list marked PMIDs', () => {
  it('has a short one with a note after a space or “and”, or on the next line of the list', () => {
    // no source needed: numbers made up for the test
    for (const s of ['PMIDs: 31234567 300: a review', 'PMIDs: 31234567 and 300: a review', 'PMIDs: 31234567,\n300: a review']) expect([s, parsePmids(s)]).toEqual([s, ['31234567', '300']]);
    for (const s of ['PMIDs: 31234567 300: Doe J, Roe K. Title.', 'PMIDs: 31234567 2019: a review', 'PMIDs: 31234567 2019.', 'PMIDs: 31234567 2: a review', 'PMIDs: 31234567\n300: a review', 'PMIDs: 31234567,\n2019: a review', 'PMIDs: 31234567 300: Doe et al. 2019', 'PMIDs: 31234567 141: 123', 'PMIDs: 31234567 101.', 'PMIDs: 31234567,\n150 patients took part', 'PMIDs: 31234567,\n300: Doe J, Roe K. Title.', 'PMIDs: 31234567,\n100-52-7 benzaldehyde']) expect([s, parsePmids(s)]).toEqual([s, ['31234567']]);
    expect(parsePmids('PMIDs: 31234567,\n300: a review,\n301: another')).toEqual(['31234567', '300', '301']);
  });
});

describe('a live citation whose authors end in et al.', () => {
  it('keeps that when an author is changed', () => {
    const item: Json = { id: '1', type: 'article-journal', title: 'T', author: [{ family: 'Roe', given: 'J.' }, { literal: 'Example Group, Inc.' }, { literal: 'et al.' }] };
    const r = { ...refFromCsl(item, 'a'), live: { app: 'zotero' as const, id: '1', item } } as ReturnType<typeof refFromCsl>;
    const people = withPeople(r, { ...r, authors: ['Roe, J.', 'Example Group, Inc.', 'et al.'] });
    expect((people.live!.item!.author as Json[]).map((a) => a.literal ?? a.family)).toEqual(['Roe', 'Example Group', 'et al.']);
    const added = (authors: string[]) => (cslFromRef({ ...r, authors }).author as Json[]).map((a) => a.literal ?? a.family);
    expect(added(['Roe, J.', 'Doe, J.', 'et al.'])).toEqual(['Roe', 'Doe', 'et al.']);
    expect(added(['Roe, J.', 'Doe, J.'])).toEqual(['Roe', 'Doe']);
    item.author = [{ family: 'Roe', given: 'J.' }, { family: 'al.', given: 'et' }];
    expect(added(['Doe, J.', 'et al.'])).toEqual(['Doe', 'al.']);
  });
});

describe('a person called Hospital', () => {
  it('is one with a suffix after a comma, or a no-break space between initials', () => {
    for (const s of ['Hospital F, Jr', 'Hospital F., Jr.', 'Hospital F.\u00a0G.', 'Hospital F. G.']) expect([s, surname(s)]).toEqual([s, 'Hospital']);
    for (const s of ['Smith JA, Jr.', 'Smith JA, 3rd', 'SMITH JA, JR.']) expect(surname(s)).toMatch(/^smith$/i);
    expect([nameParts('Smith JA, Jr.'), nameParts('Smith, Jr.')]).toEqual([{ family: 'Smith', given: 'J. A.', suffix: 'Jr.', literal: false }, { family: 'Smith', given: 'Jr.', suffix: '', literal: false }]);
    for (const s of ['Hospital Clinic', 'Hospital Example, Inc.']) expect(surname(s)).toMatch(/^Hospital (?:Clinic|Example)/);
  });
});
