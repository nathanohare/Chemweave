// Windows' ternary raster operations (wingdi.h; "Ternary Raster Operations" in the Windows GDI
// reference): what a bitmap record makes of the brush, its bitmap and what is there already. An
// operation's index, the third byte of its code, is its truth table: bit (4·P + 2·S + D) is the result.

/** The result of operation `op` for a byte each of the brush, the bitmap and what is there. */
export function rop3(op: number, p: number, s: number, d: number): number {
  let out = 0;
  for (let i = 0; i < 8; i++) if ((op >> i) & 1) out |= (i & 4 ? p : ~p) & (i & 2 ? s : ~s) & (i & 1 ? d : ~d);
  return out & 255;
}

/** Whether an operation takes no bitmap: its result is the same whatever the bitmap's pixel is. */
export const noBitmap = (op: number): boolean => ((op >> 2) & 0x33) === (op & 0x33);
/** Whether an operation takes no brush. */
export const noBrush = (op: number): boolean => ((op >> 4) & 0x0f) === (op & 0x0f);

/**
 * What bitmap records drawn one on another in one place have made there so far, a pixel at a time.
 * A pixel of alpha 255 is known; one of alpha 0 is what was there before the first of them, with the
 * bits of its color turned over (all 0: as it was), so a picture XORed on, masked and XORed on again
 * comes out exactly, whatever is under it.
 */
export interface Ground { rgba: Uint8Array; /** Nothing was drawn before the first of them: under it is the white page. */ blank: boolean }

/** An operation with its brush, ready for many pixels: for each part of a color, its result for a bitmap's bits set and clear, over bits clear (`lo`) and set (`hi`). */
export interface RasterOp { op: number; lo: number[]; loNot: number[]; hi: number[]; hiNot: number[]; idle: boolean; free: boolean }
/** Operation `op` with the brush's color (null: no brush, and an operation that takes one does nothing). */
export function rasterOp(op: number, brush: readonly number[] | null): RasterOp {
  const of = (s: number, d: number) => [0, 1, 2].map((k) => rop3(op, brush?.[k] ?? 0, s, d));
  return { op, lo: of(255, 0), loNot: of(0, 0), hi: of(255, 255), hiNot: of(0, 255), idle: op === 0xaa || (!brush && !noBrush(op)), free: noBitmap(op) };
}

// (used again for every pixel: a photo has millions)
const was = new Uint8Array(3), is = new Uint8Array(3);
/** Do operation `r` at pixel `i` of `on`, with the bitmap's pixel at `at` of `s`. */
export function combineAt(on: Ground, i: number, r: RasterOp, s: ArrayLike<number>, at = i): void {
  if (r.idle) return;
  const g = on.rgba, known = g[i + 3] === 255;
  let whole = true, none = true;
  for (let k = 0; k < 3; k++) {
    const v = s[at + k], d = g[i + k];
    const lo = (v & r.lo[k]) | (~v & r.loNot[k] & 255), hi = (v & r.hi[k]) | (~v & r.hiNot[k] & 255);
    // (over black and over white, or what black and white have become there)
    was[k] = (d & hi) | (~d & lo); is[k] = (~d & hi) | (d & lo);
    if ((was[k] ^ is[k]) !== 255) whole = false;
    if (was[k] !== is[k]) none = false;
  }
  if (known || whole) {
    // (known: the pixel itself; or every bit of what was there kept or turned over, so still told by it)
    if (known || on.blank || !r.free) for (let k = 0; k < 3; k++) g[i + k] = was[k];
    return;
  }
  // (some of it kept: over the white page, what comes of white. Over a drawing, which isn't known here, as over white
  // too, but for what is ORed on: that is meant for a place made black before, and is drawn as over black)
  if (!none && !on.blank && r.free) return;
  const pick = !none && !on.blank && (r.op === 0xee || r.op === 0xbb) ? was : is;
  for (let k = 0; k < 3; k++) g[i + k] = pick[k];
  g[i + 3] = 255;
}

/** The pixels to draw of what the records made: one left as it was is clear; one turned over is so from white over the white page, and otherwise drawn as from black. */
export function shownPixels(on: Ground): Uint8Array {
  let out: Uint8Array | null = null;
  const g = on.rgba;
  for (let i = 0; i < g.length; i += 4) {
    if (g[i + 3] === 255 || !(g[i] | g[i + 1] | g[i + 2])) continue;
    out ??= g.slice();
    if (on.blank) for (let k = 0; k < 3; k++) out[i + k] = 255 ^ g[i + k];
    out[i + 3] = 255;
  }
  return out ?? g;
}
