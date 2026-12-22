// @vitest-environment jsdom
//
// Document mode on the screen, from the review of its layout: figures in a text box are drawn with
// it and picked in it, and a header's floating figures stay whole while the header is typed into.

import { describe, expect, it } from 'vitest';
import { docMode } from './doc-mode-harness';
import { newDocument, objectRun, type DocObject, type DocText, type Float } from '../src/document/document';
import { revText } from '../src/document/revisions';
import * as rt from '../src/richtext';
import type { DocView } from '../src/ui/doc-view';

type Private = {
  view: DocView;
  startBox(id: number): boolean;
  startHf(page: number, kind: 'header' | 'footer'): boolean;
  pointerDown(e: unknown): void;
  pickedObject(): number | null;
};
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
// (a frame round the picture shows where the screen draws it)
const framed = (w: number, h: number, more: object = {}): DocObject => ({ kind: 'picture', src: PNG, w, h, px: { w: 1, h: 1 }, look: { frame: 1 }, ...more });

/** What the screen draws: each rectangle traced, and each area filled, in order. */
function drawn(view: DocView): { k: string; at: number[]; shows: (x: number, y: number) => boolean }[] {
  const out: { k: string; at: number[]; shows: (x: number, y: number) => boolean }[] = [];
  const noop = () => undefined;
  // (the clips in force, each a path of rectangles, to tell where a thing drawn shows)
  let path: number[][] = [], clips: number[][][] = [];
  const kept: number[][][][] = [];
  const ctx = new Proxy({}, {
    get: (_t, k) => (k === 'measureText' ? (s: string) => ({ width: s.length * 5, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 })
      : k === 'getTransform' ? () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })
      : k === 'createLinearGradient' || k === 'createPattern' || k === 'createRadialGradient' ? () => ({ addColorStop: noop })
      : k === 'beginPath' ? () => { path = []; }
      : k === 'save' ? () => { kept.push(clips); }
      : k === 'restore' ? () => { clips = kept.pop() ?? []; }
      : k === 'clip' ? () => { clips = [...clips, path]; }
      : k === 'rect' || k === 'fillRect' ? (...at: number[]) => {
        const now = clips;
        out.push({ k, at, shows: (x, y) => now.every((c) => c.some((r) => x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3])) });
        if (k === 'rect') path.push(at);
      }
      : noop),
    set: () => true,
  });
  const v = view as unknown as { canvas: HTMLCanvasElement; w: number; h: number; paint(): void };
  (v.canvas as unknown as { getContext: () => unknown }).getContext = () => ctx;
  v.w = 2000; v.h = 2000;
  v.paint();
  return out;
}
const near = (at: number[], o: { x: number; y: number; w: number; h: number }) => [o.x, o.y, o.w, o.h].every((x, i) => Math.abs(x - at[i]) < 0.01);

const boxDoc = (wrap: Float['wrap'] = 'square'): Partial<DocText> => ({
  runs: [objectRun(1), { text: 'Body text' }], paras: [{}],
  objects: {
    1: { kind: 'textbox', runs: [objectRun(2), { text: '\nFigure 1. Setup' }], paras: [{}, {}], w: 150, float: { wrap, x: 20, y: 20 } },
    2: framed(100, 60),
  },
});

describe('figures in a text box on the screen', () => {
  it('are drawn once, inside the box, in front of the text or behind it', async () => {
    for (const wrap of ['square', 'behind'] as const) {
      const { dm, f } = await docMode(boxDoc(wrap));
      const o = f.layout().objects.find((x) => x.id === 2);
      expect(o).toBeDefined();
      expect(drawn((dm as never as Private).view).filter((d) => d.k === 'rect' && near(d.at, o!))).toHaveLength(1);
    }
  }, 60000);

  it('are picked by a click while the box is typed into', async () => {
    const { dm, f } = await docMode(boxDoc());
    const p = dm as never as Private;
    const s = p.view.scroller;
    for (const k of ['clientWidth', 'clientHeight']) Object.defineProperty(s, k, { value: 2000, configurable: true });
    s.setPointerCapture = () => undefined;
    const o = f.layout().objects.find((x) => x.id === 2);
    expect(o).toBeDefined();
    p.view.toDoc = () => ({ x: o!.x + 50, y: o!.y + 30 });
    p.view.zoom = 1;
    p.startBox(1);
    p.pointerDown({ button: 0, clientX: 100, clientY: 100, pointerId: 1, pointerType: 'mouse', preventDefault() {}, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false });
    expect(f.box?.id).toBe(1);
    expect(p.pickedObject()).toBe(2);
    // and its size changes in one step of Undo, the box's text left as it was
    dm.setScale(2, 0.5);
    expect(f.layout().objects.find((x) => x.id === 2)!.w).toBeCloseTo(50, 3);
    expect(rt.plainText((f.t.objects[1] as { runs: never }).runs)).toContain('Figure 1');
    dm.run('undo');
    expect(f.layout().objects.find((x) => x.id === 2)!.w).toBeCloseTo(100, 3);
  }, 60000);
});

describe('Review > Show Markup', () => {
  it('lists the reviewers whose changes are only in a cell, box, note or header', async () => {
    const d = newDocument();
    const by = (who: string) => ({ text: 'new', rev: revText({ kind: 'ins', author: who, date: '2026-10-14T21:00:00Z' }) });
    const { dm } = await docMode({
      runs: [by('First'), objectRun(1), objectRun(2), { text: '\n' }, objectRun(3)], paras: [{}, {}],
      hf: { ...d.hf, bodies: { header: { runs: [by('Fifth')] } } },
      objects: {
        1: { kind: 'textbox', runs: [by('Second')], w: 100, float: { wrap: 'square', x: 0, y: 0 } },
        2: { kind: 'note', runs: [by('Third')] } as DocObject,
        3: { kind: 'table', table: { cols: [100], rows: [[{ runs: [by('Fourth')] }]] } } as DocObject,
      },
    });
    (dm as never as { showMarkupMenu(x: number, y: number): void }).showMarkupMenu(0, 0);
    for (const who of ['First', 'Second', 'Third', 'Fourth', 'Fifth']) expect(document.body.textContent).toContain(who);
  }, 60000);
});

describe('Wrap Text for a figure in a text box or note', () => {
  it('leaves it in its line, with no step of Undo', async () => {
    const note = { runs: [{ text: 'Text' }, objectRun(1)], paras: [{}], objects: { 1: { kind: 'note', runs: [objectRun(2)] } as DocObject, 2: framed(100, 60) } };
    for (const d of [boxDoc(), note]) {
      const { dm, f } = await docMode(d);
      const was = f.t;
      dm.setWrap(2, 'square');
      expect(f.t).toBe(was);
    }
  }, 60000);
});

describe('figures floating in a header on the screen', () => {
  it('are drawn at their place, and over the faded text while the header is typed into', async () => {
    const d = newDocument();
    const { dm, f } = await docMode({
      runs: [{ text: 'Body' }], paras: [{}],
      hf: { ...d.hf, bodies: { header: { runs: [objectRun(1), { text: 'Example Lab' }] } } },
      objects: { 1: framed(120, 150, { float: { wrap: 'front', x: 0, y: 10, align: 'right', yFrom: 'page' } }) },
    });
    const p = dm as never as Private;
    const pg = f.layout().pages[0];
    // (half the frame's point round it)
    const spot = { x: pg.x + pg.w - pg.setup.right - 120.5, y: pg.top + 10.5, w: 120, h: 150 };
    expect(drawn(p.view).filter((x) => x.k === 'rect' && near(x.at, spot))).toHaveLength(1);
    p.startHf(0, 'header');
    const got = drawn(p.view);
    // the last thing filled across the page's text is the fade, and the figure comes after it
    const fade = got.findIndex((x) => x.k === 'fillRect' && x.at[2] === pg.w && x.at[1] > pg.top + 1 && x.at[3] > 300);
    expect(fade).toBeGreaterThan(-1);
    expect(got.findIndex((x, i) => i > fade && x.k === 'rect' && near(x.at, spot))).toBeGreaterThan(fade);
    // and once at each place, beside the header's text and over the page's (a see-through one would come out darker)
    const y0 = got[fade].at[1];
    expect(y0).toBeGreaterThan(spot.y);
    for (const y of [y0 - 5, y0 + 5]) expect(got.filter((x) => x.k === 'rect' && near(x.at, spot) && x.shows(spot.x + 60, y))).toHaveLength(1);
  }, 60000);
});
