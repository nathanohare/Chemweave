// @vitest-environment jsdom
//
// The last small things of the SI Project's screens: a style's own value, bold and italics round a
// changed formula, locked boxes, a cleared spectrum number, a picture under the wrong name, and lists
// of files that could not be saved. The texts are made up, as the screens only keep what is typed;
// the project is the hand-written fixture. No chemistry values are checked.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Contents } from '../src/model';
import { MemoryFolder } from '../src/si/folder';
import { compileSi } from '../src/si/compile-doc';
import { fieldDef } from '../src/si/fields';
import { SiProject, valuesOf, type Json } from '../src/si/project';
import * as schemeEdit from '../src/si/scheme-edit';
import { SI_STYLES_FILE } from '../src/si/si-styles';
import { spectrumItems } from '../src/si/spectra';
import { SiAttachmentPage } from '../src/ui/si-attachment';
import { SiRichBox } from '../src/ui/si-rich';
import { SiSchemePage } from '../src/ui/si-scheme';
import { siSettingsWindow } from '../src/ui/si-settings';
import { SiSpectraPage } from '../src/ui/si-spectra';
import * as spell from '../src/ui/si-spell';
import './doc-mode-harness';
import { decode, flashes, makeMode, openProject, show, tabOf, tick } from './review-batch06-helpers';

type Any = Record<string, unknown>;
type Fn = (...a: unknown[]) => unknown;
/** Something's private parts, to run the one under test. */
const inside = (x: unknown): Record<string, Fn> & Any => x as Record<string, Fn> & Any;

beforeAll(() => {
  const g = globalThis as unknown as Any;
  g.CSS = { highlights: new Map(), escape: (x: string) => x };
  g.Highlight = class extends Set<Range> {};
  const proto = HTMLDialogElement.prototype as unknown as Any;
  proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
  proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
  HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => {}, set: () => true })) as never;
  (HTMLCanvasElement.prototype as unknown as Any).setPointerCapture = () => {};
});
const realExec = document.execCommand;
beforeEach(() => { document.body.replaceChildren(); });
afterEach(() => { document.execCommand = realExec; vi.restoreAllMocks(); });

const set = (el: HTMLInputElement, value: string): void => { el.value = value; for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, { bubbles: true })); };
const button = (text: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('button')].filter((b) => b.textContent === text).at(-1)!;
/** Every write of a file whose path ends so fails, until the function given back is called. */
const failing = (p: SiProject, end: string): (() => void) => {
  const folder = p.folder as unknown as Record<string, Fn>, real = folder.writeText;
  const mine = vi.spyOn(folder, 'writeText').mockImplementation(function (this: unknown, ...a: unknown[]) {
    return String(a[0]).endsWith(end) ? Promise.reject(new Error('The disk is full.')) : real.apply(folder, a);
  });
  return () => mine.mockRestore();
};


it('a style’s own value that Normal has too is stored as its own', async () => {
  vi.spyOn(globalThis as unknown as { requestAnimationFrame: (f: () => void) => number }, 'requestAnimationFrame').mockImplementation((f) => { setTimeout(f); return 1; });
  const folder = new MemoryFolder('Example');
  await folder.writeText(SI_STYLES_FILE, JSON.stringify({ version: 1, styles: { SICompound: { line: 1.7 } } }));
  siSettingsWindow({ settings: {}, readOnly: false, folder } as unknown as SiProject, { save: async (f) => { await f(); }, chooseDrawingStyle: async () => null, dictionaryChanged: () => {} }, 'styles');
  // (the page is filled first, and what it was filled with is noted a frame later)
  await vi.waitFor(() => expect(document.querySelector('[aria-label="Normal line spacing"]')).toBeTruthy(), { timeout: 4000 });
  await tick(50);
  set(document.querySelector<HTMLInputElement>('[aria-label="Normal line spacing"]')!, '1.7');
  await vi.waitFor(() => expect(button('Apply').disabled).toBe(false), { timeout: 4000 });
  button('Apply').click();
  await vi.waitFor(() => expect(JSON.parse(decode(folder, SI_STYLES_FILE)).styles.Normal).toBeTruthy());
  const styles = JSON.parse(decode(folder, SI_STYLES_FILE)).styles;
  expect(styles.Normal.line).toBe(1.7);
  expect(styles.SICompound.line).toBe(1.7);
});

describe('formulas in a text box', () => {
  let ran: string[] = [];
  const shown = async (): Promise<ReturnType<typeof makeMode>> => {
    ran = [];
    document.execCommand = ((_: string, _ui?: boolean, value = '') => { ran.push(value); return true; }) as never;
    const { p } = await openProject(), mode = makeMode();
    show(mode, tabOf(p));
    await tick(20);
    return mode;
  };
  const box = (html: string): HTMLElement => {
    const b = new SiRichBox('', { label: (r) => r, changed: () => {} }, true);
    b.el.innerHTML = html;
    document.body.append(b.el);
    return b.el;
  };
  it('are not made bold or italic where a style takes that off, and are where one puts it on', async () => {
    const mode = await shown();
    // (no source needed: how calcium sulfate is written)
    for (const [html, bold, italic] of [
      ['<b>in <span class="x" style="font-weight: normal">CaSO4</span></b>', false, false],
      ['<i>in <span class="x" style="font-style: normal">CaSO4</span></i>', false, false],
      ['<span class="x" style="font-weight: 700; font-style: italic">CaSO4</span>', true, true],
      ['<b>in <i class="x">CaSO4</i></b>', true, true],
    ] as const) {
      const b = box(`<div>${html}</div>`);
      getSelection()!.selectAllChildren(b.querySelector('.x')!);
      ran = [];
      inside(mode).formulaStyle();
      expect(ran, html).toHaveLength(1);
      expect([/<b>/.test(ran[0]), /<i>/.test(ran[0])], html).toEqual([bold, italic]);
    }
  });
  it('are formatted while typing with the look the text has', async () => {
    await shown();
    // (no source needed: how water is written)
    const b = box('<div><b>in <span style="font-weight: normal">H2O here</span></b></div>'), at = b.querySelector('span')!.firstChild!;
    getSelection()!.collapse(at, 4);
    spell.formatTyped(b);
    expect(ran).toHaveLength(1);
    expect(ran[0]).toContain('<sub>2</sub>');
    expect(ran[0]).not.toMatch(/<b>/);
  });
  it('say that one box is changed at a time when the selection covers two', async () => {
    const mode = await shown(), wrap = document.createElement('div'), a = box('CaSO4'), b = box('CaSO4');
    document.body.append(wrap);
    wrap.append(a, b);
    getSelection()!.setBaseAndExtent(a.firstChild!, 0, b.firstChild!, 5);
    flashes.length = 0;
    inside(mode).formulaStyle();
    expect(ran).toEqual([]);
    expect(flashes.at(-1)).toMatch(/^Select text in one box only/);
  });
});

it('a locked box is refused a paste before the clipboard is read', async () => {
  const { p } = await openProject(), mode = makeMode(), m = inside(mode), field = document.createElement('input'), read = vi.fn(async () => 'x');
  show(mode, tabOf(p));
  await tick(20);
  field.readOnly = true;
  document.body.append(field);
  m.plainTyped = () => field;
  m.clipboardText = read;
  for (const paste of [() => m.pasteTextOnly(), () => m.clipboardCommand('paste')]) {
    flashes.length = 0;
    await paste();
    expect(flashes).toEqual(['This box can’t be changed.']);
  }
  expect(read).not.toHaveBeenCalled();
});

describe('the Spectra page', () => {
  const page = async () => {
    const o = await openProject();
    const c = o.p.compounds.find((k) => spectrumItems(k).length)!;
    const x = new SiSpectraPage({
      project: o.p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => [{ src: 'data:image/png;base64,AAAA', w: 792, h: 612 }, { src: 'data:image/png;base64,AAAA', w: 792, h: 612 }], contentBox: async () => null, inkMap: async () => null,
      act: (g: () => Promise<unknown>) => tick(5).then(g).catch(() => {}), chosen: () => {}, openSection: () => {}, openData: () => {},
    } as never);
    document.body.replaceChildren(x.el);
    await vi.waitFor(() => expect(x.el.querySelector('[data-key="id_size"]')).toBeTruthy(), { timeout: 3000 });
    return { ...o, c, x, item: x.current!.item as Json };
  };

  it('sets a cleared number back when another spectrum is chosen', async () => {
    const { x, item } = await page();
    await inside(x).set('id_size', 31);
    await tick(40);
    expect(JSON.stringify(item)).toContain('31');
    // (cleared, and still in the box: a button takes no focus on a Mac)
    x.el.querySelector<HTMLInputElement>('[data-key="id_size"]')!.value = '';
    // (Save leaves a box that is only being typed in)
    x.commit();
    await tick(40);
    expect(JSON.stringify(item)).toContain('31');
    x.el.querySelectorAll<HTMLButtonElement>('.si-spectra-list button')[1].click();
    await tick(40);
    expect(JSON.stringify(item)).not.toContain('31');
  });
});

describe('a picture under another kind’s name', () => {
  // (the first bytes of a PNG: PNG specification, 5.2)
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  it('is told by what is in it on an Attachment page', async () => {
    const { p } = await openProject(), urls = URL as unknown as Any, blobs: Blob[] = [];
    urls.createObjectURL = (b: Blob) => { blobs.push(b); return 'blob:x'; };
    urls.revokeObjectURL = () => {};
    const s = await p.addSection('file', 'scan');
    await p.attachSectionFile(s, 'scan.tif', PNG);
    const x = new SiAttachmentPage({ project: p, section: s, flash: () => {}, pickFiles: async () => [], pdfPages: async () => null, redraw: () => {} });
    await tick(30);
    expect(x.el.textContent).not.toContain('TIFF pictures');
    expect(blobs.map((b) => b.type)).toEqual(['image/png']);
  });
  it('left out as an HRMS report is not said to be a TIFF', async () => {
    const { p } = await openProject(), c = p.compounds[0];
    if (!(c.data.fields as Json[]).some((x) => x.key === 'hrms')) await p.addField(c, { key: 'hrms' });
    await p.folder.writeBytes(`${c.folder}/hrms/scan.tif`, new Uint8Array([1, 2, 3, 4]));
    await p.setValue(c, 'hrms', { ...(valuesOf(c).hrms as Json | undefined), reports: [{ file: 'scan.tif' }], print_reports: true });
    const { notes } = await compileSi(p, { contentsOf: () => null, sizeOf: () => null, facts: async (m) => m.map(() => null) }), said = notes.filter((n) => n.includes('scan.tif')).join();
    expect(said).toContain('could not be read as a picture');
    expect(said).not.toContain('TIFF');
  });
});

it('a change to a list of files that could not be saved is not saved with the next one, and its file stays', async () => {
  const { p, f } = await openProject(), c = p.compounds.find((k) => spectrumItems(k).length)!, [key, item] = spectrumItems(c)[0];
  await p.addPrivateFile(c, 'notes.txt', new Uint8Array([1]));
  const files = (): string[] => [...f.files.keys()].filter((k) => k.startsWith(c.folder)).sort(), was = structuredClone(valuesOf(c)), had = files();
  const works = failing(p, 'compound.json');
  for (const change of [
    () => p.addPrivateFile(c, 'third.txt', new Uint8Array([3])),
    () => p.setPrivateNote(c, 'notes.txt', 'Typed'),
    () => p.removePrivateItem(c, 'notes.txt'),
    () => p.removeAttachment(c, fieldDef({ key })!, String(item.file)),
  ]) {
    await expect(change()).rejects.toThrow('The disk is full.');
    expect(valuesOf(c)).toEqual(was);
    expect(files()).toEqual(had);
  }
  works();
});

describe('Insert Structure on a scheme’s page', () => {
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
  /** What Undo can take back, by name. */
  const steps = (j: unknown): string[] => (j as { undos: { label: string }[] }).undos.map((u) => u.label);
  const insert = async (stop: (folder: Record<string, Fn>, scheme: { folder: string }) => void) => {
    let drawn = (_: Contents): void => {};
    const o = await page({ editStructure: (_c: unknown, _t: string, done: (c: Contents) => void) => { drawn = done; } });
    const mols = (): string[] => [...o.f.files.keys()].filter((k) => k.startsWith(o.scheme.folder) && k.endsWith('.mol')).sort(), had = mols(), undo = steps(o.j);
    stop(o.p.folder as unknown as Record<string, Fn>, o.scheme);
    await o.x.command('insert-structure');
    drawn({ atoms: [{}] } as never);
    await tick(80);
    expect(o.said.at(-1)).toMatch(/^The structure could not be added/);
    expect(mols()).toEqual(had);
    return { ...o, undo };
  };
  it('leaves no step in Undo when it can’t be saved', async () => {
    const { j, undo } = await insert((folder) => {
      const real = folder.writeText;
      vi.spyOn(folder, 'writeText').mockImplementation((...a: unknown[]) => (String(a[1]).includes('@struct{') ? Promise.reject(new Error('The disk is full.')) : real.apply(folder, a)));
    });
    expect(steps(j)).toEqual(undo);
  });
  it('leaves no file behind when another program changed the conditions meanwhile', async () => {
    for (const keeps of [true, false]) {
      const { scheme, f } = await insert((folder, k) => {
        const path = `${k.folder}/scheme.json`, real = folder.writeText;
        let once = false;
        // (the other program saves just after the structure is stored; it can have read the scheme before or after that)
        vi.spyOn(folder, 'writeText').mockImplementation(async (...a: unknown[]) => {
          await real.apply(folder, a);
          if (a[0] !== path || once) return;
          once = true;
          const d = JSON.parse(String(a[1])) as { editor: { inline: Json; steps: { top: string }[] } };
          d.editor.steps[0].top = 'typed elsewhere';
          if (!keeps) d.editor.inline = {};
          await (folder as unknown as { inner: MemoryFolder }).inner.writeText(path, JSON.stringify(d));
        });
      });
      const now = JSON.parse(decode(f, `${scheme.folder}/scheme.json`)).editor;
      expect(now.steps[0].top).toBe('typed elsewhere');
      expect(now.inline).toEqual({});
      vi.restoreAllMocks();
    }
  });
});
