// @vitest-environment jsdom
// Make Editable: a structure that fills most of its picture, gray paper, signs and unsure words in
// conditions, a drawn cyclobutane, and a figure's area and the picture's place when the style changes.
// The pictures are drawn here, pixel by pixel; the text is what a text reader would answer.
import { describe, expect, it, vi } from 'vitest';
import type { Pixels } from '../src/recognise/picture';

let decoded: Pixels | null = null;
vi.mock('../src/ui/import-structures', () => ({ decodePicture: vi.fn(async () => decoded) }));

import { cardPixels, inkBox, whitePaper } from '../src/recognise/picture';
import { findDrawings } from '../src/recognise/find';
import { schemeParts } from '../src/recognise/leftover';
import { findFrames, withoutFrames } from '../src/recognise/frames';
import { captionsFrom, marksOf, textRuns, type ReadLine } from '../src/recognise/scheme-extras';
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

  /** The parts found, and whether the whole picture is read as one instead. */
  const partsOf = (p: Pixels) => schemeParts(p, 5) ?? [];
  const eachAlone = (p: Pixels, rings: P[][]) => {
    const got = partsOf(p);
    expect(got).toHaveLength(rings.length);
    for (const r of rings) expect(got.some((b) => covers(b, r))).toBe(true);
  };
  const box = (p: Pixels, x1: number, y1: number, x2: number, y2: number) => { fill(p, x1, y1, x2, y1 + 1); fill(p, x1, y2 - 1, x2, y2); fill(p, x1, y1, x1 + 1, y2); fill(p, x2 - 1, y1, x2, y2); };

  it('the structures in a ruled grid are each read on their own', () => {
    const p = blank(600, 400);
    box(p, 10, 10, 589, 389); fill(p, 299, 10, 300, 389); fill(p, 10, 199, 589, 200);
    const rings = [[155, 105], [445, 105], [155, 295], [445, 295]].map(([x, y]) => hexagon(x, y, 50));
    rings.forEach((r) => ring(p, r));
    eachAlone(p, rings);
    // two rules at the sides and one across the middle
    const q = blank(400, 300);
    fill(q, 10, 10, 11, 289); fill(q, 388, 10, 389, 289); fill(q, 10, 149, 389, 150);
    const two = [hexagon(200, 75, 45), hexagon(200, 225, 45)];
    two.forEach((r) => ring(q, r));
    eachAlone(q, two);
  });

  it('a border, whole or dashed, and an oval or part of a circle with arrowheads are passed over', () => {
    const two = [hexagon(95, 150, 28), hexagon(205, 150, 28)];
    const shapes: ((p: Pixels) => void)[] = [
      (p) => box(p, 8, 8, 291, 291),
      (p) => { for (let i = 8; i < 288; i += 12) { fill(p, i, 8, i + 7, 9); fill(p, i, 290, i + 7, 291); fill(p, 8, i, 9, i + 7); fill(p, 290, i, 291, i + 7); } },
      (p) => ring(p, Array.from({ length: 90 }, (_, i) => [150 + 140 * Math.cos((i * Math.PI) / 45), 150 + 110 * Math.sin((i * Math.PI) / 45)])),
      (p) => {
        const at = (i: number): P => [150 + 140 * Math.cos((i * Math.PI) / 45), 150 + 140 * Math.sin((i * Math.PI) / 45)];
        for (let i = 0; i < 70; i++) line(p, at(i), at(i + 1));
        for (const i of [20, 45, 70]) { const [x, y] = at(i); for (let k = -5; k <= 5; k++) line(p, [x + k, y - 5], [x, y + 5]); }
      },
    ];
    for (const draw of shapes) { const p = blank(300, 300); draw(p); two.forEach((r) => ring(p, r)); eachAlone(p, two); }
  });

  it('a macrocycle with a small structure inside its box, and an L or C shaped chain round one, are read', () => {
    const whole = (p: Pixels, pts: P[]) => { const got = schemeParts(p, 5); expect(got === null || (got.length === 1 && covers(got[0], pts))).toBe(true); };
    // a six-membered ring filling the picture; an eight-membered one; a zigzag ring of 18; the small ring in the middle or above it
    const eight: P[] = Array.from({ length: 8 }, (_, i) => [150 + 135 * Math.cos(((i + 0.5) * Math.PI) / 4), 150 + 135 * Math.sin(((i + 0.5) * Math.PI) / 4)]);
    const zigzag: P[] = Array.from({ length: 18 }, (_, i) => { const r = i % 2 ? 140 : 118; return [150 + r * Math.cos((i * Math.PI) / 9), 150 + r * Math.sin((i * Math.PI) / 9)]; });
    for (const big of [hexagon(150, 150, 135), eight, zigzag]) for (const y of [150, 90]) {
      const p = blank(300, 300);
      ring(p, big); ring(p, hexagon(150, y, 16));
      whole(p, big);
    }
    const down: P[] = Array.from({ length: 10 }, (_, i) => [i % 2 ? 26 : 10, 10 + i * 29]);
    const across: P[] = Array.from({ length: 9 }, (_, i) => [40 + i * 29, i % 2 ? 287 : 271]);
    const top: P[] = Array.from({ length: 9 }, (_, i) => [39 + i * 29, i % 2 ? 10 : 26]);
    for (const chain of [[...down, ...across], [...[...top].reverse(), ...down, ...across]]) {
      const p = blank(300, 300);
      chain.slice(1).forEach((b, i) => line(p, chain[i], b));
      ring(p, hexagon(190, 140, 30));
      whole(p, chain);
    }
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

  it('a gray card on a white page: the structure is taken out of it, the card and what else is on it kept', async () => {
    const p = blank(400, 300);
    for (let y = 40; y < 240; y++) for (let x = 20; x < 220; x++) p.data.set([240, 240, 240, 255], (y * 400 + x) * 4);
    const on = hexagon(120, 120, 60);
    ring(p, on);
    const name = word(p, 90, 215, 6);
    const made = await makeEditable(readsRing(), pictureOf(p), 'match', ACS_1996);
    expect(made?.drawing.contents.atoms).toHaveLength(6);
    const rest = pngOf(made!.drawing.contents.shapes.find((s) => s.kind === 'picture')!.src!);
    // (no black left, and no white either: the card's gray)
    on.forEach((a, i) => { const d = darkness(rest, mid(a, on[(i + 1) % 6])); expect(d).toBeGreaterThan(0.04); expect(d).toBeLessThan(0.08); });
    expect(darkness(rest, [name[0] + 2, name[1] + 4])).toBeGreaterThan(0.9);
    expect(darkness(rest, [300, 100])).toBe(0);
  });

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

  it('keeps a minus before a temperature, however unsure the reader is of it, and a percent sign after a number', () => {
    const p = blank(200, 50);
    fill(p, 10, 24, 14, 25);
    const t = word(p, 17, 20, 2), c = word(p, 37, 20, 2);
    const words: W[] = [{ t: '78', box: t, c: 95 }, { t: '°C', box: c, c: 90 }];
    const dash: [number, number, number, number] = [10, 24, 14, 25];
    for (const got of [read(p, [{ t: '-', box: dash, c: 90 }, ...words]), read(p, [{ t: '−', box: dash, c: 12 }, ...words]), read(p, words)]) {
      expect(text(got)[0]).toMatch(/^[-−]78 °C$/);
      expect(got[0].x).toBe(10);
      expect(got[0].marks).toHaveLength(5);
    }
    // the two strokes of an equals sign the reader gave no word for are that sign, never a minus
    const eq = blank(200, 50);
    const T = word(eq, 5, 20, 1); fill(eq, 16, 23, 21, 23); fill(eq, 16, 26, 21, 26); const n25 = word(eq, 25, 20, 2), deg25 = word(eq, 45, 20, 2);
    expect(text(read(eq, [{ t: 'T', box: T, c: 95 }, { t: '25', box: n25, c: 95 }, { t: '°C', box: deg25, c: 90 }]))[0]).toMatch(/^T ?= ?25 °C$/);
    // after another word too, and a range stays a range
    const q = blank(200, 50);
    const thf = word(q, 10, 20, 3); fill(q, 40, 24, 44, 25); const a = word(q, 47, 20, 2), b = word(q, 67, 20, 2);
    const four = (dashC: number): W[] => [{ t: 'THF,', box: thf, c: 95 }, { t: '-', box: [40, 24, 44, 25], c: dashC }, { t: '78', box: a, c: 95 }, { t: '°C', box: b, c: 95 }];
    expect(text(read(q, four(95)))).toEqual(['THF, -78 °C']);
    expect(text(read(q, four(5)))).toEqual(['THF, -78 °C']);
    const r = blank(200, 50);
    const n = word(r, 10, 20, 2); const pc = word(r, 28, 20, 1), aq = word(r, 90, 20, 2);
    expect(text(read(r, [{ t: '50', box: n, c: 95 }, { t: '%', box: pc, c: 90 }, { t: 'aq', box: aq, c: 95 }]))).toEqual(['50 %', 'aq']);
    // a line far to the left of a number, or by one that is no temperature, is no minus
    const s = blank(200, 50);
    fill(s, 10, 24, 14, 25); const far = word(s, 60, 20, 2), deg = word(s, 80, 20, 2);
    expect(text(read(s, [{ t: '78', box: far, c: 95 }, { t: '°C', box: deg, c: 95 }]))).toEqual(['78 °C']);
    expect(text(read(p, [{ t: '78', box: t, c: 95 }, { t: 'mg', box: c, c: 95 }]))).toEqual(['78 mg']);
  });

  it('text beside a word left in the picture is not centered with the lines above and below, over that word', () => {
    const p = blank(260, 80);
    const wide = word(p, 10, 10, 20), a = word(p, 10, 22, 2), odd = word(p, 40, 22, 3), b = word(p, 75, 22, 3), under = word(p, 10, 34, 12);
    const w = (t: string, box: W['box'], c = 95): W => ({ t, box, c });
    const caps = captionsFrom([{ words: [w('NaBH4,methanolandwater', wide)], base: 18 }, { words: [w('80', a), w('x~', odd, 12), w('12h', b)], base: 30 }, { words: [w('thenworkup', under)], base: 42 }], p, marksOf(p));
    expect(text(caps)).toEqual(['NaBH4,methanolandwater', '80', '12h', 'thenworkup']);
    expect(caps.map((c) => c.center)).toEqual([false, false, false, false]);
    expect(caps.map((c) => c.x)).toEqual([10, 10, 75, 10]);
  });

  it('keeps the charge of an ion, which the reader leaves out or reads as another sign', () => {
    const cases: [string, 'minus' | 'plus', string][] = [['cl', 'minus', 'Cl⁻'], ['OH', 'minus', 'OH⁻'], ['CI~', 'minus', 'Cl⁻'], ['Na', 'plus', 'Na⁺'], ['Br"', 'minus', 'Br⁻']];
    for (const [read1, sign, want] of cases) for (const boxed of [false, true]) {
      const p = blank(200, 50), a = word(p, 10, 20, 2);
      fill(p, 24, 21, 27, 21);
      if (sign === 'plus') { fill(p, 24, 21, 28, 21); fill(p, 26, 19, 26, 23); }
      const next = word(p, 38, 20, 3);
      const caps = read(p, [{ t: read1, box: boxed ? [a[0], a[1] - 1, 28, a[3]] : a, c: 95 }, { t: 'aq.', box: next, c: 95 }]);
      expect(text(caps), read1).toEqual([`${want} aq.`]);
      // its mark is the caption's: none of it is left in the picture
      expect(caps[0].marks).toHaveLength(6);
      expect(textRuns(caps[0].lines[0])).toEqual([{ text: want.replace('⁻', '-').replace('⁺', '+'), formula: true }, { text: ' aq.' }]);
    }
  });

  it('leaves a charge with a number as it was read, and the sign in the picture', () => {
    for (const boxed of [false, true]) {
      const p = blank(200, 50), a = word(p, 10, 20, 3);
      fill(p, 32, 18, 34, 22); fill(p, 36, 20, 39, 20);
      const caps = read(p, [{ t: 'SO4', box: boxed ? [a[0], 18, 34, a[3]] : a, c: 95 }]);
      expect(text(caps)).toEqual(['SO4']);
    }
    // (a solvent is no ion, and no formula of elements)
    const q = blank(200, 50), b = word(q, 10, 20, 3);
    fill(q, 31, 21, 34, 21);
    for (const t of ['THF', 'DMF']) expect(text(read(q, [{ t, box: b, c: 95 }]))).toEqual([t]);
    expect(textRuns('THF⁻ and Cl⁻')).toEqual([{ text: 'THF- and ' }, { text: 'Cl-', formula: true }]);
    // (a plus or hyphen the reader gave with the word is no charge: NaOH + HCl set close, Ph- as part of a name)
    expect(textRuns('NaOH+ HCl, Ph- group')).toEqual([{ text: 'NaOH+ HCl, Ph- group' }]);
  });

  it('takes no other dash for a charge: one between words, one after a word that is no formula', () => {
    const p = blank(200, 50), a = word(p, 10, 20, 2);
    fill(p, 24, 24, 27, 24);
    expect(text(read(p, [{ t: 'OH', box: a, c: 95 }]))).toEqual(['OH']);
    const q = blank(200, 50), b = word(q, 10, 20, 4);
    fill(q, 38, 21, 41, 21);
    expect(text(read(q, [{ t: 'then', box: b, c: 95 }]))).toEqual(['then']);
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

  it('an empty box longer than it is high is a box', () => {
    const p = blank(300, 160);
    fill(p, 20, 20, 220, 21); fill(p, 20, 79, 220, 80); fill(p, 20, 20, 21, 80); fill(p, 219, 20, 220, 80);
    expect(findFrames(p)).toHaveLength(1);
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

  it('a picture box saved at the other style\'s size comes right at the next change', async () => {
    const d0 = await made();
    const atoms = d0.contents.atoms.map((a, i) => (i === 0 ? { ...a, y: a.y - 6 } : a));
    const right = (await restyle({ ...d0, contents: { ...d0.contents, atoms } }, 'default', ACS_1996))!;
    // as an older version left it: the structure in the default style, the box still the original's size
    const old: Drawing = { ...right, fromPicture: { ...right.fromPicture!, at: d0.fromPicture!.at } };
    const got = (await restyle(old, 'match', ACS_1996))!;
    expect(got.fromPicture!.at.w).toBeCloseTo(d0.fromPicture!.at.w, 4);
    expect(got.fromPicture!.at.h).toBeCloseTo(d0.fromPicture!.at.h, 4);
  });
});

describe('a card darker than light gray', () => {
  const CARD: [number, number, number] = [190, 190, 190];
  /** A white page with such a card on it. */
  const carded = () => {
    const p = blank(700, 300);
    for (let y = 20; y < 280; y++) for (let x = 20; x < 400; x++) p.data.set([...CARD, 255], (y * 700 + x) * 4);
    return p;
  };
  it('has its boxes and arrows found, and taken off it', () => {
    const p = carded();
    // (a box 2 pixels thick, and an arrow with a solid head)
    for (const y of [50, 170]) line(p, [50, y], [180, y]);
    for (const x of [50, 180]) line(p, [x, 50], [x, 170]);
    word(p, 100, 105, 5);
    line(p, [220, 110], [340, 110]);
    for (let x = 340; x <= 364; x++) fill(p, x, 110 - Math.round((364 - x) / 3), x, 110 + Math.round((364 - x) / 3));
    const { p: bare, frames } = withoutFrames(p);
    expect(frames).toHaveLength(1);
    expect(frames[0].x1).toBeCloseTo(50, -1);
    // (the card's gray where the box was)
    expect([...bare.data.subarray((50 * 700 + 90) * 4, (50 * 700 + 90) * 4 + 3)]).toEqual(CARD);
    const made = editableFromParts([], p, 0.5, 'match', ACS_1996, [], []);
    expect(made.contents.arrows).toHaveLength(1);
    expect(made.contents.shapes.filter((s) => s.kind === 'rect')).toHaveLength(1);
  });
  it('keeps colored ink as light as the card', () => {
    const p = carded(), on = hexagon(120, 140, 60);
    ring(p, on);
    // (orange of the card's own luminance: 0.299 r + 0.587 g + 0.114 b)
    const orange = [255, 178, 81];
    expect(Math.round(0.299 * orange[0] + 0.587 * orange[1] + 0.114 * orange[2])).toBe(190);
    for (let y = 100; y < 106; y++) for (let x = 250; x < 330; x++) p.data.set([...orange, 255], (y * 700 + x) * 4);
    const card = cardPixels(p, 20);
    expect(card[200 * 700 + 300]).toBe(1);
    expect(card[103 * 700 + 290]).toBe(0);
    expect(schemeParts(p, 10)).toHaveLength(1);
    // (a tinted card is one all the same, and so is a noisy one)
    const tint = blank(300, 300, [214, 226, 200]);
    for (let i = 0; i < 300 * 300; i++) for (let c = 0; c < 3; c++) tint.data[i * 4 + c] += (i * 7 + c) % 5 - 2;
    expect(cardPixels(tint, 20).reduce((n, x) => n + x, 0)).toBe(300 * 300);
  });
});
