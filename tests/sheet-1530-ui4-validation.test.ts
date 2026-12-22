// @vitest-environment jsdom
//
// The Data Validation window acts on the cells selected: Clear All takes the rule off those cells
// only, "Applies to" takes in every cell selected (more than one rule's, and every Ctrl+click
// block), and its help names the cell a formula is really written for.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { rig, settleFrames, stubBrowser, type Rig } from './review-batch12-harness';
import { newValidation, type Validation } from '../src/sheet/validation';
import { parseRange, type Range } from '../src/sheet/refs';

beforeEach(() => {
  stubBrowser();
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

const R = (t: string): Range => parseRange(t)!;
const LIST: Omit<Validation, 'id' | 'ranges'> = { kind: 'list', value1: 'Pd, Ni' };

function book(rules: [string, Omit<Validation, 'id' | 'ranges'>][]): Rig {
  const r = rig(['Data']);
  r.wb.edit('rules', () => r.wb.sheet.setValidations(rules.map(([at, rule]) => newValidation(at.split(',').map(R), rule))));
  return r;
}
/** Select blocks (the last one as Ctrl+click leaves it: first in the selection) and open Data Validation. */
function open(r: Rig, ...blocks: string[]) {
  const [first, ...more] = blocks.map(R);
  r.mode.view.select(first, { r: first.r1, c: first.c1 }, undefined, true, more);
  (r.mode as unknown as { validation: { dialog(): void } }).validation.dialog();
  settleFrames();
  const d = document.querySelector('dialog.dv-dialog')!;
  const field = (label: string) => [...d.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent?.startsWith(label))!.querySelector('input, select') as HTMLInputElement;
  const press = (name: string) => [...d.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
  const type = (label: string, v: string) => { const f = field(label); f.value = v; f.dispatchEvent(new Event(f.tagName === 'SELECT' ? 'change' : 'input')); };
  const apply = () => d.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  return { d, field, press, type, apply };
}
/** The cells of column `c` (rows 1 to `to`, as numbered on the sheet) that have a rule. */
const ruled = (r: Rig, c: number, to: number) => Array.from({ length: to }, (_, i) => i + 1).filter((n) => r.wb.sheet.validationAt(n - 1, c));

describe('Data Validation on part of a rule\'s cells', () => {
  it('Clear All takes the rule off the selected cells only, in one step to undo', () => {
    const r = book([['B2:B20', LIST]]);
    open(r, 'B5').press('Clear All');
    expect(ruled(r, 1, 20)).toEqual([2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    r.wb.undo();
    expect(ruled(r, 1, 20)).toHaveLength(19);
  }, 30_000);

  it('Clear All takes the cells typed in Applies to when it was changed', () => {
    const r = book([['B2:B6', LIST]]);
    const w = open(r, 'B5');
    w.type('Applies to', 'B2:B3');
    w.press('Clear All');
    expect(ruled(r, 1, 6)).toEqual([4, 5, 6]);
  }, 30_000);

  it('Apply reaches every selected cell when the selection goes past the rule', () => {
    const r = book([['A1:A5', LIST], ['A6:A20', { kind: 'whole', op: 'greaterThan', value1: '0' }]]);
    const w = open(r, 'A1:A20');
    expect(w.field('Applies to').value).toBe('A1:A5, A6:A20');
    w.type('Source', 'Cu, Zn');
    w.apply();
    expect(Array.from({ length: 20 }, (_, i) => r.wb.sheet.validationAt(i, 0)?.value1)).toEqual(Array(20).fill('Cu, Zn'));
  }, 30_000);

  it('Apply and Clear All take every block of a Ctrl+click selection', () => {
    const r = book([]);
    const w = open(r, 'D2:D5', 'B2:B5');
    w.type('Allow', 'list');
    w.type('Source', 'Pd, Ni');
    w.apply();
    expect([ruled(r, 1, 6), ruled(r, 3, 6)]).toEqual([[2, 3, 4, 5], [2, 3, 4, 5]]);
    open(r, 'D3', 'B3').press('Clear All');
    expect([ruled(r, 1, 6), ruled(r, 3, 6)]).toEqual([[2, 4, 5], [2, 4, 5]]);
  }, 30_000);

  it('says some selected cells have another rule when it is in another block', () => {
    const r = book([['B2:B5', LIST]]);
    expect(open(r, 'D2:D5', 'B2:B5').d.textContent).toContain('already have a different rule');
  }, 30_000);
});

describe('the cell a validation formula is written for', () => {
  it('is named in the help: the first of Applies to, not the cell selected, and it follows the box', () => {
    const r = book([['B2:B20', { kind: 'custom', value1: '=ISNUMBER(B2)' }]]);
    const w = open(r, 'B10');
    expect(w.field('Formula').placeholder).toBe('=ISNUMBER(B2)');
    w.type('Applies to', 'C4:C9');
    expect(w.field('Formula').placeholder).toBe('=ISNUMBER(C4)');
  }, 30_000);
});
