// @vitest-environment jsdom
//
// SI Projects: Project Settings (NMR Impurities, Styles), Crop, the formatting check in a box of several lines, and TIFF attachments.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { MemoryFolder } from '../src/si/folder';
import { pictureMessage } from '../src/si/ms-reports';
import { SI_STYLES_FILE } from '../src/si/si-styles';
import type { SiProject } from '../src/si/project';
import { askCrop } from '../src/ui/si-crop';
import { siSettingsWindow } from '../src/ui/si-settings';
import { checkSpelling } from '../src/ui/si-spell';

beforeAll(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.CSS = { highlights: new Map() };
  g.Highlight = class extends Set<Range> {};
  const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => {}, set: () => true })) as never;
});
afterEach(() => { document.body.replaceChildren(); });
const tick = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });
const set = (el: HTMLInputElement | HTMLSelectElement, value: string) => { el.value = value; for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true })); };
const button = (text: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent === text).at(-1)!;

/** Project Settings open at a page, for a project with this styles file. */
async function settings(page: string, styles = '') {
  const folder = new MemoryFolder('Example');
  if (styles) await folder.writeText(SI_STYLES_FILE, styles);
  const p = { settings: {}, readOnly: false, folder } as unknown as SiProject;
  siSettingsWindow(p, { save: async (change) => { await change(); }, chooseDrawingStyle: async () => null, dictionaryChanged: () => {} }, page);
  await tick(20);
  return { folder, box: (label: string) => document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!, saved: async () => (JSON.parse(await folder.readText(SI_STYLES_FILE)) as { styles: Record<string, Record<string, unknown>> }).styles };
}

describe('Project Settings ▸ NMR Impurities', () => {
  it('Show turns Apply on for nothing, and Reset to Built-in Table turns it on', async () => {
    await settings('impurities');
    const show = document.querySelector<HTMLSelectElement>('[aria-label="Show the rows of"]')!;
    set(show, show.options[1].value);
    await tick(5);
    expect(button('Apply').disabled).toBe(true);
    const shift = document.querySelector<HTMLInputElement>('.si-imp-shift')!, was = shift.value;
    set(shift, '99');
    await tick(5);
    expect(button('Apply').disabled).toBe(false);
    set(shift, was);
    document.querySelector<HTMLButtonElement>('.si-imp-del')!.click();
    await tick(5);
    expect(button('Apply').disabled).toBe(false);
  });
  it('Reset to Built-in Table can be applied at once', async () => {
    const folder = new MemoryFolder('Example');
    const p = { settings: { impurity_table: [{ on: true, solvent: 'CDCl3', nucleus: '1H', shift: 1.23, what: 'example' }] }, readOnly: false, folder } as unknown as SiProject;
    siSettingsWindow(p, { save: async (change) => { await change(); }, chooseDrawingStyle: async () => null, dictionaryChanged: () => {} }, 'impurities');
    await tick(20);
    expect(button('Apply').disabled).toBe(true);
    button('Reset to Built-in Table').click();
    await tick(5);
    button('Reset').click();
    await tick(20);
    expect(document.querySelectorAll('.si-imp-shift').length).toBeGreaterThan(1);
    expect(button('Apply').disabled).toBe(false);
  });
});

describe('Project Settings ▸ Styles', () => {
  const stored = JSON.stringify({ version: 1, styles: { Normal: { size: 14 }, SICompound: { font: 'Georgia' } } });
  it('an emptied font follows Normal, and is not the word "undefined"', async () => {
    const s = await settings('styles', stored);
    set(s.box('Compound Title font'), '');
    set(s.box('Normal size'), '15');
    expect(s.box('Compound Title font').value).toBe(s.box('Normal font').value);
    button('Save').click();
    await vi.waitFor(async () => expect((await s.saved()).Normal.size).toBe(15));
    expect((await s.saved()).SICompound?.font).toBeUndefined();
  });
  it('an emptied font or number goes on following Normal through later changes', async () => {
    const s = await settings('styles', stored);
    set(s.box('Compound Title font'), '');
    set(s.box('Compound Title line spacing'), '');
    for (const font of ['A', 'Ar', 'Arial']) set(s.box('Normal font'), font);
    set(s.box('Normal line spacing'), '1.5');
    expect([s.box('Compound Title font').value, s.box('Compound Title line spacing').value]).toEqual(['Arial', '1.5']);
    button('Save').click();
    await vi.waitFor(async () => expect((await s.saved()).Normal.font).toBe('Arial'));
    expect((await s.saved()).SICompound).toBeUndefined();
  });
  it('an emptied number keeps what was saved, and one out of range is the nearest that can be', async () => {
    const s = await settings('styles', stored);
    set(s.box('Normal size'), '');
    expect(s.box('Normal size').value).toBe('14');
    set(s.box('Normal space after'), '500');
    expect(s.box('Normal space after').value).toBe('200');
    button('Save').click();
    await vi.waitFor(async () => expect((await s.saved()).Normal.spaceAfter).toBe(200));
    expect((await s.saved()).Normal).toEqual({ size: 14, spaceAfter: 200 });
  });
});

describe('Crop', () => {
  it('takes a percentage typed and not left yet', async () => {
    const got = askCrop('data:,', 100, 100, { l: 0, t: 0, r: 0, b: 0 });
    await tick(5);
    const left = document.querySelector<HTMLInputElement>('.si-crop-sides input')!;
    left.value = '25';
    left.dispatchEvent(new Event('input', { bubbles: true }));
    left.closest('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect((await got)?.l).toBe(0.25);
  });
});

describe('the formatting check in a box of several lines', () => {
  const marked = async (html: string): Promise<string[]> => {
    const box = document.createElement('div');
    box.className = 'si-rich';
    box.innerHTML = html;
    document.body.append(box);
    checkSpelling(box);
    await tick(5);
    return [...(CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.values()].flatMap((h) => [...h].map((r) => r.toString()));
  };
  it('reads the first line whole, with its subscripts', async () => {
    expect(await marked('H<sub>2</sub>SO<sub>4</sub> was added.<div>Then water.</div>')).toEqual([]);
    expect(await marked('Then H2S<b>O4</b> was added.<div>Then water.</div>')).toContain('H2SO4');
  });
  it('takes no longer for a box of thousands of lines than its lines need', async () => {
    const box = document.createElement('div');
    box.innerHTML = `First line${'<div>Then water.</div>'.repeat(3000)}`;
    document.body.append(box);
    // (each line asked for its place a number of times that does not grow with the box)
    const seen = vi.spyOn(box, 'childNodes', 'get');
    checkSpelling(box);
    expect(seen.mock.calls.length).toBeLessThan(10);
  });
  it('keeps two paragraphs apart', async () => {
    // (joined, the 4 of the first and the C of the second hid the formula)
    expect(await marked('<p>Then H2SO4</p><p>Cooled.</p>')).toContain('H2SO4');
  });
});

it('a TIFF picture is not said to print, as compiling leaves it out', () => {
  expect(pictureMessage('scan.tif')).not.toContain('print');
  expect(pictureMessage('scan.png')).toContain('print');
  expect(readFileSync('src/ui/si-attachment.ts', 'utf8')).not.toContain('TIFF pictures print');
});
vi.setConfig({ testTimeout: 30000 });
