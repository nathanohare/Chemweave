import { expect, it } from 'vitest';
import { idsAfterPaste } from '../src/si/table-ids';

it('names thousands of pasted lines that say the same without stalling (coordinators #2680)', () => {
  const n = 4000, cell = (s: string) => JSON.stringify([s]), from = [[cell('Compound')]], to = [[cell('Compound')], ...Array.from({ length: n }, () => [cell('x')])];
  const t0 = performance.now();
  const got = idsAfterPaste('table1', { rows: ['0'], cols: ['0'] }, from, to, { r: 1, c: 0 }, { r: n, c: 0 }, 1);
  expect(performance.now() - t0).toBeLessThan(5000);
  expect(new Set(got.rows).size).toBe(n + 1);
}, 30_000);
