// @vitest-environment jsdom
// A floating toolbox kept at a corner, in a short window in Touch Mode, where the drawing area is
// shorter than the toolbox's title: it ran over the status bar (found by the essentials sweep on
// pull requests, slides tab at 390 × 300). Its title now moves up over the rows above instead, as a
// toolbox placed by hand already did.
import { describe, expect, it } from 'vitest';
import { Toolboxes } from '../src/ui/toolboxes';

/** A toolbox frame whose box follows its style.top, with a 67 px title (Touch Mode). */
function frame(height: number): HTMLElement {
  const f = document.createElement('section');
  f.className = 'toolbox floating';
  const head = document.createElement('div');
  head.className = 'tb-head';
  Object.defineProperty(head, 'offsetHeight', { value: 67 });
  f.append(head);
  document.body.append(f);
  Object.defineProperty(f, 'offsetWidth', { value: 80 });
  f.getBoundingClientRect = () => {
    const top = parseFloat(f.style.top) || 0, h = Math.min(height, parseFloat(f.style.maxHeight) || height);
    return { left: 300, top, right: 380, bottom: top + h, width: 80, height: h, x: 300, y: top, toJSON() {} } as DOMRect;
  };
  return f;
}

/** keepOnScreen on its own, with the drawing area from `workTop` to `workBottom` and the box placed at its corner (6 px below the area's top). */
function keep(f: HTMLElement, workTop: number, workBottom: number): void {
  const work = document.createElement('main');
  work.getBoundingClientRect = () => ({ top: workTop, bottom: workBottom, left: 0, right: 390, width: 390, height: workBottom - workTop, x: 0, y: workTop, toJSON() {} }) as DOMRect;
  const self = {
    watchRows() {},
    clearFound() {},
    hooks: { get: () => ({ places: { main: { corner: 'right' } } }), work: () => work },
    frames: new Map([['main', f]]),
    toCorner(g: HTMLElement) { g.style.top = `${workTop + 6}px`; },
  };
  (Toolboxes.prototype.keepOnScreen as (this: unknown) => void).call(self);
}

describe('a toolbox kept at a corner in a short window', () => {
  it('ends above the status bar when the drawing area is shorter than its title', () => {
    const f = frame(400);
    keep(f, 215, 273);
    const r = f.getBoundingClientRect();
    expect(r.bottom).toBeLessThanOrEqual(273);
    // (its whole title still shows: 67 px and the frame)
    expect(r.height).toBeGreaterThanOrEqual(67);
  });

  it('stays at its corner when there is room', () => {
    const f = frame(400);
    keep(f, 121, 273);
    expect(f.getBoundingClientRect().top).toBe(127);
    expect(f.getBoundingClientRect().bottom).toBe(273);
  });
});
