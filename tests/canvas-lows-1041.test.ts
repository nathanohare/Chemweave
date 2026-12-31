// @vitest-environment jsdom
//
// Batch 1041: Canvas low-severity fixes (what names a deleted atom, torsional chart names from older
// files, Energy Diagram values in meV and hartree, the touch-mode pad over a text box). Drawings are
// built here. Unit factors come from outside the code: 1 Eh = 627.5095 kcal/mol = 27.211386 eV (CODATA
// 2018, the NIST Reference on Constants, Units, and Uncertainty); 1 meV = 0.001 eV (SI prefix milli).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { CaptionEditor, type EditorHost } from '../src/ui/caption-editor';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
  (globalThis as unknown as { Path2D?: unknown }).Path2D ??= class { constructor() { return new Proxy(this, { get: () => () => {} }); } };
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of document.querySelectorAll('dialog')) d.remove();
  document.body.replaceChildren();
});

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** Atoms in a row, bonded in a chain, one fragment: returns their ids. */
function chainOf(doc: Doc, n: number, x0 = 0, y = 0): number[] {
  const ids: number[] = [];
  for (let i = 0; i < n; i++) ids.push(doc.addAtom(x0 + i * 14.4, y, 6).id);
  for (let i = 0; i + 1 < n; i++) doc.addBond(ids[i], ids[i + 1], 1);
  return ids;
}
const LOOK = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;

describe('Deleting atoms lets go of what named them', () => {
  it('a reaction step that named a structure by the atom deleted names what is left of it', () => {
    const doc = new Doc();
    let a: number[] = [], b: number[] = [], arrow = 0, plain = 0;
    doc.edit('build', () => {
      a = chainOf(doc, 4, 0, 0);
      b = chainOf(doc, 3, 0, 60);
      arrow = doc.addArrow({ ...LOOK, tail: { x: 80, y: 0 }, head: { x: 140, y: 0 }, step: { reactants: ['a' + a[0]], products: ['a' + b[0]], above: [], below: [], manual: true } }).id;
      plain = doc.addArrow({ ...LOOK, tail: { x: 80, y: 40 }, head: { x: 140, y: 40 } }).id;
    });
    doc.edit('Delete', () => doc.removeAtom(a[0]));
    const st = doc.arrows.get(arrow)!.step!;
    expect(st.reactants).toEqual(['a' + a[1]]);
    // (the other structure it names, and an arrow with no step, are left alone)
    expect(st.products).toEqual(['a' + b[0]]);
    expect(doc.arrows.get(plain)!.step).toBeUndefined();
  });

  it('a structure deleted whole is no longer named, and one cut in two is named by its larger piece once', () => {
    const doc = new Doc();
    let a: number[] = [], b: number[] = [], arrow = 0;
    doc.edit('build', () => {
      a = chainOf(doc, 6, 0, 0);
      b = chainOf(doc, 2, 0, 60);
      arrow = doc.addArrow({ ...LOOK, tail: { x: 80, y: 0 }, head: { x: 140, y: 0 }, step: { reactants: ['a' + a[1], 'a' + a[4]], products: ['a' + b[0]], above: [], below: [], manual: true } }).id;
    });
    // a[1] goes: a[0] is left alone and a[2]…a[5] stay together (the larger piece, still named by a[4])
    doc.edit('Delete', () => { doc.removeAtom(a[1]); for (const id of b) doc.removeAtom(id); });
    const st = doc.arrows.get(arrow)!.step!;
    expect(st.reactants).toEqual(['a' + a[2]]);
    expect(st.products).toEqual([]);
  });

  it('a frame over part of a structure only lets go of the atom deleted, taking in none it did not hold', () => {
    const doc = new Doc();
    let a: number[] = [], frame = 0;
    doc.edit('build', () => {
      a = chainOf(doc, 10, 0, 0);
      frame = doc.addShape({ kind: 'rect', x1: 60, y1: -10, x2: 110, y2: 10, frame: { atoms: [a[5], a[6], a[7]], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } }).id;
    });
    doc.edit('Delete', () => doc.removeAtom(a[6]));
    expect(doc.shapes.get(frame)!.frame!.atoms).toEqual([a[5], a[7]]);
    // (a frame whose atoms are all gone holds none)
    doc.edit('Delete', () => { doc.removeAtom(a[5]); doc.removeAtom(a[7]); });
    expect(doc.shapes.get(frame)!.frame!.atoms).toEqual([]);
  });

  it('a sawhorse drawn again after one of its atoms is deleted leaves a structure bonded to it alone', async () => {
    const at = '../src/design/newman', at2 = '../src/chem/reaction';
    const { NEWMAN_LOOK, putNewman } = await import(/* @vite-ignore */ at) as typeof import('../src/design/newman');
    const { plainMeasure } = await import(/* @vite-ignore */ at2) as typeof import('../src/chem/reaction');
    // ethane as a sawhorse (Clayden, Greeves and Warren, Organic Chemistry, 2nd ed., ch. 16): six hydrogens
    const g = (atom: number, angle: number) => ({ atom, angle, label: 'H', size: 0 });
    const d = { kind: 'sawhorse', front: [g(1, 0), g(2, 120), g(3, 240)], back: [g(4, 60), g(5, 180), g(6, 300)], turn: 0, conformer: 0, source: 'angle', look: structuredClone(NEWMAN_LOOK) } as never;
    const doc = new Doc();
    const m = plainMeasure(doc);
    let mine: number[] = [], id = 0;
    doc.edit('build', () => {
      // (the person's own chain, drawn first so its atoms have the lowest ids)
      mine = chainOf(doc, 3, 0, 200);
      id = putNewman(doc, m, d, { x: 300, y: 300 });
    });
    const [front, back] = doc.shapes.get(id)!.frame!.atoms;
    doc.edit('Bond', () => doc.addBond(mine[2], front, 1));
    doc.edit('Delete', () => doc.removeAtom(back));
    expect(doc.shapes.get(id)!.frame!.atoms.filter((x) => mine.includes(x))).toEqual([]);
    doc.edit('Redraw', () => putNewman(doc, m, d, { x: 300, y: 300 }, id));
    expect(mine.every((x) => doc.atoms.has(x))).toBe(true);
  });

  it('an attached label names what is left; a ring fill that lost a corner goes', () => {
    const doc = new Doc();
    let a: number[] = [], cap = 0, ring: number[] = [], fill = 0;
    doc.edit('build', () => {
      a = chainOf(doc, 4, 0, 0);
      cap = doc.addCaption({ x: 20, y: 30, runs: [{ text: '1' }], justify: 'center', attach: { atoms: [a[0]], side: 'below', gap: 4, shift: 0, role: 'label' } }).id;
      ring = [];
      for (let i = 0; i < 6; i++) ring.push(doc.addAtom(200 + 14.4 * Math.cos((i * Math.PI) / 3), 14.4 * Math.sin((i * Math.PI) / 3), 6).id);
      for (let i = 0; i < 6; i++) doc.addBond(ring[i], ring[(i + 1) % 6], 1);
      fill = doc.addShape({ kind: 'ring', ring, x1: 186, y1: -14, x2: 214, y2: 14, filled: true }).id;
    });
    doc.edit('Erase', () => { doc.removeAtom(a[0]); doc.removeAtom(ring[0]); });
    expect(doc.captions.get(cap)!.attach!.atoms).toEqual([a[1]]);
    expect(doc.shapes.has(fill)).toBe(false);
  });

  it('an attached label whose whole structure is gone goes with it, and comes back with one undo', () => {
    const doc = new Doc();
    let a: number[] = [], cap = 0, frame = 0;
    doc.edit('build', () => {
      a = chainOf(doc, 3, 0, 0);
      cap = doc.addCaption({ x: 20, y: 30, runs: [{ text: '1' }], justify: 'center', attach: { atoms: [...a], side: 'below', gap: 4, shift: 0, role: 'label' } }).id;
      frame = doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: 60, y2: 40, frame: { atoms: [...a], captions: [cap], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } }).id;
    });
    doc.edit('Delete', () => { for (const id of a) doc.removeAtom(id); });
    expect(doc.captions.has(cap)).toBe(false);
    // (and a frame round both lets go of it too)
    expect(doc.shapes.get(frame)!.frame!.captions).toEqual([]);
    doc.undo();
    expect(doc.captions.get(cap)!.attach!.atoms).toEqual(a);
    expect(a.every((id) => doc.atoms.has(id))).toBe(true);
  });

  it('a structure held to a metal only through a ring bonded at its middle is still named once the metal goes', () => {
    // a cyclopentadienyl ring bonded η5 to iron, as in ferrocene (Housecroft and Sharpe, Inorganic
    // Chemistry, 5th ed., ch. 24); atomic numbers Fe 26, C 6 (IUPAC Periodic Table of the Elements)
    const doc = new Doc();
    let fe = 0, ring: number[] = [], arrow = 0;
    doc.edit('build', () => {
      fe = doc.addAtom(0, -30, 26).id;
      ring = [];
      for (let i = 0; i < 5; i++) ring.push(doc.addAtom(14 * Math.cos((2 * i * Math.PI) / 5), 14 * Math.sin((2 * i * Math.PI) / 5), 6).id);
      for (let i = 0; i < 5; i++) doc.addBond(ring[i], ring[(i + 1) % 5], 1);
      const mid = doc.addAtom(0, 0, 0, { multi: [...ring], ringOf: [...ring] }).id;
      doc.addBond(fe, mid, 1);
      arrow = doc.addArrow({ ...LOOK, tail: { x: 80, y: 0 }, head: { x: 140, y: 0 }, step: { reactants: ['a' + fe], products: [], above: [], below: [], manual: true } }).id;
    });
    doc.edit('Delete', () => doc.removeAtom(fe));
    expect(doc.arrows.get(arrow)!.step!.reactants).toEqual(['a' + ring[0]]);
  });

  it('an animation pairing lets go of the pairs that name a deleted atom', () => {
    const doc = new Doc();
    let a: number[] = [], b: number[] = [], arrow = 0;
    doc.edit('build', () => {
      a = chainOf(doc, 3, 0, 0);
      b = chainOf(doc, 3, 0, 60);
      arrow = doc.addArrow({ ...LOOK, tail: { x: 80, y: 0 }, head: { x: 140, y: 0 }, morph: { pairs: [[a[0], b[0]], [a[1], b[1]]], exact: true, shifts: [[a[0], a[1], a[2]]] } }).id;
    });
    doc.edit('Delete', () => doc.removeAtom(a[0]));
    expect(doc.arrows.get(arrow)!.morph).toEqual({ pairs: [[a[1], b[1]]], exact: true });
    doc.edit('Delete', () => doc.removeAtom(b[1]));
    expect(doc.arrows.get(arrow)!.morph).toBeUndefined();
  });

  it('a tidying step that throws still ends the step, and Undo takes it back', () => {
    const doc = new Doc();
    let a: number[] = [];
    doc.edit('build', () => { a = chainOf(doc, 3, 0, 0); });
    doc.beforeCommit = () => { throw new Error('tidying failed'); };
    expect(() => doc.edit('Delete', () => doc.removeAtom(a[0]))).toThrow('tidying failed');
    doc.beforeCommit = undefined;
    expect(doc.editing).toBe(false);
    expect(doc.atoms.has(a[0])).toBe(false);
    doc.undo();
    expect(doc.atoms.has(a[0])).toBe(true);
  });

  it('a delete in a very large structure with a frame and a label round it is quick', () => {
    const doc = new Doc();
    const n = 40000;
    let a: number[] = [], frame = 0, cap = 0;
    doc.bulk(() => {
      a = chainOf(doc, n, 0, 0);
      frame = doc.addShape({ kind: 'rect', x1: -10, y1: -10, x2: n * 14.4, y2: 10, frame: { atoms: [...a], captions: [], arrows: [], shapes: [], padX: 4, padY: 4, fit: true } }).id;
      cap = doc.addCaption({ x: 20, y: 30, runs: [{ text: '1' }], justify: 'center', attach: { atoms: [...a], side: 'below', gap: 4, shift: 0, role: 'label' } }).id;
    });
    const t0 = performance.now();
    doc.edit('Delete', () => doc.removeAtom(a[n / 2]));
    const took = performance.now() - t0;
    expect(doc.shapes.get(frame)!.frame!.atoms.length).toBe(n - 1);
    expect(doc.captions.get(cap)!.attach!.atoms.length).toBe(n - 1);
    // (a generous bound: each list was searched once for every atom in it before, a second or more)
    expect(took).toBeLessThan(300);
  });

  it('is undone in one step with the delete', () => {
    const doc = new Doc();
    let a: number[] = [], arrow = 0;
    doc.edit('build', () => {
      a = chainOf(doc, 3, 0, 0);
      arrow = doc.addArrow({ ...LOOK, tail: { x: 80, y: 0 }, head: { x: 140, y: 0 }, step: { reactants: ['a' + a[0]], products: [], above: [], below: [], manual: true } }).id;
    });
    doc.edit('Delete', () => doc.removeAtom(a[0]));
    doc.undo();
    expect(doc.atoms.has(a[0])).toBe(true);
    expect(doc.arrows.get(arrow)!.step!.reactants).toEqual(['a' + a[0]]);
  });
});

describe('Torsional energy chart names after save and reopen', () => {
  const torsion = { a: 0, d: 0 } as never;
  const chart = (name: string) => {
    const doc = new Doc();
    doc.edit('add', () => doc.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 10, y2: 10, torsion, name: 'Torsional energy chart' }));
    const id = [...doc.shapes.keys()][0];
    doc.edit('Rename', () => doc.updateShape(id, { name }));
    return doc;
  };
  const nameOf = (d: Doc) => [...d.shapes.values()].find((s) => s.torsion)!.name;

  it('a chart renamed to the old name by hand keeps it when saved and opened again, twice', async () => {
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const { readCdxml } = await import('../src/io/cdxml');
    const once = readCdxml(writeCdxml(chart('Torsional energy diagram'))).doc;
    expect(nameOf(once)).toBe('Torsional energy diagram');
    expect(nameOf(readCdxml(writeCdxml(once)).doc)).toBe('Torsional energy diagram');
  });

  it('a file from before charts were named still gets the chart name, and other names stay', async () => {
    const { writeCdxml } = await import('../src/io/cdxml-write');
    const { readCdxml } = await import('../src/io/cdxml');
    // (written as an older version did: without the mark)
    const at = './torsion-named';
    const { asOlderTorsionFile } = await import(/* @vite-ignore */ at) as typeof import('./torsion-named');
    const older = (d: Doc) => readCdxml(asOlderTorsionFile(writeCdxml(d))).doc;
    expect(nameOf(older(chart('Torsional energy diagram')))).toBe('Torsional energy chart');
    expect(nameOf(older(chart('Butane scan')))).toBe('Butane scan');
  });
});

describe('Energy Diagram window values in meV and hartree', () => {
  // (loading the window takes seconds on a busy machine: not counted in the first test's time)
  beforeAll(async () => { await import('../src/ui/energy-dialog'); }, 60_000);
  const diagram = (unit: string) => ({
    quantity: 'ΔG', unit, style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
    paths: [{ name: 'R1', color: '#000000', points: ['SM', 'TS', 'P', 'Q'].map((label, i) => ({ label, g: i === 1 ? 10 : -i })) }],
  });
  const openDialog = () => [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;

  it('turns them into the new unit when the unit changes, instead of blanking them', async () => {
    const { askEnergy } = await import('../src/ui/energy-dialog');
    const got = askEnergy(diagram('kcal/mol') as never, { w: 300, h: 180 });
    await tick();
    const d = openDialog();
    const cellAt = (k: number) => [...d.querySelectorAll<HTMLInputElement>('.energy-table tbody input[data-g="0"]')][k];
    const type = (k: number, v: string) => { cellAt(k).value = v; cellAt(k).dispatchEvent(new Event('input', { bubbles: true })); };
    type(1, '5 meV');
    type(2, '0.1 Eh');
    type(3, '-0.01 hartree');
    const unit = d.querySelector<HTMLSelectElement>('select[name=unit]')!;
    unit.value = 'eV';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    // 5 meV = 0.005 eV; 0.1 Eh = 2.72114 eV and −0.01 Eh = −0.272114 eV (1 Eh = 27.211386 eV, CODATA 2018)
    expect([1, 2, 3].map((k) => cellAt(k).value)).toEqual(['0.005 eV', '2.72114 eV', '-0.272114 eV']);
    // (a value typed in the window's own units still converts as before: none here, and a plain number stays)
    expect(cellAt(0).value).toBe('0');
    unit.value = 'kcal/mol';
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    // 0.1 Eh = 62.751 kcal/mol (627.5095 kcal/mol per Eh, CODATA 2018); 5 meV = 0.115303 kcal/mol (0.005 × 23.06055: 96.485332 kJ/mol per eV, CODATA 2018, over 4.184 kJ per kcal)
    expect(cellAt(2).value).toBe('62.7509 kcal/mol');
    expect(cellAt(1).value).toBe('0.115303 kcal/mol');
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect((await got)!.paths[0].points[2].g).toBeCloseTo(62.7509, 4);
  });

  it('still leaves a value with no number, or a word that only ends like a unit, as no number', async () => {
    const { convertTypedUnit, energyNumber } = await import('../src/ui/energy-dialog');
    expect(convertTypedUnit('meV', 'eV')).toBeNull();
    expect(convertTypedUnit('5 Eh', 'eV')).toBe('136.057 eV');
    expect(energyNumber('12abc')).toBeNull();
    expect(energyNumber('5 meV', 'eV')).toBeNull();
  });

  it('reads hartree and eV written in any case and as E_h or Eₕ, but never MeV as meV', async () => {
    const { convertTypedUnit, energyNumber } = await import('../src/ui/energy-dialog');
    // 0.1 Eh = 2.72114 eV (1 Eh = 27.211386 eV, CODATA 2018)
    for (const t of ['0.1 Hartree', '0.1 HARTREE', '0.1 hartrees', '0.1 E_h', '0.1 Eₕ', '0.1 EH']) expect(convertTypedUnit(t, 'eV')).toBe('2.72114 eV');
    // 1 eV = 23.0605 kcal/mol (96.485332 kJ/mol per eV, CODATA 2018, over 4.184 kJ per kcal)
    expect(convertTypedUnit('1 EV', 'kcal/mol')).toBe('23.0605 kcal/mol');
    // (MeV, a million eV, is not meV, a thousandth of one: left as no number)
    expect(convertTypedUnit('5 MeV', 'eV')).toBeNull();
    expect(energyNumber('5 MeV')).toBeNull();
    expect(energyNumber('5 MEV')).toBeNull();
  });
});

describe('A text box being typed in ▸ the touch-mode pad over it', () => {
  /** The pad over the text "ab" at the page's corner, with the drawing's canvas under it; `run` with both. */
  function withPad(run: (ta: HTMLTextAreaElement, under: HTMLCanvasElement, onText: { x: number; y: number }, off: { x: number; y: number }) => void): void {
    const host = document.createElement('div');
    const under = document.createElement('canvas');
    document.body.append(under, host);
    const h: EditorHost = { host, view: { scale: 1 }, toScreen: (p) => p, measure: (t, size) => t.length * size * 0.5, defaultSize: 10, redraw: () => {} };
    const ed = new CaptionEditor(h, { x: 0, y: 0 }, { runs: [{ text: 'ab' }] }, {}, () => {});
    const ta = host.querySelector('textarea')!;
    ta.classList.add('scribble-pad');
    // (a point on the text, and one on the pad clear of it)
    let onText: { x: number; y: number } | null = null;
    for (let y = -15; y <= 15 && !onText; y++) for (let x = 0; x <= 10 && !onText; x++) if (ed.hit({ x, y }) === 'text') onText = { x, y };
    const off = { x: 200, y: 40 };
    expect(onText).not.toBeNull();
    expect(ed.hit(off)).toBeNull();
    const doc = document as unknown as { elementsFromPoint?: (x: number, y: number) => Element[] };
    const had = doc.elementsFromPoint;
    doc.elementsFromPoint = () => [ta, under];
    try { run(ta, under, onText!, off); } finally {
      if (had) doc.elementsFromPoint = had; else delete doc.elementsFromPoint;
      ed.finish();
    }
  }

  it('leaves a right-click on the text itself to the field, and still passes one off the text to the drawing', () => {
    withPad((ta, under, onText, off) => {
      const got: string[] = [];
      under.addEventListener('contextmenu', () => got.push('menu'));
      const onIt = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: onText.x, clientY: onText.y, button: 2 });
      ta.dispatchEvent(onIt);
      expect(onIt.defaultPrevented).toBe(false);
      expect(got).toEqual([]);
      const offIt = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: off.x, clientY: off.y, button: 2 });
      ta.dispatchEvent(offIt);
      expect(offIt.defaultPrevented).toBe(true);
      expect(got).toEqual(['menu']);
    });
  });

  it('passes a double-click and a pointer moving to the drawing, but not a pen writing', () => {
    withPad((ta, under, _onText, off) => {
      const frames: FrameRequestCallback[] = [];
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((f) => { frames.push(f); return frames.length; });
      const flush = () => { for (const f of frames.splice(0)) f(0); };
      const got: string[] = [];
      for (const t of ['dblclick', 'pointermove']) under.addEventListener(t, (e) => got.push(`${e.type} ${(e as MouseEvent).clientX} ${(e as PointerEvent).pointerType ?? ''}`));
      ta.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: off.x, clientY: off.y }));
      ta.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientX: off.x, clientY: off.y, pointerType: 'mouse' }));
      flush();
      ta.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientX: off.x + 1, clientY: off.y, pointerType: 'pen' }));
      flush();
      ta.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientX: off.x + 2, clientY: off.y, pointerType: 'pen', buttons: 1 }));
      flush();
      expect(got).toEqual([`dblclick ${off.x} `, `pointermove ${off.x} mouse`, `pointermove ${off.x + 1} pen`]);
    });
  });
  it('sends hover moves on once a frame, the latest only', () => {
    withPad((ta, under, _onText, off) => {
      const frames: FrameRequestCallback[] = [];
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation((f) => { frames.push(f); return frames.length; });
      const looks = vi.spyOn(document as unknown as { elementsFromPoint: (x: number, y: number) => Element[] }, 'elementsFromPoint');
      const got: number[] = [];
      under.addEventListener('pointermove', (e) => got.push(e.clientX));
      for (let i = 0; i < 3; i++) ta.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientX: off.x + i, clientY: off.y, pointerType: 'mouse' }));
      expect(got).toEqual([]);
      expect(frames.length).toBe(1);
      for (const f of frames.splice(0)) f(0);
      expect(got).toEqual([off.x + 2]);
      expect(looks).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps a pen double-tap (Scribble selecting a word) from the drawing', () => {
    withPad((ta, under, onText) => {
      const got: string[] = [];
      under.addEventListener('dblclick', () => got.push('dblclick'));
      ta.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: onText.x, clientY: onText.y, pointerType: 'pen', button: 0, buttons: 1 }));
      ta.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: onText.x, clientY: onText.y, pointerType: 'pen', button: 0 }));
      // (the press placed the caret, which lays the field out again: in touch mode it is still the pad)
      ta.classList.add('scribble-pad');
      const tap = new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: onText.x, clientY: onText.y });
      ta.dispatchEvent(tap);
      expect(got).toEqual([]);
      expect(tap.defaultPrevented).toBe(false);
      // (a mouse's double-click there still reaches the drawing)
      ta.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: onText.x, clientY: onText.y, pointerType: 'mouse', button: 0, buttons: 1 }));
      ta.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: onText.x, clientY: onText.y }));
      expect(got).toEqual(['dblclick']);
    });
  });

  it("gives the pen's barrel button the spelling menu on the text, and the field's own menu when there is none", () => {
    withPad((ta, _under, onText) => {
      const asked: number[][] = [];
      vi.spyOn(CaptionEditor.prototype, 'contextMenu').mockImplementation((_p, x, y) => { asked.push([x, y]); });
      ta.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: onText.x, clientY: onText.y, pointerType: 'pen', button: 2, buttons: 2 }));
      expect(asked).toEqual([[onText.x, onText.y]]);
      expect(ta.classList.contains('scribble-pad')).toBe(true);
      // (no menu of ours came up for that spot: the field's own menu shows)
      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: onText.x, clientY: onText.y, button: 2 });
      ta.dispatchEvent(menu);
      expect(menu.defaultPrevented).toBe(false);
    });
  });
});
