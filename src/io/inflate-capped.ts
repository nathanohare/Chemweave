// Unpacking compressed data read from a file, with a limit on how much it may unpack to, so a
// small damaged or hostile file (a "zip bomb") can't fill memory. The input goes in small slices,
// because fflate hands over all the output of one push at once: checked after each slice, the
// output is never more than the limit plus one slice's worth.

import { Inflate, Unzlib } from 'fflate';

/** The most a drawing kept inside a file may unpack to. */
export const MOST_UNPACKED = 32 * 1024 * 1024;
/**
 * The most all the drawings and pictures kept inside one file may unpack to together, so a file
 * with many pictures just under MOST_UNPACKED each can't fill memory either.
 */
export const MOST_UNPACKED_IN_ALL = 128 * 1024 * 1024;

/** What one file may still unpack (`left` bytes), and how many unpackings didn't fit in it (`over`). */
export interface UnpackBudget { left: number; over: number }

/** A fresh budget for one file. */
export const unpackBudget = (most = MOST_UNPACKED_IN_ALL): UnpackBudget => ({ left: most, over: 0 });

/** Input fed in at a time (deflate unpacks at most about 1032 times its input). */
const SLICE = 1024;

/**
 * `data` unpacked (zlib, or raw deflate with `raw`), or null when it is damaged, cut short, or
 * would unpack to more than `most` bytes. With a `budget`, it may unpack to no more than the budget
 * has left either, and what it unpacks is taken off the budget; one that didn't fit is counted.
 */
export function inflateCapped(data: Uint8Array, opts: { raw?: boolean; most?: number; budget?: UnpackBudget } = {}): Uint8Array | null {
  const own = opts.most ?? MOST_UNPACKED;
  const budget = opts.budget;
  if (budget && budget.left <= 0) {
    budget.over++;
    return null;
  }
  const most = budget ? Math.max(0, Math.min(own, budget.left)) : own;
  const made = { bytes: 0 };
  const out = inflateUpTo(data, most, !!opts.raw, made);
  if (budget) {
    if (out === 'over' && most < own) budget.over++;
    // (what was unpacked is taken off even when it is thrown away: damaged or too large, it took
    // the time all the same)
    budget.left = Math.max(0, budget.left - made.bytes);
  }
  return out instanceof Uint8Array ? out : null;
}

function inflateUpTo(data: Uint8Array, most: number, raw: boolean, made: { bytes: number }): Uint8Array | 'over' | null {
  const parts: Uint8Array[] = [];
  let total = 0, done = false;
  const take = (chunk: Uint8Array, final: boolean) => {
    total += chunk.length;
    made.bytes = total;
    if (total <= most) parts.push(chunk);
    if (final) done = true;
  };
  try {
    const s = raw ? new Inflate(take) : new Unzlib(take);
    for (let at = 0; at < data.length; at += SLICE) {
      s.push(data.subarray(at, at + SLICE), at + SLICE >= data.length);
      if (total > most) return 'over';
    }
  } catch {
    return null;
  }
  if (total > most) return 'over';
  if (!done) return null;
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/**
 * The first `n` bytes `data` (zlib) unpacks to (fewer when it unpacks to less, or when `most` bytes
 * of input, a megabyte unless given, give no more), or null when it is damaged before giving any.
 * Fed in small slices, so little more than `n` is unpacked, and a stream of empty blocks is not
 * gone through to its end.
 */
export function inflateHead(data: Uint8Array, n: number, most = 1024 * 1024): Uint8Array | null {
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    const s = new Unzlib((chunk) => { total += chunk.length; if (total - chunk.length < n) parts.push(chunk); });
    for (let at = 0; at < data.length && at < most && total < n; at += SLICE) s.push(data.subarray(at, at + SLICE), at + SLICE >= data.length);
  } catch {
    if (!total) return null;
  }
  const out = new Uint8Array(Math.min(n, total));
  let at = 0;
  for (const p of parts) { const take = p.subarray(0, out.length - at); out.set(take, at); at += take.length; }
  return out;
}
