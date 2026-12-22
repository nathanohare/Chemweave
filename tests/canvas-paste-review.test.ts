// @vitest-environment jsdom
//
// Pasted drawings resized with everything in them, and tables pasted with their cells' own look.

import { describe, expect, it } from 'vitest';
import { Doc } from '../src/model';
import { fitPasted } from '../src/io/fit-drawing';
import { parseHtmlTable } from '../src/io/table-clip';
import { keyframeDoc } from '../src/deck/canvas-export';
import { keyRect } from '../src/deck/canvas';

/** A bond, a text box with spacing, columns, tab stops and indents, and a bracket with a label size of its own. */
const drawing = () => {
  const d = new Doc();
  let text = 0, bracket = 0;
  d.edit('make', () => {
    const a = d.addAtom(0, 0), b = d.addAtom(d.style.bondLength, 0);
    d.addBond(a.id, b.id);
    text = d.addCaption({ x: 0, y: 40, justify: 'left', wrap: 200, cols: 2, colGap: 18, runs: [{ text: 'wide', size: 12, spacing: 3 }],
      paras: [{ firstLine: 10, indentRight: 8, linePt: 14, tabs: [{ pos: 36, kind: 'left' }] }] }).id;
    bracket = d.addShape({ kind: 'bracket', bracket: 'square', x1: 0, y1: 0, x2: 0, y2: 20, repeat: 'n', repeatLook: { size: 12, color: '#0000ff' } }).id;
  });
  return { d, text, bracket };
};
const HALF = { spacing: 1.5, colGap: 9, firstLine: 5, indentRight: 4, linePt: 7, tab: 18, label: 6 };
const sizes = (d: Doc, text: number, bracket: number) => {
  const c = d.captions.get(text)!, p = c.paras![0];
  return { spacing: c.runs[0].spacing, colGap: c.colGap, firstLine: p.firstLine, indentRight: p.indentRight, linePt: p.linePt, tab: p.tabs![0].pos, label: d.shapes.get(bracket)!.repeatLook!.size };
};

describe('a drawing pasted at half its size', () => {
  it('halves its character spacing, column gap, indents, tab stops and bracket label', () => {
    const { d, text, bracket } = drawing();
    fitPasted(d, { ...d.style }, d.style.bondLength / 2);
    expect(sizes(d, text, bracket)).toEqual(HALF);
    expect(d.shapes.get(bracket)!.repeatLook!.color).toBe('#0000ff');
  });
});

describe('a keyframe slide of a window twice the slide\'s size', () => {
  it('halves them as well', () => {
    const { d, text, bracket } = drawing(), size = { w: 960, h: 540 };
    const half = keyframeDoc(d, keyRect({ id: 1, x: 0, y: 0, zoom: 2 }, size), size);
    expect(sizes(half, text, bracket)).toEqual(HALF);
  });
});

describe('a table pasted from a web spreadsheet', () => {
  const cells = (html: string) => parseHtmlTable(`<table><tbody><tr>${html}</tr></tbody></table>`)![0].map((c) => c.runs);

  it('keeps the bold, italic, underline and color set on the cell itself', () => {
    expect(cells('<td style="overflow:hidden;font-weight:bold;color:#ff0000;">Yield</td><th style="font-style:italic;text-decoration:underline">t</th><td>plain</td>')).toEqual([
      [{ text: 'Yield', bold: true, color: '#ff0000' }], [{ text: 't', italic: true, underline: true }], [{ text: 'plain' }],
    ]);
    // (the text's own look wins over the cell's)
    expect(cells('<td style="font-weight:bold"><span style="font-weight:normal">a</span><div>b</div></td>')[0]).toEqual([{ text: 'a\n' }, { text: 'b', bold: true }]);
  });

  it('does not bring in white text without the dark fill it was on', () => {
    expect(cells('<td style="background-color:#1f3864;color:#ffffff;font-weight:bold">Entry</td>')[0]).toEqual([{ text: 'Entry', bold: true }]);
    expect(cells('<td style="background-color:#ffff00;color:#ff0000">Entry</td>')[0]).toEqual([{ text: 'Entry', color: '#ff0000' }]);
  });
});
