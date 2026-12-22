// @vitest-environment jsdom
//
// Starting a slide show on a long text box played a paragraph at a time: the work grows in step with
// the paragraphs, not with their square. Counted in texts drawn and measured, not in seconds.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Doc } from '../src/model';
import { Deck } from '../src/deck/deck';
import { SlideFrames } from '../src/deck/playback';
import { partOf, type Anim, type Part } from '../src/deck/animation';

const work = { drawn: 0, measured: 0, texts: [] as string[] };
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => new Proxy({} as Record<string | symbol, unknown>, {
    get: (o, k) => (k in o ? o[k]
      : k === 'measureText' ? (t: string) => { work.measured++; return { width: t.length * 6 }; }
      : k === 'fillText' ? (t: string) => { work.drawn++; work.texts.push(t); }
      : () => undefined),
    set: (o, k, v) => { o[k] = v; return true; },
  })) as never);
});
afterEach(() => { vi.restoreAllMocks(); });

/** A show of one text box of `paras` paragraphs of `lines` lines each (line breaks between them). */
function show(paras: number, lines: number, effect: Partial<Anim> = {}) {
  const deck = Deck.blank(new Doc());
  deck.attach();
  const doc = deck.docOf(0);
  let id = 0;
  doc.edit('text', () => {
    id = doc.addCaption({
      x: 50, y: 20,
      runs: [{ text: Array.from({ length: paras * lines }, (_, k) => `Step ${Math.floor(k / lines) + 1}, line ${(k % lines) + 1}`).join('\n') }],
      paras: Array.from({ length: paras * lines }, (_, k) => (k % lines ? { soft: true } : {})),
    } as never).id;
  });
  Object.assign(work, { drawn: 0, measured: 0, texts: [] });
  const frames = new SlideFrames(deck.page(0), doc, [{ target: { kind: 'caption', id }, effect: 'appear', start: 'click', dur: 0.5, delay: 0, byPara: true, ...effect } as Anim], 960, 540, 1, '#fff');
  return { frames, drawn: work.drawn, measured: work.measured };
}

describe('Slide show ▸ a long text box played a paragraph at a time', () => {
  it('starts with work in step with its paragraphs, line breaks and all', () => {
    show(10, 4);
    const few = show(50, 4), many = show(400, 4);
    expect(few.frames.steps.map((s) => s.items.length)).toEqual(new Array(50).fill(4));
    expect(many.frames.steps).toHaveLength(400);
    expect(few.drawn).toBeGreaterThanOrEqual(200);
    // eight times the paragraphs: about eight times the work (sixty-four times before)
    expect(many.drawn).toBeLessThan(12 * few.drawn);
    expect(many.measured).toBeLessThan(12 * Math.max(few.measured, 200));
  });

  it('draws a paragraph\'s own lines on its layer', () => {
    show(3, 2);
    for (const t of ['Step 1, line 1', 'Step 2, line 2', 'Step 3, line 2']) expect(work.texts).toContain(t);
  });

  it('changes the color of all of them in step too', () => {
    const drawn = (paras: number) => {
      const { frames } = show(paras, 4, { effect: 'colour', color: '#ff0000', start: 'click' });
      work.drawn = 0;
      frames.draw(document.createElement('canvas').getContext('2d')!, paras);
      return work.drawn;
    };
    expect(drawn(200)).toBeLessThan(6 * drawn(50));
  });
});

describe('The part an animation moves', () => {
  const sel = (kind: string, ids: number[]) => ({ atoms: new Set(), bonds: new Set(), captions: new Set(), arrows: new Set(), shapes: new Set(), [kind]: new Set(ids) }) as Part['sel'];
  it('is the same found among many parts as among few', () => {
    const few: Part[] = [
      { kind: 'shape', sel: sel('shapes', [1]) }, { kind: 'highlight', sel: sel('atoms', [1]) }, { kind: 'highlight', sel: sel('bonds', [1]) },
      { kind: 'drawing', sel: sel('atoms', [1, 2]) }, { kind: 'connector', sel: sel('arrows', [1]) }, { kind: 'text', sel: sel('captions', [1]) },
      { kind: 'text', sel: sel('captions', [2]), para: 0 }, { kind: 'text', sel: sel('captions', [2]), para: 1 },
    ];
    const many: Part[] = [...few, ...Array.from({ length: 40 }, (_, k): Part => ({ kind: 'shape', sel: sel('shapes', [100 + k]) }))];
    for (const kind of ['caption', 'shape', 'atom', 'arrow', 'highlight', 'keyframe'] as const) for (const id of [1, 2, 3]) for (const para of [undefined, 0, 1, 2]) for (const bond of [undefined, true]) {
      const t = { kind, id, ...(para === undefined ? {} : { para }), ...(bond ? { bond } : {}) };
      expect(partOf(many, t), JSON.stringify(t)).toBe(partOf(few, t));
    }
  });
});
