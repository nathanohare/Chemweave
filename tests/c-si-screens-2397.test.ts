// @vitest-environment jsdom
//
// The SI Project's screens: commands on several paragraphs, what a page shows when it is gone to,
// and what is said afterwards. The texts and sizes are made up, as the screens only keep and show
// them; the project is the hand-written fixture. No chemistry values are checked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JournalFolder } from '../src/si/journal';
import { projectScope } from '../src/si/dashboard';
import type { Json, SiProject } from '../src/si/project';
import { spectrumItems } from '../src/si/spectra';
import { dashboardGrid } from '../src/ui/si-dashboard';
import { SiManuscriptPage, newManuscriptState } from '../src/ui/si-manuscript';
import type { SiMode } from '../src/ui/si-mode';
import { SiPreview } from '../src/ui/si-preview';
import { SiRichBox, selectionHasTag } from '../src/ui/si-rich';
import { SiSpectraPage } from '../src/ui/si-spectra';
import * as spell from '../src/ui/si-spell';
import { SiXrayPage } from '../src/ui/si-xray';
import './doc-mode-harness';
import { flashes, makeMode, openProject, show, tabOf, tick } from './review-batch06-helpers';

type Any = Record<string, unknown>;
type Fn = (...a: unknown[]) => unknown;
/** Something's private parts, to run the one under test. */
const inside = (x: unknown): Record<string, Fn> & Any => x as Record<string, Fn> & Any;

/** The speller, once a test lets it load (`words`: those it marks). */
const speller = vi.hoisted(() => ({ words: [] as string[], load: null as null | ((ok: boolean) => void) }));
vi.mock('../src/text/spelling', async (orig) => ({
  ...(await orig<typeof import('../src/text/spelling')>()),
  loadSpeller: () => new Promise((done) => {
    speller.load = (ok) => done(ok ? {
      personal: {}, setPersonal: () => {}, ignore: () => {}, suggestions: () => [],
      misspelled: (t: string) => speller.words.flatMap((w) => (t.includes(w) ? [[t.indexOf(w), t.indexOf(w) + w.length]] : [])),
    } : null);
  }),
}));

let ran: [string, string][] = [];
/** What was given the keyboard's focus last (jsdom gives an editable box none). */
let focused: HTMLElement | null = null;
const realExec = document.execCommand;
beforeEach(() => {
  ran = [];
  flashes.length = 0;
  document.body.replaceChildren();
  // (what jsdom doesn't have)
  vi.stubGlobal('CSS', { escape: (x: string) => x });
  for (const proto of [HTMLElement.prototype, Range.prototype] as unknown as Any[]) {
    proto.scrollIntoView ??= () => {};
    proto.getClientRects ??= () => [];
    proto.getBoundingClientRect ??= () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
  }
  focused = null;
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) { focused = this; });
  document.execCommand = ((cmd: string, _ui?: boolean, value = '') => { ran.push([cmd, value]); return true; }) as never;
});
afterEach(() => { document.execCommand = realExec; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const onPage = async (pick: (p: SiProject) => Json): Promise<{ mode: SiMode; p: SiProject; j: JournalFolder; page: HTMLElement }> => {
  const { j, p } = await openProject();
  const mode = makeMode(), tab = tabOf(p);
  tab.sheetState = { pick: pick(p) };
  show(mode, tab);
  await tick(40);
  return { mode, p, j, page: inside(mode).page as unknown as HTMLElement };
};
const firstCompound = (p: SiProject): Json => ({ kind: 'compound', id: p.compounds[0].id });
const box = (text: string, more: Any = {}): SiRichBox => {
  const b = new SiRichBox(text, { label: (r) => r, changed: () => {}, ...more }, true);
  document.body.append(b.el);
  return b;
};
const mouse = (at: Element, type: string, x = 0, y = 0, detail = 0): void => {
  at.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: x, clientY: y, detail }), { pointerId: 1, isPrimary: true, pointerType: 'mouse' }));
};

describe('Formula Style and Raise Charge Digits', () => {
  const lines = async (html: string): Promise<SiMode> => {
    const { mode } = await onPage(firstCompound);
    const b = box('');
    b.el.innerHTML = html;
    getSelection()!.selectAllChildren(b.el);
    return mode;
  };
  it('work on several paragraphs, each by itself', async () => {
    // (no source needed: CH2Cl2 and Fe3+ are the ribbon's own examples of what is lowered and raised)
    inside(await lines('CH2Cl2<div>CH2Cl2 and</div><div>2 more</div>')).formulaStyle();
    const low = 'CH<sub>2</sub>Cl<sub>2</sub>';
    // (the first letter stays where it is: put in with the rest, the browser would join the paragraphs to a heading before them)
    expect(ran).toEqual([['insertHTML', `${low.slice(1)}<div>${low} and</div><div>2 more</div>`]]);
    expect(getSelection()!.toString().startsWith('H2Cl2')).toBe(true);
    ran = [];
    inside(await lines('<div>Fe3+ in</div><div>water</div><div>Fe3+</div>')).raiseCharges();
    expect(ran).toEqual([['insertHTML', '<div>e<sup>3</sup><sup>+</sup> in</div><div>water</div><div>Fe<sup>3</sup><sup>+</sup></div>']]);
    // (a triple-click ends at the start of the next paragraph, which has none of the selection)
    ran = [];
    const mode = await lines('<div class="si-h1">A H2O </div><div>next H2O</div>'), b = document.querySelector('.si-h1')!.parentElement!, r = document.createRange();
    r.setStart(b.firstChild!.firstChild!, 0);
    r.setEnd(b.lastChild!, 0);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
    inside(mode).formulaStyle();
    expect(ran).toEqual([['insertHTML', 'A H<sub>2</sub>O']]);
  });
  it('leave no blank paragraph and keep the spaces where a first letter is formatted by itself', async () => {
    // (no source needed: a formula's numbers are lowered)
    const put = async (html: string): Promise<string> => { ran = []; inside(await lines(html)).formulaStyle(); return ran[0]?.[1]; };
    expect(await put('<div><b>C</b>H2 and</div><div>CH2 x</div>')).toBe('<div>H<sub>2</sub> and</div><div>CH<sub>2</sub> x</div>');
    // (the space after it stays in place with it)
    expect(await put('<div><b>C</b> H2O and </div><div>CH2 x</div>')).toBe('<div>H<sub>2</sub>O and&nbsp;</div><div>CH<sub>2</sub> x</div>');
    expect(getSelection()!.toString().startsWith('H2O and')).toBe(true);
    // (a paragraph of one letter stays whole)
    expect(await put('<div>C</div><div>H2O b</div><div>CH4</div>')).toBe('<div><sub>2</sub>O b</div><div>CH<sub>4</sub></div>');
    expect(await put('<div>C</div><div>H2O b</div>')).toBe('H<sub>2</sub>O b');
  });
});

describe('the SI page', () => {
  it('shows a compound’s new ID in the figures, title page, schemes and X-ray captions open on it', async () => {
    const { mode } = await onPage(firstCompound);
    const m = inside(mode) as Any, seen: string[] = [];
    const one = (name: string) => ({ relabel: () => { seen.push(name); }, setTitle: () => {}, id: name });
    Object.assign(m, { boxes: [], tables: [], figures: [one('figure')], front: { boxes: [one('title page')] }, schemePage: { boxes: [one('scheme')] }, xrayPage: { relabel: () => { seen.push('X-ray'); } } });
    inside(mode).relabel();
    expect(seen).toEqual(['figure', 'title page', 'scheme', 'X-ray']);
  });

  it('opens another page at its top', async () => {
    const { mode, p, page } = await onPage(firstCompound);
    page.scrollTop = 300;
    inside(mode).go({ kind: 'compound', id: p.compounds[1].id });
    expect(page.scrollTop).toBe(0);
  });

  it('stays where it is when a page that is gone is drawn again', async () => {
    const { mode, page } = await onPage(firstCompound);
    inside(mode).go({ kind: 'scheme', id: 'gone' });
    page.scrollTop = 300;
    Object.assign(inside(mode), { shownKey: '' });
    inside(mode).renderPage();
    expect(page.scrollTop).toBe(300);
  });

  it('goes to a compound’s structure', async () => {
    const { mode, p } = await onPage((x) => ({ kind: 'compound', id: x.compounds[1].id }));
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
    inside(mode).openAt(p.compounds[0], 'structure');
    await vi.waitFor(() => expect(focused?.classList.contains('si-struct')).toBe(true));
  });

  it('says in the tip of Manuscript Check what it finds', async () => {
    await onPage(firstCompound);
    const tip = document.querySelector<HTMLElement>('[data-si="manuscript-check"]')!.title;
    expect(tip).toContain('compounds missing from the SI');
  });
});

describe('Go To in the Live Preview', () => {
  it('finds a page by its number as printed', () => {
    const pages = [{ number: 'Siii', num: 'iii' }, { number: 'Siv', num: 'iv' }, { number: 'ESI-3', num: '3' }, { number: 'S12', num: '12' }];
    const at = (label: string): number => SiPreview.prototype.pageIndexOf.call({ file: { layout: () => ({ pages }) } } as never, label);
    expect(['Siv', 'iv', 'ESI-3', '3', 'S12', '12'].map(at)).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it('says that it needs the Live Preview for a page number with the project\'s prefix or in Roman numerals', async () => {
    const { mode, p } = await onPage(firstCompound);
    Object.assign(inside(mode), { previewShown: async () => null });
    // (what jsdom doesn't have)
    const dialog = HTMLDialogElement.prototype as unknown as Any;
    dialog.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
    dialog.close ??= function (this: HTMLDialogElement, v?: string) { this.open = false; if (v !== undefined) this.returnValue = v; this.dispatchEvent(new Event('close')); };
    const said = async (typed: string, more: Json): Promise<string> => {
      Object.assign(p.settings, { page: more });
      flashes.length = 0;
      const asked = (inside(mode).goTo as Fn).call(mode) as Promise<void>;
      await vi.waitFor(() => expect(document.querySelector('dialog input')).toBeTruthy());
      const input = document.querySelector<HTMLInputElement>('dialog input')!;
      input.value = typed;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      [...document.querySelectorAll<HTMLButtonElement>('dialog button')].find((x) => x.textContent === 'Go To')!.click();
      await asked;
      return flashes.join(' ');
    };
    for (const [typed, more] of [['ESI-3', { number_prefix: 'ESI-', number_style: '1' }], ['Siv', { number_prefix: 'S', number_style: 'i' }], ['S12', { number_prefix: 'S', number_style: '1' }]] as const) expect(await said(typed, { ...more }), typed).toContain('Pages are counted in the Live Preview');
    // (an ID that is no page number)
    expect(await said('Siv', { number_prefix: 'S', number_style: '1' })).toContain('No compound has the ID');
    expect(await said('mid', { number_prefix: 'S', number_style: 'i' })).toContain('No compound has the ID');
  });
});

describe('a text box', () => {
  it('a triple-click above a figure takes the paragraph alone', () => {
    const b = box('One line\n!figure{f-1}\nAnother', { objectTitle: () => 'Figure 1' });
    const tag = b.el.querySelector<HTMLElement>('.si-object-line')!, line = b.el.firstElementChild as HTMLElement;
    let before = tag.previousElementSibling as HTMLElement;
    while (!before.textContent && before.previousElementSibling) before = before.previousElementSibling as HTMLElement;
    // (as a browser leaves it: up to the start of what comes after the paragraph)
    expect(before).toBe(line);
    while (line.nextElementSibling !== tag) line.nextElementSibling!.remove();
    const r = document.createRange();
    r.setStart(line.firstChild!, 0);
    r.setEnd(tag, 0);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
    mouse(line, 'mouseup', 0, 0, 3);
    expect(getSelection()!.toString()).toBe('One line');
    expect(selectionHasTag(b.el)).toBe(false);
  });

  it('keeps one line break inside bold text that Formula Style changes', async () => {
    const { mode } = await onPage(firstCompound);
    for (const line of ['<b>C<br>H2</b>', 'C<b><br>H2</b>', '<b>C</b><i><br>H2</i>', '<b>C</b><i></i><br>H2', 'C<br>H2']) {
      document.body.replaceChildren();
      const b = box('C\nCH4');
      b.el.innerHTML = `<div>${line}</div><div>CH4</div>`;
      const r = document.createRange(), sel = getSelection()!;
      r.setStart(document.createTreeWalker(b.el, NodeFilter.SHOW_TEXT).nextNode()!, 0);
      r.setEnd(b.el.lastElementChild!.firstChild!, 3);
      sel.removeAllRanges();
      sel.addRange(r);
      Object.assign(inside(mode), { plainSelection: () => r });
      let cut = -1;
      document.execCommand = ((_c: string, _ui?: boolean, html = '') => {
        const back = document.createElement('div');
        back.innerHTML = html;
        // (the line breaks taken out of the box and those put back: none, as Chromium makes two of one put back at the start)
        cut = sel.getRangeAt(0).cloneContents().querySelectorAll('br').length;
        expect(back.querySelectorAll('br'), line).toHaveLength(0);
        expect(back.textContent, line).toBe('H2CH4');
        return true;
      }) as never;
      (inside(mode).formulaStyle as Fn).call(mode);
      expect(cut, line).toBe(0);
    }
  });
});

describe('the structure box on a spectrum', () => {
  /** What a page follows, where a test sets it. */
  let inherit: Any | null = null;
  /** The box of the first spectrum, with its place on the page `eff` and in the settings `own`. */
  const drag = async (own: Any, eff: Any, corner: string, to: [number, number], whole = false): Promise<{ written: Json; scale: number | null; item: Json }> => {
    const { p } = await openProject();
    const c = p.compounds.find((k) => spectrumItems(k).length)!;
    const x = new SiSpectraPage({
      project: p, compound: c, section: null, flash: () => {}, idOf: () => '2a', contentsOf: () => null, sizeOf: () => null, pictureOf: () => null,
      pdfPages: async () => [{ src: 'data:image/png;base64,AAAA', w: 792, h: 612 }], contentBox: async () => null, inkMap: async () => null,
      act: (g: () => Promise<unknown>) => g(), chosen: () => {}, openSection: () => {}, openData: () => {},
    } as never);
    document.body.replaceChildren(x.el);
    await vi.waitFor(() => expect(x.el.querySelector('[data-key="id_size"]')).toBeTruthy(), { timeout: 3000 });
    if (whole) Object.defineProperty(x, 'scope', { value: 'file' });
    const item = x.current!.item as Json;
    const m = inside(x), base = m.effective() as Any, settings = { ...base, x: undefined, y: undefined, ...own };
    const g = m.geometry(x.current, { ...settings, struct_place: 'manual', ...eff }) as Any;
    const written: Json = {};
    let scale: number | null = null;
    Object.assign(m, {
      effective: () => settings,
      ...(inherit ? { inherited: () => inherit } : {}),
      write: async (f: (page: Json) => void) => { f(written); },
      resized: async (n: number) => { scale = n; },
      // (no blank space for the new size: the box would go above the spectrum)
      geometry: () => ({ ...g, spot: 'above' }),
    });
    const b = m.boxEl({ ...settings, ...eff }, g, 1, () => {}) as unknown as HTMLElement;
    const paper = document.createElement('div');
    paper.append(b);
    document.body.append(paper);
    Object.defineProperty(b, 'offsetParent', { value: paper });
    b.setPointerCapture = () => {};
    const at = g.box as { x: number; y: number; w: number; h: number };
    const x0 = at.x + (corner.endsWith('e') ? at.w : 0), y0 = at.y + (corner.startsWith('s') ? at.h : 0);
    mouse(b.querySelector(`[data-corner="${corner}"]`)!, 'pointerdown', x0, y0);
    mouse(b, 'pointermove', x0 + to[0], y0 + to[1]);
    mouse(b, 'pointerup', x0 + to[0], y0 + to[1]);
    return { written, scale, item };
  };

  it('grows a little when the corner it is placed at is dragged a little', async () => {
    for (const [place, corner, to] of [['top-right', 'ne', [8, -8]], ['top-left', 'nw', [-8, -8]], ['bottom-left', 'sw', [-8, 8]], ['bottom-right', 'se', [8, 8]]] as const) {
      const { scale } = await drag({ corner: place, struct_scale: 1, struct_place: 'on' }, {}, corner, [...to]);
      expect(scale, place).toBeGreaterThan(1);
      expect(scale, place).toBeLessThan(1.6);
    }
  });

  it('keeps its new size and its place on blank space that has no room for that size', async () => {
    const { written, scale } = await drag({ struct_place: 'auto', auto_shrink: true, struct_scale: 1 }, { x: 0.5, y: 0.5 }, 'se', [30, 30]);
    expect(scale).toBe(null);
    expect(written).toMatchObject({ x: 0.5, y: 0.5 });
    expect(Number(written.struct_scale)).toBeGreaterThan(1);
    // (every page of the file chosen: the size is the file's, the place this page's)
    const all = await drag({ struct_place: 'auto', auto_shrink: true, struct_scale: 1 }, { x: 0.5, y: 0.5 }, 'se', [30, 30], true);
    expect(all.written).toEqual({ x: 0.5, y: 0.5 });
    expect(Number((all.item.layout as Json).struct_scale)).toBeGreaterThan(1);
  });

  it('has no size of its own where the size it is dragged to is the section\'s', async () => {
    const auto = { struct_place: 'auto', auto_shrink: true, struct_scale: 1 };
    const to = Number((await drag(auto, { x: 0.5, y: 0.5 }, 'se', [30, 30])).written.struct_scale);
    for (const whole of [false, true]) {
      inherit = { struct_scale: to };
      const { written, item } = await drag(auto, { x: 0.5, y: 0.5 }, 'se', [30, 30], whole);
      inherit = null;
      expect(written, `whole file: ${whole}`).toEqual({ x: 0.5, y: 0.5 });
      expect(Object.hasOwn((item.layout ?? {}) as Json, 'struct_scale'), `whole file: ${whole}`).toBe(false);
    }
  });
});

describe('the X-ray page', () => {
  const xray = async (captions: Any, idOf = (): string => '??') => {
    const { p } = await openProject();
    const s = await p.addSection('xray', 'X-ray');
    // (a made-up cell with two atoms: only the captions' boxes are looked at)
    const cif = ['data_x', '_cell_length_a 10', '_cell_length_b 10', '_cell_length_c 10', '_cell_angle_alpha 90', '_cell_angle_beta 90', '_cell_angle_gamma 90', 'loop_', '_space_group_symop_operation_xyz', "'x,y,z'", 'loop_', '_atom_site_label', '_atom_site_type_symbol', '_atom_site_fract_x', '_atom_site_fract_y', '_atom_site_fract_z', 'C1 C 0.5 0.5 0.5', 'C2 C 0.654 0.5 0.5', ''].join('\n');
    await p.folder.writeText(`${s.folder}/x.cif`, cif);
    Object.assign(s.data, { file: 'x.cif', ...captions });
    await p.saveSection(s);
    const page = new SiXrayPage({ project: p, section: s, flash: () => {}, pickFiles: async () => [], label: (r: string) => r, mentionable: () => [], compounds: () => [], idOf, redraw: () => {}, copyRich: async () => {} } as never);
    document.body.append(page.el);
    await vi.waitFor(() => expect(page.el.querySelector('.si-xray-rows')).toBeTruthy(), { timeout: 3000 });
    return { p, s, page };
  };

  it('shows the automatic caption, checked, once a typed one is emptied', async () => {
    const { page } = await xray({ caption: 'Mine', table_caption: 'My table' });
    expect(page.boxes).toHaveLength(2);
    for (const b of [...page.boxes]) {
      const card = b.el.closest('.si-card') ?? page.el, name = b.el.getAttribute('aria-label')!;
      const tickOf = (): boolean => [...card.querySelectorAll('label')].find((l) => l.textContent === 'Automatic caption')!.querySelector('input')!.checked;
      expect(tickOf(), name).toBe(false);
      const typing = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(b.el);
      b.el.textContent = '';
      b.el.dispatchEvent(new Event('input', { bubbles: true }));
      b.commit();
      await tick(20);
      expect(b.el.isConnected, name).toBe(true);
      typing.mockRestore();
      b.el.dispatchEvent(new Event('focusout', { bubbles: true }));
      await vi.waitFor(() => expect(tickOf(), name).toBe(true));
      expect(b.el.isConnected, name).toBe(false);
    }
  });

  it('keeps the box of a caption that is emptied until that is saved', async () => {
    const { page, s } = await xray({ caption: 'Mine' });
    const b = page.boxes[0], host = inside(inside(page).host as unknown);
    let refuse = (): void => {};
    host.change = () => new Promise((_done, no) => { refuse = () => no(new Error('disk full')); });
    b.el.textContent = '';
    b.el.dispatchEvent(new Event('input', { bubbles: true }));
    b.commit();
    b.el.dispatchEvent(new Event('focusout', { bubbles: true }));
    await tick(30);
    expect(b.el.isConnected).toBe(true);
    refuse();
    await tick(30);
    expect(b.el.isConnected).toBe(true);
    expect(s.data.caption).toBe('Mine');
  });

  it('leaves Automatic caption to a click on it that takes the person out of an emptied caption', async () => {
    const { page, s } = await xray({ caption: 'Mine' });
    const b = page.boxes[0], auto = [...page.el.querySelectorAll('label')].find((l) => l.textContent === 'Automatic caption')!.querySelector('input')!;
    b.el.textContent = '';
    b.el.dispatchEvent(new Event('input', { bubbles: true }));
    mouse(auto, 'pointerdown');
    b.el.dispatchEvent(new Event('focusout', { bubbles: true }));
    b.commit();
    await tick(30);
    mouse(auto, 'pointerup');
    auto.click();
    await tick(30);
    expect(auto.checked).toBe(true);
    expect(s.data.caption ?? '').toBe('');
  });

  it('empties a caption in one step of Undo when Automatic caption is clicked', async () => {
    for (const key of ['caption', 'table_caption']) {
      const { page } = await xray({ [key]: 'Mine' });
      const b = page.boxes[0], host = inside(inside(page).host as unknown), saves: string[] = [];
      const auto = [...(b.el.closest('.si-card') ?? page.el).querySelectorAll('label')].find((l) => l.textContent === 'Automatic caption')!.querySelector('input')!;
      const change = host.change as Fn | undefined;
      host.change = (...a: unknown[]) => { saves.push(key); return change ? change(...a) : (a.find((x) => typeof x === 'function') as Fn)(); };
      b.el.textContent = '';
      b.el.dispatchEvent(new Event('input', { bubbles: true }));
      b.commit();
      auto.click();
      await tick(40);
      expect(saves, key).toHaveLength(1);
      expect(auto.checked, key).toBe(true);
    }
  });

  it('keeps what is typed in a caption\'s box while a save before it is done', async () => {
    const { page, s } = await xray({ caption: 'Mine' });
    const b = page.boxes[0], auto = [...page.el.querySelectorAll('label')].find((l) => l.textContent === 'Automatic caption')!.querySelector('input')!;
    auto.click();
    auto.click();
    await vi.waitFor(() => expect(page.boxes[0]).not.toBe(b));
    const now = page.boxes.at(-1)!;
    const typing = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(now.el);
    now.el.textContent = 'Typed now';
    now.el.dispatchEvent(new Event('input', { bubbles: true }));
    await tick(40);
    expect(now.el.isConnected).toBe(true);
    now.commit();
    await tick(20);
    expect(s.data.caption).toBe('Typed now');
    typing.mockRestore();
  });

  it('lets go of a caption\'s box when another takes its place', async () => {
    const { page } = await xray({ caption: 'Mine' });
    const auto = [...page.el.querySelectorAll('label')].find((l) => l.textContent === 'Automatic caption')!.querySelector('input')!;
    for (let i = 0; i < 4; i++) { auto.click(); await tick(20); }
    await vi.waitFor(() => expect(auto.checked).toBe(false));
    expect(page.boxes).toHaveLength(1);
    expect(page.boxes[0].el.isConnected).toBe(true);
  });

  it('shows a compound’s new ID in its automatic captions', async () => {
    const { p } = await openProject();
    let id = '2a';
    const { page, s } = await xray({ compound: p.compounds[0].id }, () => id);
    const shown = (): string => [...page.el.querySelectorAll('.si-xray-caption')].map((x) => x.textContent).join(' ');
    if (!shown().includes('2a')) throw new Error(`no ID in the captions: ${shown()} ${JSON.stringify(s.data)}`);
    id = '99z';
    page.relabel();
    expect(shown()).toContain('99z');
    expect(shown()).not.toContain('2a');
  });
});

describe('the dashboard', () => {
  it('keeps the marks of flags and warnings beside a structure’s picture and a name', async () => {
    const { p } = await openProject();
    const cell = { flag: 'look again', warnings: ['one'], summary: '', filled: true, status: 'done' };
    const wrap = dashboardGrid({
      project: p, scope: projectScope(p), rows: [{ compound: p.compounds[0], id: '2a', name: 'A name', idWarnings: [], filled: 0, total: 0, missing: [], cells: new Map([['structure', cell], ['name', cell]]), checks: new Map(), flags: 1, warnings: 1 }],
      colors: {}, showSection: false, showPictures: true, picture: () => '<svg></svg>', open: () => {},
    } as never);
    const pic = wrap.querySelector('.si-dc-pic');
    if (pic) { expect(pic.querySelector('svg')).toBeTruthy(); expect(pic.textContent).toBe('⚑⚠'); }
    expect(pic).toBeTruthy();
    expect(wrap.querySelector('.si-dc-name')!.textContent).toBe('A name⚑⚠');
  });
});

describe('the Manuscript Check page', () => {
  it('says which dropped files were not added along with those that were', async () => {
    const { p } = await openProject(), said: string[] = [];
    const page = new SiManuscriptPage({
      project: p, flash: (m: string) => { said.push(m); }, pickFiles: async () => [], openDocuments: () => [], smiles: async () => null, facts: async () => [],
      act: async (_l: string, f: () => Promise<unknown>) => { await f(); }, openAt: () => {}, resultChanged: () => {},
    } as never, newManuscriptState());
    document.body.append(page.el);
    const file = (name: string, read: () => Promise<ArrayBuffer>): unknown => ({ name, size: 4, type: '', arrayBuffer: read });
    const files = [file('good.pdf', async () => new TextEncoder().encode('%PDF').buffer as ArrayBuffer), file('bad.pdf', () => Promise.reject(new Error('it is gone'))), file('notes.xyz', async () => new ArrayBuffer(4))];
    page.el.dispatchEvent(Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: { types: ['Files'], files, items: [] } }));
    await vi.waitFor(() => expect(said.some((m) => m.startsWith('Added good.pdf'))).toBe(true), { timeout: 3000 });
    const last = said.find((m) => m.startsWith('Added'))!;
    expect(last).toContain('bad.pdf');
    expect(last).toContain('“notes.xyz” is not a PDF, Word or ChemDraw file.');
  });
});

describe('Spelling', () => {
  it('waits for its word list, shows a hidden SI page, and says when it can’t check', async () => {
    const { mode, page } = await onPage(firstCompound);
    const m = inside(mode);
    // (jsdom has no CSS highlights)
    await mode.run('spelling');
    expect(flashes.at(-1)).toContain('can’t mark misspelled words');
    vi.stubGlobal('Highlight', class { add(): void {} clear(): void {} });
    vi.stubGlobal('CSS', { escape: (s: string) => s, highlights: new Map() });
    const b = box('A mispeled word');
    page.replaceChildren(b.el);
    spell.checkSpelling(b.el);
    m.setPageCollapsed(true);
    flashes.length = 0;
    const done = mode.run('spelling');
    await tick(10);
    expect(flashes).toEqual([]);
    expect(m.pageCollapsed).toBe(false);
    speller.load!(false);
    await done;
    expect(flashes.at(-1)).toContain('word list could not be loaded');
  });

  it('waits for a word list that nothing has asked for yet', async () => {
    vi.resetModules();
    vi.stubGlobal('CSS', { escape: (s: string) => s, highlights: new Map() });
    vi.stubGlobal('Highlight', class { add(): void {} clear(): void {} });
    speller.load = null;
    const fresh = await import('../src/ui/si-spell');
    let ready = false;
    const wait = fresh.spellerReady().then(() => { ready = true; });
    await vi.waitFor(() => expect(speller.load).toBeTruthy());
    expect(ready).toBe(false);
    speller.load!(true);
    await wait;
    expect(fresh.siSpellingProblem()).toBe('');
  });

  it('leaves the tag of a figure in the text alone', async () => {
    vi.resetModules();
    vi.stubGlobal('Highlight', class { add(): void {} clear(): void {} });
    vi.stubGlobal('CSS', { escape: (s: string) => s, highlights: new Map() });
    const fresh = await import('../src/ui/si-spell');
    const b = box('Some wrods here\n!figure{f-1}\nThe end', { objectTitle: () => 'Figure 1 zzyx' });
    speller.words = ['zzyx'];
    speller.load = null;
    fresh.checkSpelling(b.el);
    await vi.waitFor(() => expect(speller.load).toBeTruthy());
    speller.load!(true);
    await tick(20);
    fresh.checkSpelling(b.el);
    const page = document.createElement('div');
    page.append(b.el);
    document.body.append(page);
    expect(fresh.nextMisspelled(page)).toBe(false);
    speller.words = ['wrods'];
    expect(fresh.nextMisspelled(page)).toBe(true);
  });
});
