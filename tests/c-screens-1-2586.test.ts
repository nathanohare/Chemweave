// @vitest-environment jsdom
//
// Slides, Canvas and other screens: one describe for each Fixed line of changes/c-screens-1-2586.md
// (coordinators #2586). The drawings and numbers are made here, to check what the windows do with them.

import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [], registerBundledFonts: () => undefined }));

const geomView = vi.hoisted(() => ({ answer: null as null | ((v: unknown) => void) }));
vi.mock('../src/ui/geom-view-dialog', () => ({ askGeomView: () => new Promise((r) => { geomView.answer = r; }) }));

import { Doc, type Contents } from '../src/model';
import { ACS_1996 } from '../src/style';
import { Deck } from '../src/deck/deck';
import { targetKey, type Anim } from '../src/deck/animation';
import { newDiagram } from '../src/design/diagrams';
import type { EnergyData } from '../src/design/energy';
import { equivSigns } from '../src/morph/clip';
import { pairSolid, walkMatch } from '../src/morph/rotate';
import { sceneOf } from '../src/morph/scene';
import { Renderer, withMeasure } from '../src/render/renderer';
import { chartFromRange } from '../src/sheet/chart';
import { CHART_PRESETS } from '../src/sheet/chart-box';
import { Workbook } from '../src/sheet/workbook';
import { arialWidth } from '../src/text-metrics';
import type { GeomViewChoice } from '../src/ui/geom-view-dialog';
import { AnimationUI, pickHighlight } from '../src/ui/animation-ui';
import { ArrangeDialog } from '../src/ui/arrange-dialog';
import { closeChartPane, openChartPane, rechart } from '../src/ui/chart-editor';
import { askDiagram } from '../src/ui/diagram-dialog';
import { askEnergy } from '../src/ui/energy-dialog';
import { EXAMPLES } from '../src/ui/equation-dialog';
import { FeedbackDialog } from '../src/ui/feedback-dialog';
import { KnowledgeBaseWindow, type KnowledgeBaseHost } from '../src/ui/knowledge-base';
import { LabCalculatorPane } from '../src/ui/lab-calc-dialog';
import { Presenter } from '../src/ui/present';
import { PresenterView } from '../src/ui/presenter-view';
import { SlideComments } from '../src/ui/slide-comments';

/* eslint-disable @typescript-eslint/no-explicit-any */
beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  const ctx: unknown = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? (x: string) => ({ width: x.length * 5 }) : () => undefined), set: () => true });
  HTMLCanvasElement.prototype.getContext = (() => ctx) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show = dlg.showModal;
  dlg.close = function (this: HTMLDialogElement) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});
beforeEach(() => { document.body.replaceChildren(); });
const raf = window.requestAnimationFrame;
afterEach(() => { closeChartPane(); vi.restoreAllMocks(); vi.unstubAllGlobals(); window.requestAnimationFrame = raf; });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const noop = () => undefined;
const slides = (n: number): Deck => { const d = Deck.blank(new Doc()); d.attach(); for (let i = 1; i < n; i++) d.addSlide('blank'); return d; };
const button = (root: ParentNode, text: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text)!;

/** 2-Methylpentane's carbons, C1–C2(–C6)–C3–C4–C5 as a zigzag, put in the document in the order `order`, turned by `turn` about y. */
function pose(order: number[], turn: number, double?: [number, number], at: [number, number, number][] = [[0, 0, 0], [12, 7, 0], [24, 0, 0], [36, 7, 0], [48, 0, 0], [12, 21, 4]], bonds: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [1, 5]]) {
  const doc = new Doc();
  doc.style = { ...ACS_1996 };
  const ids: number[] = [];
  doc.edit('pose', () => {
    for (const i of order) {
    const [x, y, z] = at[i], c = Math.cos(turn), s = Math.sin(turn), p: [number, number, number] = [c * x + s * z, y, c * z - s * x];
    ids[i] = doc.addAtom(p[0], p[1], 6, { xyz: p }).id;
  }
  for (const [a, b] of bonds) doc.addBond(ids[a], ids[b], double && a === double[0] && b === double[1] ? 2 : 1);
  });
  const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
  return { scene: withMeasure(arialWidth, () => sceneOf(doc, order.map((i) => ids[i]), r)), ids };
}

describe('two 3-D poses drawn in different orders', () => {
  it('are paired by their bonds, not by the order they were drawn in', () => {
    const A = pose([0, 1, 2, 3, 4, 5], 0), B = pose([3, 5, 0, 2, 1, 4], 0.5);
    const [map] = pairSolid(A.scene, B.scene);
    const bonds = new Set([...B.scene.bonds.values()].map((b) => [b.b, b.e].sort().join('|')));
    const kept = [...A.scene.bonds.values()].filter((b) => bonds.has([map.get(b.b)!, map.get(b.e)!].sort().join('|'))).length;
    expect([map.size, kept]).toEqual([6, 5]);
    // the same order is kept as it is
    const C = pose([0, 1, 2, 3, 4, 5], 0.5);
    expect(pairSolid(A.scene, C.scene)[1]).toBe('document order');
  });
  it('keep a double bond on its atoms, and are no mirror images', () => {
    // but-1-ene's carbons as a U whose two ends look alike, all bonds one length, turned half way round about the axis between them (no source needed: made-up places)
    const u: [number, number, number][] = [[0, 0, 0], [0, 14, 0], [14, 14, 0], [14, 0, 0]], chain: [number, number][] = [[0, 1], [1, 2], [2, 3]];
    const A = pose([0, 1, 2, 3], 0, [0, 1], u, chain), B = pose([1, 3, 0, 2], Math.PI, [0, 1], u, chain);
    const [map] = pairSolid(A.scene, B.scene);
    expect(A.ids.map((a) => map.get(String(a)))).toEqual(B.ids.map(String));
    // (a chain bent out of the plane: turned, each atom lands on itself, never on the other end's)
    const bent: [number, number, number][] = [[0, 0, 5], [0, 14, 0], [14, 14, 0], [14, 0, 5]];
    const C = pose([0, 1, 2, 3], 0, [0, 1], bent, chain), D = pose([2, 0, 3, 1], 2, [0, 1], bent, chain);
    expect(C.ids.map((a) => pairSolid(C.scene, D.scene)[0].get(String(a)))).toEqual(D.ids.map(String));
  });
  it('of a large molecule are paired in a moment', () => {
    // a sheet of 30 × 30 carbons, its atoms in another order (no source needed: made-up places)
    const n = 30, at: [number, number, number][] = [], bonds: [number, number][] = [];
    for (let i = 0; i < n * n; i++) { const x = i % n, y = Math.floor(i / n); at.push([14 * x, 14 * y, (x * x) / 9 + (i === 5 ? 6 : 0)]); if (x) bonds.push([i - 1, i]); if (y) bonds.push([i - n, i]); }
    const all = at.map((_, i) => i), A = pose(all, 0, undefined, at, bonds), B = pose(all.map((i) => (i * 7) % (n * n)), 0.7, undefined, at, bonds);
    // (a budget, not a race: the pairs of all atoms with all others took many seconds)
    const t = performance.now(), [map] = pairSolid(A.scene, B.scene);
    expect(performance.now() - t).toBeLessThan(5000);
    expect(map.size).toBe(n * n);
    expect(map.get(String(A.ids[7]))).toBe(String(B.ids[7]));
  });
  it('match a drawing to a pose with an atom that has no 3-D place', () => {
    const A = pose([0, 1, 2, 3, 4, 5], 0), B = pose([0, 1, 2, 3, 4, 5], 0);
    delete B.scene.nodes.get(String(B.ids[4]))!.xyz;
    const seed = new Map(A.ids.map((a, i) => [String(a), String(B.ids[i])]));
    expect(walkMatch(A.scene, B.scene, seed).get(String(A.ids[0]))).toBe(String(B.ids[0]));
  });
});

describe('an equivalency sign in Animate Reaction', () => {
  it('is not made of hidden lines', () => {
    const doc = new Doc();
    doc.edit('sign', () => { for (const y of [0, 4]) doc.addShape({ kind: 'line', x1: 0, y1: y, x2: 12, y2: y }); });
    expect(equivSigns(doc)).toHaveLength(1);
    doc.edit('hide', () => { for (const s of [...doc.shapes.values()]) doc.updateShape(s.id, { hidden: true }); });
    expect(equivSigns(doc)).toHaveLength(0);
  });
});

describe('the comment picked on a slide', () => {
  it('is let go of when another slide shows', () => {
    const d = slides(2), section = document.createElement('section'), host = document.createElement('div');
    const note = (id: number, text: string) => ({ id, x: 5, y: 5, author: 'Researcher', date: '2026-01-01T00:00:00Z', text });
    d.setComments([note(0, 'One'), note(1, 'Two')], 'Comment', 0);
    d.setComments([note(0, 'Three'), note(1, 'Four')], 'Comment', 1);
    d.go(0);
    document.body.append(section, host);
    const sc = new SlideComments(section, host, { deck: () => d, anchor: () => null, view: () => ({ ox: 0, oy: 0, scale: 1 }) as never, askName: async () => true, flash: noop, focus: noop, closeMaster: noop, reveal: noop });
    sc.show(true);
    sc.step(true);
    const picked = () => (sc as unknown as { active: number | null }).active;
    expect(picked()).not.toBeNull();
    d.go(1);
    sc.slideChanged();
    expect(picked()).toBeNull();
    // (Next goes on to a comment of the slide showing, and keeps it picked as the slide is drawn again)
    sc.step(true);
    const now = picked();
    sc.slideChanged();
    expect(now).not.toBeNull();
    expect(picked()).toBe(now);
  });
});

describe('a slide only looked at while a rehearsal is paused', () => {
  it('gets no time of its own', () => {
    const p = Object.create(Presenter.prototype) as any;
    const times = new Map<number, number>();
    p.rehearse = { i: 2, looking: true, times, before: 0, rec: null, t0: 0, paused: 0, recordings: new Map(), latest: new Map(), pending: [] };
    p.elapsed = () => 0;
    p.closeSlide();
    expect([...times]).toEqual([]);
    p.rehearse = { ...p.rehearse, i: 1, looking: false };
    p.elapsed = () => 4.2;
    p.closeSlide();
    expect([...times]).toEqual([[1, 4.2]]);
  });
});

describe('a kiosk show in the audience’s window', () => {
  it('takes no clicks or keys to go on, only Esc', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(window, 'open').mockReturnValue(null);
    const at = async (kiosk: boolean, key: string) => {
      const pv = new PresenterView() as any;
      await pv.start(slides(3), 0, { kiosk });
      const keys = vi.spyOn(pv, 'onKey').mockImplementation(noop), next = vi.spyOn(pv, 'next').mockImplementation(noop);
      pv.heard({ kind: 'key', key });
      const got = keys.mock.calls.length + next.mock.calls.length;
      keys.mockRestore(); next.mockRestore();
      await pv.stop();
      return got;
    };
    expect([await at(false, 'click'), await at(true, 'click'), await at(true, 'ArrowRight'), await at(true, 'Escape')]).toEqual([1, 0, 0, 1]);
  });
});

describe('the Animation Painter on another slide', () => {
  const paint = (trigger: Anim['trigger'], elsewhere = true, start: Anim['start'] = 'click') => {
    const doc = new Doc();
    let id = 0;
    doc.edit('box', () => { id = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 10, y2: 10 }).id; });
    const from = { kind: 'shape', sel: { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([90]) } };
    let got: Anim[] = [];
    const slide = {};
    const fake = {
      painter: { anims: [{ target: { kind: 'shape', id: 90 }, effect: 'fade', start, dur: 0.5, delay: 0, trigger }], from, slide, sticky: false },
      hooks: { doc: () => doc, deck: () => ({ current: elsewhere ? {} : slide }), selection: () => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set([id]) }) },
      anims: () => [], setAnims: (a: Anim[]) => { got = a; }, stopPainter: noop, picked: null,
    };
    expect((AnimationUI.prototype as any).paint.call(fake)).toBe(true);
    return { start: got[0].start, trigger: got[0].trigger && targetKey(got[0].trigger), own: targetKey({ kind: 'shape', id }) };
  };
  it('does not start on a click of whatever has the same number there', () => {
    expect(paint({ kind: 'shape', id: 91 }).trigger).toBeUndefined();
    // (one that waited for that click, with others or after them, waits for a click still)
    expect(paint({ kind: 'shape', id: 91 }, true, 'after').start).toBe('click');
    expect(paint({ kind: 'shape', id: 91 }, false, 'after').start).toBe('after');
    const self = paint({ kind: 'shape', id: 90 });
    expect(self.trigger).toBe(self.own);
    expect(paint({ kind: 'shape', id: 91 }, false).trigger).toBe(targetKey({ kind: 'shape', id: 91 }));
  });
});

/** A sheet of `cols` columns: numbered headings, then two rows. */
function wide(cols: number) {
  const wb = new Workbook(), s = wb.sheets[0];
  wb.edit('fill', () => { for (let c = 0; c < cols; c++) { s.setInput(0, c, `S${c}`); s.setInput(1, c, String(c)); s.setInput(2, c, String(c + 1)); } });
  return s;
}

describe('a highlight picked in the Animations pane', () => {
  it('is let go of once something else is selected', () => {
    const doc = new Doc();
    const ids: number[] = [];
    doc.edit('draw', () => { for (const x of [0, 14]) ids.push(doc.addAtom(x, 0, 6, { highlight: '#ffff00' } as never).id); doc.addBond(ids[0], ids[1]); });
    const sel = (atoms: number[]) => ({ atoms: new Set(atoms), bonds: new Set<number>(), captions: new Set<number>(), arrows: new Set<number>(), shapes: new Set<number>() });
    let now = sel(ids);
    let made: Anim[] = [];
    const ui = Object.assign(Object.create(AnimationUI.prototype, { picked: { value: null, writable: true } }), {
      painter: null, refresh: noop, hooks: { doc: () => doc, deck: () => ({ current: null }), selection: () => now, flash: noop, select: noop }, anims: () => [], setAnims: (a: Anim[]) => { made = a; },
    });
    const kind = () => { ui.picked = null; ui.applyEffect('fade', false); return made.map((a) => a.target.kind); };
    pickHighlight(now);
    ui.selectionChanged();
    expect(kind()).toEqual(['highlight', 'highlight']);
    now = sel([]);
    ui.selectionChanged();
    now = sel(ids);
    ui.selectionChanged();
    expect(kind()).toEqual(['atom']);
  });
});

describe('a chart of a table with many columns', () => {
  it('is charted again without looking for each series among all the others', () => {
    const s = wide(40), r = { r1: 0, c1: 0, r2: 2, c2: 39 };
    const c = chartFromRange(s, r, 'line')!;
    let read = 0;
    const counted = { ...c, series: c.series.map((o) => new Proxy({ ...o, name: 'Mine', color: '#123456' } as typeof o, { get: (t, k) => { if (k === 'y') read++; return Reflect.get(t, k); } })) };
    const got = rechart(counted, s, r);
    expect(got.series.map((o) => o.name)).toEqual(c.series.map(() => 'Mine'));
    expect(read).toBeLessThan(10 * c.series.length);
  });
});

describe('the chart pane', () => {
  // (one pane for the whole run, which says things through the first one it was given)
  const said: string[] = [];
  const open = () => {
    said.length = 0;
    const box = CHART_PRESETS[0].make(300, 200);
    let now = box;
    const steps: unknown[] = [];
    (window as any).requestAnimationFrame = () => 0;
    openChartPane({ current: () => now, commit: (b) => { now = b; steps.push(b.cells); }, remove: noop, undo: noop, redo: noop }, (m) => { said.push(m); });
    return { steps, pane: document.getElementById('chart-pane')! };
  };
  it('puts a change still waiting on the page before a template replaces it', () => {
    const { steps, pane } = open();
    pane.querySelector<HTMLButtonElement>('.cpane-kinds [aria-checked="false"], .cpane-kinds button:last-child')!.click();
    const before = steps.length;
    pane.querySelectorAll<HTMLButtonElement>('.cpane-menu button')[0].click();
    expect(steps.length - before).toBe(2);
  });
  it('refuses cells that would run past the edge of the sheet, and says so', () => {
    const { pane, steps } = open();
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { types: ['text/plain'], getData: (t: string) => (t === 'text/plain' ? '1\t'.repeat(16384) + '1' : '') } });
    pane.querySelector('.cpane-grid')!.dispatchEvent(e);
    expect(said.join()).toMatch(/^The copied cells don't fit there/);
    expect(steps).toEqual([]);
  });
});

const energy = (points: EnergyData['paths'][number]['points'], paths = 1): EnergyData => ({
  quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
  paths: Array.from({ length: paths }, (_, j) => ({ name: `R${j + 1}`, color: j ? '#ff0000' : '#000000', points: points.map((p) => ({ ...p })) })),
} as EnergyData);
const openEnergy = async (data: EnergyData) => {
  const got = askEnergy(data, { w: 300, h: 180 });
  await tick();
  const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
  return { d, done: async () => { d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true })); return (await got)!; } };
};
const paste = (d: Element, text: string) => {
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { getData: (t: string) => (/plain|^text$/i.test(t) ? text : '') } });
  d.querySelector('.energy-table tbody tr [data-g]')!.dispatchEvent(e);
};

describe('energies pasted into the Energy Diagram window for several pathways', () => {
  it('make a pathway for each column', async () => {
    const w = await openEnergy(energy([{ label: 'SM', g: 0 }, { label: 'TS', g: 1 }]));
    paste(w.d, '0\t0\t0\n12\t15\t18');
    expect((await w.done()).paths.map((p) => p.points.map((x) => x.g))).toEqual([[0, 12], [0, 15], [0, 18]]);
  });
  it('are not cut off at an empty column, and those past the most there can be are said to be left out', async () => {
    const w = await openEnergy(energy([{ label: 'SM', g: 0 }, { label: 'TS', g: 1 }]));
    paste(w.d, 'A\t0\t\t\tC\t0\nB\t12\t\t\tD\t18');
    const got = await w.done();
    expect(got.paths.at(-1)!.points.map((x) => [x.label, x.g])).toEqual([['C', 0], ['D', 18]]);
    // (a line whose names are left empty, among lines with names, has the same two pathways)
    const u = await openEnergy(energy([{ label: 'SM', g: 0 }, { label: 'TS', g: 1 }]));
    paste(u.d, 'A\t0\tC\t1\n\t12\t\t15');
    expect((await u.done()).paths.map((p) => p.points.map((x) => x.g))).toEqual([[0, 12], [1, 15]]);
    const v = await openEnergy(energy([{ label: 'SM', g: 0 }, { label: 'TS', g: 1 }]));
    paste(v.d, `${'1\t'.repeat(40)}1\n${'2\t'.repeat(40)}2`);
    const note = v.d.querySelector<HTMLElement>('.energy-import-note')!;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toMatch(/^A diagram has up to \d+ pathways, so the last \d+ pathways of what you pasted were left out\.$/);
    await v.done();
  });
});

describe('Geometry View from the Energy Diagram window', () => {
  it('changes the species it was opened for, when the table was made again meanwhile', async () => {
    const geom = [{ el: 'O', x: 0, y: 0, z: 0 }, { el: 'H', x: 1, y: 0, z: 0 }];
    const structure = { edit: async () => null, paste: async () => ({ error: '' }), fromText: async () => ({ error: '' }), thumb: noop };
    const got = askEnergy(energy([{ label: 'SM', g: 0, geom }, { label: 'P', g: -5, geom }] as never), { w: 300, h: 180 }, undefined, undefined, structure as never);
    await tick();
    const d = document.querySelector<HTMLDialogElement>('dialog.energy-dialog')!;
    d.querySelectorAll<HTMLButtonElement>('.energy-table tbody tr')[0].querySelector<HTMLButtonElement>('button.energy-struct, .energy-struct button, [class*=struct]')!.click();
    [...document.querySelectorAll<HTMLButtonElement>('.popup-menu button')].find((b) => b.textContent!.startsWith('Geometry View'))!.click();
    await tick();
    const unit = d.querySelector<HTMLSelectElement>('select[name=quantity]')!;
    unit.dispatchEvent(new Event('change', { bubbles: true }));
    geomView.answer!('remove' as unknown as GeomViewChoice);
    await tick();
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect((await got)!.paths[0].points.map((p) => !!p.geom)).toEqual([false, true]);
  });
});

describe('the level of theory in an energy diagram’s caption', () => {
  // no source needed: made-up energies, to check the words beside them
  const file = (label: string, k: number) => ({ label, g: k, eh: -100 + k / 1000, ehs: { G: -100 + k / 1000, E: -101 + k / 1000 }, theory: 'B3LYP/6-31G(d)' });
  it('says “(electronic energies)” only while the axis shows them', async () => {
    const w = await openEnergy({ ...energy([file('SM', 0), file('P', -5)] as never), theory: 'B3LYP/6-31G(d)', theoryAuto: true } as EnergyData);
    const theory = w.d.querySelector<HTMLInputElement>('input[name=theory]')!, axis = w.d.querySelector<HTMLSelectElement>('select[name=quantity]')!;
    const to = (v: string) => { axis.value = v; axis.dispatchEvent(new Event('change', { bubbles: true })); return theory.value; };
    expect(to('ΔE')).toBe('B3LYP/6-31G(d) (electronic energies)');
    expect(to('ΔG')).toBe('B3LYP/6-31G(d)');
    // one typed by hand stays
    theory.value = 'my own method';
    expect(to('ΔE')).toBe('my own method');
    await w.done();
  });
});

describe('a span between two states of an energy diagram', () => {
  it('stays on the pathway it was started on when another is chosen before its end is clicked', async () => {
    const w = await openEnergy(energy([{ label: 'SM', g: 0 }, { label: 'TS', g: 10 }, { label: 'P', g: -5 }], 2));
    const pick = (path: number, col: number) => {
      const at = { pointerId: 1, clientX: 200, clientY: 100, bubbles: true, cancelable: true };
      w.d.querySelector(`[data-hit-path="${path}"][data-hit-col="${col}"]`)!.dispatchEvent(new PointerEvent('pointerdown', at));
      w.d.querySelector('svg.energy-stage-overlay')!.dispatchEvent(new PointerEvent('pointerup', at));
    };
    w.d.querySelector<HTMLButtonElement>('[data-act=span-mode]')!.click();
    pick(0, 0);
    w.d.querySelector<HTMLElement>('[data-path-pill="1"]')!.click();
    pick(0, 1);
    // (the bar shows that pathway again, the one Delete would take)
    expect(w.d.querySelector('[data-path-pill].active, [data-path-pill][aria-pressed="true"], [data-path-pill][aria-selected="true"]')?.getAttribute('data-path-pill')).toBe('0');
    expect((await w.done()).brackets).toEqual([{ path: 0, from: 0, to: 1 }]);
  });
});

describe('Cancel in Arrange Scheme', () => {
  it('leaves what could be redone', () => {
    const doc = new Doc();
    doc.edit('one', () => { doc.addAtom(0, 0); });
    doc.edit('two', () => { doc.addAtom(20, 0); });
    doc.undo();
    new ArrangeDialog({ apply: () => { doc.edit('Arrange', () => { doc.addAtom(50, 50); }); return true; }, undo: () => { doc.undo(); }, keepRedo: () => (doc as any).keepRedo() } as never).open();
    const d = document.querySelector<HTMLDialogElement>('dialog.arrange-dialog')!;
    d.querySelector<HTMLButtonElement>('.arrange-grid button')!.click();
    expect(doc.atoms.size).toBe(2);
    button(d, 'Cancel').click();
    expect(doc.atoms.size).toBe(1);
    expect(doc.canRedo()).toBe(true);
    doc.redo();
    expect([...doc.atoms.values()].map((a) => a.x)).toEqual([0, 20]);
  });
  it('leaves what could be redone in a presentation', () => {
    const d = slides(1) as any;
    d.addSlide('blank');
    d.addSlide('blank');
    d.undo();
    const back = d.keepRedo();
    d.addSlide('blank');
    d.undo();
    expect(d.canRedo()).toBe(true);
    back();
    d.redo();
    expect([d.slides.length, d.canRedo()]).toEqual([3, false]);
    // the app gives the window this
    expect(readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8')).toMatch(/new ArrangeDialog\(\{[^;]*keepRedo: /);
  });
});

describe('Apply in the Diagram window while a structure is still being read', () => {
  it('waits for the structure', async () => {
    let answer: (c: Contents) => void = noop, saved: Record<string, Contents> | undefined, closed = false;
    const chain = new Doc();
    chain.edit('chain', () => { chain.addBond(chain.addAtom(0, 0).id, chain.addAtom(12, 7).id); });
    const pending = askDiagram(newDiagram('process', 'Reactant\nProduct'), {
      preview: () => '', scale: 1, structures: {},
      structureHooks: { edit: async () => null, paste: () => new Promise<Contents>((r) => { answer = r; }), fromText: async () => ({ error: 'none' }), thumb: noop },
      onSaveStructures: (s) => { saved = s; },
    }).then(() => { closed = true; });
    const d = document.querySelector<HTMLDialogElement>('dialog.diagram-studio')!;
    d.querySelectorAll<HTMLButtonElement>('.dg-struct-btn')[1].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    button(d.querySelector('.popup-menu')!, 'Paste Structure').click();
    await tick();
    d.querySelector('form')!.requestSubmit();
    await tick();
    expect(closed).toBe(false);
    expect(d.textContent).toContain('A structure is still being read. Click Apply again to go on without it.');
    answer(chain.contents());
    await tick();
    // (it says so, and goes on only when asked again: what was read may come with a warning)
    expect(closed).toBe(false);
    expect(d.textContent).toContain('The structure was added. Click Apply to go on.');
    d.querySelector('form')!.requestSubmit();
    await pending;
    expect(Object.keys(saved ?? {})).toEqual(['2']);
  });
});

describe('Insert in the Energy Diagram window while a structure is still being read', () => {
  const start = async () => {
    let answer: (c: unknown) => void = noop, closed = false;
    const structure = { edit: async () => null, paste: () => new Promise((r) => { answer = r; }), fromText: async () => ({ error: '' }), thumb: noop };
    // no source needed: made-up energies
    const got = askEnergy(energy([{ label: 'SM', g: 0, geom: [{ el: 'O', x: 0, y: 0, z: 0 }] }, { label: 'P', g: -5 }] as never), { w: 300, h: 180 }, undefined, undefined, structure as never).then((v) => { closed = true; return v; });
    await tick();
    const d = document.querySelector<HTMLDialogElement>('dialog.energy-dialog')!;
    d.querySelector<HTMLButtonElement>('.energy-table tbody tr button.energy-structure')!.click();
    button(document.querySelector('.popup-menu')!, 'Paste Structure').click();
    await tick();
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await tick();
    const chain = new Doc();
    chain.edit('chain', () => { chain.addBond(chain.addAtom(0, 0).id, chain.addAtom(12, 7).id); });
    return { d, got, closed: () => closed, answer: (c: unknown = chain.contents()) => answer(c) };
  };
  it('waits for the structure', async () => {
    const w = await start();
    expect(w.closed()).toBe(false);
    w.answer();
    await tick(20);
    expect(w.closed()).toBe(false);
    expect(w.d.querySelector('.energy-import-note')!.textContent).toContain('The structure was added.');
    w.d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect((await w.got)!.paths[0].points[0].drawn?.atoms).toHaveLength(2);
  });
  it('stays open when the structure can’t be read, or the diagram is worked on meanwhile', async () => {
    const w = await start();
    w.answer({ error: 'No structure there.' });
    await tick(20);
    expect(w.closed()).toBe(false);
    w.d.remove();
    const v = await start();
    v.d.querySelector('.energy-table tbody tr [data-g]')!.dispatchEvent(new Event('input', { bubbles: true }));
    v.answer();
    await tick(20);
    expect(v.closed()).toBe(false);
  });
});

describe('Copy Text in Send Feedback', () => {
  const copy = async (works: boolean | void) => {
    document.body.replaceChildren();
    const dlg = new FeedbackDialog({ openWebPage: noop, copyText: async () => works, about: () => ({}), relay: '', send: async () => ({ number: 1, visibility: 'private' }) } as never);
    dlg.open('problem');
    const d = document.querySelector<HTMLDialogElement>('dialog.feedback-dialog')!;
    d.querySelector<HTMLInputElement>('input[type=text]')!.value = 'Wedge flips';
    button(d, 'Copy Text').click();
    await tick();
    const open = d.open;
    d.close();
    dlg.open('problem');
    return [open, document.querySelector<HTMLInputElement>('dialog.feedback-dialog input[type=text]')!.value];
  };
  it('keeps what was written when the clipboard can’t be used', async () => {
    expect(await copy(false)).toEqual([true, 'Wedge flips']);
    // (or when the window is closed before the clipboard answers: the draft is kept)
    document.body.replaceChildren();
    let answer: (v: boolean) => void = noop;
    const dlg = new FeedbackDialog({ openWebPage: noop, copyText: () => new Promise<boolean>((r) => { answer = r; }), about: () => ({}), relay: '', send: async () => ({ number: 1, visibility: 'private' }) } as never);
    dlg.open('problem');
    const first = document.querySelector<HTMLDialogElement>('dialog.feedback-dialog')!;
    first.querySelector<HTMLInputElement>('input[type=text]')!.value = 'Wedge flips';
    button(first, 'Copy Text').click();
    first.close();
    dlg.open('problem');
    answer(true);
    await tick();
    const again = document.querySelector<HTMLDialogElement>('dialog.feedback-dialog')!;
    expect([again.open, again.querySelector<HTMLInputElement>('input[type=text]')!.value]).toEqual([true, 'Wedge flips']);
    again.close();
    dlg.open('problem');
    expect(document.querySelector<HTMLInputElement>('dialog.feedback-dialog input[type=text]')!.value).toBe('Wedge flips');
    expect((await copy(true))[0]).toBe(false);
    expect(readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8')).toContain('copyText: copiedText');
  });
});

describe('Lab Calculator dilutions and equivalents', () => {
  const calc = (look: 'standard' | 'guided') => {
    const pane = new LabCalculatorPane({ look });
    const root: HTMLElement = pane.box.el;
    const rowOf = (label: string) => [...root.querySelectorAll<HTMLElement>('label.calc-row')].find((r) => r.querySelector('span')!.firstChild?.textContent === label)!.querySelector('input')!;
    const type = (input: HTMLInputElement, v: string) => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); };
    return { pane, root, rowOf, type };
  };
  it('says to make a dilution up to its final volume', () => {
    const { root, rowOf, type } = calc('standard');
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent!.startsWith('Dilution'))?.click();
    const [c1, c2, v2] = ['Stock concentration (c₁)', 'Final concentration (c₂)', 'Final volume (V₂)'].map((t) => [...root.querySelectorAll<HTMLElement>('label.calc-row')].find((r) => r.textContent!.includes(t[0] === 'F' && t[6] === 'v' ? 'Final volume' : t.split(' (')[0]))!.querySelector('input')!);
    type(c1, '10'); type(c2, '1'); type(v2, '100');
    // no source needed: C1V1 = C2V2, 10 to 1 in 100 mL takes 10 mL
    expect(root.querySelector('.calc-dl-recipe')!.textContent).toBe('Bench mix: 10 mL stock, then solvent to 100 mL in all (about 90 mL)');
  });
  it('shows in Guided the amount that is known, after Standard', () => {
    const { pane, root, rowOf, type } = calc('standard');
    type(rowOf('Mol. wt.'), '100');
    type(rowOf('Mass'), '500');
    type(rowOf('Limiting reagent'), '2');
    type(rowOf('Equivalents'), '1.5');
    pane.setLook('guided');
    // no source needed: 1.5 equivalents of 2 mmol is 3 mmol
    expect([rowOf('Known amount').value, root.querySelector<HTMLSelectElement>('.calc-guided-unit')!.selectedOptions[0].textContent]).toEqual(['3', 'mmol']);
    expect(root.querySelector('.calc-seg [data-known][aria-selected="true"]')!.textContent).toBe('Amount');
  });
  it('keeps Equiv chosen in Guided, with nothing typed, through another look', () => {
    const { pane, root } = calc('guided');
    root.querySelector<HTMLButtonElement>('.calc-seg [data-known="equiv"]')!.click();
    pane.setLook('standard');
    pane.setLook('guided');
    expect(root.querySelector('.calc-seg [data-known][aria-selected="true"]')!.textContent).toBe('Equiv');
  });
  it('gives no negative equivalents', () => {
    const { rowOf, type } = calc('standard');
    type(rowOf('Known amount'), '3');
    type(rowOf('Limiting reagent'), '2');
    expect(rowOf('Equivalents').value).toBe('1.5');
    type(rowOf('Limiting reagent'), '-2');
    expect(rowOf('Equivalents').value).toBe('');
    type(rowOf('Limiting reagent'), '2');
    type(rowOf('Known amount'), '-3');
    expect(rowOf('Equivalents').value).toBe('');
  });
});

describe('a structure search in the Knowledge Base that fails', () => {
  it('does not say that nothing contains the structure', async () => {
    const RDKit: any = await createRequire(import.meta.url)('@rdkit/rdkit')();
    const canon = (s: string) => { const m = RDKit.get_mol(s); try { return m?.is_valid() ? m.get_smiles() as string : null; } finally { m?.delete(); } };
    const host = { flash: noop, readImported: async () => null, writeImported: async () => {}, pickTable: async () => null, copyText: async () => {}, openUrl: noop, canonical: async (s: string) => canon(s), contains: async () => null } as unknown as KnowledgeBaseHost;
    await new KnowledgeBaseWindow(host).open();
    [...document.querySelectorAll<HTMLButtonElement>('.kb-window .kb-tab')].find((b) => b.firstElementChild?.textContent === 'Physical Constants')!.click();
    const box = document.querySelector<HTMLInputElement>('.kb-window input[type=search]')!;
    const said = async (q: string) => { box.value = q; box.dispatchEvent(new Event('input')); await tick(1500); return document.querySelector('.kb-window')!.textContent!; };
    const none = await said('[Xe](F)(F)(F)F');
    expect(none).not.toContain('matches or contains');
    expect(none).toContain('could not be looked for');
    expect(await said('O=C(C)C')).toContain('Compounds containing it could not be looked for.');
  }, 30000);
});

describe('the Yield example in Insert Equation', () => {
  it('divides by the amount of product there could be, not by the limiting reagent’s', () => {
    // no source needed: actual yield over theoretical yield, the definition of percent yield
    expect(EXAMPLES.find((e) => e.name === 'Yield')!.tex).toContain('{n_{\\text{product, theoretical}}}');
  });
});
