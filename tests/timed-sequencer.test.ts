// The time-balanced split of the test files into the Checks workflow's parts
// (tests/setup/timed-sequencer.ts) and the script that refreshes the times (scripts/test-times.mjs).
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assignParts, readTimes, weights, FILE_OVERHEAD_S } from './setup/timed-sequencer';
import { timesFromLog, timesFromReport, merge, middle } from '../scripts/test-times.mjs';

const ROOT = join(__dirname, '..');
const loads = (paths: string[], times: Record<string, number>, n: number) => {
  const part = assignParts(paths, times, n), w = weights(paths, times), load = new Array<number>(n).fill(0);
  for (const p of paths) load[part.get(p)!] += w.get(p)!;
  return load;
};

describe('timed split of the test files', () => {
  it('puts every file in exactly one part, the same way each time, whatever order they come in', () => {
    const paths = Array.from({ length: 50 }, (_, i) => `tests/f${i}.test.ts`);
    const times = Object.fromEntries(paths.map((p, i) => [p, (i * 37) % 11]));
    const a = assignParts(paths, times, 4), b = assignParts([...paths].reverse(), times, 4);
    expect([...a.keys()].sort()).toEqual([...paths].sort());
    for (const p of paths) {
      expect(a.get(p)).toBe(b.get(p));
      expect(a.get(p)).toBeGreaterThanOrEqual(0);
      expect(a.get(p)).toBeLessThan(4);
    }
  });

  it('keeps one slow file from piling up with others: the parts differ by at most the heaviest file', () => {
    const times = { 'tests/slow.test.ts': 300, ...Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`tests/q${i}.test.ts`, 10])) };
    const load = loads(Object.keys(times), times, 2);
    expect(Math.max(...load) - Math.min(...load)).toBeLessThanOrEqual(300 + FILE_OVERHEAD_S);
    const slowPart = assignParts(Object.keys(times), times, 2).get('tests/slow.test.ts');
    // the other part takes the quick files until it has about as much
    expect(load[1 - slowPart!]).toBeGreaterThan(300 - 11);
  });

  it('counts a file with no time listed as a typical one, and a part can be left empty', () => {
    const w = weights(['tests/a.test.ts', 'tests/new.test.ts'], { 'tests/a.test.ts': 4, 'tests/b.test.ts': 2, 'tests/c.test.ts': 9 });
    expect(w.get('tests/new.test.ts')).toBe(4 + FILE_OVERHEAD_S);
    expect(weights(['tests/x.test.ts'], {}).get('tests/x.test.ts')).toBe(1 + FILE_OVERHEAD_S);
    const part = assignParts(['tests/x.test.ts'], {}, 3);
    expect(part.get('tests/x.test.ts')).toBe(0);
  });

  it("splits this repository's own tests into the Checks workflow's parts within a tenth of each other", () => {
    const times = readTimes(ROOT);
    // (the growth check has a job of its own)
    const paths = readdirSync(join(ROOT, 'tests')).filter((f) => /\.test\.tsx?$/.test(f) && !f.startsWith('growth-')).map((f) => `tests/${f}`);
    expect(Object.keys(times).length).toBeGreaterThan(100);
    const part = /^        part: \[([\d, ]+)\]$/m.exec(readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8'))![1].split(', ').map(Number);
    // the parts count up from 1, and the job's name says how many there are
    expect(part).toEqual(part.map((_, i) => i + 1));
    expect(readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8')).toContain(`name: tests (\${{ matrix.part }}/${part.length})`);
    const load = loads(paths, times, part.length);
    expect(Math.max(...load) / Math.min(...load)).toBeLessThan(1.1);
  });
});

describe('scripts/test-times.mjs', () => {
  it("reads the reporter's lines in a job's log, in ms and s, with colors", () => {
    const log = [
      '2026-12-04T10:00:00.1Z  \u001b[32m✓\u001b[39m tests/a.test.ts \u001b[2m(\u001b[22m\u001b[2m55 tests\u001b[22m\u001b[2m)\u001b[22m\u001b[33m 977\u001b[2mms\u001b[22m\u001b[39m',
      '2026-12-04T10:00:00.2Z  ✓ tests/sub/b.test.ts (1 test) 1.5s',
      '2026-12-04T10:00:00.3Z  ✓ tests/c.test.ts (3 tests | 1 skipped) 20ms',
      '2026-12-04T10:00:00.4Z      ✓ a test named tests/d.test.ts 12ms',
    ].join('\n');
    expect(timesFromLog(log)).toEqual({ 'tests/a.test.ts': 0.977, 'tests/sub/b.test.ts': 1.5, 'tests/c.test.ts': 0.02 });
  });

  it("takes the middle of each file's times over several runs, so one slow machine doesn't decide", () => {
    expect(middle([{ 'tests/a.test.ts': 2, 'tests/b.test.ts': 1 }, { 'tests/a.test.ts': 9 }, { 'tests/a.test.ts': 3 }])).toEqual({ 'tests/a.test.ts': 3, 'tests/b.test.ts': 1 });
    expect(middle([{ 'tests/a.test.ts': 2 }, { 'tests/a.test.ts': 4 }])).toEqual({ 'tests/a.test.ts': 3 });
    expect(middle([])).toEqual({});
  });

  it('reads a Vitest JSON report, and merges keeping old times and dropping files that are gone', () => {
    const report = { testResults: [{ name: '/r/tests/a.test.ts', startTime: 1000, endTime: 3500 }, { name: '/r/tests/b.test.ts' }] };
    expect(timesFromReport(report, '/r')).toEqual({ 'tests/a.test.ts': 2.5 });
    const merged = merge({ 'tests/a.test.ts': 1, 'tests/gone.test.ts': 5, 'tests/kept.test.ts': 2.04 }, { 'tests/a.test.ts': 2.25 }, (f: string) => f !== 'tests/gone.test.ts');
    expect(merged).toEqual({ 'tests/a.test.ts': 2.3, 'tests/kept.test.ts': 2 });
    expect(Object.keys(merged)).toEqual(['tests/a.test.ts', 'tests/kept.test.ts']);
  });
});
