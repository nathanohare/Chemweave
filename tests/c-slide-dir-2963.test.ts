// @vitest-environment jsdom
//
// Slides: a placeholder's text direction is remembered as its own when the slide gives it one, so
// that a change of layout or master keeps it (coordinators #2963). The PowerPoint files here are
// built in the tests themselves, written by this program and read back again (ECMA-376 Part 1,
// 19.3.1.36 ph and 21.1.2.1.1 bodyPr, named beside each test). Nothing in them was made by PowerPoint.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { Doc, type Caption } from '../src/model';
import { Deck } from '../src/deck/deck';
import { Editor } from '../src/editor/editor';
import { Renderer } from '../src/render/renderer';
import { writePptx, type DeckData, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';

window.requestAnimationFrame = () => 0;
const noop = () => undefined;
beforeEach(() => {
  HTMLCanvasElement.prototype.getContext = (() => {
    const ctx: Record<string, unknown> = { font: '', measureText: (t: string) => ({ width: t.length * 0.5 * Number(/([\d.]+)px/.exec(String(ctx.font))?.[1] ?? 10) }) };
    return new Proxy(ctx, { get: (o, k: string) => (k in o ? o[k] : noop), set: (o, k: string, v) => { o[k] = v; return true; } });
  }) as never;
});

type Dir = Caption['dir'];
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const S1 = 'ppt/slides/slide1.xml';
const title = (doc: Doc): Caption => [...doc.captions.values()].find((c) => c.ph === 'title')!;
const start = () => { const host = new Doc(), d = Deck.blank(host); d.attach(); return { host, d }; };
let last: Editor | null = null;
afterEach(() => { if (last) last.paused = true; last = null; });

/** Text Direction, as the person runs it on the selected placeholder. */
const setDir = (host: Doc, dir: Dir, c: Caption = title(host)) => {
  const scene = document.createElement('canvas'), overlay = document.createElement('canvas'), pane = document.createElement('div');
  pane.append(scene, overlay);
  document.body.replaceChildren(pane);
  if (last) last.paused = true;
  last = new Editor(host, new Renderer(scene, overlay), pane);
  last.setTool('select');
  last.sel.captions = new Set([c.id]);
  expect(last.setTextBox({ kind: 'dir', dir })).toBe(true);
};
/** A slide with a title that says something, on the layout named. */
const slideWithTitle = (layout: 'title-content' | 'title-only' = 'title-content') => {
  const { host, d } = start();
  d.setLayout(layout);
  host.edit('Type', () => host.updateCaption(title(host).id, { runs: [{ text: 'Results' }] }));
  return { host, d };
};
/** The same layout with its title running down, set in Slide Master view. */
const layoutDown = (host: Doc, d: Deck, layout: 'title-content' | 'title-only' = 'title-content') => {
  d.openMasterView(layout);
  setDir(host, 'vert');
  d.closeMasterView();
  d.setLayout(layout);
};
const write = (doc: Doc, master: DeckData['master'], layout: DeckData['slides'][number]['layout']) =>
  writePptx({ size: Deck.blank(new Doc()).size, master, slides: [{ id: 1, layout, doc, notes: '' }] } as DeckData, opts);
const bodyPr = (bytes: Uint8Array) => /<a:bodyPr[^>]*>/.exec(strFromU8(unzipSync(bytes)[S1]))![0];

describe('a direction set on the slide is the placeholder’s own', () => {
  it('keeps a title turned down through a layout with no title and back', () => {
    const { host, d } = slideWithTitle();
    setDir(host, 'vert');
    expect(title(host).ownDir).toBe(true);
    d.setLayout('blank');
    d.setLayout('title-content');
    expect(title(host).dir).toBe('vert');
    expect(title(host).rot).toBe(90);
  });

  it('keeps a title set across on a layout whose title runs down', () => {
    const { host, d } = slideWithTitle();
    layoutDown(host, d);
    expect(title(host).dir).toBe('vert');
    setDir(host, undefined);
    expect(title(host).dir).toBe(undefined);
    expect(title(host).ownDir).toBe(true);
    d.setLayout('blank');
    d.setLayout('title-content');
    expect(title(host).dir).toBe(undefined);
    expect(title(host).rot).toBe(undefined);
  });

  it('keeps a title set across when its layout is changed to another whose title runs down', () => {
    const { host, d } = slideWithTitle();
    layoutDown(host, d);
    setDir(host, undefined);
    d.setLayout('title-only');
    expect(title(host).dir).toBe(undefined);
    d.setLayout('title-content');
    expect(title(host).dir).toBe(undefined);
  });

  it('marks a placeholder given again the direction it has already', () => {
    const { host, d } = slideWithTitle();
    layoutDown(host, d);
    expect(title(host).ownDir).toBe(undefined);
    setDir(host, 'vert');
    expect(title(host).ownDir).toBe(true);
    d.setLayout('blank');
    d.setLayout('title-content');
    expect(title(host).dir).toBe('vert');
  });

  it('leaves a placeholder that was never set following its layout', () => {
    const { host, d } = slideWithTitle();
    expect(title(host).dir).toBe(undefined);
    layoutDown(host, d);
    expect(title(host).ownDir).toBe(undefined);
    expect(title(host).dir).toBe('vert');
  });
});

describe('PowerPoint files say which direction is the placeholder’s own', () => {
  // 21.1.2.1.1 bodyPr (vert), 19.3.1.36 ph: a shape's own bodyPr overrides the layout's
  it('writes vert on a title whose direction is its own, layout or no layout', async () => {
    const { host, d } = slideWithTitle();
    layoutDown(host, d);
    setDir(host, 'vert');
    const own = await write(host, d.master, 'title-content');
    expect(bodyPr(own)).toContain('vert="vert"');
  });

  it('leaves vert out of a title that follows its layout', async () => {
    const { host, d } = slideWithTitle();
    layoutDown(host, d);
    const follows = await write(host, d.master, 'title-content');
    expect(bodyPr(follows)).not.toContain('vert=');
  });

  it('writes horz on a title set across on a layout whose title runs down', async () => {
    const { host, d } = slideWithTitle();
    layoutDown(host, d);
    setDir(host, undefined);
    const across = await write(host, d.master, 'title-content');
    expect(bodyPr(across)).toContain('vert="horz"');
  });

  it('reads a direction on the slide itself as the placeholder’s own, and the layout’s as not', async () => {
    const { host, d } = slideWithTitle();
    layoutDown(host, d);
    setDir(host, 'vert');
    const got = readPptx(await write(host, d.master, 'title-content'));
    const back = new Doc();
    back.style = { ...got.master.drawing };
    back.restoreContents(got.slides[0].contents);
    expect(title(back).dir).toBe('vert');
    expect(title(back).ownDir).toBe(true);

    const { host: h2, d: d2 } = slideWithTitle();
    layoutDown(h2, d2);
    const plain = readPptx(await write(h2, d2.master, 'title-content'));
    const kept = new Doc();
    kept.style = { ...plain.master.drawing };
    kept.restoreContents(plain.slides[0].contents);
    expect(title(kept).dir).toBe('vert');
    expect(title(kept).ownDir).toBe(undefined);
  });
});
