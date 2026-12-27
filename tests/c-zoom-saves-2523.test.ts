// @vitest-environment jsdom
// Slides: a zoom inside a zoomed slide saved from Slide Master view, a zoom a trigger has moved, and what a save waits for
// (coordinators #2523). What is expected is what each command says it does; no chemistry values.
import { afterEach, describe, expect, it, vi } from 'vitest';

/** What a slide is painted as here: its number and its zooms' pictures. */
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (c: { said?: string }, _w: number, _h: number, _d: number, page: { index: number }, doc: { shapes: Map<number, { src?: string; zoom?: object }>; captions: Map<number, { runs: { text: string }[] }> }) => {
    c.said = `${page.index}${[...doc.captions.values()].map((x) => x.runs.map((r) => r.text).join('')).join('')}(${[...doc.shapes.values()].filter((s) => s.zoom).map((s) => atob(s.src!.split(',')[1])).join('')})`;
    return { x: 0, y: 0, k: 1 };
  },
}));
vi.mock('../src/render/canvas-url', async (orig) => ({ ...(await orig<typeof import('../src/render/canvas-url')>()), canvasPngUrl: (c: { said?: string }) => `data:image/png;base64,${btoa(c.said ?? '')}` }));
vi.mock('../src/render/images', async (orig) => ({ ...(await orig<typeof import('../src/render/images')>()), imageLoading: () => false, picturesDecoded: async () => undefined }));

import { Doc } from '../src/model';
import { newAnim } from '../src/deck/animation';
import { Deck } from '../src/deck/deck';
import { Player } from '../src/deck/playback';
import * as Z from '../src/deck/zoom';
import { newDocument } from '../src/document/document';
import { setStereoEngine } from '../src/chem/off-screen-stereo';
import { pptxOptionsWith } from '../src/io/office-options';
import { Workspace } from '../src/workspace';

// (jsdom has no canvas: one that draws nothing, so the slide's animated parts are made)
const noop = () => undefined;
const ctx = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : k === 'measureText' ? () => ({ width: 10 }) : noop), set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

const src = (text: string) => `data:image/png;base64,${btoa(text)}`;
const text = (d: Deck, i: number) => atob(Z.zoomsOn(d.docOf(i))[0].src!.split(',')[1]);
/** Slide 1 zooms to slide 2, which zooms to slide 3; all zooms' pictures are old. */
function threeSlides(): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  d.setLayout('blank');
  d.addSlide('blank');
  d.addSlide('blank');
  for (const [on, to] of [[0, 1], [1, 2]]) d.docOf(on).edit('Zoom', () => { d.docOf(on).addShape({ kind: 'picture', x1: 0, y1: 0, x2: 10, y2: 10, src: src('old'), link: `#slide=${d.slides[to].id}`, zoom: {} } as never); });
  d.docOf(2).edit('Text', () => { d.docOf(2).addCaption({ x: 10, y: 10, runs: [{ text: 'New' }], justify: 'left' }); });
  d.go(0);
  return d;
}

describe('A zoom to a slide with a zoom of its own, saved from Slide Master view', () => {
  it('shows that slide with its zoom as it is now', async () => {
    const d = threeSlides();
    d.openMasterView();
    // (a change in the view: saved as Close Master View would make it)
    d.host.edit('Box', () => { d.host.addShape({ kind: 'rect', x1: 10, y1: 10, x2: 60, y2: 60 } as never); });
    await Z.zoomsReady(d);
    // (as a save does)
    expect(d.asSaved(() => { Z.refreshZooms(d); return [text(d, 0), text(d, 1)]; })).toEqual(['1(2New())', '2New()']);
    expect(d.inMasterView).toBe(true);
    d.closeMasterView();
    // (closed as the app does)
    Z.refreshZooms(d);
    expect([d.slides.length, text(d, 1)]).toEqual([3, '2New()']);
  });
  it('leaves the slides and the undo steps as they were, whatever changed in the view', async () => {
    for (const change of ['box', 'background', 'none'] as const) {
      const d = threeSlides(), was = [text(d, 0), text(d, 1)];
      d.openMasterView();
      if (change === 'box') d.host.edit('Box', () => { d.host.addShape({ kind: 'rect', x1: 10, y1: 10, x2: 60, y2: 60 } as never); });
      if (change === 'background') d.setMaster({ ...d.master, background: '#ffeecc' } as never);
      await Z.zoomsReady(d);
      expect(d.asSaved(() => { Z.refreshZooms(d); return text(d, 0); }), change).toBe('1(2New())');
      expect(d.asSaved(() => [text(d, 0), text(d, 1)]), change).toEqual(was);
      d.closeMasterView();
      expect([text(d, 0), text(d, 1)], change).toEqual(was);
      if (change === 'none') continue;
      expect(d.undo(), change).toBe(true);
      expect([text(d, 0), text(d, 1)], change).toEqual(was);
    }
  });
  it('is not a change to undo', async () => {
    const d = threeSlides(), edits = d.edits;
    d.openMasterView();
    await Z.zoomsReady(d);
    expect(d.edits).toBe(edits);
  });
});

describe('Zoom Out to a zoom that a trigger has moved', () => {
  it('goes to the place it was moved to', () => {
    const d = Deck.blank(new Doc());
    d.attach();
    d.setLayout('blank');
    let id = 0, button = 0;
    d.host.edit('Zoom', () => {
      id = d.host.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 200, y2: 150, src: src('old'), link: '#slide=2', zoom: {} } as never).id;
      button = d.host.addShape({ kind: 'rect', x1: 100, y1: 300, x2: 200, y2: 350, filled: true } as never).id;
    });
    // (its motion path goes right half the 960 pt slide: 480 pt)
    d.slides[0].anims = [{ ...newAnim({ kind: 'shape', id }, 'path'), path: 'M 0 0 L 0.5 0 E', trigger: { kind: 'shape', id: button } }];
    d.addSlide('blank');
    d.go(0);
    const p = new Player(document.createElement('canvas'), d);
    p.resize(960, 540, 1);
    p.show(1);
    const back = (fired?: [string, number][]) => {
      p.zoom(0, { x1: 0, y1: 0, x2: 1, y2: 1 }, true, id, { done: 0, ...(fired ? { fired } : {}) });
      return (p as unknown as { moving: { zoom: { rect: { x1: number; x2: number } } } }).moving.zoom.rect;
    };
    expect(back().x1).toBeCloseTo(100, 6);
    const moved = back([[`shape ${button}`, 1]]);
    expect([moved.x1, moved.x2].map(Math.round)).toEqual([580, 680]);
    p.stop();
  });
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
/** A workspace with a presentation of three slides, slide 1 zooming to slide 2 and that to slide 3. */
function saving() {
  const ws = new Workspace(new Doc(), {
    leave: () => {}, enter: () => {}, changed: () => {}, flash: () => {}, measure: (t: string, s: number) => t.length * s * 0.5,
    pptx: pptxOptionsWith({ png: async () => PNG, svgToPng: async () => PNG, chemdraw: () => false }),
    sheets: { read: async () => { throw new Error('no'); }, write: async () => '' },
    documents: { read: async () => ({ doc: newDocument(), warnings: [] }), write: async () => new Uint8Array() },
  } as never);
  const tab = ws.newSlides(), d = tab.deck!;
  d.addSlide('blank');
  d.addSlide('blank');
  for (const [on, to] of [[0, 1], [1, 2]]) d.docOf(on).edit('Zoom', () => { d.docOf(on).addShape({ kind: 'picture', x1: 0, y1: 0, x2: 10, y2: 10, src: src('old'), link: `#slide=${d.slides[to].id}`, zoom: {} } as never); });
  return { ws, tab, d };
}

describe('Saving a presentation with zooms', () => {
  afterEach(() => { setStereoEngine(null); vi.restoreAllMocks(); });
  it('waits for the stereo labels before the zooms are drawn again', async () => {
    const { ws, tab, d } = saving();
    // (the zoom inside a zoomed slide is still the old one when the labels are asked for)
    const seen: string[] = [];
    vi.spyOn(ws, 'labelsReady').mockImplementation(async () => { seen.push(text(d, 1)); return true; });
    await ws.encode(tab, 'Show.pptx');
    expect(seen[0]).toBe('old');
    expect(text(d, 1)).toMatch(/^2/);
  });
  /** One stereocenter with its label shown, on slide 3; the engine is asked about each drawing once. */
  const withCenter = (d: Deck) => {
    const asked: string[] = [];
    const engine: Parameters<typeof setStereoEngine>[0] = async (jobs) => jobs.map((j) => { asked.push(JSON.stringify(j)); return { ok: true, atoms: [[0, 'S']], bonds: [] }; });
    d.docOf(2).edit('Draw', () => {
      const c = d.docOf(2).addAtom(100, 100, 6, { showStereo: true }).id;
      d.docOf(2).addBond(c, d.docOf(2).addAtom(114, 100, 17).id, 1, 'wedge');
      d.docOf(2).addBond(c, d.docOf(2).addAtom(93, 112, 6).id);
      d.docOf(2).addBond(c, d.docOf(2).addAtom(93, 88, 9).id);
    });
    setStereoEngine(engine);
    return asked;
  };
  it('has the labels worked out as the drawing style picked in Slide Master view draws them', async () => {
    const { ws, tab, d } = saving();
    withCenter(d);
    d.openMasterView();
    d.setDrawingStyle({ ...d.master.drawing, bondLength: d.master.drawing.bondLength / 2 }, 'restyle');
    await ws.labelsReady(tab);
    // (as the save paints them, with nothing left to ask)
    expect(d.asSaved(() => [...d.docOf(2).atoms.values()].map((a) => d.docOf(2).stereo?.atom(a.id) ?? '')[0])).toBe('S');
  });
  it('asks again for the labels of what was drawn while the pictures loaded', async () => {
    const { ws, tab } = saving();
    let n = 0;
    vi.spyOn(ws, 'labelsReady').mockImplementation(async () => ++n === 1);
    expect((await ws.encode(tab, 'Show.pptx')).note).toMatch(/labels could not be calculated/);
  });
});
