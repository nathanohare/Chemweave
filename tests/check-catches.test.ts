// The tally of what the Checks workflow stopped (scripts/check-catches.mjs).
import { describe, it, expect } from 'vitest';
// @ts-expect-error a plain JavaScript script
import { tally, toMarkdown } from '../scripts/check-catches.mjs';

const run = (id: number, pr: number, at: string, conclusion: string, failed: string[] = [], steps: string[] = ['build: smoke', 'tests: x']) => ({ id, pr, at, conclusion, failed, steps });

describe('check-catches tally', () => {
  it('counts a failure as caught when a later run on the same pull request passes', () => {
    const t = tally([
      run(1, 10, '2026-11-01T10:00:00Z', 'failure', ['build: smoke']),
      run(2, 10, '2026-11-01T11:00:00Z', 'success'),
      run(3, 11, '2026-11-02T10:00:00Z', 'failure', ['build: smoke']), // never fixed
    ]);
    const smoke = t.rows.find((r: { name: string }) => r.name === 'build: smoke');
    expect(smoke).toMatchObject({ failedRuns: 2, prs: 2, caught: 1, prNumbers: [10, 11] });
  });

  it('ignores cancelled runs and counts a check once per run', () => {
    const t = tally([
      run(1, 10, '2026-11-01T10:00:00Z', 'cancelled', ['build: smoke']),
      run(2, 10, '2026-11-01T11:00:00Z', 'failure', ['build: smoke', 'build: smoke']),
      run(3, 10, '2026-11-01T12:00:00Z', 'success'),
    ]);
    expect(t.runs).toBe(2);
    expect(t.rows[0]).toMatchObject({ failedRuns: 1, caught: 1 });
  });

  it('lists checks that never failed, and orders by catches', () => {
    const t = tally([
      run(1, 10, '2026-11-01T10:00:00Z', 'failure', ['tests: tests/a.test.ts']),
      run(2, 10, '2026-11-01T11:00:00Z', 'success'),
    ]);
    expect(t.neverFired).toEqual(['build: smoke', 'tests: x']);
    const md = toMarkdown(t, 30);
    expect(md).toContain('| tests: tests/a.test.ts | 1 | 1 | 1 | #10 |');
    expect(md).toContain('Never failed: build: smoke; tests: x');
  });
});
