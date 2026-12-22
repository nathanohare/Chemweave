// @vitest-environment jsdom
// R/S and E/Z labels of drawings not in the window: how often the engine is asked and pictures are
// painted, what a slide show draws, and what is said when labels are left out.
//
// Expected labels, from PubChem: L-alanine is (2S)-2-aminopropanoic acid (CID 5950,
// https://pubchem.ncbi.nlm.nih.gov/compound/5950). Elsewhere the engine is a stand-in that answers
// "S" for the first atom, as only the counts matter.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Labelled = { stereo: { atom(id: number): string | null | undefined } | null; atoms: Map<number, { showStereo?: boolean }> };
const drawn = vi.hoisted(() => ({ slides: [] as { i: number; label: unknown }[], parts: [] as unknown[], bitmaps: 0, now: 0 }));
const labelOf = vi.hoisted(() => (doc: Labelled): unknown => { for (const [id, a] of doc.atoms) if (a.showStereo) return doc.stereo?.atom(id) ?? null; return undefined; });
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => false, invoke: async () => { throw new Error('no'); } }));
vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (c: HTMLCanvasElement, w: number, h: number, _dpr: number, page: { index: number }, doc: Labelled) => { c.width = w; c.height = h; drawn.now += 3; drawn.slides.push({ i: page.index, label: labelOf(doc) }); return { x: 0, y: 0, k: 1 }; },
  drawDrawing: (_c: unknown, doc: Labelled) => { drawn.parts.push(labelOf(doc)); },
}));
vi.mock('../src/render/picture', async (orig) => ({
  ...(await orig<typeof import('../src/render/picture')>()),
  pictureCanvas: () => { drawn.bitmaps++; return { canvas: { width: 1, height: 1 }, dpi: 72 }; },
}));

import { Doc } from '../src/model';
import { ACS_1996 } from '../src/style';
import { STEREO_LEFT_OUT, STEREO_WAIT_MS, askStereo, onStereoWorkedOut, setStereoEngine, stereoReady } from '../src/chem/off-screen-stereo';
import { LiveStereo, type StereoJob, type StereoRunner } from '../src/chem/live-stereo';
import { Deck } from '../src/deck/deck';
import { Player } from '../src/deck/playback';
import { newAnim } from '../src/deck/animation';
import { Turner } from '../src/deck/turn-render';
import { axisView } from '../src/deck/turn3d';
import { deckData, deckFromData } from '../src/deck/show-link';
import { SlideList } from '../src/ui/slide-list';
import { labelledPaint, repaintWhenLabels } from '../src/ui/labelled-paint';
import { FigurePictures } from '../src/document/figures';
import { StructurePictures } from '../src/ui/structure-pictures';
import { Workbook } from '../src/sheet/workbook';
import { recordPicture } from '../src/render/picture';
import { writeBatchItem } from '../src/io/batch-convert';
import { drawingSvgToShare, unlabeledNote } from '../src/io/clipboard';
import { writeDrawing } from '../src/cli/ops';

/** L-Alanine with its label shown; `isotope` makes each a question of its own. Gives its stereocenter, its first atom. */
function alanine(doc: Doc, x = 100, isotope?: number): number {
  let id = 0;
  doc.bulk(() => {
    const c = doc.addAtom(x, 100, 6, { showStereo: true, ...(isotope ? { isotope } : {}) });
    const me = doc.addAtom(x - 12.5, 92.8), n = doc.addAtom(x, 114.4, 7), acid = doc.addAtom(x + 12.5, 92.8);
    const o = doc.addAtom(x + 12.5, 78.4, 8), oh = doc.addAtom(x + 25, 100, 8);
    doc.addBond(c.id, me.id); doc.addBond(c.id, n.id, 1, 'wedge'); doc.addBond(c.id, acid.id);
    doc.addBond(acid.id, o.id, 2); doc.addBond(acid.id, oh.id);
    id = c.id;
  });
  return id;
}
const S: StereoRunner = async (jobs) => { sizes.push(jobs.length); return jobs.map(() => ({ ok: true, atoms: [[0, 'S']], bonds: [] })); };
let sizes: number[] = [];
const asked = () => sizes.reduce((a, b) => a + b, 0);
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

// (before anything here has written a file or set an engine)
describe('the command line', () => {
  it('draws labels in what it reads or measures before it has written anything', async () => {
    const doc = new Doc();
    const c = alanine(doc);
    expect(doc.stereo).not.toBeNull();
    recordPicture(doc);
    await vi.waitFor(() => expect(doc.stereo!.atom(c)).toBe('S'), { timeout: 20000 });
  }, 30000);
});

describe('with an engine', () => {
  const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
  beforeEach(() => {
    sizes = []; drawn.slides.length = 0; drawn.parts.length = 0; drawn.bitmaps = 0;
    setStereoEngine(S);
  });
  afterEach(() => { setStereoEngine(null); vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); });
  const canvases = () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ctx) as never);
    (Element.prototype as { scrollIntoView: () => void }).scrollIntoView = () => {};
  };
  function deckOf(n: number): Deck {
    const d = Deck.blank(new Doc());
    d.attach();
    for (let i = 0; i < n; i++) { if (i) d.addSlide('blank'); alanine(d.docOf(d.index), 100, i + 1); }
    d.go(0);
    return d;
  }

  it('the slide list paints each slide twice at most, however many answers the labels come in', async () => {
    canvases();
    vi.useFakeTimers();
    vi.spyOn(performance, 'now').mockImplementation(() => drawn.now);
    const n = 120, deck = deckOf(n);
    const el = document.createElement('div');
    document.body.append(el);
    const no = () => {};
    const list = new SlideList(el, { go: no, remove: no, duplicate: no, add: no, copy: no, cut: no, paste: no, menu: no });
    // (as the app hears it)
    const stop = onStereoWorkedOut(() => (list.labelsCame ?? list.refreshAll).call(list));
    drawn.slides.length = 0;
    list.show(deck);
    await vi.advanceTimersByTimeAsync(20000);
    stop();
    expect(drawn.slides.length).toBeLessThanOrEqual(2 * n);
    const last = new Map(drawn.slides.map((x) => [x.i, x.label]));
    expect([...last.values()].filter((l) => l === 'S')).toHaveLength(n);
  });

  it('a list of pictures paints again only those whose labels came', async () => {
    vi.useFakeTimers();
    const docs = Array.from({ length: 30 }, (_, i) => { const d = new Doc(); if (i % 3 === 0) alanine(d, 100, i + 1); return d; });
    const paints: number[] = [];
    const all = docs.map((d, i) => labelledPaint(() => d, () => { paints.push(i); recordPicture(d); }));
    let open = true;
    const stop = repaintWhenLabels(() => open, () => all);
    for (const p of all) p();
    await vi.advanceTimersByTimeAsync(1000);
    expect(paints).toHaveLength(40);
    expect(paints.slice(30)).toEqual([0, 3, 6, 9, 12, 15, 18, 21, 24, 27]);
    open = false;
    alanine(docs[1], 100, 99); recordPicture(docs[1]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(paints).toHaveLength(40);
    stop();
  });

  it('a show draws the labels of the slide in the window on a part that moves by itself', () => {
    canvases();
    const deck = deckOf(1), host = deck.docOf(0), center = [...host.atoms.keys()][0];
    host.stereo = { atom: (id) => (id === center ? 'S' : null), bond: () => null, version: 1 };
    deck.slides[0].anims = [newAnim({ kind: 'atom', id: center }, 'fade')];
    const p = new Player(document.createElement('canvas'), deck);
    p.resize(320, 180, 1);
    p.show(0);
    expect(drawn.parts).toEqual(['S']);
    expect(sizes).toEqual([]);
  });

  it('a show under way takes the labels that come, its transition going on from where it was', async () => {
    canvases();
    vi.useFakeTimers();
    const deck = deckOf(2);
    deck.slides[1].transition = { kind: 'push', dur: 5 };
    const p = new Player(document.createElement('canvas'), deck);
    p.resize(320, 180, 1);
    p.show(0);
    p.show(1, { transition: true });
    const m = (p as unknown as { moving: { kind: string; t0: number; to: unknown } }).moving, t0 = m.t0, to = m.to;
    expect(drawn.slides.at(-1)).toEqual({ i: 1, label: null });
    await vi.advanceTimersByTimeAsync(500);
    p.labelsCame();
    expect(drawn.slides.at(-1)).toEqual({ i: 1, label: 'S' });
    expect((p as unknown as { moving: unknown }).moving).toBe(m);
    expect([m.t0, m.to]).toEqual([t0, to]);
    // (nothing new: nothing painted)
    const before = drawn.slides.length;
    p.labelsCame();
    expect(drawn.slides).toHaveLength(before);
    p.stop();
  });

  it("the audience's window, which has no engine, is sent the labels", async () => {
    const deck = deckOf(2);
    await stereoReady(deck.slides.map((_, i) => deck.docOf(i)));
    const data = structuredClone(deckData(deck));
    setStereoEngine(null);
    const there = deckFromData(data);
    expect(there.slides.map((_, i) => labelOf(there.docOf(i) as unknown as Labelled))).toEqual(['S', 'S']);
  });

  it('a turn in 3-D asks the engine once, not for each frame', async () => {
    const base = new Doc();
    const c = alanine(base);
    const turner = new Turner(base);
    for (let k = 0; k < 30; k++) { recordPicture(turner.at(axisView('y', 3 * k))); await flush(); }
    expect(asked()).toBe(1);
    expect(turner.at(axisView('x', 40)).stereo!.atom(c)).toBe('S');
  });

  it('many structures are asked for some at a time, each part known as it comes, and waited for while answers come', async () => {
    vi.useFakeTimers();
    const docs = Array.from({ length: 400 }, (_, i) => { const d = new Doc(); alanine(d, 100, i + 1); return d; });
    setStereoEngine(async (jobs: StereoJob[]) => { await new Promise((r) => setTimeout(r, STEREO_WAIT_MS * 0.8)); return S(jobs); });
    let done: boolean | null = null;
    void stereoReady(docs).then((r) => { done = r; });
    await vi.advanceTimersByTimeAsync(STEREO_WAIT_MS);
    expect(docs[0].stereo!.settled).toBe(true);
    expect(docs[399].stereo!.settled).toBe(false);
    expect(done).toBeNull();
    await vi.advanceTimersByTimeAsync(STEREO_WAIT_MS * 2);
    expect(done).toBe(true);
    expect(sizes).toEqual([150, 150, 100]);
  });

  it('a wait with a limit (a show starting) ends there, and does not count the engine as stuck', async () => {
    vi.useFakeTimers();
    setStereoEngine(async (jobs) => { await new Promise((r) => setTimeout(r, 3000)); return S(jobs); });
    const d = new Doc();
    alanine(d);
    const short = stereoReady([d], 1500);
    await vi.advanceTimersByTimeAsync(1500);
    expect(await short).toBe(false);
    const long = stereoReady([d]);
    await vi.advanceTimersByTimeAsync(1500);
    expect(await long).toBe(true);
  });

  it('an engine that answers the window late is waited for again by the next save', async () => {
    vi.useFakeTimers();
    let slow = STEREO_WAIT_MS + 1000;
    setStereoEngine(async (jobs) => { await new Promise((r) => setTimeout(r, slow)); return S(jobs); });
    const d = new Doc();
    const c = alanine(d);
    d.stereo = new LiveStereo(d, askStereo);
    const first = stereoReady([d]);
    await vi.advanceTimersByTimeAsync(STEREO_WAIT_MS);
    expect(await first).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    slow = 100;
    d.edit('label', () => d.updateAtom(c, { isotope: 13 }));
    const next = stereoReady([d]);
    await vi.advanceTimersByTimeAsync(100);
    expect(await next).toBe(true);
  });

  it("the window's labels are left out, not old, when the engine fails on an edit", async () => {
    const d = new Doc();
    const c = alanine(d);
    let broken = false;
    setStereoEngine(async (jobs) => { if (broken) throw new Error('stopped'); return S(jobs); });
    d.stereo = new LiveStereo(d, askStereo);
    expect(await stereoReady([d])).toBe(true);
    broken = true;
    d.edit('label', () => d.updateAtom(c, { isotope: 13 }));
    expect(await stereoReady([d])).toBe(false);
    broken = false;
    expect(await stereoReady([d])).toBe(true);
  });

  it('drawing a slide of many structures while the engine is out looks each up a few times, not once for every atom', async () => {
    const n = 60, d = new Doc();
    for (let i = 0; i < n; i++) alanine(d, 100 + 60 * i, i + 1);
    setStereoEngine(async () => { throw new Error('stopped'); });
    recordPicture(d);
    await flush();
    const get = vi.spyOn(Map.prototype, 'get');
    for (const id of d.atoms.keys()) d.stereo!.atom(id);
    const looks = get.mock.calls.filter(([k]) => typeof k === 'string' && k.includes('V2000')).length;
    get.mockRestore();
    expect(looks).toBeLessThanOrEqual(2 * n);
  });

  it('a document laid out again before its labels are known is laid out once more when they are', () => {
    const d = new Doc();
    alanine(d);
    const pics = new FigurePictures(), c = d.contents();
    pics.record(c, ACS_1996);
    expect(pics.takeLoadingSeen()).toBe(true);
    pics.record(c, ACS_1996);
    expect(pics.takeLoadingSeen()).toBe(true);
  });

  it('a bitmap of a figure or a cell is made once with its labels, and again only when they come', async () => {
    const d = new Doc();
    alanine(d);
    const c = d.contents();
    const book = new Workbook();
    book.sheet.setStructure(0, 0, c);
    const st = book.sheet.cell(0, 0)!.structure!;
    for (const bitmap of [
      () => new FigurePictures(), () => new StructurePictures(() => ACS_1996),
    ].map((make) => { const p = make(); return (k = true) => (p instanceof FigurePictures ? p.bitmap(c, ACS_1996, 1, k) : p.bitmap(st, 1, k)); })) {
      setStereoEngine(S);
      drawn.bitmaps = 0;
      expect(bitmap(false)).toBeNull();
      const plain = bitmap();
      expect(bitmap()).toBe(plain);
      await flush();
      const labelled = bitmap();
      expect(labelled).not.toBe(plain);
      expect(bitmap()).toBe(labelled);
      expect(drawn.bitmaps).toBe(2);
    }
    // (known before the first bitmap of it: the first is the only one)
    for (const p of [new FigurePictures()]) {
      drawn.bitmaps = 0;
      p.bitmap(c, ACS_1996, 1, true); p.bitmap(c, ACS_1996, 1, true);
      expect(drawn.bitmaps).toBe(1);
    }
    const cells = new StructurePictures(() => ACS_1996);
    drawn.bitmaps = 0;
    cells.bitmap(st, 1, true); cells.bitmap(st, 1, true);
    expect(drawn.bitmaps).toBe(1);
  });

  describe('labels that could not be worked out are said to be left out', () => {
    const broken = () => { const doc = new Doc(); alanine(doc); setStereoEngine(async () => { throw new Error('stopped'); }); return doc; };
    it('by Batch Convert', async () => {
      const notes: string[] = [];
      await writeBatchItem({ name: 'x', doc: broken() }, 'svg', 300, false, undefined, notes);
      expect(notes).toEqual([STEREO_LEFT_OUT]);
      // (a molfile has none)
      await writeBatchItem({ name: 'x', doc: broken() }, 'mol', 300, false, undefined, notes);
      expect(notes).toHaveLength(1);
    });
    it('by the command line', async () => {
      expect((await writeDrawing({ name: 'x', doc: broken() }, 'svg')).notes).toEqual([STEREO_LEFT_OUT]);
    });
    it('by Copy as SVG', async () => {
      expect(unlabeledNote((await drawingSvgToShare(broken(), null))!)).toBe(` ${STEREO_LEFT_OUT}`);
    });
  });
});
