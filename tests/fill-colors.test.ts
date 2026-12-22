// @vitest-environment jsdom
//
// The colors fills are really drawn in: what Check Accessibility reads text against, and what the
// color boxes offer. (Plumbing test: the colors are invented; the contrast rule, 4.5 to 1, is WCAG
// 2.2's success criterion 1.4.3.)

import { describe, expect, it } from 'vitest';
import { Doc, type Shape } from '../src/model';
import { checkDrawing } from '../src/accessibility';
import { usedColours } from '../src/colours';

describe('fills', () => {
  /** What Check Accessibility says about `color` text over a box filled as given. */
  const over = (fill: Partial<Shape>, color: string, inside = false) => {
    const d = new Doc();
    d.edit('make', () => {
      const runs = [{ text: 'Example', size: 10, color }];
      d.addShape({ kind: inside ? 'geo' : 'rect', geo: inside ? 'rect' : undefined, x1: 0, y1: 0, x2: 200, y2: 60, filled: true, ...fill, ...(inside ? { text: { runs } } : {}) });
      if (!inside) d.addCaption({ x: 60, y: 32, runs, justify: 'left' });
    });
    return checkDrawing(d).filter((i) => i.rule === 'contrast').map((i) => i.detail);
  };

  it.each([false, true])('Check Accessibility reads text on a faded, shaded or gradient fill against the colors it is drawn in (text in the shape: %s)', (inside) => {
    // faded black is drawn #b3b3b3 (70% white)
    expect(over({ color: '#000000', fill: 'faded' }, '#000000', inside)).toEqual([]);
    expect(over({ color: '#000000', fill: 'faded' }, '#ffffff', inside)[0]).toContain('#ffffff on #b3b3b3');
    // a blend: text has to stand out from both ends
    expect(over({ fillColor: '#000000', fill: 'gradient', fill2: '#ffffff' }, '#ffffff', inside)[0]).toContain('#ffffff on #ffffff');
    expect(over({ fillColor: '#ffee99', fill: 'gradient', fill2: '#ffffff' }, '#000000', inside)).toEqual([]);
    expect(over({ fillColor: '#000000', fill: 'shaded' }, '#ffffff', inside)).toHaveLength(1);
    // a solid fill as before
    expect(over({ color: '#000000' }, '#000000', inside)[0]).toContain('#000000 on #000000');
    expect(over({ color: '#000000' }, '#ffffff', inside)).toEqual([]);
    // see-through and faded together: half of #b3b3b3 over white
    expect(over({ color: '#000000', fill: 'faded', transparency: 0.5 }, '#ffffff', inside)[0]).toContain('#ffffff on #d9d9d9');
  });

  it('the color boxes offer the colors of shape text, table cells, gradients and patterns', () => {
    const d = new Doc();
    d.edit('make', () => {
      d.addShape({ kind: 'geo', geo: 'rect', x1: 0, y1: 0, x2: 40, y2: 20, filled: true, color: '#111111', fill: 'gradient', fill2: '#111112', text: { runs: [{ text: 'a', color: '#111113' }] } });
      d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 40, y2: 20, pattern: 'dots', patternColor: '#111114' });
      d.addShape({ kind: 'table', x1: 0, y1: 0, x2: 40, y2: 20, table: { cols: [40], rows: [[{ fill: '#111115', runs: [{ text: 'b', color: '#111116' }] }]], head: 0, lines: 'grid', title: [{ text: 't', color: '#111117' }], notes: [{ text: 'n', color: '#111118' }] } });
      // (a second color kept from a gradient since turned off is not in the drawing)
      d.addShape({ kind: 'rect', x1: 0, y1: 0, x2: 40, y2: 20, filled: true, fill2: '#222222', patternColor: '#222223' });
    });
    expect(usedColours(d).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `#11111${n}`));
  });
});
