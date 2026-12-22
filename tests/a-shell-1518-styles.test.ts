// @vitest-environment jsdom
//
// Drawing Style (coordinators #1525): "Use this style for new canvases" keeps the numbers as they were
// changed, and the Results text's default size follows the arrow text and captions.
// (Plumbing tests: the numbers are only told apart, not chemistry.)

import { describe, expect, it } from 'vitest';
import { STYLE_PRESETS, chooseStyle, isNewTabStyle, parseModeStyles, parseOwnStyles, sameLook, styleNamed, type StyleDefaults } from '../src/drawing-styles';
import { editDrawingStyle } from '../src/ui/style-dialog';
import { schemePrefs } from '../src/chem/scheme-layout';
import type { DocStyle } from '../src/style';

(HTMLDialogElement.prototype as unknown as { showModal: () => void }).showModal = function (this: HTMLDialogElement) { this.open = true; };
(HTMLDialogElement.prototype as unknown as { close: () => void }).close = function (this: HTMLDialogElement) { this.open = false; };
globalThis.requestAnimationFrame ??= ((f: FrameRequestCallback) => setTimeout(() => f(0), 0)) as never;

const ACS = STYLE_PRESETS[0].style;
const none: StyleDefaults = { own: [], modeStyles: {} };
/** The style a new canvas starts in, with the settings written and read back. */
const newCanvas = (d: StyleDefaults): DocStyle | undefined => {
  const kept = JSON.parse(JSON.stringify(d)) as StyleDefaults;
  const name = parseModeStyles(kept.modeStyles).drawing;
  return name ? styleNamed(name, parseOwnStyles(kept.own)) : undefined;
};
const choose = (now: StyleDefaults, style: DocStyle) => chooseStyle(now, 'drawing', undefined, { style, forNew: true }, false);

const open = (current: DocStyle, own: DocStyle[] = []) => {
  document.body.replaceChildren();
  const got = editDrawingStyle({ current, own, kindPlural: 'canvases', where: 'this canvas', isDefault: false, hasStructures: false });
  const dlg = document.querySelector<HTMLDialogElement>('dialog.style-dialog')!;
  const box = (label: string) => [...dlg.querySelectorAll('.md-row')].find((r) => r.textContent!.trim().startsWith(label))!.querySelector<HTMLInputElement>('input[type=number]')!;
  const type = (label: string, v: string) => { const i = box(label); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
  const apply = () => { dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true })); return got; };
  return { box, type, apply };
};

describe('Drawing Style: the style new canvases start in', () => {
  it('has the numbers changed in the window, and the preset keeps its own', async () => {
    const w = open({ ...ACS });
    w.type('Bond length', '20');
    const got = (await w.apply())!;
    expect(got.style.name).toBe(ACS.name);
    const after = choose({ own: got.own, modeStyles: {} }, got.style);
    expect(newCanvas(after)?.bondLength).toBe(20);
    expect(after.style.name).toBe('ACS Document 1996 (custom)');
    expect(after.modeStyles.drawing).toBe(after.style.name);
    expect(styleNamed(ACS.name, after.own)!.bondLength).toBe(ACS.bondLength);
  });
  it('leaves a saved style of that name as it was saved', () => {
    const mine = { ...ACS, name: 'Group' };
    const after = choose({ own: [mine], modeStyles: { slides: 'Group' } }, { ...mine, lineWidth: 1 });
    expect(newCanvas(after)?.lineWidth).toBe(1);
    expect(after.own.find((s) => s.name === 'Group')).toEqual(mine);
    expect(after.modeStyles.slides).toBe('Group');
  });
  it('keeps one copy of the same edit, and changes that copy when it is edited again', () => {
    const one = choose(none, { ...ACS, bondLength: 20 });
    const again = choose(one, { ...ACS, bondLength: 20 });
    expect(again.own).toHaveLength(1);
    expect(again.modeStyles).toEqual(one.modeStyles);
    const more = choose(again, { ...again.style, bondLength: 22 });
    expect(more.own.map((s) => s.name)).toEqual(['ACS Document 1996 (custom)']);
    expect(newCanvas(more)?.bondLength).toBe(22);
  });
  it('leaves a copy that another kind of tab starts in, or another open tab is in, and one the person named', () => {
    const one = choose(none, { ...ACS, bondLength: 20 });
    const edit = { ...one.style, bondLength: 22 };
    const names = ['ACS Document 1996 (custom)', 'ACS Document 1996 (custom 2)'];
    const slides = choose({ ...one, modeStyles: { ...one.modeStyles, slides: one.style.name } }, edit);
    expect(slides.own.map((s) => [s.name, s.bondLength])).toEqual([[names[0], 20], [names[1], 22]]);
    const open = chooseStyle(one, 'drawing', undefined, { style: edit, forNew: true }, false, [one.style.name]);
    expect(open.own.map((s) => s.name)).toEqual(names);
    const mine = { ...ACS, name: 'Thesis (custom)' };
    expect(choose({ own: [mine], modeStyles: {} }, { ...mine, bondLength: 22 }).own[0]).toEqual(mine);
  });
  it('is kept with a margin width of 0, which the window takes', async () => {
    const w = open({ ...ACS });
    w.type('Margin width', '0');
    const got = (await w.apply())!;
    expect(newCanvas(choose({ own: got.own, modeStyles: {} }, got.style))?.marginWidth).toBe(0);
    expect(parseOwnStyles([{ ...ACS, lineWidth: 0 }, { ...ACS, chainAngle: 0 }])).toEqual([]);
  });
  it('makes no copy of a saved style with a setting of its own that is the same as Settings', async () => {
    const saved: DocStyle = { ...ACS, name: 'Group', scheme: { textAlign: schemePrefs.textAlign, fit: schemePrefs.fit } };
    const got = (await open({ ...saved }, [saved]).apply())!;
    const after = choose({ own: got.own, modeStyles: {} }, got.style);
    expect(after.own).toEqual([saved]);
    expect(after.style).toEqual(saved);
    // (one box changed is an edit)
    const w = open({ ...saved }, [saved]);
    w.type('Line width', '1');
    expect((await w.apply())!.style).toMatchObject({ name: 'Group', lineWidth: 1 });
  });
  it('makes no copy of a preset or saved style chosen as it is, its numbers rounded by the boxes or not', async () => {
    const saved = { ...ACS, name: 'From a file', bondLength: 14.17323, labelSize: 9.96 };
    for (const st of [...STYLE_PRESETS.map((p) => p.style), saved]) {
      const got = (await open({ ...st }, [saved]).apply())!;
      const after = choose({ own: got.own, modeStyles: {} }, got.style);
      expect(after.own, st.name).toHaveLength(1);
      expect(after.modeStyles.drawing).toBe(st.name);
    }
  });
  it('is not said to be the default when only its name is', () => {
    expect(isNewTabStyle({ ...ACS }, ACS.name, [])).toBe(true);
    expect(isNewTabStyle({ ...ACS, bondLength: 20 }, ACS.name, [])).toBe(false);
    expect(isNewTabStyle({ ...ACS }, undefined, [])).toBe(false);
  });
  it('goes back to the usual one when the default is deleted in the window', () => {
    const after = chooseStyle({ own: [], modeStyles: { drawing: 'Group' } }, 'drawing', undefined, { style: { ...ACS }, forNew: false }, false);
    expect(after).toMatchObject({ own: [], modeStyles: {} });
    expect(sameLook(after.style, ACS)).toBe(true);
  });
});

describe('Drawing Style: the Results text’s default size', () => {
  it('follows the text above and below arrows, and the captions when that is blank', () => {
    const w = open({ ...ACS });
    const line = () => Number(w.box('Minimum gap between arrow and Results').placeholder);
    const before = line();
    w.type('Text above and below arrows', '20');
    expect(w.box('Results under arrows').placeholder).toBe('20');
    expect(line()).toBeGreaterThan(before);
    w.type('Text above and below arrows', '');
    w.type('Captions', '16');
    expect(w.box('Results under arrows').placeholder).toBe('16');
  });
});
