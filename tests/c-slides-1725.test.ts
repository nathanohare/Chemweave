// @vitest-environment jsdom
// Slides: what Compare lists, keyframe slides after Color Change, Check Accessibility and Check Figure for
// Journal on tables and canvas slides, a citation moved in Outline View, and what is typed or clicked beside
// the slides. (Program behavior, with made-up drawings; the contrast rule is WCAG 2.2's, 1.4.3.)

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  // (a stand-in for the slides' pictures, which need a real canvas)
  paintSlide: () => ({ x: 0, y: 0, k: 1 }),
}));

import { Doc, putInBox, type Atom, type Caption, type Shape, type TableData } from '../src/model';
import * as decks from '../src/deck/deck';
import { Deck } from '../src/deck/deck';
import { compareDecks, slideDifferences, type SlideView } from '../src/deck/compare';
import { NO_EMPH, slideParts } from '../src/deck/animation';
import { drawHeld } from '../src/deck/held-emphasis';
import { roughBox } from '../src/deck/split-slide';
import { checkDrawing } from '../src/accessibility';
import { enlargeText, useArial } from '../src/preflight-fix';
import { layoutTable } from '../src/table';
import { layoutText, PPT_SINGLE } from '../src/text/layout';
import { OutlineView } from '../src/ui/outline-view';
import { SlideComments } from '../src/ui/slide-comments';
import { SlideList } from '../src/ui/slide-list';
import { leaveTypedBox } from '../src/editor/field-keys';
import type { Reference } from '../src/document/references';

beforeAll(() => { Element.prototype.scrollIntoView ??= () => undefined; });
beforeEach(() => { document.body.replaceChildren(); });

const view = (draw: (d: Doc) => void): SlideView => {
  const d = new Doc();
  d.edit('draw', () => draw(d));
  return { layout: 'blank', contents: d.contents(), notes: '' };
};

/** A piece of the app's start file, run with stand-ins for what it uses (the file itself can't be loaded in a test). */
function fromMain<T>(first: string, last: string, result: string, deps: Record<string, unknown>): T {
  const main = readFileSync(join(__dirname, '..', 'src', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const i = main.indexOf(first), j = main.indexOf(last, i);
  expect(i >= 0 && j > i, first).toBe(true);
  const js = ts.transpileModule(main.slice(i, j + last.length), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return new Function(...Object.keys(deps), `${js}; return ${result};`)(...Object.values(deps)) as T;
}

describe('Compare', () => {
  /** A benzene ring at (x, 200), started at corner `from`, with these corners (counted from the top) highlighted. */
  const benzene = (d: Doc, marked: number[], x = 200, from = 0) => {
    const at = (k: number) => { const t = ((k - 1.5) * Math.PI) / 3; return { x: x + 30 * Math.cos(t), y: 200 + 30 * Math.sin(t) }; };
    const atoms: Atom[] = [];
    for (let i = 0; i < 6; i++) { const k = (i + from) % 6; atoms[k] = d.addAtom(at(k).x, at(k).y, 6, marked.includes(k) ? { highlight: '#ffff00' } as never : {}); }
    for (let k = 0; k < 6; k++) d.addBond(atoms[k].id, atoms[(k + 1) % 6].id, k % 2 ? 1 : 2);
  };
  const changed = (n: number) => [`Structure colors or highlights changed (${n} structure${n > 1 ? 's' : ''})`];

  it('lists a highlight moved between ring atoms that are alike without it', () => {
    expect(slideDifferences(view((d) => benzene(d, [0, 1])), view((d) => benzene(d, [0, 3])))).toEqual(changed(1));
    expect(slideDifferences(view((d) => benzene(d, [0, 1])), view((d) => benzene(d, [0, 2])))).toEqual(changed(1));
    // (the same two drawn in another order, or the same pair further round the ring, is no change)
    expect(slideDifferences(view((d) => benzene(d, [0, 1])), view((d) => benzene(d, [0, 1], 200, 3)))).toEqual([]);
    expect(slideDifferences(view((d) => benzene(d, [0, 3])), view((d) => benzene(d, [2, 5])))).toEqual([]);
  });

  it('lists a highlight or bold moved from one thing to another just like it', () => {
    const two = (a: number[], b: number[], dx = 0) => view((d) => { benzene(d, a, 200 + dx); benzene(d, b, 500 + dx); });
    expect(slideDifferences(two([0], []), two([], [0]))).toEqual(changed(2));
    // (both moved along together: moved, and no more)
    expect(slideDifferences(two([0], []), two([0], [], 40))).toEqual(['Moved: 2 objects']);
    const texts = (bold: number) => view((d) => { for (let k = 0; k < 2; k++) d.addCaption({ x: 100 + 200 * k, y: 100, justify: 'left', runs: [{ text: 'Yield', ...(k === bold ? { bold: true } : {}) }] }); });
    expect(slideDifferences(texts(0), texts(1))).toEqual(['Text formatting changed (2 text boxes)']);
    // (two moved down together, one to where the other was)
    const pair = (dy: number) => view((d) => { for (let k = 0; k < 2; k++) d.addCaption({ x: 100, y: 100 + 40 * k + dy, justify: 'left', runs: [{ text: 'Yield', ...(k ? {} : { bold: true }) }] }); });
    expect(slideDifferences(pair(0), pair(40)).filter((l) => l.startsWith('Text'))).toEqual([]);
  });

  it('lists a styled table’s lines changed from white to black', () => {
    const table = (color?: string) => view((d) => d.addShape({ kind: 'table', x1: 0, y1: 0, x2: 80, y2: 20, ...(color ? { color } : {}), table: { cols: [40, 40], rows: [[{ runs: [{ text: 'a' }] }, { runs: [{ text: 'b' }] }]], head: 1, lines: 'grid', style: 'pp-medium2-1' } as TableData }));
    // (Medium Style 2 draws its lines in white)
    expect(slideDifferences(table(), table('#000000'))).toEqual(['Table changed']);
    expect(slideDifferences(table(), table('#ffffff'))).toEqual([]);
    // (Dark Style 2 without a header row draws none)
    const none = (color?: string) => view((d) => d.addShape({ kind: 'table', x1: 0, y1: 0, x2: 40, y2: 20, ...(color ? { color } : {}), table: { cols: [40], rows: [[{ runs: [{ text: 'a' }] }]], head: 0, lines: 'grid', style: 'pp-dark2-1' } as TableData }));
    expect(slideDifferences(none(), none('#000000'))).toEqual([]);
  });

  it('does not say that a centered title moved when it only has another number of lines', () => {
    const title = (text: string, down = 0) => view((d) => d.addCaption(putInBox({ ph: 'title', x: 40, y: 60 + down, justify: 'center', runs: [{ text }], wrap: 300, boxH: 120, fit: 'fixed', inBox: { l: 7, t: 4, r: 7, b: 4, anchor: 'ctr', dy: 20 } } as Omit<Caption, 'id'>, undefined, 24)));
    expect(slideDifferences(title('One'), title('One\nTwo'))).toEqual([expect.stringMatching(/^Title changed/)]);
    expect(slideDifferences(title('One'), title('One', 30))).toEqual(['Moved: 1 object']);
    // (put at the top of its box instead of its middle, it looks different)
    const at = (anchor?: 'ctr') => view((d) => d.addCaption(putInBox({ ph: 'title', x: 40, y: 60, justify: 'center', runs: [{ text: 'One' }], wrap: 300, boxH: 120, fit: 'fixed', inBox: { l: 7, t: 4, r: 7, b: 4, ...(anchor ? { anchor } : {}), dy: 20 } } as Omit<Caption, 'id'>, undefined, 24)));
    expect(slideDifferences(at('ctr'), at())).toEqual(['Title formatting changed']);
  });

  it('lists a text box made wider or narrower', () => {
    const box = (wrap: number, ph?: 'title') => view((d) => d.addCaption({ x: 40, y: 60, justify: 'left', runs: [{ text: 'Yields' }], wrap, ...(ph ? { ph } : {}) }));
    expect(slideDifferences(box(200), box(320))).toEqual(['Resized: 1 object']);
    expect(slideDifferences(box(200, 'title'), box(320, 'title'))).toEqual(['Resized: 1 object']);
    expect(slideDifferences(box(200), box(200))).toEqual([]);
  });

  it('takes a link to the same slide as the same, whatever its number in each version', () => {
    const slide = (id: number, link: string): SlideView => ({ ...view((d) => d.addCaption({ x: 40, y: 60, justify: 'left', runs: [{ text: 'Next', link }] })), id });
    expect(compareDecks([slide(1, '#slide=2'), slide(2, '#slide=1')], [slide(11, '#slide=12'), slide(12, '#slide=11')])).toEqual([]);
  });
});

describe('a keyframe’s slide after a Color Change', () => {
  const after = (shape: Partial<Shape>): Shape => {
    const d = new Doc();
    let id = 0;
    d.edit('draw', () => { id = d.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 80, y2: 40, ...shape } as Omit<Shape, 'id'>).id; });
    const part = slideParts(d).find((p) => p.sel.shapes.has(id))!;
    d.bulk(() => drawHeld(d, [{ part, emph: { ...NO_EMPH, color: '#c00000' } }]));
    return d.shapes.get(id)!;
  };

  it('shows the new color in place of a picture fill', () => {
    const s = after({ filled: true, color: '#000000', fillColor: '#ffffff', picFill: { src: 'data:image/png;base64,AAAA', px: { w: 1, h: 1 } } as Shape['picFill'] });
    expect(s).toMatchObject({ filled: true, fillColor: '#c00000', color: '#000000' });
    expect(s.picFill).toBeUndefined();
  });

  it('gives no outline to a shape that had none', () => {
    expect(after({ filled: true, color: '#4472c4' })).toMatchObject({ fillColor: '#c00000', color: '#c00000' });
    expect(after({ filled: true, color: '#4472c4', fillColor: '#4472C4' })).toMatchObject({ fillColor: '#c00000', color: '#c00000' });
    // (an outline of its own stays as it is)
    expect(after({ filled: true, color: '#4472c4', fillColor: '#ffffff' })).toMatchObject({ fillColor: '#c00000', color: '#4472c4' });
    // (and so does one round a tint of its color)
    expect(after({ filled: true, color: '#4472c4', fill: 'faded' })).toMatchObject({ fillColor: '#c00000', color: '#4472c4' });
  });
});

it('a slide’s title with no size of its own is measured at its master’s size', () => {
  const d = new Doc();
  d.textStyles = { title: { size: 40 }, subtitle: { size: 20 }, body: { size: 20 } } as never;
  let id = 0;
  d.edit('draw', () => { id = d.addCaption({ x: 100, y: 100, ph: 'title', justify: 'left', runs: [{ text: 'Results' }] }).id; });
  const drawn = layoutText({ ...d.captions.get(id)!, runs: [{ text: 'Results', size: 40 }], single: PPT_SINGLE }, 40, (t, s) => t.length * s).box;
  const tall = drawn.y2 - drawn.y1;
  for (const b of [d.captionExtent(d.captions.get(id)!), roughBox(d, { kind: 'caption', ids: [id] } as never)!]) expect(b.y2 - b.y1).toBeCloseTo(tall, 0);
});

describe('Check Accessibility', () => {
  const contrast = (d: Doc, o = {}) => checkDrawing(d, o).filter((i) => i.rule === 'contrast').map((i) => i.detail);

  it('reads a table cell’s text against what is behind that cell', () => {
    const over = (x1: number, x2: number) => {
      const d = new Doc();
      d.edit('draw', () => {
        d.addShape({ kind: 'rect', x1, y1: 0, x2, y2: 60, filled: true, fillColor: '#000000', color: '#000000' });
        d.addShape({ kind: 'table', x1: 0, y1: 10, x2: 300, y2: 40, table: { cols: [100, 100, 100], rows: [[{ runs: [{ text: 'dark', color: '#000000' }] }, { runs: [] }, { runs: [{ text: 'light', color: '#ffffff' }] }]], head: 1, lines: 'grid' } as TableData });
      });
      return contrast(d);
    };
    // (black on white at the left, white on black at the right: fine as drawn, though the middle of the table is on white)
    expect(over(200, 300)).toEqual([]);
    // (the black box under the left cell only)
    expect(over(0, 100)[0]).toContain('#000000 on #000000');
  });

  it('counts a canvas slide’s template shapes as behind the text at each keyframe', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.addCanvasSlide();
    d.setCanvas({ keys: [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 2000, y: 0, zoom: 2 }] });
    const bar = { atoms: [], bonds: [], captions: [], arrows: [], shapes: [{ id: 1, kind: 'rect', x1: 0, y1: 0, x2: 200, y2: 100, filled: true, fillColor: '#000000', color: '#000000' }] };
    const page = (key: number) => ({ ...d.page(d.index, key), master: { ...d.master, items: bar } }) as never;
    const screens = (decks as unknown as { screenFills?: (p: never) => unknown }).screenFills;
    const doc = (x: number, y: number) => { const t = new Doc(); t.edit('draw', () => t.addCaption({ x, y, justify: 'left', runs: [{ text: 'Example', size: 10, color: '#000000' }] })); return t; };
    const found = (x: number, y: number) => contrast(doc(x, y), { screens: [0, 1].map((k) => screens?.(page(k))).filter(Boolean) });
    // (on the bar at the second keyframe, which shows it twice as big; beside it at both)
    expect(found(2300, 150)[0]).toContain('#000000 on #000000');
    expect(found(2500, 150)).toEqual([]);
    expect(found(60, 50)[0]).toContain('#000000 on #000000');
  });
});

describe('Check Figure for Journal on a table', () => {
  const made = (t: Partial<TableData>): { d: Doc; id: number } => {
    const d = new Doc();
    let id = 0;
    const table = { cols: [80, 80], rows: [[{ runs: [{ text: 'small', size: 4 }] }, { runs: [{ text: 'big', size: 9 }] }]], head: 0, lines: 'grid', ...t } as TableData;
    const lay = layoutTable(table, d.style.captionSize, (x, s) => x.length * s * 0.5);
    d.edit('draw', () => { id = d.addShape({ kind: 'table', x1: 100, y1: 100, x2: 260, y2: 100 + lay.height, table }).id; });
    return { d, id };
  };
  const ctx = () => ({ captionBox: () => { throw new Error('no caption'); }, shapeBox: () => ({ x1: 0, y1: 0, x2: 0, y2: 0 }) });

  it('Enlarge Text makes the text of the cells that are too small bigger, and the table with it', () => {
    const { d, id } = made({ notes: [{ text: 'note', size: 3 }] });
    const was = d.shapes.get(id)!, size = d.style.labelSize;
    const issue = { rule: 'text-min', level: 'error', title: '', where: [{ x1: 104, y1: 102, x2: 118, y2: 106 }], sizes: [4], want: 6 } as never;
    expect(enlargeText(d, issue, ctx())).toBe(true);
    const now = d.shapes.get(id)!;
    expect(now.table!.rows[0].map((c) => c.runs[0].size)).toEqual([6, 9]);
    expect(now.table!.notes![0].size).toBe(3);
    expect(now.y2).toBeGreaterThanOrEqual(was.y1);
    expect(d.style.labelSize).toBe(size);
  });

  it('Enlarge Text leaves the cell’s text alone for a small atom label or caption over the cell', () => {
    // (a compound number under its structure, as in a substrate table: room for the structure is kept above it)
    const { d, id } = made({ rows: [[{ runs: [{ text: '1a', size: 9 }], fig: { w: 40, h: 40 } }, { runs: [] }]] });
    d.edit('draw', () => { d.addAtom(140, 120, 7); });
    const issue = { rule: 'text-min', level: 'error', title: '', where: [{ x1: 138, y1: 118, x2: 142, y2: 122 }], sizes: [4], want: 6 } as never;
    const size = d.style.labelSize;
    expect(enlargeText(d, issue, ctx())).toBe(true);
    expect(d.shapes.get(id)!.table!.rows[0][0].runs[0].size).toBe(9);
    expect(d.style.labelSize).toBeCloseTo(size * 1.5, 1);
    const over = made({});
    let cap = 0;
    over.d.edit('draw', () => { cap = over.d.addCaption({ x: 185, y: 106, justify: 'left', runs: [{ text: 'x', size: 4 }] }).id; });
    const at = { x1: 184, y1: 102, x2: 196, y2: 107 };
    enlargeText(over.d, { rule: 'text-min', level: 'error', title: '', where: [at], sizes: [4], want: 6 } as never, { ...ctx(), captionBox: () => at });
    expect([over.d.captions.get(cap)!.runs[0].size, over.d.shapes.get(over.id)!.table!.rows[0][1].runs[0].size]).toEqual([6, 9]);
  });

  it('Use Arial changes the fonts in its cells, title and footnotes', () => {
    const { d, id } = made({ rows: [[{ runs: [{ text: 'a', font: 'Calibri' }] }, { runs: [{ text: 'b' }] }]], title: [{ text: 'T', font: 'Calibri' }], notes: [{ text: 'n', font: 'Georgia' }] });
    expect(useArial(d, ['Calibri'])).toBe(true);
    const t = d.shapes.get(id)!.table!;
    expect([t.rows[0][0].runs[0].font, t.rows[0][1].runs[0].font, t.title![0].font, t.notes![0].font]).toEqual(['Arial', undefined, 'Arial', 'Georgia']);
    d.undo();
    expect(d.shapes.get(id)!.table!.rows[0][0].runs[0].font).toBe('Calibri');
  });
});

describe('beside the slides', () => {
  const deckWith = (n: number) => { const d = Deck.blank(new Doc()); d.attach(); for (let i = 1; i < n; i++) d.addSlide('title-content'); d.go(0); return d; };

  it('Outline View: a line with a citation made a slide with Shift+Tab still cites its reference', () => {
    const d = deckWith(1), doc = d.docOf(0);
    d.setRefs({ list: [{ id: 'r1', type: 'journal', title: 'Example' } as unknown as Reference] } as never);
    d.tickRef(0, d.references[0], true, true);
    const body = () => [...doc.captions.values()].find((c) => c.ph === 'body' || c.ph === 'subtitle')!;
    doc.edit('fill', () => doc.updateCaption(body().id, { runs: [{ text: 'First\nShown before' }, { text: '1', cite: 'r1', sup: true }, { text: '\nAlso ' }, { text: 'here', link: 'https://example.com' }] }));
    const parent = document.createElement('div');
    document.body.append(parent);
    const v = new OutlineView(parent, { deck: () => d, go: () => undefined, focusSlide: () => undefined });
    v.show(true);
    const box = parent.querySelector<HTMLElement>('.ol-body')!;
    box.tabIndex = 0;
    box.focus();
    const line = document.createRange(), walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.textContent!.includes('Shown')) { line.setStart(n, n.textContent!.indexOf('Shown') + 1); line.collapse(true); }
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(line);
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    expect(d.slides).toHaveLength(2);
    const made = [...d.docOf(1).captions.values()];
    expect(made.find((c) => c.ph === 'title')!.runs.map((r) => [r.text, r.cite])).toEqual([['Shown before', undefined], ['1', 'r1']]);
    expect(made.find((c) => c.ph === 'body')!.runs.map((r) => [r.text, r.link])).toEqual([['Also ', undefined], ['here', 'https://example.com']]);
    d.undo();
    expect(d.slides).toHaveLength(1);
    expect(d.slides[0].refs).toEqual(['r1']);
  });

  it('the slide list marks a slide’s first note without making its items again', () => {
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage() {} })) as never;
    const d = deckWith(2), el = document.createElement('div');
    document.body.append(el);
    const list = new SlideList(el, { go: (i) => d.go(i), remove() {}, duplicate() {}, add() {}, copy() {}, cut() {}, paste() {}, menu() {} });
    const none = { rebuild() {}, sync() {}, mark() {} };
    const key = fromMain<(k: Deck) => string>('const slideListKey = ', '\n', 'slideListKey', {});
    const told = fromMain<(k: Deck) => void>('function deckChanged(deck: Deck): void {', '\n}\n', 'deckChanged', {
      deckWatchers: [], slideListKey: key, listKey: key(d), masterSeen: d.master, indexSeen: 0, slideList: list, sorterList: list, sorterOn: false,
      outlineView: none, notesView: none, showSlideState() {}, showDesignState() {}, showMasterView() {}, ws: { active: { mode: 'slides' }, noteChange() {} },
      // (the notes box, which follows the slide while nothing is being typed in it: tests/c-main-mediums-2589.test.ts)
      notesFor: null, notesBox: { value: '' }, showNotes() {},
    });
    list.show(d);
    d.onChange = () => told(d);
    // (a click on the second slide: the note typed is kept between the press and the release)
    const pressed = el.querySelectorAll<HTMLElement>('.sl-item')[1];
    d.setNotes('Say hello', 0);
    expect(el.querySelectorAll('.sl-item')[1]).toBe(pressed);
    expect([...el.querySelectorAll('.sl-item')].map((x) => !!x.querySelector('.sl-has-notes'))).toEqual([true, false]);
    d.setNotes('', 0);
    expect(el.querySelector('.sl-has-notes')).toBeNull();
    // (and its After time, kept as its box is left)
    d.slides[0].transition = { kind: 'none', dur: 0, advanceAfter: 5 };
    told(d);
    expect(el.querySelectorAll('.sl-item')[1]).toBe(pressed);
    expect(el.querySelector('.sl-item .sl-time')!.textContent).toContain('0:05');
  });

  it('closing the Comments pane keeps the comment being edited', () => {
    const d = deckWith(1), section = document.createElement('section'), host = document.createElement('div');
    d.setComments([{ id: 0, x: 5, y: 5, author: 'Researcher', date: '2026-01-01T00:00:00Z', text: 'Before' }], 'Comment', 0);
    document.body.append(section, host);
    const sc = new SlideComments(section, host, { deck: () => d, anchor: () => null, view: () => ({ ox: 0, oy: 0, scale: 1 }) as never, askName: async () => true, flash: () => undefined, focus: () => undefined, closeMaster: () => undefined, reveal: () => undefined });
    sc.show(true);
    [...section.querySelectorAll<HTMLButtonElement>('.cmt-btn')].find((b) => b.textContent === 'Edit')!.click();
    const box = section.querySelector<HTMLElement>('.cmt-input')!;
    box.tabIndex = 0;
    box.focus();
    box.textContent = 'After';
    box.dispatchEvent(new Event('input'));
    // (closed from the ribbon or a key, which take no focus)
    sc.show(false);
    expect(d.slides[0].comments!.map((c) => c.text)).toEqual(['After']);
  });

  it('the wheel to the next slide leaves the Assistant’s box and a search box alone, and no other', () => {
    const leave = fromMain<() => void>('function leaveSlideBox(', '\n}\n', 'leaveSlideBox', { leaveTypedBox });
    const stays = (cls: string, type: string) => {
      const at = document.createElement('div'), box = document.createElement('input');
      at.className = cls;
      box.type = type;
      at.append(box);
      document.body.append(at);
      box.focus();
      leave();
      return document.activeElement === box;
    };
    expect([stays('ai-bar', 'text'), stays('', 'search'), stays('', 'text')]).toEqual([true, true, false]);
  });

  it('a new design has the keyboard once it is made', async () => {
    const run = async (picked: unknown) => {
      const done: string[] = [];
      const active = { mode: 'drawing' };
      await fromMain<() => Promise<void>>('async function newDesign(', '\n}\n', 'newDesign', {
        finishTyping() {}, pickTemplate: async () => picked, pickDesignSize: async () => ({ w: 1, h: 1 }), templateSize: () => ({ w: 1, h: 1 }), fillTemplate() {}, editor: { fit() {} },
        ws: { active, newDesign: () => { active.mode = 'design'; done.push('made'); } }, focusWork: () => done.push('focus'),
      })();
      return done;
    };
    expect(await run({ blank: { w: 1, h: 1 } })).toEqual(['made', 'focus']);
    expect(await run('blank')).toEqual(['made', 'focus']);
    expect(await run(null)).toEqual([]);
  });
});
