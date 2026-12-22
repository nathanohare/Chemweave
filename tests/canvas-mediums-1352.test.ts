// @vitest-environment jsdom
//
// Batch 1352: Canvas, diagrams and schemes (medium findings). Drawings, charts, crystal atom lists and
// schemes are built here; the one function of main.ts is taken from its source and run with what it uses
// passed in (the pattern of tests/canvas-lows-1010.test.ts). Chart numbers are made-up data for the drawing,
// not chemistry. Energies: 1 thermochemical kcal = 4.184 kJ (exact, by definition).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import ts from 'typescript';
import { Doc, type Arrow, type Caption } from '../src/model';
import { Renderer } from '../src/render/renderer';
import { chordLocal } from '../src/objects';
import { Workbook } from '../src/sheet/workbook';
import { chartFromRange, chartData, type Chart, type ChartKind } from '../src/sheet/chart';
import { drawChart } from '../src/render/chart-draw';
import { VectorContext, type Item } from '../src/render/vector';
import { withLeftUnits } from '../src/ui/analysis-panel';
import type { RepeatGroup } from '../src/chem/polymer';
import type { FragmentResult } from '../src/worker/chem-worker';
import { askEnergy, looksNumeric } from '../src/ui/energy-dialog';
import type { EnergyData } from '../src/design/energy';
import { formulaOf } from '../src/ui/crystal-dialog';
import { selectedGroup } from '../src/chem/group-smiles';
import { plainMeasure } from '../src/chem/reaction';
import { addLoop, arrangeSmart, cleanSmart, fillHolder, holderToSlotText, insertSlot, makeSmart, moveSlot, readSmart, removeLoop, removeSlot, reverseStep, setSlotStructure, setStepText, slotName, slotToHolder } from '../src/chem/smart-scheme';
import { CYCLE_PRESETS, buildCycle } from '../src/chem/cycles';
import { plainText } from '../src/richtext';
import { Deck } from '../src/deck/deck';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import type { Selection } from '../src/editor/arrange';

const mainText = readFileSync(join(__dirname, '..', 'src/main.ts'), 'utf8').replace(/\r\n/g, '\n');
/** A function of main.ts made runnable, with what it uses from the rest of the app passed in. */
function runnable<T>(src: string, name: string, deps: Record<string, unknown>): T {
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${name};`)(...Object.values(deps)) as T;
}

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
const sel = (): Selection => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() });

// ------------------------------------------------------------------ no-go arrows

describe('a no-go arrow keeps its cross on the line as drawn', () => {
  const base: Omit<Arrow, 'id' | 'tail' | 'head'> = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: true, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 };
  /** The straight strokes drawArrow makes (a moveTo then a lineTo), as [from, to]. */
  function strokes(r: Arrow): [{ x: number; y: number }, { x: number; y: number }][] {
    const out: [{ x: number; y: number }, { x: number; y: number }][] = [];
    let at: { x: number; y: number } | null = null;
    const ctx = new Proxy<Record<string, unknown>>({}, {
      get: (t, k: string) => {
        if (k in t) return t[k];
        if (k === 'moveTo') return (x: number, y: number) => { at = { x, y }; };
        if (k === 'lineTo') return (x: number, y: number) => { if (at) out.push([at, { x, y }]); at = { x, y }; };
        return () => ({ width: 0 });
      },
      set: (t, k: string, v) => { t[k] = v; return true; },
    });
    const r0 = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    r0.drawArrow(ctx as unknown as CanvasRenderingContext2D, r, 1);
    return out;
  }
  /** How many strokes are centred on p (the cross's two). */
  const centredOn = (ss: ReturnType<typeof strokes>, p: { x: number; y: number }) =>
    ss.filter(([a, b]) => Math.hypot((a.x + b.x) / 2 - p.x, (a.y + b.y) / 2 - p.y) < 0.5).length;

  it('draws the cross on an elbow connector, half way along its legs', () => {
    // legs (0,0)→(50,0)→(50,60)→(100,60): 160 long, so half way is 30 down the middle leg, at (50,30)
    const r: Arrow = { id: 1, ...base, tail: { x: 0, y: 0 }, head: { x: 100, y: 60 }, elbow: true };
    expect(centredOn(strokes(r), { x: 50, y: 30 })).toBeGreaterThanOrEqual(2);
  });

  it('draws the cross on a U-turn Bézier arrow\'s curve, not on the chord between its ends', () => {
    const tail = { x: 0, y: 0 }, head = { x: 0, y: 40 };
    // one cubic, (0,0) (100,0) (100,40) (0,40): symmetric, so its middle is at t = 0.5, (75, 20)
    const bez = [{ x: 100, y: 0 }, { x: 100, y: 40 }].map((p) => chordLocal(tail, head, p));
    const r: Arrow = { id: 1, ...base, tail, head, bez };
    const ss = strokes(r);
    expect(centredOn(ss, { x: 75, y: 20 })).toBeGreaterThanOrEqual(2);
    expect(centredOn(ss, { x: 0, y: 20 })).toBe(0);
  });
});

// ------------------------------------------------------------------ charts

type TextItem = Extract<Item, { kind: 'text' }>;
function chartLabels(kind: ChartKind, rows: string[][], tweak: (c: Chart) => void): string[] {
  const wb = new Workbook();
  wb.edit('fill', () => {
    rows[0].forEach((_, c) => wb.sheet.setInput(0, c, ['x', 'y', 'z'][c]));
    rows.forEach((r, i) => r.forEach((v, c) => { if (v !== '') wb.sheet.setInput(i + 1, c, v); }));
  });
  const c = chartFromRange(wb.sheet, { r1: 0, c1: 0, r2: rows.length, c2: rows[0].length - 1 }, kind);
  c.legend = 'none';
  tweak(c);
  const v = new VectorContext();
  drawChart(v, c, chartData(wb, wb.sheet, c), 400, 300);
  return v.items.filter((i): i is TextItem => i.kind === 'text').map((t) => t.text);
}
const numbersIn = (labels: string[]) => labels.map((t) => Number(t.replace(/,/g, ''))).filter(Number.isFinite);

describe('XY chart points with a blank partner', () => {
  it('a y with no x doesn\'t stretch the value axis', () => {
    const labels = chartLabels('scatter', [['1', '1'], ['2', '2'], ['3', '3'], ['', '1000']], () => {});
    expect(Math.max(...numbersIn(labels))).toBeLessThan(100);
  });
  it('an x with no y doesn\'t stretch the fitted line or the x axis', () => {
    const labels = chartLabels('scatter', [['1', '1'], ['2', '2'], ['3', '3'], ['500', '']], (c) => { c.series[0].fit = { kind: 'linear' }; });
    expect(Math.max(...numbersIn(labels))).toBeLessThan(100);
  });
});

describe('a combo chart on a log axis', () => {
  it('starts its axis a power of ten below a column at an exact power of ten, so the column shows', () => {
    const labels = chartLabels('combo', [['1', '5'], ['10', '5'], ['100', '5']].map((r, i) => [String(i + 1), ...r]), (c) => { c.y.log = true; });
    expect(labels).toContain('0.1');
  });
  it('starts a histogram\'s log axis a power of ten below a bin of exactly one, so that bin shows', () => {
    // bins of 1, 2 and 3 values: the bin of one would sit on the axis's lowest tick, 1, and have no height
    const labels = chartLabels('histogram', [['1'], ['2'], ['2'], ['3'], ['3'], ['3']], (c) => { c.y.log = true; c.bins = { count: 3 }; });
    expect(labels).toContain('0.1');
  });
});

// ------------------------------------------------------------------ repeat groups

describe('the Analysis panel with a repeat group it can\'t weigh unit by unit', () => {
  it('gives an error, not the formula of one unit, for a numbered group with no bond across its brackets', async () => {
    const doc = new Doc();
    let a = 0;
    doc.edit('d', () => { a = doc.addAtom(0, 0, 6).id; });
    const g = { text: '3', count: 3, inner: [a], crossing: [], spines: [], poly: [] } as unknown as RepeatGroup;
    // (a made-up engine answer: the panel's own check is what is tested, not the numbers)
    const r = { formula: 'CH4', exact: 16, mw: 16, charge: 0, smiles: 'C', props: { counts: { C: 1, H: 4 } } } as unknown as FragmentResult;
    const ex = { molblock: '', map: [a], bondAt: new Map(), left: [g] };
    const w = await withLeftUnits(doc, [g], ex, r, async () => []);
    expect(w!.r.error).toMatch(/repeat group/);
    expect(w!.r.formula).toBe('');
  });
});

// ------------------------------------------------------------------ Energy Diagram window

describe('Energy Diagram window', () => {
  const diagram = (unit: string): EnergyData => ({
    quantity: 'ΔG', unit, style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
    paths: [{ name: 'R1', color: '#000000', points: ['SM', 'TS', 'P'].map((label, i) => ({ label, g: i === 1 ? 10 : -i })) }],
  });
  const openDialog = () => [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
  const submit = (d: HTMLDialogElement) => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  const cells = (d: HTMLDialogElement) => [...d.querySelectorAll<HTMLInputElement>('.energy-table tbody input[data-g="0"]')];

  it('reads numbers written with a power of ten as numbers in a pasted block', async () => {
    expect(looksNumeric('1e-3')).toBe(true);
    expect(looksNumeric('-2.5E+4')).toBe(true);
    const got = askEnergy(diagram('kcal/mol'), { w: 300, h: 180 });
    await tick();
    const d = openDialog();
    const g = cells(d)[0];
    const data = { getData: (t: string) => (t === 'text/plain' ? '1e-3\t2e-3\n3e-3\t4e-3\n' : '') };
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: data });
    g.dispatchEvent(e);
    submit(d);
    const pts = (await got)!.paths[0].points;
    // (the species keep their names: the numbers went in as energies, not as names and energies)
    expect(pts.map((p) => p.label).slice(0, 2)).toEqual(['SM', 'TS']);
    expect(pts[0].g).toBeCloseTo(0.001, 9);
    expect(pts[1].g).toBeCloseTo(0.003, 9);
  });

  it('keeps an energy typed with another unit, converted, rather than dropping it when the diagram is saved', async () => {
    const got = askEnergy(diagram('kcal/mol'), { w: 300, h: 180 });
    await tick();
    const d = openDialog();
    const c = cells(d)[1];
    c.value = '41.84 kJ/mol';
    c.dispatchEvent(new Event('input', { bubbles: true }));
    submit(d);
    // 41.84 kJ/mol = 41.84 / 4.184 = 10 kcal/mol (the thermochemical calorie is 4.184 J)
    expect((await got)!.paths[0].points[1].g).toBeCloseTo(10, 4);
  });

  it('says so when an energy can\'t be read, and draws without it on a second click', async () => {
    const got = askEnergy(diagram('kcal/mol'), { w: 300, h: 180 });
    await tick();
    const d = openDialog();
    const c = cells(d)[1];
    c.value = '12..5';
    c.dispatchEvent(new Event('input', { bubbles: true }));
    submit(d);
    await tick();
    expect(d.open).toBe(true);
    expect(d.querySelector('.energy-import-note')!.textContent).toContain('12..5');
    submit(d);
    expect((await got)!.paths[0].points[1].g).toBeNull();
  });
});

// ------------------------------------------------------------------ crystal formulas

describe('a crystal molecule\'s formula with a site shared by two elements', () => {
  // a phenyl ring, flat, 1.39 Å bonds, with its five H
  const ring = Array.from({ length: 6 }, (_, k) => ({ el: 'C', xyz: [1.39 * Math.cos(k * Math.PI / 3), 1.39 * Math.sin(k * Math.PI / 3), 0] }));
  const hs = ring.slice(1).map((a) => ({ el: 'H', xyz: a.xyz.map((v) => v * 1.78) }));
  const x = [3.2, 0, 0];
  it('counts a 50% Cl / 50% Br site as one halogen atom', () => {
    // a halobenzene, C6H5X: one atom on the site (CIF core dictionary, _atom_site_occupancy: the fraction of
    // the atom type present at this site), so C6H5Br or C6H5Cl, never both
    const f = formulaOf([...ring, ...hs, { el: 'Cl', occ: 0.5, xyz: x }, { el: 'Br', occ: 0.5, xyz: x }]);
    expect(['C6H5Br', 'C6H5Cl']).toContain(f);
  });
  it('on an even split writes the element listed first, the one the figure draws there, and says so', () => {
    // (the figure draws a shared site as its largest share, the first listed on a tie: crystal.ts siteMain)
    const notes: string[] = [];
    expect(formulaOf([...ring, ...hs, { el: 'Cl', occ: 0.5, xyz: x }, { el: 'Br', occ: 0.5, xyz: x }], notes)).toBe('C6H5Cl');
    expect(notes.join(' ')).toMatch(/A site shared by Cl and Br counts as one atom/);
    expect(formulaOf([...ring, ...hs, { el: 'Br', occ: 0.5, xyz: x }, { el: 'Cl', occ: 0.5, xyz: x }])).toBe('C6H5Br');
  });
  it('lists the elements of each shared site apart, not as four elements at every site', () => {
    // (two sites, a Cl/Br one and an F/I one, each half and half: one atom on each site, CIF core dictionary,
    // _atom_site_occupancy, so the note names two pairs, not "Cl, Br, F and I" as if all four shared each site)
    const notes: string[] = [];
    formulaOf([...ring, ...hs.slice(1), { el: 'Cl', occ: 0.5, xyz: x }, { el: 'Br', occ: 0.5, xyz: x },
      { el: 'F', occ: 0.5, xyz: hs[0].xyz }, { el: 'I', occ: 0.5, xyz: hs[0].xyz }], notes);
    expect(notes.join(' ')).toMatch(/Sites shared by (Cl and Br, and by F and I|F and I, and by Cl and Br), count as one atom each/);
  });
  it('writes the element that holds most of the site', () => {
    // chlorobenzene, C6H5Cl (PubChem CID 7964), with 40% Br on its Cl site
    expect(formulaOf([...ring, ...hs, { el: 'Cl', occ: 0.6, xyz: x }, { el: 'Br', occ: 0.4, xyz: x }])).toBe('C6H5Cl');
  });
  it('leaves a ring flipped over two orientations as it was (S and C swapping places add up already)', () => {
    // thiophene, C4H4S (PubChem CID 8030): the S of one orientation on a C of the other, each half there
    const p = (a: number) => [1.2 * Math.cos(a), 1.2 * Math.sin(a), 0];
    const ang = (k: number) => (k * 2 * Math.PI) / 5;
    const atoms = [
      { el: 'S', occ: 0.5, xyz: p(ang(0)) }, { el: 'C', occ: 0.5, xyz: p(ang(0)).map((v) => v + 0.05) },
      { el: 'C', occ: 0.5, xyz: p(ang(1)) }, { el: 'S', occ: 0.5, xyz: p(ang(1)).map((v) => v + 0.05) },
      { el: 'C', xyz: p(ang(2)) }, { el: 'C', xyz: p(ang(3)) }, { el: 'C', xyz: p(ang(4)) },
      ...[0, 1, 2, 3].map((k) => ({ el: 'H', xyz: p(ang(k + 1)).map((v) => v * 1.9) })),
    ];
    expect(formulaOf(atoms)).toBe('C4H4S');
  });
});

// ------------------------------------------------------------------ attached descriptors

describe('attached descriptors turned all off, then one on again', () => {
  it('works the caption out again rather than skipping it until the structure changes', async () => {
    const at = mainText.indexOf('let descriptorBusy = false');
    const src = mainText.slice(at, mainText.indexOf('\n}\n', mainText.indexOf('async function refreshDescriptors')) + 2);
    const cap = { id: 7, runs: [{ text: 'C6H6O' }], attach: { role: 'descriptors', atoms: [1], show: [] as string[] } } as unknown as Caption;
    const updates: unknown[] = [];
    const doc = {
      captions: new Map([[7, cap]]), contentsKey: {}, version: 0,
      amend: (_: string, fn: () => void) => fn(),
      updateCaption: (id: number, patch: Partial<Caption>) => { updates.push(patch); Object.assign(cap, patch); },
    };
    const refresh = runnable<() => Promise<void>>(src, 'refreshDescriptors', {
      doc, editor: { measure: () => null, changed: () => {} }, repeatGroups: () => [], attachedAtoms: () => new Set([1]),
      // (the structure is the same throughout: the same signature, and not yet current, as after a change of what is shown)
      descriptorSigNow: () => ({ sig: 'S', current: false }),
      weighed: async () => ({ r: { formula: 'C6H6O' }, refused: false, ex: {} }), descriptorName: async () => null,
      descriptorRuns: (_r: unknown, show: string[]) => (show.length ? [{ text: 'C6H6O' }] : []),
      tiedDescriptorRuns: (_r: unknown, show: string[]) => (show.length ? [{ text: 'C6H6O' }] : []),
      newDescriptors: () => ['formula'], adductSel: { value: '[M+H]+' }, analysisPrefs: () => ({}), benchOf: () => undefined,
    });
    await refresh();
    expect(updates).toHaveLength(0);
    cap.attach = { ...cap.attach!, show: ['formula'] } as never;
    await refresh();
    expect(updates).toHaveLength(1);
  });
});

// ------------------------------------------------------------------ Contract Label

describe('Contract Label with a quadruple bond in the group', () => {
  it('refuses, rather than making the bond single', () => {
    const doc = new Doc();
    let ids: number[] = [];
    doc.edit('d', () => {
      // a Mo–Mo quadruple bond (as in Mo2(O2CCH3)4: Cotton, Chem. Soc. Rev. 1975, 4, 27) on a carbon
      const c = doc.addAtom(0, 0, 6).id, m1 = doc.addAtom(14, 0, 42).id, m2 = doc.addAtom(28, 0, 42).id;
      doc.addBond(c, m1, 1);
      doc.addBond(m1, m2, 4);
      ids = [m1, m2];
    });
    const g = selectedGroup(doc, ids);
    expect('error' in g && g.error).toMatch(/quadruple bond/);
  });
});

// ------------------------------------------------------------------ Smart Schemes

describe('Smart Scheme species and steps', () => {
  const look = { headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 } as const;

  it('adding a species keeps each step\'s own reactants and products (A → B and B + C → D stay so)', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const s = sel();
    let id = 0, cA = 0, cB = 0, cC = 0, cD = 0, r1 = 0, r2 = 0;
    doc.edit('make', () => {
      const cap = (t: string, x: number) => { const c = doc.addCaption({ x, y: 0, runs: [{ text: t }], justify: 'center' }); s.captions.add(c.id); return c.id; };
      cA = cap('A', 0); cB = cap('B', 120); const plus = cap('+', 150); cC = cap('C', 180); cD = cap('D', 320);
      r1 = doc.addArrow({ ...look, tail: { x: 30, y: 0 }, head: { x: 90, y: 0 }, step: { reactants: ['c' + cA], products: ['c' + cB], above: [], below: [], manual: true } }).id;
      r2 = doc.addArrow({ ...look, tail: { x: 210, y: 0 }, head: { x: 290, y: 0 }, step: { reactants: ['c' + cB, 'c' + cC], products: ['c' + cD], above: [], below: [], plusses: ['c' + plus], manual: true } }).id;
      s.arrows.add(r1); s.arrows.add(r2);
      id = makeSmart(doc, m, s)!;
    });
    expect(readSmart(doc, m, id)!.slots.map((sl) => sl.items.length)).toEqual([1, 2, 1]);
    doc.edit('add', () => insertSlot(doc, m, id, 2, 'E'));
    expect(doc.arrows.get(r1)!.step!.products).toEqual(['c' + cB]);
    expect(doc.arrows.get(r2)!.step!.reactants.sort()).toEqual(['c' + cB, 'c' + cC].sort());
    expect(doc.arrows.get(r2)!.step!.products).toEqual(['c' + cD]);
  });

  /** The scheme A → B, B + C → D made into a Smart Scheme: B and C share the middle species slot. */
  const abcd = () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const s = sel();
    const c: Record<string, number> = {};
    let id = 0, r1 = 0, r2 = 0;
    doc.edit('make', () => {
      const cap = (t: string, x: number) => { const k = doc.addCaption({ x, y: 0, runs: [{ text: t }], justify: 'center' }); s.captions.add(k.id); return k.id; };
      c.A = cap('A', 0); c.B = cap('B', 120); const plus = cap('+', 150); c.C = cap('C', 180); c.D = cap('D', 320);
      r1 = doc.addArrow({ ...look, tail: { x: 30, y: 0 }, head: { x: 90, y: 0 }, step: { reactants: ['c' + c.A], products: ['c' + c.B], above: [], below: [], manual: true } }).id;
      r2 = doc.addArrow({ ...look, tail: { x: 210, y: 0 }, head: { x: 290, y: 0 }, step: { reactants: ['c' + c.B, 'c' + c.C], products: ['c' + c.D], above: [], below: [], plusses: ['c' + plus], manual: true } }).id;
      s.arrows.add(r1); s.arrows.add(r2);
      id = makeSmart(doc, m, s)!;
    });
    /** Each step as text, "A>B" (species by their text, in order). */
    const name = (ref: string) => plainText(doc.captions.get(Number(ref.slice(1)))!.runs);
    const steps = () => readSmart(doc, m, id)!.links.map((l) => `${l.arrow.step!.reactants.map(name).sort().join('+')}>${l.arrow.step!.products.map(name).sort().join('+')}`);
    return { doc, m, id, c, r1, r2, steps };
  };

  it('putting a species in before the slot two steps share, and taking it out again, keeps A → B and B + C → D', () => {
    const { doc, m, id, steps } = abcd();
    expect(steps()).toEqual(['A>B', 'B+C>D']);
    doc.edit('add', () => insertSlot(doc, m, id, 0, 'X'));
    expect(steps()).toEqual(['A>X', 'X>B', 'B+C>D']);
    doc.edit('remove', () => { expect(removeSlot(doc, m, id, 1)).toBe(true); });
    expect(steps()).toEqual(['A>B', 'B+C>D']);
  });

  it('turning a step round, or moving a species, keeps the part of the shared slot each step had', () => {
    const t = abcd();
    t.doc.edit('reverse', () => { expect(reverseStep(t.doc, t.m, t.id, 0)).toBe(true); });
    expect(t.steps()).toEqual(['B>A', 'B+C>D']);
    const u = abcd();
    u.doc.edit('move', () => { expect(moveSlot(u.doc, u.m, u.id, 2, 0)).toBe(true); });
    // (the step that now leads into the shared slot makes the part of it the step into it made)
    expect(u.steps()).toEqual(['D>A', 'A>B']);
  });

  it('turning a dashed species box back into text, or filling it with a structure, points a step outside the scheme at what replaced it', () => {
    for (const how of ['text', 'structure'] as const) {
      const { doc, m, id, c } = abcd();
      const k = readSmart(doc, m, id)!.slots.findIndex((sl) => sl.caption === c.A);
      let box = 0, outer = 0, atom = 0;
      doc.edit('box', () => { box = slotToHolder(doc, m, id, k)!; });
      expect(box).toBeGreaterThan(0);
      doc.edit('outside', () => {
        const q = doc.addCaption({ x: 0, y: 300, runs: [{ text: 'Q' }], justify: 'center' });
        outer = doc.addArrow({ ...look, tail: { x: 0, y: 280 }, head: { x: 0, y: 30 }, step: { reactants: ['c' + q.id], products: ['s' + box], above: [], below: [], manual: true } }).id;
      });
      if (how === 'text') {
        let cap = 0;
        doc.edit('text', () => { cap = holderToSlotText(doc, m, id, k)!; });
        expect(doc.shapes.has(box)).toBe(false);
        expect(doc.arrows.get(outer)!.step!.products).toEqual(['c' + cap]);
      } else {
        doc.edit('fill', () => { atom = doc.addAtom(0, 0, 8).id; expect(fillHolder(doc, m, box, [atom])).toBe(true); });
        expect(doc.shapes.has(box)).toBe(false);
        expect(doc.arrows.get(outer)!.step!.products).toEqual(['a' + atom]);
      }
    }
  });

  it('replacing a species with a structure points a step outside the scheme at the new structure', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const s = sel();
    let id = 0, outer = 0, old: number[] = [], fresh: number[] = [];
    doc.edit('make', () => {
      // species 1 a structure (ethane, drawn), species 2 a text box, joined by a step
      old = [doc.addAtom(0, 0, 6).id, doc.addAtom(14, 0, 6).id];
      doc.addBond(old[0], old[1], 1);
      const p = doc.addCaption({ x: 140, y: 0, runs: [{ text: 'P' }], justify: 'center' });
      const r = doc.addArrow({ ...look, tail: { x: 40, y: 0 }, head: { x: 110, y: 0 }, step: { reactants: ['a' + old[0]], products: ['c' + p.id], above: [], below: [], manual: true } });
      for (const a of old) s.atoms.add(a);
      s.captions.add(p.id); s.arrows.add(r.id);
      id = makeSmart(doc, m, s)!;
      // a step outside the scheme, from a caption below to the same structure, named by its second atom
      const q = doc.addCaption({ x: 0, y: 200, runs: [{ text: 'Q' }], justify: 'center' });
      outer = doc.addArrow({ ...look, tail: { x: 0, y: 180 }, head: { x: 0, y: 30 }, step: { reactants: ['c' + q.id], products: ['a' + old[1]], above: [], below: [], manual: true } }).id;
      fresh = [doc.addAtom(0, 400, 8).id];
    });
    const k = readSmart(doc, m, id)!.slots.findIndex((sl) => sl.items.some((it) => it.atoms.includes(old[0])));
    expect(k).toBeGreaterThanOrEqual(0);
    doc.edit('replace', () => { expect(setSlotStructure(doc, m, id, k, fresh)).toBe(true); });
    expect(doc.atoms.has(old[1])).toBe(false);
    expect(doc.arrows.get(outer)!.step!.products).toEqual(['a' + fresh[0]]);
  });

  it('adding a loop leaves a sign typed by hand on a step\'s text, "− 78 °C", as it is', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    doc.edit('cycle', () => {
      const made = buildCycle(doc, m, CYCLE_PRESETS.find((p) => p.id === 'suzuki')!.spec, { names: 'short', reagentArrows: true }, { x: 400, y: 400 });
      const s = sel();
      for (const c of made.captions) s.captions.add(c);
      for (const r of made.arrows) s.arrows.add(r);
      id = makeSmart(doc, m, s, { layout: 'cycle', reagentArrows: true })!;
    });
    const last = readSmart(doc, m, id)!.links.length - 1;
    doc.edit('type', () => { expect(setStepText(doc, m, id, last, 'below', '− 78 °C')).toBe(true); });
    const below = () => readSmart(doc, m, id)!.links.map((l) => l.below.map((it) => plainText(doc.captions.get(it.caption!)!.runs))).flat();
    expect(below()).toContain('− 78 °C');
    doc.edit('loop', () => { expect(addLoop(doc, m, id, { kind: 'beside' }, 2)).toHaveLength(2); });
    expect(below()).toContain('− 78 °C');
    expect(below()).not.toContain('78 °C');
    // (the record of the marks the scheme put on itself is kept with it, and read back from a file)
    expect(cleanSmart({ layout: 'cycle', marked: [3, 3, -1, 'x', 5] })?.marked).toEqual([3, 5]);
    void slotName;
  });

  /** The Suzuki cycle as a Smart Scheme, with a second loop sharing a species (so the step texts of ligand exchange carry the scheme's marks). */
  const twoLoops = () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    let id = 0;
    doc.edit('cycle', () => {
      const made = buildCycle(doc, m, CYCLE_PRESETS.find((p) => p.id === 'suzuki')!.spec, { names: 'short', reagentArrows: true }, { x: 400, y: 400 });
      const s = sel();
      for (const c of made.captions) s.captions.add(c);
      for (const r of made.arrows) s.arrows.add(r);
      id = makeSmart(doc, m, s, { layout: 'cycle', reagentArrows: true })!;
    });
    doc.edit('loop', () => { expect(addLoop(doc, m, id, { kind: 'share', slot: 2 }, 3)).not.toBeNull(); });
    const text = (c: number) => plainText(doc.captions.get(c)!.runs);
    return { doc, m, id, text, marked: () => doc.shapes.get(id)!.smart!.marked ?? [] };
  };

  it('forgets a mark taken off by hand, so a sign typed there later stays when the loop goes again', () => {
    const { doc, m, id, text, marked } = twoLoops();
    const x = marked().find((c) => text(c).startsWith('− '));
    expect(x).toBeDefined();
    // the mark is taken off by hand, and the loop taken out
    doc.edit('type', () => { doc.updateCaption(x!, { runs: [{ text: text(x!).slice(2) }] }); });
    doc.edit('fewer', () => { expect(removeLoop(doc, m, id, 1)).toBe(true); });
    expect(marked()).not.toContain(x);
    // a sign typed there later, then a loop added and taken out again: the typed sign stays
    doc.edit('type', () => { doc.updateCaption(x!, { runs: [{ text: '− 78 °C' }] }); });
    doc.edit('loop', () => { expect(addLoop(doc, m, id, { kind: 'share', slot: 2 }, 3)).not.toBeNull(); });
    doc.edit('fewer', () => { expect(removeLoop(doc, m, id, 1)).toBe(true); });
    doc.edit('arrange', () => { arrangeSmart(doc, m, id); });
    expect(text(x!)).toBe('− 78 °C');
  });

  it('keeps its record of its marks naming its own text boxes through a PowerPoint file', async () => {
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
    const opts: PptxOptions = { async picture(d) { const b = d.bounds(); return b ? { png: PNG, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>', box: b } : null; }, async svgToPng() { return PNG; } };
    const { doc } = twoLoops();
    const d = Deck.design(new Doc(), { w: 720, h: 405 });
    const slide = d.docOf(0);
    slide.restoreContents(doc.contents());
    const back = new Doc();
    back.restoreContents(readPptx(await writePptx({ size: d.size, master: d.master, slides: [{ layout: 'blank', doc: slide, notes: '' }] }, opts)).slides[0].contents);
    const frame = [...back.shapes.values()].find((s) => s.smart)!;
    const signed = [...back.captions.values()].filter((c) => /^[+−] /.test(plainText(c.runs))).map((c) => c.id).sort((a, b) => a - b);
    expect(signed).toHaveLength(4);
    expect(frame.smart!.marked).toEqual(signed);
  });
});
