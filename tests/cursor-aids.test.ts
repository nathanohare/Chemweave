import { describe, expect, it } from 'vitest';
import { angleText, hintLines, lengthText, modifierHints, parseCursorAids, readoutText, type HintState } from '../src/editor/cursor-aids';
import { parseSettings } from '../src/settings';

const base: HintState = { tool: 'bond', drag: 'draw', fixedAngles: true, fixedLength: true, snapping: false, asksChain: true };
const none = { shift: false, alt: false, ctrl: false };

describe('angle and length beside the pointer', () => {
  it('reads angles counter-clockwise from pointing right, as a protractor does (the page runs down)', () => {
    expect(angleText({ x: 0, y: 0 }, { x: 10, y: 0 })).toBe('0°');
    expect(angleText({ x: 0, y: 0 }, { x: 0, y: -10 })).toBe('90°');
    expect(angleText({ x: 0, y: 0 }, { x: -10, y: 0 })).toBe('180°');
    expect(angleText({ x: 0, y: 0 }, { x: 0, y: 10 })).toBe('270°');
    expect(angleText({ x: 0, y: 0 }, { x: 10, y: -5.7735 })).toBe('30°');
  });
  it('writes lengths in pixels, millimeters or decimal inches, as picked', () => {
    expect(lengthText(72, 'in')).toBe('1.00 in');
    expect(lengthText(72, 'mm')).toBe('25.4 mm');
    expect(lengthText(72, 'px')).toBe('96 px');
    expect(parseCursorAids({ units: 'cm' }).units).toBe('mm');
    expect(parseCursorAids({ units: 'px' }).units).toBe('px');
    expect(readoutText({ x: 0, y: 0 }, { x: 36, y: 0 }, { angle: true, length: true, units: 'in' })).toBe('0°  0.50 in');
    expect(readoutText({ x: 0, y: 0 }, { x: 36, y: 0 }, { angle: false, length: false, units: 'in' })).toBe('');
  });
  it('keeps only sensible saved settings, angle and hints on and length off to start', () => {
    expect(parseCursorAids(undefined)).toMatchObject({ angle: true, length: false, hints: true });
    expect(parseCursorAids({ angle: false, length: true, look: 'odd' })).toMatchObject({ angle: false, length: true, look: 'plain' });
    expect(parseSettings('{}').cursorAids.hints).toBe(true);
  });
});

describe('modifier hints', () => {
  it('a bond: Alt for any angle and length, while the fixed settings are on', () => {
    expect(modifierHints(base, none)).toEqual([{ key: 'Alt', text: 'any angle and length', on: false }]);
    expect(modifierHints({ ...base, fixedLength: false }, { ...none, alt: true })).toEqual([{ key: 'Alt', text: 'any angle', on: true }]);
  });
  it('a bond with Fixed Angles off: Shift snaps to the angle steps', () => {
    expect(modifierHints({ ...base, fixedLength: false, fixedAngles: false }, { ...none, shift: true }))
      .toEqual([{ key: 'Shift', text: 'snap to the angle steps', on: true }]);
    expect(modifierHints({ ...base, fixedAngles: false }, none).map((h) => h.key)).toEqual(['Shift', 'Alt']);
    // not while Alt draws at any angle, nor for a variable attachment, which is never snapped
    expect(modifierHints({ ...base, fixedAngles: false }, { ...none, shift: true, alt: true }).map((h) => h.key)).toEqual(['Alt']);
    expect(modifierHints({ ...base, fixedAngles: false, fixedLength: false, variable: true }, none)).toEqual([]);
  });
  it('an arrow: Alt, and Ctrl for a freehand path with a curved arrow; Shift on an arrow to branch', () => {
    expect(modifierHints({ ...base, tool: 'arrow', curved: true }, none).map((h) => h.key)).toEqual(['Alt', 'Ctrl']);
    expect(modifierHints({ ...base, tool: 'arrow', drag: 'none', over: 'arrow' }, none)[0]).toMatchObject({ key: 'Shift', text: 'drag to branch from this arrow' });
  });
  it('panning with the middle or right button: no hints, whatever the tool', () => {
    expect(modifierHints({ ...base, tool: 'select', drag: 'pan' }, none)).toEqual([]);
    expect(modifierHints({ ...base, tool: 'select', drag: 'pan' }, { shift: true, alt: true, ctrl: true })).toEqual([]);
    expect(modifierHints({ ...base, drag: 'pan' }, none)).toEqual([]);
  });
  it('Select tool: Shift says it adds to the selection only when something is selected', () => {
    const sel: HintState = { ...base, tool: 'select', drag: 'none' };
    expect(modifierHints(sel, none).map((h) => h.key)).toEqual(['Ctrl']);
    expect(modifierHints({ ...sel, drag: 'marquee' }, { ...none, shift: true })).toEqual([]);
    expect(modifierHints({ ...sel, selected: true }, none).map((h) => h.key)).toEqual(['Shift', 'Ctrl']);
    expect(modifierHints({ ...sel, drag: 'marquee', selected: true }, none)[0]).toMatchObject({ key: 'Shift', text: 'add to the selection' });
  });
  it('moving, turning and resizing', () => {
    expect(modifierHints({ ...base, drag: 'move', snapping: true }, { ...none, shift: true }).map((h) => [h.key, h.on])).toEqual([['Shift', true], ['Alt', false]]);
    expect(modifierHints({ ...base, drag: 'rotate' }, none)[0].text).toBe('15° steps');
    expect(modifierHints({ ...base, drag: 'handle', handle: { kind: 'shape', which: 'se' } }, none).map((h) => h.key)).toEqual(['Shift', 'Ctrl']);
    expect(modifierHints({ ...base, drag: 'handle', handle: { kind: 'shape', which: 'p2', line: true } }, none)[0].text).toBe('any angle');
  });
  it('shapes and rings', () => {
    expect(modifierHints({ ...base, tool: 'shape', shape: 'oval' }, none)[0].text).toBe('circle');
    expect(modifierHints({ ...base, tool: 'shape', shape: 'line' }, none)[0].text).toBe('any angle');
    expect(modifierHints({ ...base, tool: 'ring', aromatic: true, over: 'atom' }, none).map((h) => h.key)).toEqual(['Alt', 'Shift', 'Ctrl']);
  });
  it('names keys as a Mac keyboard does', () => {
    const h = modifierHints({ ...base, tool: 'arrow', curved: true }, none);
    expect(hintLines(h, false).map((l) => l.text)).toEqual(['Alt: any angle', 'Ctrl: drag a path freehand']);
    expect(hintLines(h, true).map((l) => l.text)).toEqual(['⌥ any angle', '⌘ drag a path freehand']);
  });
});

