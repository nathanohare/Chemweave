// @vitest-environment jsdom
//
// Batch 837, app shell low-severity fixes: the Knowledge Base's Draw window, the Crystal Structure
// window's atom list, the Lab Calculator, group tooltips, the lab calculation preview, reading a
// model's answer, Make Editable's message, the whole-drawing clipboard check, Version History's
// list, recovery and update copies, and the shared library and its Zotero sync.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/ui/ask', () => ({ ask: vi.fn(async () => ({ library: '1', key: 'k' })) }));
vi.mock('../src/render/picture', () => ({ recordPicture: () => ({}), pictureSvg: () => '<svg xmlns="http://www.w3.org/2000/svg"/>' }));

import type { Contents } from '../src/model';
import { KnowledgeBaseWindow, type KbDrawing, type KnowledgeBaseHost } from '../src/ui/knowledge-base';
import { askCrystal } from '../src/ui/crystal-dialog';
import { LabCalculatorPane } from '../src/ui/lab-calc-dialog';
import { LabelTooltip } from '../src/ui/label-tooltip';
import type { LabCalc } from '../src/chem/bench';
import { parseAiAnswer } from '../src/recognise/reader';
import { editableFromParts } from '../src/recognise/editable';
import type { ReadGraph } from '../src/recognise/molscribe';
import { ACS_1996 } from '../src/style';
import { STYLE_PRESETS } from '../src/drawing-styles';
import { soundContents } from '../src/io/clip-check';
import { Versions } from '../src/keep/versions';
import { memoryStore, type KeepStore } from '../src/keep/store';
import { Recovery } from '../src/keep/recovery';
import { reopenAfterRestart, MAX_TRIES } from '../src/keep/restart';
import { emptyLibrary, isLibraryText, libraryText, libraryTextProblem, parseLibrary, type LibReference } from '../src/library/library';
import { Library, type LibraryPlace } from '../src/library/library-store';
import { blankRef } from '../src/document/references';
import { libraryHolder, type LibraryRefsHost } from '../src/ui/library-refs';
import type { ZoteroLink } from '../src/library/online';
import type { HolderPanelContext } from '../src/ui/references-dialog';
import type { Workspace } from '../src/workspace';
import type { RestartHooks } from '../src/keep/restart';

const later = (name: string) => import(/* @vite-ignore */ '../src/' + name);
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** A context that takes any drawing call and does nothing (jsdom has no canvas). */
const nothingContext = (): unknown => {
  const ctx: unknown = new Proxy(function () {}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 0 }) : ctx), apply: () => ctx, set: () => true });
  return ctx;
};

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  (globalThis as { Path2D?: unknown }).Path2D ??= class { addPath() {} moveTo() {} lineTo() {} closePath() {} arc() {} rect() {} bezierCurveTo() {} quadraticCurveTo() {} };
  HTMLCanvasElement.prototype.getContext = (() => nothingContext()) as never;
  HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,';
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

// ---- Knowledge Base ---------------------------------------------------------------------------

describe('Knowledge Base ▸ Esc in the Draw window', () => {
  const kbWith = () => {
    const finished: boolean[] = [];
    let done: ((c: Contents | null) => void) | null = null;
    const tools: KbDrawing = {
      start: (_c, _area, d) => { done = d; }, finish: (keep) => { finished.push(keep); done?.(null); },
      tool: () => {}, current: () => 'bond-single', selection: () => 'none', smiles: async () => ({ smiles: 'CCO' }),
      group: () => ({ atoms: [], bonds: [], captions: [], arrows: [], shapes: [] }) as unknown as Contents,
    };
    const host: KnowledgeBaseHost = {
      flash: () => {}, canonical: async (s) => s, readImported: async () => null, writeImported: async () => {},
      pickTable: async () => null, copyText: async () => {}, openUrl: () => {}, drawing: tools, contains: async () => [],
    };
    return { kb: new KnowledgeBaseWindow(host), finished };
  };
  const esc = (target: Element) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('.kb-window button')].find((b) => b.textContent === label)!;

  it('closes only the Draw window when a button in it has the focus, not the Knowledge Base', async () => {
    const { kb, finished } = kbWith();
    await kb.open();
    button('Draw…').click();
    expect(document.querySelector('.kb-draw')).not.toBeNull();
    esc(button('Clear'));
    expect(finished).toEqual([false]);
    expect(document.querySelector('.kb-draw')).toBeNull();
    expect(kb.isOpen).toBe(true);
    kb.close();
  }, 30000);

  it('does what it did before when pressed outside the Draw window, as in the search box', async () => {
    const { kb } = kbWith();
    await kb.open();
    button('Draw…').click();
    expect(document.querySelector('.kb-draw')).not.toBeNull();
    esc(document.querySelector('.kb-window input[type=search]')!);
    expect(kb.isOpen).toBe(false);
  }, 30000);

  it('still closes the Knowledge Base when the Draw window isn’t open', async () => {
    const { kb, finished } = kbWith();
    await kb.open();
    esc(document.querySelector('.kb-window input[type=search]')!);
    expect(kb.isOpen).toBe(false);
    expect(finished).toEqual([]);
  }, 30000);
});

// ---- Crystal Structure window ------------------------------------------------------------------

describe('Crystal Structure ▸ the atom list with Atom labels off', () => {
  // a made-up CIF of three carbon atoms in P 1 (C-C about 1.54 Å, the bond of ethane, CRC Handbook)
  const CIF = `data_three
_cell_length_a 10
_cell_length_b 10
_cell_length_c 10
_cell_angle_alpha 90
_cell_angle_beta 90
_cell_angle_gamma 90
_symmetry_space_group_name_H-M 'P 1'
loop_
_atom_site_label
_atom_site_type_symbol
_atom_site_fract_x
_atom_site_fract_y
_atom_site_fract_z
C1 C 0.100 0.100 0.100
C2 C 0.254 0.100 0.100
C3 C 0.331 0.233 0.100
`;
  const open = () => {
    void askCrystal(null, 14.4, { pickFile: async () => null, copy: async () => {}, file: { name: 'three.cif', text: CIF } });
    return document.querySelector<HTMLFormElement>('dialog.crystal-dialog form')!;
  };
  const atomControls = (form: HTMLFormElement) => [...form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('.crystal-atom-list input, .crystal-atom-list select, [data-act=atoms-all], [data-act=atoms-none]')];
  const setLabels = (form: HTMLFormElement, on: boolean) => {
    const box = form.querySelector<HTMLInputElement>('input[name=labels]')!;
    box.checked = on;
    box.dispatchEvent(new Event('change', { bubbles: true }));
  };

  it('makes each atom’s box and place, All and None unavailable, and available again with labels on', () => {
    const form = open();
    setLabels(form, false);
    const off = atomControls(form);
    expect(off.length).toBeGreaterThan(4);
    expect(off.every((c) => c.disabled)).toBe(true);
    setLabels(form, true);
    expect(atomControls(form).every((c) => !c.disabled)).toBe(true);
  });

  it('offers Open side for one atom’s label, as Labels ▸ Position does', () => {
    const form = open();
    const one = form.querySelector<HTMLSelectElement>('.crystal-atom-list select')!;
    expect([...one.options].map((o) => o.value)).toContain('open');
  });
});

// ---- Lab Calculator ----------------------------------------------------------------------------

describe('Lab Calculator ▸ a structure picked after another', () => {
  const pane = (look: 'standard' | 'guided' = 'standard') => {
    const p = new LabCalculatorPane({ look });
    if (!p.box.el.isConnected) document.body.append(p.box.el);
    const root: HTMLElement = p.box.el;
    const rows = (label: string) => [...root.querySelectorAll<HTMLElement>('label.calc-row')]
      .filter((r) => r.querySelector('span')!.firstChild?.textContent === label).map((r) => r.querySelector('input')!);
    const type = (input: HTMLInputElement, v: string) => { input.focus(); input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); };
    return { p, root, rows, type };
  };

  it('clears the density and solution molarity typed for the last compound', () => {
    const { p, rows, type } = pane();
    // ethanol, 46.07 g/mol, then benzene, 78.11 g/mol (CRC Handbook of Chemistry and Physics)
    p.setStructure({ label: 'C2H6O', mw: 46.07 });
    const [density] = rows('Density'), [soln] = rows('Solution');
    type(density, '0.789');
    type(soln, '1');
    p.setStructure({ label: 'C6H6', mw: 78.11 });
    expect(density.value).toBe('');
    expect(soln.value).toBe('');
  });

  it('keeps them when the same compound is picked again', () => {
    const { p, rows, type } = pane();
    p.setStructure({ label: 'C2H6O', mw: 46.07 });
    const [density] = rows('Density');
    type(density, '0.789');
    p.setStructure({ label: 'C2H6O', mw: 46.07 });
    expect(density.value).toBe('0.789');
  });

  it('tells isomers of one formula and weight apart', () => {
    const { p, rows, type } = pane();
    // ethanol and dimethyl ether, both C2H6O, 46.07 g/mol (CRC Handbook of Chemistry and Physics)
    p.setStructure({ label: 'C2H6O', mw: 46.07, key: 'CCO' });
    const [density] = rows('Density');
    type(density, '0.789');
    p.setStructure({ label: 'C2H6O', mw: 46.07, key: 'COC' });
    expect(density.value).toBe('');
  });

  it('keeps a density typed before any structure, and clears one when a weight is typed over the structure’s', () => {
    const { p, rows, type } = pane();
    const [density] = rows('Density'), [mw] = rows('Mol. wt.');
    type(density, '0.789');
    p.setStructure({ label: 'C2H6O', mw: 46.07, key: 'CCO' });
    expect(density.value).toBe('0.789');
    type(mw, '60.1');
    expect(density.value).toBe('');
    // (typing on in the same box is the same compound: what is typed for it stays)
    type(density, '0.80');
    type(mw, '60.10');
    expect(density.value).toBe('0.80');
  });

  it('puts a molecular weight typed in one tab in the other tab’s box too', () => {
    const { rows, type } = pane();
    const [mw, sMw] = rows('Mol. wt.');
    type(mw, '100');
    expect(sMw.value).toBe('100');
    type(sMw, '120');
    expect(mw.value).toBe('120');
  });
});

describe('Lab Calculator ▸ Dilution in Guided view', () => {
  it('makes the box being found read-only, and every box typeable again in the standard view', () => {
    const p = new LabCalculatorPane({ look: 'guided' });
    const root: HTMLElement = p.box.el;
    const target = root.querySelector<HTMLInputElement>('.calc-dl-target input')!;
    expect(target.readOnly).toBe(true);
    const others = [...root.querySelectorAll<HTMLElement>('.calc-dl-grid label.calc-row')].filter((r) => !r.classList.contains('calc-dl-target'));
    expect(others.length).toBe(3);
    expect(others.every((r) => !r.querySelector('input')!.readOnly)).toBe(true);
    p.setLook('standard');
    expect(target.readOnly).toBe(false);
    p.box.el.remove();
  });
});

// ---- group tooltips ----------------------------------------------------------------------------

describe('Group tooltips ▸ the drawing kept for a label', () => {
  it('is drawn again when the drawing style or the screen’s pixel size changes, and not otherwise', async () => {
    vi.useFakeTimers();
    let style = 'ACS';
    const draw = vi.fn(async () => document.createElement('canvas'));
    const tip = new LabelTooltip(draw, () => style);
    const rest = async () => { tip.over({ label: 'Boc', ext: [1], x: 10, y: 10 }); await vi.advanceTimersByTimeAsync(500); tip.hide(); };
    await rest();
    await rest();
    expect(draw).toHaveBeenCalledTimes(1);
    style = 'RSC';
    await rest();
    expect(draw).toHaveBeenCalledTimes(2);
    const dpr = window.devicePixelRatio;
    try {
      Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
      await rest();
      expect(draw).toHaveBeenCalledTimes(3);
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { value: dpr, configurable: true });
    }
  });
});

// ---- lab calculation preview -------------------------------------------------------------------

describe('Lab calculation preview ▸ why nothing is shown', () => {
  const calc = (over: Partial<LabCalc>): LabCalc => ({ id: 'c', name: '', amount: 0.5, unit: 'mmol', scale: 1, mass: false, volume: false, mmol: false, solution: null, sig: 3, ...over });
  // water, 18.015 g/mol, density 0.997 g/mL at 25 °C (CRC Handbook of Chemistry and Physics)
  const water = { mw: 18.015, density: 0.997, liquid: true };
  it('names the real reason', async () => {
    const { labCalcEmptyWhy, labCalc } = await later('chem/bench');
    expect(labCalc(calc({ unit: 'mg', amount: 5, mass: true }), water)).toEqual([]);
    expect(labCalcEmptyWhy(calc({ unit: 'mg', amount: 5, mass: true }), water)).toMatch(/nothing to show/);
    expect(labCalcEmptyWhy(calc({ amount: 0, mass: true }), water)).toMatch(/amount/);
    // glucose, 180.16 g/mol, density 1.54 g/cm³ (CRC Handbook of Chemistry and Physics, Physical
    // Constants of Organic Compounds), a solid
    expect(labCalcEmptyWhy(calc({ volume: true }), { mw: 180.16, density: 1.54, liquid: false })).toMatch(/solid/);
    expect(labCalcEmptyWhy(calc({ unit: 'mL', mass: true }), { ...water, density: null })).toMatch(/density/);
    expect(labCalcEmptyWhy(calc({ mass: true }), { ...water, mw: 0 })).toMatch(/molecular weight/);
  });
  it('says when nothing is checked to show, apart from a part that shows nothing', async () => {
    const { labCalcEmptyWhy } = await later('chem/bench');
    const why = labCalcEmptyWhy(calc({}), water);
    expect(why).toMatch(/nothing is checked/);
    expect(why).not.toMatch(/other than the unit/);
    expect(labCalcEmptyWhy(calc({ solution: 2 }), water)).not.toMatch(/nothing is checked/);
  });
});

// ---- reading a structure with an AI model --------------------------------------------------------

describe('Read Structure ▸ an AI model’s answer that isn’t strict JSON', () => {
  it('keeps a note with escaped quotes whole', () => {
    // a single backslash before C (a stereo bond) makes the JSON parser refuse the answer
    const got = parseAiAnswer('{"smiles": "C/C=C\\C", "note": "unclear \\"Ph\\" ring"}');
    expect(got).toEqual({ smiles: 'C/C=C\\C', note: 'unclear "Ph" ring' });
  });
  it('reads the first object when words with braces follow it', () => {
    const got = parseAiAnswer('{"smiles": "CCO", "note": "see {1}"} The {other} part.');
    expect(got).toEqual({ smiles: 'CCO', note: 'see {1}' });
  });
  it('passes over an object with no SMILES in it for the one after', () => {
    expect(parseAiAnswer('{"thought": "a ring {6}"}\n{"smiles": "CCO", "note": ""}')).toEqual({ smiles: 'CCO', note: '' });
  });
  it('reads every escape in a note when the answer isn’t strict JSON', () => {
    const got = parseAiAnswer('{"smiles": "C/C=C\\C", "note": "caf\\u00e9\\r\\nsee \\"Ph\\""}');
    expect(got).toEqual({ smiles: 'C/C=C\\C', note: 'café\r\nsee "Ph"' });
  });
  it('still reads strict JSON as before', () => {
    expect(parseAiAnswer('```json\n{"smiles": "c1ccccc1", "note": "benzene"}\n```')).toEqual({ smiles: 'c1ccccc1', note: 'benzene' });
  });
});

// ---- Make Editable -------------------------------------------------------------------------------

describe('Make Editable ▸ a structure read at the wrong size', () => {
  it('says it is kept as a picture', () => {
    const W = 40, H = 40;
    const p = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4).fill(255) };
    // two atoms read far outside the part (three times its size away)
    const graph: ReadGraph = { smiles: 'CC', symbols: ['C', 'C'], coords: [[0, 0], [3, 3]], edges: [[0, 1], [1, 0]], atomScores: [1, 1], confidence: 0.9 };
    const e = editableFromParts([{ graph, frame: { x: 0, y: 0, w: W, h: H } }], p, 0.75, 'default', ACS_1996, STYLE_PRESETS);
    expect(e.problems).toContain('A structure was read at the wrong size and is kept as a picture.');
  });
});

// ---- the whole-drawing clipboard check -------------------------------------------------------------

describe('Paste ▸ the whole-drawing clipboard check', () => {
  const arrow = (over: Record<string, unknown> = {}) => ({ id: 1, tail: { x: 0, y: 0 }, head: { x: 20, y: 0 }, ...over });
  const pin = { on: 'atom', ref: [1], at: { x: 0, y: 0 }, hand: 0, was: { x: 0, y: 0 } };
  it('refuses an arrow end with no place', () => {
    expect(soundContents({ arrows: [arrow({ tail: {} })] })).toBeNull();
    expect(soundContents({ arrows: [arrow({ head: { x: 1 } })] })).toBeNull();
  });
  it('refuses an arrow end’s pin that holds nothing', () => {
    expect(soundContents({ arrows: [arrow({ pin: { tail: {} } })] })).toBeNull();
    expect(soundContents({ arrows: [arrow({ pin: { head: null } })] })).toBeNull();
  });
  it('takes a pin that holds nothing at all as no pin, on an arrow or a shape', () => {
    const a = soundContents({ arrows: [arrow({ pin: {} })] });
    expect(a).not.toBeNull();
    expect('pin' in (a!.arrows[0] as object)).toBe(false);
    const got = soundContents({ shapes: [{ id: 2, kind: 'oval', x1: 0, y1: 0, x2: 5, y2: 5, pin: {} }] });
    expect(got).not.toBeNull();
    expect('pin' in (got!.shapes[0] as object)).toBe(false);
  });
  it('refuses a shape’s text run with no text', () => {
    expect(soundContents({ shapes: [{ id: 2, kind: 'rect', x1: 0, y1: 0, x2: 5, y2: 5, text: { runs: [{}] } }] })).toBeNull();
  });
  it('takes sound arrows, pins and texts as before', () => {
    expect(soundContents({ arrows: [arrow({ pin: { tail: pin } })] })).not.toBeNull();
    expect(soundContents({ shapes: [{ id: 2, kind: 'rect', x1: 0, y1: 0, x2: 5, y2: 5, text: { runs: [{ text: 'A' }] } }] })).not.toBeNull();
  });
});

// ---- Version History's list --------------------------------------------------------------------------

describe('Version History ▸ changes to one file’s list at the same moment', () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  it('keeps both versions saved at once', async () => {
    let t = 1_700_000_000_000;
    const v = new Versions(memoryStore(), () => (t += 61_000));
    const opts = { keep: 10, days: 0, ext: 'cdxml' };
    await Promise.all([v.add('/w/a.cdxml', bytes('one'), 'saved', opts), v.add('/w/a.cdxml', bytes('two'), 'saved', opts)]);
    expect(await v.list('/w/a.cdxml')).toHaveLength(2);
  });
  it('keeps a version saved while another is removed', async () => {
    let t = 1_700_000_000_000;
    const v = new Versions(memoryStore(), () => (t += 61_000));
    const opts = { keep: 10, days: 0, ext: 'cdxml' };
    await v.add('/w/a.cdxml', bytes('one'), 'saved', opts);
    const [first] = await v.list('/w/a.cdxml');
    await Promise.all([v.remove('/w/a.cdxml', first), v.add('/w/a.cdxml', bytes('two'), 'saved', opts)]);
    const left = await v.list('/w/a.cdxml');
    expect(left).toHaveLength(1);
    expect(new TextDecoder().decode((await v.read('/w/a.cdxml', left[0]))!)).toBe('two');
  });
});

describe('Version History ▸ the same file’s list kept by two parts of the app at once', () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  const opts = { keep: 10, days: 0, ext: 'cdxml' };
  it('keeps both versions when two keepers of the same folder save at once', async () => {
    let t = 1_700_000_000_000;
    const store = memoryStore();
    const a = new Versions(store, () => (t += 61_000)), b = new Versions(store, () => (t += 61_000));
    await Promise.all([a.add('/w/a.cdxml', bytes('one'), 'saved', opts), b.add('/w/a.cdxml', bytes('two'), 'saved', opts)]);
    expect(await a.list('/w/a.cdxml')).toHaveLength(2);
  });
  it('goes on with the next save when one never ends', async () => {
    const was = Versions.waitMs;
    Versions.waitMs = 30;
    try {
      const mem = memoryStore();
      let hang = true;
      // the first copy's write never finishes (a store that stopped answering)
      const store: KeepStore = { ...mem, put: (k, d) => (hang && !k.endsWith('index.json') ? (hang = false, new Promise<void>(() => {})) : mem.put(k, d)) };
      const v = new Versions(store);
      const first = v.add('/w/b.cdxml', bytes('one'), 'saved', opts);
      await expect(first).rejects.toThrow(/too long/);
      expect(await v.add('/w/b.cdxml', bytes('two'), 'saved', opts)).toBe(true);
    } finally { Versions.waitMs = was; }
  });
});

describe('Version History ▸ a list that is there but can’t be read just now', () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  const opts = { keep: 10, days: 0, ext: 'cdxml' };
  it('isn’t written again as empty by a save or a removal, so no version is lost', async () => {
    const mem = memoryStore();
    let t = 1_700_000_000_000;
    await new Versions(mem, () => (t += 61_000)).add('/w/c.cdxml', bytes('one'), 'saved', opts);
    await new Versions(mem, () => (t += 61_000)).add('/w/c.cdxml', bytes('two'), 'saved', opts);
    const key = [...mem.files.keys()].find((k) => k.endsWith('index.json'))!;
    const list = new TextDecoder().decode(mem.files.get(key)!.data);
    // as the desktop app's store reads it: nothing for a plain read, a failure for a checked one
    const store: KeepStore = {
      ...mem,
      get: async (k) => (k === key ? null : mem.get(k)),
      getChecked: async (k) => { if (k === key) throw new Error('Could not read it: in use'); return mem.get(k); },
    };
    const v = new Versions(store, () => (t += 61_000));
    await expect(v.add('/w/c.cdxml', bytes('three'), 'saved', opts)).rejects.toThrow(/in use/);
    const [first] = await new Versions(mem).list('/w/c.cdxml');
    await expect(v.remove('/w/c.cdxml', first)).rejects.toThrow(/in use/);
    expect(new TextDecoder().decode(mem.files.get(key)!.data)).toBe(list);
    expect(await new Versions(mem).list('/w/c.cdxml')).toHaveLength(2);
  });
});

describe('Version History ▸ tidying a list that names nothing', () => {
  it('leaves the folder as it is when it can’t be listed', async () => {
    const mem = memoryStore();
    const v = new Versions(mem);
    await v.add('/w/d.cdxml', new TextEncoder().encode('one'), 'saved', { keep: 10, days: 0, ext: 'cdxml' });
    const key = [...mem.files.keys()].find((k) => k.endsWith('index.json'))!;
    const folder = key.slice(0, -'/index.json'.length);
    mem.files.set(key, { data: new TextEncoder().encode(JSON.stringify({ path: '/w/d.cdxml', versions: [] })), modified: 0 });
    const store: KeepStore = { ...mem, list: async (k) => (k === folder ? Promise.reject(new Error('no permission')) : mem.list(k)) };
    await new Versions(store).tidy({ keep: 10, days: 0 });
    expect([...mem.files.keys()].filter((k) => k.startsWith(folder + '/'))).toHaveLength(2);
  });
  it('leaves the copies a list doesn’t name, and removes a list with nothing beside it', async () => {
    const store = memoryStore();
    const v = new Versions(store);
    // a version kept of one file, then its list read as empty
    await v.add('/w/a.cdxml', new TextEncoder().encode('one'), 'saved', { keep: 10, days: 0, ext: 'cdxml' });
    const key = [...store.files.keys()].find((k) => k.endsWith('index.json'))!;
    const folder = key.slice(0, -'/index.json'.length);
    store.files.set(key, { data: new TextEncoder().encode(JSON.stringify({ path: '/w/a.cdxml', versions: [] })), modified: 0 });
    await v.tidy({ keep: 10, days: 0 });
    expect([...store.files.keys()].filter((k) => k.startsWith(folder + '/') && !k.endsWith('index.json'))).toHaveLength(1);
    // the same list with no copy beside it goes
    for (const k of [...store.files.keys()]) if (k.startsWith(folder + '/') && !k.endsWith('index.json')) store.files.delete(k);
    await v.tidy({ keep: 10, days: 0 });
    expect([...store.files.keys()].some((k) => k.startsWith(folder + '/'))).toBe(false);
  });
});

// ---- recovery and update copies ----------------------------------------------------------------------

describe('Recover Unsaved Work ▸ a stopped session whose list can’t be read', () => {
  const day = 86_400_000;
  const setUp = (copy: boolean, age = 0) => {
    const now = 100 * day;
    const store = memoryStore(() => now - age);
    if (copy) void store.put('recovery/old-1/tab-1.cdxml', new TextEncoder().encode('work'));
    void store.put('recovery/old-1/session.json', new TextEncoder().encode('{"half written'));
    const r = new Recovery(store, 'me', () => now);
    r.oneCopy = true;
    return { store, r };
  };
  it('keeps its copies', async () => {
    const { store, r } = setUp(true);
    // (and offers them, made up from its folder: batch 984)
    expect((await r.leftOver(7)).map((s) => s.tabs.map((t) => t.file))).toEqual([['tab-1.cdxml']]);
    expect(store.files.has('recovery/old-1/tab-1.cdxml')).toBe(true);
  });
  it('keeps its copies when the folder can’t be listed, and goes by its newest copy’s time', async () => {
    const now = 100 * day;
    const mem = memoryStore(() => now);
    void mem.put('recovery/old-1/tab-1.cdxml', new TextEncoder().encode('work'));
    void mem.put('recovery/old-1/session.json', new TextEncoder().encode('{"half written'));
    // the folder's own time is old (as a desktop folder's is when a file in it is written again);
    // its copy was written just now
    const failing: KeepStore = { ...mem, list: async (k) => (k === 'recovery/old-1' ? Promise.reject(new Error('no permission')) : mem.list(k)) };
    const r1 = new Recovery(failing, 'me', () => now);
    r1.oneCopy = true;
    expect(await r1.leftOver(7)).toEqual([]);
    expect(mem.files.has('recovery/old-1/tab-1.cdxml')).toBe(true);
    const oldFolder: KeepStore = { ...mem, list: async (k) => (await mem.list(k)).map((f) => (f.folder ? { ...f, modified: now - 30 * day } : f)) };
    const r2 = new Recovery(oldFolder, 'me', () => now);
    r2.oneCopy = true;
    expect((await r2.leftOver(7)).length).toBe(1);
    expect(mem.files.has('recovery/old-1/tab-1.cdxml')).toBe(true);
  });
  it('removes it when nothing but the list is there, or it is older than the days copies are kept', async () => {
    const bare = setUp(false);
    await bare.r.leftOver(7);
    expect([...bare.store.files.keys()]).toEqual([]);
    const old = setUp(true, 30 * day);
    await old.r.leftOver(7);
    expect([...old.store.files.keys()]).toEqual([]);
  });
});

describe('Update restart ▸ a list tried too often, with a copy that can’t be read this time', () => {
  const list = (made: number) => JSON.stringify({ kind: 'restart', made, tabs: [{ name: 'Scheme 1.cdxml', mode: 'drawing', path: null, stamp: null, copy: 'tab-1.cdxml' }], active: 0, tries: MAX_TRIES });
  const setUp = (unreadable: boolean) => {
    const mem = memoryStore();
    void mem.put('restart/tabs.json', new TextEncoder().encode(list(1_700_000_000_000)));
    void mem.put('restart/tab-1.cdxml', new TextEncoder().encode('unsaved work'));
    // (the desktop store reads a file it can't read as missing)
    const store: KeepStore = { ...mem, get: async (k) => (unreadable && k === 'restart/tab-1.cdxml' ? null : mem.get(k)) };
    return { mem, store };
  };
  it('deletes nothing', async () => {
    const { mem, store } = setUp(true);
    const r = await reopenAfterRestart({} as Workspace, store, {} as RestartHooks);
    expect(r?.gaveUp).toBe(true);
    expect(new TextDecoder().decode(mem.files.get('restart/tab-1.cdxml')!.data)).toBe('unsaved work');
  });
  it('sets aside the copies it can read, leaves one it never can, and says so only once', async () => {
    const tab = (n: number) => ({ name: `Scheme ${n}.cdxml`, mode: 'drawing', path: null, stamp: null, copy: `tab-${n}.cdxml` });
    const mem = memoryStore();
    void mem.put('restart/tabs.json', new TextEncoder().encode(JSON.stringify({ kind: 'restart', made: 1_700_000_000_000, tabs: [tab(1), tab(2)], active: 0, tries: MAX_TRIES })));
    void mem.put('restart/tab-1.cdxml', new TextEncoder().encode('unsaved work'));
    void mem.put('restart/tab-2.cdxml', new TextEncoder().encode('never readable'));
    // (the desktop store reads a file it can't read as missing)
    const store: KeepStore = { ...mem, get: async (k) => (k === 'restart/tab-2.cdxml' ? null : mem.get(k)) };
    const r = await reopenAfterRestart({} as Workspace, store, {} as RestartHooks);
    expect(r?.gaveUp).toBe(true);
    expect(r?.asideLeft).toBe(true);
    expect(new TextDecoder().decode(mem.files.get(`${r!.aside}/tab-1.cdxml`)!.data)).toBe('unsaved work');
    expect(mem.files.has('restart/tab-1.cdxml')).toBe(false);
    // later starts try the one left quietly, MAX_TRIES times in all, then leave it alone
    for (let i = 0; i < MAX_TRIES + 2; i++) expect(await reopenAfterRestart({} as Workspace, store, {} as RestartHooks)).toBeNull();
    expect(JSON.parse(new TextDecoder().decode(mem.files.get('restart/tabs.json')!.data)).asideTries).toBe(MAX_TRIES);
    expect(new TextDecoder().decode(mem.files.get('restart/tab-2.cdxml')!.data)).toBe('never readable');
    expect(JSON.parse(new TextDecoder().decode(mem.files.get(`${r!.aside}/tabs.json`)!.data)).tabs.map((t: { copy: string }) => t.copy)).toEqual(['tab-1.cdxml']);
  });
  it('sets a readable one aside as before', async () => {
    const { mem, store } = setUp(false);
    const r = await reopenAfterRestart({} as Workspace, store, {} as RestartHooks);
    expect(r?.aside).toBeTruthy();
    expect(mem.files.has('restart/tab-1.cdxml')).toBe(false);
    expect(new TextDecoder().decode(mem.files.get(`${r!.aside}/tab-1.cdxml`)!.data)).toBe('unsaved work');
  });
});

// ---- the library ---------------------------------------------------------------------------------

const ref = (id: string, over: Partial<LibReference> = {}): LibReference => ({ ...blankRef('article', id), title: id, added: 1, modified: 1, ...over });
function memPlace(text: string | null = null) {
  const p = {
    text, writes: 0, failWrite: false, onWrite: null as null | (() => void), onRead: null as null | (() => void),
    async read() { const t = p.text; const f = p.onRead; p.onRead = null; f?.(); return t; },
    async write(t: string) { if (p.failWrite) throw new Error('the folder is read-only'); p.text = t; p.writes++; const f = p.onWrite; p.onWrite = null; f?.(); },
    async readFile() { return null; }, async writeFile() {}, async removeFile() {},
    async where() { return 'memory'; }, async filePath() { return null; },
  };
  return p as typeof p & LibraryPlace;
}

/** The library's retry, waiting after a save that failed: cleared, so no timer outlives the test. */
const stop = (lib: Library) => { const t = (lib as unknown as { timer: ReturnType<typeof setTimeout> | null }).timer; if (t) clearTimeout(t); };

describe('Library ▸ a shared folder written by another computer at the same moment', () => {
  it('keeps what both computers saved', async () => {
    const place = memPlace(libraryText(emptyLibrary()));
    const lib = new Library(place, 60_000);
    await lib.load();
    lib.change((l) => ({ ...l, references: [ref('mine')] }));
    // the other computer read the file before this save and writes its own just after it
    place.onWrite = () => { place.text = libraryText({ ...emptyLibrary(), references: [ref('theirs')] }); };
    await lib.saveNow();
    expect(parseLibrary(place.text).references.map((r) => r.id).sort()).toEqual(['mine', 'theirs']);
    expect(lib.now.references.map((r) => r.id).sort()).toEqual(['mine', 'theirs']);
  });
  it('keeps what both saved when the other computer writes between this one’s read and its write', async () => {
    const place = memPlace(libraryText(emptyLibrary()));
    const lib = new Library(place, 60_000);
    await lib.load();
    lib.change((l) => ({ ...l, references: [ref('mine')] }));
    // both read the same file; the other computer writes first, then this one writes
    place.onRead = () => { place.text = libraryText({ ...emptyLibrary(), references: [ref('theirs')] }); };
    await lib.saveNow();
    expect(parseLibrary(place.text).references.map((r) => r.id).sort()).toEqual(['mine', 'theirs']);
  });
  it('writes once when nobody else wrote', async () => {
    const place = memPlace(libraryText(emptyLibrary()));
    const lib = new Library(place, 60_000);
    await lib.load();
    lib.change((l) => ({ ...l, references: [ref('mine')] }));
    await lib.saveNow();
    expect(place.writes).toBe(1);
  });
});

describe('Library ▸ a file there that this version can’t read whole', () => {
  it('is left as it is when it is from a newer version or not a library', async () => {
    for (const text of [JSON.stringify({ version: 2, references: [{ id: 'x', title: 'Newer' }], extra: [1] }), JSON.stringify({ name: 'some other file' }), JSON.stringify({ version: 1, references: {} })]) {
      expect(isLibraryText(text)).toBe(false);
      const place = memPlace(text);
      const lib = new Library(place, 60_000);
      lib.change((l) => ({ ...l, references: [ref('mine')] }));
      await lib.saveNow();
      expect(place.text).toBe(text);
      expect(lib.problem).toMatch(/left as it is/);
      stop(lib);
    }
  });
  it('says a file whose version isn’t a number is damaged, not from a newer version', () => {
    for (const version of ['1', null]) expect(libraryTextProblem(JSON.stringify({ version, references: [] }))).toMatch(/damaged/);
    expect(libraryTextProblem(JSON.stringify({ version: 2, references: [] }))).toMatch(/newer version/);
  });
  it('keeps the parts of a library file it doesn’t know when it saves over it', async () => {
    const text = JSON.stringify({ version: 1, references: [], newField: [1], note: { a: 'b' } });
    const place = memPlace(text);
    const lib = new Library(place, 60_000);
    await lib.load();
    lib.change((l) => ({ ...l, references: [ref('mine')] }));
    await lib.saveNow();
    const saved = JSON.parse(place.text!) as Record<string, unknown>;
    expect(saved.newField).toEqual([1]);
    expect(saved.note).toEqual({ a: 'b' });
    expect(parseLibrary(place.text).references.map((r) => r.id)).toEqual(['mine']);
  });
  it('is saved over when it is a library of this version', async () => {
    const text = libraryText({ ...emptyLibrary(), references: [ref('theirs')] });
    expect(isLibraryText(text)).toBe(true);
    // (an empty library has its lists: {} is some other file, or one that lost them)
    expect(isLibraryText(libraryText(emptyLibrary()))).toBe(true);
    expect(isLibraryText('{}')).toBe(false);
    const place = memPlace(text);
    const lib = new Library(place, 60_000);
    lib.change((l) => ({ ...l, references: [ref('mine')] }));
    await lib.saveNow();
    expect(parseLibrary(place.text).references.map((r) => r.id).sort()).toEqual(['mine', 'theirs']);
  });
});

describe('Library ▸ Sync with Zotero when the library can’t be saved', () => {
  const item = (key: string, version: number, data: Record<string, unknown>) => ({ key, version, data: { itemType: 'journalArticle', title: 'T', ...data } });
  const sync = async (failWrite: boolean) => {
    const place = memPlace();
    const lib = new Library(place, 0, 60_000);
    await lib.load();
    place.failWrite = failWrite;
    let written: ZoteroLink | null = null;
    const flashes: string[] = [];
    const host = {
      files: () => [], pickPdf: async () => null, openFile: async () => {}, styleChanged: () => {}, location: async () => {}, flash: () => {},
      zotero: { read: async () => ({ library: 'users/1', key: 'k', version: 2 }), write: async (l: ZoteroLink | null) => { written = l; } },
      get: async (url: string) => (url.includes('/collections') ? '[]' : JSON.stringify([item('Z1', 4, { title: 'From Zotero' })])),
    } as unknown as LibraryRefsHost;
    const ctx = { picked: () => [], select: () => {}, refresh: () => {}, flash: (m: string) => { flashes.push(m); } } as HolderPanelContext;
    const panel = libraryHolder(lib, host).panel!(ctx);
    [...panel.el.querySelectorAll('button')].find((b) => b.textContent === 'Sync with Zotero…')!.click();
    await vi.waitFor(() => expect(written).not.toBeNull());
    await tick(5);
    return { written: written as ZoteroLink | null, flashes, lib };
  };
  it('keeps Zotero’s last version, so the next sync brings the items again', async () => {
    const { written, flashes, lib } = await sync(true);
    expect(written!.version).toBe(2);
    expect(flashes.at(-1)).toMatch(/next sync brings them again/);
    stop(lib);
  });
  it('moves the version on once the library is saved', async () => {
    const { written } = await sync(false);
    expect(written!.version).toBe(4);
  });
});
