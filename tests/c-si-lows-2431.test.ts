// @vitest-environment jsdom
//
// Small things in the SI Project: settings, Crop, the formatting check, an attachment, and saves that
// fail or come one on another. The texts and numbers are made up, as the screens only keep what is
// typed; the project is the hand-written fixture. No chemistry values are checked.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { newDocument, type DocText } from '../src/document/document';
import type { Contents } from '../src/model';
import { MemoryFolder } from '../src/si/folder';
import { compileSi } from '../src/si/compile-doc';
import { parseMarkup, writeMarkup } from '../src/si/markup';
import { SiProject, valuesOf, type Json } from '../src/si/project';
import * as schemeEdit from '../src/si/scheme-edit';
import { SI_STYLES_FILE } from '../src/si/si-styles';
import { spectrumItems } from '../src/si/spectra';
import { SiAttachmentPage } from '../src/ui/si-attachment';
import { askCrop } from '../src/ui/si-crop';
import { cleanPastedHtml } from '../src/ui/si-paste-html';
import { putHtml } from '../src/ui/si-insert';
import { SiPreview } from '../src/ui/si-preview';
import { SiRichBox } from '../src/ui/si-rich';
import { SiSchemePage } from '../src/ui/si-scheme';
import { siSettingsWindow } from '../src/ui/si-settings';
import { SiSpectraPage } from '../src/ui/si-spectra';
import { listTrash, restoreFromTrash } from '../src/si/trash';
import * as spell from '../src/ui/si-spell';
import { SiTableEditor, type SiTableHost } from '../src/ui/si-table';
import { browserParts, button, failing, inside, set, type Any, type Fn } from './c-si-helpers';
import './doc-mode-harness';
import { decode, makeMode, openProject, show, tabOf, tick } from './review-batch06-helpers';

beforeAll(browserParts);
const realExec = document.execCommand;
beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { document.execCommand = realExec; vi.restoreAllMocks(); });

describe('Project Settings', () => {
  const settings = async (page: string, styles = ''): Promise<void> => {
    const folder = new MemoryFolder('Example');
    if (styles) await folder.writeText(SI_STYLES_FILE, styles);
    siSettingsWindow({ settings: {}, readOnly: false, folder } as unknown as SiProject, { save: async (f) => { await f(); }, chooseDrawingStyle: async () => null, dictionaryChanged: () => {} }, page);
    // (what the page was filled with is noted a frame after it is built: Apply goes by it)
    await vi.waitFor(() => expect(document.querySelector(page === 'styles' ? '[aria-label="Normal line spacing"]' : '[data-field="tolH"] input')).toBeTruthy(), { timeout: 4000 });
    await tick(50);
  };
  it('Reset to Built-in Table changes nothing where the table is the built-in one', async () => {
    vi.spyOn(globalThis as unknown as { requestAnimationFrame: (f: () => void) => number }, 'requestAnimationFrame').mockImplementation((f) => { setTimeout(f); return 1; });
    await settings('impurities');
    // (the window notes what the page held a frame after it is shown)
    await vi.waitFor(() => { expect(document.querySelector('[data-field="tolH"] input')).not.toBeNull(); });
    for (let k = 0; k < 3; k++) await new Promise<void>((done) => { requestAnimationFrame(() => done()); });
    // (Apply can turn on here: it is off as nothing changed)
    const label = document.querySelector<HTMLInputElement>('[data-field="tolH"] input')!, was = label.value;
    set(label, '0.5');
    await vi.waitFor(() => { expect(button('Apply').disabled).toBe(false); });
    button('Reset to Built-in Table').click();
    await tick(5);
    button('Reset').click();
    await vi.waitFor(() => { expect(label.value).not.toBe('0.5'); });
    // (written as the page wrote it, so nothing differs from what is saved)
    expect(label.value).toBe(was);
    await vi.waitFor(() => { expect(button('Apply').disabled).toBe(true); });
  });
  it('a style keeps its own value while Normal passes through the same one', async () => {
    await settings('styles', JSON.stringify({ version: 1, styles: { SICompound: { line: 1.5 } } }));
    const at = (label: string): HTMLInputElement => document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
    for (const v of ['1.4', '1.5', '1.6']) set(at('Normal line spacing'), v);
    expect(at('Compound Title line spacing').value).toBe('1.5');
  });
});

it('Crop keeps a percentage just typed when a handle is dragged next', async () => {
  const got = askCrop('data:,', 100, 100, { l: 0, t: 0, r: 0, b: 0 });
  await tick(5);
  const left = document.querySelector<HTMLInputElement>('.si-crop-sides input')!, canvas = document.querySelector('canvas')!;
  left.value = '25';
  left.dispatchEvent(new Event('input', { bubbles: true }));
  const pointer = (type: string): void => { canvas.dispatchEvent(new MouseEvent(type, { clientX: 60, clientY: 50 })); };
  pointer('pointerdown');
  // (the box is left only after the press)
  left.dispatchEvent(new Event('change', { bubbles: true }));
  pointer('pointermove');
  pointer('pointerup');
  left.closest('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  expect((await got)?.l).toBe(0.25);
});

describe('formulas formatted in a text box', () => {
  /** insertHTML as Chromium does it: the spaces beside what is put in become non-breaking ones. */
  const chromium = (): void => {
    document.execCommand = ((cmd: string, _ui?: boolean, value = '') => {
      const r = getSelection()!.getRangeAt(0);
      r.deleteContents();
      if (cmd === 'insertText') { r.insertNode(document.createTextNode(value)); return true; }
      if (cmd !== 'insertHTML') return true;
      const t = document.createElement('template');
      t.innerHTML = value;
      const first = t.content.firstChild!, last = t.content.lastChild!;
      if (first instanceof Text) first.data = first.data.replace(/^ /, '\u00a0');
      if (last instanceof Text) last.data = last.data.replace(/ $/, '\u00a0');
      r.insertNode(t.content);
      const next = last.nextSibling, before = first.previousSibling;
      if (next instanceof Text) next.data = next.data.replace(/^ /, '\u00a0');
      if (before instanceof Text) before.data = before.data.replace(/ $/, '\u00a0');
      return true;
    }) as never;
  };
  const box = (html: string): HTMLElement => {
    const b = document.createElement('div');
    b.className = 'si-rich';
    b.contentEditable = 'true';
    b.innerHTML = html;
    document.body.append(b);
    return b;
  };
  it('keep the plain spaces round them, and a non-breaking one that was typed', () => {
    chromium();
    const b = box('Then CH2Cl2 was added at\u00a0H2O here.');
    const at = b.firstChild as Text, sel = getSelection()!;
    sel.removeAllRanges();
    const r = document.createRange();
    r.setStart(at, 12);
    r.collapse(true);
    sel.addRange(r);
    // (no source needed: how dichloromethane and water are written)
    spell.formatTyped(b);
    expect(b.innerHTML).toContain('<sub>2</sub>');
    expect(b.textContent).toBe('Then CH2Cl2 was added at\u00a0H2O here.');
    // (as Formula Style does it on a selection)
    const mode = makeMode(), c = box('The CH2Cl2 used');
    // (the formula alone, and with the space before or after it)
    for (const [from, to] of [[4, 10], [3, 10], [4, 11]]) {
      c.textContent = 'The CH2Cl2 used';
      const s = document.createRange();
      s.setStart(c.firstChild!, from);
      s.setEnd(c.firstChild!, to);
      sel.removeAllRanges();
      sel.addRange(s);
      inside(mode).formulaStyle();
      expect(c.innerHTML).toContain('<sub>2</sub>');
      expect(c.textContent).toBe('The CH2Cl2 used');
    }
  });
});

it('spaces round a formula formatted in a text box stay as they were: a non-breaking one before it, and plain ones after Redo', () => {
  // (Chromium makes a non-breaking space right before what is put in a plain one, and those beside it non-breaking when it redoes it)
  const exec = (before: string, after: string) => ((_: string, __: boolean, value = '') => {
    const r = getSelection()!.getRangeAt(0), t = document.createElement('template');
    r.deleteContents();
    t.innerHTML = value;
    const first = t.content.firstChild!, last = t.content.lastChild!;
    r.insertNode(t.content);
    const prev = first.previousSibling, next = last.nextSibling;
    if (prev instanceof Text) prev.data = prev.data.replace(/[ \u00a0]$/, before);
    if (next instanceof Text) next.data = next.data.replace(/^[ \u00a0]/, after);
    return true;
  }) as never;
  const box = document.createElement('div'), select = (from: number, to: number): void => { const r = document.createRange(); r.setStart(box.firstChild!, from); r.setEnd(box.firstChild!, to); getSelection()!.removeAllRanges(); getSelection()!.addRange(r); };
  box.className = 'si-rich';
  box.contentEditable = 'true';
  document.body.append(box);
  box.textContent = 'at\u00a0H2O here';
  document.execCommand = exec(' ', '\u00a0');
  // (no source needed: how water is written)
  select(3, 6);
  putHtml(box, 'H<sub>2</sub>O');
  expect(box.textContent).toBe('at\u00a0H2O here');
  // (Redo: with the spaces at the edges of the selection put in too)
  box.textContent = 'at H2O here, 5\u00a0mL';
  document.execCommand = exec(' ', ' ');
  select(2, 7);
  spell.changeSelected(box, () => document.execCommand('insertHTML', false, ' H<sub>2</sub>O '));
  const now = box.innerHTML;
  box.innerHTML = 'at H2O here, 5&nbsp;mL';
  box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'historyUndo' }));
  box.innerHTML = now.replace(" H", "&nbsp;H").replace("O ", "O&nbsp;").replace('5&nbsp;', '5 ');
  box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'historyRedo' }));
  expect(box.textContent).toBe('at H2O here, 5\u00a0mL');
});

it('a formatted paste held while the page is drawn again keeps the plain spaces of the box that is there then', async () => {
  const mode = makeMode(), page = inside(mode).page as unknown as HTMLElement, made = (): HTMLElement => { const b = document.createElement('div'); b.className = 'si-rich'; b.contentEditable = 'true'; b.tabIndex = 0; b.textContent = 'At first'; Object.defineProperty(b, 'isContentEditable', { value: true }); page.replaceChildren(b); return b; };
  document.body.append(inside(mode).pane as unknown as HTMLElement);
  const caret = (b: HTMLElement): void => { const r = document.createRange(); r.setStart(b.firstChild!, 0); getSelection()!.removeAllRanges(); getSelection()!.addRange(r); };
  const old = made();
  old.focus();
  caret(old);
  const hold = inside(mode).holdPlace() as (isDrawn: boolean) => Promise<void>;
  const e = new InputEvent('beforeinput', { inputType: 'insertFromPaste', cancelable: true, bubbles: true });
  Object.defineProperty(e, 'dataTransfer', { value: { getData: (t: string) => (t === 'text/html' ? '<b>x</b>' : 'x') } });
  old.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(true);
  const b = made();
  b.textContent = ' at last';
  document.execCommand = ((_: string, __: boolean, html = '') => { b.innerHTML = `${html}&nbsp;at last`; return true; }) as never;
  await hold(true);
  expect(b.textContent).toBe('x at last');
});

it('a structure whose second file cannot be moved out of the Trash stays there whole', async () => {
  const { p, f } = await openProject(), scheme = p.schemes[0], id = String((await schemeEdit.addBox(p, scheme, schemeEdit.START)).id);
  await schemeEdit.setBoxStructure(p, scheme, id, 'its own\n');
  const box = (scheme.data.editor as Json as { starting: Json[] }).starting.at(-1)!;
  await p.folder.writeText(`${scheme.folder}/editor/${id}.svg`, '<svg/>');
  box.picture = `editor/${id}.svg`;
  await p.saveScheme(scheme);
  await schemeEdit.removeBox(p, scheme, id);
  const trashed = (await listTrash(p)).find((e) => e.kind === 'scheme_box')!.id, files = (): string[] => [...f.files.keys()].sort(), had = files();
  const folder = p.folder as unknown as Record<string, Fn>, real = folder.move;
  vi.spyOn(folder, 'move').mockImplementation(async (...a: unknown[]) => { if (String(a[0]).startsWith('trash/') && String(a[0]).endsWith('.mol')) throw new Error('The file is in use.'); return real.apply(folder, a); });
  await expect(restoreFromTrash(p, trashed)).rejects.toThrow('The file is in use.');
  expect(files()).toEqual(had);
  // (an X-ray section whose compound is gone, that cannot be written as one of its own)
  vi.restoreAllMocks();
  const x = await p.addSection('xray', 'Crystal');
  Object.assign(x.data, { anchored: true, compound: p.compounds[0].id });
  await p.saveSection(x);
  await p.deleteSection(x.id);
  const entry = (await listTrash(p)).find((e) => e.kind === 'section')!, info = [...f.files.keys()].find((k) => k.startsWith(`trash/${entry.id}/`) && k.endsWith('entry.json'))!;
  await p.folder.writeText(info, JSON.stringify({ ...(JSON.parse(decode(f, info)) as Json), anchored_to: 'c-00000000' }));
  const before = files(), works = failing(p, 'section.json');
  await expect(restoreFromTrash(p, entry.id)).rejects.toThrow('The disk is full.');
  works();
  expect(files()).toEqual(before);
});

describe('a TIFF', () => {
  // (a TIFF's first bytes, little-endian: TIFF 6.0, section 2)
  const TIFF = new Uint8Array([0x49, 0x49, 42, 0, 8, 0, 0, 0]);
  it('named .png is said to be one on an Attachment page, and a picture that can’t be shown says so', async () => {
    const { p } = await openProject(), urls = URL as unknown as Any;
    urls.createObjectURL = () => 'blob:x';
    urls.revokeObjectURL = () => {};
    const page = async (name: string, bytes: Uint8Array): Promise<HTMLElement> => {
      const s = await p.addSection('file', name);
      await p.attachSectionFile(s, name, bytes);
      const x = new SiAttachmentPage({ project: p, section: s, flash: () => {}, pickFiles: async () => [], pdfPages: async () => null, redraw: () => {} });
      await tick(30);
      return x.el;
    };
    expect((await page('scan.png', TIFF)).textContent).toContain('TIFF pictures can’t be shown');
    const bad = await page('bad.png', new Uint8Array([1, 2, 3, 4]));
    bad.querySelector('img')!.dispatchEvent(new Event('error'));
    expect(bad.querySelector('img')).toBeNull();
    expect(bad.textContent).toMatch(/bad\S*\.png could not be shown/);
  });
  it('left out as an HRMS report is said to be one', async () => {
    const { p } = await openProject(), c = p.compounds[0];
    if (!(c.data.fields as Json[]).some((x) => x.key === 'hrms')) await p.addField(c, { key: 'hrms' });
    await p.folder.writeBytes(`${c.folder}/hrms/scan.tif`, TIFF);
    await p.setValue(c, 'hrms', { ...(valuesOf(c).hrms as Json | undefined), reports: [{ file: 'scan.tif' }], print_reports: true });
    const { notes } = await compileSi(p, { contentsOf: () => null, sizeOf: () => null, facts: async (m) => m.map(() => null) });
    expect(notes.filter((n) => n.includes('scan.tif')).join()).toContain('TIFF pictures are not placed in the document yet');
  });
});

it('typing over an NMR report that another program deleted leaves the edited one beside it', async () => {
  const { p } = await openProject(), c = p.compounds[0], mode = makeMode();
  show(mode, tabOf(p));
  await tick(20);
  await p.setValue(c, 'nmr', [{ nucleus: '1H', text: 'one' }, { nucleus: '1H', text: 'two' }]);
  inside(mode).nmrEditor(document.createElement('div'), c);
  const first = (inside(mode).boxes as unknown as SiRichBox[]).at(-2)!;
  await p.setValue(c, 'nmr', [{ nucleus: '1H', text: 'two, edited' }]);
  first.el.textContent = 'one, typed';
  first.commit();
  await tick(40);
  expect((valuesOf(c).nmr as Json[]).map((r) => r.text)).toEqual(['two, edited', 'one, typed']);
  // (one with an id in the place of one without is another report)
  await p.setValue(c, 'nmr', [{ nucleus: '1H', text: 'three' }]);
  inside(mode).nmrEditor(document.createElement('div'), c);
  const third = (inside(mode).boxes as unknown as SiRichBox[]).at(-1)!;
  await p.setValue(c, 'nmr', [{ id: 'n-1', nucleus: '1H', text: 'theirs' }]);
  third.el.textContent = 'three, typed';
  third.commit();
  await tick(40);
  expect((valuesOf(c).nmr as Json[]).map((r) => r.text)).toEqual(['theirs', 'three, typed']);
  // (the same report, given an id by another program while it was typed in)
  await p.setValue(c, 'nmr', [{ nucleus: '1H', text: 'four' }]);
  inside(mode).nmrEditor(document.createElement('div'), c);
  const fourth = (inside(mode).boxes as unknown as SiRichBox[]).at(-1)!;
  await p.setValue(c, 'nmr', [{ id: 'n-2', nucleus: '13C', text: 'put in' }, { id: 'n-3', nucleus: '1H', text: 'four' }]);
  fourth.el.textContent = 'four, typed';
  fourth.commit();
  await tick(40);
  expect((valuesOf(c).nmr as Json[]).map((r) => `${String(r.id)} ${String(r.text)}`)).toEqual(['n-2 put in', 'n-3 four, typed']);
  // (and given a label and its parts in another order with it, as the live link writes one)
  await p.setValue(c, 'nmr', [{ nucleus: '1H', text: 'five' }]);
  inside(mode).nmrEditor(document.createElement('div'), c);
  const fifth = (inside(mode).boxes as unknown as SiRichBox[]).at(-1)!;
  await p.setValue(c, 'nmr', [{ id: 'n-4', nucleus: '13C', text: 'put in' }, { id: 'n-5', label: 'major', text: 'five', nucleus: '1H' }]);
  fifth.el.textContent = 'five, typed';
  fifth.commit();
  await tick(40);
  expect((valuesOf(c).nmr as Json[]).map((r) => `${String(r.id)} ${String(r.text)}`)).toEqual(['n-4 put in', 'n-5 five, typed']);
  // (taken out by another program: the report of another line with the same text is not it, nor is one of two put in)
  const typed = async (shown: Json[], then: Json[]): Promise<string[]> => {
    await p.setValue(c, 'nmr', shown);
    inside(mode).nmrEditor(document.createElement('div'), c);
    const box = (inside(mode).boxes as unknown as SiRichBox[]).at(-shown.length)!;
    await p.setValue(c, 'nmr', then);
    box.el.textContent = 'typed';
    box.commit();
    await tick(40);
    return (valuesOf(c).nmr as Json[]).map((r) => `${String(r.id ?? '')} ${String(r.text)}`);
  };
  const minor: Json = { id: 'n-6', label: 'minor', nucleus: '1H', text: 'six' };
  expect(await typed([{ nucleus: '1H', text: 'six' }, minor], [minor])).toEqual(['n-6 six', ' typed']);
  expect(await typed([{ nucleus: '1H', text: 'six' }], [{ id: 'n-7', nucleus: '13C', text: 'put in' }, { ...minor, id: 'n-8' }, { ...minor, id: 'n-9', label: 'major' }])).toEqual(['n-7 put in', 'n-8 six', 'n-9 six', ' typed']);
});

/** What typing in line `at` of the reports `shown` leaves, once another program made them `then`. */
const typedOver = async (shown: Json[], at: number, then: Json[]): Promise<Json[]> => {
  const { p } = await openProject(), c = p.compounds[0], mode = makeMode();
  show(mode, tabOf(p));
  await tick(20);
  await p.setValue(c, 'nmr', shown);
  inside(mode).nmrEditor(document.createElement('div'), c);
  const box = (inside(mode).boxes as unknown as SiRichBox[]).at(at - shown.length)!;
  await p.setValue(c, 'nmr', then);
  box.el.textContent = 'typed';
  box.commit();
  await tick(40);
  return valuesOf(c).nmr as Json[];
};
it('typing over one of two NMR reports with the same text does not change the other one, which another program labeled', async () => {
  const same: Json = { nucleus: '1H', text: 'one' };
  // (the first was taken out, and the second, in its place now, got a label and an ID with something put in before it)
  const got = await typedOver([same, same], 0, [{ id: 'n-1', nucleus: '13C', text: 'put in' }, { ...same, id: 'n-2', label: 'major' }]);
  expect(got.map((r) => `${String(r.id ?? '')} ${String(r.text)}`)).toEqual(['n-1 put in', 'n-2 one', ' typed']);
  // (nor where both are there, and which is which is not known)
  const both = await typedOver([same, same], 0, [{ id: 'n-1', nucleus: '13C', text: 'put in' }, { ...same, id: 'n-2', label: 'major' }, { ...same, id: 'n-3' }]);
  expect(both.map((r) => `${String(r.id ?? '')} ${String(r.text)}`)).toEqual(['n-1 put in', 'n-2 one', 'n-3 one', ' typed']);
  // (one that an ID or a label tells from the other is typed over)
  for (const first of [{ ...same, id: 'n-2' }, { ...same, label: 'major' }] as Json[]) {
    const told = await typedOver([first, same], 1, [{ id: 'n-1', nucleus: '13C', text: 'put in' }, { ...first, id: 'n-2' }, { ...same, id: 'n-3', label: 'minor' }]);
    expect(told.map((r) => `${String(r.id ?? '')} ${String(r.text)}`)).toEqual(['n-1 put in', 'n-2 one', 'n-3 typed']);
  }
});
it('typing over the first of two NMR reports with the same text, taken out by another program, does not change the second one, labeled there', async () => {
  const same: Json = { nucleus: '1H', text: 'one' };
  const got = await typedOver([same, same], 0, [{ ...same, id: 'n-2', label: 'major' }]);
  expect(got.map((r) => `${String(r.id ?? '')} ${String(r.text)}`)).toEqual(['n-2 one', ' typed']);
});
it('an NMR report typed in after another program took it out keeps its label', async () => {
  const again = await typedOver([{ nucleus: '1H', text: 'one', label: 'major' }], 0, [{ id: 'n-3', nucleus: '13C', text: 'theirs', label: 'major' }]);
  expect(again.at(-1)).toEqual({ nucleus: '1H', text: 'typed', label: 'major' });
  // (unless it was only written anew, with its label)
  const anew = await typedOver([{ nucleus: '1H', text: 'one', label: 'major' }], 0, [{ id: 'n-3', nucleus: '1H', text: 'theirs', label: 'major' }]);
  expect(anew).toEqual([{ id: 'n-3', nucleus: '1H', text: 'theirs', label: 'major' }, { nucleus: '1H', text: 'typed' }]);
});

describe('text pasted or dropped into an SI text', () => {
  const dropped = (html: string): SiRichBox => { const b = new SiRichBox('', { label: (r) => r, changed: () => {} }, true); b.el.innerHTML = `<div>${html}</div>`; return b; };
  it('keeps the words of a link that is another page’s or names nothing', () => {
    for (const ref of ['foo', 'c:', 'cite:', 'cite: , ', 'struct: ']) {
      const html = `See <span data-ref="${ref}">the words</span> here`;
      expect(dropped(html).text, ref).toBe('See the words here');
      expect(cleanPastedHtml(html, true), ref).toBe('See the words here');
    }
    // (nor when the labels of the links are drawn anew after a save, nor with a line break in it)
    const b = dropped('See <span data-ref="foo">the words</span> here');
    b.relabel();
    expect(b.text).toBe('See the words here');
    expect(dropped('<span class="si-mention" data-ref="c:&#10;">the words</span>').text).toBe('the words');
    expect(dropped('<span data-ref="cite:r-1,r-2">1</span>').text).toBe('@cite{r-1,r-2}');
  });
  it('reads a style that takes a look off the same way in both', () => {
    const off = ['font-weight: lighter', 'font-weight: 300', 'font-weight: 500', 'font-weight: normal'].map((s) => `<b>x<span style="${s}">y</span></b>`);
    for (const html of [...off, '<i>x<span style="font-style: normal">y</span></i>', '<u>x<span style="text-decoration: none">y</span></u>']) {
      const pasted = cleanPastedHtml(html, true), looks = (t: string): unknown => parseMarkup(t)[0].runs.map(({ text, ...look }) => [text, Object.keys(look)]);
      expect(looks(dropped(html).text), html).toEqual([['x', [expect.any(String)]], ['y', []]]);
      expect(dropped(pasted).text, html).toBe(dropped(html).text);
    }
    // (on the baseline of the subscript it is in, so lowered with it: https://www.w3.org/TR/CSS2/visudet.html#propdef-vertical-align, "Align the baseline of the box with the baseline of the parent box")
    // (no source needed: how water is written)
    const inSub = 'H<sub><span style="vertical-align: baseline">2</span></sub>O';
    expect([dropped(inSub).text, dropped(cleanPastedHtml(inSub, true)).text]).toEqual(['H_{2}O', 'H_{2}O']);
    // (a page's own style for every subscript, lowered with its position: https://github.com/necolas/normalize.css, "sub")
    const own = 'H<sub style="font-size: 75%; line-height: 0; position: relative; vertical-align: baseline; bottom: -0.25em">2</sub>O';
    expect([dropped(own).text, dropped(cleanPastedHtml(own, true)).text]).toEqual(['H_{2}O', 'H_{2}O']);
  });
  it('is stored with its italics inside a subscript or superscript, not across its brace', () => {
    // (no source needed: how the sulfate ion is written)
    const runs = [{ text: 'SO' }, { text: '4', valign: 'sub' as const }, { text: '2', valign: 'super' as const, italic: true }, { text: '−', valign: 'super' as const }];
    const text = writeMarkup([{ runs }]);
    expect(text).toBe('SO_{4}*^{2}*^{−}');
    expect(writeMarkup(parseMarkup(text))).toBe(text);
    expect(writeMarkup([{ runs: [{ text: 'a', valign: 'sub' }, { text: 'b', valign: 'sub', bold: true }] }])).toBe('_{a}**_{b}**');
  });
});

describe('a scheme’s page', () => {
  const page = async (more: Any = {}) => {
    const o = await openProject(), scheme = o.p.schemes.find((k) => schemeEdit.editorData(k).steps.length)!, said: string[] = [];
    const x = new SiSchemePage({
      project: o.p, scheme, flash: (m: string) => { said.push(m); }, label: (r: string) => r, mentionable: () => [], contentsOf: () => null,
      molfileOf: () => ({ molblock: 'mol\n' }), pictureOf: () => null, drawingSvg: () => null, editStructure: () => {},
      readClipboard: async () => ({}), idOf: () => '1', chosen: () => {}, redraw: () => {}, openCompound: () => {}, step: (l: string, f: () => Promise<unknown>) => tick(5).then(() => o.j.step(l, f)), ...more,
    } as never);
    document.body.append(x.el);
    await x.paint();
    const step = schemeEdit.editorData(scheme).steps[0];
    x.picked = { kind: 'step', id: step.id, which: 'top' };
    return { ...o, x, scheme, step, said };
  };
  it('has the conditions of its steps at every moment it is drawn again', async () => {
    const { x, step } = await page(), conds = (): unknown => (inside(x).conds as unknown as Map<string, unknown>).get(`${step.id}:top`);
    let painted = false;
    const paint = x.paint().then(() => { painted = true; });
    // bounded: until the page is drawn, or 10,000 turns
    for (let i = 0; i < 10_000 && !painted; i++) { expect(conds()).toBeTruthy(); await Promise.resolve(); }
    await paint;
  });
  it('keeps no structure, and no file of it, when the conditions with it can’t be saved', async () => {
    let drawn = (_: Contents): void => {};
    const { x, scheme, p, f, step, said } = await page({ editStructure: (_c: unknown, _t: string, done: (c: Contents) => void) => { drawn = done; } });
    // (but for what Undo keeps)
    const names = (): string[] => [...f.files.keys()].filter((k) => !k.startsWith('build/')).sort(), files = names(), was = step.top;
    const folder = p.folder as unknown as Record<string, Fn>, real = folder.writeText;
    // (the conditions with the structure in them are what can't be written)
    vi.spyOn(folder, 'writeText').mockImplementation((...a: unknown[]) => (String(a[1]).includes('@struct{') ? Promise.reject(new Error('The disk is full.')) : real.apply(folder, a)));
    await x.command('insert-structure');
    drawn({ atoms: [{}] } as never);
    await tick(60);
    expect(said.at(-1)).toMatch(/^The structure could not be added/);
    expect(names()).toEqual(files);
    expect(Object.keys(JSON.parse(decode(f, `${scheme.folder}/scheme.json`)).editor.inline ?? {})).toEqual([]);
    expect(step.top).toBe(was);
    expect(x.el.querySelector('.si-cond-top [data-ref^="struct:"]')).toBeNull();
  });
  it('does not put conditions typed before over another program’s when a structure is refused beside them', async () => {
    let drawn = (_: Contents): void => {};
    const { x, scheme, p, f, step, said } = await page({ editStructure: (_c: unknown, _t: string, done: (c: Contents) => void) => { drawn = done; } });
    const box = (inside(x).conds as unknown as Map<string, SiRichBox>).get(`${step.id}:top`)!, path = `${scheme.folder}/scheme.json`;
    await x.command('insert-structure');
    // (typed and not saved yet; the other program's conditions arrive once the structure is stored, before the conditions with it are saved)
    box.el.textContent = 'typed here';
    const folder = p.folder as unknown as Record<string, Fn>, real = folder.writeText;
    let left = 1;
    folder.writeText = async (...a: unknown[]) => {
      await real.apply(folder, a);
      if (!String(a[0]).endsWith('.mol') || left-- !== 1) return;
      const theirs = JSON.parse(decode(f, path));
      theirs.editor.steps[0].top = 'theirs';
      await real.apply(folder, [path, JSON.stringify(theirs)]);
    };
    drawn({ atoms: [{}] } as never);
    await tick(60);
    expect(said.join()).toContain('Another program changed');
    box.commit();
    await tick(40);
    expect(JSON.parse(decode(f, path)).editor.steps[0].top).toBe('theirs');
  });
  it('never shows a compound whose structure could not be saved', async () => {
    const { p, scheme, f } = await page(), free = await p.addSchemeCompound(scheme, 0, 'Another');
    const id = String((await schemeEdit.addBox(p, scheme, schemeEdit.START)).id);
    await schemeEdit.setBoxStructure(p, scheme, id, 'its own\n');
    const path = `${scheme.folder}/scheme.json`, had = decode(f, path), folder = p.folder as unknown as Record<string, Fn>, wrote = failing(p, 'compound.json');
    const seen: string[] = [], real = folder.writeText;
    folder.writeText = (...a: unknown[]) => { if (String(a[0]) === path) seen.push(String(a[1])); return real.apply(folder, a); };
    await expect(schemeEdit.linkCompound(p, scheme, id, free.id)).rejects.toThrow('The disk is full.');
    folder.writeText = real;
    wrote();
    expect(seen).toEqual([]);
    expect(decode(f, path)).toBe(had);
    expect(p.hasStructure(free)).toBe(false);
    await schemeEdit.linkCompound(p, scheme, id, free.id);
    expect(p.hasStructure(free)).toBe(true);
  });
  it('does not write over a compound file that is only partly there when it refuses the structure', async () => {
    const { p, scheme, f } = await page(), free = await p.addSchemeCompound(scheme, 0, 'Another');
    const id = String((await schemeEdit.addBox(p, scheme, schemeEdit.START)).id);
    await schemeEdit.setBoxStructure(p, scheme, id, 'its own\n');
    const path = `${free.folder}/compound.json`, part = decode(f, path).slice(0, 20);
    await p.folder.writeText(path, part);
    await expect(schemeEdit.linkCompound(p, scheme, id, free.id)).rejects.toThrow('partly synced');
    expect(decode(f, path)).toBe(part);
    expect(p.hasStructure(free)).toBe(false);
  });
  it('and the project’s layout keep another program’s change beside one that could not be saved', async () => {
    const { p, scheme, f } = await page();
    await schemeEdit.setProjectLayout(p, { cond_size_pt: 11 });
    const theirs = JSON.parse(decode(f, 'project.json'));
    theirs.schemes.id_size_pt = 15;
    await p.folder.writeText('project.json', JSON.stringify(theirs));
    let works = failing(p, 'project.json');
    await expect(schemeEdit.setProjectLayout(p, { cond_size_pt: 13 })).rejects.toThrow('The disk is full.');
    works();
    expect(p.settings.schemes).toMatchObject({ cond_size_pt: 11, id_size_pt: 15 });
    // (a box put in before the two that could not change places)
    const start = schemeEdit.editorData(scheme).starting, a = String((await schemeEdit.addBox(p, scheme, schemeEdit.START)).id), b = String((await schemeEdit.addBox(p, scheme, schemeEdit.START)).id);
    const path = `${scheme.folder}/scheme.json`, other = JSON.parse(decode(f, path));
    other.editor.starting.unshift({ id: 'b-other' });
    await p.folder.writeText(path, JSON.stringify(other));
    works = failing(p, 'scheme.json');
    await expect(schemeEdit.moveBox(p, scheme, b, -1)).rejects.toThrow('The disk is full.');
    works();
    expect(start[0].id).toBe('b-other');
    expect(start.slice(-2).map((x) => x.id)).toEqual([a, b]);
  });
  it('is as it was after a box, a step, a move or an alignment that could not be saved', async () => {
    const { p, scheme, step, f } = await page();
    await schemeEdit.addBox(p, scheme, schemeEdit.START);
    await schemeEdit.addStep(p, scheme);
    const d = schemeEdit.editorData(scheme), empty = String(d.starting.at(-1)!.id), sid = await schemeEdit.insertInlineStructure(p, scheme, step.id, 'top', 'first\n', (id) => `${step.top}@struct{${id}}`);
    // (a box with a picture of its own, and a compound that no box shows)
    const own = d.starting.at(-1)!, free = await p.addSchemeCompound(scheme, 0, 'Another');
    await p.folder.writeText(`${scheme.folder}/editor/x.svg`, '<svg/>');
    own.picture = 'editor/x.svg';
    own.label = 'S9';
    // (another such compound, a box with a structure of its own, and one in the Trash)
    await p.addSchemeCompound(scheme, 0, 'One more');
    const drawnBox = String((await schemeEdit.addBox(p, scheme, schemeEdit.START)).id), gone = String((await schemeEdit.addBox(p, scheme, schemeEdit.START)).id);
    await schemeEdit.setBoxStructure(p, scheme, drawnBox, 'its own\n');
    await schemeEdit.setBoxStructure(p, scheme, gone, 'deleted\n');
    await schemeEdit.removeBox(p, scheme, gone);
    const trashed = (await listTrash(p)).find((e) => e.kind === 'scheme_box')!.id;
    await p.saveScheme(scheme);
    const files = (): string => JSON.stringify([...f.files.keys()].filter((k) => !k.startsWith('build/')).sort()), mol = (): string => decode(f, `${scheme.folder}/editor/${sid}.mol`);
    const now = (): unknown => structuredClone([scheme.data, scheme.children.map((c) => c.id)]), was = now(), had = files(), drawn = mol(), settings = JSON.stringify(p.settings);
    const works = failing(p, 'scheme.json');
    for (const f of [
      () => schemeEdit.addBox(p, scheme, schemeEdit.START), () => schemeEdit.addStep(p, scheme), () => schemeEdit.moveBox(p, scheme, String(d.starting[0].id), 1),
      () => schemeEdit.moveStep(p, scheme, step.id, 1), () => schemeEdit.setConditionsAlign(p, scheme, step.id, 'top', 'right'),
      () => schemeEdit.setBoxStructure(p, scheme, empty, 'new\n'), () => schemeEdit.setInlineStructure(p, scheme, sid, 'new\n'), () => schemeEdit.linkCompound(p, scheme, empty, free.id),
      () => schemeEdit.linkCompound(p, scheme, drawnBox, free.id), () => schemeEdit.markAsCompound(p, scheme, drawnBox), () => schemeEdit.markAsCompound(p, scheme, empty), () => restoreFromTrash(p, trashed),
      () => schemeEdit.setSchemeLayout(p, scheme, { cond_size_pt: 13 }), () => schemeEdit.renameScheme(p, scheme, 'Another name'),
    ]) {
      await expect(f()).rejects.toThrow('The disk is full.');
      expect(now()).toEqual(was);
      expect(files()).toBe(had);
      expect(mol()).toBe(drawn);
      expect(p.hasStructure(free)).toBe(false);
    }
    works();
    // (the scheme's file is one that another program is still writing: the files are as they were then, too)
    let k = 0;
    for (const f of [() => schemeEdit.setBoxStructure(p, scheme, empty, 'new\n'), () => schemeEdit.setInlineStructure(p, scheme, sid, 'new\n'), () => schemeEdit.markAsCompound(p, scheme, drawnBox), () => restoreFromTrash(p, trashed)]) {
      await p.folder.writeText(`${scheme.folder}/scheme.json`, `{ "part": ${k++}`);
      await expect(f()).rejects.toThrow('was changed by another program');
      expect(files()).toBe(had);
      expect(mol()).toBe(drawn);
    }
    // (a structure that another program wrote over the new one meanwhile stays)
    const folder = p.folder as unknown as Record<string, Fn>, real = folder.writeText;
    vi.spyOn(folder, 'writeText').mockImplementation(async (...a: unknown[]) => {
      if (!String(a[0]).endsWith('scheme.json')) return real.apply(folder, a);
      await real.call(folder, `${scheme.folder}/editor/${sid}.mol`, 'theirs\n');
      throw new Error('The disk is full.');
    });
    await expect(schemeEdit.setInlineStructure(p, scheme, sid, 'new\n')).rejects.toThrow();
    expect(mol()).toBe('theirs\n');
    vi.restoreAllMocks();
    // (another program's change to the settings, taken in by the save that then fails)
    await p.saveSettings();
    const json = JSON.parse(decode(f, 'project.json')) as Json;
    await p.folder.writeText('project.json', JSON.stringify({ ...json, another_program: 1 }));
    failing(p, 'project.json');
    await expect(schemeEdit.setProjectLayout(p, { cond_size_pt: 13 })).rejects.toThrow('The disk is full.');
    expect(p.settings.another_program).toBe(1);
    expect(JSON.stringify(p.settings.schemes)).toBe(JSON.stringify((JSON.parse(settings) as Json).schemes));
  });
});

it('footnotes that could not be saved are not saved with another change to the table', async () => {
  const { p, j, f } = await openProject(), s = p.sections.find((x) => x.name === 'Reaction Optimization')!, ID = 't-1ece4eb2';
  const e = new SiTableEditor({
    project: p, section: s, flash: () => {}, label: () => '', mentionable: () => [], selectionChanged: () => {}, remove: async () => {}, textWidth: () => 468, painter: () => null, stopPainting: () => {}, labelChanged: () => {},
    step: (l: string, f: () => Promise<void>) => j.step(l, f), pickFiles: async () => [],
  } as unknown as SiTableHost, ID, 'Table S1');
  document.body.append(e.el);
  await e.load();
  const had = (await p.readTable(s, ID))!.footnotes, works = failing(p, '.json');
  const notes = inside(e).noteBox as unknown as SiRichBox;
  notes.el.textContent = 'a) New note.';
  notes.commit();
  await tick(30);
  // (a second text that can't be saved either: the first is not taken for the table's)
  notes.el.textContent = 'a) Newer note.';
  notes.commit();
  await tick(30);
  works();
  expect((inside(e).t as unknown as Json).footnotes).toEqual(had);
  // (another program's footnotes, taken in with the next change here, are kept in the table and not put over what was typed)
  const path = [...f.files.keys()].find((k) => k.endsWith(`/tables/${ID}.json`))!, theirs = JSON.parse(decode(f, path)) as Json;
  theirs.footnotes = ['b) Theirs.'];
  await p.folder.writeText(path, JSON.stringify(theirs));
  (inside(e).noteBox as unknown as SiRichBox).commit = () => {};
  await e.setHeaderRows(1);
  expect(JSON.parse(decode(f, path)).footnotes).toEqual(['b) Theirs.']);
  expect(notes.text).toBe('a) Newer note.');
});

it('footnotes typed that could not be saved, twice at once, are not taken for the table’s own', async () => {
  const { p, j, f } = await openProject(), s = p.sections.find((x) => x.name === 'Reaction Optimization')!, ID = 't-1ece4eb2';
  const e = new SiTableEditor({
    project: p, section: s, flash: () => {}, label: () => '', mentionable: () => [], selectionChanged: () => {}, remove: async () => {}, textWidth: () => 468, painter: () => null, stopPainting: () => {}, labelChanged: () => {},
    step: (l: string, g: () => Promise<void>) => j.step(l, g), pickFiles: async () => [],
  } as unknown as SiTableHost, ID, 'Table S1');
  document.body.append(e.el);
  await e.load();
  const works = failing(p, '.json'), notes = inside(e).noteBox as unknown as SiRichBox;
  for (const t of ['a) New note.', 'a) Newer note.']) { notes.el.textContent = t; notes.commit(); }
  // (and two labels)
  const label = inside(e).labelBox as unknown as HTMLInputElement, was = (inside(e).t as unknown as Json).label;
  for (const t of ['First', 'Second']) { label.value = t; label.dispatchEvent(new Event('change')); }
  await tick(40);
  expect((inside(e).t as unknown as Json).label).toBe(was);
  works();
  // (typed back to the first of them, and another program's footnotes come in with the next change)
  notes.el.textContent = 'a) New note.';
  notes.commit = () => {};
  const path = [...f.files.keys()].find((k) => k.endsWith(`/tables/${ID}.json`))!, theirs = JSON.parse(decode(f, path)) as Json;
  theirs.footnotes = ['b) Theirs.'];
  await p.folder.writeText(path, JSON.stringify(theirs));
  await e.setHeaderRows(1);
  expect(notes.text).toBe('a) New note.');
  // (typed after another program changed a cell, and not saved either)
  notes.el.textContent = 'a) Third note.';
  const cell = JSON.parse(decode(f, path)) as { rows: { text: string }[][] } & Json, again = failing(p, '.json');
  cell.rows[1][1].text = 'theirs';
  await p.folder.writeBytes(path, new TextEncoder().encode(JSON.stringify(cell)));
  await (inside(e).saveNotes as Fn)('a) Third note.');
  again();
  await p.folder.writeText(path, JSON.stringify({ ...cell, footnotes: ['b) Theirs again.'] }));
  await e.setHeaderRows(2);
  expect(notes.text).toBe('a) Third note.');
});

it('a second Replace waits for the first, and does not open its fields to typing', async () => {
  const host = document.createElement('div'), said: string[] = [];
  document.body.append(host);
  let write = (): void => {};
  const text = 'one two three', pv = new SiPreview(host, {
    flash: (m: string) => { said.push(m); }, labelOf: () => 'Text', read: async () => text, write: async () => {}, refresh: () => {}, hoverSource: () => {}, pick: () => {},
    writeFormat: () => new Promise<void>((done) => { write = done; }),
  } as never);
  pv.show({ compiled: { doc: { ...newDocument(), runs: [{ text }], paras: [{}] } as DocText, sources: [{ start: 0, end: text.length, src: 's:s-1|content|@text' }], blocks: [], notes: [], custom: [] }, key: 'whole', owner: {}, editable: true } as never);
  const first = inside(pv).replaceEach([{ a: 0, b: 3, with: 'six' }], 'Replace') as Promise<number>;
  await tick(5);
  expect(await inside(pv).replaceEach([{ a: 4, b: 7, with: 'ten' }], 'Replace')).toBe(0);
  expect(said.at(-1)).toMatch(/still updating/);
  expect([...(inside(pv).replaced as unknown as Map<string, number>).values()]).toEqual([Infinity]);
  write();
  expect(await first).toBe(1);
});

it('a second move of a spectrum is not made on a page that a failed first one drew again', async () => {
  const { p } = await openProject(), c = p.compounds.find((k) => spectrumItems(k).length)!;
  const x = new SiSpectraPage({
    project: p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
    pdfPages: async () => [{ src: 'data:image/png;base64,AAAA', w: 792, h: 612 }], contentBox: async () => null, inkMap: async () => null,
    act: (g: () => Promise<unknown>) => tick(5).then(g).catch(() => { x.el.remove(); }), chosen: () => {}, openSection: () => {}, openData: () => {},
  } as never);
  document.body.append(x.el);
  await vi.waitFor(() => expect(x.el.querySelector('[data-key="id_size"]')).toBeTruthy(), { timeout: 3000 });
  expect(x.el.querySelectorAll('.si-spectra-list button').length).toBeGreaterThan(1);
  const save = vi.spyOn(p, 'saveCompound').mockRejectedValue(new Error('The disk is full.'));
  await Promise.all([x.move(1), x.move(1)]);
  expect(save).toHaveBeenCalledTimes(1);
});
it('an NMR report that another program deleted is not taken for one with a label, and keeps its text when its nucleus is chosen', async () => {
  const { p } = await openProject(), c = p.compounds[0], mode = makeMode(), body = document.createElement('div');
  show(mode, tabOf(p));
  await tick(20);
  const said = (): string[] => (valuesOf(c).nmr as Json[]).map((r) => `${String(r.nucleus)} ${String(r.text)}`);
  await p.setValue(c, 'nmr', [{ nucleus: '1H', text: 'one' }, { nucleus: '1H', text: 'one', label: 'major' }]);
  inside(mode).nmrEditor(body, c);
  const box = (inside(mode).boxes as unknown as SiRichBox[]).at(-2)!;
  await p.setValue(c, 'nmr', [{ id: 'n-1', nucleus: '1H', text: 'one', label: 'major' }]);
  box.el.textContent = 'one, typed';
  box.commit();
  await tick(40);
  expect(said()).toEqual(['1H one', '1H one, typed']);
  await p.setValue(c, 'nmr', [{ nucleus: '1H', text: 'two' }]);
  body.replaceChildren(); inside(mode).nmrEditor(body, c);
  await p.setValue(c, 'nmr', [{ id: 'n-2', nucleus: '19F', text: 'theirs' }]);
  const sel = body.querySelector('select')!;
  sel.value = '13C'; sel.dispatchEvent(new Event('change'));
  await tick(40);
  expect(said()).toEqual(['19F theirs', '13C two']);
});
