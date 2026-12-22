// @vitest-environment jsdom
//
// Fixes after review of batch 820: undo names the Preflight window gives its fixes, the Energy
// Diagram window when an axis quantity is refused, the Animate Reaction pairing editor, and row
// delete buttons in Settings. Each test fails on the code before its fix.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';

vi.mock('../src/fonts', () => ({ FONT_GROUPS: [] }));
import { readFileSync } from 'node:fs';
import { askEnergy } from '../src/ui/energy-dialog';
import type { EnergyData } from '../src/design/energy';
import { Doc } from '../src/model';
import { Renderer, withMeasure } from '../src/render/renderer';
import { arialWidth } from '../src/text-metrics';
import { planOf, buildSteps, savedMorph, setTurnMorph } from '../src/morph/clip';
import { atomNumbers } from '../src/morph/numbers';
import { sceneOf } from '../src/morph/scene';
import { resolve } from '../src/morph/mapping';
import { mapAtoms } from '../src/morph/atom-map';
import { AnimateDialog } from '../src/ui/animate-dialog';

beforeAll(() => {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
  HTMLCanvasElement.prototype.getContext = (() => new Proxy<Record<string, unknown>>({}, { get: (t, k: string) => (k in t ? t[k] : () => ({ width: 0 })), set: (t, k: string, v) => { t[k] = v; return true; } })) as never;
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  window.requestAnimationFrame = () => 0;
});
afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('the undo names of the Preflight fixes', () => {
  it('are in Title Case where the window makes all the steps of a fix one undo step (its name is the one shown)', () => {
    const main = readFileSync('src/main.ts', 'utf8');
    const labels = /const label = \{ fit: '([^']*)', text: '([^']*)', lines: '([^']*)', fonts: '([^']*)', style: '([^']*)' \}/.exec(main);
    expect(labels?.slice(1)).toEqual(['Make It Fit', 'Enlarge Small Text', 'Thicken Thin Lines', 'Change Fonts to Arial', 'Drawing Style']);
  });
});

describe('the Energy Diagram window when an axis quantity is refused', () => {
  it('names the axis as it stays in Max, Overall and Span, not the quantity that was refused', async () => {
    // (made-up energies in hartree: placeholders for the window's behavior, not chemistry claims;
    // the file gave no enthalpy for TS1)
    const data: EnergyData = {
      quantity: 'ΔG', unit: 'kcal/mol', style: 'levels', values: true, digits: 1, axis: true, barrier: false, w: 300, h: 180,
      paths: [{ name: 'R1', color: '#000000', points: [
        { label: 'SM', g: 0, eh: -1, ehs: { G: -1, H: -0.99, E: -1.01 } },
        { label: 'TS1', g: 10, eh: -0.98, ehs: { G: -0.98, E: -0.99 } },
        { label: 'P', g: -5, eh: -1.01, ehs: { G: -1.01, H: -1, E: -1.02 } },
      ] }],
    };
    const got = askEnergy(data, { w: 300, h: 180 });
    await tick();
    const d = [...document.querySelectorAll<HTMLDialogElement>('dialog.energy-dialog')].pop()!;
    const text = () => [d.querySelector('input[name=barrier]')!.closest('label')!.textContent, d.querySelector('input[name=overall]')!.closest('label')!.textContent, d.querySelector('[data-act=span-mode]')!.textContent];
    expect(text()).toEqual(['Max ΔG‡', 'Overall ΔG', '📏 + ΔG Span']);
    const q = d.querySelector<HTMLSelectElement>('select[name=quantity]')!;
    q.value = 'ΔH';
    q.dispatchEvent(new Event('input', { bubbles: true }));
    q.dispatchEvent(new Event('change', { bubbles: true }));
    expect(q.value).toBe('ΔG');
    expect(d.querySelector('.energy-import-note')!.textContent).toContain('No enthalpy');
    expect(text()).toEqual(['Max ΔG‡', 'Overall ΔG', '📏 + ΔG Span']);
    d.querySelector<HTMLButtonElement>('[data-act=cancel]')!.click();
    expect(await got).toBeNull();
  });
});

// ---------------------------------------------------------------- Animate Reaction and Map Atoms

const noCanvas = { getContext: () => null } as unknown as HTMLCanvasElement;
const renderer = () => new Renderer(noCanvas, noCanvas);
const arial = <T>(f: () => T) => withMeasure((t, z) => arialWidth(t, z), f);
const buttonNamed = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)!;

/**
 * One molecule drawn twice with an equivalency sign between, the second copy's atoms made in
 * another order; atoms made and deleted first, so atom ids differ from the numbers shown. With
 * `solid`, each atom keeps a 3-D place, so the step turns in 3-D. `els` are the elements along the
 * chain (textbook molecules: propan-1-ol C-C-O, ethane-1,2-diol O-C-C-O).
 */
function turnScheme(els: number[], solid = false) {
  const doc = new Doc();
  const L = doc.style.bondLength;
  const left: number[] = [], right: number[] = [];
  doc.edit('Draw', () => {
    for (let k = 0; k < 10; k++) doc.removeAtom(doc.addAtom(-500, -500, 6).id);
    const at = (x0: number, dir: number, i: number) => ({ x: x0 + dir * i * L * 0.87, y: i % 2 ? -L / 2 : 0, z: i === 1 ? L / 3 : 0 });
    const chain = (x0: number, dir: number, out: number[], order: number[]) => {
      const ids = new Map<number, number>();
      for (const i of order) {
        const p = at(x0, dir, i);
        const a = doc.addAtom(p.x, p.y, els[i]);
        if (solid) doc.updateAtom(a.id, { xyz: [p.x, p.y, p.z] });
        ids.set(i, a.id);
      }
      els.forEach((_, i) => out.push(ids.get(i)!));
      for (let i = 0; i + 1 < els.length; i++) doc.addBond(out[i], out[i + 1]);
    };
    const all = els.map((_, i) => i);
    chain(0, 1, left, all);
    // (made middle first: the file lists its atoms in another order of elements)
    chain(240, -1, right, [...all.slice(1), 0]);
    doc.addShape({ kind: 'line', x1: 110, y1: -6, x2: 130, y2: -6 } as never);
    doc.addShape({ kind: 'line', x1: 110, y1: 0, x2: 130, y2: 0 } as never);
  });
  return { doc, left, right };
}
const hooksFor = (doc: Doc) => ({
  doc: () => doc, renderer, selectedAtoms: () => new Set<number>(),
  setMorph: () => { throw new Error('no arrow'); }, name: () => 'scheme', flash: () => undefined, onSlide: () => false, slide: () => null, putOnSlide: () => undefined,
});

describe('the pairing editor of Animate Reaction on a turn measured in 3-D', () => {
  it('saves nothing when the pairing could not be measured in 3-D, as the window says', () => arial(() => {
    // ethane-1,2-diol: no element alone on its side, and the copy lists its atoms in another
    // order, so without pairs by hand its two poses can't be paired
    const { doc, left, right } = turnScheme([8, 6, 6, 8], true);
    const mine = { pairs: [[left[0], right[0]], [left[1], right[1]], [left[2], right[2]], [left[3], right[3]]] as [number, number][], exact: true };
    doc.edit('Animation Pairing', () => setTurnMorph(doc, planOf(doc).groups[1], mine));
    const dlg = new AnimateDialog(hooksFor(doc));
    dlg.open();
    expect((dlg as unknown as { steps: { turn?: unknown }[] }).steps[0].turn).toBeTruthy();
    buttonNamed('Edit Pairing…').click();
    buttonNamed('Clear My Pairs').click();
    const err = document.querySelector('.animate-pair-canvases')!.parentElement!.querySelector('.animate-error')!;
    expect(err.textContent).toContain('could not be measured in 3-D');
    buttonNamed('Save Pairing').click();
    expect(savedMorph(doc, planOf(doc), 0)).toEqual(mine);
    dlg.close();
  }));
});

describe('messages about a pairing name atoms by the numbers shown', () => {
  it('for a pair naming an atom that is not in the structure', () => arial(() => {
    const { doc, left, right } = turnScheme([6, 6, 8]);
    const nums = atomNumbers(doc);
    const A = sceneOf(doc, left, renderer(), nums), B = sceneOf(doc, right, renderer(), nums);
    expect(nums.get(right[0])).not.toBe(String(right[0]));
    expect(() => resolve({ pairs: [[String(right[0]), String(right[1])]] }, A, B)).toThrow(`The starting structure has no atom ${nums.get(right[0])}.`);
    expect(() => resolve({ pairs: [[String(left[0]), String(left[1])]] }, A, B)).toThrow(`The product has no atom ${nums.get(left[1])}.`);
    expect(() => resolve({ shifts: [[String(left[0]), String(left[1]), String(right[2])]] }, A, B)).toThrow(`the starting structure has no atom ${nums.get(right[2])}.`);
  }));

  it('in Map Atoms, when a pairing saved in Animate Reaction no longer fits', () => arial(() => {
    const doc = new Doc();
    const A: number[] = [], B: number[] = [];
    let arrow = 0;
    doc.edit('Build', () => {
      for (let k = 0; k < 10; k++) doc.removeAtom(doc.addAtom(-500, -500, 6).id);
      for (let i = 0; i < 3; i++) A.push(doc.addAtom(13 * i, 400 + (i % 2) * 7.5).id);
      doc.addBond(A[0], A[1], 1); doc.addBond(A[1], A[2], 1);
      arrow = doc.addArrow({ tail: { x: 60, y: 405 }, head: { x: 100, y: 405 }, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5 }).id;
      for (let i = 0; i < 3; i++) B.push(doc.addAtom(140 + 13 * i, 400 + (i % 2) * 7.5).id);
      doc.addBond(B[0], B[1], 1); doc.addBond(B[1], B[2], 1);
    });
    // two starting atoms paired with one product atom
    doc.edit('Pairs', () => doc.updateArrow(arrow, { morph: { pairs: [[A[0], B[2]], [A[1], B[2]]] } }));
    const nums = atomNumbers(doc);
    expect(nums.get(B[2])).not.toBe(String(B[2]));
    const m = mapAtoms(doc, renderer(), { arrow });
    expect(m.errors.join(' ')).toContain(`Product atom ${nums.get(B[2])} is paired with both ${nums.get(A[0])} and ${nums.get(A[1])}`);
  }));
});

describe('a pairing read from a .mapping.json file', () => {
  it('says so when a group shift names an atom of the product, instead of leaving it out quietly', () => arial(() => {
    const { doc, left, right } = turnScheme([6, 6, 8]);
    const nums = atomNumbers(doc);
    const [step] = buildSteps(doc, planOf(doc), renderer(), [{ shifts: [[left[0], left[1], right[2]]] }]);
    expect(step.error).toContain(`atom ${nums.get(right[2])} is not in the starting structure`);
  }));
  it('still leaves out quietly an atom deleted from the drawing since', () => arial(() => {
    const { doc, left } = turnScheme([6, 6, 8]);
    const [step] = buildSteps(doc, planOf(doc), renderer(), [{ shifts: [[left[0], left[1], 9999]] }]);
    expect(step.error).toBeUndefined();
  }));
});

// ---------------------------------------------------------------- Project Settings ▸ NMR Impurities

describe('the × buttons that delete a row of NMR Impurities in Project Settings', () => {
  it('count as a change, so a click outside the window asks before discarding, and are named for a screen reader', async () => {
    const { siSettingsWindow } = await import('../src/ui/si-settings');
    const { changingButton } = await import('../src/ui/outside-click');
    const host = { save: async () => {}, chooseDrawingStyle: async () => null, dictionaryChanged: () => {} };
    siSettingsWindow({ settings: {}, readOnly: false } as never, host, 'impurities');
    await tick(10);
    const del = [...document.querySelectorAll<HTMLButtonElement>('.si-imp-del')];
    expect(del.length).toBeGreaterThan(0);
    expect(del.every((b) => b.getAttribute('aria-label') === 'Remove this row')).toBe(true);
    expect(del.every(changingButton)).toBe(true);
    // (closed, and its pending reopen timer left to run out, before the test's document is taken down:
    // a page timer firing after that throws "document is not defined" into a later file's run)
    for (const d of document.querySelectorAll('dialog')) d.close();
    await tick(60);
  });
});
