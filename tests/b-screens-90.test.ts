// @vitest-environment jsdom
//
// Low findings on slides and Canvas screens (nathanohare/chemweavecoordinators#2585 to #2588): ink on pages, sheets and
// slides, Convert Ink with AI, Import Structures, the Compound Library, the journal check, Zotero and Animate Reaction.

import { beforeAll, describe, expect, it, vi } from 'vitest';

const ask = vi.hoisted(() => ({ answer: '' }));
vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
vi.mock('../src/ai/link', async (real) => ({ ...(await real<object>()), aiAsk: async () => ask.answer }));
import { DEFAULT_AI } from '../src/ai/link';
import { molToSmiles, smilesToMol } from '../src/cli/engine';
import { inkClipHtml, inkFromClip } from '../src/design/ink-clip';
import { defaultInkLooks, type Stroke } from '../src/design/ink';
import type { EnergyData } from '../src/design/energy';
import { fetchZotero } from '../src/library/online';
import { Doc } from '../src/model';
import { buildSteps, DEFAULT_TIMING, planOf } from '../src/morph/clip';
import { SchemeClip } from '../src/morph/scheme-clip';
import { journalById, preflight } from '../src/preflight';
import type { Checked } from '../src/recognise/check';
import type { ReadResult } from '../src/recognise/reader';
import { recordPicture } from '../src/render/picture';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { AnimateDialog } from '../src/ui/animate-dialog';
import { CompoundLibraryWindow } from '../src/ui/compound-library';
import { askEnergy } from '../src/ui/energy-dialog';
import { openReview } from '../src/ui/import-review';
import { openInkReview } from '../src/ui/ink-review';
import { PageInk, type InkPens, type PageInkHost, type PageLine } from '../src/ui/page-ink';
import { ShowInk } from '../src/ui/show-ink';

const noop = () => undefined;
const ctx = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : k === 'measureText' ? () => ({ width: 5 }) : noop), set: () => true });
beforeAll(() => {
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  (HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;
  (HTMLElement.prototype as unknown as { scrollIntoView: () => void }).scrollIntoView ??= noop;
  HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,QUJD';
  window.requestAnimationFrame = () => 0;
  (globalThis as { ImageData?: unknown }).ImageData ??= class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
});
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean) => { for (let i = 0; i < 300 && !ok(); i++) await tick(10); expect(ok()).toBe(true); };
const button = (d: ParentNode, text: RegExp) => [...d.querySelectorAll('button')].find((b) => text.test(b.textContent ?? ''))!;

const LINE: Stroke = { tool: 'pen', color: '#e53935', width: 2, pts: [{ x: 200, y: 180 }, { x: 260, y: 200 }] };

/** A page to draw on whose sheet in front can be changed. */
function page() {
  const root = document.createElement('div'), el = document.createElement('div');
  root.append(el);
  document.body.append(root);
  Object.defineProperties(el, { clientWidth: { value: 500 }, clientHeight: { value: 500 } });
  const at: { tool: string; sheet: string } = { tool: 'pen', sheet: 'Sheet1' };
  const lines: PageLine[] = [{ id: 1, width: 2, pts: [{ x: 10, y: 10 }, { x: 60, y: 10 }] }];
  const host = {
    el, ready: () => true, begin: vi.fn(), on: () => true, toPage: (x: number, y: number) => ({ x, y }), toClient: (p: object) => p, scale: () => 1,
    lines: () => lines, page: () => at.sheet, waiting: () => false, add: vi.fn((s: Stroke[]) => s.map((_, i) => 100 + i)), remove: vi.fn(), move: vi.fn(),
    recolor: vi.fn(), lookOf: () => ({ pen: 'pen' as const, look: { color: '#e53935', width: 2, transparency: 0 } }), preview: vi.fn(), zoom: vi.fn(),
  };
  const pens = { tool: () => at.tool, always: () => null, look: (p: 'pen' | 'highlighter') => defaultInkLooks()[p], snap: () => false, stop: vi.fn(), changed: vi.fn(), read: vi.fn(async () => inkClipHtml([LINE])) };
  const ink = new PageInk(host as unknown as PageInkHost, pens as unknown as InkPens);
  const send = (type: string, x: number, y: number) => el.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, bubbles: true, cancelable: true }), { pointerId: 1, pointerType: 'mouse' }));
  return { at, host, pens, ink, send };
}

describe('ink far down a sheet', () => {
  it('can be pasted after it is cut there', () => {
    // (a sheet has 1,048,576 rows, 15 pt tall unless changed)
    const far = { ...LINE, pts: [{ x: 10, y: 1_048_000 * 15 }, { x: 40, y: 1_048_000 * 15 + 9 }] };
    expect(inkFromClip(inkClipHtml([far]))?.[0].pts).toEqual(far.pts);
    expect(inkFromClip(inkClipHtml([{ ...far, pts: [{ x: 0, y: 1e12 }] }]))).toBeNull();
  });
});

describe('a pen or eraser held down while another sheet comes to the front', () => {
  it('draws, erases and moves nothing on that sheet', () => {
    const t = page();
    t.send('pointerdown', 100, 100);
    t.send('pointermove', 150, 150);
    t.at.sheet = 'Sheet2';
    t.send('pointermove', 200, 150);
    t.send('pointerup', 200, 150);
    expect(t.host.add).not.toHaveBeenCalled();
    // (let go with no move in between)
    t.send('pointerdown', 100, 100);
    t.at.sheet = 'Sheet3';
    t.send('pointerup', 100, 100);
    expect(t.host.add).not.toHaveBeenCalled();
    t.at.tool = 'eraser';
    t.send('pointerdown', 20, 10);
    t.at.sheet = 'Sheet4';
    t.send('pointerup', 20, 10);
    expect(t.host.remove).not.toHaveBeenCalled();
    // (and the next stroke is drawn as ever)
    t.at.tool = 'pen';
    t.send('pointerdown', 100, 100);
    t.send('pointermove', 150, 150);
    t.send('pointerup', 150, 150);
    expect(t.host.add).toHaveBeenCalledTimes(1);
  });
});

describe('Paste on the ribbon with ink copied in another window', () => {
  it('pastes the ink where the clipboard can be read with nobody asked, and asks for nothing elsewhere', async () => {
    const t = page();
    expect(await t.ink.paste(null)).toBe(false);
    expect(t.pens.read).not.toHaveBeenCalled();
    Object.assign(t.pens, { reads: () => true });
    expect(await t.ink.paste(null)).toBe(true);
    expect(t.host.add).toHaveBeenCalledTimes(1);
    t.pens.read.mockResolvedValue('<b>text</b>');
    expect(await t.ink.paste(null)).toBe(false);
  });
});

describe('the pen and eraser in a slide show that goes on to the next slide', () => {
  const show = () => {
    const root = document.createElement('div'), canvas = document.createElement('canvas'), at = { slide: 0 };
    root.append(canvas);
    document.body.append(root);
    const i = new ShowInk(root, canvas, { slide: () => at.slide, place: () => ({ x: 0, y: 0, k: 1 }) }, false);
    const overlay = root.querySelector<HTMLCanvasElement>('canvas.show-ink')!;
    const send = (type: string, x: number, y = 5) => overlay.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
    const stroke = () => { i.use('pen'); send('pointerdown', 5); send('pointermove', 40); send('pointerup', 40); };
    return { i, at, send, stroke };
  };
  it('erase nothing on the slide that came', () => {
    const t = show();
    t.at.slide = 1;
    t.stroke();
    t.at.slide = 0;
    t.i.use('eraser');
    t.send('pointerdown', 5, 300);
    t.at.slide = 1;
    t.send('pointermove', 20);
    t.send('pointerup', 20);
    expect(t.i.all().get(1)?.length).toBe(1);
  });
  it('end the stroke on the slide it was begun on, with nothing of what was drawn over the next', () => {
    const t = show();
    t.i.use('pen');
    t.send('pointerdown', 5);
    t.send('pointermove', 40);
    t.at.slide = 1;
    t.send('pointermove', 400, 400);
    t.send('pointerup', 400, 400);
    expect(t.i.all().get(1)?.length ?? 0).toBe(0);
    expect(t.i.all().get(0)?.[0].pts.every((p) => p.x < 100)).toBe(true);
  });
});

describe('Convert Ink with AI: two structures read from the same ink', () => {
  const ring = (id: number, x: number) => ({ id, width: 2, pts: Array.from({ length: 25 }, (_, i) => ({ x: x + 20 * Math.cos((i * Math.PI) / 12), y: 50 + 20 * Math.sin((i * Math.PI) / 12) })) });
  const open = async () => {
    const convert = vi.fn<(t: unknown[], ink: number[]) => string | null>(() => null);
    const read = (smiles: string, marks: number[]) => ({ type: 'structure', marks, smiles, sure: true });
    ask.answer = JSON.stringify({ items: [read('c1ccccc1', [1]), read('C1CCCCC1', [1]), read('CCO', [2])] });
    const done = openInkReview({
      lines: [ring(1, 50), ring(2, 250)] as never, prefs: { ...DEFAULT_AI, provider: 'anthropic', model: 'a-model' }, style: new Doc().style,
      chem: { smilesToMol, molToSmiles }, convert, edit: async () => null,
    });
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.ink-review')].pop()!;
    button(d, /^Send$/).click();
    await until(() => d.querySelectorAll('.import-row').length === 3 && !/Checking/.test(d.textContent!));
    return { d, convert, done, ticks: () => [...d.querySelectorAll<HTMLInputElement>('.import-row input[type=checkbox]')] };
  };
  it('Select All takes one of them, the one checked already where there is one', async () => {
    const t = await open();
    button(t.d, /^Select All$/).click();
    expect(t.ticks().map((x) => x.checked)).toEqual([true, false, true]);
    button(t.d, /^Deselect All$/).click();
    t.ticks()[1].click();
    button(t.d, /^Select All$/).click();
    expect(t.ticks().map((x) => x.checked)).toEqual([false, true, true]);
    // (both by hand, where the ink shows both)
    t.ticks()[0].click();
    expect(t.ticks().map((x) => x.checked)).toEqual([true, true, true]);
    button(t.d, /^Cancel$/).click();
    await t.done;
  });
  it('the ink goes with the one chosen, though the other was read from it too', async () => {
    const t = await open();
    button(t.d, /^Deselect All$/).click();
    t.ticks()[0].click();
    button(t.d, /^Replace/).click();
    await t.done;
    expect(t.convert.mock.calls[0][1]).toEqual([1]);
  });
});

describe('Import Structures: a SMILES typed and cleared before the picture is read', () => {
  it('doesn\'t have the picture read twice', async () => {
    let let1 = noop as () => void;
    const read = vi.fn(async (): Promise<ReadResult> => { await new Promise<void>((r) => { let1 = r; }); return { kind: 'smiles', smiles: 'CC', note: '', ms: 0 }; });
    openReview({
      title: 'Import Structures', note: '', tickDoubtful: false, found: [{ where: 'p1', pixels: { width: 1, height: 1, data: new Uint8ClampedArray(4) } as never }], read,
      check: async (r: ReadResult) => { const doc = new Doc(); doc.edit('b', () => doc.addAtom(0, 0)); return { doc, smiles: r.kind === 'smiles' ? r.smiles : '?', problems: [], molblock: null } as unknown as Checked; },
      typed: (smiles: string) => ({ kind: 'smiles', smiles, note: '', ms: 0 }), place: noop,
    } as unknown as Parameters<typeof openReview>[0]);
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.import-review:not(.ink-review)')].pop()!, box = d.querySelector<HTMLInputElement>('.import-smiles')!;
    const type = async (v: string) => { box.value = v; box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('change', { bubbles: true })); await tick(); await tick(); };
    await tick();
    await type('CCO');
    await type('');
    expect(read).toHaveBeenCalledTimes(1);
    let1();
    await until(() => box.value === 'CC');
    d.close();
  });
});

describe('Compound Library: Contains Drawn Structure', () => {
  it('says how many compounds the chemistry engine gave no answer for', async () => {
    const one = (id: string, smiles: string) => ({ id, label: id, name: '', smiles, molfile: '', formula: 'C2H6O', mw: 46, notes: '', tags: [], synonyms: [], files: [], cas: '', added: 1, modified: 1 });
    const lib = { load: async () => undefined, now: { compounds: [one('1', 'CCO'), one('2', 'CCN'), one('3', 'CC')], references: [], collections: [], deleted: {} }, on: () => noop, subscribe: () => noop, onChange: () => noop, problem: '' };
    const w = new CompoundLibraryWindow(lib as never, { flash: noop, selected: async () => [{ smiles: 'CC' }], contains: async () => [true, null, false], insertsInto: () => null, picture: () => null, fileName: () => '' } as never);
    await w.open();
    const d = [...document.querySelectorAll('dialog')].pop()!;
    button(d, /^Contains Drawn Structure$/).click();
    await tick(5);
    expect(d.querySelector('.compound-query')!.textContent).toMatch(/1 found\. 1 compound could not be searched/);
  });
});

describe('the journal check of a drawing whose only pictures are SVGs of lines', () => {
  const kind = (inside: string) => {
    const doc = new Doc(), svg = `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20">${inside}</svg>`)}`;
    doc.edit('p', () => { doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 80, y2: 40, src: svg } as never); });
    const pic = recordPicture(doc, 0)!;
    return preflight(pic.items, pic.box, journalById('acs')!, 'single', 'drawn').kind;
  };
  it('counts it as line art or a drawing in color, not as combination art', () => {
    expect(kind('<path d="M0 0L9 9" stroke="#000"/>')).toBe('line');
    expect(kind('<path d="M0 0L9 9" stroke="#c00"/>')).toBe('colour');
    expect(kind('<path d="M0 0L9 9" style="stroke: rgb(200, 0, 0)"/>')).toBe('colour');
    expect(kind('<image width="40" height="20" href="data:image/png;base64,AA"/>')).toBe('combination');
  });
});

describe('Sync with Zotero from a server that sends the same page every time', () => {
  it('stops at the second one and says so', async () => {
    const full = JSON.stringify(Array.from({ length: 100 }, (_, i) => ({ key: `K${i}` })));
    const get = vi.fn(async (url: string) => (url.includes('/collections') ? '[]' : full));
    await expect(fetchZotero({ library: 'users/1', key: 'k', version: 0 }, get)).rejects.toThrow('the same page');
    expect(get).toHaveBeenCalledTimes(3);
  });
});

describe('Energy Diagram: the arrow keys in the energy of the species selected', () => {
  it('keep the decimals the energy has', async () => {
    const data = { quantity: 'ΔG', unit: 'eV', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180, paths: [{ name: '', color: '#000000', points: [{ label: 'SM', g: 0.12345 }, { label: 'P', g: -5 }] }] } as EnergyData;
    void askEnergy(data, { w: 300, h: 180 });
    await tick();
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!, box = d.querySelector<HTMLInputElement>('input[name=sel-energy]')!;
    const press = (key: string, shiftKey = false) => box.dispatchEvent(new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true }));
    expect(box.value).toBe('0.12345');
    press('ArrowUp');
    expect(box.value).toBe('0.62345');
    press('ArrowDown', true);
    expect(box.value).toBe('0.52345');
  });
});

describe('Animate Reaction: what a step with a new reagent beside its product is said to form', () => {
  it('leaves out the reagent\'s own bonds, as the animation colors them', () => {
    const doc = new Doc(), L = doc.style.bondLength;
    const chain = (x: number, zs: number[]) => {
      const ids = zs.map((z, i) => doc.addAtom((x + i * 0.87) * L, (i % 2) * 0.5 * L, z).id);
      ids.forEach((id, i) => { if (i) doc.addBond(ids[i - 1], id); });
      return ids;
    };
    const arrow = (x1: number, x2: number) => doc.addArrow({ tail: { x: x1 * L, y: 0.25 * L }, head: { x: x2 * L, y: 0.25 * L }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, ctrl: null });
    // (1-bromopropane to propan-1-ol, and that with bromoethane to an ether)
    const reagent = doc.edit('scheme', () => {
      chain(0, [35, 6, 6, 6]);
      arrow(4, 7);
      chain(8, [8, 6, 6, 6]);
      doc.addCaption({ x: 11.6 * L, y: 0.25 * L + 4, runs: [{ text: '+' }], justify: 'left' });
      const it = chain(12.6, [6, 6, 35]);
      arrow(16, 19);
      chain(20, [6, 6, 8, 6, 6, 6]);
      return it;
    });
    const none = { getContext: () => null } as unknown as HTMLCanvasElement;
    withMeasure((t, s) => arialWidth(t, s), () => {
      const r = new Renderer(none, none), plan = planOf(doc), steps = buildSteps(doc, plan, r);
      const nums = new Map([...doc.atoms.keys()].map((id) => [id, id])), stepsList = document.createElement('div');
      const own = [...doc.bonds.values()].filter((b) => reagent.includes(b.a1)).map((b) => b.id);
      expect(new SchemeClip(doc, plan, steps, { ...DEFAULT_TIMING }, r).changes.flatMap((c) => c.forming.map((f) => f.id)).filter((id) => own.includes(id))).toEqual([]);
      const fake = { stepsList, nums, steps, plan, morphs: [], hooks: { doc: () => doc }, editPairing: noop };
      (AnimateDialog.prototype as unknown as { listSteps(): void }).listSteps.call(fake);
      const forming = [...stepsList.querySelectorAll('.animate-step-facts')].map((x) => /Forming: ([^.]*)/.exec(x.textContent!)?.[1] ?? '').join(', ');
      expect(forming).toMatch(/\d–\d/);
      for (const [a, b] of [[0, 1], [1, 2]]) expect(forming.split(', ')).not.toContain(`${reagent[a]}–${reagent[b]}`);
    });
  });
});
