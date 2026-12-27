// @vitest-environment jsdom
//
// Windows that finish after another drawing came to the front, values typed in the ribbon or the
// Side Panel just before a press elsewhere, damaged parts of Office files, and a few checks of
// Document mode (batch 1613 and the low ones beside it).
import './doc-mode-harness';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { docMode } from './doc-mode-harness';
import { leaveTypedBox } from '../src/editor/field-keys';
import { SlideTextRibbon } from '../src/ui/slide-text-ribbon';
import { AnimationUI } from '../src/ui/animation-ui';
import { SheetView, type SheetViewHost } from '../src/ui/sheet-view';
import { buildSelectGalleries } from '../src/ui/select-gallery';
import { SiMode } from '../src/ui/si-mode';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { keyOfLink, slideOfLink } from '../src/links';
import { Workbook } from '../src/sheet/workbook';
import { printedRange } from '../src/sheet/print-range';
import { checkDocument } from '../src/accessibility';
import { DocFile } from '../src/document/doc-file';
import { newDocument, type DocText } from '../src/document/document';
import { readXlsx, writeXlsx, type XlsxPictures } from '../src/io/xlsx';
import { readDocx, writeDocx } from '../src/io/docx';

type Fields = { name: string; value?: string; options?: { value: string; label: string }[] }[];
let asked: { title: string; fields: Fields; answer: (v: Record<string, string> | null) => void } | null = null;
vi.mock('../src/ui/ask', async (load) => ({
  ...(await load<object>()),
  ask: vi.fn((title: string, fields: Fields) => new Promise((answer) => { asked = { title, fields, answer: answer as never }; })),
}));
const { ask } = await import('../src/ui/ask');

afterEach(() => { asked = null; vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const main = readFileSync(join(__dirname, '../src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** A piece of the app's start file (which can't be loaded in a test), run with stand-ins for what it uses. */
function fromMain<T>(first: string, last: string, result: string, deps: Record<string, unknown>, wrap = (c: string) => c): T {
  const i = main.indexOf(first), j = main.indexOf(last, i);
  expect(i >= 0 && j > i, first).toBe(true);
  const js = ts.transpileModule(wrap(main.slice(i, j + last.length)), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${result};`)(...Object.values(deps)) as T;
}
const tick = () => new Promise((r) => setTimeout(r, 0));
/** The app's own check of whether the drawing a command started on still shows. */
function drawing() {
  const at = { contentsKey: {} }, says: string[] = [];
  const flash = (m: string) => { says.push(m); };
  const sameDrawing = fromMain<(what?: string, done?: string) => { left(): boolean }>('function sameDrawing(', '\n}\n', 'sameDrawing', { doc: at, flash });
  return { at, says, flash, sameDrawing, leave: () => { at.contentsKey = {}; } };
}
/** Answers the window that is open with what its fields hold. */
const ok = async (over: Record<string, string> = {}) => {
  asked!.answer({ ...Object.fromEntries(asked!.fields.map((f) => [f.name, f.value ?? ''])), ...over });
  await tick();
};

describe('a keyframe window answered when another drawing shows', () => {
  const run = async (name: 'title' | 'zone' | 'background' | 'showOptions', go: boolean) => {
    const d = drawing(), set = vi.fn();
    const deck = { master: { accent: '#112233', accent2: '#445566', background: '#ffffff' }, setCanvas: set };
    const from = `  ${name}: async (`, alt = `  async ${name}(`;
    const first = main.includes(from) ? from : alt;
    const cmds = fromMain<Record<string, () => Promise<void>>>(first, '\n  },\n', 'cmds', {
      ask, ...d, sameDrawing: d.sameDrawing, canvasNow: () => ({ d: deck, i: 0, c: { keys: [{ id: 1 }], look: {}, show: {} } }),
      setKeyframes: set, setCanvasLook: set, mix: () => '#aabbcc', TEXTURES: [], PARALLAX_MAX: 0.8, flash: d.flash, finishTyping: () => {},
    }, (c) => `const cmds = {\n${c}};`);
    void cmds[name]();
    await tick();
    if (go) d.leave();
    try { await ok({ title: 'Step', on: 'true', tint: '#00ff00', dim: 'true', route: '2', c1: '#111111', c2: '#222222', c3: '#333333' }); } catch { /* */ }
    return { set, says: d.says };
  };
  it.each(['title', 'zone', 'background', 'showOptions'] as const)('%s: says so and changes nothing', async (name) => {
    const { set, says } = await run(name, true);
    expect(set).not.toHaveBeenCalled();
    expect(says).toEqual([expect.stringMatching(/another drawing is showing now/)]);
  });
  it.each(['title', 'zone'] as const)('%s: is set where the same drawing still shows', async (name) => {
    const { set, says } = await run(name, false);
    expect(set).toHaveBeenCalledOnce();
    expect(says).toEqual([]);
  });
});

describe('a drawing window answered when another drawing shows', () => {
  const WHY = { rotate: '', scale: '' };
  const run = async (name: string, deps: (did: () => void) => Record<string, unknown>, args: unknown[], answer: Record<string, string>, go: boolean) => {
    const d = drawing(), did = vi.fn();
    const fn = fromMain<(...a: unknown[]) => Promise<void>>(`async function ${name}(`, '\n}\n', name, { ask, WHY, sameDrawing: d.sameDrawing, sameSelection: () => ({ changed: () => false }), flash: d.flash, finishTyping: () => {}, ...deps(did) });
    void fn(...args);
    await tick();
    if (go) d.leave();
    await ok(answer);
    return { did, says: d.says };
  };
  const doc = { edit: undefined as unknown, page: null, bounds: () => null, atoms: new Map(), style: { bondLength: 14.4 }, shapes: new Map([[1, { torsion: { insets: 'all', names: 'textbook' } }]]) };
  const editor = (did: () => void) => ({ hasSelection: () => true, selectionBondLength: () => 0, scaleSelection: did, rotateSelection: did, rotateBy: did, sel: { atoms: new Set() }, wholeDrawingFragments: () => [1, 2], numberConflicts: () => [], toggleChainEnds: () => { did(); return 'changed'; }, turnSelection: did, putNewmanProjection: did, putTorsionChart: did });
  const all = (did: () => void) => ({ editor: new Proxy(editor(did) as Record<string, unknown>, { get: (t, k: string) => t[k] ?? did }), lastTurn: {}, scaleFactor: () => 2, newmanPrefs: { look: {} }, deckNow: () => null, lastTableStyle: '', SLIDE_TABLE_STYLES: [], insertTableOf: did, doc: { ...doc, edit: did },
    schemePrefs: {}, fullLook: () => ({ bold: true }), numbering: { style: 'numbers', prefix: '', suffix: '' }, startText: () => '1', parseIdStart: () => 1, askedConflicts: async () => new Set(),
    selectedOrbitals: () => [1], readOrbital: () => ({ spec: { kind: 'p', look: 'plain', angle: 0, size: 14.4, flip: false } }), orbitalAtom: () => undefined, isPiPart: () => false, lobeStyle: () => undefined, orbitalFields: () => [{ name: 'size', value: '1' }], PHASE_COLOURS: ['#0000ff', '#ff0000'], boxHex: () => undefined, orbitalSize: () => 2, readAngle: () => 0, orbitalChoice: {}, restyleOrbitals: did,
    askWholeDrawing: true, storeSettings: () => {}, PAPER: [], SIDES: [], SIDE_NAMES: {}, pageSizeFields: () => [], inchesText: String, followTypedSize: null });
  const cases: [string, unknown[], Record<string, string>][] = [
    ['rotateDialog', [], { angle: '30', dir: 'cw' }],
    ['scaleDialog', [], { pct: '200' }],
    ['newmanLookOnly', [1, { kind: 'newman', turn: 0, look: {} }], { turn: '30' }],
    ['editTorsion', [1], {}],
    ['numberCompounds', [], { start: '1', style: 'numbers', same: 'false' }],
    ['editOrbital', [], { size: '2' }],
    ['toggleTerminalMethyls', [], {}],
    ['pageSetup', [], { paper: 'none' }],
    ['insertTable', [], { rows: '2', cols: '2' }],
  ];
  it.each(cases)('%s: says so and changes nothing', async (name, args, answer) => {
    const { did, says } = await run(name, all, args, answer, true);
    expect(did).not.toHaveBeenCalled();
    expect(says).toEqual([expect.stringMatching(/another drawing is showing now/)]);
  });
  it.each(cases.slice(0, 7))('%s: goes through where the same drawing still shows', async (name, args, answer) => {
    const { did, says } = await run(name, all, args, answer, false);
    expect(did).toHaveBeenCalled();
    expect(says.filter((x) => /another drawing/.test(x))).toEqual([]);
  });
});

describe('Character Spacing and Columns ▸ More, answered when another drawing shows', () => {
  const ribbon = () => {
    const root = document.createElement('div');
    root.innerHTML = '<input data-tx="font"><input data-tx="size"><input type="color" data-tx="colour"><select data-tx="line"><option value="1">1</option></select>'
      + '<select data-tx="spacing"><option value="0">0</option><option value="more">More</option></select><select data-tx="dir"><option value="horz">h</option></select>'
      + '<select data-tx="cols"><option value="1">1</option><option value="more">More</option></select><select data-tx="fit"><option value="grow">g</option></select>';
    document.body.append(root);
    const d = drawing(), did = vi.fn(() => true);
    new SlideTextRibbon(root, { format: did, look: () => ({ style: {}, align: 'left', line: 1, defaultSize: 18 }) as never, refocus: () => {}, nothing: () => {}, say: d.flash, box: did, boxLook: () => ({ cols: 1 }) as never, sameDrawing: d.sameDrawing });
    return { ...d, did, more: async (k: string) => { const s = root.querySelector<HTMLSelectElement>(`[data-tx="${k}"]`)!; s.value = 'more'; s.dispatchEvent(new Event('change')); await tick(); did.mockClear(); } };
  };
  it.each([['spacing', { pt: '2', spacing: '2', by: '2' }], ['cols', { n: '3', cols: '3', gap: '10' }]])('%s: says so and changes nothing', async (k, answer) => {
    const r = ribbon();
    await r.more(k);
    expect(asked).not.toBeNull();
    r.leave();
    await ok(answer);
    expect(r.did).not.toHaveBeenCalled();
    expect(r.says).toEqual([expect.stringMatching(/another drawing is showing now/)]);
  });
});

describe('a value typed in a box just before a press elsewhere', () => {
  /** A box that, as in a browser, sends "change" when it loses the keyboard with something typed in it. */
  const typedBox = (into: HTMLElement, onChange: (v: string) => void, set: Record<string, string> = {}) => {
    const box = document.createElement('input');
    Object.assign(box.dataset, set);
    box.addEventListener('blur', () => box.dispatchEvent(new Event('change')));
    box.addEventListener('change', () => onChange(box.value));
    into.append(box);
    box.focus();
    box.value = '44';
    return box;
  };

  it('a font size goes to the text it was typed for, before the press on the drawing closes that text', () => {
    const host = document.createElement('div'), order: string[] = [];
    document.body.append(host);
    fromMain('host.addEventListener(\'pointerdown\', () => { if (!host.contains', '\n', '0', { host, leaveTypedBox, document });
    host.addEventListener('pointerdown', () => order.push('press'));
    typedBox(document.body, (v) => order.push(`size ${v}`));
    host.dispatchEvent(new Event('pointerdown'));
    expect(order).toEqual(['size 44', 'press']);
    // (a box in the drawing itself, such as the text being typed, is left to the press)
    order.length = 0;
    typedBox(host, (v) => order.push(`size ${v}`));
    host.dispatchEvent(new Event('pointerdown'));
    expect(order).toEqual(['press']);
  });

  it('a chart setting goes to its chart when a cell is pressed', () => {
    vi.stubGlobal('Path2D', class {});
    const root = document.createElement('div');
    document.body.append(root);
    const view = new SheetView(root, new Proxy({} as Partial<SheetViewHost>, { get: () => () => false }) as SheetViewHost);
    const wb = new Workbook(['Runs']);
    const chart = { id: 7, kind: 'column', at: { col: 8, row: 20, dx: 0, dy: 0 }, w: 200, h: 100, x: {}, y: {}, legend: 'none', series: [] };
    wb.sheet.charts.push(chart as never);
    view.show(wb);
    (view as unknown as { pickChart(id: number | null): void }).pickChart(chart.id);
    const got: unknown[] = [];
    typedBox(document.body, () => got.push((view as unknown as { chartSel: number | null }).chartSel));
    const e = new Event('pointerdown', { bubbles: true, cancelable: true });
    Object.assign(e, { button: 0, clientX: 60, clientY: 40, pointerId: 1, pointerType: 'mouse' });
    const scroller = root.querySelector<HTMLElement>('.sh-scroll')!;
    Object.defineProperties(scroller, { clientWidth: { value: 600 }, clientHeight: { value: 400 } });
    scroller.setPointerCapture = () => {};
    scroller.dispatchEvent(e);
    expect((view as unknown as { chartSel: number | null }).chartSel).toBeNull();
    expect(got[0]).toBe(chart.id);
  });

  it('a table’s column width goes to that table when a figure is clicked', () => {
    const ribbon = document.createElement('div');
    ribbon.innerHTML = '<button data-si-tab="table"></button><button data-si-tab="tabledesign"></button>';
    document.body.append(ribbon);
    const table = { id: 't' }, got: unknown[] = [];
    const mode = Object.assign(Object.create(SiMode.prototype) as object, { ribbon, activeTable: table as unknown, tableUI: { painting: false } });
    typedBox(ribbon, () => got.push(mode.activeTable), { siField: 'col-width' });
    try { (mode as unknown as { tableChosen(t: unknown): void }).tableChosen(null); } catch { /* (the rest of the tab isn't here) */ }
    expect(got[0]).toBe(table);
    expect(mode.activeTable).toBeNull();
  });

  it('a figure’s Custom width goes to that figure when another one is clicked', () => {
    const ribbon = document.createElement('div');
    ribbon.innerHTML = '<button data-si-tab="figure"></button>';
    document.body.append(ribbon);
    const first = { id: 'a' }, second = { id: 'b' }, got: unknown[] = [];
    const mode = Object.assign(Object.create(SiMode.prototype) as object, { ribbon, activeFigure: first as unknown, placedStructure: null, preview: null });
    typedBox(ribbon, () => got.push(mode.activeFigure), { siField: 'fig-width' });
    const chosen = (SiMode.prototype as unknown as { figureChosen(f: unknown): void }).figureChosen;
    try { chosen.call(mode, second); } catch { /* (the rest of the tab isn't here) */ }
    expect(got[0]).toBe(first);
    expect(mode.activeFigure).toBe(second);
  });
});

describe('the animation picked in the Animation Pane', () => {
  it('is let go when another presentation shows, and is picked still on the way back', () => {
    const page = new DOMParser().parseFromString(readFileSync(join(__dirname, '..', 'index.html'), 'utf8'), 'text/html');
    page.querySelectorAll('script').forEach((s) => s.remove());
    document.body.replaceChildren(...[...page.body.childNodes].map((n) => document.importNode(n, true)));
    const one = Deck.blank(new Doc()), two = Deck.blank(new Doc());
    let deck = one;
    const noop = () => undefined;
    const ui = new AnimationUI(document.querySelector('#ribbon')!, document.querySelector('#anim-section')!, {
      deck: () => deck, doc: () => new Doc(), selection: () => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() }), select: noop, finishTyping: noop, flash: noop, repaint: noop, host: () => document.body, view: () => ({}) as never,
    } as never) as unknown as { picked: number | null };
    ui.picked = 0;
    expect(ui.picked).toBe(0);
    deck = two;
    expect(ui.picked).toBeNull();
    deck = one;
    expect(ui.picked).toBe(0);
  });
});

describe('Action Settings on a shape that links to a deleted slide', () => {
  it('shows it as deleted, and leaves the link as it is', async () => {
    const d = drawing(), shape = { id: 1, link: '#slide=99' };
    const update = vi.fn();
    const run = fromMain<() => Promise<void>>('async function actionSettings(', '\n}\n', 'actionSettings', {
      ask, flash: d.flash, sameDrawing: d.sameDrawing, deckNow: () => ({ index: 0, slides: [{ id: 1 }] }), slideTitle: () => '', firstSlideNumber: () => 1, takesAction: () => true,
      SHOW_JUMPS: { '#next': 'Next Slide' }, SHOW_TOOLS: {}, keyOfLink, slideOfLink, retypedLink: (x: string) => x,
      editor: { sel: { shapes: new Set([1]) }, changed: () => {} }, doc: { shapes: new Map([[1, shape]]), edit: (_l: string, fn: () => void) => fn(), updateShape: update },
    });
    void run();
    await tick();
    const place = asked!.fields.find((f) => f.name === 'place')!;
    expect(place.options!.find((o) => o.value === place.value)?.label).toBe('A deleted slide');
    await ok();
    expect(update).toHaveBeenCalledWith(1, { link: '#slide=99' });
  });
});

describe('Format Picture on several pictures', () => {
  it('says when the size of one could not be read', async () => {
    const at = main.indexOf('  applyPictureFormat(doc, pics, got, own);'), end = main.indexOf('  // (changed():', at);
    const says: string[] = [];
    const js = ts.transpileModule(main.slice(at, end), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const run = (got: object, own: unknown[]) => new Function('applyPictureFormat', 'doc', 'pics', 'got', 'own', 'flash', js)(() => {}, {}, own.map(() => ({})), got, own, (m: string) => says.push(m));
    run({ reset: true }, [undefined, { w: 1, h: 1 }, { w: 0, h: 0 }]);
    expect(says).toEqual([expect.stringMatching(/^One picture could not be read/)]);
    run({ reset: true }, [undefined, { w: 1, h: 1 }]);
    run({}, [undefined, undefined]);
    expect(says).toHaveLength(1);
  });
});

describe('Check Accessibility and a page number the only page doesn’t show', () => {
  const contrast = (t: DocText) => checkDocument(t, '#000000', new DocFile(t).layout().pages).filter((i) => i.rule === 'contrast' && i.place.kind === 'doc-hf');
  const doc = (onFirst: boolean, text = 'One page'): DocText => { const d = newDocument(); return { ...d, runs: [{ text, color: '#ffffff' }], hf: { ...d.hf, numbers: 'footer-center', onFirst } }; };
  it('leaves it out, and still finds one that shows', () => {
    expect(contrast(doc(false))).toEqual([]);
    expect(contrast(doc(true))).toHaveLength(1);
    // (on the second page it shows)
    const long = doc(false, 'A line\n'.repeat(120));
    expect(contrast({ ...long, paras: Array.from({ length: 121 }, () => ({})) })).toHaveLength(1);
  });
});

describe('Position and Wrap Text for a structure that stays in its line', () => {
  const PLACES = ['arrange-position', 'wrap-square', 'wrap-topBottom', 'wrap-behind', 'wrap-front'];
  it('are greyed with the reason in a table cell, and not in the text', async () => {
    const pic = { kind: 'picture', src: 'data:image/png;base64,iVBORw0KGgo=', w: 40, h: 30 };
    const { dm } = await docMode({ runs: [{ text: '\uFFFC', obj: 1 }, { text: '\uFFFC', obj: 2 }, { text: ' Body' }], objects: { 1: { kind: 'table', table: { cols: [100], rows: [[{ runs: [{ text: '\uFFFC', obj: 3 }] }]] } }, 2: pic, 3: pic } } as never);
    const picked = vi.spyOn(dm as unknown as { pickedObject(): number | null }, 'pickedObject');
    const can = () => PLACES.map((c) => dm.cannotRun(c) ?? null);
    picked.mockReturnValue(3);
    expect(can()).toEqual(PLACES.map(() => 'A structure or picture in a table cell stays in its line.'));
    expect(dm.cannotRun('wrap-inline') ?? null).toBeNull();
    // (the ribbon's Wrap Text list too)
    buildSelectGalleries();
    const refresh = async () => { (dm as unknown as { updateRibbon(): void }).updateRibbon(); await tick(); const b = document.querySelector<HTMLButtonElement>('#doc-wrap ~ .rb-fly-btn')!; return [b.disabled, b.title.startsWith('A structure or picture in a table cell'), b.title.endsWith('How text wraps around the selected structure, picture or text box')]; };
    expect(await refresh()).toEqual([true, true, true]);
    picked.mockReturnValue(2);
    expect(await refresh()).toEqual([false, false, true]);
    expect(can()).toEqual(PLACES.map(() => null));
  });
});

describe('a rotated shape on a sheet', () => {
  it('prints whole: its corners count, not the box it had before it was turned', () => {
    const wb = new Workbook(['Runs']), s = wb.sheet;
    const sizes = { colW: () => 50, rowH: () => 20 };
    s.objects.push({ id: 1, kind: 'shape', at: { col: 0, row: 10, dx: 0, dy: 0 }, w: 200, h: 20 } as never);
    const flat = printedRange(s, sizes as never)!;
    expect([flat.r2, flat.c2]).toEqual([10, 3]);
    // upright, it is 20 wide and 200 high about the same middle: from 110 to 310 down
    (s.objects[0] as { rot?: number }).rot = 90;
    const up = printedRange(s, sizes as never)!;
    expect([up.r2, up.c2]).toEqual([15, 2]);
  });
});

describe('damaged parts of Office files', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const deps = { async picture() { return { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', w: 8, h: 4 }; }, async svgToPng() { return PNG; } } as never;

  it('a workbook whose text is damaged is refused in plain words', async () => {
    const wb = new Workbook(['Runs']);
    wb.edit('type', () => wb.sheet.setInput(0, 0, 'hello'));
    const files = unzipSync(await writeXlsx(wb, {} as XlsxPictures));
    expect(files['xl/sharedStrings.xml']).toBeTruthy();
    files['xl/sharedStrings.xml'] = strToU8('<sst><si><t>hel');
    await expect(readXlsx(zipSync(files))).rejects.toThrow(/holds its text is damaged.*was not changed.*Open and Repair/);
  });

  it('a workbook with a text cell whose text is missing opens with a note', async () => {
    const wb = new Workbook(['Runs']);
    wb.edit('type', () => wb.sheet.setInput(0, 0, 'hello'));
    const files = unzipSync(await writeXlsx(wb, {} as XlsxPictures));
    const missing = (w: string[]) => w.filter((x) => /text of some cells is missing/.test(x)).length;
    expect(missing((await readXlsx(zipSync(files))).warnings)).toBe(0);
    files['xl/sharedStrings.xml'] = strToU8('<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"/>');
    expect(missing((await readXlsx(zipSync(files))).warnings)).toBe(1);
  });

  it('a damaged custom XML part or its properties are not written back, with a note', async () => {
    const plain = unzipSync(await writeDocx({ ...newDocument(), runs: [{ text: 'Body' }] }, deps));
    const open = async (item: string, props: string) => {
      const files: Record<string, Uint8Array> = { ...plain, 'customXml/item7.xml': strToU8(item), 'customXml/itemProps7.xml': strToU8(props),
        'customXml/_rels/item7.xml.rels': rels(rel('rId1', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXmlProps', 'itemProps7.xml')) };
      const { doc, warnings } = await readDocx(zipSync(files));
      const out = Object.values(unzipSync(await writeDocx(doc, deps))).map((b) => strFromU8(b, true)).join('');
      return [out.includes('kept-data'), out.includes('<broken'), warnings.filter((w) => /only keeps for other programs/.test(w)).length];
    };
    const good = '<ds:datastoreItem ds:itemID="{1}" xmlns:ds="http://schemas.openxmlformats.org/officeDocument/2006/customXml"/>';
    expect(await open('<a>kept-data</a>', good)).toEqual([true, false, 0]);
    expect(await open('<a>kept-data</a>', '<ds:datastoreItem><broken')).toEqual([true, false, 1]);
    expect(await open('<a>kept-data<broken', good)).toEqual([false, false, 1]);
    // (properties whose DOCTYPE never closes can't be read either)
    expect(await open('<a>kept-data</a>', '<!DOCTYPE d [<!ENTITY e "x"> <broken')).toEqual([true, false, 1]);
  });

  const GLOSSARY = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/glossaryDocument';
  const STYLES = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles';
  const rel = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`;
  const rels = (inner: string) => strToU8(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inner}</Relationships>`);
  const word = async (styles: string, says = '') => {
    const files = unzipSync(await writeDocx({ ...newDocument(), runs: [{ text: 'Body' }] }, deps));
    const at = 'word/_rels/document.xml.rels';
    files[at] = strToU8(strFromU8(files[at]).replace('</Relationships>', `${rel('rIdG', GLOSSARY, 'glossary/document.xml')}</Relationships>`));
    files['word/glossary/document.xml'] = strToU8(`<w:glossaryDocument xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"${says}/>`);
    files['word/glossary/_rels/document.xml.rels'] = rels(rel('rId3', STYLES, 'styles.xml'));
    files['word/glossary/styles.xml'] = strToU8(styles);
    const { doc, warnings } = await readDocx(zipSync(files));
    return { out: unzipSync(await writeDocx(doc, deps)), said: warnings.filter((w) => /only keeps for other programs/.test(w)).length };
  };

  it('a damaged part of Word’s building blocks is left out, with a note, and not written back', async () => {
    const whole = await word('<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>');
    expect([!!whole.out['word/glossary/styles.xml'], whole.said]).toEqual([true, 0]);
    const hurt = await word('<w:styles><unclosed>');
    expect([!!hurt.out['word/glossary/document.xml'], !!hurt.out['word/glossary/styles.xml'], hurt.said]).toEqual([true, false, 1]);
    expect(strFromU8(hurt.out['word/glossary/_rels/document.xml.rels'] ?? new Uint8Array())).not.toContain('styles.xml');
    // (where the part it hangs from names it, neither is any use without the other)
    const named = await word('<w:styles><unclosed>', ' w:x="rId3"');
    expect([!!named.out['word/glossary/document.xml'], named.said]).toEqual([false, 1]);
  });
});
