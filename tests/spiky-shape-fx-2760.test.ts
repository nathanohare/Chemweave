// Soft edges of a star of thin spikes (coordinators #2760), which took over half a minute. In a file of its own, with nothing imported that the
// code before the fix doesn't have, so it can be run there too.
import { expect, it } from 'vitest';
import type { Shape } from '../src/model';
import { shapeFx } from '../src/render/shape-fx';

it('soft edges of a star of 28 thin spikes are drawn in a moment', () => {
  const star = Array.from({ length: 56 }, (_, i) => { const r = i % 2 ? 150 : 30, a = (i * Math.PI) / 28; return { x: 200 + r * Math.cos(a), y: 200 + r * Math.sin(a) }; });
  const t = performance.now(), got = shapeFx({ id: 1, kind: 'geo', geo: 'ellipse', x1: 0, y1: 0, x2: 400, y2: 400, filled: true, softEdge: 5 } as unknown as Shape, [star], '#3366cc');
  expect(performance.now() - t).toBeLessThan(6000);
  expect(got.fill!.length).toBeGreaterThan(5);
}, 120_000);
