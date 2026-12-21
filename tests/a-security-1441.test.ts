// @vitest-environment jsdom
//
// Colors written in a way CSS doesn't take, read alike by every reader, and a link's two ends
// trimmed alike.

import { describe, expect, it } from 'vitest';
import { allowedLink } from '../src/text/own-copy';
import { blankEnd } from '../src/text/invisible';
import { parseColor, readColor } from '../src/render/vector';
import { hex6 } from '../src/io/ooxml';
import { htmlToRich } from '../src/text/html';
import { previewBackground } from '../src/cli/tool-args';
import type { Picture } from '../src/render/picture';

// CSS Color Module Level 4, §5.1 "The RGB functions": rgb() is written with spaces between its
// three parts (the modern syntax) or with commas between all of them (the legacy syntax), never
// with the two mixed; and a number has digits after its point when it has a point (CSS Syntax
// Module Level 3, §4.3.12 "Consume a number"). So "rgb(1, 2 3)" and "rgb(1.  2 3)" are no colors,
// and "rgb(200 0 0)" and "rgb(200, 0, 0)" are both #c80000 (200 = 0xc8).
const DAMAGED = ['rgb(1, 2 3)', 'rgb(1.  2 3)', 'rgb(1 2, 3)'];

describe('a color written in a way CSS does not take', () => {
  it('is no color to the vector picture writers (black, as any unknown color)', () => {
    for (const c of DAMAGED) {
      expect(readColor(c)).toBeNull();
      expect(parseColor(c)).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    }
    expect(readColor('rgb(200 0 0)')).toEqual({ r: 200, g: 0, b: 0, a: 1 });
    expect(readColor('rgb(200, 0, 0, 0.5)')).toEqual({ r: 200, g: 0, b: 0, a: 0.5 });
  });

  it('is black in an Office file, and a well-written one keeps its color', () => {
    for (const c of DAMAGED) expect(hex6(c)).toBe('000000');
    expect(hex6('rgb(200 0 0)')).toBe('C80000');
    expect(hex6('rgb(200, 0, 0)')).toBe('C80000');
    // (as before: a name of no color is black, and rgb(999, 0, 0) is red, as CSS clamps a part)
    expect(hex6('constructor')).toBe('000000');
    expect(hex6('rgb(999, 0, 0)')).toBe('FF0000');
  });

  it('gives pasted text no color, and a well-written one keeps its color', () => {
    const colorOf = (css: string): unknown => {
      const t = htmlToRich(`<p><span style="color: ${css}">x</span></p>`);
      return JSON.stringify(t).match(/"color":"([^"]*)"/)?.[1];
    };
    for (const c of DAMAGED) expect(colorOf(c)).toBeUndefined();
    expect(colorOf('rgb(200 0 0)')).toBe('#c80000');
    expect(colorOf('rgb(200, 0, 0)')).toBe('#c80000');
  });

  it('is not read as a light color when choosing what a preview picture is put on', () => {
    // (a drawing all in near-white is put on dark; one in a color that can't be read, on white)
    const picture = (fill: string) => ({ box: { x1: 0, y1: 0, x2: 10, y2: 10 }, items: [{ kind: 'path', segs: [], fill }] }) as unknown as Picture;
    expect(previewBackground(picture('rgb(250 250 250)'))).toBe('#202020');
    expect(previewBackground(picture('rgb(250, 250 250)'))).toBe('white');
  });
});

describe("a link's end", () => {
  // (U+E0020 TAG SPACE is a Default_Ignorable_Code_Point, Unicode's DerivedCoreProperties.txt,
  // and two UTF-16 units long)
  it('is trimmed of an invisible character beyond U+FFFF, as its start is', () => {
    expect(blankEnd('x\u{E0020}')).toBe(1);
    expect(blankEnd('x\u{E0020}\u200b \u{E007F}')).toBe(1);
    expect(blankEnd('x\u{1F600}')).toBe(3);
    expect(blankEnd('\u{E0020}')).toBe(0);
    // (a lone surrogate at the end is no character of the set, and stays)
    expect(blankEnd('x\udb40')).toBe(2);
    expect(allowedLink('javascript:x\u{E0020}')).toBe(false);
    expect(allowedLink('\u{E0020}https://example.org/\u{E0020}')).toBe(true);
  });
});
