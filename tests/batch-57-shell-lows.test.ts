// @vitest-environment jsdom
//
// [C] batch 57: App shell, desktop and settings lows (coordinators #1235). Each test fails before its fix.
import { describe, expect, it } from 'vitest';
import { matchScore } from '../src/ui/command-search';
import { FloatBox } from '../src/ui/float-box';
import { LabCalculatorPane } from '../src/ui/lab-calc-dialog';

describe('Search Commands', () => {
  it('keeps a typed minus sign after a raised digit as a charge', () => {
    // (oxide is O²⁻; a search typed with the minus sign key, O²−, is the same ion, not O²⁺)
    expect(matchScore({ label: 'Insert O²⁻ Ion', place: '', more: '' }, 'O²−')).not.toBeNull();
    expect(matchScore({ label: 'Insert O²⁺ Ion', place: '', more: '' }, 'O²−')).toBeNull();
  });
  it('still reads a minus sign elsewhere as a break between words', () => {
    expect(matchScore({ label: 'Insert Cl⁻ Ion', place: '', more: '' }, 'Cl−')).not.toBeNull();
    expect(matchScore({ label: 'Insert O²⁻ Ion', place: '', more: '' }, 'O2−')).not.toBeNull();
    expect(matchScore({ label: 'Zoom Out', place: '', more: '' }, 'zoom−out')).not.toBeNull();
  });
});

describe('Floating panes (Font, Styles, Lab Calculator and the others)', () => {
  it('end above the status bar, not over it', () => {
    const bar = document.createElement('footer');
    bar.id = 'status';
    document.body.append(bar);
    // (the status bar 24 px high at the foot of the window)
    const top = window.innerHeight - 24;
    bar.getBoundingClientRect = () => ({ top, bottom: window.innerHeight, left: 0, right: window.innerWidth, width: window.innerWidth, height: 24, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    bar.getClientRects = () => [bar.getBoundingClientRect()] as unknown as DOMRectList;
    const box = new FloatBox('Font', () => undefined);
    document.body.append(box.el);
    box.show();
    // (shown 120 px down, as a pane is with no place of its own yet)
    expect(parseFloat(box.el.style.maxHeight)).toBeLessThanOrEqual(top - 120);
  });

  it('the Lab Calculator, opened from the Canvas ribbon, also ends above the status bar', () => {
    document.body.innerHTML = '';
    const bar = document.createElement('footer');
    bar.id = 'status';
    const top = window.innerHeight - 24;
    bar.getBoundingClientRect = () => ({ top, bottom: window.innerHeight, left: 0, right: window.innerWidth, width: window.innerWidth, height: 24, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    bar.getClientRects = () => [bar.getBoundingClientRect()] as unknown as DOMRectList;
    const ribbon = document.createElement('div');
    ribbon.id = 'canvas-ribbon';
    const button = document.createElement('button');
    ribbon.append(button);
    document.body.append(ribbon, bar);
    const rect = (t: number, b: number) => (() => ({ top: t, bottom: b, left: 0, right: 600, width: 600, height: b - t, x: 0, y: t, toJSON: () => ({}) }) as DOMRect);
    ribbon.getBoundingClientRect = rect(0, 100);
    button.getBoundingClientRect = rect(60, 90);
    const pane = new LabCalculatorPane();
    void pane.show({}, button);
    const el = document.querySelector<HTMLElement>('.float-box')!;
    expect(parseFloat(el.style.top) + parseFloat(el.style.maxHeight)).toBeLessThanOrEqual(top);
    pane.close();
  });
});
