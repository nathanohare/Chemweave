// Splits the test files into the Checks workflow's parts (`vitest run --shard=k/n`) by how long
// each file takes, not by count: Vitest's own split takes an equal number of files per part, so a
// part that drew the slow files took two to three times as long as the other. Each file's time
// comes from tests/setup/test-times.json (seconds on a Checks machine; `node scripts/test-times.mjs`
// refreshes it), a file not listed there counts as a typical one, and every file still goes to
// exactly one part, so a stale list only makes the parts less even, never leaves a test out.
// Within a part (and in a run without parts) the slowest files start first, so no slow file is
// left to run alone at the end.
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

/** What each file costs besides its tests (starting jsdom, importing the app's code), in seconds. */
export const FILE_OVERHEAD_S = 1;

/** Seconds per file, by path from the repository's root with forward slashes. */
export function readTimes(root: string): Record<string, number> {
  try {
    const raw = JSON.parse(readFileSync(join(root, 'tests/setup/test-times.json'), 'utf8')) as { files?: Record<string, number> };
    return raw.files ?? {};
  } catch {
    return {};
  }
}

/** The weight of each file: its listed time, or the median of the listed ones, plus FILE_OVERHEAD_S. */
export function weights(paths: string[], times: Record<string, number>): Map<string, number> {
  const known = Object.values(times).filter((t) => Number.isFinite(t) && t >= 0).sort((a, b) => a - b);
  const typical = known.length ? known[Math.floor(known.length / 2)] : 1;
  return new Map(paths.map((p) => {
    const t = times[p];
    return [p, (Number.isFinite(t) && t >= 0 ? t : typical) + FILE_OVERHEAD_S];
  }));
}

/**
 * Which part (0 to count - 1) each path goes to: the heaviest file first, each to the part with
 * the least so far (ties to the lower part, then by path, so every part computes the same split).
 */
export function assignParts(paths: string[], times: Record<string, number>, count: number): Map<string, number> {
  const w = weights(paths, times);
  const order = [...new Set(paths)].sort((a, b) => w.get(b)! - w.get(a)! || (a < b ? -1 : a > b ? 1 : 0));
  const load = new Array<number>(count).fill(0);
  const part = new Map<string, number>();
  for (const p of order) {
    let best = 0;
    for (let i = 1; i < count; i++) if (load[i] < load[best]) best = i;
    part.set(p, best);
    load[best] += w.get(p)!;
  }
  return part;
}

export default class TimedSequencer extends BaseSequencer {
  private rel(spec: TestSpecification): string {
    return relative(this.ctx.config.root, spec.moduleId).split('\\').join('/');
  }

  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!;
    const parts = assignParts(files.map((f) => this.rel(f)), readTimes(this.ctx.config.root), count);
    return files.filter((f) => parts.get(this.rel(f)) === index - 1);
  }

  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const sorted = await super.sort(files);
    const w = weights(sorted.map((f) => this.rel(f)), readTimes(this.ctx.config.root));
    // stable: files of equal weight keep Vitest's own order
    return sorted.map((f, i) => ({ f, i, w: w.get(this.rel(f))! })).sort((a, b) => b.w - a.w || a.i - b.i).map(({ f }) => f);
  }
}
