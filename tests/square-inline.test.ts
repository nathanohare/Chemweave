// @vitest-environment jsdom
//
// Text goes round a square figure beside a line that is taller than the others (a picture in the line, larger text):
// no text is under the figure, on the paragraph's own page or where it is carried over to the next.
import { describe, expect, it } from 'vitest';
import { newDocument, objectRun, type DocText } from '../src/document/document';
import { DocFile } from '../src/document/doc-file';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const pic = (w: number, h: number, float?: object) => ({ kind: 'picture', src: PNG, w, h, px: { w: 100, h: 80 }, ...(float ? { float: { wrap: 'square', x: 0, y: 0, ...float } } : {}) });
const words = (n: number) => 'heat the flask gently '.repeat(Math.ceil(n / 4)).split(' ').slice(0, n).join(' ') + ' ';
const lay = (runs: unknown[], objects: object, n: number) => new DocFile({ ...newDocument(), runs, objects, paras: Array.from({ length: n }, () => ({})) } as unknown as DocText).layout();
/** The pieces of text, and pictures in lines, that a floating figure covers. */
const covered = (l: ReturnType<typeof lay>, id: number): string[] => {
  const o = l.objects.find((x) => x.id === id)!, out: string[] = [];
  for (const line of l.text.lines) for (const g of line.pieces) {
    if (g.obj === id || !(g.w > 0) || !g.text.trim()) continue;
    const up = g.obj !== undefined ? (l.objects.find((x) => x.id === g.obj)?.h ?? 0) : 0.6 * g.size;
    if (g.x < o.x + o.w - 0.5 && g.x + g.w > o.x + 0.5 && line.y > o.y + 0.5 && line.y - up < o.y + o.h - 0.5) out.push(g.text);
  }
  return out;
};
const letters = (l: ReturnType<typeof lay>) => l.text.lines.flatMap((x) => x.pieces.map((g) => g.text)).join('').replace(/\s/g, '');

describe('Text round a square figure, with a taller line beside it', () => {
  it('is never under it on one page, wherever a picture in the text is', () => {
    const bad: string[] = [];
    let n = 0;
    for (const before of [5, 20, 40, 60]) for (const h of [30, 60, 100]) for (const x of [0, 180, 320]) for (const y of [20, 45, 80, 120]) {
      const l = lay([objectRun(1, {}), { text: words(before) }, objectRun(2, {}), { text: ` ${words(120)}` }], { 1: pic(120, 70, { x, y }), 2: pic(50, h) }, 1);
      const got = covered(l, 1);
      n++;
      if (got.length) bad.push(`${before} words, ${h} high, at ${x},${y}: ${got[0].slice(0, 20)}`);
      expect(letters(l)).toHaveLength(words(before + 120).replace(/\s/g, '').length + 2);
    }
    expect(bad, `${bad.length} of ${n}`).toEqual([]);
  }, 60000);
  it('is never under it where larger text makes a line taller', () => {
    for (const y of [20, 45, 80, 120]) for (const before of [5, 25, 45]) {
      const l = lay([objectRun(1, {}), { text: words(before) }, { text: 'large ', size: 36 }, { text: words(120) }], { 1: pic(120, 70, { x: 180, y }) }, 1);
      expect(covered(l, 1), `${before} words, at ${y}`).toEqual([]);
    }
  }, 60000);
  it('is never under it on the next page, where the paragraph is carried over', () => {
    const bad: string[] = [];
    let n = 0;
    for (const before of [700, 780, 800, 820, 860, 900]) for (const h of [30, 60, 100]) for (const x of [0, 180, 320]) for (const y of [30, 70, 110]) {
      const l = lay([{ text: words(before) }, objectRun(2, {}), { text: ` ${words(500)}\n` }, objectRun(1, {}), { text: 'Next' }], { 1: pic(120, 70, { x, y, yFrom: 'margin' }), 2: pic(50, h) }, 2);
      expect(l.objects.find((o) => o.id === 1)!.page).toBe(1);
      const got = covered(l, 1);
      n++;
      if (got.length) bad.push(`${before} words, ${h} high, at ${x},${y}: ${got[0].slice(0, 20)}`);
    }
    expect(bad, `${bad.length} of ${n}`).toEqual([]);
  }, 60000);
});
