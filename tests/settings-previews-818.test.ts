// @vitest-environment jsdom
//
// Drawing Style's preview (batch 818): the Arrowhead width magnifier brackets what the setting is,
// each barb's reach from the shaft's middle (the box's "2.5 line widths each side"), not the whole span.
import { describe, expect, it } from 'vitest';
import { sampleDrawing, schemeSpan } from '../src/ui/settings-previews';
import { STYLE_PRESETS } from '../src/drawing-styles';

// (jsdom has no 2-D canvas: a stand-in that measures text roughly is all the sample drawing needs)
const ctx = new Proxy({ measureText: (t: string) => ({ width: t.length * 5, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }) } as Record<string | symbol, unknown>, {
  get: (o, k) => (k in o ? o[k] : () => undefined), set: (o, k, v) => { o[k] = v; return true; },
});
(HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = () => ctx;

describe('Arrowhead width preview', () => {
  it('brackets the half width its label gives', () => {
    const doc = sampleDrawing({ ...STYLE_PRESETS[0].style, arrowHeadWidth: 4 });
    const s = schemeSpan(doc, 'headWidth', {})!;
    expect(s.label).toBe('4 pt');
    expect(Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y)).toBeCloseTo(4, 6);
  });
});
