// @vitest-environment jsdom
// Slides and Document tables (coordinators #1875): Compare, Outline View, Color Change, Check Accessibility, styles and
// Convert Text to Table with line breaks. Made-up text and shapes; no chemistry values.
// (The contrast rule is WCAG 2.2's, 1.4.3.)
import { afterEach, describe, expect, it, vi } from 'vitest';

const drawn = vi.hoisted(() => ({ docs: [] as { shapes: Map<number, unknown> }[] }));
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  // (stand-ins for pictures, which need a real canvas: what a part's picture is made from is kept)
  paintSlide: () => ({ x: 0, y: 0, k: 1 }),
  drawDrawing: (_c: unknown, d: { shapes: Map<number, unknown> }) => { drawn.docs.push(d); },
}));

import { docMode } from './doc-mode-harness';
import { Doc, putInBox, type Caption, type ParaStyle, type Shape, type TableData, type TextRun } from '../src/model';
import { checkDrawing } from '../src/accessibility';
import { Deck } from '../src/deck/deck';
import { SlideFrames } from '../src/deck/playback';
import { NO_EMPH, newAnim, slideParts } from '../src/deck/animation';
import { slideDifferences, type SlideView } from '../src/deck/compare';
import { drawHeld } from '../src/deck/held-emphasis';
import { parseOutline } from '../src/deck/outline';
import { newDocument, objectRun, paraFromStyle, runStyleOf, wholeLines, type DocObject, type DocText } from '../src/document/document';
import { sortParagraphs } from '../src/document/sort';
import { textToTable } from '../src/document/table-convert';
import * as rt from '../src/richtext';

vi.setConfig({ testTimeout: 60000 });
const noop = () => undefined;
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => new Proxy({ globalAlpha: 1 } as Record<string, unknown>, {
  get: (t, k) => (k in t ? t[k as string] : k === 'measureText' ? (s: string) => ({ width: 6 * s.length }) : /^create.*Gradient$/.test(String(k)) ? () => ({ addColorStop: noop }) : noop),
  set: (t, k, v) => { t[k as string] = v; return true; },
});
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.removeAttribute('open'); };
afterEach(() => { for (const d of document.querySelectorAll('dialog')) d.remove(); });

const view = (draw: (d: Doc) => void): SlideView => {
  const d = new Doc();
  d.edit('draw', () => draw(d));
  return { layout: 'blank', contents: d.contents(), notes: '' };
};

describe('Compare ▸ text boxes with the same words', () => {
  const boxes = (at: [number, boolean][]) => view((d) => { for (const [y, bold] of at) d.addCaption({ x: 100, y, justify: 'left', runs: [{ text: 'Yield', ...(bold ? { bold: true } : {}) }] }); });
  it('says no change of formatting when some move together and one stays', () => {
    const text = (a: SlideView, b: SlideView) => slideDifferences(a, b).filter((l) => l.startsWith('Text'));
    expect(text(boxes([[100, true], [140, false], [400, false]]), boxes([[140, true], [180, false], [400, false]]))).toEqual([]);
    // (one of them landing where one like it was)
    expect(text(boxes([[100, false], [140, false], [180, true], [400, false]]), boxes([[140, false], [180, false], [220, true], [400, false]]))).toEqual([]);
    // (one in place that is bold now, and looks swapped in place, are still said)
    expect(text(boxes([[100, true], [140, false], [400, false]]), boxes([[100, false], [140, true], [400, false]]))).toEqual(['Text formatting changed (2 text boxes)']);
    expect(text(boxes([[100, false], [140, false], [400, false]]), boxes([[100, true], [140, false], [400, false]]))).toEqual(['Text formatting changed (1 text box)']);
  });
});

describe('Compare ▸ a text box’s margin', () => {
  it('lists one changed from none to the usual 0.05 inch', () => {
    const box = (t: number) => view((d) => d.addCaption(putInBox({ x: 40, y: 60, justify: 'left', runs: [{ text: 'One' }], wrap: 300, boxH: 120, fit: 'fixed', inBox: { l: 7.2, t, r: 7.2, b: 3.6, dy: 0 } } as Omit<Caption, 'id'>, undefined, 24)));
    expect(slideDifferences(box(0), box(3.6))).toContain('Text formatting changed (1 text box)');
    expect(slideDifferences(box(0), box(0))).toEqual([]);
  });
});

describe('Outline View ▸ a line typed above one like it', () => {
  it('is the new one when the text after it starts at a line', () => {
    const had = [{ text: 'First', level: 0 }, { text: '    code', level: 0 }];
    expect(parseOutline('First\n    code\n    code', had, '    code'.length)).toEqual([{ text: 'First', level: 0 }, { text: 'code', level: 1 }, { text: '    code', level: 0 }]);
    // (a line typed above, then Enter at the end of the one like it)
    const three = [{ text: 'q', level: 0 }, { text: '    code', level: 0 }, { text: 'z', level: 0 }];
    expect(parseOutline('    code\n    code\n\nz', three, '\nz'.length).slice(0, 2)).toEqual([{ text: 'code', level: 1 }, { text: '    code', level: 0 }]);
  });
});

describe('Color Change ▸ on a slide', () => {
  const make = (shape: Partial<Shape>) => {
    const deck = Deck.blank(new Doc());
    deck.attach();
    const doc = deck.docOf(0);
    let id = 0;
    doc.edit('draw', () => { id = doc.addShape({ kind: 'geo', geo: 'rect', x1: 100, y1: 100, x2: 180, y2: 140, ...shape } as Omit<Shape, 'id'>).id; });
    return { deck, doc, id };
  };
  it('colors the line of an open pen curve on the next keyframe, and does not fill it', () => {
    const { doc, id } = make({ geo: 'pen:0,0,0,0,0.5,1,0.5,1,0.5,1,1,0,1,0', filled: false, color: '#4472c4' });
    const part = slideParts(doc).find((p) => p.sel.shapes.has(id))!;
    doc.bulk(() => drawHeld(doc, [{ part, emph: { ...NO_EMPH, color: '#c00000' } }]));
    expect(doc.shapes.get(id)).toMatchObject({ color: '#c00000', filled: false });
  });
  it('gives a shape with no outline of its own none in the show either', () => {
    const shown = (shape: Partial<Shape>): Shape => {
      const { deck, doc, id } = make(shape);
      const f = new SlideFrames(deck.page(0), doc, [{ ...newAnim({ kind: 'shape', id }, 'colour'), color: '#c00000' }], 960, 540, 1, '#fff');
      drawn.docs.length = 0;
      f.draw(document.createElement('canvas').getContext('2d')!, 1);
      return drawn.docs.map((d) => d.shapes.get(id) as Shape).find((s) => s?.fillColor === '#c00000')!;
    };
    expect(shown({ filled: true, color: '#4472c4', fillColor: '#4472c4' })).toMatchObject({ color: '#c00000' });
    expect(shown({ filled: true, color: '#4472c4', fillColor: '#ffffff' })).toMatchObject({ color: '#4472c4' });
  });
});

describe('Check Accessibility ▸ a table cell with No Fill', () => {
  it('reads its text against what is behind the table, not its style’s fill', () => {
    const found = (noFill: boolean) => {
      const d = new Doc();
      // (Medium Style 2 fills its header row in the accent color, with white text: with No Fill that is white on the white page)
      d.edit('draw', () => d.addShape({ kind: 'table', x1: 0, y1: 0, x2: 100, y2: 40, table: { cols: [100], rows: [[{ runs: [{ text: 'Head' }], ...(noFill ? { noFill } : { fill: '#000000' }) }], [{ runs: [] }]], head: 1, lines: 'grid', style: 'pp-medium2-1' } as TableData }));
      return checkDrawing(d, {}).filter((i) => i.rule === 'contrast').map((i) => i.detail);
    };
    expect(found(false)).toEqual([]);
    expect(found(true)[0]).toMatch(/#ffffff on #ffffff/i);
  });
});

const N = paraFromStyle(newDocument().styles.Normal, {});
/** A document of these lines (a number: that object alone), each with its paragraph settings. */
function text(lines: [string | number, ParaStyle?][], objects: Record<number, unknown> = {}): DocText {
  const d = newDocument();
  const runs: TextRun[] = lines.flatMap(([l], i) => [...(i ? [{ text: '\n' }] : []), typeof l === 'number' ? objectRun(l, {}) : { ...runStyleOf(d.styles.Normal), text: l }]);
  return { ...d, runs, paras: lines.map(([, p]) => ({ ...N, ...p })), objects: objects as Record<number, DocObject> };
}
const soft = { soft: true };
const cells: TableData = { cols: [100], head: 0, rows: [[{ runs: [{ text: 'Cell' }] }]] };

describe('Document ▸ a style for a paragraph with a line break', () => {
  it('reaches all its lines when a text box in it holds a table', () => {
    const t = text([[2], ['next', soft], ['after']], { 2: { kind: 'textbox', w: 100, h: 50, runs: [objectRun(3, {})], paras: [{}] }, 3: { kind: 'table', table: cells } });
    expect(wholeLines(t, 1, 1)).toEqual([0, 1]);
    // (a table in the text itself is one of its own)
    expect(wholeLines(text([[3], ['next', soft]], { 3: { kind: 'table', table: cells } }), 1, 1)).toEqual([1, 1]);
  });
});

describe('Sort ▸ a line after a line break under a table', () => {
  it('is sorted on its own, and the table stays', () => {
    const t = text([['c'], [2], ['b', soft], ['a']], { 2: { kind: 'table', table: cells } });
    const got = sortParagraphs(t, 2, 3, { keys: [{ type: 'text' }] });
    expect(rt.plainText(got.runs).split('\n').map((l) => (/^[a-c]$/.test(l) ? l : 'table'))).toEqual(['c', 'table', 'a', 'b']);
  });
});

describe('Convert Text to Table ▸ a line after a line break', () => {
  it('has a row of its own under a table', () => {
    const got = textToTable(text([['a'], [2], ['b', soft]], { 2: { kind: 'table', table: cells } }), 0, 2, { sep: 'tab', width: 300 });
    const o = got.t.objects[got.id];
    if (o?.kind !== 'table') throw new Error('no table');
    expect(o.table.rows).toHaveLength(3);
    expect(rt.plainText(o.table.rows[2][0].runs)).toBe('b');
  });
  it('is counted with its paragraph in the window', async () => {
    const { dm, f } = await docMode({ runs: [{ text: 'a\tb\nc\td\ne\tf' }], paras: [{}, soft, {}] }, {});
    f.ed.select(0, f.ed.text.length);
    void (dm as unknown as { tables: { textToTableDialog(): Promise<void> } }).tables.textToTableDialog();
    // (a, b and c in one cell, d: three columns, as the table has)
    expect(document.querySelector<HTMLInputElement>('dialog [data-field="cols"] input')!.value).toBe('3');
    expect(document.querySelector('dialog:has([data-field="cols"])')!.outerHTML).toContain('2 paragraphs:');
  });
});
