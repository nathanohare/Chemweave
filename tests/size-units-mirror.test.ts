// @vitest-environment jsdom
//
// Physical diagram sizing (in / mm / pt), MO and d-orbital splitting mirroring (mirrorMo & drawMo),
// and Hero-Preview + Periphery-Controls + ⇄ Mirror across askEnergy, askDiagram, and askPlate.

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));

import { bindSizeInputs, formatSizeVal, getSizeUnit, ptToUnit, setSizeUnit, unitToPt } from '../src/ui/size-units';
import { drawMo, fromAtoms, fromMolecule, mirrorMo, moCaptionRoles, moColumns, moCounts, sources } from '../src/design/mo';
import { newDSplit } from '../src/design/dsplit';
import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { POINTS } from '../src/editor/arrange';
import { askEnergy } from '../src/ui/energy-dialog';
import { askDiagram } from '../src/ui/diagram-dialog';
import { askPlate } from '../src/ui/plate-dialog';
import { askNewman, type NewmanChoice, type NewmanHost } from '../src/ui/newman-dialog';
import type { NewmanConformer } from '../src/chem/newman';
import { ENERGY_DEFAULTS, type EnergyData } from '../src/design/energy';
import { newDiagram } from '../src/design/diagrams';
import { newPlate, type PlateData } from '../src/design/plates';

beforeAll(() => {
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
});

afterEach(() => {
  for (const d of document.querySelectorAll('dialog, .popup-menu')) d.remove();
  setSizeUnit('in');
});

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const fire = (el: Element, type = 'input') => el.dispatchEvent(new Event(type, { bubbles: true }));

describe('physical size units (in / mm / pt)', () => {
  it('converts accurately between points, inches, and millimeters', () => {
    // 1 PostScript/CSS point = 1/72 in exact (Adobe Systems, PostScript Language Reference,
    // 3rd ed., Addison-Wesley, 1999, Section 4.1, p. 183);
    // 1 international inch = 25.4 mm exact (NIST Special Publication 811, Guide for the Use
    // of the International System of Units (SI), 2008, Appendix B.8).
    expect(unitToPt(1, 'in')).toBe(72);
    expect(ptToUnit(72, 'in')).toBe(1);
    expect(ptToUnit(72, 'mm')).toBeCloseTo(25.4, 10);
    expect(unitToPt(25.4, 'mm')).toBeCloseTo(72, 10);
    expect(ptToUnit(144, 'pt')).toBe(144);
    expect(unitToPt(144, 'pt')).toBe(144);

    expect(formatSizeVal(72, 'in')).toBe('1');
    expect(formatSizeVal(180, 'in')).toBe('2.5');
    expect(formatSizeVal(72, 'mm')).toBe('25.4');
    expect(formatSizeVal(300.4, 'pt')).toBe('300');
  });

  it('switches units in bindSizeInputs without altering physical size in points or firing destructive changes', () => {
    const form = document.createElement('form');
    const wIn = Object.assign(document.createElement('input'), { type: 'number', name: 'w' });
    const hIn = Object.assign(document.createElement('input'), { type: 'number', name: 'h' });
    const uSel = document.createElement('select');
    form.append(wIn, hIn, uSel);

    const onChange = vi.fn();
    setSizeUnit('in');
    // 300 pt = 4.1667... in (displayed 4.17 in), 180 pt = 2.5 in exact
    const box = bindSizeInputs(wIn, hIn, uSel, 300, 180, { w: 60, h: 40 }, onChange);
    expect(uSel.value).toBe('in');
    expect(wIn.step).toBe('0.05');
    expect(wIn.value).toBe('4.17');
    expect(hIn.value).toBe('2.5');
    expect(box.getPt()).toEqual({ w: 300, h: 180 });

    // Switch to mm -> pt -> in without typing: internal 300 × 180 pt is preserved without drift
    uSel.value = 'mm';
    fire(uSel, 'change');
    expect(getSizeUnit()).toBe('mm');
    expect(wIn.step).toBe('1');
    // 300 pt × (25.4 mm / 72 pt) = 105.833... mm -> '105.8'; 180 pt × (25.4 / 72) = 63.5 mm
    expect(wIn.value).toBe('105.8');
    expect(hIn.value).toBe('63.5');
    expect(box.getPt()).toEqual({ w: 300, h: 180 });
    expect(onChange).not.toHaveBeenCalled();

    uSel.value = 'pt';
    fire(uSel, 'change');
    expect(wIn.step).toBe('any');
    expect(wIn.value).toBe('300');
    expect(hIn.value).toBe('180');
    expect(box.getPt()).toEqual({ w: 300, h: 180 });

    // Typing a width in inches updates internal points (3.5 in × 72 pt/in = 252 pt)
    uSel.value = 'in';
    fire(uSel, 'change');
    wIn.value = '3.5';
    fire(wIn, 'input');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(box.getPt()).toEqual({ w: 252, h: 180 });
  });

  it('takes no size over 200 inches', () => {
    // (the most a PDF page has: ISO 32000-1, Annex C)
    const wIn = document.createElement('input'), hIn = document.createElement('input');
    const box = bindSizeInputs(wIn, hIn, document.createElement('select'), 300, 180, { w: 60, h: 40 }, () => {});
    for (const [el, v] of [[wIn, '1e308'], [hIn, '201']] as const) { el.value = v; fire(el, 'input'); }
    expect(box.getPt()).toEqual({ w: 14400, h: 14400 });
    // (and shows the size used, once typed; the least size too)
    fire(wIn, 'change');
    expect(wIn.value).toBe('200');
    wIn.value = '0.1';
    fire(wIn, 'input');
    fire(wIn, 'change');
    expect([wIn.value, box.getPt().w]).toEqual(['0.83', 60]);
    for (const typed of ['0', '-5', '']) {
      wIn.value = typed;
      fire(wIn, 'input');
      fire(wIn, 'change');
      expect([wIn.value, box.getPt().w]).toEqual(['0.83', 60]);
    }
  });

  it('converts CSS pixels (96 DPI: 1 px = 0.75 pt) and exposes px only when opted in', () => {
    // W3C CSS Values and Units Module Level 3 (Section 5.2, Absolute Lengths): 1 in = 96 px = 72 pt, so 1 px = 0.75 pt exact.
    expect(unitToPt(1, 'px')).toBe(0.75);
    expect(unitToPt(96, 'px')).toBe(72);
    expect(ptToUnit(72, 'px')).toBe(96);
    expect(ptToUnit(300, 'px')).toBe(400);
    expect(formatSizeVal(300, 'px')).toBe('400');

    const wIn = Object.assign(document.createElement('input'), { type: 'number', name: 'w' });
    const hIn = Object.assign(document.createElement('input'), { type: 'number', name: 'h' });
    const uSel = document.createElement('select');
    const onChange = vi.fn();

    // Default callers still only see in / mm / pt
    bindSizeInputs(wIn, hIn, uSel, 300, 180, { w: 40, h: 40 }, onChange);
    expect([...uSel.options].map((o) => o.value)).toEqual(['in', 'mm', 'pt']);

    // Opting in with includePx adds px without rounding drift
    const box = bindSizeInputs(wIn, hIn, uSel, 300, 180, { w: 40, h: 40 }, onChange, { includePx: true });
    expect([...uSel.options].map((o) => o.value)).toEqual(['in', 'mm', 'pt', 'px']);
    uSel.value = 'px';
    fire(uSel, 'change');
    expect(wIn.value).toBe('400');
    expect(hIn.value).toBe('240');
    expect(box.getPt()).toEqual({ w: 300, h: 180 });

    wIn.value = '480';
    fire(wIn, 'input');
    expect(box.getPt()).toEqual({ w: 360, h: 180 });

    // A default dialog opened after px was stored falls back cleanly to inches
    const uDefault = document.createElement('select');
    bindSizeInputs(wIn, hIn, uDefault, 144, 72, { w: 40, h: 40 }, onChange);
    expect(uDefault.value).toBe('in');
  });
});

describe('mirrorMo and mirrored d-orbital splitting drawing', () => {
  it('swaps left and right atoms, titles, columns, and side-specific correlations in MO diagrams', () => {
    // CO heteronuclear MO diagram: C on left, O on right, bond order 3 (2σ² 2σ*² 1π⁴ 3σ²),
    // Miessler, Fischer and Tarr, Inorganic Chemistry, 5th ed., Pearson, 2014, Section 5.3.1, Figure 5.13.
    const co = fromAtoms('C', 'O')!;
    const mCo = mirrorMo(co);
    expect(mCo.atoms).toEqual({ left: 'O', right: 'C', mixing: co.atoms!.mixing });
    expect(mCo.titles).toEqual(['O', 'CO', 'C']);
    expect(moCounts(mCo.levels).bondOrder).toBe(3);
    expect(mirrorMo(mCo)).toEqual(co);

    // LiF ionic heteronuclear MO diagram: Li 2s and F 2p form bonding/antibonding pair with fromSide: 'each'
    // ("2s, 2p"), Miessler, Fischer and Tarr, 5th ed., Section 5.3.2, Figure 5.14, bond order 1.
    const lif = fromAtoms('Li', 'F')!;
    const mLif = mirrorMo(lif);
    expect(mLif.titles).toEqual(['F', 'LiF', 'Li']);
    const bond = mLif.levels.find((l) => l.column === 'middle' && l.fromSide === 'each' && l.electrons > 0)!;
    expect(bond.from).toBe('2p, 2s');
    expect(sources(mLif.levels, bond).map((l) => `${l.column} ${l.label}`).sort()).toEqual(['left 2p', 'right 2s']);
    expect(moCounts(mLif.levels).bondOrder).toBe(1);
    expect(mirrorMo(mLif)).toEqual(lif);

    // H2O group-orbital MO diagram: 1b2 HOMO is nonbonding O 2py alone (fromSide: 'left'),
    // Miessler, Fischer and Tarr, 5th ed., Section 5.4.2, Figure 5.28 & Table 5.4.
    const h2o = fromMolecule('H2O')!;
    const mH2o = mirrorMo(h2o);
    expect(mH2o.titles).toEqual(['2 H', 'H_{2}O', 'O']);
    const b2 = mH2o.levels.find((l) => l.label === '1b_{2}')!;
    expect(b2.fromSide).toBe('right');
    expect(sources(mH2o.levels, b2).map((l) => `${l.column} ${l.label}`)).toEqual(['right 2p']);
  });

  it('toggles dsplit.mirrored cleanly and draws split levels on the left and free ion on the right', () => {
    // [Co(NH3)6]3+ octahedral low-spin d6 (t2g^6 eg^0), Miessler, Fischer and Tarr,
    // Inorganic Chemistry, 5th ed., Pearson, 2014, Chapter 10, Section 10.3.3 & Table 10.7.
    const orig = newDSplit();
    expect((orig.dsplit as { mirrored?: boolean }).mirrored).toBeUndefined();

    const mirrored = mirrorMo(orig);
    expect((mirrored.dsplit as { mirrored?: boolean }).mirrored).toBe(true);

    // Toggling a second time deletes `mirrored` so JSON matches the default diagram identically
    const restored = mirrorMo(mirrored);
    expect('mirrored' in restored.dsplit!).toBe(false);
    expect(JSON.stringify(restored)).toBe(JSON.stringify(orig));

    const at = { x: 100, y: 50 }, w = 240, h = 160, L = ACS_1996.bondLength;
    const colsNormal = moColumns(orig, at, w, L);
    const colsMirrored = moColumns(mirrored, at, w, L);
    expect(colsNormal.colX.left).toBeLessThan(colsNormal.colX.middle);
    expect(colsMirrored.colX.middle).toBeLessThan(colsMirrored.colX.left);
    expect(colsMirrored.colX.middle).toBeCloseTo(at.x + w * 0.34, 5);
    expect(colsMirrored.colX.left).toBeCloseTo(at.x + w * 0.74, 5);

    // Caption roles stay in exact identical order
    expect(moCaptionRoles(mirrored)).toEqual(moCaptionRoles(orig));

    // Draw mirrored d-splitting diagram and verify correlation lines & non-overlapping arrows
    const doc = new Doc();
    doc.style = { ...ACS_1996 };
    const specNoBack = { ...mirrored, labelBack: undefined };
    let parts!: ReturnType<typeof drawMo>;
    doc.edit('DSplit', () => { parts = drawMo(doc, POINTS, specNoBack, at, w, h); });

    const dashes = parts.shapes.map((id) => doc.shapes.get(id)!).filter((s) => s.kind === 'line' && s.dashed);
    const freeSpan = colsMirrored.span(mirrored.levels.find((l) => l.column === 'left')!);
    const splitSpans = mirrored.levels.filter((l) => l.column === 'middle').map((l) => colsMirrored.span(l));
    // Every correlation dash connects the inner right edge of a split level (s1) to the inner left edge of the free ion (s0)
    expect(dashes.length).toBe(2);
    for (const d of dashes) {
      expect(splitSpans.some(([, s1]) => Math.abs(d.x1 - s1) < 1e-6)).toBe(true);
      expect(d.x2).toBeCloseTo(freeSpan[0], 5);
    }
    expect(parts.room).toBeGreaterThan(0);
  });
});

describe('dialog Hero-Preview layout and periphery controls', () => {
  it('askEnergy renders Hero-Preview periphery controls, physical size units, and omits ⇄ Mirror', async () => {
    // Uncatalyzed cis-2-butene -> trans-2-butene thermal isomerization:
    // cis-2-butene (0.0 kcal/mol) -> twisted TS‡ (+62.0 kcal/mol) -> trans-2-butene (−1.0 kcal/mol),
    // McMurry, Organic Chemistry, 9th ed., Cengage, 2016, Section 7.6 (trans-2-butene is 1.0 kcal/mol
    // more stable than cis-2-butene, rotational activation barrier 62 kcal/mol).
    const editing: EnergyData = {
      ...ENERGY_DEFAULTS,
      quantity: 'ΔH',
      unit: 'kcal/mol',
      w: 288, // 4.00 in × 72 pt/in
      h: 180, // 2.50 in × 72 pt/in
      xs: [0, 1, 3],
      brackets: [{ path: 0, from: 0, to: 1 }],
      paths: [{
        name: 'Thermal',
        color: '#000000',
        points: [
          { label: 'cis-2-butene', g: 0 },
          { label: 'TS‡', g: 62 },
          { label: 'trans-2-butene', g: -1 },
        ],
      }],
    };
    const got = askEnergy(editing, { w: 288, h: 180 });
    await tick();
    const d = document.querySelector<HTMLDialogElement>('dialog.energy-dialog.dlg-hero')!;
    expect(d).toBeTruthy();
    expect(d.querySelector('.dlg-hero-head')).toBeTruthy();
    expect(d.querySelector('.dlg-periph-bar')).toBeTruthy();
    expect(d.querySelector('canvas.energy-preview.hero-preview-canvas')).toBeTruthy();
    expect(d.querySelector('.dlg-periph-opts details.energy-advanced')).toBeTruthy();
    expect(d.querySelector('form > :last-child')?.classList.contains('ask-buttons')).toBe(true);
    expect(d.querySelector('button[data-act=mirror]')).toBeNull();

    // Physical size starts in inches (4 × 2.5 in)
    expect(d.querySelector<HTMLInputElement>('input[name=w]')!.value).toBe('4');
    expect(d.querySelector<HTMLInputElement>('input[name=h]')!.value).toBe('2.5');

    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = (await got)!;
    expect(out.paths[0].points.map((p) => [p.label, p.g])).toEqual([
      ['cis-2-butene', 0],
      ['TS‡', 62],
      ['trans-2-butene', -1],
    ]);
    expect(out.xs).toEqual([0, 1, 3]);
    expect(out.brackets).toEqual([{ path: 0, from: 0, to: 1 }]);
    expect({ w: out.w, h: out.h }).toEqual({ w: 288, h: 180 });
  });

  it('askDiagram renders Hero-Preview periphery bar, converts size units, and omits ⇄ Mirror', async () => {
    const editing = newDiagram('process', 'Extraction\n\tEtOAc\nDrying\n\tNa2SO4\nConcentration');
    const got = askDiagram(editing, { preview: () => '<svg></svg>', scale: 1 });
    const d = document.querySelector<HTMLDialogElement>('dialog.diagram-dialog.dlg-hero')!;
    expect(d).toBeTruthy();
    expect(d.querySelector('.dg-look.dlg-periph-bar')).toBeTruthy();
    expect(d.querySelector('form > :last-child')?.classList.contains('ask-buttons')).toBe(true);
    expect(d.querySelector('button[data-act=mirror]')).toBeNull();

    // Set width to 5 in (360 pt)
    const wIn = d.querySelector<HTMLInputElement>('input[name=w]')!;
    wIn.value = '5';
    fire(wIn, 'input');

    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = (await got)!;
    expect(out.text).toBe('Extraction\n\tEtOAc\nDrying\n\tNa2SO4\nConcentration');
    expect(out.w).toBe(360);
  });

  it('askPlate renders Hero-Preview split layout and mirrors lanes left-to-right', async () => {
    // Silica-gel TLC separation of ferrocene (nonpolar, higher Rf) and acetylferrocene (polar, lower Rf)
    // in hexanes/ethyl acetate: Mohrig et al., Laboratory Techniques in Organic Chemistry, 4th ed.,
    // W. H. Freeman, 2014, Section 18.4.
    const plate: PlateData = {
      ...newPlate('tlc', 14.4),
      w: 144, // 2.00 in
      h: 216, // 3.00 in
      lanes: [
        { label: 'Fc', marks: '0.75' },
        { label: 'co', marks: '0.75, 0.25' },
        { label: 'AcFc', marks: '0.25' },
      ],
    };
    const got = askPlate('tlc', plate, 14.4);
    const d = document.querySelector<HTMLDialogElement>('dialog.plate-dialog.dlg-hero')!;
    expect(d).toBeTruthy();
    expect(d.querySelector('.dlg-periph-bar')).toBeTruthy();
    expect(d.querySelector('.plate-body canvas.plate-preview')).toBeTruthy();
    expect(d.querySelector('.dlg-periph-opts')).toBeTruthy();
    expect(d.querySelector('form > :last-child')?.classList.contains('ask-buttons')).toBe(true);

    d.querySelector<HTMLButtonElement>('button[data-act=mirror]')!.click();
    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const out = (await got)!;
    expect(out.lanes.map((l) => [l.label, l.marks])).toEqual([
      ['AcFc', '0.25'],
      ['co', '0.75, 0.25'],
      ['Fc', '0.75'],
    ]);
    expect({ w: out.w, h: out.h }).toEqual({ w: 144, h: 216 });
  });

  it('askNewman and chartTab render Hero-Preview periphery controls, Source presets, Select Bond…, physical chart Size, and omit ⇄ Mirror', async () => {
    // n-Butane antiperiplanar (180°, 0.0 kcal/mol) vs gauche (60°, +0.9 kcal/mol):
    // McMurry, Organic Chemistry, 9th ed., Cengage, 2016, Section 3.7, Figure 3.12.
    const anti = { view: { dihedral: 180, front: [], back: [] }, energy: 0, population: 0.7 } as unknown as NewmanConformer;
    const pickedPreset: [string, boolean][] = [];
    const pickedBond: boolean[] = [];
    const host: NewmanHost = {
      list: vi.fn(async () => [anti]),
      drawn: vi.fn(async () => anti),
      paint: vi.fn(),
      xtb: false,
      stop: vi.fn(),
      presets: {
        list: [
          { id: 'butane', name: 'n-Butane (C2–C3)' },
          { id: 'ethane', name: 'Ethane' },
        ],
        current: 'butane',
        canPickBond: true,
        onPickPreset: (id, onChart) => pickedPreset.push([id, onChart]),
        onPickBond: (onChart) => pickedBond.push(onChart),
      },
    };
    const start: NewmanChoice = {
      reversed: false,
      kind: 'newman',
      source: 'stable',
      index: 0,
      turn: 0,
      method: 'mmff',
      mark: false,
      linked: false,
      ideal: true,
      wedges: true,
      rs: false,
      text: { auto: true },
    };
    const pending = askNewman(start, host, false, {
      first: true,
      start: { step: 10, insets: 'all', names: 'textbook', unit: 'kcal/mol', barriers: true, sawhorse: true, method: 'mmff', layout: 'rows' },
      host: {
        pairs: async () => [{ label: 'CH3 (front) and CH3 (back)', a: 0, d: 3 }],
        scan: async () => ({ ok: true }),
        paint: () => {},
        copy: () => {},
      },
    });
    await tick(10);
    const d = document.querySelector<HTMLDialogElement>('dialog.newman-dialog.dlg-hero')!;
    expect(d).toBeTruthy();
    expect(d.querySelector('.dlg-hero-head select[name=preset]')?.getAttribute('aria-label')).toBe('Source');
    expect(d.querySelector<HTMLSelectElement>('.dlg-hero-head select[name=preset]')!.value).toBe('butane');
    expect(d.querySelector('.dlg-hero-head [data-act=pick-bond]')?.textContent).toBe('Select Bond…');
    expect(d.querySelector('[data-page=proj] .dlg-periph-bar [data-act=swap]')?.textContent).toBe('Reverse Direction');
    expect(d.querySelector('[data-page=chart] .dlg-periph-bar [data-act=swap]')?.textContent).toBe('Reverse Direction');
    expect(d.textContent).not.toContain('Mirror');
    expect(d.querySelector('form > :last-child')?.classList.contains('ask-buttons')).toBe(true);

    // Chart default size is 374 × 115 pt (26 × 14.4 and 8 × 14.4 pt); resize to 5 × 2 in (360 × 144 pt)
    const chartPage = d.querySelector<HTMLElement>('[data-page=chart]')!;
    const wIn = chartPage.querySelector<HTMLInputElement>('input[name=w]')!;
    const hIn = chartPage.querySelector<HTMLInputElement>('input[name=h]')!;
    expect(wIn.value).toBe('5.19');
    expect(hIn.value).toBe('1.6');
    wIn.value = '5';
    fire(wIn, 'input');
    hIn.value = '2';
    fire(hIn, 'input');

    d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const res = (await pending)!;
    expect('chart' in res && res.chart).toMatchObject({ w: 360, h: 144 });
    expect(res.choice.reversed).toBe(false);

    // Also verify switching Source preset closes dialog cleanly and invokes onPickPreset
    const pending2 = askNewman(start, host, false);
    await tick(5);
    const d2 = document.querySelector<HTMLDialogElement>('dialog.newman-dialog.dlg-hero')!;
    const presetSel = d2.querySelector<HTMLSelectElement>('select[name=preset]')!;
    presetSel.value = 'ethane';
    fire(presetSel, 'change');
    expect(await pending2).toBeNull();
    expect(pickedPreset).toEqual([['ethane', false]]);

    // And Select Bond… invokes onPickBond
    const pending3 = askNewman(start, host, false);
    await tick(5);
    const d3 = document.querySelector<HTMLDialogElement>('dialog.newman-dialog.dlg-hero')!;
    d3.querySelector<HTMLButtonElement>('[data-act=pick-bond]')!.click();
    expect(await pending3).toBeNull();
    expect(pickedBond).toEqual([false]);
  });
});
