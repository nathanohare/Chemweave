// @vitest-environment jsdom
//
// [A] batch 1311: slide show lows (Presentation and Design). Each test fails before its fix. Only
// slide geometry is checked (points on a 960 × 540 slide), no chemistry values.
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/deck/slide-view', async (orig) => ({
  ...(await orig<typeof import('../src/deck/slide-view')>()),
  paintSlide: (c: HTMLCanvasElement, w: number, h: number, dpr: number, p: { size: { w: number; h: number } }) => {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    const k = Math.min(w / p.size.w, h / p.size.h);
    return { x: (w - p.size.w * k) / 2, y: (h - p.size.h * k) / 2, k };
  },
  drawDrawing: () => undefined,
  drawCanvasUnder: () => undefined,
  drawScreen: () => undefined,
  drawKeyTitle: () => undefined,
}));
// (the Keep Ink? question answers Keep at once)
vi.mock('../src/ui/present', async (orig) => ({ ...(await orig<typeof import('../src/ui/present')>()), askKeepInk: () => Promise.resolve(true) }));

import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { SlideFrames } from '../src/deck/playback';
import { newAnim } from '../src/deck/animation';
import { ShowInk, type Stroke } from '../src/ui/show-ink';
import { PresenterView } from '../src/ui/presenter-view';

const noop = () => undefined;
const ctx = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' ? () => ({ addColorStop: noop }) : k === 'measureText' ? () => ({ width: 10 }) : noop), set: () => true });
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

function deckOf(n: number): Deck {
  const d = Deck.blank(new Doc());
  d.attach();
  for (let i = 1; i < n; i++) d.addSlide('blank');
  d.go(0);
  return d;
}

/** A slide with a linked rectangle at 100..400 × 100..200 and `over` put on top of it. */
function linkUnder(over: object) {
  const d = deckOf(1);
  const doc = d.docOf(0);
  let top = 0;
  doc.edit('s', () => {
    doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 400, y2: 200, filled: true, link: 'https://example.org/' } as never);
    top = doc.addShape({ x1: 100, y1: 100, x2: 400, y2: 200, ...over } as never).id;
  });
  return { d, doc, top };
}

describe('Slide show ▸ a link under a picture', () => {
  it('opens through the clipped corners of a picture with rounded corners, not through its middle', () => {
    // (rounded corners of radius half the shorter side: 50 pt on a 300 × 100 picture)
    const { d, doc } = linkUnder({ kind: 'picture', src: '', look: { round: 0.5 } });
    const f = new SlideFrames(d.page(0), doc, [], 960, 540, 1, '#fff');
    expect(f.shapeActionAt(102, 102, 0)?.link).toBe('https://example.org/');
    expect(f.shapeActionAt(398, 198, 0)?.link).toBe('https://example.org/');
    expect(f.shapeActionAt(250, 150, 0)).toBeNull();
    // (a straight edge between the corners is the picture's)
    expect(f.shapeActionAt(250, 101, 0)).toBeNull();
  });

  it('opens through the corners of a picture cut to an oval', () => {
    const { d, doc } = linkUnder({ kind: 'picture', src: '', fx: { shape: 'ellipse' } });
    const f = new SlideFrames(d.page(0), doc, [], 960, 540, 1, '#fff');
    expect(f.shapeActionAt(102, 102, 0)?.link).toBe('https://example.org/');
    expect(f.shapeActionAt(250, 150, 0)).toBeNull();
  });

  it('opens through the clear corner of a flipped picture cut to a right triangle, where it shows clear', () => {
    // (the right triangle fills the lower left of its box; flipped across, the lower right)
    const { d, doc } = linkUnder({ kind: 'picture', src: '', fx: { shape: 'rtTriangle' }, flipH: true });
    const f = new SlideFrames(d.page(0), doc, [], 960, 540, 1, '#fff');
    expect(f.shapeActionAt(110, 190, 0)?.link).toBe('https://example.org/');
    expect(f.shapeActionAt(390, 190, 0)).toBeNull();
  });

  it('is covered by the whole box of an equation, which is drawn from its data and not cut to a shape', () => {
    const { d, doc } = linkUnder({ kind: 'picture', src: '', fx: { shape: 'ellipse' }, math: { tex: 'E = mc^2', size: 18 } });
    const f = new SlideFrames(d.page(0), doc, [], 960, 540, 1, '#fff');
    expect(f.shapeActionAt(102, 102, 0)).toBeNull();
  });

  it('is covered by a picture whose shape transparency is set, which is not drawn on a picture', () => {
    // (only Picture Format's Transparency, the effects' alpha, makes a picture see-through)
    const { d, doc } = linkUnder({ kind: 'picture', src: '', transparency: 1 });
    const f = new SlideFrames(d.page(0), doc, [], 960, 540, 1, '#fff');
    expect(f.shapeActionAt(250, 150, 0)).toBeNull();
  });
});

describe('Slide show ▸ a shape moved away by its animation', () => {
  it('no longer covers a link where it was, and covers it where it went', () => {
    const { d, doc, top } = linkUnder({ kind: 'rect', filled: true });
    // a motion path straight down a quarter of the slide (135 pt on a 540 pt slide)
    const a = { ...newAnim({ kind: 'shape', id: top }, 'path'), path: 'M 0 0 L 0 0.25 E' };
    const f = new SlideFrames(d.page(0), doc, [a], 960, 540, 1, '#fff');
    // before the click: the filled rectangle is over the link
    expect(f.shapeActionAt(250, 150, 0)).toBeNull();
    // after it: the link where the rectangle was is clear
    expect(f.shapeActionAt(250, 150, 1)?.link).toBe('https://example.org/');
  });

  it('keeps its own link with it', () => {
    const d = deckOf(1);
    const doc = d.docOf(0);
    let id = 0;
    doc.edit('s', () => { id = doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 150, filled: true, link: 'https://example.org/' } as never).id; });
    const a = { ...newAnim({ kind: 'shape', id }, 'path'), path: 'M 0 0 L 0.5 0 E' };
    const f = new SlideFrames(d.page(0), doc, [a], 960, 540, 1, '#fff');
    // (moved right half the slide: 480 pt)
    expect(f.shapeActionAt(150, 125, 1)).toBeNull();
    expect(f.shapeActionAt(630, 125, 1)?.link).toBe('https://example.org/');
  });

  it('gives the box where it went, which a zoom grows from', () => {
    const d = deckOf(1);
    const doc = d.docOf(0);
    let id = 0;
    doc.edit('s', () => { id = doc.addShape({ kind: 'rect', x1: 100, y1: 100, x2: 200, y2: 150, filled: true, link: 'https://example.org/' } as never).id; });
    const a = { ...newAnim({ kind: 'shape', id }, 'path'), path: 'M 0 0 L 0.5 0 E' };
    const f = new SlideFrames(d.page(0), doc, [a], 960, 540, 1, '#fff');
    // (moved right half the slide, 480 pt, on a canvas of 1 pixel a point)
    const r = f.shapeActionAt(630, 125, 1)!.rect;
    expect([r.x1, r.y1, r.x2, r.y2].map((v) => Math.round(v))).toEqual([580, 100, 680, 150]);
  });
});

describe('Slide show ▸ ink', () => {
  function ink() {
    const root = document.createElement('div');
    const canvas = document.createElement('canvas');
    root.append(canvas);
    document.body.append(root);
    const i = new ShowInk(root, canvas, { slide: () => 0, place: () => ({ x: 0, y: 0, k: 1 }) }, false);
    const overlay = root.querySelector<HTMLCanvasElement>('canvas.show-ink')!;
    const at = (type: string, x: number, y = 5, pointerId = 1, pointerType = 'touch') => {
      const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: 1 });
      Object.defineProperty(e, 'pointerId', { value: pointerId });
      Object.defineProperty(e, 'pointerType', { value: pointerType });
      return e;
    };
    return { i, overlay, at };
  }

  it('keeps a stroke still being drawn when the show ends', () => {
    const t = ink();
    t.i.use('pen');
    t.overlay.dispatchEvent(t.at('pointerdown', 5));
    t.overlay.dispatchEvent(t.at('pointermove', 40));
    t.i.remove();
    expect(t.i.any).toBe(true);
    expect(t.i.all().get(0)?.length).toBe(1);
  });

  it('keeps a stroke still being drawn when the show in Presenter View ends', async () => {
    const t = ink();
    t.i.use('pen');
    t.overlay.dispatchEvent(t.at('pointerdown', 5));
    t.overlay.dispatchEvent(t.at('pointermove', 40));
    // (a Presenter View with a show, without its windows)
    let kept: Map<number, Stroke[]> | null = null;
    const pv = Object.create(PresenterView.prototype) as PresenterView;
    Object.assign(pv, {
      deck: deckOf(1), root: document.createElement('div'), ink: t.i, player: null, link: null, audienceWin: null,
      sizer: { disconnect: () => undefined }, keyHandler: () => undefined, tick: 0, asked: Promise.resolve(),
      onEnd: () => undefined, onKeepInk: (m: Map<number, Stroke[]>) => { kept = m; }, fullscreen: () => Promise.resolve(),
    });
    await pv.finish();
    expect(kept).not.toBeNull();
    expect(kept!.get(0)?.length).toBe(1);
  });

  it('a pen put down while a touch draws takes over, the touch being a hand resting on the screen', () => {
    const t = ink();
    t.i.use('pen');
    // (the hand lands first and drags a little)
    t.overlay.dispatchEvent(t.at('pointerdown', 5, 80, 1, 'touch'));
    t.overlay.dispatchEvent(t.at('pointermove', 40, 80, 1, 'touch'));
    t.overlay.dispatchEvent(t.at('pointerdown', 5, 5, 2, 'pen'));
    t.overlay.dispatchEvent(t.at('pointermove', 60, 5, 2, 'pen'));
    t.overlay.dispatchEvent(t.at('pointermove', 50, 80, 1, 'touch'));
    t.overlay.dispatchEvent(t.at('pointerup', 60, 5, 2, 'pen'));
    const strokes = t.i.all().get(0)!;
    expect(strokes.length).toBe(1);
    expect(strokes[0].pts.every((p) => p.y === 5)).toBe(true);
  });

  it('a pointer that loses its capture without a pointerup ends its stroke, so another pointer can draw', () => {
    const t = ink();
    t.i.use('pen');
    t.overlay.dispatchEvent(t.at('pointerdown', 5, 5, 1));
    t.overlay.dispatchEvent(t.at('pointermove', 40, 5, 1));
    // (the first finger's pointerup never comes: only its capture goes)
    t.overlay.dispatchEvent(t.at('lostpointercapture', 40, 5, 1));
    t.overlay.dispatchEvent(t.at('pointerdown', 5, 80, 2));
    t.overlay.dispatchEvent(t.at('pointermove', 60, 80, 2));
    t.overlay.dispatchEvent(t.at('pointerup', 60, 80, 2));
    const strokes = t.i.all().get(0)!;
    expect(strokes.length).toBe(2);
    expect(strokes[1].pts.every((p) => p.y === 80)).toBe(true);
  });

  it('a second finger does not replace the stroke the first is drawing', () => {
    const t = ink();
    t.i.use('pen');
    t.overlay.dispatchEvent(t.at('pointerdown', 5, 5, 1));
    t.overlay.dispatchEvent(t.at('pointermove', 40, 5, 1));
    // a second touch lands, moves and lifts while the first is still down
    t.overlay.dispatchEvent(t.at('pointerdown', 5, 80, 2));
    t.overlay.dispatchEvent(t.at('pointermove', 60, 80, 2));
    t.overlay.dispatchEvent(t.at('pointerup', 60, 80, 2));
    t.overlay.dispatchEvent(t.at('pointermove', 80, 5, 1));
    t.overlay.dispatchEvent(t.at('pointerup', 80, 5, 1));
    const strokes = t.i.all().get(0)!;
    expect(strokes.length).toBe(1);
    expect(strokes[0].pts.every((p) => p.y === 5)).toBe(true);
    expect(strokes[0].pts.at(-1)!.x).toBe(80);
  });
});

describe('Slide show ▸ a text box with one paragraph moved by its animation', () => {
  it('keeps a link in another paragraph where that paragraph still shows', () => {
    const d = deckOf(1);
    const doc = d.docOf(0);
    let id = 0;
    doc.edit('s', () => { id = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'One\n' }, { text: 'Two', link: 'https://example.org/' }], justify: 'left' }).id; });
    // only the first paragraph goes right half the slide (480 pt); the second, with the link, stays
    const a = { ...newAnim({ kind: 'caption', id, para: 0 }, 'path'), path: 'M 0 0 L 0.5 0 E' };
    const f = new SlideFrames(d.page(0), doc, [a], 960, 540, 1, '#fff');
    expect(f.linkAt(100, 118, 0)).toBe('https://example.org/');
    expect(f.linkAt(100, 118, 1)).toBe('https://example.org/');
    // (and the first paragraph is clicked where it went, not where it was)
    expect(f.textAt(580, 95, () => true, 1)?.id).toBe(id);
    expect(f.textAt(100, 95, () => true, 1)).toBeNull();
  });
});

describe('Slide show ▸ a text box played a paragraph at a time, spun as a whole', () => {
  it('turns each paragraph about the whole box\'s middle, as it is drawn and clicked', () => {
    const d = deckOf(1);
    const doc = d.docOf(0);
    let id = 0;
    doc.edit('s', () => { id = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'One\nTwo\nThree' }], justify: 'left' }).id; });
    // the first paragraph comes in on a click, then the whole box turns a quarter turn on the next
    const inFirst = newAnim({ kind: 'caption', id, para: 0 }, 'fade');
    const spin = { ...newAnim({ kind: 'caption', id }, 'spin'), turn: 90 };
    const f = new SlideFrames(d.page(0), doc, [inFirst, spin], 960, 540, 1, '#fff');
    const inner = f as unknown as { layers: { part: { para?: number }; box: { x1: number; y1: number; x2: number; y2: number } }[]; unmovedParas(id: number, p: { x: number; y: number }, done: number): { q: { x: number; y: number }; para?: number }[] };
    const boxes = inner.layers.filter((l) => l.part.para !== undefined).map((l) => l.box);
    expect(boxes.length).toBe(3);
    const C = { x: (Math.min(...boxes.map((b) => b.x1)) + Math.max(...boxes.map((b) => b.x2))) / 2, y: (Math.min(...boxes.map((b) => b.y1)) + Math.max(...boxes.map((b) => b.y2))) / 2 };
    const b0 = inner.layers.find((l) => l.part.para === 0)!.box;
    const c0 = { x: (b0.x1 + b0.x2) / 2, y: (b0.y1 + b0.y2) / 2 };
    // the first paragraph's middle turned a quarter turn clockwise (y down) about the whole box's middle
    const p = { x: C.x - (c0.y - C.y), y: C.y + (c0.x - C.x) };
    const back = inner.unmovedParas(id, p, 2).find((x) => x.para === 0)!.q;
    expect(back.x).toBeCloseTo(c0.x, 6);
    expect(back.y).toBeCloseTo(c0.y, 6);
  });
});

describe('Slide show ▸ a paragraph grown or turned with its whole text box and on its own', () => {
  type P = { x: number; y: number };
  type Inner = { layers: { canvas: HTMLCanvasElement; part: { para?: number }; box: { x1: number; y1: number; x2: number; y2: number } }[]; unmovedParas(id: number, p: P, done: number): { q: P; para?: number }[] };

  /** Where draw() paints a point of the slide's layers: each paragraph's transform when its layer is drawn. */
  function drawnAt(f: SlideFrames, done: number): ((q: P) => P)[] {
    let m = [1, 0, 0, 1, 0, 0];
    const kept: number[][] = [], out = new Map<unknown, number[]>();
    const by = ([a, b, c, d, e, g]: number[]) => { const [A, B, C, D, E, G] = m; m = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * g + E, B * e + D * g + G]; };
    const pen: Record<string, unknown> = {
      globalAlpha: 1, save: () => kept.push(m), restore: () => { m = kept.pop()!; },
      setTransform: (...t: number[]) => { m = t; }, translate: (x: number, y: number) => by([1, 0, 0, 1, x, y]), scale: (x: number, y: number) => by([x, 0, 0, y, 0, 0]),
      rotate: (r: number) => by([Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0]),
      beginPath: noop, rect: noop, clip: noop, drawImage: (c: unknown) => { out.set(c, m); },
    };
    f.draw(pen as unknown as CanvasRenderingContext2D, done);
    return (f as unknown as Inner).layers.filter((l) => l.part.para !== undefined).map((l) => {
      const [a, b, c, d, e, g] = out.get(l.canvas)!;
      return (q: P) => ({ x: a * q.x + c * q.y + e, y: b * q.x + d * q.y + g });
    });
  }

  const quarter = (q: P, c: P): P => ({ x: c.x - (q.y - c.y), y: c.y + (q.x - c.x) });
  const grow2 = (q: P, c: P): P => ({ x: c.x + 2 * (q.x - c.x), y: c.y + 2 * (q.y - c.y) });

  // (shown at 960 × 540 on a slide of that size: a pixel is a point)
  function box(anims: (id: number) => ReturnType<typeof newAnim>[]) {
    const d = deckOf(1);
    const doc = d.docOf(0);
    let id = 0;
    doc.edit('s', () => { id = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'One\nTwo\nThree' }], justify: 'left' }).id; });
    const f = new SlideFrames(d.page(0), doc, anims(id), 960, 540, 1, '#fff');
    const boxes = (f as unknown as Inner).layers.filter((l) => l.part.para !== undefined).map((l) => l.box);
    expect(boxes.length).toBe(3);
    const mid = (b: typeof boxes): P => ({ x: (Math.min(...b.map((v) => v.x1)) + Math.max(...b.map((v) => v.x2))) / 2, y: (Math.min(...b.map((v) => v.y1)) + Math.max(...b.map((v) => v.y2))) / 2 });
    return { id, f, whole: mid(boxes), own: boxes.map((b) => mid([b])) };
  }
  const near = (a: P, b: P) => { expect(a.x).toBeCloseTo(b.x, 6); expect(a.y).toBeCloseTo(b.y, 6); };

  it('draws every paragraph turned about the whole box\'s middle by an effect on the whole box', () => {
    const { f, whole, own } = box((id) => [newAnim({ kind: 'caption', id, para: 0 }, 'fade'), { ...newAnim({ kind: 'caption', id }, 'spin'), turn: 90 }]);
    const at = drawnAt(f, 2);
    own.forEach((c, i) => {
      for (const q of [c, { x: c.x + 7, y: c.y - 3 }]) near(at[i](q), quarter(q, whole));
    });
  });

  it('puts the paragraph\'s own effect about its own middle and the box\'s about the box\'s, in either order, as it is drawn and clicked', () => {
    for (const ownFirst of [true, false]) {
      const { id, f, whole, own } = box((cap) => {
        const mine = { ...newAnim({ kind: 'caption', id: cap, para: 0 }, 'grow'), scale: 2 };
        const all = { ...newAnim({ kind: 'caption', id: cap }, 'spin'), turn: 90 };
        return ownFirst ? [mine, all] : [all, mine];
      });
      const at = drawnAt(f, 2), q = { x: own[0].x + 7, y: own[0].y - 3 };
      // the first: twice its size about its own middle, and turned with the box; the others only turned with the box
      near(at[0](q), quarter(grow2(q, own[0]), whole));
      near(at[1](own[1]), quarter(own[1], whole));
      near(at[2](own[2]), quarter(own[2], whole));
      // and a click there is on that point of the first paragraph
      near((f as unknown as Inner).unmovedParas(id, quarter(grow2(q, own[0]), whole), 2).find((x) => x.para === 0)!.q, q);
    }
  });
});

describe('Slide show ▸ a text box played a paragraph at a time and as a whole', () => {
  it('plays an effect on the whole box too, on every paragraph', () => {
    const d = deckOf(1);
    const doc = d.docOf(0);
    let id = 0;
    doc.edit('s', () => { id = doc.addCaption({ x: 100, y: 100, runs: [{ text: 'One\nTwo' }], justify: 'left' }).id; });
    // the first paragraph comes in on a click, then the whole box goes out on the next
    const inFirst = { ...newAnim({ kind: 'caption', id, para: 0 }, 'fade') };
    const outAll = { ...newAnim({ kind: 'caption', id }, 'fade', true) };
    const f = new SlideFrames(d.page(0), doc, [inFirst, outAll], 960, 540, 1, '#fff');
    expect(f.stepCount).toBe(2);
    // (both paragraphs go out together, in the one click)
    expect(f.steps[1].items.map((x) => x.anim.target.para).sort()).toEqual([0, 1]);
    expect(f.steps[1].items.every((x) => x.start === f.steps[1].items[0].start)).toBe(true);
  });
});

describe('Slide show ▸ emphasis with a delay in one click', () => {
  it('ends with the same colour once the click has played as while it played', async () => {
    const { partStates, slideParts } = await import('../src/deck/animation');
    const doc = new Doc();
    let id = 0;
    doc.edit('s', () => { id = doc.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, filled: true } as never).id; });
    // (no source needed: colours and times are the test's own) red after a 1 s delay, then blue With it at once
    const red = { ...newAnim({ kind: 'shape', id }, 'colour'), color: '#ff0000', delay: 1 };
    const blue = { ...newAnim({ kind: 'shape', id }, 'colour'), color: '#0000ff', start: 'with' as const };
    const parts = slideParts(doc);
    const colour = (done: number, t: number) => [...partStates(parts, [red, blue], done, t).values()].find((s) => s.emph)?.emph?.color;
    expect(colour(0, 100)).toBe('#ff0000');
    expect(colour(1, -1)).toBe('#ff0000');
  });
});

describe('Design ▸ an energy diagram with a drawn structure on a slide resized with Maximize or Ensure Fit', () => {
  it('draws its structure once again afterwards, not a second copy', async () => {
    const { ENERGY_DEFAULTS, ENERGY_PRESETS, putEnergy } = await import('../src/design/energy');
    const { plainMeasure } = await import('../src/chem/reaction');
    const d = deckOf(1);
    const doc = d.docOf(0);
    // ethanol, CH3CH2OH, drawn for the diagram's middle level
    const t = new Doc();
    t.edit('d', () => {
      const a = t.addAtom(0, 0), b = t.addAtom(26, -15), o = t.addAtom(52, 0, 8, { label: 'OH' });
      t.addBond(a.id, b.id, 1); t.addBond(b.id, o.id, 1);
    });
    const base = { ...ENERGY_DEFAULTS, ...ENERGY_PRESETS.find((p) => p.id === 'one-step')!.data, w: 200, h: 140 };
    const data = { ...base, paths: [{ ...base.paths[0], points: base.paths[0].points.map((q, i) => (i === 1 ? { ...q, drawn: t.contents() } : q)) }] };
    const frame = doc.edit('e', () => putEnergy(doc, plainMeasure(doc), data, { x: 100, y: 100 }));
    expect(doc.atoms.size).toBe(3);
    // (half the size, Ensure Fit: everything scaled by one half)
    d.setSize({ w: d.size.w / 2, h: d.size.h / 2 }, 'fit');
    const after = d.docOf(0);
    expect(after.atoms.size).toBe(3);
    // the diagram drawn again from its numbers (as the Energy Diagram window's OK does), where its plot now is
    const s = after.shapes.get(frame)!, mg = s.energy!.margins!;
    after.edit('re', () => putEnergy(after, plainMeasure(after), s.energy!, { x: Math.min(s.x1, s.x2) + mg.l, y: Math.min(s.y1, s.y2) + mg.t }, frame));
    expect(after.atoms.size).toBe(3);
  });
});

describe('Design ▸ an energy diagram whose drawn structure has a caption and widths of its own, on a slide resized with Ensure Fit', () => {
  it('keeps that structure scaled as a whole, so it is drawn once again afterwards', async () => {
    const { ENERGY_DEFAULTS, ENERGY_PRESETS, putEnergy } = await import('../src/design/energy');
    const { plainMeasure } = await import('../src/chem/reaction');
    const d = deckOf(1);
    const doc = d.docOf(0);
    // ethanol, CH3CH2OH, with a bold bond of its own width and a caption under it
    const t = new Doc();
    t.edit('d', () => {
      const a = t.addAtom(0, 0), b = t.addAtom(26, -15), o = t.addAtom(52, 0, 8, { label: 'OH' });
      t.addBond(a.id, b.id, 1); t.updateBond(t.addBond(b.id, o.id, 1).id, { boldWidth: 4 });
      t.addCaption({ x: 0, y: 60, runs: [{ text: 'ethanol' }] });
    });
    const base = { ...ENERGY_DEFAULTS, ...ENERGY_PRESETS.find((p) => p.id === 'one-step')!.data, w: 200, h: 140 };
    const data = { ...base, paths: [{ ...base.paths[0], points: base.paths[0].points.map((q, i) => (i === 1 ? { ...q, drawn: t.contents() } : q)) }] };
    const frame = doc.edit('e', () => putEnergy(doc, plainMeasure(doc), data, { x: 100, y: 100 }));
    expect(doc.atoms.size).toBe(3);
    // (half the size, Ensure Fit: everything scaled by one half)
    d.setSize({ w: d.size.w / 2, h: d.size.h / 2 }, 'fit');
    const after = d.docOf(0);
    const s = after.shapes.get(frame)!, mg = s.energy!.margins!;
    const kept = s.energy!.paths[0].points[1].drawn!;
    // the caption and the bond's own width go with the atoms, scaled by one half
    expect(kept.captions[0].y).toBeCloseTo(30);
    expect(kept.bonds.find((b) => b.boldWidth !== undefined)!.boldWidth).toBeCloseTo(2);
    after.edit('re', () => putEnergy(after, plainMeasure(after), s.energy!, { x: Math.min(s.x1, s.x2) + mg.l, y: Math.min(s.y1, s.y2) + mg.t }, frame));
    expect(after.atoms.size).toBe(3);
  });
});

describe('Design ▸ an energy diagram with line widths of its own, on a slide resized with Ensure Fit', () => {
  it('keeps those widths scaled with it, so it is drawn again at the size it now is', async () => {
    const { ENERGY_DEFAULTS, ENERGY_PRESETS, putEnergy } = await import('../src/design/energy');
    const { plainMeasure } = await import('../src/chem/reaction');
    const d = deckOf(1);
    const doc = d.docOf(0);
    const base = { ...ENERGY_DEFAULTS, ...ENERGY_PRESETS.find((p) => p.id === 'one-step')!.data, w: 200, h: 140 };
    const data = { ...base, look: { ...base.look, levelWidth: 4, joinWidth: 2, axisWidth: 1.5, border: '#000000', borderWidth: 3, labelSize: 12 } };
    const frame = doc.edit('e', () => putEnergy(doc, plainMeasure(doc), data, { x: 100, y: 100 }));
    // (half the size, Ensure Fit: everything scaled by one half, but text keeps its size)
    d.setSize({ w: d.size.w / 2, h: d.size.h / 2 }, 'fit');
    const look = d.docOf(0).shapes.get(frame)!.energy!.look!;
    expect(look.levelWidth).toBeCloseTo(2);
    expect(look.joinWidth).toBeCloseTo(1);
    expect(look.axisWidth).toBeCloseTo(0.75);
    expect(look.borderWidth).toBeCloseTo(1.5);
    expect(look.labelSize).toBe(12);
  });
});

describe('Slides ▸ a canvas slide pasted into a presentation of another size', () => {
  it('keeps its camera on the drawing, which is moved to the middle of the new slide', () => {
    // (no source needed: sizes in points, 4:3 into 16:9)
    const from = Deck.blank(new Doc());
    from.setSize({ w: 720, h: 540 });
    from.slides[0].canvas = { keys: [{ id: 1, x: 100, y: 50, zoom: 1 }, { id: 2, x: 400, y: 300, zoom: 1.5 }] };
    const doc = from.docOf(0);
    doc.edit('a', () => doc.addShape({ kind: 'rect', x1: 400, y1: 300, x2: 500, y2: 400, filled: true } as never));
    const to = deckOf(1);
    expect(to.size).toEqual({ w: 960, h: 540 });
    to.pasteSlides(from.copySlides([0]), false, 0);
    const pasted = to.slides[1];
    const rect = [...to.docOf(1).shapes.values()].find((s) => s.kind === 'rect')!;
    // the drawing moved right by half the difference in width, 120 pt
    expect(rect.x1).toBeCloseTo(520, 6);
    // each keyframe's middle moved with it, and still takes in as much of the drawing
    const mid = (k: { x: number; y: number; zoom: number }, w: number, h: number) => ({ x: k.x + (w * k.zoom) / 2, y: k.y + (h * k.zoom) / 2 });
    const [k1, k2] = pasted.canvas!.keys;
    expect(mid(k1, 960, 540).x).toBeCloseTo(mid({ x: 100, y: 50, zoom: 1 }, 720, 540).x + 120, 6);
    expect(mid(k2, 960, 540).y).toBeCloseTo(mid({ x: 400, y: 300, zoom: 1.5 }, 720, 540).y, 6);
    expect(k2.zoom * 960).toBeCloseTo(1.5 * 720, 6);
  });
});

describe('Slide show ▸ a video moved, grown or turned by its own animations', () => {
  it('is placed and clicked where its animations have put it', async () => {
    const { onSpot } = await import('../src/deck/playback');
    const d = deckOf(1);
    const doc = d.docOf(0);
    let id = 0;
    // (a 200 × 50 pt video at 100, 100; its motion path goes right half the 960 pt slide, 480 pt)
    doc.edit('v', () => { id = doc.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 300, y2: 150, src: '', video: { src: 'clip.mp4' } } as never).id; });
    const path = { ...newAnim({ kind: 'shape', id }, 'path'), path: 'M 0 0 L 0.5 0 E' };
    const f = new SlideFrames(d.page(0), doc, [path], 960, 540, 1, '#fff');
    expect(f.videoSpots(0)[0].x).toBeCloseTo(100, 6);
    const [moved] = f.videoSpots(1);
    expect(moved.x).toBeCloseTo(580, 6);
    expect(moved.y).toBeCloseTo(100, 6);
    expect(onSpot(moved, 680, 125)).toBe(true);
    expect(onSpot(moved, 150, 125)).toBe(false);
    // grown to twice its size about its middle (200, 125), and a quarter turn added by Spin
    const grow = { ...newAnim({ kind: 'shape', id }, 'grow'), scale: 2 };
    const spin = { ...newAnim({ kind: 'shape', id }, 'spin'), turn: 90 };
    const g = new SlideFrames(d.page(0), doc, [grow, spin], 960, 540, 1, '#fff');
    const [big] = g.videoSpots(1);
    expect(big.w).toBeCloseTo(400, 6);
    expect(big.h).toBeCloseTo(100, 6);
    expect(big.x + big.w / 2).toBeCloseTo(200, 6);
    expect(big.y + big.h / 2).toBeCloseTo(125, 6);
    expect(g.videoSpots(2)[0].rot).toBeCloseTo(90, 6);
  });
});

describe('Slide show ▸ a video playing while its motion path runs', () => {
  it('goes along with it, set off by a click on the slide or by a trigger', async () => {
    const { Player } = await import('../src/deck/playback');
    for (const triggered of [false, true]) {
      const d = deckOf(1);
      const doc = d.docOf(0);
      let id = 0, button = 0;
      // (a video at x = 100; its motion path goes right half the 960 pt slide, 480 pt, in 2 s)
      doc.edit('v', () => {
        id = doc.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 300, y2: 150, src: '', video: { src: 'clip.mp4', start: 'click' } } as never).id;
        button = doc.addShape({ kind: 'rect', x1: 100, y1: 300, x2: 200, y2: 350, filled: true } as never).id;
      });
      const path = { ...newAnim({ kind: 'shape', id }, 'path'), path: 'M 0 0 L 0.5 0 E', dur: 2, ...(triggered ? { trigger: { kind: 'shape' as const, id: button } } : {}) };
      d.slides[0].anims = [path];
      const host = document.createElement('div'), canvas = document.createElement('canvas');
      host.append(canvas);
      document.body.append(host);
      const frame = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 0);
      let now = 1000;
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
      const p = new Player(canvas, d);
      try {
        p.resize(960, 540, 1);
        p.show(0);
        const el = host.querySelector('video')!;
        const x = () => parseFloat(el.style.left);
        expect(x()).toBeCloseTo(100, 6);
        if (triggered) expect(p.fireTrigger(150, 325)).toBe(true); else p.next();
        p.paint();
        const start = x();
        now += 1000;
        p.paint();
        const half = x();
        now += 1000;
        p.paint();
        expect(start).toBeCloseTo(100, 6);
        // (halfway through: on the way, not still at its old place)
        expect(half).toBeCloseTo(340, 6);
        expect(x()).toBeCloseTo(580, 6);
      } finally {
        p.stop();
        host.remove();
        clock.mockRestore();
        frame.mockRestore();
      }
    }
  });
});

describe('Slide show ▸ a turned video', () => {
  it('is placed and clicked turned, as its picture is drawn', async () => {
    const { onSpot } = await import('../src/deck/playback');
    const d = deckOf(1);
    const doc = d.docOf(0);
    // (no source needed: a 200 × 50 pt video turned a quarter turn about its middle, 200, 125)
    doc.edit('v', () => doc.addShape({ kind: 'picture', x1: 100, y1: 100, x2: 300, y2: 150, src: '', rot: 90, video: { src: 'clip.mp4' } } as never));
    const f = new SlideFrames(d.page(0), doc, [], 960, 540, 1, '#fff');
    const [spot] = f.videoSpots(0);
    expect(spot.rot).toBe(90);
    // on the turned video, below its unturned box
    expect(onSpot(spot, 200, 210)).toBe(true);
    // in its unturned box, off the turned one
    expect(onSpot(spot, 290, 125)).toBe(false);
  });
});
