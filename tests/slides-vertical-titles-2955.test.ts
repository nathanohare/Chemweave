// @vitest-environment jsdom
//
// Titles that run down or up: they stay on the slide, in their box, when a design with a band behind the title comes or goes, and when the
// slide master's title, which runs another way, is moved.
import { beforeEach, describe, expect, it } from 'vitest';
import { Doc, type Caption } from '../src/model';
import { Deck, decorShapes, defaultMaster, frameFields, textStyles, turnedRect } from '../src/deck/deck';
import { MASTER_PAGE } from '../src/deck/master-view';
import { SLIDE_TEMPLATES, applyTemplate } from '../src/deck/templates';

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
/** The title's text run another way in the same box: Text Direction, and the box dragged back to where it was. */
const turn = (host: Doc, dir: Dir) => {
  const c = title(host), r = box(host);
  const at = frameFields({ ph: 'title', x: r.x1, y: r.y1, w: r.x2 - r.x1, h: r.y2 - r.y1, justify: c.justify, vert: dir }, { ...textStyles(defaultMaster(), 'title-content'), ...host.textStyles });
  host.edit('Text Direction', () => host.updateCaption(c.id, { rot: undefined, dir: undefined, ...at }));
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
});
