// @vitest-environment jsdom
// Make Editable: a structure that fills most of its picture, gray paper, signs and unsure words in
// conditions, a drawn cyclobutane, and a figure's area and the picture's place when the style changes.
// The pictures are drawn here, pixel by pixel; the text is what a text reader would answer.
import { describe, expect, it, vi } from 'vitest';
import type { Pixels } from '../src/recognise/picture';

let decoded: Pixels | null = null;
vi.mock('../src/ui/import-structures', () => ({ decodePicture: vi.fn(async () => decoded) }));

import { inkBox, whitePaper } from '../src/recognise/picture';
import { findDrawings } from '../src/recognise/find';
import { schemeParts } from '../src/recognise/leftover';
import { findFrames } from '../src/recognise/frames';
import { captionsFrom, marksOf, type ReadLine } from '../src/recognise/scheme-extras';
import { editableFromParts } from '../src/recognise/editable';
import { makeEditable, restyle, type MakeEditableHost } from '../src/ui/doc-make-editable';
import { ACS_1996 } from '../src/style';
import type { DocObject } from '../src/document/document';
import { readPng } from './png-pixels';

type Picture = Extract<DocObject, { kind: 'picture' }>;
type Drawing = Extract<DocObject, { kind: 'drawing' }>;
type P = [number, number];

const blank = (width: number, height: number, paper: [number, number, number] = [255, 255, 255]): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([...paper, 255], i * 4);
  return { width, height, data };
};
/** Black laid over the paper (`k` 0 to 1). */
const ink = (p: Pixels, x: number, y: number, k = 1) => {
  if (x < 0 || y < 0 || x >= p.width || y >= p.height || k <= 0) return;
  const i = (y * p.width + x) * 4;
  for (let c = 0; c < 3; c++) p.data[i + c] = Math.round(p.data[i + c] * (1 - k));
};
const fill = (p: Pixels, x1: number, y1: number, x2: number, y2: number) => { for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) ink(p, x, y); };
/** A smoothed line 2 pixels wide. */
const line = (p: Pixels, [ax, ay]: P, [bx, by]: P) => {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  for (let y = Math.floor(Math.min(ay, by)) - 2; y <= Math.max(ay, by) + 2; y++) for (let x = Math.floor(Math.min(ax, bx)) - 2; x <= Math.max(ax, bx) + 2; x++) {
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
    ink(p, x, y, Math.min(1, 1.5 - Math.hypot(x - ax - t * dx, y - ay - t * dy)));
  }
};
const hexagon = (cx: number, cy: number, r: number): P[] => [0, 1, 2, 3, 4, 5].map((i) => [cx + r * Math.sin((Math.PI / 3) * i), cy - r * Math.cos((Math.PI / 3) * i)]);
const ring = (p: Pixels, pts: P[]) => pts.forEach((a, i) => line(p, a, pts[(i + 1) % pts.length]));
/** Letters of a word: n blocks 5 wide and 9 tall, 2 apart; the word's box. */
const word = (p: Pixels, x: number, y: number, n: number): [number, number, number, number] => {
  for (let i = 0; i < n; i++) fill(p, x + i * 7, y, x + i * 7 + 4, y + 8);
  return [x, y, x + n * 7 - 3, y + 8];
};
/** The same in thin letters (a caption that isn't mostly ink). */
const thin = (p: Pixels, x: number, y: number, n: number) => { for (let i = 0; i < n; i++) { const a = x + i * 7; fill(p, a, y, a + 4, y); fill(p, a, y + 8, a + 4, y + 8); fill(p, a, y, a, y + 8); } };
const covers = (b: { x: number; y: number; w: number; h: number }, pts: P[]) => pts.every(([x, y]) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
const darkness = (p: Pixels, [x, y]: P) => { const i = (Math.round(y) * p.width + Math.round(x)) * 4; return (p.data[i + 3] / 255) * (1 - (p.data[i] + p.data[i + 1] + p.data[i + 2]) / 765); };
const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** The structure reader: cyclohexane, where the ink of what it is given lies. */
const readsRing = (seen: Pixels[] = []): MakeEditableHost => ({
  read: async (p) => {
    seen.push(p);
    const b = inkBox(p);
    // (a caption is no structure)
    if (b.h < 60) return { result: { kind: 'graph', w: p.width, h: p.height, graph: { smiles: '', symbols: [], coords: [], edges: [], atomScores: [], confidence: 0 } }, molblock: null };
    const coords = hexagon(b.x + b.w / 2, b.y + b.h / 2, b.h / 2 - 1).map(([x, y]) => [(x - b.x + 5) / (b.w + 10), (y - b.y + 5) / (b.h + 10)] as P);
    const edges = coords.map((_, i) => coords.map((_q, j) => (Math.abs(i - j) === 1 || Math.abs(i - j) === 5 ? 1 : 0)));
    return { result: { kind: 'graph', w: p.width, h: p.height, graph: { smiles: '', symbols: coords.map(() => 'C'), coords, edges, atomScores: coords.map(() => 1), confidence: 0.95 } }, molblock: null };
  },
  check: async () => [],
  flash: () => {},
});
const SRC = 'data:image/png;base64,iVBORw0KGgo=';
const pictureOf = (p: Pixels): Picture => { decoded = p; return { kind: 'picture', src: SRC, w: p.width * 0.5, h: p.height * 0.5 }; };
const pngOf = (src: string) => readPng(new Uint8Array(Buffer.from(src.slice(src.indexOf(',') + 1), 'base64')));

describe('a structure that fills most of its picture', () => {
  const big = hexagon(110, 105, 100);
  const drawn = () => { const p = blank(220, 282); ring(p, big); thin(p, 70, 240, 11); thin(p, 85, 261, 7); return p; };

  it('is read, with the name and number under it left out', async () => {
    const seen: Pixels[] = [];
    const made = await makeEditable(readsRing(seen), pictureOf(drawn()), 'match', ACS_1996);
    expect(made?.drawing.contents.atoms).toHaveLength(6);
    expect(made?.drawing.contents.bonds).toHaveLength(6);
    // (the ring read on its own, not joined to the name)
    expect(inkBox(seen[0]).h).toBeLessThan(210);
  });

  it('is read beside a small structure', async () => {
    const p = blank(300, 220);
    ring(p, big); ring(p, hexagon(255, 105, 32));
    const made = await makeEditable(readsRing(), pictureOf(p), 'match', ACS_1996);
    expect(made?.drawing.contents.atoms).toHaveLength(12);
  });

  it('is read with what lies in its box, and a line drawn round structures is still passed over', () => {
    // an L of two chains with a small ring in its corner
    const p = blank(300, 300);
    const chain: P[] = [[10, 10], [40, 60], [10, 110], [40, 160], [10, 210], [40, 260], [90, 285], [140, 255], [190, 285], [240, 255], [290, 285]];
    chain.slice(1).forEach((b, i) => line(p, chain[i], b));
    line(p, [40, 160], [120, 150]); line(p, [120, 150], [140, 255]);
    ring(p, hexagon(230, 70, 30));
    const boxes = schemeParts(p, 5);
    expect(boxes === null || (boxes.length === 1 && covers(boxes[0], chain))).toBe(true);
    // a circle round two rings, as a catalytic cycle's
    const q = blank(300, 300), circle: P[] = Array.from({ length: 60 }, (_, i) => [150 + 140 * Math.cos((i * Math.PI) / 30), 150 + 140 * Math.sin((i * Math.PI) / 30)]);
    ring(q, circle);
    const one = hexagon(95, 150, 30), two = hexagon(205, 150, 30);
    ring(q, one); ring(q, two);
    const got = schemeParts(q, 5)!;
    expect(got).toHaveLength(2);
    expect(covers(got[0], one) && covers(got[1], two)).toBe(true);
  });

  it('on a PDF page a picture over half the page is still passed over', () => {
    const p = drawn(), bits = Uint8Array.from({ length: p.width * p.height }, (_, i) => (p.data[i * 4] < 200 ? 1 : 0));
    expect(findDrawings(bits, p.width, p.height, [], 5).some((b) => covers(b, big))).toBe(false);
  });
});

describe('a picture on gray or tinted paper', () => {
  const pts = hexagon(80, 100, 50);
  for (const [what, paper] of [['light gray', [240, 240, 240]], ['pale blue', [214, 226, 240]]] as const) {
    it(`${what}: the old structure is taken out from behind the new one, and the rest kept`, async () => {
      const p = blank(320, 200, [...paper]);
      ring(p, pts);
      const name = word(p, 200, 95, 8);
      const made = await makeEditable(readsRing(), pictureOf(p), 'match', ACS_1996);
      expect(made?.drawing.contents.atoms).toHaveLength(6);
      const behind = made!.drawing.contents.shapes.filter((s) => s.kind === 'picture');
      expect(behind).toHaveLength(1);
      const rest = pngOf(behind[0].src!);
      pts.forEach((a, i) => expect(darkness(rest, mid(a, pts[(i + 1) % 6]))).toBeLessThan(0.02));
      expect(darkness(rest, [name[0] + 2, name[1] + 4])).toBeGreaterThan(0.9);
      // the paper itself is see-through
      expect(darkness(rest, [300, 20])).toBe(0);
    });
  }

  it('leaves white paper, a dark picture and white lines on a tint as they are', () => {
    const white = blank(50, 50); fill(white, 10, 10, 30, 11);
    expect(whitePaper(white)).toBe(white);
    const dark = blank(50, 50, [30, 30, 30]);
    expect(whitePaper(dark)).toBe(dark);
    const tint = blank(50, 50, [180, 200, 220]);
    for (let x = 10; x < 40; x++) tint.data.set([255, 255, 255, 255], (20 * 50 + x) * 4);
    expect(whitePaper(tint)).toBe(tint);
    const empty = { width: 0, height: 0, data: new Uint8ClampedArray(0) };
    expect(whitePaper(empty)).toBe(empty);
  });
});

describe('signs and unsure words in a line of conditions', () => {
  type W = { t: string; box: [number, number, number, number]; c: number };
  const read = (p: Pixels, words: W[]) => captionsFrom([{ words, base: 28 } as ReadLine], p, marksOf(p));
  const text = (c: { lines: string[] }[]) => c.map((x) => x.lines.join('\n'));

  it('keeps the dash of a range and the colon of a ratio', () => {
    const p = blank(200, 50);
    const a = word(p, 10, 20, 2); fill(p, 30, 24, 34, 25); const b = word(p, 42, 20, 2), c = word(p, 62, 20, 2);
    expect(text(read(p, [{ t: '25', box: a, c: 95 }, { t: '-', box: [30, 24, 34, 25], c: 80 }, { t: '50', box: b, c: 95 }, { t: '°C', box: c, c: 90 }]))).toEqual(['25 - 50 °C']);
    const q = blank(200, 50);
    const dr = word(q, 10, 20, 2), three = word(q, 30, 20, 1); fill(q, 41, 21, 42, 22); fill(q, 41, 27, 42, 28); const one = word(q, 49, 20, 1);
    const got = read(q, [{ t: 'dr', box: dr, c: 95 }, { t: '3', box: three, c: 95 }, { t: ':', box: [41, 21, 42, 28], c: 75 }, { t: '1', box: one, c: 95 }]);
    expect(text(got)).toEqual(['dr 3 : 1']);
    // all of it the caption's, the colon's two dots with it
    expect(got[0].marks).toHaveLength(6);
  });

  it('leaves an unsure word, and marks the reader gave no word for, in the picture', () => {
    const p = blank(260, 50);
    const a = word(p, 10, 20, 3), odd = word(p, 40, 20, 2), b = word(p, 62, 20, 2);
    fill(p, 77, 23, 79, 25); // a raised dot the reader said nothing of
    const c = word(p, 84, 20, 3);
    const words = [{ t: 'THF', box: a, c: 95 }, { t: 'x~', box: odd, c: 12 }, { t: '23', box: b, c: 95 }, { t: 'min', box: c, c: 95 }];
    const caps = read(p, words);
    expect(text(caps)).toEqual(['THF', '23 min']);
    const e = editableFromParts([], p, 0.5, 'match', ACS_1996, [], [{ words, base: 28 }]);
    expect(e.rest).not.toBeNull();
    expect(darkness(e.rest!, [42, 24])).toBeGreaterThan(0.9);
    expect(darkness(e.rest!, [78, 24])).toBeGreaterThan(0.9);
    // and what became text is gone from it
    expect(darkness(e.rest!, [12, 24])).toBe(0);
    expect(darkness(e.rest!, [64, 24])).toBe(0);
  });

  it('a sign with no word after it stays in the picture', () => {
    const p = blank(200, 50);
    const a = word(p, 10, 20, 2); fill(p, 28, 24, 34, 25);
    const caps = read(p, [{ t: '25', box: a, c: 95 }, { t: '-', box: [28, 24, 34, 25], c: 90 }]);
    expect(text(caps)).toEqual(['25']);
    expect(caps[0].marks).toHaveLength(2);
    expect(read(p, [])).toEqual([]);
  });
});

describe('a drawn four-membered ring', () => {
  const square = (p: Pixels, x: number, y: number, s: number) => { fill(p, x, y, x + s, y + 1); fill(p, x, y + s - 1, x + s, y + s); fill(p, x, y, x + 1, y + s); fill(p, x + s - 1, y, x + s, y + s); };

  it('cyclobutane, cyclobutene and cyclobutadiene are not boxes', () => {
    for (const inner of [0, 1, 2]) {
      const p = blank(160, 120);
      square(p, 40, 30, 50);
      if (inner > 0) fill(p, 48, 38, 82, 39);
      if (inner > 1) fill(p, 48, 71, 82, 72);
      expect(findFrames(p)).toEqual([]);
    }
  });

  it('a box round a cyclobutane or round text is a box', () => {
    const p = blank(300, 160);
    square(p, 10, 10, 130);
    square(p, 50, 50, 50);
    square(p, 180, 20, 60);
    word(p, 200, 45, 3);
    expect(findFrames(p).map((f) => Math.round(f.x1))).toEqual([11, 181]);
  });
});

describe('changing between the original and the default style', () => {
  const pts = hexagon(100, 100, 80);
  const made = async () => {
    const p = blank(200, 200);
    ring(p, pts);
    return (await makeEditable(readsRing(), pictureOf(p), 'match', ACS_1996))!.drawing;
  };
  /** Where the first atom is across the box, as a share of it. */
  const share = (d: Drawing, b: { x: number; y: number; w: number; h: number }) => { const a = d.contents.atoms[1]; return [(a.x - b.x) / b.w, (a.y - b.y) / b.h]; };
  const same = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 2));
  const frame = { x: 5, y: 10, w: 90, h: 80 };

  it('a structure made a figure stays one, its area sized with it', async () => {
    const d: Drawing = { ...(await made()), frame };
    const got = (await restyle(d, 'default', ACS_1996))!;
    expect(got.frame).toBeDefined();
    const k = got.fromPicture!.at.w / d.fromPicture!.at.w;
    expect(k).toBeLessThan(0.6);
    expect(got.frame!.w).toBeCloseTo(90 * k, 4);
    expect(got.frame!.h).toBeCloseTo(80 * k, 4);
    same(share(got, got.frame!), share(d, frame));
    // and back again: as it was
    const back = (await restyle(got, 'match', ACS_1996))!;
    for (const key of ['x', 'y', 'w', 'h'] as const) expect(back.frame![key]).toBeCloseTo(frame[key], 4);
  });

  it('a figure changed by hand has its area sized with what is in it', async () => {
    const d0 = await made();
    const atoms = d0.contents.atoms.map((a, i) => (i === 0 ? { ...a, y: a.y - 6 } : a));
    const d: Drawing = { ...d0, contents: { ...d0.contents, atoms }, frame };
    const got = (await restyle(d, 'default', ACS_1996))!;
    expect(got.frame!.w).toBeLessThan(60);
    same(share(got, got.frame!), share(d, frame));
  });

  it('the picture of a structure changed by hand stays over it, there and back', async () => {
    const d0 = await made();
    const atoms = d0.contents.atoms.map((a, i) => (i === 0 ? { ...a, y: a.y - 6 } : a));
    const d: Drawing = { ...d0, contents: { ...d0.contents, atoms } };
    const got = (await restyle(d, 'default', ACS_1996))!;
    expect(got.fromPicture!.at.w).toBeLessThan(60);
    same(share(got, got.fromPicture!.at), share(d, d.fromPicture!.at));
    const back = (await restyle(got, 'match', ACS_1996))!;
    expect(back.fromPicture!.at.w).toBeCloseTo(d.fromPicture!.at.w, 4);
    expect(back.contents.atoms[0].y).toBeCloseTo(atoms[0].y, 3);
  });
});
