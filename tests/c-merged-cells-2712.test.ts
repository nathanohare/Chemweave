// @vitest-environment jsdom
// What was left of sheets with very many merged cells (coordinators #2559), and labels of an earlier drawing in Animate
// Reaction's Whole Scheme (#2569).
import { describe, expect, it } from 'vitest';
import { Workbook, growToMerges } from '../src/sheet/workbook';
import type { Range } from '../src/sheet/refs';
import { Doc } from '../src/model';
import { Renderer } from '../src/render/renderer';

// jsdom has no canvas: a stand-in that measures every character as wide
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => new Proxy({} as Record<string, unknown>, {
  get: (o, k) => (k in o ? o[k as string] : k === 'measureText' ? (t: string) => ({ width: 6 * t.length, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 0, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 6 * t.length }) : () => undefined),
  set: (o, k, v) => { o[k as string] = v; return true; },
});

describe('very many merged cells', () => {
  it('leave a large selection quick to draw again, and right after a change', () => {
    const s = new Workbook().sheets[0], big = { r1: 1, c1: 0, r2: 900_000, c2: 3 };
    const list: Range[] = Array.from({ length: 200_000 }, (_, k) => ({ r1: 2 * k, c1: 0, r2: 2 * k + 1, c2: 1 }));
    s.setMerges(list);
    expect(growToMerges(s, big)).toEqual({ ...big, r1: 0 });
    const t = performance.now();
    for (let i = 0; i < 300; i++) growToMerges(s, big).r1 = 7; // (what is given is the caller's own)
    expect(performance.now() - t).toBeLessThan(400);
    expect(growToMerges(s, big)).toEqual({ ...big, r1: 0 });
    s.setMerges(list.slice(1));
    expect(growToMerges(s, big)).toEqual(big);
    s.setMerges(list);
    expect(growToMerges(s, big)).toEqual({ ...big, r1: 0 });
  });
});

describe('a renderer given one drawing after another', () => {
  it('lays out the labels of the one it draws', () => {
    const drawing = (label: string) => { const d = new Doc(); d.begin('Draw'); d.updateAtom(d.addAtom(0, 0).id, { label }); d.commit(); return d; };
    const r = new Renderer(document.createElement('canvas'), document.createElement('canvas'));
    const shown = (d: Doc) => { r.useStyle(d); return r.atomInfo(d, [...d.atoms.values()][0]).layout!.runs.map((x) => x.text).join(''); };
    const one = drawing('OMe'), two = drawing('Boc');
    expect([shown(one), shown(two), shown(one)]).toEqual(['OMe', 'Boc', 'OMe']);
  });
});
