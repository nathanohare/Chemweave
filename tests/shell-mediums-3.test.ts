// @vitest-environment jsdom
//
// The library, embedded files, windows and pictures: one describe for each Fixed line of changes/shell-mediums-3.md, in its
// order. The drawings, names and numbers are made here, to check what the program does with them.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [], registerBundledFonts: () => undefined }));

import { Doc, type Contents } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { newDiagram } from '../src/design/diagrams';
import * as newman from '../src/design/newman';
import type { EnergyData } from '../src/design/energy';
import { targetKey, type Anim } from '../src/deck/animation';
import { blankRef } from '../src/document/references';
import { readCdxml } from '../src/io/cdxml';
import { writeCdxml } from '../src/io/cdxml-write';
import { emptyLibrary, libraryText, type LibReference } from '../src/library/library';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { pictureDpi } from '../src/preflight';
import type { Checked } from '../src/recognise/check';
import type { ReadResult } from '../src/recognise/reader';
import { dataUrl } from '../src/render/images';
import type { Item } from '../src/render/vector';
import { AnimationUI } from '../src/ui/animation-ui';
import { askDiagram } from '../src/ui/diagram-dialog';
import { askEnergy } from '../src/ui/energy-dialog';
import { FeedbackDialog } from '../src/ui/feedback-dialog';
import { openReview } from '../src/ui/import-review';
import { rGroupGrid } from '../src/ui/rgroup-grid';
import * as watch from '../src/ui/watch-object-file';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  (globalThis as { ImageData?: unknown }).ImageData ??= class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
  Element.prototype.scrollIntoView ??= function () {};
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show = dlg.showModal;
  dlg.close = function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});
beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { vi.useRealTimers(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const noop = () => undefined;
const button = (at: ParentNode, name: string) => [...at.querySelectorAll('button')].find((b) => b.textContent!.trim() === name)!;
const chain = (): Contents => { const d = new Doc(); d.edit('chain', () => { d.addBond(d.addAtom(0, 0).id, d.addAtom(12, 7).id); }); return d.contents(); };

/** A library's folder, in memory. */
function folder(references: LibReference[], pdfs: Record<string, string> = {}): LibraryPlace & { files: Map<string, Uint8Array>; refs: () => LibReference[] } {
  const files = new Map(Object.entries(pdfs).map(([k, v]) => [k, new TextEncoder().encode(v)]));
  let text: string | null = libraryText({ ...emptyLibrary(), references });
  return {
    files, refs: () => (JSON.parse(text!) as { references: LibReference[] }).references,
    read: async () => text, write: async (t: string) => { text = t; },
    readFile: async (n: string) => files.get(n) ?? null, writeFile: async (n: string, b: Uint8Array) => { files.set(n, b); }, removeFile: async (n: string) => { files.delete(n); },
    where: async () => 'Example Lab', filePath: async () => null,
  } as never;
}
const ref = (id: string, more: Partial<LibReference> = {}): LibReference => ({ ...blankRef('article', id), title: `Title ${id}`, added: 1, modified: 1, ...more });

describe('moving the library when a PDF is already gone from its old place', () => {
  it('says which PDFs could not come along', async () => {
    const here = folder([ref('r-1', { pdf: 'one.pdf' }), ref('r-2', { pdf: 'two.pdf' })], { 'one.pdf': '%PDF-1 one' }), there = folder([]);
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    const note = await lib.moveTo(there);
    // (by its reference's title: the files are named by Chemweave)
    expect(note).toContain('“Title r-2”');
    expect(note).not.toContain('Title r-1');
    expect(there.files.has('one.pdf')).toBe(true);
  });
});

describe('moving the library onto one whose record of the reference is newer', () => {
  it('keeps the PDF from here as well as the newer details from there', async () => {
    // (a program that marks up a PDF saves its changes at the end)
    const other = '%PDF-1 as downloaded\n%%EOF\n', long = `${other}1 0 obj a note endobj\n%%EOF\n`;
    const here = folder([ref('r-1', { pdf: 'one.pdf', modified: 5 })], { 'one.pdf': long }), there = folder([ref('r-1', { pdf: 'one.pdf', modified: 9, title: 'Corrected title' })], { 'one.pdf': other });
    const lib = new Library(here, 1e6, 1e9);
    await lib.load();
    await lib.moveTo(there);
    const texts = [...there.files.values()].map((b) => new TextDecoder().decode(b));
    expect(texts).toContain(long);
    expect(texts).toContain(other);
    expect(there.refs().map((r) => r.title)).toEqual(['Corrected title']);
  });
});

describe('saves of an embedded file as its tab closes', () => {
  it('a slow earlier save does not hide that a later one failed', async () => {
    const answers: ((v: boolean) => void)[] = [];
    const last = watch.lastSave(() => new Promise<boolean>((r) => answers.push(r)));
    void last.put(new Uint8Array([1]));
    void last.put(new Uint8Array([2]));
    answers[1](false);
    await tick();
    answers[0](true);
    await tick();
    expect(last.missed()).toBe(true);
    const good = last.put(new Uint8Array([3]));
    answers[2](true);
    expect(await good).toBe(true);
    expect(last.missed()).toBe(false);
  });
  it('waits for a file deleted a moment before the new one takes its name', async () => {
    vi.useFakeTimers();
    let now = 's1';
    const got: number[] = [];
    const stop = watch.watchObjectFile({ stamp: async () => now, read: async () => new Uint8Array(7), changed: (b) => { got.push(b.length); }, alive: () => true }, 's1');
    await vi.advanceTimersByTimeAsync(2 * watch.WATCH_EVERY_MS);
    now = '';
    // (the tab goes once closing has what it waited for, and the watch with it)
    void watch.bringInObjectSaves().then(stop);
    await vi.advanceTimersByTimeAsync(2500);
    now = 's2';
    await vi.advanceTimersByTimeAsync(5000);
    expect(got).toEqual([7]);
  });
});

describe('text changed in the Send Feedback window while it is being sent', () => {
  it.each([false, true])('is kept for the next report, and the window says so (an earlier draft waiting: %s)', async (waiting) => {
    let answer: (v: { number: number; visibility: 'private' }) => void = noop;
    const w = new FeedbackDialog({
      openWebPage: noop, copyText: async () => undefined, about: () => ({ Version: '1' }), pagePicture: () => null, relay: 'https://relay.example',
      send: () => new Promise((r) => { answer = r; }),
    } as never);
    if (waiting) {
      w.open('idea');
      const first = document.querySelector<HTMLDialogElement>('dialog.feedback-dialog')!;
      first.querySelector<HTMLInputElement>('input[type=text]')!.value = 'Add a ring tool';
      button(first, 'Close').click();
    }
    w.open('problem', waiting ? { title: 'Error' } : undefined);
    const d = document.querySelector<HTMLDialogElement>('dialog.feedback-dialog')!, title = d.querySelector<HTMLInputElement>('input[type=text]')!;
    title.value = 'Wedge flips';
    d.querySelector('form')!.requestSubmit();
    await tick();
    title.value = 'Wedge flips when pasted';
    answer({ number: 7, visibility: 'private' });
    await tick();
    expect(d.textContent).toContain('What you changed while it was being sent is not in it');
    if (waiting) button(d, 'Send Another').click(); else { d.close(); w.open('problem'); }
    const next = [...document.querySelectorAll<HTMLDialogElement>('dialog.feedback-dialog[open]')].at(-1)!;
    expect(next.querySelector<HTMLInputElement>('input[type=text]')!.value).toBe(waiting ? 'Add a ring tool' : 'Wedge flips when pasted');
    if (waiting) expect(next.querySelector('textarea')!.value).toContain('Wedge flips when pasted');
  });
  it('does not go into an earlier draft that is for everyone without making that private', async () => {
    let answer: (v: { number: number; visibility: 'private' }) => void = noop;
    const w = new FeedbackDialog({
      openWebPage: noop, copyText: async () => undefined, about: () => ({ Version: '1' }), pagePicture: () => null, relay: 'https://relay.example',
      send: () => new Promise((r) => { answer = r; }),
    } as never);
    w.open('idea');
    const first = document.querySelector<HTMLDialogElement>('dialog.feedback-dialog')!;
    first.querySelector<HTMLInputElement>('input[type=text]')!.value = 'Add a ring tool';
    first.querySelector<HTMLButtonElement>('[data-vis="public"]')!.click();
    button(first, 'Close').click();
    w.open('problem', { title: 'Error' });
    const d = document.querySelector<HTMLDialogElement>('dialog.feedback-dialog')!, title = d.querySelector<HTMLInputElement>('input[type=text]')!;
    title.value = 'Wedge flips';
    d.querySelector('form')!.requestSubmit();
    await tick();
    title.value = 'Wedge flips when pasted';
    answer({ number: 7, visibility: 'private' });
    await tick();
    expect(d.textContent).toContain('it is now set to be private');
    button(d, 'Send Another').click();
    const next = [...document.querySelectorAll<HTMLDialogElement>('dialog.feedback-dialog[open]')].at(-1)!;
    expect(next.querySelector('[data-vis="public"]')!.getAttribute('aria-checked')).toBe('false');
    expect(next.querySelector('[data-vis="private"]')!.getAttribute('aria-checked')).toBe('true');
  });

  it('stays out of a window opened after it was closed, when the reply comes late', async () => {
    let answer: (v: { number: number; visibility: 'private' }) => void = noop;
    const w = new FeedbackDialog({
      openWebPage: noop, copyText: async () => undefined, about: () => ({ Version: '1' }), pagePicture: () => null, relay: 'https://relay.example',
      send: () => new Promise((r) => { answer = r; }),
    } as never);
    const shown = () => [...document.querySelectorAll<HTMLDialogElement>('dialog.feedback-dialog')].at(-1)!, field = () => shown().querySelector<HTMLInputElement>('input[type=text]')!;
    w.open('problem');
    field().value = 'Wedge flips';
    shown().querySelector('form')!.requestSubmit();
    await tick();
    field().value = 'Wedge flips, for my notes';
    button(shown(), 'Close').click();
    await tick();
    w.open('idea');
    field().value = 'Add a ring tool';
    shown().querySelector<HTMLButtonElement>('[data-vis="public"]')!.click();
    button(shown(), 'Close').click();
    await tick();
    answer({ number: 7, visibility: 'private' });
    await tick();
    w.open('idea');
    expect(field().value).toBe('Add a ring tool');
  });
});

describe('an R-group table pasted with two headings that read alike', () => {
  it('keeps both columns', () => {
    const g = rGroupGrid(['R1', 'R2'], []);
    document.body.append(g.el);
    const box = g.el.querySelector<HTMLInputElement>('input[aria-label="Compound 1 R1"]')!;
    const e = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => 'R1\tR¹\tR2\nMe\tEt\tCl\nBn\tPh\tBr' } });
    box.dispatchEvent(e);
    const values = [...g.el.querySelectorAll<HTMLInputElement>('input')].map((i) => i.value);
    for (const v of ['Me', 'Et', 'Cl', 'Bn', 'Ph', 'Br']) expect(values).toContain(v);
    expect(g.el.querySelector<HTMLInputElement>('input[aria-label="Compound 1 R1"]')!.value).toBe('Me');
  });
});

describe('a SMILES typed for a picture still being read, then cleared', () => {
  it('can’t be ticked and placed any more', async () => {
    let fail: (e: Error) => void = noop;
    const place = vi.fn(async () => true);
    openReview({
      title: 'Import Structures', note: '', tickDoubtful: false,
      found: [{ where: 'p1', pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } }],
      read: () => new Promise((_r, no) => { fail = no; }),
      check: async (r: ReadResult) => { const doc = new Doc(); doc.edit('b', () => doc.addAtom(0, 0)); return { doc, smiles: r.kind === 'smiles' ? r.smiles : '?', problems: [], molblock: null } as unknown as Checked; },
      typed: (smiles: string) => ({ kind: 'smiles', smiles, note: '', ms: 0 }),
      place,
    } as unknown as Parameters<typeof openReview>[0]);
    await tick();
    const d = [...document.querySelectorAll('dialog')].at(-1)!, box = d.querySelector<HTMLInputElement>('.import-smiles')!, tickBox = d.querySelector<HTMLInputElement>('.import-row input[type=checkbox]')!;
    const type = async (v: string) => { box.value = v; box.dispatchEvent(new Event('change', { bubbles: true })); await tick(); };
    await type('CCO');
    await type('');
    expect(tickBox.disabled).toBe(true);
    fail(new Error('unreadable'));
    await tick();
    expect([tickBox.checked && !tickBox.disabled, place.mock.calls.length]).toEqual([false, 0]);
  });
});

describe('OK pressed while a structure is still being read, then more work in the window', () => {
  const open = async () => {
    const answers: ((c: unknown) => void)[] = [];
    let closed = false;
    const got = askDiagram(newDiagram('process', 'Reactant\nProduct'), {
      preview: () => '', scale: 1, structures: {},
      structureHooks: { edit: async () => null, paste: () => new Promise<Contents>((r) => { answers.push(r as never); }), fromText: async () => ({ error: 'none' }), thumb: noop },
    }).then(() => { closed = true; });
    const d = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    const paste = async (i: number) => {
      d.querySelectorAll<HTMLButtonElement>('.dg-struct-btn')[i].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      button(d.querySelector('.popup-menu')!, 'Paste Structure').click();
      await tick();
    };
    return { d, got, paste, answers, closed: () => closed, ok: async () => { d.querySelector('form')!.requestSubmit(); await tick(); } };
  };
  it('asks again before it goes on without the structure', async () => {
    const w = await open();
    await w.paste(0);
    await w.ok();
    expect(w.d.textContent).toContain('A structure is still being read.');
    const field = w.d.querySelector<HTMLElement>('form [role=textbox]')!;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(w.d.textContent).not.toContain('A structure is still being read.');
    await tick(650);
    await w.ok();
    expect(w.closed()).toBe(false);
    w.d.querySelector<HTMLButtonElement>('form button[type=button]:not([data-act=cancel], [disabled])')!.click();
    await tick(650);
    await w.ok();
    expect(w.closed()).toBe(false);
    // (lines pasted in, an item dragged, and a menu, which stands beside the form)
    for (const kind of ['paste', 'drop', 'menu']) {
      await tick(650);
      const now = w.d.querySelector<HTMLElement>('form [role=textbox]')!;
      if (kind === 'menu') {
        w.d.querySelectorAll<HTMLButtonElement>('.dg-struct-btn')[1].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
        w.d.querySelector<HTMLButtonElement>('.popup-menu button:not([disabled])')!.click();
      } else now.dispatchEvent(new Event(kind, { bubbles: true, cancelable: true }));
      await w.ok();
      expect([kind, w.closed()]).toEqual([kind, false]);
    }
  }, 20_000);
  it('and of two structures that come in together, the first is not taken for the last', async () => {
    const w = await open();
    await w.paste(0);
    await w.paste(1);
    await w.ok();
    w.answers[0](chain());
    w.answers[1]({ error: 'The clipboard has no structure.' });
    await tick();
    expect(w.d.textContent).not.toContain('The structure was added.');
    expect(w.d.textContent).toContain('The clipboard has no structure.');
  });
});

describe('lines pasted into the Energy Diagram window with remarks beside the energies', () => {
  it('make no pathway without an energy, and say what was left out', async () => {
    // no source needed: made-up energies
    const data = { paths: [{ name: 'A', color: '#000000', points: [{ label: 'SM', g: 0 }, { label: 'TS', g: 1 }] }] } as unknown as EnergyData;
    const got = askEnergy(data, { w: 300, h: 180 });
    await tick();
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].at(-1)!;
    const e = Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => 'SM\t0\treference\t\nTS\t12\tnot confirmed\t-\nP\t-4\tisolated\t' } });
    d.querySelector('.energy-table tbody tr [data-l]')!.dispatchEvent(e);
    expect(d.querySelector('.energy-import-note')!.textContent).toBe('Text with no energies beside it was left out of what you pasted: a pathway needs an energy.');
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect((await got)!.paths.map((p) => p.points.map((x) => x.g))).toEqual([[0, 12, -4]]);
  });

  it('leave the next pathway’s energies as they are; names with no energies yet make one', async () => {
    // no source needed: made-up energies
    const point = (label: string, g: number) => ({ label, g });
    const open = async (paths: unknown[], text: string) => {
      const got = askEnergy({ paths } as unknown as EnergyData, { w: 300, h: 180 });
      await tick();
      const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].at(-1)!;
      d.querySelector('.energy-table tbody tr [data-l]')!.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => text } }));
      const cells = [...d.querySelectorAll<HTMLInputElement>('.energy-table tbody [data-l="1"]')].map((x) => (x.value ?? x.textContent));
      d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      return { cells, said: d.querySelector('.energy-import-note')!.textContent, got };
    };
    const A = { name: 'A', color: '#000000', points: [point('SM', 0), point('TS', 1)] }, B = { name: 'B', color: '#ff0000', points: [point('b1', 3), point('b2', 4)] };
    const two = await open([A, B], 'SM\t0\treference\t\nTS\t12\tnot confirmed\t-');
    expect((await two.got)!.paths.map((p) => p.points.map((x) => [x.label, x.g]))).toEqual([[['SM', 0], ['TS', 12]], [['b1', 3], ['b2', 4]]]);
    expect(two.said).toMatch(/was left out/);
    // ("n.d." for every energy says that there are none: the old ones go)
    const none = await open([A, B], 'SM\t0\tb1\tn.d.\nTS\t12\tb2\t-');
    expect((await none.got)?.paths.flatMap((p) => p.points.map((x) => x.g)) ?? []).not.toContain(3);
    expect((await open([A], 'SM\t\tSM-cat\t\nTS\t\tTS-cat\t')).cells).toHaveLength(2);
  });
});

describe('the Animation Painter with an animation that its own object sets off', () => {
  it('gives each object on another slide its own click', () => {
    const doc = new Doc();
    const [a, b, c] = ['A', 'B', 'C'].map((t, i) => doc.edit('a', () => doc.addCaption({ x: 10, y: 10 + 70 * i, runs: [{ text: t }], justify: 'left' })));
    const from = { sel: { atoms: new Set(), bonds: new Set(), captions: new Set([a.id]), arrows: new Set(), shapes: new Set() }, kind: 'caption' };
    const own = { target: { kind: 'caption', id: a.id }, trigger: { kind: 'caption', id: a.id }, effect: 'fade', start: 'click', duration: 0.5, delay: 0 } as unknown as Anim;
    const setAnims = vi.fn();
    const sel = { atoms: new Set(), bonds: new Set(), captions: new Set([b.id, c.id]), arrows: new Set(), shapes: new Set() };
    const fake = { painter: { anims: [own], from, slide: {}, sticky: false }, hooks: { deck: () => ({ current: {} }), doc: () => doc, selection: () => sel }, anims: () => [], setAnims, stopPainter: noop };
    expect((AnimationUI.prototype as unknown as { paint(): boolean }).paint.call(fake)).toBe(true);
    const made = setAnims.mock.calls[0][0] as Anim[];
    expect(made.map((x) => [targetKey(x.trigger!) === targetKey(x.target), x.start])).toEqual([[true, 'click'], [true, 'click']]);
  });
});

describe('a caption put over a Newman projection', () => {
  it('stays when the structure is changed after the file was opened again', () => {
    const d = new Doc();
    let c1 = 0, c2 = 0, x = 0;
    d.edit('Draw', () => { c1 = d.addAtom(100, 100, 6).id; c2 = d.addAtom(114, 100, 6).id; x = d.addAtom(121, 112, 17).id; d.addBond(c1, c2); d.addBond(c2, x); });
    const g = (label: string, angle: number) => ({ label, angle } as newman.NewmanData['front'][number]);
    d.edit('Newman', () => newman.putNewman(d, plainMeasure(d), {
      kind: 'newman', front: [g('H', 0), g('H', 120), g('H', 240)], back: [g('H', 60), g('Cl', 180), g('H', 300)], turn: 0, conformer: 0, source: 'stable', look: structuredClone(newman.NEWMAN_LOOK),
      link: { atoms: [c1, c2, x], front: c1, back: c2, key: newman.structureKey(d, [c1, c2, x]) },
    }, { x: 300, y: 100 }));
    const change = (o: Doc) => {
      const cl = [...o.atoms.values()].find((a) => a.z === 17)!, was = structuredClone(cl);
      o.edit('Element', () => o.updateAtom(cl.id, { z: 35 }));
      let again: number[] = [];
      o.edit('Draw Again', () => { again = newman.refitNewman(o, new Map([['a' + cl.id, was]])); });
      return again;
    };
    // (with nothing over it, it is drawn again as before)
    expect(change(readCdxml(writeCdxml(d)).doc)).toHaveLength(1);
    const f = [...d.shapes.values()].find((s) => s.newman)!;
    d.edit('Note', () => d.addCaption({ x: (f.x1 + f.x2) / 2, y: (f.y1 + f.y2) / 2, runs: [{ text: '1' }] }));
    // (a file with no list of what the frame holds, as another program can leave it: the frame takes what lies inside it)
    const unlisted = (q: Doc) => readCdxml(writeCdxml(q).replace(/<objecttag\b[^>]*Name="Chem Illustrator settings"[^>]*\/>/g, '')).doc;
    const o = unlisted(d);
    expect(change(o)).toEqual([]);
    expect(newman.heldNewman(o)).toHaveLength(1);
    expect(newman.heldNewman(readCdxml(writeCdxml(o)).doc)).toHaveLength(1);
  });
  it('is not taken for a part of it by a file opened and saved with the projection still to be drawn again, which also keeps its name and Hide', () => {
    const d = new Doc();
    let c1 = 0, c2 = 0;
    d.edit('Draw', () => { c1 = d.addAtom(100, 100, 6).id; c2 = d.addAtom(114, 100, 6).id; d.addBond(c1, c2); });
    const g = (label: string, angle: number) => ({ label, angle } as newman.NewmanData['front'][number]);
    d.edit('Newman', () => newman.putNewman(d, plainMeasure(d), {
      kind: 'newman', front: [g('H', 0), g('H', 120), g('H', 240)], back: [g('H', 60), g('H', 180), g('H', 300)], turn: 0, conformer: 0, source: 'stable', look: structuredClone(newman.NEWMAN_LOOK),
      link: { atoms: [c1, c2], front: c1, back: c2, key: newman.structureKey(d, [c1, c2]) },
    }, { x: 300, y: 100 }));
    const f = [...d.shapes.values()].find((s) => s.newman)!, held = f.frame!.captions.length;
    d.edit('Note', () => { d.addCaption({ x: (f.x1 + f.x2) / 2, y: (f.y1 + f.y2) / 2, runs: [{ text: '1' }] }); d.updateShape(f.id, { name: 'Ethane', hidden: true }); });
    d.edit('Element', () => d.updateAtom(c2, { z: 7 }));
    const twice = readCdxml(writeCdxml(readCdxml(writeCdxml(d)).doc)).doc, s = [...twice.shapes.values()].find((x) => x.newman)!;
    expect([s.frame!.captions.length, s.name, s.hidden]).toEqual([held, 'Ethane', true]);
  });
});

/** A PNG's header with this size: all that is read of it. */
const png = (w: number, h: number) => {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h);
  b.set([8, 2], 24);
  return dataUrl(b, 'image/png');
};
const picture = (src: string) => ({ kind: 'image', src, x: 0, y: 0, w: 144, h: 72, px: { w: 192, h: 96 } }) as Extract<Item, { kind: 'image' }>;
const svg = (inside: string, box = 'viewBox="0 0 200 100"') => dataUrl(new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" width="192" height="96" ${box}>${inside}</svg>`), 'image/svg+xml');

describe('the journal check of a drawing with a photo in it', () => {
  it('goes by the photo’s own pixels, at the size it is drawn', () => {
    // 1200 pixels over 2 inches, the whole width
    expect(pictureDpi(picture(svg(`<image width="200" height="100" href="${png(1200, 600)}"/>`)), 1)).toBeCloseTo(600, 5);
    // over a quarter of the width, by a group's scale and its own
    expect(pictureDpi(picture(svg(`<g transform="translate(9 9) scale(0.5)"><rect width="9" height="9"/><image transform="matrix(0.5 0 0 0.5 3 3)" width="200" height="100" xlink:href="${png(1200, 600)}"/></g>`)), 1)).toBeCloseTo(2400, 4);
    // the coarsest of two, printed at half size; without a viewBox its units are its pixels
    expect(pictureDpi(picture(svg(`<image width="200" height="100" href="${png(100, 50)}"/><image width="20" height="10" href="${png(100, 50)}"/>`)), 0.5)).toBeCloseTo(100, 5);
    expect(pictureDpi(picture(svg(`<image width="192" height="96" href="${png(1200, 600)}"/>`, '')), 1)).toBeCloseTo(600, 5);
    // a crop shows half as many of its pixels over the same width
    expect(pictureDpi({ ...picture(svg(`<image width="200" height="100" href="${png(1200, 600)}"/>`)), crop: { l: 0.25, t: 0, r: 0.25, b: 0 } }, 1)).toBeCloseTo(300, 5);
    // one written in a comment isn't there, nor is a fill of one color a photo
    expect(pictureDpi(picture(svg(`<!-- <image width="200" height="100" href="${png(100, 50)}"/> --><path d="M0 0L9 9"/>`)), 1)).toBeNull();
    expect(pictureDpi(picture(svg(`<image width="200" height="100" href="${png(1, 1)}"/>`)), 1)).toBeNull();
  });

  it('goes by the lower of across and down, and by where a photo is drawn', () => {
    const dpi = (inside: string, more = {}) => pictureDpi({ ...picture(svg(inside)), ...more }, 1), photo = png(1200, 600);
    const image = (more: string) => `<image ${more} href="${photo}"/>`;
    // stretched down only: 600 pixels over 10 inches
    expect(dpi(image('width="200" height="100" preserveAspectRatio="none"'), { h: 720 })).toBeCloseTo(60, 5);
    // drawn by reference, from an image and from a group; one never drawn, and one hidden, count for nothing
    expect(dpi(`<defs>${image('id="a" width="20" height="10"')}</defs><use href="#a" transform="scale(10)"/>`)).toBeCloseTo(600, 5);
    expect(dpi(`<defs><g id="g" transform="scale(0.5)">${image('width="200" height="100"')}</g></defs><g transform="scale(0.5)"><use xlink:href="#g"/></g>`)).toBeCloseTo(2400, 4);
    expect(dpi(`<defs>${image('width="2000" height="1000"')}</defs>${image('width="2000" height="1000" display="none"')}${image('width="200" height="100"')}`)).toBeCloseTo(600, 5);
    // a picture in the picture, with a scale of its own
    expect(dpi(`<svg width="200" height="100" viewBox="0 0 20 10">${image('width="20" height="10"')}</svg>`)).toBeCloseTo(600, 5);
    // sizes in percent, or none; a > in a value
    expect(dpi(image('width="100%" height="100%"'))).toBeCloseTo(600, 5);
    expect(dpi(`<g transform="scale(0.1)">${image('')}</g>`)).toBeCloseTo(1000, 4);
    expect(dpi(`<g data-x="1>0" transform="scale(0.5)">${image('width="200" height="100"')}</g>`)).toBeCloseTo(1200, 4);
  });

  it('reads sizes in inches and millimeters, and a photo in an SVG picture inside', () => {
    const dpi = (inside: string) => pictureDpi(picture(svg(inside)), 1), photo = png(1200, 600);
    // (96 pixels to the inch: CSS Values and Units 4, 6.2; the whole width is 2 inches and 200 units)
    for (const [w, h] of [['1in', '0.5in'], ['25.4mm', '12.7mm'], ['1in', '']]) expect([w, dpi(`<image width="${w}" height="${h}" href="${photo}"/>`)]).toEqual([w, expect.closeTo(1250, 4)]);
    // one side in a unit that isn't known here is not worked out from the other: the drawing's own size counts, 96 to the inch
    expect(dpi(`<image width="10vw" height="50" href="${photo}"/>`)).toBeCloseTo(96, 5);
    // and it is not hidden by another whose size is known, nor hides one that is too coarse
    const fine = `<image width="200" height="100" href="${photo}"/>`, coarse = `<image width="200" height="100" href="${png(120, 60)}"/>`;
    for (const odd of ['width="1em" height="1em"', 'width="9" height="9" style="transform: scale(9)"']) {
      expect(dpi(`${fine}<image ${odd} href="${photo}"/>`)).toBeCloseTo(96, 5);
      expect(dpi(`${coarse}<image ${odd} href="${photo}"/>`)).toBeCloseTo(60, 5);
    }
    const inner = (inside: string) => `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20">${inside}</svg>`)}`;
    expect(dpi(`<image width="200" height="100" href="${inner(`<image width="40" height="20" href="${photo}"/>`)}"/>`)).toBeCloseTo(600, 4);
    expect(dpi(`<image width="200" height="100" href="${inner('<path d="M0 0L9 9"/>')}"/>`)).toBeNull();
  });

  it('is quick for a picture made to have photos under thousands of names', () => {
    const named = '<g id="a">'.repeat(60) + `<image width="9" height="9" href="${png(9, 9)}"/>`.repeat(30_000) + '</g>'.repeat(60);
    const unnamed = '<g>'.repeat(60) + '<use href="#a"/>' + '<image width="9" height="9"/>'.repeat(30_000) + '</g>'.repeat(60);
    const at = performance.now();
    expect(pictureDpi(picture(svg(named)), 1)).toBeGreaterThan(0);
    expect(pictureDpi(picture(svg(named.replace('<image', '<use href="#a"/><image'))), 1)).toBeCloseTo(96, 5);
    expect(pictureDpi(picture(svg(unnamed)), 1)).toBeCloseTo(96, 5);
    expect(performance.now() - at).toBeLessThan(6000);
  });
});

describe('the journal check of a drawing that keeps photos aside', () => {
  const dpi = (inside: string) => pictureDpi(picture(svg(inside)), 1), image = (more: string) => `<image ${more} href="${png(1200, 600)}"/>`;
  it('goes by the photo where it also has a pattern of lines', () => {
    const hatch = '<pattern id="h" width="4" height="4"><path d="M0 0L4 4"/></pattern>', used = `${image('id="a" width="200" height="100"')}</defs><use href="#a"/>`;
    expect(dpi(`<defs>${hatch}${used}`)).toBeCloseTo(600, 5);
    // a photo in the pattern itself, there or by reference, is drawn at a size that isn't known, where something is filled with it
    for (const inside of [image('width="20" height="10"'), '<use href="#a"/>']) {
      expect(dpi(`<defs><pattern id="h">${inside}</pattern>${used}<rect fill="url(#h)" width="9" height="9"/>`)).toBeCloseTo(96, 5);
      expect(dpi(`<defs><pattern id="h">${inside}</pattern>${used}`)).toBeCloseTo(600, 5);
    }
    // one that a line's end or a mask draws by reference counts, as before
    for (const [tag, by] of [['marker', 'marker-end'], ['mask', 'mask']]) expect(dpi(`<defs><${tag} id="h"><use href="#a"/></${tag}>${image('id="a" width="200" height="100"')}</defs><path d="M0 0L9 9" ${by}="url(#h)"/>`), tag).toBeCloseTo(600, 5);
  });
  it('counts one asked for by a group kept aside only where that group is drawn', () => {
    const defs = `<defs>${image('id="a" width="200" height="100"')}<g id="g" transform="scale(2)"><use href="#a" transform="scale(0.5)"/></g></defs>`;
    expect(dpi(`${defs}<path d="M0 0L9 9"/>`)).toBeNull();
    expect(dpi(`${defs}<use href="#g"/>`)).toBeCloseTo(600, 4);
    expect(dpi(`${defs}<use href="#g" transform="scale(0.5)"/>`)).toBeCloseTo(1200, 4);
    // an <svg> kept aside is drawn at the size its use gives (SVG 2, 5.5), its photo there or asked for in it
    for (const inside of [image('width="20" height="10"'), '<use href="#s"/>']) {
      const aside = `<defs>${image('id="s" width="20" height="10"')}<svg id="v" width="200" height="100" viewBox="0 0 20 10">${inside}</svg><g id="w"><use href="#v" width="400" height="200"/></g></defs>`;
      for (const [use, is] of [['<use href="#v"/>', 600], ['<use href="#v" width="400" height="200"/>', 300], ['<use href="#v" width="800" height="50"/>', 1200], ['<use href="#w"/>', 300]] as const) expect(dpi(aside + use), use).toBeCloseTo(is, 4);
    }
    // groups that ask for each other, and ones made to be drawn millions of times, end
    expect(dpi(`<defs>${image('id="a" width="200" height="100"')}<g id="p"><use href="#q"/></g><g id="q"><use href="#p"/><use href="#a"/></g></defs><use href="#p"/>`)).toBeCloseTo(600, 5);
    // a chain of more than are followed isn't told; letters used thousands of times are no photos
    const chain = Array.from({ length: 25 }, (_, i) => `<g id="g${i + 1}"><use href="#g${i}"/></g>`).join('');
    expect(dpi(`<defs><g id="g0">${image('width="200" height="100"')}</g>${chain}</defs><use href="#g25"/>`)).toBeCloseTo(96, 5);
    const letters = Array.from({ length: 5 }, (_, i) => `<g id="t${i + 1}">${`<use href="#t${i}"/>`.repeat(12)}</g>`).join('');
    expect(dpi(`<defs><path id="t0" d="M0 0L4 4"/>${letters}</defs><use href="#t5"/>${image('width="200" height="100"')}`)).toBeCloseTo(600, 5);
    expect(dpi(`<g id="layer">${'<use href="#m"/>'.repeat(25_000)}${image('width="200" height="100"')}</g><a href="#layer"/>`)).toBeCloseTo(600, 5);
    const many = Array.from({ length: 15 }, (_, i) => `<g id="g${i + 1}">${`<use href="#g${i}"/>`.repeat(9)}</g>`).join(''), at = performance.now();
    expect(dpi(`<defs><g id="g0">${image('width="200" height="100"')}</g>${many}</defs><use href="#g15"/>`)).toBeCloseTo(96, 5);
    expect(performance.now() - at).toBeLessThan(3000);
  });
});

describe('the journal check of a Windows metafile', () => {
  it('of lines alone gives it no resolution', () => {
    // an EMF of a header, a line and its end ([MS-EMF] 2.3.4.2, 2.3.5.24, 2.3.5.13, 2.3.4.1)
    const b = new Uint8Array(108 + 16 + 16 + 20), v = new DataView(b.buffer);
    const put = (at: number, ...n: number[]) => n.forEach((x, i) => v.setInt32(at + 4 * i, x, true));
    put(0, 1, 108, 0, 0, 192, 96, 0, 0, 5080, 2540, 0x464d4520, 0x10000, b.length, 4, 1, 0, 0, 0, 1920, 1080, 508, 286);
    put(108, 27, 16, 0, 0, 54, 16, 192, 96, 14, 20, 0, 16, 20);
    expect(pictureDpi(picture(dataUrl(b, 'image/x-emf')), 1)).toBeNull();
  });
});
