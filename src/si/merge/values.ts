// Which paragraph, row or entry of a list became which when someone saved it: told once, by the
// one who changed it, against what they had before them (record.ts).

import { diff } from '../../document/compare';

/** A text's paragraphs, and back with join('\n') (a "\r" stays at its paragraph's end). */
export const splitText = (t: string): string[] => t.split('\n');

/**
 * How one version of a list became another, stretch by stretch: entries [b0, b1) of the first are
 * [x0, x1) of the second. One entry to one (the same, or changed), one to none (taken out), none
 * to some (added), or, where it can't be told which became which, several to several.
 */
export interface Stretch { b0: number; b1: number; x0: number; x1: number }
/** Whether two entries are one, changed. */
export type Alike = (a: string, b: string) => boolean;

/** Two paragraphs are one, changed, when most of the shorter one is still at the start and end of the other. */
export const alikeText: Alike = (a, b) => {
  const short = Math.min(a.length, b.length);
  let pre = 0, post = 0;
  while (pre < short && a[pre] === b[pre]) pre++;
  while (post < short - pre && a[a.length - 1 - post] === b[b.length - 1 - post]) post++;
  return short > 0 && (pre + post) * 2 > short;
};
/** Two table rows are one, changed, when at least half of their cells are the same. */
export const alikeRow: Alike = (a, b) => {
  const [x, y] = [JSON.parse(a), JSON.parse(b)] as unknown[];
  if (!Array.isArray(x) || !Array.isArray(y) || !x.length) return false;
  return x.filter((c, i) => JSON.stringify(c) === JSON.stringify(y[i])).length * 2 >= Math.max(x.length, y.length);
};

/** Above this many pairs, a stretch that was rewritten isn't searched for entries that are alike. */
const MOST_PAIRS = 10_000;

export function stretches(from: readonly string[], to: readonly string[], alike?: Alike): Stretch[] {
  const out: Stretch[] = [];
  const changed = (b0: number, b1: number, x0: number, x1: number, like?: Alike): void => {
    const n = b1 - b0, m = x1 - x0;
    if (n && !m) for (let i = b0; i < b1; i++) out.push({ b0: i, b1: i + 1, x0, x1: x0 });
    else if (n === m) for (let i = 0; i < n; i++) out.push({ b0: b0 + i, b1: b0 + i + 1, x0: x0 + i, x1: x0 + i + 1 });
    else if (!n) out.push({ b0, b1, x0, x1 });
    else if (!like || n * m > MOST_PAIRS) out.push({ b0, b1, x0, x1 });
    else {
      // the most pairs that are alike, in order (best[i][j]: from entry i and j on)
      const is = Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_x, j) => like(from[b0 + i], to[x0 + j])));
      const best = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], is[i][j] ? 1 + best[i + 1][j + 1] : 0);
      let i0 = 0, j0 = 0, i = 0, j = 0;
      while (i < n && j < m && best[i][j]) {
        if (is[i][j] && best[i][j] === 1 + best[i + 1][j + 1]) {
          changed(b0 + i0, b0 + i, x0 + j0, x0 + j);
          out.push({ b0: b0 + i, b1: b0 + i + 1, x0: x0 + j, x1: x0 + j + 1 });
          i0 = ++i; j0 = ++j;
        } else if (best[i + 1][j] === best[i][j]) i++; else j++;
      }
      changed(b0 + i0, b1, x0 + j0, x1);
    }
  };
  let i = 0, j = 0, i0 = 0, j0 = 0;
  for (const op of diff(from as string[], to as string[])) {
    if (op === 'del') { i++; continue; }
    if (op === 'ins') { j++; continue; }
    changed(i0, i, j0, j, alike);
    out.push({ b0: i, b1: i + 1, x0: j, x1: j + 1 });
    i0 = ++i; j0 = ++j;
  }
  changed(i0, i, j0, j, alike);
  return out;
}

/** The IDs that were moved among the ones both lists have. */
export function movedIn(before: readonly string[], after: readonly string[]): Set<string> {
  const b = new Set(before), a = new Set(after);
  const from = before.filter((x) => a.has(x)), to = after.filter((x) => b.has(x));
  const moved = new Set<string>();
  let i = 0;
  for (const op of diff(from, to)) { if (op === 'del') moved.add(from[i]); if (op !== 'ins') i++; }
  return moved;
}

