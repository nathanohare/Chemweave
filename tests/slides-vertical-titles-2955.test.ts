// @vitest-environment jsdom
//
// Titles that run down or up: they stay on the slide, in their box, when a design with a band behind the title comes or goes, and when the
// slide master's title, which runs another way, is moved.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Doc, type Caption } from '../src/model';
import { Deck, decorShapes, turnedRect } from '../src/deck/deck';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { MASTER_PAGE } from '../src/deck/master-view';
import { SLIDE_TEMPLATES, applyTemplate } from '../src/deck/templates';

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
beforeEach(() => {
  // (no canvas in the test page: letters half an em wide)
  HTMLCanvasElement.prototype.getContext = (() => {
    const ctx: Record<string, unknown> = { font: '', measureText: (t: string) => ({ width: t.length * 0.5 * Number(/([\d.]+)px/.exec(String(ctx.font))?.[1] ?? 10) }) };
    return new Proxy(ctx, { get: (o, k: string) => (k in o ? o[k] : noop), set: (o, k: string, v) => { o[k] = v; return true; } });
  }) as never;
});

type Dir = 'vert' | 'vert270' | undefined;
const quarter = (dir: Dir): number => (dir === 'vert' ? 90 : dir === 'vert270' ? -90 : 0);
const title = (doc: Doc): Caption => [...doc.captions.values()].find((c) => c.ph === 'title')!;
const box = (doc: Doc) => turnedRect(title(doc), doc.textStyles?.title);
const start = () => { const host = new Doc(), d = Deck.blank(host); d.attach(); return { host, d }; };
let last: Editor | null = null;
afterEach(() => { if (last) last.paused = true; last = null; });
/** Home ▸ Text Direction on a placeholder, as the ribbon gives it. */
const turn = (host: Doc, dir: Dir, c: Caption = title(host)) => {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), pane = document.createElement('div');
  pane.append(scene, overlay);
  document.body.replaceChildren(pane);
  if (last) last.paused = true;
  last = new Editor(host, new Renderer(scene, overlay), pane);
  last.setTool('select');
  last.sel.captions = new Set([c.id]);
  expect(last.setTextBox({ kind: 'dir', dir })).toBe(true);
};
const page = (d: Deck, layout: string): number => d.slides.findIndex((s) => s.layout === layout);
const near = (a: { x1: number; y1: number; x2: number; y2: number }, b: typeof a, what = '') => (['x1', 'y1', 'x2', 'y2'] as const).forEach((k) => expect(a[k], `${what} ${k}`).toBeCloseTo(b[k], 0));
const steel = SLIDE_TEMPLATES.find((t) => t.id === 'steel-band')!;
const plain = SLIDE_TEMPLATES.find((t) => applyTemplate(Deck.blank(new Doc()).master, t).decor === 'none')!;

describe('a title that runs down or up', () => {
  for (const dir of ['vert', 'vert270'] as const) {
    it(`set so (${dir}) in its layout, stays in its box when a design with a band comes and goes`, () => {
      const { host, d } = start();
      d.addSlide('title-content');
      host.edit('Type', () => host.updateCaption(title(host).id, { runs: [{ text: 'Results' }] }));
      d.openMasterView('title-content');
      turn(host, dir);
      const was = box(host);
      d.closeMasterView();
      const k = page(d, 'title-content');
      near(box(d.docOf(k)), was, 'before');
      d.setMaster(applyTemplate(d.master, steel));
      expect(title(d.docOf(k))).toMatchObject({ dir, rot: quarter(dir), fit: 'shrink' });
      near(box(d.docOf(k)), was, 'band');
      const band = decorShapes(d.size, d.master, 'title-content')[0] as { y1: number; y2: number };
      expect(box(d.docOf(k)).y1).toBeGreaterThanOrEqual(band.y1 - 1);
      expect(box(d.docOf(k)).y2).toBeLessThanOrEqual(band.y2 + 1);
      d.setMaster(applyTemplate(d.master, plain));
      expect(title(d.docOf(k))).toMatchObject({ dir, rot: quarter(dir) });
      expect(title(d.docOf(k)).fit).toBeUndefined();
      near(box(d.docOf(k)), was, 'gone');
    });
    it(`set so (${dir}) in a layout, follows the master's title, which runs across, and keeps its direction`, () => {
      const { host, d } = start();
      d.openMasterView('title-content');
      turn(host, dir);
      const k = page(d, 'title-content');
      d.go(page(d, MASTER_PAGE));
      host.edit('Move', () => host.updateCaption(title(host).id, { x: title(host).x + 20, y: title(host).y + 40 }));
      expect(title(d.docOf(k))).toMatchObject({ dir, rot: quarter(dir) });
      near(box(d.docOf(k)), box(host));
    });
  }
  it('in the master only: a layout set across again stays across in the master’s new place', () => {
    const { host, d } = start();
    d.openMasterView('title-content');
    const k = page(d, 'title-content'), m = page(d, MASTER_PAGE);
    d.go(m);
    turn(host, 'vert');
    d.go(k);
    turn(host, undefined);
    d.go(m);
    host.edit('Move', () => host.updateCaption(title(host).id, { x: title(host).x + 20, y: title(host).y + 40 }));
    expect([title(d.docOf(k)).dir, title(d.docOf(k)).rot]).toEqual([undefined, undefined]);
    near(box(d.docOf(k)), box(host));
  });
  it('runs in the box where it stands, there and back, and Undo puts it back', () => {
    const { host, d } = start();
    d.setLayout('title-content');
    for (const text of ['', 'Results']) {
      host.edit('Type', () => host.updateCaption(title(host).id, { runs: text ? [{ text }] : [] }));
      const across = structuredClone(title(host)), was = box(host);
      turn(host, 'vert');
      near(box(host), was, 'down');
      turn(host, 'vert270');
      expect(title(host)).toMatchObject({ dir: 'vert270', rot: -90, runs: across.runs });
      near(box(host), was, 'up');
      turn(host, undefined);
      near(box(host), was, 'across');
      expect([title(host).dir, title(host).rot]).toEqual([undefined, undefined]);
      expect(title(host).x).toBeCloseTo(across.x, 3);
      expect(title(host).y).toBeCloseTo(across.y, 3);
      for (let i = 0; i < 3; i++) host.undo();
      expect(title(host)).toEqual(across);
    }
  });
  it('given its direction on its slide, keeps it with a band design and on another layout', () => {
    const { host, d } = start();
    d.setLayout('title-content');
    host.edit('Type', () => host.updateCaption(title(host).id, { runs: [{ text: 'Results' }] }));
    const was = box(host);
    turn(host, 'vert270');
    d.setMaster(applyTemplate(d.master, steel));
    expect(title(host)).toMatchObject({ dir: 'vert270', rot: -90, fit: 'shrink' });
    near(box(host), was, 'band');
    d.setMaster(applyTemplate(d.master, plain));
    d.setLayout('title');
    const { host: other, d: plainDeck } = start();
    plainDeck.setLayout('title');
    expect(title(host)).toMatchObject({ dir: 'vert270', rot: -90 });
    near(box(host), box(other), 'layout');
  });
  it('takes a layout’s direction when it has none of its own', () => {
    const { host, d } = start();
    d.setLayout('title');
    d.openMasterView('title-content');
    turn(host, 'vert');
    d.closeMasterView();
    d.setLayout('title-content');
    expect(title(host)).toMatchObject({ dir: 'vert', rot: 90 });
    d.setLayout('title');
    expect([title(host).dir, title(host).rot]).toEqual([undefined, undefined]);
  });
});
