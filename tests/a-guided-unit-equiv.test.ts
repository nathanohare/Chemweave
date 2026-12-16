// @vitest-environment jsdom
//
// Follow-up to coordinators #1218 ([C] batch 47, outside review on #321): after switching the Lab
// Calculator from Standard to Guided, changing the known amount's unit makes typed equivalents
// follow it, as the Standard unit box does. (Amounts here are plumbing: 3 mol over a 2 mmol limiting
// reagent is 1500 equivalents by division.)
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LabCalculatorPane } from '../src/ui/lab-calc-dialog';

beforeAll(() => {
  const dlg = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  dlg.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.show ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  dlg.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} disconnect() {} unobserve() {} };
  Element.prototype.scrollIntoView ??= function () {};
});
afterEach(() => { for (const d of document.querySelectorAll('dialog, .float-box')) d.remove(); });

describe('Lab Calculator: typed equivalents, Standard then Guided', () => {
  it('follows a change of the known amount\'s unit in Guided mode', () => {
    const pane = new LabCalculatorPane({ look: 'standard' });
    const root: HTMLElement = pane.box.el;
    const rowOf = (label: string) => [...root.querySelectorAll<HTMLElement>('label.calc-row')]
      .find((r) => r.querySelector('span')!.firstChild?.textContent === label)!;
    const type = (input: HTMLInputElement, v: string) => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); };
    try {
      const eq = rowOf('Equivalents').querySelector('input')!, lim = rowOf('Limiting reagent').querySelector('input')!;
      const known = rowOf('Known amount').querySelector('input')!;
      type(known, '3');
      type(eq, '1.5');
      type(lim, '2');
      expect(eq.value).toBe('1.5');
      pane.setLook('guided');
      const unit = root.querySelector<HTMLSelectElement>('.calc-guided-unit')!;
      const mol = [...unit.options].find((o) => o.textContent === 'mol')!;
      unit.value = mol.value;
      unit.dispatchEvent(new Event('change', { bubbles: true }));
      expect(eq.value).toBe('1500');
    } finally {
      root.remove();
    }
  });
});
