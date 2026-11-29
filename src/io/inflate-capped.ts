// Unpacking compressed data read from a file, with a limit on how much it may unpack to, so a
// small damaged or hostile file (a "zip bomb") can't fill memory. The input goes in small slices,
// because fflate hands over all the output of one push at once: checked after each slice, the
// output is never more than the limit plus one slice's worth.

import { Inflate, Unzlib } from 'fflate';

/** The most a drawing kept inside a file may unpack to. */
export const MOST_UNPACKED = 256 * 1024 * 1024;
/** Input fed in at a time (deflate unpacks at most about 1032 times its input). */
const SLICE = 1024;

/**
 * `data` unpacked (zlib, or raw deflate with `raw`), or null when it is damaged, cut short, or
 * would unpack to more than `most` bytes.
 */
export function inflateCapped(data: Uint8Array, opts: { raw?: boolean; most?: number } = {}): Uint8Array | null {
  const most = opts.most ?? MOST_UNPACKED;
  const parts: Uint8Array[] = [];
  let total = 0, done = false;
  const take = (chunk: Uint8Array, final: boolean) => {
    total += chunk.length;
    if (total <= most) parts.push(chunk);
    if (final) done = true;
  };
  try {
    const s = opts.raw ? new Inflate(take) : new Unzlib(take);
    for (let at = 0; at < data.length; at += SLICE) {
      s.push(data.subarray(at, at + SLICE), at + SLICE >= data.length);
      if (total > most) return null;
    }
  } catch {
    return null;
  }
  if (!done || total > most) return null;
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
