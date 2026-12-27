// @vitest-environment jsdom
// SI Project: what is typed, pasted and formatted on the SI page and in its Live Preview goes
// where it should and is kept, and a change that could not be saved never says it was.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryFolder } from '../src/si/folder';
import { SiProject, SiProjectError, valuesOf, type Json, type SiSection } from '../src/si/project';
import { JournalFolder } from '../src/si/journal';
import { sectionDefaults } from '../src/si/spectra';
import { SiMode } from '../src/ui/si-mode';
import { SiPreview } from '../src/ui/si-preview';
import { SiRichBox } from '../src/ui/si-rich';
import type { PreviewFormat } from '../src/si/preview-format';

type Any = Record<string, unknown>;

// (the compile and the layout, replaced where a test says; and the compile's progress window)
const stub = vi.hoisted(() => ({ compile: null as null | (() => Promise<unknown>), noProgress: false }));
vi.mock('../src/si/compile-doc', async (orig) => {
  const m = await orig<typeof import('../src/si/compile-doc')>();
  return { ...m, compileSi: (...a: Parameters<typeof m.compileSi>) => (stub.compile ? stub.compile() : m.compileSi(...a)) };
});
vi.mock('../src/document/doc-file', async (orig) => {
  const m = await orig<typeof import('../src/document/doc-file')>();
  class Stub { layout(): unknown { return { pages: [{ n: 7 }] }; } }
  return { ...m, get DocFile() { return stub.compile ? (Stub as never) : m.DocFile; } };
});
vi.mock('../src/ui/si-progress', () => { throw new Error('offline'); });

const FIXTURE = join(__dirname, 'fixtures', 'si-example');
async function openProject(): Promise<SiProject> {
  const f = new MemoryFolder('Example');
  const walk = (dir: string): void => {
    for (const n of readdirSync(dir)) {
      const x = join(dir, n);
      if (statSync(x).isDirectory()) walk(x);
      else if (n !== 'README.md') f.files.set(relative(FIXTURE, x).split('\\').join('/'), new Uint8Array(readFileSync(x)));
    }
  };
  walk(FIXTURE);
  return SiProject.open(new JournalFolder(f));
}
let flashes: string[] = [];
function makeMode(more: Any = {}): SiMode & Any {
  document.body.innerHTML = '<div id="work"></div>';
  try { localStorage.setItem('si.livePreview', 'off'); } catch { /* (no storage) */ }
  const base: Any = {
    flash: (m: string) => { flashes.push(m); }, contentsOf: () => null, molfileOf: () => ({ molblock: null }), pictureOf: () => '<svg></svg>',
    analyze: async () => null, smiles: async () => null, siFacts: async (m: string[]) => m.map(() => null), sizeOf: () => null, siStyle: () => ({}), openDocuments: () => [], drawingFiles: () => null, contentsOfCdxml: () => null, ...more,
  };
  return new SiMode(new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : () => undefined) }) as never) as never;
}
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));
const show = (mode: SiMode, p: SiProject, pick: Json): void => mode.show({ id: 1, mode: 'si', name: p.title, si: p, sheetState: { pick } } as never);
const call = <T = unknown>(o: Any, name: string, ...a: unknown[]): T => (o[name] as (...x: unknown[]) => T).call(o, ...a);

// (jsdom has no execCommand: what would be put in, and how)
let put: [string, string | undefined][] = [];
const exec = document.execCommand;
beforeEach(() => {
  put = []; flashes = []; stub.compile = null;
  document.execCommand = ((c: string, _u?: boolean, v?: string) => { put.push([c, v]); return true; }) as typeof document.execCommand;
});
afterEach(() => { document.execCommand = exec; vi.restoreAllMocks(); });

const pasteEvent = (data: Record<string, string>): Event => {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { getData: (t: string) => data[t] ?? '', files: [], types: Object.keys(data) } });
  return e;
};

describe('Insert Symbol with the caret in the Live Preview', () => {
  it('goes in there, not into the SI page’s last text box', () => {
    const m = Object.create(SiMode.prototype) as SiMode & Any;
    const typed: string[] = [];
    Object.defineProperty(m, 'previewTyped', { value: { pasteText: (t: string) => { typed.push(t); return typed.length < 2; } } });
    expect(m.insertText('°')).toBe(true);
    // (refused there, over a structure selected: not taken as typed)
    expect(m.insertText('±')).toBe(false);
    expect(typed).toEqual(['°', '±']);
    expect(put).toEqual([]);
  });
});

describe('Live Preview keys on a Mac', () => {
  const keys = (init: KeyboardEventInit): string[] => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const did: string[] = [];
    const pv = Object.create(SiPreview.prototype) as Any;
    const ed = { move: (how: string, extend: boolean) => did.push(extend ? `${how}+` : how), backspace: (w = false) => did.push(w ? 'word back' : 'back'), deleteForward: (w = false) => did.push(w ? 'word on' : 'on') };
    Object.assign(pv, { file: { ed }, api: { flash: () => {} }, pickedStructure: null, structures: [] });
    call(pv, 'onKey', new KeyboardEvent('keydown', init));
    return did;
  };
  it('Option goes by words, and ⌘ to the ends of the line and of the text', () => {
    expect(keys({ key: 'ArrowLeft', altKey: true })).toEqual(['wordLeft']);
    expect(keys({ key: 'ArrowRight', altKey: true, shiftKey: true })).toEqual(['wordRight+']);
    expect(keys({ key: 'ArrowLeft', metaKey: true })).toEqual(['lineStart']);
    expect(keys({ key: 'ArrowRight', metaKey: true })).toEqual(['lineEnd']);
    expect(keys({ key: 'ArrowUp', metaKey: true })).toEqual(['textStart']);
    expect(keys({ key: 'ArrowDown', metaKey: true, shiftKey: true })).toEqual(['textEnd+']);
    expect(keys({ key: 'Home', metaKey: true })).toEqual(['lineStart']);
    expect(keys({ key: 'ArrowLeft' })).toEqual(['left']);
    expect(keys({ key: 'Backspace', altKey: true })).toEqual(['word back']);
    expect(keys({ key: 'Delete', altKey: true })).toEqual(['word on']);
  });
  it('a word deleted by the system’s own key is deleted', () => {
    const did: string[] = [];
    const pv = Object.create(SiPreview.prototype) as Any;
    Object.assign(pv, { file: { ed: { collapsed: false, backspace: (w = false) => did.push(`back ${w}`), deleteForward: (w = false) => did.push(`on ${w}`) } }, structures: [], pickedStructure: null });
    for (const inputType of ['deleteWordBackward', 'deleteWordForward']) call(pv, 'beforeInput', new InputEvent('beforeinput', { inputType, cancelable: true }));
    expect(did).toEqual(['back true', 'on true']);
  });
});

describe('A figure’s or table’s tag in the text', () => {
  const TEXT = 'Before.\n!table{t-1}\nAfter.';
  const make = (): SiRichBox => {
    const box = new SiRichBox(TEXT, { label: (r) => r, changed: () => {}, refused: (m) => { flashes.push(m); }, objectTitle: () => 'Table S1' }, true);
    document.body.replaceChildren(box.el);
    return box;
  };
  const selectAll = (box: SiRichBox): void => { const r = document.createRange(); r.selectNodeContents(box.el); getSelection()!.removeAllRanges(); getSelection()!.addRange(r); };
  it('is not pasted over', () => {
    const box = make();
    selectAll(box);
    box.el.dispatchEvent(pasteEvent({ 'text/plain': 'new' }));
    box.el.dispatchEvent(pasteEvent({ 'text/plain': 'new', 'text/html': '<p><b>new</b></p>' }));
    expect(put).toEqual([]);
    expect(flashes.length).toBe(2);
    expect(flashes[0]).toContain('Delete Table');
    // (a paste in the text beside it goes in)
    getSelection()!.collapse(box.el.firstElementChild!.firstChild, 2);
    box.el.dispatchEvent(pasteEvent({ 'text/plain': 'new' }));
    expect(put).toEqual([['insertText', 'new']]);
  });
  it('is not replaced by a symbol, a mention or a cut from the ribbon', async () => {
    const box = make();
    const m = Object.create(SiMode.prototype) as SiMode & Any;
    Object.defineProperty(m, 'previewTyped', { value: null });
    Object.defineProperty(m, 'project', { value: { readOnly: false } });
    Object.assign(m, { typing: box.el, typingAt: null, host: { flash: (t: string) => { flashes.push(t); } } });
    selectAll(box);
    m.insertText('°');
    expect(put).toEqual([]);
    expect(flashes.length).toBe(1);
    selectAll(box);
    await call(m, 'clipboardCommand', 'cut');
    expect(put).toEqual([]);
    expect(flashes.length).toBe(2);
    selectAll(box);
    box.insertRef('c:c-1');
    expect(box.text).toContain('!table{t-1}');
  });
  it('a mention put in with the selection ending in the tag goes after it', () => {
    const box = make();
    const r = document.createRange();
    r.setStart(box.el.firstElementChild!.firstChild!, 2);
    r.setEnd(box.el.children[1], box.el.children[1].childNodes.length);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
    expect(box.insertRef('c:c-1')).toBe('Before.\n!table{t-1}\n@{c-1}\nAfter.');
  });
  it('is not replaced by text that came with a drawing’s paste', async () => {
    const box = make();
    box.el.tabIndex = 0;
    box.el.focus();
    selectAll(box);
    const m = Object.create(SiMode.prototype) as SiMode & Any;
    Object.defineProperty(m, 'project', { value: { readOnly: false } });
    Object.assign(m, { host: { flash: (t: string) => { flashes.push(t); } }, clipboard: async () => ({ kind: 'text', text: 'CCO' }), tableHost: () => ({}) });
    await call(m, 'pasteFigure', {}, pasteEvent({}), () => '', new Set(), box);
    expect(put).toEqual([]);
    expect(flashes.at(-1)).toContain('Delete Table');
  });
});

describe('Paste ▸ Keep Text Only', () => {
  it('makes one line of several in a one-line box, as Ctrl+V does', async () => {
    const m = Object.create(SiMode.prototype) as SiMode & Any;
    const one = new SiRichBox('', { label: (r) => r, changed: () => {} }, false), many = new SiRichBox('', { label: (r) => r, changed: () => {} }, true);
    document.body.replaceChildren(one.el, many.el);
    Object.defineProperty(m, 'previewTyped', { value: null });
    Object.assign(m, { typing: one.el, typingAt: null, host: { flash: () => {} }, clipboardText: async () => 'δ 7.2\n δ 3.8' });
    await call(m, 'pasteTextOnly');
    m.typing = many.el;
    await call(m, 'pasteTextOnly');
    expect(put).toEqual([['insertText', 'δ 7.2 δ 3.8'], ['insertText', 'δ 7.2\n δ 3.8']]);
    // (a table's cell, whose own Ctrl+V makes one line of them too)
    const card = document.createElement('div');
    card.className = 'si-table-card';
    card.innerHTML = '<table class="si-tgrid"><tr><td></td></tr></table>';
    document.body.append(card);
    card.querySelector('td')!.append(many.el);
    await call(m, 'pasteTextOnly');
    expect(put.at(-1)).toEqual(['insertText', 'δ 7.2 δ 3.8']);
  });
});

describe('The mention menu', () => {
  const open = (): SiRichBox => {
    // (jsdom lays nothing out)
    Range.prototype.getBoundingClientRect ??= () => new DOMRect();
    const box = new SiRichBox('', { label: (r) => (r === 'c:c-1' ? '2a' : r), changed: () => {}, mentionable: () => [{ id: 'c-1', label: '2a', text: 'Aspirin' }] } as never, true);
    document.body.replaceChildren(box.el);
    box.el.innerHTML = '<div>see @2a</div><div>Another line of text</div>';
    getSelection()!.collapse(box.el.firstElementChild!.firstChild, 7);
    box.el.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: 'a' }));
    expect(document.querySelector('.si-mention-menu')).toBeTruthy();
    return box;
  };
  it('puts the mention in place of the whole “@…” after the caret has moved in it', () => {
    const box = open();
    getSelection()!.collapse(box.el.firstElementChild!.firstChild, 6);
    document.dispatchEvent(new Event('selectionchange'));
    box.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(box.el.firstElementChild!.textContent!.trim()).toBe('see 2a');
    expect(box.el.querySelectorAll('[data-ref="c:c-1"]').length).toBe(1);
  });
  it('closes when the caret leaves the “@…”', () => {
    const box = open();
    getSelection()!.collapse(box.el.children[1].firstChild, 7);
    document.dispatchEvent(new Event('selectionchange'));
    expect(document.querySelector('.si-mention-menu')).toBeNull();
    expect(box.el.children[1].textContent).toBe('Another line of text');
  });
});

describe('A change that could not be saved', () => {
  it('Position and Wrap Text: the settings are as they were, so the preview and the next save are too', async () => {
    const p = await openProject();
    const m = makeMode();
    show(m, p, { kind: 'project' });
    await tick(20);
    const before = JSON.stringify(p.settings), same = p.settings;
    vi.spyOn(p, 'saveSettings').mockRejectedValueOnce(new SiProjectError('It could not be saved.'));
    await call<Promise<void>>(m, 'placeChange', () => { p.settings.structure_placement = { position: 'left' }; p.settings.title = 'Changed'; });
    expect(flashes.at(-1)).toBe('It could not be saved.');
    expect(JSON.stringify(p.settings)).toBe(before);
    expect(p.settings).toBe(same);
  });
  it('Add Reference: the reason stays on the screen', async () => {
    const p = await openProject();
    const bib = '@article{a, title={An example}, author={Researcher, A.}, journal={Example J.}, year={2020}, doi={10.1000/new1}}';
    const m = makeMode({ pickFiles: async () => [{ name: 'a.bib', bytes: new TextEncoder().encode(bib) }] });
    show(m, p, { kind: 'references' });
    await tick(20);
    vi.spyOn(p, 'saveReferences' as never).mockRejectedValueOnce(new SiProjectError('references.json is in use.') as never);
    await call(m, 'references', 'ref-import');
    expect(flashes.at(-1)).toBe('references.json is in use.');
    await call(m, 'references', 'ref-import');
    expect(flashes.at(-1)).toBe('Added 1 reference.');
    await call(m, 'references', 'ref-import');
    expect(flashes.at(-1)).toContain('1 was on the list already');
  });
  it('Reload Project: the reason stays on the screen', async () => {
    const p = await openProject();
    const m = makeMode();
    show(m, p, { kind: 'project' });
    await tick(20);
    vi.spyOn(p, 'reload').mockRejectedValueOnce(new SiProjectError('project.json could not be read.'));
    await m.run('reload');
    await tick(20);
    expect(flashes.at(-1)).toBe('project.json could not be read.');
    await m.run('reload');
    await tick(20);
    expect(flashes.at(-1)).toBe('Read the project folder again.');
  });
  it('a general procedure’s value box: the text stays in it and is saved when it is left again', async () => {
    const p = await openProject();
    const c = p.compounds.find((x) => (valuesOf(x).procedure as Json | undefined)?.gp)!;
    const m = makeMode();
    show(m, p, { kind: 'compound', id: c.id });
    await tick(50);
    const box = document.querySelector<HTMLElement>('.si-gp-part .si-rich')!;
    const real = p.setValue.bind(p);
    const spy = vi.spyOn(p, 'setValue').mockRejectedValueOnce(new SiProjectError('compound.json is in use.')).mockImplementation(real);
    box.focus();
    box.textContent = 'typed value';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    await m.commitAll();
    expect(flashes.at(-1)).toBe('compound.json is in use.');
    expect(document.contains(box)).toBe(true);
    box.dispatchEvent(new Event('blur'));
    await m.saved();
    expect(spy.mock.calls.length).toBe(2);
    expect(JSON.stringify(valuesOf(c).procedure)).toContain('typed value');
  });
});

describe('Ctrl+Shift+L', () => {
  it('shows the Live Preview folded on a page with nothing to preview, rather than turning it off', () => {
    const el = document.createElement('div');
    el.className = 'off';
    const m = Object.create(SiMode.prototype) as SiMode & Any;
    const set = vi.fn();
    Object.assign(m, { live: { el }, liveOn: true, setLive: set });
    const press = (): void => { const e = new KeyboardEvent('keydown', { key: 'L', ctrlKey: true, shiftKey: true, cancelable: true }); Object.defineProperty(e, 'target', { value: el }); call(m, 'key', e); };
    press();
    expect(set).toHaveBeenLastCalledWith(true);
    el.className = '';
    press();
    expect(set).toHaveBeenLastCalledWith(false);
  });
});

describe('The bibliography', () => {
  it('has a book without a DOI once, however often it is cited from My Library', async () => {
    const p = await openProject();
    const book = { type: 'book', authors: ['Researcher, A.'], title: 'An Example Book', journal: '', year: '2001', volume: '', issue: '', pages: '', doi: '', url: '', publisher: 'Example Press', note: '' };
    const n = p.references.length;
    const id = await p.addReference({ ...book });
    expect(await p.addReference({ ...book })).toBe(id);
    expect(p.references.length).toBe(n + 1);
    // (its text typed by hand, or a note, is not dropped)
    expect(await p.addReference({ ...book, typed: 'My own text' })).not.toBe(id);
    // (another edition, or one with nothing to tell it by, is one of its own)
    expect(await p.addReference({ ...book, year: 2010 })).not.toBe(id);
    expect(await p.addReference({ type: 'other' })).not.toBe(await p.addReference({ type: 'other' }));
  });
});

describe('Compile when its progress window can’t be loaded', () => {
  it('says so, and can be tried again', async () => {
    const p = await openProject();
    const m = makeMode();
    show(m, p, { kind: 'project' });
    await tick(20);
    await call<Promise<void>>(m, 'compile', false).catch(() => {});
    expect(m.compiling).toBe(false);
    expect(flashes.at(-1)).toContain('Could not compile the SI');
  });
});

describe('The spectra preview’s page numbers', () => {
  it('are worked out again when the SI changed while they were being worked out', async () => {
    const p = await openProject();
    const m = makeMode();
    show(m, p, { kind: 'project' });
    await tick(20);
    let go = (): void => {};
    stub.compile = () => new Promise((r) => { go = () => r({ doc: { runs: [{ text: 'General Information' }], paras: [], objects: {}, styles: {} } }); });
    const first = call<Promise<number | null>>(m, 'wholeLastPage', p);
    call(m, 'liveSoon', 0);
    go();
    expect(await first).toBe(7);
    expect(m.wholeLast).toBeNull();
    const again = call<Promise<number | null>>(m, 'wholeLastPage', p);
    go();
    await again;
    expect(m.wholeLast).toBe(7);
  });
});

describe('Adding HRMS reports', () => {
  it('says which could not be read, and names a found value only when these reports filled it', async () => {
    const p = await openProject();
    const c = p.compounds[0];
    const m = makeMode();
    show(m, p, { kind: 'compound', id: c.id });
    await tick(20);
    // (no source needed: the value only has to be there)
    valuesOf(c).hrms = { ...(valuesOf(c).hrms as Json ?? {}), found: '1.0000', found_from: { file: 'first.csv', mz: 1 } };
    const bad = Object.assign(new File(['x'], 'second.csv'), { arrayBuffer: () => Promise.reject(new Error('offline')) });
    flashes = [];
    await call<Promise<void>>(m, 'addReports', c, [bad]);
    expect(flashes.length).toBe(1);
    expect(flashes[0]).toContain('Could not read second.csv');
    expect(flashes[0]).not.toContain('filled from');
  });
  it('that could not be saved says why, not that a value was filled in', async () => {
    const p = await openProject();
    const c = p.compounds[0];
    const m = makeMode();
    show(m, p, { kind: 'compound', id: c.id });
    await tick(20);
    vi.spyOn(p, 'addHrmsReport').mockImplementation(async () => {
      // (no source needed: the value only has to be there)
      valuesOf(c).hrms = { found: '1.0000', found_from: { file: 'a.csv', mz: 1 } };
      throw new SiProjectError('compound.json is in use.');
    });
    await call<Promise<void>>(m, 'addReports', c, [{ name: 'a.csv', bytes: new Uint8Array(1) }]);
    expect(flashes.at(-1)).toBe('compound.json is in use.');
  });
});

describe('Live Preview: a structure or figure picked', () => {
  const wired = (): { pv: Any; ta: HTMLTextAreaElement; did: string[] } => {
    const pv = Object.create(SiPreview.prototype) as Any;
    const ta = document.createElement('textarea');
    const did: string[] = [];
    const ed = { collapsed: false, start: 0, end: 5, focus: 5, composing: null, text: 'Words', compositionStart: () => did.push('start'), compositionUpdate: (t: string) => did.push(t), compositionEnd: (t: string) => did.push(`end ${t}`), setCaret: (at: number) => { did.push(`caret ${at}`); ed.collapsed = true; } };
    Object.assign(pv, { ta, view: { scroller: document.createElement('div'), redraw: () => {} }, file: { ed, t: { runs: [] } }, structures: [], blocks: [], pickedStructure: null, api: { flash: (t: string) => { flashes.push(t); }, structureChosen: () => {} }, syncInput: () => {}, showWaiting: () => {} });
    return { pv, ta, did };
  };
  const compose = (ta: HTMLElement): void => { for (const t of ['compositionstart', 'compositionupdate', 'compositionend']) ta.dispatchEvent(Object.assign(new Event(t), { data: '日' })); };
  it('an input method types nothing over it', () => {
    const { pv, ta, did } = wired();
    call(pv, 'wire');
    pv.pickedStructure = 's:c-1';
    compose(ta);
    expect(did).toEqual([]);
    expect(flashes.length).toBe(1);
    pv.pickedStructure = null;
    compose(ta);
    expect(did).toEqual(['start', '日', 'end 日']);
  });
  it('leaves no text selected for Ctrl+B or Ctrl+C to act on', () => {
    const { pv, did } = wired();
    call(pv, 'pickStructure', { key: 's:c-1', obj: 1 });
    expect(did).toEqual(['caret 5']);
  });
  it('Select All lets go of it; the paragraph commands, Change Case and Link are refused', async () => {
    const { pv } = wired();
    Object.assign(pv, { selectedParaRange: () => [0, 0], allParas: () => [{}], editable: true, formatRanges: vi.fn(async () => true) });
    pv.pickedStructure = 's:c-1';
    expect(await call<Promise<boolean>>(pv, 'paraFormat', { align: 'center' })).toBe(false);
    expect(await call<Promise<boolean>>(pv, 'editLinkNow')).toBe(false);
    expect(flashes.length).toBe(2);
    (pv.file as { ed: Any }).ed.selectAll = () => {};
    call(pv, 'selectAll');
    expect(pv.pickedStructure).toBeNull();
    expect(await call<Promise<boolean>>(pv, 'paraFormat', { align: 'center' })).toBe(true);
  });
});

describe('Live Preview: formatting before the last formatting shows', () => {
  const formatted = (): Any => {
    const pv = Object.create(SiPreview.prototype) as Any;
    const ed = { start: 0, end: 5, text: 'Words', collapsed: false };
    Object.assign(pv, {
      file: { ed }, editable: true, dirty: new Set(), fresh: new Map(), written: new Map(), owner: 'o', busy: false, shownWaiters: [], formatting: null,
      editGen: 0, writtenGen: 0, realGen: 0, shownGen: 0, spans: [], blocks: [{ start: 0, end: 5, node: 'c:c-1' }],
    });
    return pv;
  };
  it('a change kept in the formatting file alone is waited for by the next command', async () => {
    const pv = formatted();
    const kept: PreviewFormat[] = [];
    pv.api = { flash: () => {}, read: async () => null, writeFormat: async (_f: unknown, change: (x: PreviewFormat[]) => PreviewFormat[]) => { kept.push(...change([])); } };
    expect(await call<Promise<boolean>>(pv, 'format', { color: '#ff0000' })).toBe(true);
    expect(kept.length).toBe(1);
    let ready = false;
    void call<Promise<boolean>>(pv, 'ready').then(() => { ready = true; });
    await tick(10);
    expect(ready).toBe(false);
    pv.shownGen = pv.editGen;
    call(pv, 'releaseShown');
    await tick();
    expect(ready).toBe(true);
  });
  it('Ctrl+B pressed twice at once puts bold on and takes it off again', async () => {
    const pv = formatted();
    let bold = false;
    const looks: unknown[] = [];
    Object.assign(pv, {
      pickedStructure: null, api: { flash: () => {} }, selectionHas: () => bold,
      // (each formatting takes a while, and shows once it is written)
      formatRangesNow: async (list: { look: { bold: boolean } }[]) => { await tick(10); looks.push(list[0].look); bold = list[0].look.bold; return true; },
    });
    const press = (): void => { call(pv, 'onKey', new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, cancelable: true })); };
    press();
    await tick();
    press();
    await tick(60);
    expect(looks).toEqual([{ bold: true }, { bold: false }]);
  });
  it('pressed twice while the preview is still catching up, too; and on the words selected then', async () => {
    const pv = formatted();
    let bold = false;
    const did: unknown[] = [];
    Object.assign(pv, {
      pickedStructure: null, api: { flash: () => {} }, editGen: 1, selectionHas: () => bold,
      formatRangesNow: async (list: { s: number; e: number; look: { bold: boolean } }[]) => { await tick(5); did.push([list[0].s, list[0].e, list[0].look.bold]); bold = list[0].look.bold; return true; },
    });
    const press = (): void => { call(pv, 'onKey', new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, cancelable: true })); };
    press();
    press();
    await tick(10);
    expect(did).toEqual([]);
    // (other words selected before the preview shows the last change)
    Object.assign((pv.file as { ed: Any }).ed, { start: 6, end: 9 });
    pv.shownGen = 1;
    call(pv, 'releaseShown');
    await tick(60);
    expect(did).toEqual([[0, 5, true], [0, 5, false]]);
  });
});

/** Type a value in a box and leave it. */
const enter = (x: HTMLInputElement, v: string): void => { x.value = v; x.dispatchEvent(new Event('change', { bubbles: true })); };
describe('The Spectra section’s settings', () => {
  const open = async (): Promise<{ p: SiProject; s: SiSection; m: SiMode & Any; box: () => HTMLInputElement }> => {
    const p = await openProject();
    const s = p.sections.find((x) => x.type === 'spectra') ?? await p.addSection('spectra', 'Spectra');
    const m = makeMode();
    show(m, p, { kind: 'section', id: s.id });
    const box = (): HTMLInputElement => [...document.querySelectorAll('.si-spectra-row label')].find((l) => l.querySelector('.si-plabel')?.textContent === 'Structure size')!.querySelector('input')!;
    await vi.waitFor(() => expect(box()).toBeTruthy(), { timeout: 3000 });
    return { p, s, m, box };
  };
  it('a number box shows what is saved: within its limits, and unchanged when emptied', async () => {
    const { s, m, box } = await open();
    enter(box(), '1000');
    await m.saved();
    expect(sectionDefaults(s).struct_scale).toBe(4);
    expect(box().value).toBe('400');
    // (typed again: the same)
    enter(box(), '1000');
    await m.saved();
    expect(box().value).toBe('400');
    enter(box(), '');
    await m.saved();
    expect(sectionDefaults(s).struct_scale).toBe(4);
    expect(box().value).toBe('400');
  });
  it('a setting that could not be saved is put back', async () => {
    const { p, s, m, box } = await open();
    const was = JSON.stringify(sectionDefaults(s));
    vi.spyOn(p, 'saveSection').mockRejectedValueOnce(new SiProjectError('section.json is in use.'));
    enter(box(), '200');
    await m.saved();
    expect(flashes.at(-1)).toBe('section.json is in use.');
    expect(JSON.stringify(sectionDefaults(s))).toBe(was);
  });
});
