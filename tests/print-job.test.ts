// File > Print: the pages picked, how they are laid out on the paper, and the choices kept.
import { describe, expect, it } from 'vitest';
import { cleanOptions, defaultOptions, layOutSheets, parsePageRange, pickPages, placeOnSheet, sheetLayout, type SheetLayout } from '../src/print-job';

const none = { top: 0, right: 0, bottom: 0, left: 0 };
const L = (o: Partial<SheetLayout>): SheetLayout => ({ paper: null, orientation: 'auto', margins: none, scaling: 'fit', scale: 1, perSheet: 1, ...o });
const letter = { w: 612, h: 792 };

describe('page ranges', () => {
  it('reads pages, ranges and an open end, in the order typed', () => {
    expect(parsePageRange('1-3, 5, 8-', 10)).toEqual({ pages: [0, 1, 2, 4, 7, 8, 9] });
    expect(parsePageRange('5; 2', 5)).toEqual({ pages: [4, 1] });
    expect(parsePageRange('2–3', 5)).toEqual({ pages: [1, 2] });
  });
  it.each(['', ' , ', '0', '6', '3-1', '2-9', 'a', '1-2-3', '-3', '1.5', '9'.repeat(30)])('says what is wrong with "%s"', (t) => {
    expect(parsePageRange(t, 5)).toHaveProperty('error');
  });
  it('picks the current page, and the odd or even pages of those picked', () => {
    expect(pickPages(5, { which: 'current', range: '', parity: 'all' }, 3)).toEqual({ pages: [3] });
    expect(pickPages(5, { which: 'all', range: '', parity: 'odd' })).toEqual({ pages: [0, 2, 4] });
    expect(pickPages(9, { which: 'custom', range: '2-5', parity: 'even' })).toEqual({ pages: [1, 3] });
  });
});

describe('pages on the paper', () => {
  it('passes a page through untouched when it prints as it is', () => {
    expect(layOutSheets([{ html: '<svg/>', ...letter }], L({}))).toEqual({ pages: ['<svg/>'], ...letter, scale: 1 });
  });
  it('centers a small drawing at its own size inside the margins, and shrinks a large one to fit', () => {
    const half = { top: 36, right: 36, bottom: 36, left: 36 };
    const small = placeOnSheet({ w: 100, h: 50 }, L({ paper: letter, margins: half, scaling: 'actual', orientation: 'portrait' }));
    expect(small.scale).toBe(1);
    expect(small.cells[0]).toEqual({ x: 256, y: 371, w: 100, h: 50 });
    const big = placeOnSheet({ w: 1080, h: 200 }, L({ paper: letter, margins: half, scaling: 'actual', orientation: 'portrait' }));
    expect(big.scale).toBeCloseTo(0.5);
  });
  it('turns the paper by itself when the page fits better on its side', () => {
    const at = placeOnSheet({ w: 720, h: 405 }, L({ paper: letter }));
    expect([at.w, at.h]).toEqual([792, 612]);
  });
  it('puts two upright pages side by side on paper turned on its side', () => {
    const at = placeOnSheet(letter, L({ perSheet: 2 }));
    expect([at.w, at.h, at.cols, at.rows]).toEqual([792, 612, 2, 1]);
  });
  it.each([[2, 3], [4, 2], [6, 1], [9, 1], [16, 1]] as const)('%i pages per sheet puts 5 pages on %i sheets, all inside the paper', (n, sheets) => {
    const out = layOutSheets(Array.from({ length: 5 }, (_, i) => ({ html: `<p>${i}</p>`, ...letter })), L({ perSheet: n }));
    expect(out.pages).toHaveLength(sheets);
    expect((out.pages.join('').match(/print-cell/g) ?? [])).toHaveLength(5);
    for (const c of placeOnSheet(letter, L({ perSheet: n })).cells) {
      expect(c.x).toBeGreaterThanOrEqual(-0.01);
      expect(c.x + c.w).toBeLessThanOrEqual(out.w + 0.01);
      expect(c.y + c.h).toBeLessThanOrEqual(out.h + 0.01);
    }
  });
  it('prints at the custom scale', () => {
    const o = { ...defaultOptions('drawing'), scaling: 'custom' as const, scalePct: 50 };
    expect(placeOnSheet({ w: 100, h: 100 }, sheetLayout(o, letter)).scale).toBe(0.5);
  });
  it('keeps sizes finite when the margins leave no room', () => {
    const at = placeOnSheet(letter, L({ paper: letter, margins: { top: 400, right: 400, bottom: 400, left: 400 } }));
    expect(at.scale).toBeGreaterThan(0);
    expect(Number.isFinite(at.cells[0].x)).toBe(true);
  });
});

describe('a page with margins of its own', () => {
  it('prints at actual size on its paper, moved onto it rather than made smaller', () => {
    const at = placeOnSheet({ w: 576, h: 756 }, { ...L({ paper: letter, margins: { top: 36, right: 36, bottom: 36, left: 100 } }), scaling: 'actual', ownMargins: true });
    expect(at.scale).toBe(1);
    expect(at.cells[0]).toEqual({ x: 36, y: 18, w: 576, h: 756 });
  });
});

describe('the choices kept', () => {
  it('drops damaged ones, and always starts with every page', () => {
    const o = cleanOptions('document', { color: 'sepia', pictureDpi: 150, perSheet: 3, paper: 'constructor', scalePct: 9999, marginIn: { top: 'x', left: 99 }, which: 'custom', range: '9', copies: 50 });
    const d = defaultOptions('document');
    expect(o).toMatchObject({ color: 'color', pictureDpi: 600, perSheet: 1, paper: 'setup', scalePct: 400, which: 'all', range: '', copies: 1 });
    expect(o.marginIn).toEqual({ ...d.marginIn, left: 5 });
    expect(cleanOptions('sheet', null)).toEqual(defaultOptions('sheet'));
  });
});
