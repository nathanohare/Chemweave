// @vitest-environment jsdom
//
// Batch 984, after review: Cut with nothing to copy, Paste after a copy the browser refused, what Cut
// watches while it copies, a Document's figure cut only once the clipboard took it, recovered SI
// projects' stamps, Recover Unsaved Work's damaged and unreadable lists, fly-outs of palettes the app
// no longer has, Customize the Ribbon's + button, the Knowledge Base's search set, the engine down
// in the Analysis panel, option buttons not shown, Control-click on a Mac, and cuts by characters
// (each describe says which).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Doc } from '../src/model';
import { copyDrawingTold, forgetCopy, readWebClipboard } from '../src/io/clipboard';
// cut-guard is new in this batch: a static import would stop this whole file loading on the code
// before it, so it is imported by a name the build doesn't follow, and only its own tests fail there.
const guardAt = '../src/editor/cut-guard';
const guard = () => import(/* @vite-ignore */ guardAt) as Promise<typeof import('../src/editor/cut-guard')>;

const source = (file: string) => readFileSync(join(__dirname, '..', file), 'utf8').replace(/\r\n/g, '\n');

/** Two carbons and a bond: enough of a drawing to copy. */
function ethane(): { d: Doc; a: number; b: number; bond: number } {
  const d = new Doc();
  let a = 0, b = 0, bond = 0;
  d.edit('Draw', () => { a = d.addAtom(100, 100).id; b = d.addAtom(112.5, 92.8).id; bond = d.addBond(a, b).id; });
  return { d, a, b, bond };
}
const none = () => ({ atoms: new Set<number>(), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
const copied = { message: 'Copied.', onClipboard: true };

/** A browser whose clipboard takes the copy, or refuses it; its canvases draw nothing. */
function browser(takes: boolean, clipboardText = ''): void {
  const g = globalThis as unknown as { ClipboardItem?: unknown; Path2D?: unknown };
  g.ClipboardItem = class { static supports() { return false; } constructor(public items: Record<string, unknown>) {} };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    write: async () => { if (!takes) throw new Error('NotAllowedError'); },
    readText: async () => clipboardText,
    read: async () => [],
  } });
  const ctx: unknown = new Proxy({}, { get: (_, k) => (k === 'measureText' ? (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) : () => ctx), set: () => true });
  (HTMLCanvasElement.prototype as unknown as { getContext: unknown }).getContext = () => ctx;
  g.Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
}

describe('SI projects recovered ▸ the stamp kept with the copy', () => {
  it('is passed on as it is, null too, so the project is not stamped after it is read', () => {
    const main = source('src/main.ts');
    expect(main).not.toMatch(/stamp: (o\.src|si)\.stamp \?\? undefined/);
    expect(main).toContain('stamp: o.src.stamp, suggest:');
    expect(main).toContain('stamp: si.stamp, suggest:');
  });
});

describe('Cut ▸ nothing that can be copied', () => {
  afterEach(() => forgetCopy());

  it('is told apart from a copy the browser refused, and Cut says there is nothing to copy', async () => {
    browser(true);
    const { d } = ethane();
    // (only a ChemDraw picture that can't be shown here was selected: Cut takes it off what it copies, so nothing is left)
    const got = await (await guard()).copyForCut(d, none(), () => copyDrawingTold(d, none()));
    expect(got.kept).toBe('nothing');
    expect(got.message).toBe('There is nothing to copy.');
    const main = source('src/main.ts');
    expect(main).toContain("got.kept === 'nothing' ? got.message + kept");
  });
});

describe('Paste ▸ after a copy the browser would not take', () => {
  afterEach(() => forgetCopy());

  it('gives the drawing copied here, not the older text the clipboard still holds, until the window is left', async () => {
    browser(false, 'older text');
    const { d, a, b } = ethane();
    const got = await copyDrawingTold(d, { ...none(), atoms: new Set([a, b]) });
    expect(got.onClipboard).toBe(false);
    const pasted = await readWebClipboard();
    expect(pasted.kind).toBe('drawing');
    expect(pasted.kind === 'drawing' && pasted.doc.atoms.size).toBe(2);
    // (left for another program, where something else may have been copied: the clipboard again)
    window.dispatchEvent(new Event('blur'));
    expect((await readWebClipboard()).kind).not.toBe('drawing');
  });

  it('gives what the clipboard holds once a copy was taken', async () => {
    browser(true, 'older text');
    const { d, a } = ethane();
    expect((await copyDrawingTold(d, { ...none(), atoms: new Set([a]) })).onClipboard).toBe(true);
    expect((await readWebClipboard()).kind).not.toBe('drawing');
  });
});

describe('Cut ▸ what it watches while the copy is made', () => {
  it('the atoms of a bond picked on its own, which are copied with it', async () => {
    const { d, a, bond } = ethane();
    const got = await (await guard()).copyForCut(d, { ...none(), bonds: new Set([bond]) }, async () => { d.edit('Move', () => d.updateAtom(a, { x: 140 })); return copied; });
    expect(got.kept).toBe('changed');
  });

  it('what a frame picked holds (an energy diagram picked by its frame)', async () => {
    const { d, a } = ethane();
    let frame = 0;
    d.edit('Frame', () => { frame = d.addShape({ kind: 'rect', x1: 90, y1: 80, x2: 130, y2: 110, frame: { atoms: [a], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } }).id; });
    const got = await (await guard()).copyForCut(d, { ...none(), shapes: new Set([frame]) }, async () => { d.edit('Move', () => d.updateAtom(a, { x: 140 })); return copied; });
    expect(got.kept).toBe('changed');
  });

  it('a picture’s data is compared, not written out', async () => {
    const d = new Doc();
    const big = `data:image/png;base64,${'A'.repeat(200_000)}`;
    let id = 0;
    d.edit('Picture', () => { id = d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, src: big }).id; });
    const took = { ...none(), shapes: new Set([id]) };
    expect((await guard()).cutContents(d, took).text.length).toBeLessThan(2000);
    const changed = await (await guard()).copyForCut(d, took, async () => { d.edit('Picture', () => d.updateShape(id, { src: `${big.slice(0, -1)}B` })); return copied; });
    expect(changed.kept).toBe('changed');
    expect((await (await guard()).copyForCut(d, took, async () => copied)).kept).toBeNull();
  });
});

describe('Document ▸ a figure cut', () => {
  afterEach(() => { document.body.replaceChildren(); });
  const clipEvent = (kind: string) => {
    const e = new Event(kind, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { setData: () => {}, getData: () => '' } });
    return e;
  };
  const contents = { atoms: [{ id: 1, x: 0, y: 0, el: 'C' }], bonds: [], captions: [], arrows: [], shapes: [] };

  it('stays when the clipboard did not take it, and goes once it did', async () => {
    const { docMode } = await import('./doc-mode-harness');
    const { objectRun } = await import('../src/document/document');
    const flash = vi.fn();
    let takes = false;
    const copyDrawingTold = vi.fn(async () => ({ message: takes ? 'Copied the structure.' : 'Copied the structure for pasting here. This browser would not take the picture.', onClipboard: takes }));
    const { f, ta } = await docMode({ runs: [objectRun(1, {})], paras: [{}], objects: { 1: { kind: 'drawing', contents } } as never }, { copyDrawing: async () => 'Copied the structure.', copyDrawingTold, flash });
    const figures = () => f.t.runs.filter((r) => r.obj !== undefined).length;
    f.ed.select(0, 1);
    ta.dispatchEvent(clipEvent('cut'));
    await vi.waitFor(() => expect(flash).toHaveBeenCalled());
    expect(flash.mock.calls[0][0]).toMatch(/^Not cut/);
    expect(figures()).toBe(1);
    takes = true;
    f.ed.select(0, 1);
    ta.dispatchEvent(clipEvent('cut'));
    await vi.waitFor(() => expect(figures()).toBe(0));
  }, 60000);

  it('the ribbon’s pressed buttons are found by an escaped command name', () => {
    expect(source('src/ui/doc-mode.ts')).not.toContain('[data-doc="${cmd}"]');
    expect(source('src/ui/sheet-mode.ts')).not.toContain('[data-sh="${name}"]');
  });
});

describe('Recover Unsaved Work ▸ a list of tabs that is damaged, or couldn’t be read', () => {
  const day = 86_400_000, now = 100 * day;
  const enc = (s: string) => new TextEncoder().encode(s);
  async function setUp(readFails: boolean) {
    const { memoryStore } = await import('../src/keep/store');
    const { Recovery } = await import('../src/keep/recovery');
    const base = memoryStore(() => now - day);
    // (a store that tells a list it couldn't read from one it read, as the app's stores do)
    const store = { ...base, files: base.files, async getChecked(key: string) { if (readFails && key.endsWith('session.json')) throw new Error('busy'); return base.get(key); } };
    await store.put('recovery/old-1/tab-3.cdxml', enc('work'));
    await store.put('recovery/old-1/tab-5.xlsx', enc('cells'));
    await store.put('recovery/old-1/session.json', enc('{"half written'));
    const r = new Recovery(store, 'me', () => now);
    r.oneCopy = true;
    return { store, r };
  }

  it('a damaged list gets a new one, made from the copies, once offered: it is not offered again', async () => {
    const { parseSession } = await import('../src/keep/recovery');
    const { store, r } = await setUp(false);
    const [s] = await r.leftOver(7);
    expect(s.rebuilt).toBe('none');
    await r.markOffered(s);
    const kept = parseSession(new TextDecoder().decode(store.files.get('recovery/old-1/session.json')!.data));
    expect(kept?.offered).toBe(true);
    expect(kept?.tabs.map((t) => t.file)).toEqual(['tab-3.cdxml', 'tab-5.xlsx']);
    expect((await r.leftOver(7)).filter((x) => !x.offered)).toEqual([]);
  });

  it('a list that couldn’t be read is kept as it is, but is not offered at every start', async () => {
    const { store, r } = await setUp(true);
    const [s] = await r.leftOver(7);
    expect(s.rebuilt).toBe('unreadable');
    await r.markOffered(s);
    expect(new TextDecoder().decode(store.files.get('recovery/old-1/session.json')!.data)).toBe('{"half written');
    const again = await r.leftOver(7);
    expect(again.length).toBe(1);
    expect(again[0].offered).toBe(true);
    expect(again[0].tabs.every((t) => t.path === null)).toBe(true);
  });

  it('its folder goes once no copy is left in it', async () => {
    const { store, r } = await setUp(true);
    const [s] = await r.leftOver(7);
    // (one copy reopened while the other is still there: the folder stays, with the list as it was)
    await r.forget({ ...s, tabs: [...s.tabs] }, ['tab-3.cdxml']);
    expect(store.files.has('recovery/old-1/session.json')).toBe(true);
    // (the other copy gone meanwhile, as when it was opened in another window: the last one reopened takes the folder with it)
    await store.put('recovery/old-1/tab-3.cdxml', enc('work'));
    await store.remove('recovery/old-1/tab-5.xlsx');
    await r.forget({ ...s, tabs: [...s.tabs] }, ['tab-3.cdxml']);
    expect([...store.files.keys()].filter((k) => k.startsWith('recovery/old-1/'))).toEqual([]);
  });
});

describe('Toolboxes ▸ fly-outs of a palette the app no longer has', () => {
  it('one with tools in it is kept; an empty one goes', async () => {
    const { defaultToolboxes, withoutGoneItems } = await import('../src/ui/toolboxes');
    const st = { ...defaultToolboxes(), flyouts: { gone: [] as string[], goneFull: ['bond'], arrows: ['arrow'] } };
    const out = withoutGoneItems(st, () => true, () => true, (id) => !id.startsWith('gone'));
    expect(out.flyouts).toEqual({ goneFull: ['bond'], arrows: ['arrow'] });
  });
});

describe('Customize the Ribbon ▸ the + button', () => {
  afterEach(() => { document.body.replaceChildren(); });
  type Ed = { group: string | null; keys(): string[]; put(k: string[]): void; say(t: string): void; row(it: { key: string; label: string }, there: boolean): HTMLElement };
  async function editor(group: string | null, keys: string[]): Promise<{ ed: Ed; put: ReturnType<typeof vi.fn>; said: string[] }> {
    const { RibbonEditor } = await import('../src/ui/ribbon-editor');
    const ed = new RibbonEditor({} as never) as unknown as Ed;
    const put = vi.fn();
    const said: string[] = [];
    ed.group = group;
    ed.keys = () => keys;
    ed.put = put;
    ed.say = (t) => { said.push(t); };
    return { ed, put, said };
  }
  const click = (r: HTMLElement) => r.querySelector<HTMLButtonElement>('.tbe-add')!.click();

  it('on a tab, shows a hidden group however many the tab has (the limit is of commands in a group)', async () => {
    const { OWN_GROUP_MAX } = await import('../src/ui/ribbon-custom');
    const { ed, put, said } = await editor(null, Array.from({ length: OWN_GROUP_MAX }, (_, i) => `g:g${i}`));
    click(ed.row({ key: 'g:hidden', label: 'Hidden' }, false));
    expect(put).toHaveBeenCalledTimes(1);
    expect(said.join(' ')).not.toMatch(/full/);
  });

  it('in a full group of your own, puts no new command in', async () => {
    const { OWN_GROUP_MAX, OWN_GROUP_FULL } = await import('../src/ui/ribbon-custom');
    const { ed, put, said } = await editor('own:mine', Array.from({ length: OWN_GROUP_MAX }, (_, i) => `cmd:c${i}`));
    click(ed.row({ key: 'cmd:new', label: 'New' }, false));
    expect(put).not.toHaveBeenCalled();
    expect(said).toContain(OWN_GROUP_FULL);
  });
});

describe('Knowledge Base structure search ▸ an old set that can’t be let go', () => {
  it('is off the list all the same: the next search asks for the set again', async () => {
    const { respond } = await import('../src/worker/chem-respond');
    let breaks = false;
    class Lib {
      add_smiles() { return 0; }
      get_matches() { return '[0]'; }
      delete() { if (breaks) throw new Error('already freed'); }
    }
    const mol = { is_valid: () => true, get_smiles: () => 'C', delete: () => {} };
    const RDKit = { SubstructLibrary: Lib, get_mol: () => mol, get_qmol: () => mol };
    const ask = (mols?: string[]) => respond(RDKit, { type: 'substructureIn', id: 1, name: 'kb-984-review', query: 'C', ...(mols ? { mols } : {}) });
    expect(ask(['CCO'])).toMatchObject({ results: [0] });
    breaks = true;
    expect(() => ask(['CCN'])).toThrow();
    expect(ask()).toMatchObject({ missing: true });
  });
});

describe('Analysis panel ▸ the chemistry engine down', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('an engine that failed without saying why still says it failed, not that it is loading', async () => {
    vi.useFakeTimers();
    const { ChemClient } = await import('../src/chem/client');
    const { analysisDownText, engineDownText } = await import('../src/chem/engine-down');
    let worker: { onmessage: ((e: MessageEvent) => void) | null } | null = null;
    const chem = new ChemClient('http://localhost/', () => { const w = { onmessage: null, onerror: null, onmessageerror: null, postMessage() {}, terminate() {} }; worker = w; return w as never; });
    worker!.onmessage?.({ data: { type: 'error', message: '' } } as MessageEvent);
    expect(chem.error).toMatch(/could not load/);
    expect(analysisDownText(chem)).toBe(chem.error);
    expect(engineDownText(chem)).not.toMatch(/still loading/);
  });

  it('is not written again while the panel says so already', async () => {
    const { showEngineDown } = await import('../src/chem/engine-down');
    const body = document.createElement('div');
    expect(showEngineDown(body, 'It failed.')).toBe(true);
    const line = body.firstElementChild;
    expect(showEngineDown(body, 'It failed.')).toBe(false);
    expect(body.firstElementChild).toBe(line);
    expect(showEngineDown(body, 'It failed again.')).toBe(true);
    expect(body.textContent).toBe('It failed again.');
  });
});

describe('Option buttons ▸ ones not shown, and Clean Up Options right to left', () => {
  afterEach(() => { document.body.replaceChildren(); document.documentElement.removeAttribute('dir'); });
  const key = (el: HTMLElement, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

  it('the arrow keys and the tab stop pass over a button that is hidden or not displayed', async () => {
    const { radioGroup } = await import('../src/ui/radio-keys');
    const g = document.createElement('div');
    const picked: string[] = [];
    const bs = ['a', 'b', 'c', 'd'].map((k) => {
      const b = document.createElement('button');
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(k === 'b'));
      b.addEventListener('click', () => picked.push(k));
      g.append(b);
      return b;
    });
    bs[1].hidden = true;
    bs[2].style.display = 'none';
    document.body.append(g);
    radioGroup(g);
    expect(bs.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1]);
    key(bs[0], 'ArrowRight');
    expect(picked).toEqual(['d']);
  });

  it('Clean Up Options: Left picks the next layout when the window is laid out right to left', async () => {
    document.documentElement.setAttribute('dir', 'rtl');
    const proto = HTMLDialogElement.prototype as unknown as { showModal?: () => void };
    proto.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
    const { askCleanUpOption } = await import('../src/ui/cleanup-picker');
    void askCleanUpOption(['One', 'Two', 'Three'], () => '<svg></svg>');
    const cards = [...document.querySelectorAll<HTMLButtonElement>('.cleanup-pick')];
    key(cards[0], 'ArrowLeft');
    expect(cards.map((c) => c.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false']);
    expect(document.activeElement).toBe(cards[1]);
  });
});

describe('Control-click on a Mac ▸ ink in a slide show', () => {
  const realPlatform = Object.getOwnPropertyDescriptor(Navigator.prototype, 'platform');
  afterEach(() => { if (realPlatform) Object.defineProperty(Navigator.prototype, 'platform', realPlatform); document.body.replaceChildren(); });

  it('draws no stroke with the pen, as a right-click draws none; a click does', async () => {
    Object.defineProperty(Navigator.prototype, 'platform', { configurable: true, get: () => 'MacIntel' });
    browser(true);
    const { ShowInk } = await import('../src/ui/show-ink');
    const root = document.createElement('div');
    const canvas = document.createElement('canvas');
    root.append(canvas);
    document.body.append(root);
    const ink = new ShowInk(root, canvas, { slide: () => 0, place: () => ({ x: 0, y: 0, k: 1 }) }, false);
    ink.use('pen');
    const overlay = root.querySelector<HTMLCanvasElement>('.show-ink')!;
    const drawing = () => (ink as unknown as { drawing: unknown }).drawing;
    overlay.dispatchEvent(new MouseEvent('pointerdown', { button: 0, ctrlKey: true, bubbles: true, cancelable: true }));
    expect(drawing()).toBeNull();
    overlay.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true }));
    expect(drawing()).not.toBeNull();
  });
});

describe('Names and text cut short ▸ never in the middle of a character', () => {
  it('a family emoji (people joined by zero-width joiners) or a letter with its accent is kept whole or left out', async () => {
    const { cutAt } = await import('../src/feedback');
    // 👨‍👩‍👧 is U+1F468 ZWJ U+1F469 ZWJ U+1F467: eight UTF-16 code units, one character on screen
    const family = '\u{1F468}‍\u{1F469}‍\u{1F467}';
    const name = `Lab ${family}`;
    for (let n = 4; n < name.length; n++) expect(cutAt(name, n), String(n)).toBe('Lab ');
    expect(cutAt(name, name.length)).toBe(name);
    // e with a combining acute accent (U+0065 U+0301)
    expect(cutAt('Café', 4)).toBe('Caf');
  });
});
