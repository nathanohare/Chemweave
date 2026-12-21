// File > Print > Color: the pages' colors in Grayscale and Pure Black and White.
// Expected grays are the Rec. 709 luminance weights (ITU-R BT.709-6, item 3.2): 0.2126 R + 0.7152 G + 0.0722 B.
import { describe, expect, it } from 'vitest';
import { printColor, recolorMarkup } from '../src/print-color';

describe('print colors', () => {
  it('makes grays by luminance, keeping see-through colors see-through', () => {
    expect(printColor('#ff0000', 'gray', 'fill')).toBe('#363636'); // 0.2126 × 255 = 54
    expect(printColor('#0f0', 'gray', 'line')).toBe('#b6b6b6'); // 0.7152 × 255 = 182
    expect(printColor('rgba(0, 0, 255, 0.5)', 'gray', 'fill')).toBe('rgba(18,18,18,0.5)'); // 0.0722 × 255 = 18
    expect(printColor('hsl(0 100% 50%)', 'gray', 'fill')).toBe('#363636');
    expect(printColor('crimson', 'gray', 'fill')).toMatch(/^#(..)\1\1$/);
    for (const v of ['none', 'transparent', 'currentColor']) expect(printColor(v, 'gray', 'fill')).toBe(v);
  });
  it('prints text and lines black and light fills white', () => {
    expect(printColor('orange', 'bw', 'text')).toBe('#000000');
    expect(printColor('#ffff00', 'bw', 'fill')).toBe('#ffffff');
    expect(printColor('#c00000', 'bw', 'fill')).toBe('#000000');
    expect(printColor('#ffffff', 'bw', 'line')).toBe('#ffffff');
  });
  it('changes attributes, styles and style sheets, and never the words, references or pictures', () => {
    const src = '<svg><style>.a{fill:red}</style><rect fill="url(#red)" stroke="red"/><text fill="yellow">color: red #ff0000</text><image href="data:image/png;base64,red"/><td style="color:#f00;background:#ff0;border:1px solid blue">red</td></svg>';
    const out = recolorMarkup(src, 'bw');
    expect(out).toContain('url(#red)');
    expect(out).toContain('stroke="#000000"');
    expect(out).toContain('<text fill="#000000">color: red #ff0000</text>');
    expect(out).toContain('base64,red');
    expect(out).toContain('color:#000000;background:#ffffff;border:1px solid #000000');
    expect(out).toContain('.a{fill:#000000}');
    expect(recolorMarkup(src, 'color')).toBe(src);
  });
});
