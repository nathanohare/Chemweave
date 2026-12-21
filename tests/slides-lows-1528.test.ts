// @vitest-environment jsdom
//
// Slides, the Style panel on slides and the design templates (batches 1528 and 1554).
// (Plumbing tests: the words, sizes and numbers are invented; none is chemistry from a source.)

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  // a stand-in for the drawing, which needs a real canvas
  paintSlide: (c: HTMLCanvasElement, w: number, h: number) => { c.width = w; c.height = h; },
}));

import { Doc, type Shape, type TableData, type TextBase, type TextRun } from '../src/model';
import { Deck, defaultMaster } from '../src/deck/deck';
import { StylePanel, type TableHooks } from '../src/ui/style-panel';
import { Editor, type Selection } from '../src/editor/editor';
import { RefsBox } from '../src/ui/refs-box';
import { ShowActions } from '../src/ui/show-actions';
import { SlideComments } from '../src/ui/slide-comments';
import { SlideComparePane, viewsOf } from '../src/ui/slide-compare';
import { SlideList } from '../src/ui/slide-list';
import { SlideTextRibbon } from '../src/ui/slide-text-ribbon';
import { CITE_PRESETS } from '../src/document/cite-styles';
import { setReviewAuthor } from '../src/document/revisions';
import { drawTable, emptyTable, layoutTable } from '../src/table';
import { arialWidth } from '../src/text-metrics';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import { writeCdxml } from '../src/io/cdxml-write';
import { readCdxml } from '../src/io/cdxml';
import { DESIGN_TEMPLATES, fillTemplate } from '../src/design/templates';

const noop = () => {};
const tick = () => new Promise((r) => setTimeout(r, 0));
const measure = (t: string, s: number, _f: string, st: string) => arialWidth(t, s, /bold/.test(st));

beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({ drawImage() {}, measureText: () => ({ width: 10 }) })) as never;
  (Element.prototype as { scrollIntoView: () => void }).scrollIntoView = noop;
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
afterEach(() => { document.body.replaceChildren(); });

// ------------------------------------------------------------------ the Style panel

function panel(doc: Doc, picked: { captions?: number[]; shapes?: number[] }, tables?: Partial<TableHooks>) {
  const section = document.createElement('section'), body = document.createElement('div');
  section.append(Object.assign(document.createElement('h2'), { textContent: 'Style' }));
  document.body.replaceChildren(section, body);
  const sel = { atoms: new Set(), bonds: new Set(), captions: new Set(picked.captions ?? []), arrows: new Set(), shapes: new Set(picked.shapes ?? []) } as unknown as Selection;
  const p = new StylePanel(section, body, doc, () => sel, () => p.refresh());
  p.turnable = () => true;
  if (tables) p.tables = { part: () => null, setPart: noop, update: (id, table) => doc.updateShape(id, { table }), edit: noop, measure, ...tables } as TableHooks;
  p.refresh(true);
  return body;
}
const row = (body: HTMLElement, name: string) => [...body.querySelectorAll<HTMLElement>('.style-row')].find((r) => r.textContent!.startsWith(name))!;
const change = (el: HTMLElement) => el.dispatchEvent(new Event('change', { bubbles: true }));
const checkBox = (body: HTMLElement, name: string) => [...body.querySelectorAll<HTMLElement>('.style-row.check')].find((r) => r.textContent === name)!.querySelector('input')!;
/** Pick a color of the palette behind a row's color button ("auto": its first choice), and what that first choice is called. */
function pickColor(body: HTMLElement, name: string, color: string): string {
  row(body, name).querySelector<HTMLElement>('.colour-button')!.click();
  const pop = document.querySelector<HTMLElement>('.colour-pop')!;
  const auto = pop.querySelector<HTMLElement>('.colour-auto')!;
  const label = auto.textContent!;
  (color === 'auto' ? auto : [...pop.querySelectorAll<HTMLElement>('.colour-cell')].find((b) => b.title === color.toUpperCase())!).click();
  return label;
}

/** A slide title under a master whose titles look like `base`. */
function title(base: TextBase, runs: TextRun[] = [{ text: 'Results' }]) {
  const doc = new Doc();
  doc.textStyles = { title: base };
  const id = doc.edit('t', () => doc.addCaption({ x: 40, y: 60, runs, justify: 'left', ph: 'title' }).id);
  return { doc, id, look: () => doc.captions.get(id)!.runs };
}

describe('Style panel ▸ a slide title', () => {
  const base: TextBase = { size: 40, font: 'Georgia', color: '#ffffff', bold: true };

  it('shows the size and Bold the slide master gives it', () => {
    const { doc, id } = title(base);
    const body = panel(doc, { captions: [id] });
    expect(row(body, 'Text size').querySelector('input')!.value).toBe('40');
    expect(checkBox(body, 'Bold').checked).toBe(true);
  });
  it('turns the master\'s Bold off, and on again to follow the master', () => {
    const { doc, id, look } = title(base);
    let b = checkBox(panel(doc, { captions: [id] }), 'Bold');
    b.checked = false;
    change(b);
    expect(look()).toEqual([{ text: 'Results', bold: false }]);
    b = checkBox(panel(doc, { captions: [id] }), 'Bold');
    expect(b.checked).toBe(false);
    b.checked = true;
    change(b);
    expect(look()).toEqual([{ text: 'Results' }]);
  });
  it('takes black where the master\'s text is white, and Automatic to follow the master', () => {
    const { doc, id, look } = title(base);
    pickColor(panel(doc, { captions: [id] }), 'Color', '#000000');
    expect(look()).toEqual([{ text: 'Results', color: '#000000' }]);
    pickColor(panel(doc, { captions: [id] }), 'Color', 'auto');
    expect(look()).toEqual([{ text: 'Results' }]);
  });
  it('keeps black as no color of its own where the text is black anyway', () => {
    const { doc, id, look } = title({ size: 40 }, [{ text: 'Results', color: '#ff0000' }]);
    pickColor(panel(doc, { captions: [id] }), 'Color', '#000000');
    expect(look()[0].color).toBeUndefined();
  });
});

function tableDoc(more: Partial<TableData> = {}, shape: Partial<Shape> = {}) {
  const doc = new Doc();
  doc.style = { ...defaultMaster().drawing } as Doc['style'];
  const table: TableData = { ...emptyTable(3, 2, 14), size: 14, ...more };
  table.rows[1][1] = { ...table.rows[1][1], runs: [{ text: 'cell' }] };
  const lay = layoutTable(table, 14, measure);
  const id = doc.edit('t', () => doc.addShape({ kind: 'table', x1: 100, y1: 120, x2: 100 + lay.width, y2: 120 + lay.height, table, ...shape }).id);
  return { doc, id, at: () => doc.shapes.get(id)! };
}
const cellPicked = (id: number) => ({ part: () => ({ id, part: { r: 1, c: 1 } }) });

describe('Style panel ▸ Cell color', () => {
  it('fills a cell with black', () => {
    const { doc, id, at } = tableDoc();
    expect(pickColor(panel(doc, { shapes: [id] }, cellPicked(id)), 'Cell color', '#000000')).toBe('None');
    expect(at().table!.rows[1][1].fill).toBe('#000000');
    pickColor(panel(doc, { shapes: [id] }, cellPicked(id)), 'Cell color', 'auto');
    expect(at().table!.rows[1][1].fill).toBeUndefined();
  });
  it('shows a styled cell\'s own fill, and calls it the table style\'s', () => {
    const { doc, id } = tableDoc({ style: 'pp-medium2-1' });
    const body = panel(doc, { shapes: [id] }, cellPicked(id));
    expect(row(body, 'Cell color').querySelector('.colour-button')!.textContent).toBe('From the table style');
    expect(row(body, 'Cell color').querySelector<HTMLElement>('.colour-swatch')!.style.background).not.toBe('rgb(0, 0, 0)');
  });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
async function reopened(doc: Doc): Promise<{ shape: Omit<Shape, 'id'>; xml: string }> {
  const { unzipSync, strFromU8 } = await import('fflate');
  const bytes = await writePptx({ size: { w: 960, h: 540 }, master: defaultMaster(), slides: [{ layout: 'blank', doc, notes: '' }] }, opts);
  return { shape: readPptx(bytes).slides[0].contents.shapes.find((s) => s.kind === 'table')!, xml: strFromU8(unzipSync(bytes)['ppt/slides/slide1.xml']) };
}
/** The colors of the lines a table is drawn with. */
function linesDrawn(s: Shape): Set<string> {
  const out = new Set<string>();
  let now = '';
  const ctx = new Proxy({}, { get: (_, k) => (k === 'stroke' ? () => out.add(now) : noop), set: (_, k, v) => { if (k === 'strokeStyle') now = String(v); return true; } });
  const t = { ...s.table!, rows: s.table!.rows.map((r) => r.map((c) => ({ ...c, runs: [] }))) };
  drawTable(ctx as never, t, layoutTable(t, 14, measure), 0, 0, 1, s.color);
  return out;
}

describe('Style panel ▸ Line color on a table with a table style', () => {
  it('colors the lines drawn, black too', () => {
    const { doc, id, at } = tableDoc({ style: 'pp-medium4-1' });
    expect(pickColor(panel(doc, { shapes: [id] }, {}), 'Line color', '#000000')).toBe('From the table style');
    expect(linesDrawn(at())).toEqual(new Set(['#000000']));
    pickColor(panel(doc, { shapes: [id] }, {}), 'Line color', 'auto');
    expect(linesDrawn(at())).toEqual(new Set(['#4472c4']));
  });
  it('is saved in a PowerPoint file and comes back', async () => {
    for (const color of ['#c00000', '#000000']) {
      const { doc } = tableDoc({ style: 'pp-medium2-1' }, { color });
      const { shape, xml } = await reopened(doc);
      expect(new Set([...xml.matchAll(/<a:ln[LRTB] [^>]*><a:solidFill><a:srgbClr val="(\w+)"/g)].map((m) => `#${m[1].toLowerCase()}`))).toEqual(new Set([color]));
      expect(shape.color).toBe(color);
    }
  });
  it('is not made up from a PowerPoint file\'s lines when none was picked', async () => {
    const { shape } = await reopened(tableDoc({ style: 'pp-medium2-1' }).doc);
    expect(shape.table!.style).toBe('pp-medium2-1');
    expect(shape.color).toBeUndefined();
  });
  it('goes when another table style is picked, which shows in its own colors', () => {
    const { doc, id, at } = tableDoc({}, { color: '#ffffff' });
    const s = row(panel(doc, { shapes: [id] }, {}), 'Table style').querySelector('select')!;
    s.value = 'pp-light1-0';
    change(s);
    expect(at().table!.style).toBe('pp-light1-0');
    expect(at().color).toBeUndefined();
    doc.undo();
    expect(at().color).toBe('#ffffff');
    expect(at().table!.style).toBeUndefined();
  });
});

describe('A table\'s line color in a ChemDraw file', () => {
  it('comes back when the file is opened again, and changes with it', () => {
    const { doc, at } = tableDoc({ lines: 'grid' }, { color: '#c00000' });
    const back = readCdxml(writeCdxml(doc, { name: 'table.cdxml' })).doc;
    const t = [...back.shapes.values()].find((s) => s.kind === 'table')!;
    expect(t.color).toBe(at().color);
    back.edit('color', () => back.updateShape(t.id, { color: '#00b050' }));
    const x = writeCdxml(back, { name: 'table.cdxml' });
    expect([...readCdxml(x).doc.shapes.values()].find((s) => s.kind === 'table')!.color).toBe('#00b050');
    // (the borders ChemDraw draws, in the new color: not the one they were read with)
    const dom = new DOMParser().parseFromString(x, 'application/xml');
    const colors = [...dom.querySelectorAll('colortable > color')].map((c) => ['r', 'g', 'b'].map((k) => Math.round(Number(c.getAttribute(k)) * 255)).join(','));
    // (index 2 is the table's first color: 0 and 1 are the foreground and background)
    expect(new Set([...dom.querySelectorAll('border')].map((b) => colors[Number(b.getAttribute('color')) - 2]))).toEqual(new Set(['0,176,80']));
  });
});

describe('Style panel ▸ Rotation', () => {
  it('shows and sets an equation\'s angle, as a picture\'s', () => {
    const doc = new Doc();
    const id = doc.edit('e', () => doc.addShape({ kind: 'picture', x1: 0, y1: 0, x2: 80, y2: 30, rot: 30, src: 'data:image/svg+xml,x', math: { tex: 'x^2', size: 20 } } as never).id);
    const inp = row(panel(doc, { shapes: [id] }), 'Rotation').querySelector('input')!;
    expect(inp.value).toBe('30');
    inp.value = '45';
    change(inp);
    expect(doc.shapes.get(id)!.rot).toBe(45);
  });
});

// ------------------------------------------------------------------ the References box

describe('References box', () => {
  const refs = [1, 2, 3].map((n) => ({ id: `r${n}`, type: 'article', authors: [`Author${n}, A.`], title: `Paper ${n}`, journal: 'J. Example', year: '2020', volume: '', issue: '', pages: '', doi: '', note: '' }));
  function box() {
    let ticked: string[] = [];
    const b = new RefsBox({
      state: () => ({ list: refs as never, ticked, cited: new Set<string>(), style: 'acs', format: CITE_PRESETS.acs.format }),
      library: () => [], tick: (r, on) => { ticked = on ? [...ticked, r.id] : ticked.filter((x) => x !== r.id); }, cite: noop, setStyle: noop, addFromLibrary: noop, addWithZotero: noop, look: noop,
    });
    b.open({ left: 10, top: 300, bottom: 340, width: 200 });
    const boxes = () => [...document.querySelectorAll<HTMLInputElement>('.refs-box .rfb-row input')];
    return { b, boxes, untick: () => { ticked = []; } };
  }

  it('keeps the keyboard on the reference checked, so Tab goes to the next', async () => {
    const { b, boxes } = box();
    await tick();
    boxes()[1].focus();
    boxes()[1].click();
    expect(boxes()[1].checked).toBe(true);
    expect(document.activeElement).toBe(boxes()[1]);
    b.close();
  });
  it('follows Undo while it is open, the keyboard staying where it is', async () => {
    const { b, boxes, untick } = box();
    await tick();
    boxes()[1].focus();
    boxes()[1].click();
    untick();
    b.refresh();
    expect(boxes()[1].checked).toBe(false);
    expect(document.activeElement).toBe(boxes()[1]);
    b.close();
    // the app tells the box of every change to a presentation
    expect(readFileSync('src/main.ts', 'utf8')).toMatch(/deckWatchers\.push\(\(\) => refsBox\.refresh\(\)\)/);
  });
});

// ------------------------------------------------------------------ the slide show

describe('Slide show ▸ a plain zoom out of the slides a returning zoom went to', () => {
  const rect = { x1: 0, y1: 0, x2: 10, y2: 10 };
  function show(n: number) {
    const player = { i: 1, zoom: vi.fn((i: number) => { player.i = i; }), beforeNextSlide: undefined as undefined | (() => boolean), first: 0, last: n - 1, after: (i: number) => (i + 1 < n ? i + 1 : -1) };
    const a = new ShowActions({ slides: Array.from({ length: n }, (_, i) => ({ id: i + 1 })) } as never, player as never, document.createElement('canvas'), { go: noop, zoomed: noop } as never);
    return { a, player };
  }

  it('goes on from there, not back to the first zoom\'s slide', () => {
    const { a, player } = show(12);
    a.follow('#slide=5', { back: true, to: '#slide=7', rect });
    a.follow('#slide=10', { back: false, rect });
    expect(player.beforeNextSlide!()).toBe(false);
    expect(player.i).toBe(9);
  });
  it('still comes back from a plain zoom to a slide of the same section', () => {
    const { a, player } = show(12);
    a.follow('#slide=5', { back: true, to: '#slide=7', rect });
    a.follow('#slide=7', { back: false, rect });
    expect(player.beforeNextSlide!()).toBe(true);
    expect(player.i).toBe(1);
  });
});

// ------------------------------------------------------------------ comments

function comments(d: Deck) {
  const host = document.createElement('div'), section = document.createElement('section');
  document.body.append(section, host);
  const c = new SlideComments(section, host, {
    deck: () => d, anchor: () => null, view: () => ({ scale: 1, ox: 0, oy: 0 }) as never, askName: async () => true, flash: noop, focus: noop, reveal: noop,
    closeMaster: () => d.closeMasterView(),
  } as never);
  return { c, host, section };
}

describe('Comments on slides', () => {
  it('a marker\'s drag that is canceled leaves the comment where it was', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setComments([{ id: 0, x: 100, y: 80, author: 'Researcher', date: '', text: 'Check the scale' }], 'New Comment');
    const { c, host } = comments(d);
    c.show(true);
    const m = host.querySelector<HTMLElement>('.slide-cmt-marker')!;
    m.setPointerCapture = noop;
    const at = m.style.transform;
    const ev = (type: string, clientX: number, clientY: number) => m.dispatchEvent(Object.assign(new MouseEvent(type, { clientX, clientY, button: 0, buttons: 1, bubbles: true }), { pointerId: 1 }));
    ev('pointerdown', 110, 90);
    ev('pointermove', 160, 140);
    expect(m.style.transform).not.toBe(at);
    ev('pointercancel', 0, 0);
    expect(d.current!.comments![0]).toMatchObject({ x: 100, y: 80 });
    expect(m.style.transform).toBe(at);
    expect(d.undoLabel).toBe('New Comment');
  });

  it('a new comment in Slide Master view goes on the slide, which stays', async () => {
    setReviewAuthor('Researcher');
    const d = Deck.blank(new Doc());
    d.attach();
    const slide = d.current!;
    d.openMasterView();
    const { c, section } = comments(d);
    await c.add();
    expect(d.inMasterView).toBe(false);
    expect(d.current).toBe(slide);
    expect(section.querySelector('.cmt-card')).not.toBeNull();
    const draft = (c as unknown as { active: number; actions(id: number): { edit(t: string): void } });
    draft.actions(draft.active).edit('Check the title');
    d.closeMasterView();
    expect(slide.comments?.map((x) => x.text)).toEqual(['Check the title']);
  });
});

// ------------------------------------------------------------------ Compare

function deckOf(titles: string[], attach = false): Deck {
  const d = Deck.blank(new Doc());
  if (attach) d.attach();
  for (let i = 1; i < titles.length; i++) d.addSlide('title-content');
  d.editSlides('Fill', titles.map((_, i) => i), (doc, i) => {
    for (const c of [...doc.captions.values()]) if (c.ph === 'title') doc.updateCaption(c.id, { runs: [{ text: titles[i] }] });
  });
  return d;
}

describe('Compare pane with Slide Master view open', () => {
  function compare() {
    const a = deckOf(['Intro', 'Thanks'], true), b = deckOf(['Intro', 'Scope', 'Thanks', 'Backup']);
    const pane = new SlideComparePane({ deck: () => a, flash: noop, changed: noop, closeMaster: () => a.closeMasterView() } as never);
    expect(pane.start(a, b, 'Reviewer.pptx')).toBe(2);
    const act = (n: number, text: string) => [...document.querySelectorAll('.sc-pane:not([hidden]) .sc-item')][n].querySelectorAll<HTMLButtonElement>('.sc-act button').forEach((x) => { if (x.textContent === text) x.click(); });
    return { a, pane, act };
  }

  it('Accept puts an inserted slide among the slides, not among the layouts', () => {
    const { a, pane, act } = compare();
    a.openMasterView();
    act(0, 'Accept');
    a.closeMasterView();
    expect(viewsOf(a).map((v) => v.contents.captions.find((c) => c.ph === 'title')?.runs[0]?.text)).toEqual(['Intro', 'Scope', 'Thanks']);
    pane.close();
  });
  it('an accepted change stays accepted while the view is open', () => {
    const { a, pane, act } = compare();
    act(0, 'Accept');
    a.openMasterView();
    pane.deckChanged(a);
    act(1, 'Reject');
    expect(document.querySelector('.sc-pane:not([hidden])')!.textContent).toContain('All 2 changes reviewed.');
    pane.close();
  });
});

// ------------------------------------------------------------------ the slide list

describe('Slide list ▸ a canvas slide\'s keyframes', () => {
  it('folded in one presentation stay open in another', () => {
    const make = () => { const d = Deck.blank(new Doc()); d.attach(); d.addCanvasSlide(); return d; };
    const a = make(), b = make();
    expect(a.current!.id).toBe(b.current!.id);
    const el = document.createElement('div');
    document.body.append(el);
    const list = new SlideList(el, { go: noop, remove: noop, duplicate: noop, add: noop, copy: noop, cut: noop, paste: noop, menu: noop, keyframe: { go: noop, picked: () => 0, menu: noop } } as never);
    const open = () => el.querySelector('.sl-keys-fold')!.getAttribute('aria-expanded');
    list.show(a);
    el.querySelector<HTMLElement>('.sl-keys-fold')!.click();
    expect(open()).toBe('false');
    list.show(b);
    expect(open()).toBe('true');
    list.show(a);
    expect(open()).toBe('false');
  });
});

// ------------------------------------------------------------------ text boxes

describe('More Columns', () => {
  it('starts with the text box\'s own spacing, and keeps it when only the number changes', async () => {
    const doc = new Doc();
    const id = doc.edit('t', () => doc.addCaption({ x: 0, y: 0, runs: [{ text: 'words' }], justify: 'left', wrap: 300, cols: 2, colGap: 36 }).id);
    const boxLook = () => Editor.prototype.textBoxLook.call({ captionEd: null, captionEdId: null, sel: { captions: new Set([id]) }, doc } as never);
    const root = document.createElement('div');
    root.innerHTML = '<input data-tx="font"><input data-tx="size"><input type="color" data-tx="colour"><select data-tx="line"></select><select data-tx="spacing"></select>'
      + '<select data-tx="dir"></select><select data-tx="cols"><option value="2">2</option><option value="more">More</option></select><select data-tx="fit"></select>';
    document.body.append(root);
    const asked: unknown[] = [];
    new SlideTextRibbon(root, { format: () => true, look: () => null, refocus: noop, nothing: noop, say: noop, box: (c) => { asked.push(c); return true; }, boxLook });
    const cols = root.querySelector<HTMLSelectElement>('[data-tx="cols"]')!;
    cols.value = 'more';
    change(cols);
    await tick();
    const dlg = document.querySelector('dialog')!;
    const [n, gap] = [...dlg.querySelectorAll<HTMLInputElement>('input')];
    expect(gap.value).toBe('36');
    n.value = '3';
    n.dispatchEvent(new Event('input', { bubbles: true }));
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await tick();
    expect(asked).toEqual([{ kind: 'cols', cols: 3, gap: 36 }]);
  });
});

// ------------------------------------------------------------------ design templates

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekday = (year: number, month: string, day: number) => DAYS[new Date(Date.UTC(year, MONTHS.indexOf(month.slice(0, 3).toLowerCase()), day)).getUTCDay()];

describe('Design templates ▸ dates', () => {
  it('fall on the weekday the template names', () => {
    const wrong: string[] = [];
    let checked = 0;
    for (const t of DESIGN_TEMPLATES) {
      const text = t.boxes.map((b) => b.text ?? '').join('\n');
      // (the dates with no year on them were written for 2026)
      const year = Number(/\b(?:Spring|Summer|Fall|Winter) (20\d\d)\b/.exec(text)?.[1] ?? 2026);
      for (const [, day, month, n] of text.matchAll(/\b((?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day), ([A-Z][a-z]+) (\d{1,2})\b/g)) {
        checked++;
        if (weekday(year, month, Number(n)) !== day) wrong.push(`${t.name}: ${day}, ${month} ${n}`);
      }
      // a series on one weekday ("Thursdays at 4:00 PM"): every date of its list
      const every = /\b((?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day)s at\b/.exec(text)?.[1];
      if (!every) continue;
      const list = t.boxes.map((b) => /^([A-Z][a-z]{2}) (\d{1,2})$/.exec(b.text ?? '')).filter((m) => m !== null);
      expect(list.length, t.name).toBeGreaterThan(5);
      for (const [d, month, n] of list) {
        checked++;
        if (weekday(year, month, Number(n)) !== every) wrong.push(`${t.name}: ${d} ${year} is a ${weekday(year, month, Number(n))}, not a ${every}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(20);
  });
});

describe('Design templates ▸ Big takeaway', () => {
  it.each(['poster-takeaway', 'poster-takeaway-portrait'])('%s: only the key terms are bold in the main finding', (id) => {
    const doc = new Doc();
    doc.edit('Template', () => fillTemplate(doc, DESIGN_TEMPLATES.find((t) => t.id === id)!));
    const runs = [...doc.shapes.values()].find((s) => s.text?.runs.some((r) => r.text.startsWith('The main finding')))!.text!.runs;
    expect(runs.filter((r) => r.bold).map((r) => r.text)).toEqual(['key terms']);
    expect(runs.map((r) => r.text).join('')).toBe('The main finding, in plain language, with the key terms in bold.');
  });
});
