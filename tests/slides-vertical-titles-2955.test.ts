// @vitest-environment jsdom
//
// Titles that run down or up: they stay on the slide, in their box, when a design with a band behind the title comes or goes, and when the
// slide master's title, which runs another way, is moved.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyBase, Doc, type Caption } from '../src/model';
import { slideOutline } from '../src/deck/outline';
import { layoutText, PPT_SINGLE } from '../src/text/layout';
import { turnAbout } from '../src/geom';
import { Deck, decorShapes, placeholderRect, turnedRect } from '../src/deck/deck';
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
  it('given its direction on its slide, follows its layout’s box and the master’s', () => {
    for (const where of ['title-content', MASTER_PAGE]) for (const [mine, theirs] of [['vert270', undefined], [undefined, 'vert']] as const) {
      const { host, d } = start();
      d.setLayout('title-content');
      host.edit('Type', () => host.updateCaption(title(host).id, { runs: [{ text: 'Results' }] }));
      if (theirs) { d.openMasterView('title-content'); d.go(page(d, where)); turn(host, theirs); d.closeMasterView(); }
      turn(host, mine);
      d.openMasterView('title-content');
      d.go(page(d, where));
      host.edit('Move', () => host.updateCaption(title(host).id, { x: title(host).x + 20, y: title(host).y + 40 }));
      const now = box(host);
      d.closeMasterView();
      expect([title(host).dir, title(host).rot ?? 0], `${where} ${mine}`).toEqual([mine, quarter(mine)]);
      near(box(host), now, `${where} ${mine}`);
    }
  });
  it('given its direction on its slide, goes to the title box of a deck it is pasted into', () => {
    const { host, d } = start(), { host: other, d: into } = start();
    d.setLayout('title-content');
    host.edit('Type', () => host.updateCaption(title(host).id, { runs: [{ text: 'Results' }] }));
    turn(host, 'vert270');
    into.openMasterView('title-content');
    other.edit('Move', () => other.updateCaption(title(other).id, { x: title(other).x + 20, y: title(other).y + 40 }));
    const now = box(other);
    into.closeMasterView();
    into.pasteSlides(d.copySlides());
    expect(title(other)).toMatchObject({ dir: 'vert270', rot: -90 });
    near(box(other), now);
  });
  it('two text boxes with different directions each keep theirs on another slide size', () => {
    const { host, d } = start();
    d.setLayout('two-content');
    const bodies = (doc: Doc) => [...doc.captions.values()].filter((c) => c.ph === 'body').sort((a, b) => turnedRect(a, doc.textStyles?.body).x1 - turnedRect(b, doc.textStyles?.body).x1);
    d.openMasterView('two-content');
    turn(host, 'vert', bodies(host)[0]);
    d.closeMasterView();
    expect(bodies(host).map((c) => c.dir)).toEqual(['vert', undefined]);
    for (const c of bodies(host)) host.edit('Type', () => host.updateCaption(c.id, { runs: [{ text: 'Yield' }] }));
    turn(host, undefined, bodies(host)[0]);
    turn(host, 'vert', bodies(host)[1]);
    d.setSize({ w: 720, h: 540 });
    expect(bodies(host).map((c) => c.dir)).toEqual([undefined, 'vert']);
  });
  it('by way of a layout without a title, takes the new layout’s direction', () => {
    const { host, d } = start();
    d.setLayout('title');
    host.edit('Type', () => host.updateCaption(title(host).id, { runs: [{ text: 'Results' }] }));
    d.openMasterView('title-content');
    turn(host, 'vert');
    d.closeMasterView();
    d.setLayout('blank');
    d.setLayout('title-content');
    expect(title(host)).toMatchObject({ dir: 'vert', rot: 90 });
  });
  it('set across on its slide and moved, stays across when a band design puts it on the band', () => {
    const { host, d } = start();
    d.setLayout('title-content');
    host.edit('Type', () => host.updateCaption(title(host).id, { runs: [{ text: 'Results' }] }));
    d.openMasterView('title-content');
    turn(host, 'vert');
    d.closeMasterView();
    turn(host, undefined);
    host.edit('Move', () => host.updateCaption(title(host).id, { y: title(host).y + 100 }));
    d.setMaster(applyTemplate(d.master, steel));
    expect([title(host).dir, title(host).rot, title(host).fit]).toEqual([undefined, undefined, 'shrink']);
  });
  it('tilted by hand, runs the other way about the same middle, with its tilt', () => {
    const { host, d } = start();
    d.setLayout('title-content');
    host.edit('Tilt', () => host.updateCaption(title(host).id, { rot: 5 }));
    const c = structuredClone(title(host));
    const middle = (q: Caption) => {
      const r = placeholderRect(q, host.textStyles?.title);
      return turnAbout({ x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 }, q, q.rot ?? 0);
    };
    turn(host, 'vert');
    expect(title(host)).toMatchObject({ dir: 'vert', rot: 95 });
    expect(title(host).boxH).toBeCloseTo(c.wrap!, 0);
    expect(middle(title(host)).x).toBeCloseTo(middle(c).x, 3);
    expect(middle(title(host)).y).toBeCloseTo(middle(c).y, 3);
    turn(host, undefined);
    expect(title(host).rot).toBe(5);
    expect(title(host).x).toBeCloseTo(c.x, 3);
  });
  for (const dir of ['vert', 'vert270'] as const) for (const design of [plain, steel]) it(`with a word longer than its box is high (${dir}, ${design.id}), is cut to its lines and stays on the slide`, () => {
    const { host, d } = start();
    d.setLayout('title-content');
    host.edit('Type', () => host.updateCaption(title(host).id, { runs: [{ text: 'CuCl' }, { text: '2', sub: true }, { text: ' synthesis' }] }));
    turn(host, dir);
    d.setMaster(applyTemplate(d.master, design));
    const c = title(host), base = host.textStyles!.title!, wide = (t: string, s: number) => t.length * 0.5 * s;
    const lay = layoutText({ ...c, runs: applyBase(c.runs, base), single: PPT_SINGLE }, base.size!, wide);
    expect(lay.lines.map((l) => l.pieces.map((p) => p.text).join('')).join('')).toBe('CuCl2 synthesis');
    for (const l of lay.lines) expect(l.pieces.reduce((n, p) => n + p.w, 0)).toBeLessThanOrEqual(c.wrap! + 0.01);
    for (const l of lay.lines) for (const p of l.pieces) for (const x of [p.x, p.x + p.w]) {
      const at = turnAbout({ x: c.x + x, y: c.y + l.y }, c, c.rot ?? 0);
      expect(at.y).toBeGreaterThanOrEqual(0);
      expect(at.y).toBeLessThanOrEqual(d.size.h);
      expect(at.x).toBeGreaterThanOrEqual(0);
      expect(at.x).toBeLessThanOrEqual(d.size.w);
    }
  });
  it('a word too long for a text box that runs across is left whole, as before', () => {
    const lay = layoutText({ runs: [{ text: 'synthesis' }], justify: 'left', wrap: 20, ph: 'title' }, 10, (t, s) => t.length * 0.5 * s);
    expect(lay.lines).toHaveLength(1);
  });
  for (const tilt of [0, 5, 180]) it(`two text boxes one over the other keep their places on another slide size when one runs up${tilt ? `, tilted ${tilt}°` : ''}`, () => {
    const { host, d } = start();
    d.setLayout('two-content');
    const bodies = () => [...host.captions.values()].filter((c) => c.ph === 'body');
    // (one over the other in the layout, and on the slide)
    d.openMasterView('two-content');
    const [a, b] = bodies(), w = a.wrap!;
    host.edit('Stack', () => {
      host.updateCaption(a.id, { x: 60, y: 130, wrap: w, boxH: 150 });
      host.updateCaption(b.id, { x: 60, y: 330, wrap: w, boxH: 150 });
    });
    d.closeMasterView();
    const [top, low] = bodies().sort((p, q) => p.y - q.y);
    host.edit('Type', () => { host.updateCaption(top.id, { runs: [{ text: 'Upper' }] }); host.updateCaption(low.id, { runs: [{ text: 'Lower' }] }); });
    turn(host, 'vert270', host.captions.get(top.id)!);
    if (tilt) {
      const c = host.captions.get(top.id)!, r = turnedRect(c, host.textStyles?.body), mid = { x: (r.x1 + r.x2) / 2, y: (r.y1 + r.y2) / 2 };
      host.edit('Rotate', () => host.updateCaption(c.id, { ...turnAbout(c, mid, tilt), rot: (c.rot ?? 0) + tilt }));
    }
    expect(slideOutline(host).body?.[0].text).toBe('Upper');
    d.setSize({ w: 720, h: 540 });
    const at = (t: string) => { const c = bodies().find((x) => x.runs[0]?.text === t)!; return turnedRect(c, host.textStyles?.body).y1; };
    expect(at('Upper')).toBeLessThan(at('Lower'));
  });
});
