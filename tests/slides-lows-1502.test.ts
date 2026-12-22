// @vitest-environment jsdom
//
// Slides fixes (batch #1502): canvas keyframes saved as slides (line spacing, table rows, what has
// left or been changed by earlier animations), Auto-Animate Steps on schemes that branch, tiled and
// pattern backgrounds, and what Review ▸ Compare counts as a change.

import { describe, it, expect, vi } from 'vitest';
import { Doc, type Arrow, type Caption, type Shape, type TableData } from '../src/model';
import { Deck } from '../src/deck/deck';
import { keyRect, syncCamera, type Keyframe } from '../src/deck/canvas';
import { keyframeDoc, splitCanvas } from '../src/deck/canvas-export';
import { backgroundPicture, tileOrigin, type Background } from '../src/deck/background';
import { compareDecks, slideDifferences, type SlideView } from '../src/deck/compare';
import { viewsOf } from '../src/ui/slide-compare';
import { AUTO_STEPS_DEFAULTS, markPieces, stepAnims, stepClicks, stepPieces } from '../src/deck/auto-steps';
import { plainMeasure } from '../src/chem/reaction';
import { selectionBox, type Selection } from '../src/editor/arrange';
import { writePptx, type PptxOptions } from '../src/io/pptx-write';
import { readPptx } from '../src/io/pptx-read';
import type { Anim } from '../src/deck/animation';

const size = { w: 960, h: 540 };
const master = () => Deck.blank(new Doc()).master;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 40, 0, 0, 0, 30]);
const opts: PptxOptions = { async picture() { return null; }, async svgToPng() { return PNG; } };
const first = <T>(m: Map<number, T>): T => [...m.values()][0];
const build = (f: (d: Doc) => void): Doc => { const d = new Doc(); d.edit('x', () => f(d)); return d; };
const arrow = (tail: { x: number; y: number }, head: { x: number; y: number }, more: Partial<Arrow> = {}): Omit<Arrow, 'id'> =>
  ({ tail, head, headStyle: 'full', tailStyle: 'none', headType: 'solid', line: 'solid', noGo: false, equilibrium: false, sweep: 0, headLength: 6, headWidth: 1.5, ...more });

describe('a keyframe zoomed out, as a slide', () => {
  const zoomed = (d: Doc, zoom = 2) => keyframeDoc(d, keyRect({ id: 1, x: 0, y: 0, zoom }, size), size);

  it('text keeps its line spacing, paragraph spacing and indents in step with its size', () => {
    const paras = [{ spaceBefore: 12, spaceAfter: 6, indent: 20, list: 'bullet' as const }];
    const c = first(zoomed(build((d) => d.addCaption({ x: 100, y: 100, runs: [{ text: 'One\nTwo', size: 20, spacing: 2 }], justify: 'left', wrap: 200, lineHeight: 24, cols: 2, colGap: 10, paras }))).captions);
    expect(c).toMatchObject({ wrap: 100, lineHeight: 12, colGap: 5, runs: [{ size: 10, spacing: 1 }], paras: [{ spaceBefore: 6, spaceAfter: 3, indent: 10, list: 'bullet' }] });
  });

  it('text in a shape does too', () => {
    const s = first(zoomed(build((d) => d.addShape({ kind: 'geo', geo: 'roundRect', x1: 0, y1: 0, x2: 200, y2: 100, softEdge: 8, text: { runs: [{ text: 'A', size: 20 }], paras: [{ spaceBefore: 12, indent: 30 }] } }))).shapes);
    expect(s.text).toMatchObject({ runs: [{ size: 10 }], paras: [{ spaceBefore: 6, indent: 15 }] });
    expect(s.softEdge).toBe(4);
  });

  it('a table has rows, cell margins and paragraphs as small as its columns', () => {
    const table: TableData = {
      cols: [100, 100], head: 1, lines: 'grid', size: 20, pad: { top: 4, bottom: 4, left: 8, right: 8 }, indent: 10, rowH: [{ h: 60, exact: true }, null],
      rows: [[{ runs: [{ text: 'a' }], paras: [{ spaceBefore: 10 }], pad: { left: 6 } }, { runs: [] }], [{ runs: [] }, { runs: [] }]],
    };
    const t = first(zoomed(build((d) => d.addShape({ kind: 'table', x1: 0, y1: 0, x2: 200, y2: 100, table }))).shapes).table!;
    expect(t).toMatchObject({ cols: [50, 50], size: 10, pad: { top: 2, bottom: 2, left: 4, right: 4 }, indent: 5, rowH: [{ h: 30, exact: true }, null] });
    expect(t.rows[0][0]).toMatchObject({ paras: [{ spaceBefore: 5 }], pad: { left: 3 } });
  });

  it('margins kept from PowerPoint are halved with the text', () => {
    // (a bulleted paragraph whose own left margin the file set: 457200 EMU is half an inch)
    const sig = JSON.stringify(['bullet', 0, 8, false, '', '', 'left']);
    const c = first(zoomed(build((d) => d.addCaption({ x: 0, y: 50, runs: [{ text: 'a' }], justify: 'left', paras: [{ list: 'bullet', indent: 8, align: 'left', ppx: JSON.stringify({ marL: '457200', indent: '-228600', sig }) }] }))).captions);
    const kept = JSON.parse(c.paras![0].ppx!);
    expect(kept).toMatchObject({ marL: '228600', indent: '-114300' });
    expect(JSON.parse(kept.sig)[2]).toBe(c.paras![0].indent);
  });
});

describe('keyframes after an animation has played, as slides', () => {
  const keys: Keyframe[] = [{ id: 1, x: 0, y: 0, zoom: 1 }, { id: 2, x: 100, y: 0, zoom: 1 }];
  const split = (doc: Doc, before: Anim[], after: Anim[] = [], move: 'pan' | 'fly' = 'pan') => {
    const [m] = syncCamera([], keys);
    return splitCanvas({ id: 1, layout: 'blank', doc, notes: '', anims: [...before, { ...m, move }, ...after], canvas: { keys } }, master(), size);
  };
  const on = (target: Anim['target'], a: Partial<Anim>): Anim => ({ target, effect: 'fade', start: 'click', dur: 0.5, delay: 0, ...a });
  const box = (more: Partial<Shape> = {}) => {
    let id = 0;
    const doc = build((d) => { id = d.addShape({ kind: 'rect', x1: 200, y1: 200, x2: 300, y2: 240, filled: true, fillColor: '#ffcc00', ...more }).id; });
    return { doc, target: { kind: 'shape' as const, id } };
  };
  const texts = (d: Doc) => [...d.captions.values()].map((c) => c.runs.map((r) => r.text).join(''));

  it('a fly-over does not bring back what left at the keyframe before', () => {
    let gone = 0, next = 0;
    const doc = build((d) => {
      gone = d.addCaption({ x: 200, y: 100, runs: [{ text: 'gone' }], justify: 'left' }).id;
      next = d.addCaption({ x: 200, y: 200, runs: [{ text: 'next' }], justify: 'left' }).id;
      d.addCaption({ x: 200, y: 300, runs: [{ text: 'stays' }], justify: 'left' });
    });
    const out = split(doc, [on({ kind: 'caption', id: gone }, { exit: true })], [on({ kind: 'caption', id: next }, {})], 'fly');
    expect(out.map((s) => !!s.part?.via)).toEqual([false, true, false]);
    expect(out.map((s) => texts(s.doc))).toEqual([['gone', 'stays'], ['stays'], ['next', 'stays']]);
  });

  it('a Color Change stays on the next keyframe\'s slide', () => {
    const { doc, target } = box();
    const out = split(doc, [on(target, { effect: 'colour', color: '#1f5fbf' })]);
    expect(first(out[0].doc.shapes).fillColor).toBe('#ffcc00');
    expect(first(out[1].doc.shapes)).toMatchObject({ filled: true, fillColor: '#1f5fbf' });
  });

  it('a Color Change of one paragraph stays on that paragraph', () => {
    let id = 0;
    const doc = build((d) => { id = d.addCaption({ x: 200, y: 100, runs: [{ text: 'One\nTwo\nThree' }], justify: 'left' }).id; });
    const runs = first(split(doc, [on({ kind: 'caption', id, para: 1 }, { effect: 'colour', color: '#1f5fbf' })])[1].doc.captions).runs;
    expect(runs.map((r) => r.text).join('')).toBe('One\nTwo\nThree');
    expect(runs.filter((r) => r.color === '#1f5fbf').map((r) => r.text)).toEqual(['Two\n']);
  });

  it('Grow/Shrink and Spin stay, about the middle of the object', () => {
    const { doc, target } = box();
    const s = first(split(doc, [on(target, { effect: 'grow', scale: 2 }), on(target, { effect: 'spin', turn: 90 })])[1].doc.shapes);
    // (the window is 100 pt to the right of the slide's own place)
    expect([s.x1, s.y1, s.x2, s.y2].map((v) => Math.round(v))).toEqual([50, 180, 250, 260]);
    expect(s.rot).toBeCloseTo(90);
  });

  it('a structure grown at one keyframe is as big at the next', () => {
    let a = 0;
    const doc = build((d) => { a = d.addAtom(300, 300).id; d.addBond(a, d.addAtom(330, 300).id, 1); });
    const d = split(doc, [on({ kind: 'atom', id: a }, { effect: 'grow', scale: 2 })])[1].doc;
    const [p, q] = [...d.atoms.values()];
    expect(q.x - p.x).toBeCloseTo(60);
    expect((p.x + q.x) / 2).toBeCloseTo(215);
    expect([p.s, first(d.bonds).s]).toEqual([2, 2]);
  });

  it('Transparency stays, and is played from solid where the next keyframe changes it again', () => {
    const { doc, target } = box();
    const half = on(target, { effect: 'transparency', opacity: 0.5 });
    expect(first(split(doc, [half])[1].doc.shapes).transparency).toBeCloseTo(0.5);
    const again = split(doc, [half], [on(target, { effect: 'transparency', opacity: 0 })])[1];
    expect(first(again.doc.shapes).transparency).toBeUndefined();
    expect(again.anims!.map((x) => [x.effect, x.opacity, x.start, x.dur])).toEqual([['transparency', 0.5, 'with', 0], ['transparency', 0, 'click', 0.5]]);
  });

  it('a full turn or a pulse leaves the object as it was', () => {
    const { doc, target } = box();
    const s = first(split(doc, [on(target, { effect: 'spin', turn: 360 }), on(target, { effect: 'pulse' })])[1].doc.shapes);
    expect(s.rot).toBeUndefined();
    expect(s).toMatchObject({ x1: 100, x2: 200, fillColor: '#ffcc00' });
  });
});

/** Two steps along a line, then another starting material (far below) that leads to the last product too. */
function branched() {
  const doc = new Doc();
  const m = plainMeasure(doc);
  const at = new Map<string, number>();
  doc.edit('make', () => {
    const put = (text: string, x: number, y: number) => at.set(text, doc.addCaption({ x, y, runs: [{ text }], justify: 'center' }).id);
    put('PhBr', 0, 0); put('PhMgBr', 400, 0); put('PhCOOH', 800, 0); put('PhCN', 800, 900);
    const step = (a: string, b: string, tail: [number, number], head: [number, number]) => doc.addArrow(arrow({ x: tail[0], y: tail[1] }, { x: head[0], y: head[1] },
      { step: { reactants: [`c${at.get(a)}`], products: [`c${at.get(b)}`], above: [], below: [], manual: true } }));
    step('PhBr', 'PhMgBr', [60, 0], [340, 0]);
    step('PhMgBr', 'PhCOOH', [460, 0], [740, 0]);
    step('PhCN', 'PhCOOH', [800, 840], [800, 60]);
  });
  const none: Selection = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
  const pieces = stepPieces(doc, m, none)!;
  doc.edit('mark', () => markPieces(doc, pieces));
  return { doc, m, at, pieces };
}

describe('Auto-Animate Steps on a scheme that branches', () => {
  const names = (doc: Doc, anims: Anim[]) => anims.map((a) => `${a.start} ${a.target.kind === 'keyframe' ? 'view' : a.target.kind === 'arrow' ? 'arrow' : doc.captions.get(a.target.id)!.runs[0].text}`);
  const keys: Keyframe[] = [{ id: 1, x: 0, y: 0, zoom: 1 }];

  it('a branch\'s starting material comes in on its own step\'s click, before its arrow', () => {
    const { doc, pieces } = branched();
    expect(names(doc, stepAnims(doc, pieces, { ...AUTO_STEPS_DEFAULTS, camera: false }, []).anims)).toEqual(['click arrow', 'after PhMgBr', 'click arrow', 'after PhCOOH', 'click PhCN', 'after arrow']);
    expect(names(doc, stepAnims(doc, pieces, AUTO_STEPS_DEFAULTS, [], { data: { keys }, size }).anims).slice(-3)).toEqual(['click view', 'after PhCN', 'after arrow']);
  });

  it('the preview brings it in on that click too', () => {
    const { pieces } = branched();
    for (const product of ['after', 'click'] as const) {
      const { clicks } = stepClicks(pieces, { product, first: false });
      expect(clicks[clicks.length - 1].map((p) => [p.step, p.sel.arrows.size])).toEqual([[3, 0], [3, 1]]);
    }
  });

  it('Camera Follow takes in the species a branch starts from', () => {
    // A → B → C, then B → D far below B: the last step starts from B, not from C
    const doc = new Doc();
    const m = plainMeasure(doc);
    const id: Record<string, number> = {};
    doc.edit('make', () => {
      for (const [t, x, y] of [['PhBr', 0, 0], ['PhMgBr', 1500, 0], ['PhCOOH', 3000, 0], ['PhD', 1500, 1200]] as const) id[t] = doc.addCaption({ x, y, runs: [{ text: t }], justify: 'center' }).id;
      const step = (a: string, b: string, tail: [number, number], head: [number, number]) => doc.addArrow(arrow({ x: tail[0], y: tail[1] }, { x: head[0], y: head[1] },
        { step: { reactants: [`c${id[a]}`], products: [`c${id[b]}`], above: [], below: [], manual: true } }));
      step('PhBr', 'PhMgBr', [60, 0], [1440, 0]);
      step('PhMgBr', 'PhCOOH', [1560, 0], [2940, 0]);
      step('PhMgBr', 'PhD', [1500, 60], [1500, 1140]);
    });
    const none: Selection = { atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set() };
    const pieces = stepPieces(doc, m, none)!;
    const out = stepAnims(doc, pieces, AUTO_STEPS_DEFAULTS, [], { data: { keys }, size }).canvas!;
    const last = pieces.filter((p) => p.step === 3).find((p) => p.kind === 'arrow')!;
    const r = doc.arrows.get([...last.sel.arrows][0])!;
    const view = keyRect(out.keys[2], size);
    const b = selectionBox(doc, { ...none, captions: new Set([id[r.tail.y < 100 && r.tail.x === 1500 ? 'PhMgBr' : 'PhBr']]) }, m)!;
    expect(r.tail.x).toBe(1500);
    expect(view.x1 <= b.x1 && view.y1 <= b.y1 && view.x2 >= b.x2 && view.y2 >= b.y2).toBe(true);
    // (and not the product of the step before, off to the right)
    const c = selectionBox(doc, { ...none, captions: new Set([id.PhCOOH]) }, m)!;
    expect(view.x2).toBeLessThan(c.x1);
  });

  it('a keyframe moved to a step keeps its spotlight only when the spotlight is in its new window', () => {
    const { doc, pieces } = branched();
    const run = (spot: Keyframe['spot']) => stepAnims(doc, pieces, AUTO_STEPS_DEFAULTS, [], { data: { keys: [{ id: 1, x: 5000, y: 5000, zoom: 1, title: 'Route', spot }] }, size }).canvas!.keys[0];
    const away = run({ x1: 5100, y1: 5100, x2: 5200, y2: 5200 });
    expect(away.spot).toBeUndefined();
    expect(away.title).toBe('Route');
    const near = { x1: away.x + 100, y1: away.y + 100, x2: away.x + 200, y2: away.y + 200 };
    expect(run(near).spot).toEqual(near);
  });
});

describe('picture and pattern backgrounds', () => {
  it('tiles set to Center start at the middle of the slide', () => {
    expect(tileOrigin('ctr', 960, 540, 200, 100)).toEqual({ x: 380, y: 220 });
    expect(tileOrigin('r', 960, 540, 200, 100)).toEqual({ x: 760, y: 220 });
  });

  it('a pattern is drawn again for another slide size', () => {
    const scales: number[] = [];
    const ctx = new Proxy({}, { get: (_t, k) => (k === 'setTransform' ? (a: number) => { scales.push(a); } : () => null), set: () => true });
    const get = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx as never);
    const url = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(() => 'data:image/png;base64,AA==');
    try {
      const bg: Background = { kind: 'pattern', pattern: 'smCheck', fg: '#123456', bg: '#ffffff' };
      expect(backgroundPicture(bg, 960, 540)!.px).toEqual(backgroundPicture(bg, 720, 405)!.px);
      expect(url).toHaveBeenCalledTimes(2);
      // (and kept for the same size)
      backgroundPicture(bg, 960, 540);
      expect(url).toHaveBeenCalledTimes(2);
    } finally { get.mockRestore(); url.mockRestore(); }
  });
});

describe('Compare', () => {
  const view = (f: (d: Doc) => void): SlideView => ({ layout: 'blank', contents: build(f).contents(), notes: '' });
  const text = (more: Partial<Caption>) => view((d) => d.addCaption({ x: 100, y: 100, runs: [{ text: 'One\nTwo' }], justify: 'left', ...more }));
  const FORMAT = ['Text formatting changed (1 text box)'];

  it('lists a text box whose bullets, levels, alignment, spacing or direction changed', () => {
    for (const more of [{ paras: [{ list: 'bullet' as const }] }, { justify: 'center' as const }, { paras: [{}, { align: 'right' as const }] }, { paras: [{ spaceBefore: 6 }] }, { lineSpacing: 1.5 }, { dir: 'vert' as const, rot: 90 }]) {
      expect(slideDifferences(text({}), text(more))).toEqual(FORMAT);
    }
    expect(slideDifferences(text({ paras: [{ list: 'bullet' }, { list: 'bullet' }] }), text({ paras: [{ list: 'bullet' }, { list: 'bullet', level: 1 }] }))).toEqual(FORMAT);
    // (the same said another way is no change)
    expect(slideDifferences(text({ justify: 'center' }), text({ paras: [{ align: 'center', level: 0 }, { align: 'center' }], lineSpacing: 1 }))).toEqual([]);
    expect(slideDifferences(text({}), text({ runs: [{ text: 'One\n' }, { text: 'Two' }] }))).toEqual([]);
  });

  it('lists a title that was formatted or moved', () => {
    const title = (more: Partial<Caption>) => view((d) => d.addCaption({ x: 100, y: 100, runs: [{ text: 'Results' }], justify: 'left', ph: 'title', ...more }));
    expect(slideDifferences(title({}), title({ runs: [{ text: 'Results', color: '#e3001b' }] }))).toEqual(['Title formatting changed']);
    expect(slideDifferences(title({}), title({ justify: 'center' }))).toEqual(['Title formatting changed']);
    // (a master's bold switched off)
    expect(slideDifferences(title({}), title({ runs: [{ text: 'Results', bold: false }] }))).toEqual(['Title formatting changed']);
    expect(slideDifferences(title({}), title({ y: 300 }))).toEqual(['Moved: 1 object']);
    expect(slideDifferences(title({}), title({}))).toEqual([]);
  });

  it('lists a structure whose colors or highlight changed, and not one drawn in another order', () => {
    // a two-bond chain, its atoms added from either end
    const chain = (back: boolean, on: 0 | 1 | 2 | null, look: object, bond = false) => view((d) => {
      const at = [0, 1, 2], z = [8, 6, 6];
      const ids: number[] = [];
      for (const i of back ? [...at].reverse() : at) ids[i] = d.addAtom(300 + 30 * i, 300 + 10 * (i % 2), z[i]).id;
      const b = back ? [d.addBond(ids[2], ids[1], 1), d.addBond(ids[1], ids[0], 1)].reverse() : [d.addBond(ids[0], ids[1], 1), d.addBond(ids[1], ids[2], 1)];
      if (on !== null) { if (bond) d.updateBond(b[on].id, look); else d.updateAtom(ids[on], look); }
    });
    const SAID = ['Structure colors or highlights changed (1 structure)'];
    expect(slideDifferences(chain(false, null, {}), chain(false, 0, { color: '#e3001b' }))).toEqual(SAID);
    expect(slideDifferences(chain(false, null, {}), chain(false, 0, { highlight: '#ffe600' }))).toEqual(SAID);
    expect(slideDifferences(chain(false, null, {}), chain(false, 0, { color: '#1f5fbf' }, true))).toEqual(SAID);
    // (one carbon red, then the other)
    expect(slideDifferences(chain(false, 1, { color: '#e3001b' }), chain(false, 2, { color: '#e3001b' }))).toEqual(SAID);
    expect(slideDifferences(chain(false, 1, { color: '#e3001b' }), chain(true, 1, { color: '#e3001b' }))).toEqual([]);
    expect(slideDifferences(chain(false, null, {}), chain(false, 0, { color: '#000000' }))).toEqual([]);
  });

  it('a ring\'s fill is one of its structure\'s colors', () => {
    const ring = (fillColor?: string) => view((d) => {
      const ids = [0, 1, 2].map((i) => d.addAtom(300 + 20 * Math.cos((i * 2 * Math.PI) / 3), 300 + 20 * Math.sin((i * 2 * Math.PI) / 3)).id);
      ids.forEach((id, i) => d.addBond(id, ids[(i + 1) % 3], 1));
      if (fillColor) d.addShape({ kind: 'ring', ring: ids, x1: 280, y1: 280, x2: 320, y2: 320, filled: true, fillColor });
    });
    expect(slideDifferences(ring(), ring('#ffe600'))).toEqual(['Structure colors or highlights changed (1 structure)']);
    expect(slideDifferences(ring('#ffe600'), ring('#ffe600'))).toEqual([]);
  });

  it('a shape in a group whose number, name or place in the order differs is not changed', () => {
    const boxed = (more: Partial<Shape>) => view((d) => d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 50, y2: 50, ...more }));
    expect(slideDifferences(boxed({ grp: 1, grpPath: [1, 2] }), boxed({ grp: 4, grpPath: [4, 6], grpName: 'Group 4', stack: 3, piece: 2, name: 'Box 7', bracketPair: 5, ppt: true }))).toEqual([]);
    const framed = (atoms: number[], padX: number) => boxed({ frame: { atoms, captions: [], arrows: [], shapes: [], padX, padY: 4, fit: true } });
    expect(slideDifferences(framed([1, 2], 4), framed([7, 8], 4))).toEqual([]);
    expect(slideDifferences(framed([1, 2], 4), framed([1, 2], 9))).toEqual(['Shape changed']);
  });

  it('one of several alike deleted leaves the rest where they were', () => {
    const plus = (xs: number[]) => view((d) => { for (const x of xs) d.addCaption({ x, y: 100, runs: [{ text: '+' }], justify: 'left' }); });
    expect(slideDifferences(plus([100, 200, 300, 400]), plus([200, 300, 400]))).toEqual(['Text removed: "+"']);
    // (one of them moved: the nearest is the one)
    expect(slideDifferences(plus([100, 200, 300, 400]), plus([210, 300, 400]))).toEqual(['Text removed: "+"', 'Moved: 1 object']);
    const boxes = (xs: number[]) => view((d) => { for (const x of xs) d.addShape({ kind: 'rect', x1: x, y1: 0, x2: x + 50, y2: 50 }); });
    expect(slideDifferences(boxes([0, 100, 200]), boxes([100, 200]))).toEqual(['Shape removed']);
  });

  it('lists a picture recolored, restyled, turned, flipped, cropped or linked, and an equation in another color', () => {
    const pic = (more: Partial<Shape>) => view((d) => d.addShape({ kind: 'picture', src: 'data:image/png;base64,AAAA', x1: 0, y1: 0, x2: 50, y2: 50, ...more }));
    for (const more of [{ fx: { recolor: { kind: 'grey' as const } } }, { look: { line: 2 } }, { rot: 90 }, { flipH: true }, { crop: { l: 0.1, t: 0, r: 0, b: 0 } }, { link: 'https://example.org' }]) {
      expect(slideDifferences(pic({}), pic(more))).toEqual(['Picture changed']);
    }
    expect(slideDifferences(pic({}), pic({ rot: 0, flipH: false, fx: {}, crop: { l: 0, t: 0, r: 0, b: 0 } }))).toEqual([]);
    const eq = (color?: string) => pic({ math: { tex: 'k_1', size: 20, ...(color ? { color } : {}) } });
    expect(slideDifferences(eq(), eq('#e3001b'))).toEqual(['Equation changed']);
  });

  it('an arrow turned by up to 15 degrees is the same arrow', () => {
    const turned = (deg: number) => view((d) => { const a = (deg * Math.PI) / 180; d.addArrow(arrow({ x: 200 - 50 * Math.cos(a), y: 200 - 50 * Math.sin(a) }, { x: 200 + 50 * Math.cos(a), y: 200 + 50 * Math.sin(a) })); });
    expect(slideDifferences(turned(0), turned(10))).toEqual([]);
    expect(slideDifferences(turned(0), turned(20))).toEqual(['Arrow changed']);
  });

  it('finds nothing in a deck saved as a PowerPoint file and opened again', async () => {
    const d = Deck.blank(new Doc());
    d.addSlide('title-content');
    d.editSlides('Fill', [1], (doc) => {
      for (const c of [...doc.captions.values()]) {
        doc.updateCaption(c.id, c.ph === 'title' ? { runs: [{ text: 'Results', color: '#e3001b' }] }
          : { runs: [{ text: 'One\nTwo\nThree' }], paras: [{ ...c.paras?.[0] }, { ...c.paras?.[0], list: 'bullet', level: 1 }, { list: 'number', align: 'right', spaceBefore: 6 }] });
      }
      doc.addCaption({ x: 100, y: 400, runs: [{ text: 'A note\nof two lines', size: 14 }], justify: 'center', wrap: 200, lineSpacing: 1.5 });
      doc.addCaption({ x: 100, y: 470, runs: [{ text: 'k', size: 14, bold: true }], justify: 'left' });
      const ids = [0, 1, 2, 3, 4, 5].map((i) => doc.addAtom(600 + 20 * Math.cos((i * Math.PI) / 3), 300 + 20 * Math.sin((i * Math.PI) / 3), 6, { ...(i < 3 ? { highlight: '#ffe600' } : { color: '#1f5fbf' }) }).id);
      ids.forEach((id, i) => doc.addBond(id, ids[(i + 1) % 6], i % 2 ? 2 : 1));
      doc.addShape({ kind: 'ring', ring: ids, x1: 580, y1: 280, x2: 620, y2: 320, filled: true, fillColor: '#ccffcc' });
      for (const x of [700, 780]) doc.addShape({ kind: 'geo', geo: 'roundRect', x1: x, y1: 100, x2: x + 50, y2: 150, filled: true, fillColor: '#ffcc00', grp: 3 });
    });
    const bytes = await writePptx({ size: d.size, master: d.master, slides: d.slides.map((s, i) => ({ layout: s.layout, doc: d.docOf(i), notes: s.notes })) }, opts);
    const back = readPptx(bytes);
    const e = Deck.blank(new Doc());
    e.load(back.slides.map((s) => e.makeSlide(s.layout, s.contents, s.notes, s, back.master)), back.size, back.master);
    expect(compareDecks(viewsOf(d), viewsOf(e)).flatMap((c) => c.details)).toEqual([]);
  });

  it('a picture linked to a slide is the same one when that slide is, however each version numbers them', () => {
    const slides = (ids: number[], to: number): SlideView[] => ids.map((id, k) => {
      const v = view((d) => { d.addCaption({ x: 50, y: 50, ph: 'title', runs: [{ text: `Slide ${'ABC'[k]}` }] }); if (!k) d.addShape({ kind: 'picture', x1: 10, y1: 100, x2: 90, y2: 160, src: 'data:image/png;base64,AAAA', px: { w: 4, h: 3 }, link: `#slide=${to}` }); });
      return { ...v, id };
    });
    expect(compareDecks(slides([1, 2, 3], 3), slides([2, 3, 4], 4))).toEqual([]);
    // (and another slide is another link, also when its number happens to be the same)
    expect(compareDecks(slides([1, 2, 3], 3), slides([2, 3, 4], 3)).flatMap((c) => c.details)).toEqual(['Picture changed']);
  });
});

