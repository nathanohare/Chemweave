// @vitest-environment jsdom
//
// Interactive Reaction Coordinate Studio (Insert ▸ Energy Diagram…) and pure geometry / hit-testing
// helpers in src/design/energy.ts: direct vertical level dragging (0.5 default, 0.1 with Shift),
// flat-profile dragging, ghost + state insertion, click-two-states ΔG spans, pathway pills,
// ‡ Transition State toggle, Bulk Table drawer (collapsed by default) with TSV/CSV paste, and
// mirrorEnergyData.
//
// Published chemistry values used in tests:
// 1. Thermal conrotatory ring-opening of cyclobutene → 1,3-butadiene:
//    cyclobutene (0.0 kcal/mol) → TS‡ (+32.5 kcal/mol) → 1,3-butadiene (−11.0 kcal/mol)
//    (Anslyn and Dougherty, Modern Physical Organic Chemistry, University Science Books, 2006,
//    Ch. 15; Carr and Walters, J. Phys. Chem. 1965, 69, 1073: Ea = 32.5 kcal/mol, ΔH° ≈ −11 kcal/mol).
// 2. Thermal cis–trans isomerization of 2-butene:
//    cis-2-butene (0.0 kcal/mol) → twisted TS‡ (+62.0 kcal/mol) → trans-2-butene (−1.0 kcal/mol)
//    (McMurry, Organic Chemistry, 9th ed., Cengage, 2016, Section 7.6).
// 3. Decomposition of H₂O₂ (2 H₂O₂ → 2 H₂O + O₂):
//    uncatalyzed Ea = 75.0 kJ/mol, I⁻-catalyzed Ea = 56.0 kJ/mol, ΔH° = −196.0 kJ/mol
//    (Atkins and de Paula, Physical Chemistry, 10th ed., Oxford University Press, 2014, Ch. 20).

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { askEnergy } from '../src/ui/energy-dialog';
import { Doc } from '../src/model';
import { plainMeasure } from '../src/chem/reaction';
import { plainText } from '../src/richtext';
import {
  columnXs,
  ENERGY_DEFAULTS,
  energyLevelAt,
  energyPlotGeometry,
  energyPreviewTransform,
  energySpanAt,
  insertEnergySpeciesAt,
  mirrorEnergyData,
  putEnergy,
  withEnergyPoint,
  xFracAtX,
  type EnergyData,
} from '../src/design/energy';

beforeAll(() => {
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  window.requestAnimationFrame = () => 0;
});

afterEach(() => {
  for (const el of document.querySelectorAll('dialog, .popup-menu')) el.remove();
  vi.restoreAllMocks();
});

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const submit = (d: Element) => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));

/** Cyclobutene ring-opening profile (Carr and Walters, J. Phys. Chem. 1965, 69, 1073: Ea = 32.5, ΔH° = −11.0 kcal/mol). */
const cyclobuteneData = (more: Partial<EnergyData> = {}): EnergyData => ({
  ...ENERGY_DEFAULTS,
  quantity: 'ΔH',
  unit: 'kcal/mol',
  w: 240,
  h: 160,
  paths: [{
    name: 'Conrotatory',
    color: '#000000',
    points: [
      { label: 'cyclobutene', g: 0.0, eh: -155.90, ehs: { H: -155.90 } },
      { label: 'TS‡', g: 32.5, eh: -155.8482, ehs: { H: -155.8482 } },
      { label: '1,3-butadiene', g: -11.0, eh: -155.9175, ehs: { H: -155.9175 } },
    ],
  }],
  ...more,
});

describe('energyPlotGeometry, energyLevelAt, withEnergyPoint, and mirrorEnergyData', () => {
  it('computes exact column coordinates, yOf / gAtY inverse mapping, peaks, and insertion gaps', () => {
    const d = cyclobuteneData();
    const geom = energyPlotGeometry(d, { x: 50, y: 80 }, 14.4);
    expect(geom.lo).toBe(-11.0);
    expect(geom.hi).toBe(32.5);
    expect(geom.cols).toEqual(columnXs(3, 240).map((x) => 50 + x));
    expect(geom.yOf(32.5)).toBeCloseTo(80, 5);
    expect(geom.yOf(-11.0)).toBeCloseTo(240, 5);
    expect(geom.gAtY(80, 0.5)).toBe(32.5);
    expect(geom.gAtY(240, 0.5)).toBe(-11.0);
    // Fine 0.1 snapping
    const pyFor10p3 = geom.yOf(10.3);
    expect(geom.gAtY(pyFor10p3, 0.1)).toBe(10.3);

    expect(geom.points.map((p) => [p.label, p.isPeak])).toEqual([
      ['cyclobutene', false],
      ['TS‡', true],
      ['1,3-butadiene', false],
    ]);
    // Two interior gaps + 1 append gap past d.w (50 + 240 + 0.35 * 14.4)
    expect(geom.gaps).toHaveLength(3);
    expect(geom.gaps[2].x).toBeCloseTo(50 + 240 + 0.35 * 14.4, 4);
  });

  it('handles flat diagrams (hi === lo) smoothly when dragging up or down', () => {
    const flat: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔG',
      unit: 'kcal/mol',
      w: 200,
      h: 100,
      paths: [{ name: '', color: '#000000', points: [{ label: 'A', g: 0 }, { label: 'B', g: 0 }] }],
    };
    const geom = energyPlotGeometry(flat, { x: 0, y: 0 }, 14.4);
    expect(geom.yOf(0)).toBe(50);
    expect(geom.gAtY(50, 0.5)).toBe(0);
    // Dragging 25 px above center (y = 25) raises energy by +5.0; 25 px below (y = 75) lowers by −5.0
    expect(geom.gAtY(25, 0.5)).toBe(5);
    expect(geom.gAtY(75, 0.5)).toBe(-5);
  });

  it('suggests a TS‡ peak between two minima and an intermediate/product well after a TS‡', () => {
    // H₂O₂ → H₂O + 1/2 O₂ overall ΔH° = −196.0 kJ/mol without TS yet (Atkins & de Paula, 10th ed., Ch. 20)
    const minimaOnly: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔH',
      unit: 'kJ/mol',
      w: 200,
      h: 120,
      paths: [{ name: '', color: '#000000', points: [{ label: '2 H₂O₂', g: 0 }, { label: '2 H₂O + O₂', g: -196.0 }] }],
    };
    const g1 = energyPlotGeometry(minimaOnly, { x: 0, y: 0 }, 14.4);
    expect(g1.gaps[0].suggestTs).toBe(true);
    expect(g1.gaps[0].suggestedG).toBeGreaterThan(0);

    // Ends on TS‡ (75.0 kJ/mol, Atkins & de Paula, 10th ed., Ch. 20): append gap suggests a well below 75.0
    const endsAtTs: EnergyData = {
      ...minimaOnly,
      paths: [{ name: '', color: '#000000', points: [{ label: '2 H₂O₂', g: 0 }, { label: 'TS‡', g: 75.0 }] }],
    };
    const g2 = energyPlotGeometry(endsAtTs, { x: 0, y: 0 }, 14.4);
    const appendGap = g2.gaps[g2.gaps.length - 1];
    expect(appendGap.suggestTs).toBe(false);
    expect(appendGap.suggestedG).toBeLessThan(75.0);
  });

  it('hit-tests level bars with preferPath priority on shared states and immutable withEnergyPoint', () => {
    // H₂O₂ decomposition: uncatalyzed (75.0 kJ/mol) vs I⁻-catalyzed (56.0 kJ/mol), shared reactant at 0.0 kJ/mol
    // (Atkins and de Paula, Physical Chemistry, 10th ed., Oxford University Press, 2014, Ch. 20).
    const twoRoutes: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔH',
      unit: 'kJ/mol',
      w: 240,
      h: 150,
      paths: [
        { name: 'Uncatalyzed', color: '#c00000', points: [{ label: '2 H₂O₂', g: 0 }, { label: 'TS‡', g: 75.0 }, { label: '2 H₂O + O₂', g: -196.0 }] },
        { name: 'I⁻ Catalyzed', color: '#2f5597', points: [{ label: '2 H₂O₂', g: 0 }, { label: 'TS-I‡', g: 56.0 }, { label: '2 H₂O + O₂', g: -196.0 }] },
      ],
    };
    const geom = energyPlotGeometry(twoRoutes, { x: 0, y: 0 }, 14.4);
    const smSpot = { x: geom.cols[0], y: geom.yOf(0) };
    expect(energyLevelAt(twoRoutes, { x: 0, y: 0 }, 14.4, smSpot, 0)?.path).toBe(0);
    expect(energyLevelAt(twoRoutes, { x: 0, y: 0 }, 14.4, smSpot, 1)?.path).toBe(1);
    expect(energyLevelAt(twoRoutes, { x: 0, y: 0 }, 14.4, { x: smSpot.x, y: smSpot.y - 40 })).toBeNull();

    // withEnergyPoint updates g and clears eh on only the touched state
    const orig = cyclobuteneData();
    const updated = withEnergyPoint(orig, 0, 1, 30.0);
    expect(orig.paths[0].points[1].g).toBe(32.5);
    expect(orig.paths[0].points[1].eh).toBe(-155.8482);
    expect(updated.paths[0].points[1].g).toBe(30.0);
    expect(updated.paths[0].points[1].eh).toBeUndefined();
    expect(updated.paths[0].points[0].eh).toBe(-155.90);
  });

  it('mirrorEnergyData reverses pathways, mirrors custom xs spacing, and keeps brackets on the same species', () => {
    // cis-2-butene (0.0) → TS‡ (62.0) → trans-2-butene (−1.0 kcal/mol), McMurry, 9th ed., Section 7.6
    const orig: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔH',
      unit: 'kcal/mol',
      w: 240,
      h: 150,
      xs: [0, 1, 3],
      brackets: [{ path: 0, from: 0, to: 1 }],
      paths: [{
        name: 'Thermal',
        color: '#000000',
        points: [
          { label: 'cis-2-butene', g: 0.0 },
          { label: 'TS‡', g: 62.0 },
          { label: 'trans-2-butene', g: -1.0 },
        ],
      }],
    };
    const mirrored = mirrorEnergyData(orig);
    expect(mirrored.paths[0].points.map((p) => [p.label, p.g])).toEqual([
      ['trans-2-butene', -1.0],
      ['TS‡', 62.0],
      ['cis-2-butene', 0.0],
    ]);
    // Relative gap [1, 2] becomes mirrored [2, 1]: [0, 2, 3]
    expect(mirrored.xs).toEqual([0, 2, 3]);
    // Bracket stays from cis-2-butene (now col 2) to TS‡ (now col 1)
    expect(mirrored.brackets).toEqual([{ path: 0, from: 2, to: 1 }]);
    // Mirroring twice restores original data identically
    expect(mirrorEnergyData(mirrored)).toEqual(orig);
  });

  it('computes spans, hit-tests energySpanAt, clamps xFracAtX, and inserts species via insertEnergySpeciesAt', () => {
    // Cyclobutene ring-opening: Ea = 32.5 kcal/mol, ΔH° = −11.0 kcal/mol (Carr & Walters, J. Phys. Chem. 1965, 69, 1073)
    const d = cyclobuteneData({ barrier: true, barrierX: 0.25, overall: true, overallX: 0.9 });
    const geom = energyPlotGeometry(d, { x: 40, y: 60 }, 14.4);
    expect(geom.spans).toHaveLength(2);
    const barSp = geom.spans.find((s) => s.kind === 'barrier')!;
    const ovrSp = geom.spans.find((s) => s.kind === 'overall')!;
    expect(barSp.x).toBeCloseTo(40 + 0.25 * 240, 5);
    expect(barSp.xFrac).toBe(0.25);
    expect(ovrSp.x).toBeCloseTo(40 + 0.9 * 240, 5);
    expect(ovrSp.xFrac).toBe(0.9);

    expect(energySpanAt(d, { x: 40, y: 60 }, 14.4, { x: barSp.x + 2, y: (barSp.y1 + barSp.y2) / 2 })).toBe('barrier');
    expect(energySpanAt(d, { x: 40, y: 60 }, 14.4, { x: ovrSp.x - 3, y: (ovrSp.y1 + ovrSp.y2) / 2 })).toBe('overall');
    expect(energySpanAt(d, { x: 40, y: 60 }, 14.4, { x: 40 + 140, y: 120 })).toBeNull();

    expect(xFracAtX(d, { x: 40, y: 60 }, 40 + 120)).toBe(0.5);
    expect(xFracAtX(d, { x: 40, y: 60 }, -100)).toBe(-0.15);
    expect(xFracAtX(d, { x: 40, y: 60 }, 900)).toBe(1.25);

    // insertEnergySpeciesAt inserts TS‡ between two minima and remaps xs & brackets
    // cis-2-butene (0.0) and trans-2-butene (−1.0 kcal/mol), McMurry, 9th ed., Section 7.6
    const twoMin: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔH',
      unit: 'kcal/mol',
      w: 240,
      h: 150,
      xs: [0, 3],
      brackets: [{ path: 0, from: 0, to: 1 }],
      paths: [{ name: '', color: '#000000', points: [{ label: 'cis-2-butene', g: 0.0 }, { label: 'trans-2-butene', g: -1.0 }] }],
    };
    const inserted = insertEnergySpeciesAt(twoMin, 0, 0);
    expect(inserted.paths[0].points).toHaveLength(3);
    expect(inserted.paths[0].points[1].label).toBe('TS‡');
    expect(inserted.paths[0].points[1].g).toBeGreaterThan(0);
    expect(inserted.xs).toEqual([0, null, 3]);
    expect(inserted.brackets).toEqual([{ path: 0, from: 0, to: 2 }]);
  });

  it('draws custom barrierX / overallX leader lines and honors independent yLabel / xLabel toggles', () => {
    const doc = new Doc();
    const m = plainMeasure(doc);
    const d = cyclobuteneData({
      axis: true,
      yLabel: true,
      xLabel: false,
      barrier: true,
      barrierX: 0.2,
      overall: true,
      overallX: 0.85,
    });
    doc.edit('Energy', () => { putEnergy(doc, m, d, { x: 100, y: 100 }); });
    const texts = [...doc.captions.values()].map((c) => plainText(c.runs));
    expect(texts).toContain('ΔH (kcal mol−1)');
    expect(texts).not.toContain('Reaction coordinate');
    expect(texts).toContain('ΔH‡ = 32.5');
    expect(texts).toContain('ΔH = −11.0');

    const doubles = [...doc.arrows.values()].filter((r) => r.headStyle === 'full' && r.tailStyle === 'full');
    expect(doubles.some((r) => Math.abs(r.tail.x - (100 + 0.2 * 240)) < 1e-4)).toBe(true);
    expect(doubles.some((r) => Math.abs(r.tail.x - (100 + 0.85 * 240)) < 1e-4)).toBe(true);

    // Also verify yLabel: false, xLabel: true hides Y-axis label while keeping X-axis label and axis lines
    const doc2 = new Doc();
    doc2.edit('Energy2', () => { putEnergy(doc2, plainMeasure(doc2), { ...d, yLabel: false, xLabel: true }, { x: 100, y: 100 }); });
    const texts2 = [...doc2.captions.values()].map((c) => plainText(c.runs));
    expect(texts2).not.toContain('ΔH (kcal mol−1)');
    expect(texts2).toContain('Reaction coordinate');
  });
});

describe('Interactive Reaction Coordinate Studio (askEnergy)', () => {
  it('opens with Bulk Table and Style drawers collapsed by default, and segmented Joined By controls synced', async () => {
    const got = askEnergy(cyclobuteneData(), { w: 288, h: 180 });
    await tick();
    const d = document.querySelector<HTMLDialogElement>('dialog.energy-dialog.energy-studio')!;
    expect(d).toBeTruthy();

    const tableDrawer = d.querySelector<HTMLElement>('.energy-table-drawer')!;
    const toggleTable = d.querySelector<HTMLButtonElement>('[data-act=toggle-table]')!;
    expect(tableDrawer.hidden).toBe(true);
    expect(toggleTable.getAttribute('aria-expanded')).toBe('false');
    toggleTable.click();
    expect(tableDrawer.hidden).toBe(false);
    expect(toggleTable.getAttribute('aria-expanded')).toBe('true');

    const stylePop = d.querySelector<HTMLElement>('.energy-style-pop')!;
    const toggleStyle = d.querySelector<HTMLButtonElement>('[data-act=toggle-style]')!;
    expect(stylePop.hidden).toBe(true);
    toggleStyle.click();
    expect(stylePop.hidden).toBe(false);

    // Segmented Joined By switches style to smooth curve
    d.querySelector<HTMLButtonElement>('[data-join=curve]')!.click();
    expect(d.querySelector<HTMLSelectElement>('select[name=style]')!.value).toBe('curve');

    submit(d);
    const out = (await got)!;
    expect(out.style).toBe('curve');
  });

  it('drags a state bar vertically on the SVG stage (0.5 default step and 0.1 Shift fine step)', async () => {
    const start = cyclobuteneData();
    const got = askEnergy(start, { w: 240, h: 160 });
    await tick();
    const d = document.querySelector<HTMLDialogElement>('dialog.energy-dialog.energy-studio')!;
    const svg = d.querySelector<SVGSVGElement>('svg.energy-stage-overlay')!;
    const tsHandle = svg.querySelector<SVGGElement>('[data-hit-path="0"][data-hit-col="1"]')!;
    expect(tsHandle).toBeTruthy();

    // Compute exact pixel delta for lowering TS‡ from 32.5 to 30.0 kcal/mol (Δ = −2.5 kcal/mol)
    const tfm = energyPreviewTransform(start, 540, 220, 14.4);
    const geom = energyPlotGeometry(start, { x: 0, y: 0 }, 14.4);
    const y32p5 = tfm.toCanvas({ x: 0, y: geom.yOf(32.5) }).y;
    const y30p0 = tfm.toCanvas({ x: 0, y: geom.yOf(30.0) }).y;
    const dy = y30p0 - y32p5;

    tsHandle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, clientX: 200, clientY: 100, bubbles: true }));
    svg.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 200, clientY: 100 + dy, bubbles: true }));
    svg.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 200, clientY: 100 + dy, bubbles: true }));

    expect(d.querySelector<HTMLInputElement>('input[name=sel-energy]')!.value).toBe('30');

    // Fine drag with Shift key to 31.3 kcal/mol (0.1 step precision)
    const nowData = { ...start, paths: [{ ...start.paths[0], points: start.paths[0].points.map((p, k) => (k === 1 ? { ...p, g: 30.0 } : p)) }] };
    const tfm2 = energyPreviewTransform(nowData, 540, 220, 14.4);
    const geom2 = energyPlotGeometry(nowData, { x: 0, y: 0 }, 14.4);
    const dyFine = tfm2.toCanvas({ x: 0, y: geom2.yOf(31.3) }).y - tfm2.toCanvas({ x: 0, y: geom2.yOf(30.0) }).y;
    const tsHandle2 = svg.querySelector<SVGGElement>('[data-hit-path="0"][data-hit-col="1"]')!;
    tsHandle2.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2, clientX: 200, clientY: 100, bubbles: true }));
    svg.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, clientX: 200, clientY: 100 + dyFine, shiftKey: true, bubbles: true }));
    svg.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, clientX: 200, clientY: 100 + dyFine, shiftKey: true, bubbles: true }));

    expect(d.querySelector<HTMLInputElement>('input[name=sel-energy]')!.value).toBe('31.3');

    submit(d);
    const out = (await got)!;
    expect(out.paths[0].points[1].g).toBe(31.3);
    // Dragged point drops its file hartree eh, while untouched points keep theirs
    expect(out.paths[0].points[1].eh).toBeUndefined();
    expect(out.paths[0].points[0].eh).toBe(-155.90);
  });

  it('inserts new states via ghost + nodes on the stage and toggles ‡ Transition State in the inspector', async () => {
    // Start with two minima: cis-2-butene (0.0) and trans-2-butene (−1.0 kcal/mol), McMurry, 9th ed., Section 7.6
    const twoMinima: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔH',
      unit: 'kcal/mol',
      w: 240,
      h: 150,
      paths: [{
        name: '',
        color: '#000000',
        points: [
          { label: 'cis-2-butene', g: 0.0 },
          { label: 'trans-2-butene', g: -1.0 },
        ],
      }],
    };
    const got = askEnergy(twoMinima, { w: 240, h: 150 });
    await tick();
    const d = document.querySelector<HTMLDialogElement>('dialog.energy-dialog.energy-studio')!;
    const midGap = d.querySelector<SVGGElement>('[data-gap-after="0"][data-gap-append="0"]')!;
    expect(midGap).toBeTruthy();

    // Clicking the ghost + between the two minima inserts TS‡ at index 1 and selects it
    midGap.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(d.querySelector('.energy-state-badge')!.textContent).toBe('State 2 of 3');
    const tsBtn = d.querySelector<HTMLButtonElement>('[data-act=ddagger]')!;
    expect(tsBtn.getAttribute('aria-pressed')).toBe('true');

    // Set exact McMurry rotational barrier (62.0 kcal/mol) in inspector energy box
    const selE = d.querySelector<HTMLInputElement>('input[name=sel-energy]')!;
    selE.value = '62.0';
    selE.dispatchEvent(new Event('input', { bubbles: true }));

    // Clicking ‡ Transition State button unmarks ‡, and clicking again restores ‡
    tsBtn.click();
    expect(tsBtn.getAttribute('aria-pressed')).toBe('false');
    tsBtn.click();
    expect(tsBtn.getAttribute('aria-pressed')).toBe('true');

    submit(d);
    const out = (await got)!;
    expect(out.paths[0].points.map((p) => [p.label, p.g])).toEqual([
      ['cis-2-butene', 0.0],
      ['TS‡', 62.0],
      ['trans-2-butene', -1.0],
    ]);
  });

  it('creates custom ΔG span brackets by clicking two states in Span Mode, and removes them via chips', async () => {
    const got = askEnergy(cyclobuteneData(), { w: 240, h: 160 });
    await tick();
    const d = document.querySelector<HTMLDialogElement>('dialog.energy-dialog.energy-studio')!;
    const spanBtn = d.querySelector<HTMLButtonElement>('[data-act=span-mode]')!;
    spanBtn.click();
    expect(spanBtn.getAttribute('aria-pressed')).toBe('true');

    const svg = d.querySelector<SVGSVGElement>('svg.energy-stage-overlay')!;
    svg.querySelector<SVGGElement>('[data-hit-path="0"][data-hit-col="0"]')!
      .dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, bubbles: true }));
    expect(spanBtn.getAttribute('aria-pressed')).toBe('true');

    svg.querySelector<SVGGElement>('[data-hit-path="0"][data-hit-col="1"]')!
      .dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, bubbles: true }));
    // Exits span mode automatically after picking second state
    expect(spanBtn.getAttribute('aria-pressed')).toBe('false');

    const chips = d.querySelectorAll('.energy-span-chip');
    expect(chips).toHaveLength(1);
    expect(chips[0].textContent).toContain('32.5');

    submit(d);
    const out = (await got)!;
    expect(out.brackets).toEqual([{ path: 0, from: 0, to: 1 }]);
  });

  it('pastes multi-line TSV rows from a spreadsheet into the Bulk Table', async () => {
    const got = askEnergy(null, { w: 240, h: 160 });
    await tick();
    const d = document.querySelector<HTMLDialogElement>('dialog.energy-dialog.energy-studio')!;
    const firstCell = d.querySelector<HTMLElement>('.energy-table tbody [data-l="0"]')!;
    // H₂O₂ decomposition: 0.0, 56.0 (I⁻-catalyzed TS‡), −196.0 kJ/mol (Atkins & de Paula, 10th ed., Ch. 20)
    const tsv = '2 H₂O₂\t0.0\nTS-I‡\t56.0\n2 H₂O + O₂\t-196.0';
    const pasteEvt = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(pasteEvt, 'clipboardData', { value: { getData: () => tsv } });
    firstCell.dispatchEvent(pasteEvt);

    submit(d);
    const out = (await got)!;
    expect(out.paths[0].points.map((p) => [p.label, p.g])).toEqual([
      ['2 H₂O₂', 0],
      ['TS-I‡', 56],
      ['2 H₂O + O₂', -196],
    ]);
  });

  it('drags Max ΔG‡ and Overall ΔG handles horizontally, locks to canvas.dataset.tx* transform, and syncs plain line-style & axis label toggles', async () => {
    const start = cyclobuteneData({ barrier: true, overall: true });
    // Simulate paintEnergyPreview writing exact canvas transform metadata (scale = 1.5, ox = 80, oy = 40, L = 16)
    const preview = vi.fn((_d: EnergyData, canvas: HTMLCanvasElement) => {
      canvas.dataset.txScale = '1.5';
      canvas.dataset.txOx = '80';
      canvas.dataset.txOy = '40';
      canvas.dataset.txBond = '16';
    });
    const got = askEnergy(start, { w: 240, h: 160 }, preview);
    await tick();
    const d = document.querySelector<HTMLDialogElement>('dialog.energy-dialog.energy-studio')!;
    const svg = d.querySelector<SVGSVGElement>('svg.energy-stage-overlay')!;

    // Verify 0.0px sub-pixel lock between canvas.dataset.tx* and SVG handles
    const geom16 = energyPlotGeometry(start, { x: 0, y: 0 }, 16);
    const tsHandle = svg.querySelector<SVGGElement>('[data-hit-path="0"][data-hit-col="1"]')!;
    expect(Number(tsHandle.getAttribute('data-cx'))).toBeCloseTo(geom16.points[1].x * 1.5 + 80, 2);
    expect(Number(tsHandle.getAttribute('data-cy'))).toBeCloseTo(geom16.points[1].y * 1.5 + 40, 2);

    // Verify plain line-style options (no "Default lines" or "Usual lines") and sync with Smooth Curve / Levels
    const activeDash = d.querySelector<HTMLSelectElement>('.energy-path-dash')!;
    const tableDash = d.querySelector<HTMLSelectElement>('.energy-table thead select[data-d="0"]')!;
    expect([...activeDash.options].map((o) => [o.value, o.text])).toEqual([
      ['solid', 'Solid line'],
      ['dashed', 'Dashed line'],
      ['dotted', 'Dotted line'],
    ]);
    expect([...tableDash.options].map((o) => [o.value, o.text])).toEqual([
      ['solid', 'Solid line'],
      ['dashed', 'Dashed line'],
      ['dotted', 'Dotted line'],
    ]);
    expect(activeDash.value).toBe('dashed');
    expect(tableDash.value).toBe('dashed');

    d.querySelector<HTMLButtonElement>('[data-join=curve]')!.click();
    expect(activeDash.value).toBe('solid');
    expect(tableDash.value).toBe('solid');
    d.querySelector<HTMLButtonElement>('[data-join=levels]')!.click();
    expect(activeDash.value).toBe('dashed');

    // Verify Brackets section removed from Style settings, Y-axis label / X-axis label renamed, and two-row inspector
    expect(d.querySelector('.energy-brackets')).toBeNull();
    expect(d.querySelector('[data-act=bracket]')).toBeNull();
    expect(d.querySelector('[data-act=mirror]')).toBeNull();
    expect(d.querySelectorAll('.energy-inspector .energy-insp-row')).toHaveLength(2);
    expect(d.querySelector('input[name=f-yTitle]')!.closest('label')!.textContent).toContain('Y-axis label');
    expect(d.querySelector('input[name=f-xTitle]')!.closest('label')!.textContent).toContain('X-axis label');

    // Independent axis label checkboxes
    const yLabelBox = d.querySelector<HTMLInputElement>('input[name=yLabel]')!;
    const xLabelBox = d.querySelector<HTMLInputElement>('input[name=xLabel]')!;
    expect(yLabelBox.checked).toBe(true);
    expect(xLabelBox.checked).toBe(true);
    xLabelBox.checked = false;
    xLabelBox.dispatchEvent(new Event('change', { bubbles: true }));

    // Drag Max ΔH‡ span handle horizontally to xFrac = 0.25 (doc x = 60, canvas x = 60 * 1.5 + 80 = 170)
    const barHandle = svg.querySelector<SVGGElement>('.energy-span-handle[data-span-kind="barrier"]')!;
    expect(barHandle).toBeTruthy();
    const startBarCx = Number(barHandle.getAttribute('data-cx'));
    const dxBar = (0.25 * 240 * 1.5 + 80) - startBarCx;
    barHandle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 5, clientX: 200, clientY: 120, bubbles: true }));
    svg.dispatchEvent(new PointerEvent('pointermove', { pointerId: 5, clientX: 200 + dxBar, clientY: 120, bubbles: true }));
    svg.dispatchEvent(new PointerEvent('pointerup', { pointerId: 5, clientX: 200 + dxBar, clientY: 120, bubbles: true }));

    // Drag Overall ΔH span handle horizontally to xFrac = 0.85 (doc x = 204, canvas x = 204 * 1.5 + 80 = 386)
    const ovrHandle = svg.querySelector<SVGGElement>('.energy-span-handle[data-span-kind="overall"]')!;
    expect(ovrHandle).toBeTruthy();
    const startOvrCx = Number(ovrHandle.getAttribute('data-cx'));
    const dxOvr = (0.85 * 240 * 1.5 + 80) - startOvrCx;
    ovrHandle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 6, clientX: 300, clientY: 120, bubbles: true }));
    svg.dispatchEvent(new PointerEvent('pointermove', { pointerId: 6, clientX: 300 + dxOvr, clientY: 120, bubbles: true }));
    svg.dispatchEvent(new PointerEvent('pointerup', { pointerId: 6, clientX: 300 + dxOvr, clientY: 120, bubbles: true }));

    submit(d);
    const out = (await got)!;
    expect(out.barrierX).toBeCloseTo(0.25, 2);
    expect(out.overallX).toBeCloseTo(0.85, 2);
    expect(out.xLabel).toBe(false);
    expect(out.yLabel).toBeUndefined();
    expect(out.paths[0].dash).toBeUndefined();
  });
});
