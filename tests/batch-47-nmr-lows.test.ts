// @vitest-environment jsdom
//
// Batch 47 (coordinators #1218): NMR, properties and analysis low-severity fixes. Each test fails on
// the code before the fix. Where a value is chemistry its source is named beside it; the rest
// (counts, settings, labels, timings) is plumbing worked out by hand.

import { createRequire } from 'node:module';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { estimatePka } from '../src/chem/pka';
import { joback } from '../src/chem/analysis';
import { formatNmr, R } from '../src/si/format';
import * as nmrSettings from '../src/ui/nmr-settings';
import { Viewer3d, type ConformerTools } from '../src/ui/viewer3d';
import type { Model3d } from '../src/chem/model3d-build';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let RDKit: any;
beforeAll(async () => {
  RDKit = await createRequire(import.meta.url)('@rdkit/rdkit')();
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  Element.prototype.setPointerCapture ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, {
    get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0, addColorStop() {} })),
    set: (t, k: string, v) => { t[k] = v; return true; },
  })) as never;
});
afterEach(() => { for (const d of document.querySelectorAll('dialog, .float-box, .v3d-menu')) d.remove(); vi.restoreAllMocks(); });
const jsonOf = (smiles: string): string => { const m = RDKit.get_mol(smiles); try { return m.get_json(); } finally { m.delete(); } };
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const later = (name: string) => import(/* @vite-ignore */ '../src/' + name);

describe('Lab Calculator: equivalents typed, then a limiting reagent', () => {
  it('keeps the typed equivalents when the limiting reagent is cleared again', async () => {
    const { LabCalculatorPane } = await later('ui/lab-calc-dialog');
    const pane = new LabCalculatorPane({ look: 'standard' });
    const root: HTMLElement = pane.box.el;
    const row = (label: string) => [...root.querySelectorAll<HTMLElement>('label.calc-row')]
      .find((r) => r.querySelector('span')!.firstChild?.textContent === label)!.querySelector('input')!;
    const type = (input: HTMLInputElement, v: string) => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); };
    try {
      const lim = row('Limiting reagent'), eq = row('Equivalents');
      type(eq, '1.5');
      type(lim, '2');
      expect(eq.value).toBe('1.5');
      type(lim, '');
      expect(eq.value).toBe('1.5');
      // the amount's unit changed (3 mmol to 3 mol over a 2 mmol limiting reagent): the equivalents
      // follow it, typed or not
      type(lim, '2');
      const unit = [...root.querySelectorAll<HTMLElement>('label.calc-row')]
        .find((r) => r.querySelector('span')!.firstChild?.textContent === 'Known amount')!.querySelector('select')!;
      unit.value = 'mol';
      unit.dispatchEvent(new Event('change', { bubbles: true }));
      expect(eq.value).toBe('1500');
    } finally {
      root.remove();
    }
  });
});

// Hammett constants from Table I of "A survey of Hammett substituent constants and resonance and
// field parameters", Chem. Rev. 1991, 91, 165, doi:10.1021/cr00002a004: CO2Me σm 0.37, CONH2 σm
// 0.28. σ is defined by the ionization of benzoic acids in water at 25 °C (ρ = 1, benzoic acid pKa
// 4.20), so a benzoic acid's pKa is 4.20 − Σσ.
describe('Analysis panel pKa: the C=O of a 2-pyrone', () => {
  it('counts it as a lactone (ester) C=O, not an amide one, as it has no ring N', () => {
    const acid = (smiles: string) => estimatePka(jsonOf(smiles)).find((s) => s.group === 'carboxylic acid')!.pka;
    // 2-oxo-2H-pyran-4-carboxylic acid: the C=O meta to the acid, σm of CO2Me: 4.20 − 0.37 = 3.83
    // (as an amide's CONH2 it was 4.20 − 0.28 = 3.92)
    expect(Math.abs(acid('OC(=O)c1cc(=O)occ1') - (4.2 - 0.37))).toBeLessThan(0.05);
    // the 2-pyridone keeps the amide's: 4.20 − 0.28 = 3.92
    expect(Math.abs(acid('OC(=O)c1cc(=O)[nH]cc1') - (4.2 - 0.28))).toBeLessThan(0.05);
  });
});

describe('Joback: a terminal S=P sulfur', () => {
  it('is not called a sulfur radical', () => {
    expect(joback(jsonOf('S=P(C)(C)C')).missing ?? '').not.toMatch(/radical/);
    // a sulfur with one single bond and no hydrogen still is
    expect(joback(jsonOf('C[S]')).missing).toMatch(/sulfur radical/);
  });
});

describe('xTB Refine: a multiplicity that cannot be', () => {
  it('keeps the xtb program typed in the same window for next time', async () => {
    // water: 10 electrons, so its multiplicity is odd and 2 is refused
    const water: Model3d = {
      atoms: [{ z: 8, charge: 0 }, { z: 1, charge: 0 }, { z: 1, charge: 0 }],
      bonds: [{ a: 0, b: 1, order: 1, aromatic: false }, { a: 0, b: 2, order: 1, aromatic: false }],
      conformers: [{ xyz: [0, 0, 0, 0.96, 0, 0, -0.24, -0.93, 0], energy: 10 }],
    };
    const flash = vi.fn();
    const v = new Viewer3d(flash);
    const prefs = { xtb: { exe: 'xtb', solvent: '', opt: true, count: 10 }, qm: {}, save: vi.fn() };
    const xtb = vi.fn();
    v.tools = { search: vi.fn(), stop: vi.fn(), prefs, saveFiles: vi.fn(async () => {}), xtb } as unknown as ConformerTools;
    Object.defineProperty((v as unknown as { canvas: HTMLCanvasElement }).canvas, 'clientWidth', { value: 300 });
    Object.defineProperty((v as unknown as { canvas: HTMLCanvasElement }).canvas, 'clientHeight', { value: 200 });
    v.show(water, 'Water', () => {});
    (document.querySelector('button[data-tier=xtb]') as HTMLButtonElement).click();
    await tick(5);
    document.querySelector<HTMLInputElement>('dialog.ask [data-field=exe] input')!.value = '/opt/xtb/bin/xtb';
    document.querySelector<HTMLInputElement>('dialog.ask [data-field=mult] input')!.value = '2';
    document.querySelector<HTMLFormElement>('dialog.ask form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await tick(10);
    expect(xtb).not.toHaveBeenCalled();
    expect(flash.mock.calls.some((c) => /odd/.test(String(c[0])))).toBe(true);
    expect(prefs.xtb.exe).toBe('/opt/xtb/bin/xtb');
  });
});

describe('NMR Settings: a ¹H range in the wrong order and a ¹³C range too far out', () => {
  it('says both, not only the first', () => {
    const say = (nmrSettings as unknown as { nmrRangeMessage?: (bad: string[], far: string[]) => string }).nmrRangeMessage;
    expect(typeof say).toBe('function');
    const text = say!(['1H'], ['13C']);
    expect(text).toMatch(/¹H range wasn't changed: the first number must be lower/);
    expect(text).toMatch(/¹³C range wasn't changed: each end must be within/);
    expect(say!([], [])).toBe('');
  });
});

describe('SI formatting: the J of a coupling', () => {
  const italicJ = (text: string) => formatNmr([R(text)]).some((r) => r.text === 'J' && r.italic);
  it('takes HZ in any case, and a long list of values with no Hz after it costs no time', () => {
    expect(italicJ('JCF 245.3 HZ')).toBe(true);
    expect(italicJ('JCF 245.3 Hz')).toBe(true);
    expect(italicJ('JHF 8.0, 2.0, and 1.5 Hz')).toBe(true);
    // 28 values joined by commas and no Hz: each comma could be a decimal comma or a separator (about
    // 0.6 s before the fix, doubling with each value more)
    const t0 = performance.now();
    expect(italicJ(`JF ${Array.from({ length: 28 }, () => '1').join(',')}`)).toBe(false);
    expect(performance.now() - t0).toBeLessThan(300);
  });
});
