// File > Print > Pure Black and White: words stay readable on what is under them; and Picture
// Quality: the size a picture is made at for the size it is drawn.
import { describe, expect, it } from 'vitest';
import { inkFixes, type InkFill, type InkText } from '../src/ui/print-ink';
import { graySvgUrl, printedPixels } from '../src/ui/print-pictures';

const box = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 });
const fill = (order: number, ink: InkFill['ink'], b = box(0, 0, 100, 50)): InkFill => ({ order, ink, ...b });
const text = (order: number, white: boolean, b = box(10, 10, 60, 22)): InkText => ({ order, white, ...b });
const fixes = (f: InkFill[], t: InkText[], covers?: (i: number) => boolean) => { const r = inkFixes(f, t, covers); return { whiten: [...r.whiten], blacken: [...r.blacken] }; };

describe('words in black and white', () => {
  it('makes a black fill under black words white, and leaves white words on it', () => {
    expect(fixes([fill(1, 'black')], [text(2, false)])).toEqual({ whiten: [0], blacken: [] });
    expect(fixes([fill(1, 'black')], [text(2, true)])).toEqual({ whiten: [], blacken: [] });
  });
  it('makes white words black on white, on nothing, and on a fill made white', () => {
    expect(fixes([fill(1, 'white')], [text(2, true)]).blacken).toEqual([0]);
    expect(fixes([], [text(2, true)]).blacken).toEqual([0]);
    expect(fixes([fill(1, 'black')], [text(2, true), text(3, false)])).toEqual({ whiten: [0], blacken: [0] });
  });
  it('leaves fills over, beside or lower than the words, and shapes that only have them in their box', () => {
    expect(fixes([fill(5, 'black')], [text(2, false)]).whiten).toEqual([]);
    expect(fixes([fill(1, 'black', box(70, 0, 100, 50))], [text(2, false)]).whiten).toEqual([]);
    expect(fixes([fill(1, 'black', box(0, 15, 100, 18))], [text(2, false)]).whiten).toEqual([]);
    expect(fixes([fill(1, 'black')], [text(2, false)], () => false).whiten).toEqual([]);
  });
  it('stops at a white fill over a dark one, and leaves words on a picture', () => {
    expect(fixes([fill(1, 'black'), fill(2, 'white')], [text(3, false)]).whiten).toEqual([]);
    expect(fixes([fill(1, 'other')], [text(2, true)])).toEqual({ whiten: [], blacken: [] });
  });
});

describe('the pixels a picture prints with', () => {
  // 96 px is an inch: a 3 x 1.5 in box at 300 dpi is 900 x 450 dots
  const d = { w: 288, h: 144 };
  it('are the box at the dots per inch chosen, never more than the picture has', () => {
    expect(printedPixels(6000, 3000, { ...d, fill: 'meet' }, 300)).toEqual({ w: 900, h: 450 });
    expect(printedPixels(600, 300, { ...d, fill: 'meet' }, 1200)).toBeNull();
  });
  it('are counted along each side of a stretched one, and by the larger for one that fills its box', () => {
    expect(printedPixels(3000, 3000, { w: 96, h: 768, fill: 'stretch' }, 300)).toEqual({ w: 300, h: 2400 });
    expect(printedPixels(3000, 3000, { ...d, fill: 'slice' }, 300)).toEqual({ w: 900, h: 900 });
  });
});

it('an SVG picture is made gray and stays an SVG', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#ff0000"/><text>µ</text></svg>';
  const want = svg.replace('#ff0000', '#363636'); // 0.2126 x 255 = 54 (ITU-R BT.709-6, item 3.2)
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(svg)));
  for (const src of [`data:image/svg+xml,${encodeURIComponent(svg)}`, `data:image/svg+xml;base64,${b64}`]) expect(decodeURIComponent((await graySvgUrl(src)).split(',')[1])).toBe(want);
  expect(await graySvgUrl('data:image/svg+xml,%E0%A4%A')).toBe('data:image/svg+xml,%E0%A4%A');
});
