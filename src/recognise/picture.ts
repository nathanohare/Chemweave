// Getting a picture ready for the structure reader, the way it was trained: white margins cut
// off, 5 pixels of white put back, then stretched to a square (OpenCV's bilinear resize, which is
// what the reader saw while it learnt).

import { DEG } from '../geom';

export interface Pixels { width: number; height: number; data: Uint8ClampedArray }

/** Parts of a picture cut off by its crop, as fractions of its width and height from each side (a negative one reaches outward). */
export interface PictureCrop { l: number; t: number; r: number; b: number }

/** A picture's crop, flips and clockwise rotation as it is shown. */
export interface PictureView { crop?: PictureCrop; flipH?: boolean; flipV?: boolean; rot?: number }

const MOST_VISIBLE_PIXELS = 25e6;

/**
 * The part of a picture its crop leaves showing, as pixels: only that part is read or sent to a
 * reader, never what the crop hides. What lies outside the picture (a crop that reaches outward,
 * as Word and PowerPoint allow) is white, as it is on the page. Null when that part would be too
 * large to make (over 25 million pixels).
 */
export function shownPart(p: Pixels, c: PictureCrop | undefined): Pixels | null {
  if (!c) return p;
  // (a side whose crop isn't a number, from a damaged file, is taken as not cropped)
  const [l, t, r, b] = [c.l, c.t, c.r, c.b].map((x) => (Number.isFinite(x) ? x : 0));
  if (!(l || t || r || b)) return p;
  // the frame the picture is shown in, edge by edge, as pixels of it
  const W = p.width, H = p.height;
  const x0 = Math.round(l * W), x1 = Math.round((1 - r) * W), y0 = Math.round(t * H), y1 = Math.round((1 - b) * H);
  const w = Math.max(1, x1 - x0), h = Math.max(1, y1 - y0);
  if (w * h > MOST_VISIBLE_PIXELS) return null;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const from = Math.max(x0, 0), to = Math.min(x0 + w, W);
  if (to > from) {
    for (let row = 0; row < h; row++) {
      const sy = y0 + row;
      if (sy >= 0 && sy < H) data.set(p.data.subarray((sy * W + from) * 4, (sy * W + to) * 4), (row * w + (from - x0)) * 4);
    }
  }
  return { width: w, height: h, data };
}

/** Crop first, then flip in the picture's own axes and rotate about its center. */
export function viewPixels(p: Pixels, view: PictureView): Pixels | null {
  const cropped = shownPart(p, view.crop);
  if (!cropped) return null;
  const rot = (view.rot ?? 0) % 360 || 0;
  if (!rot && !view.flipH && !view.flipV) return cropped;
  const { width: w, height: h } = cropped;
  const angle = rot * DEG;
  const rightAngle = rot % 90 === 0;
  const cos = rightAngle ? Math.round(Math.cos(angle)) : Math.cos(angle);
  const sin = rightAngle ? Math.round(Math.sin(angle)) : Math.sin(angle);
  const width = Math.ceil(Math.abs(w * cos) + Math.abs(h * sin));
  const height = Math.ceil(Math.abs(w * sin) + Math.abs(h * cos));
  if (width * height > MOST_VISIBLE_PIXELS) return null;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  const flipX = view.flipH ? -1 : 1, flipY = view.flipV ? -1 : 1;
  // Map each output pixel center back through the rotation and then the flips.
  for (let y = 0; y < height; y++) {
    const dy = y + 0.5 - height / 2;
    for (let x = 0; x < width; x++) {
      const dx = x + 0.5 - width / 2;
      const sx = Math.floor(w / 2 + (dx * cos + dy * sin) * flipX);
      const sy = Math.floor(h / 2 + (-dx * sin + dy * cos) * flipY);
      if (sx < 0 || sx >= w || sy < 0 || sy >= h) continue;
      const from = (sy * w + sx) * 4, to = (y * width + x) * 4;
      for (let channel = 0; channel < 4; channel++) data[to + channel] = cropped.data[from + channel];
    }
  }
  return { width, height, data };
}

/** The part of the picture that isn't white (all of it when it's blank). */
export function inkBox(p: Pixels): { x: number; y: number; w: number; h: number } {
  let x1 = p.width, y1 = p.height, x2 = -1, y2 = -1;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const i = (y * p.width + x) * 4;
      const d = p.data;
      // transparent is paper too
      if (d[i + 3] === 0 || (d[i] === 255 && d[i + 1] === 255 && d[i + 2] === 255)) continue;
      if (x < x1) x1 = x;
      if (x > x2) x2 = x;
      if (y < y1) y1 = y;
      if (y > y2) y2 = y;
    }
  }
  if (x2 < 0) return { x: 0, y: 0, w: p.width, h: p.height };
  return { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 };
}

/** The inked part with a white margin of `pad` pixels. */
export function cropWhite(p: Pixels, pad = 5): Pixels {
  const b = inkBox(p);
  const w = b.w + 2 * pad, h = b.h + 2 * pad;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const s = ((b.y + y) * p.width + b.x + x) * 4, t = ((y + pad) * w + x + pad) * 4;
      const a = p.data[s + 3] / 255;
      for (let c = 0; c < 3; c++) data[t + c] = p.data[s + c] * a + 255 * (1 - a);
    }
  }
  return { width: w, height: h, data };
}

/** Bilinear resize to w × h, sampling at pixel centres as OpenCV's INTER_LINEAR does. */
export function resize(p: Pixels, w: number, h: number): Pixels {
  const out = new Uint8ClampedArray(w * h * 4);
  const sx = p.width / w, sy = p.height / h;
  for (let y = 0; y < h; y++) {
    let fy = (y + 0.5) * sy - 0.5;
    if (fy < 0) fy = 0;
    let y0 = Math.floor(fy);
    if (y0 >= p.height - 1) { y0 = p.height - 1; fy = y0; }
    const y1 = Math.min(y0 + 1, p.height - 1), wy = fy - y0;
    for (let x = 0; x < w; x++) {
      let fx = (x + 0.5) * sx - 0.5;
      if (fx < 0) fx = 0;
      let x0 = Math.floor(fx);
      if (x0 >= p.width - 1) { x0 = p.width - 1; fx = x0; }
      const x1 = Math.min(x0 + 1, p.width - 1), wx = fx - x0;
      const a = (y0 * p.width + x0) * 4, b = (y0 * p.width + x1) * 4, c = (y1 * p.width + x0) * 4, d = (y1 * p.width + x1) * 4;
      const o = (y * w + x) * 4;
      for (let k = 0; k < 4; k++) {
        const top = p.data[a + k] * (1 - wx) + p.data[b + k] * wx;
        const bot = p.data[c + k] * (1 - wx) + p.data[d + k] * wx;
        out[o + k] = Math.round(top * (1 - wy) + bot * wy);
      }
    }
  }
  return { width: w, height: h, data: out };
}

/**
 * A photo or scan of a drawing made to look like a clean drawing: uneven light and grey paper
 * evened out to white, and the lines kept dark. Pictures that are already on white (copied from a
 * drawing program or a PDF) are left as they are.
 */
export function cleanPhoto(p: Pixels): Pixels {
  const n = p.width * p.height;
  const grey = new Float32Array(n);
  let white = 0;
  for (let i = 0; i < n; i++) {
    const a = p.data[i * 4 + 3] / 255;
    const g = (0.299 * p.data[i * 4] + 0.587 * p.data[i * 4 + 1] + 0.114 * p.data[i * 4 + 2]) * a + 255 * (1 - a);
    grey[i] = g;
    if (g >= 250) white++;
  }
  if (white > n * 0.5) return p;
  // the paper's brightness: the brightest in each tile, smoothed over its neighbours
  const T = Math.max(8, Math.round(Math.max(p.width, p.height) / 40));
  const tw = Math.ceil(p.width / T), th = Math.ceil(p.height / T);
  const tile = new Float32Array(tw * th);
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const k = Math.floor(y / T) * tw + Math.floor(x / T);
      if (grey[y * p.width + x] > tile[k]) tile[k] = grey[y * p.width + x];
    }
  }
  const smooth = new Float32Array(tw * th);
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      let s = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const x = tx + dx, y = ty + dy;
        if (x >= 0 && y >= 0 && x < tw && y < th) { s += tile[y * tw + x]; c++; }
      }
      smooth[ty * tw + tx] = s / c;
    }
  }
  const out = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      // paper brightness here, between tile centres
      const fx = Math.min(tw - 1, Math.max(0, (x + 0.5) / T - 0.5)), fy = Math.min(th - 1, Math.max(0, (y + 0.5) / T - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(tw - 1, x0 + 1), y1 = Math.min(th - 1, y0 + 1);
      const wx = fx - x0, wy = fy - y0;
      const bg = (smooth[y0 * tw + x0] * (1 - wx) + smooth[y0 * tw + x1] * wx) * (1 - wy) + (smooth[y1 * tw + x0] * (1 - wx) + smooth[y1 * tw + x1] * wx) * wy;
      const r = grey[y * p.width + x] / Math.max(1, bg);
      // paper (within 20% of its brightness) is white; ink darkens towards black
      const v = r > 0.8 ? 255 : Math.max(0, Math.round(255 * ((r - 0.35) / 0.45)));
      const i = (y * p.width + x) * 4;
      out[i] = out[i + 1] = out[i + 2] = v;
      out[i + 3] = 255;
    }
  }
  return { width: p.width, height: p.height, data: out };
}

/** How far from the paper's own gray level a pixel of it may be. */
const PAPER_NEAR = 3;

/**
 * A picture on gray or tinted paper with the paper made white: its colors are taken over
 * the paper's own, the commonest color in it. One already on white, one with no plain paper
 * (a photo) and one drawn in lines lighter than its paper are left as they are.
 */
export function whitePaper(p: Pixels): Pixels {
  const n = p.width * p.height, d = p.data;
  const over = (i: number, c: number) => { const a = d[i * 4 + 3] / 255; return d[i * 4 + c] * a + 255 * (1 - a); };
  const gray = grayLevels(p), many = new Uint32Array(256);
  for (let i = 0; i < n; i++) many[gray[i]]++;
  let paper = 255;
  for (let v = 254; v >= 0; v--) if (many[v] > many[paper]) paper = v;
  if (paper > 253 || paper < DARKEST_PAPER) return p;
  const rgb = [0, 0, 0];
  let on = 0, darker = 0, lighter = 0;
  for (let i = 0; i < n; i++) {
    if (gray[i] < paper - PAPER_NEAR) { if (gray[i] < paper * 0.8) darker++; continue; }
    if (gray[i] > paper + PAPER_NEAR) { lighter++; continue; }
    on++;
    for (let c = 0; c < 3; c++) rgb[c] += over(i, c);
  }
  if (on < n * 0.25 || (lighter > darker && darker < n * 0.002)) return p;
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) out[i * 4 + c] = (over(i, c) * 255 * on) / Math.max(1, rgb[c]);
    out[i * 4 + 3] = 255;
  }
  return { width: p.width, height: p.height, data: out };
}

/** The darkest paper a picture is read on: darker than this, black lines don't stand out from it. */
const DARKEST_PAPER = 100;

/** How far a pixel of a flat fill may be from its mean, as a scan or a JPEG has it. */
const FILL_NOISE = 5;

/**
 * The flat gray tones a picture is filled with (a gray page, a card behind a structure), by gray level: 1 for a tone that lies in solid
 * squares of `side` pixels over at least 2% of the picture. `side` is more than any stroke is thick, so a structure drawn in gray is
 * no tone. Light tones only: a dark panel holds light lines.
 */
export function paperTones(gray: Uint8Array, w: number, h: number, side: number, /** Takes the middle pixel of each solid square. */ squares?: number[]): Uint8Array {
  const tones = new Uint8Array(256);
  const k = squareOf(side);
  const many = new Uint32Array(256);
  // (squares half over each other, so that a fill not much wider than one holds one wherever it lies; each counts for its own quarter)
  const step = k >> 1;
  // bounded: step is at least 4, and w and h are a picture's size
  for (let y = 0; y + k <= h; y += step) {
    // bounded: step is at least 4
    for (let x = 0; x + k <= w; x += step) {
      let sum = 0;
      for (let j = y; j < y + k; j++) for (let i = x; i < x + k; i++) sum += gray[j * w + i];
      const g = Math.round(sum / (k * k));
      if (g < DARKEST_PAPER || g > 253) continue;
      let flat = true;
      for (let j = y; flat && j < y + k; j++) for (let i = x; i < x + k; i++) if (Math.abs(gray[j * w + i] - g) > FILL_NOISE) { flat = false; break; }
      if (!flat) continue;
      many[g] += step * step;
      squares?.push((y + step) * w + x + step);
    }
  }
  // (a tone and the levels one off it are the same fill, rounded)
  const least = Math.max(step * step, 0.02 * w * h);
  for (let g = DARKEST_PAPER; g < 254; g++) {
    if (!many[g] || many[g - 1] + many[g] + many[g + 1] < least) continue;
    for (let d = -FILL_NOISE - 1; d <= FILL_NOISE + 1; d++) tones[Math.min(255, g + d)] = 1;
  }
  return tones;
}

/** The side of the solid squares a card is told by, in whole pixels. */
const squareOf = (side: number): number => Math.max(8, Math.round(side) || 8);

/** How far a pixel may be from a card's color in red, green or blue, and be the card's: colored ink as light as the card is further off. */
const CARD_NEAR = 40;

/** The pixels of a picture that are paper though they are not white: 1 for each on a flat gray or tinted card (paperTones) in the card's own color. */
export function cardPixels(p: Pixels, side: number): Uint8Array {
  const n = p.width * p.height, d = p.data, on = new Uint8Array(n), squares: number[] = [];
  const gray = grayLevels(p), tones = paperTones(gray, p.width, p.height, side, squares);
  const near = (i: number, j: number) => Math.abs(d[i * 4] - d[j * 4]) <= CARD_NEAR && Math.abs(d[i * 4 + 1] - d[j * 4 + 1]) <= CARD_NEAR && Math.abs(d[i * 4 + 2] - d[j * 4 + 2]) <= CARD_NEAR;
  // (a square of one gray can hold two colors, ink as light as its card: the middle has to be the color of its edges)
  const r = (squareOf(side) >> 1) - 1, W = p.width, even = (k: number) => [-1, 0, 1].every((y) => [-1, 0, 1].every((x) => near(k, k + r * (y * W + x))));
  // (one pixel for each color the cards have; more than 20 are a photo's, told by the gray alone)
  const found: number[] = [];
  for (const k of squares) if (tones[gray[k]] && !found.some((c) => near(c, k)) && even(k) && found.push(k) > 20) break;
  // (a card covers at least the 2% of the picture paperTones asks of its gray: a small patch of
  // one color that happens to be as light as a card is ink, and its color is no card's)
  // (counted over the pixels that lie inside a flat patch of that color, not over every pixel of it: ink of a
  // card's color, however much of it a drawing holds, is in strokes a few pixels wide, and none of it is inside
  // one. A patch of a few pixels used to be kept as a card once the ink elsewhere made up the 2% for it)
  const solid = (i: number): boolean => {
    const x = i % W;
    return x >= 2 && x < W - 2 && i >= 2 * W && i < n - 2 * W &&
      near(i, i - 2) && near(i, i + 2) && near(i, i - 2 * W) && near(i, i + 2 * W);
  };
  const over = new Uint32Array(found.length);
  for (let i = 0; i < n; i++) {
    if (!tones[gray[i]]) continue;
    const c = found.findIndex((k) => near(k, i));
    if (c >= 0 && solid(i)) over[c]++;
  }
  const least = 0.02 * n;
  const cards = found.length > 20 ? found : found.filter((_, c) => over[c] >= least);
  // (a structure drawn in a card's own gray elsewhere on the page is ink: only what lies where a card does is paper)
  const card = new Uint8Array(n);
  if (found.length <= 20) for (let i = 0; i < n; i++) if (tones[gray[i]] && cards.some((c) => near(c, i))) card[i] = 1;
  const inCard = (i: number) => card[i] === 1;
  const where = found.length > 20 ? null : areasOf(squares.filter(inCard), inCard, W, p.height);
  for (let i = 0; i < n; i++) if (tones[gray[i]] && (!where || d[i * 4 + 3] < 255 || (where[i] && card[i]))) on[i] = 1;
  return on;
}

/** 1 for each pixel in the box round a patch of joined pixels that `holds` is true of, a patch for each of these pixels to start from; a pixel or two more for its soft edge. */
function areasOf(starts: readonly number[], holds: (i: number) => boolean, w: number, h: number): Uint8Array {
  const seen = new Uint8Array(w * h), EDGE = 2;
  // (each box as its corners' steps, added up over the picture at the end: many boxes take no longer than one)
  const steps = new Int32Array((w + 1) * (h + 1));
  for (const start of starts) {
    if (seen[start]) continue;
    seen[start] = 1;
    let x1 = w, y1 = h, x2 = 0, y2 = 0;
    const todo = [start];
    // bounded: each pixel is put on the list once
    for (let i = todo.pop(); i !== undefined; i = todo.pop()) {
      const x = i % w, y = (i - x) / w;
      if (x < x1) x1 = x;
      if (x > x2) x2 = x;
      if (y < y1) y1 = y;
      if (y > y2) y2 = y;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !seen[j] && holds(j)) { seen[j] = 1; todo.push(j); }
    }
    x1 = Math.max(0, x1 - EDGE); y1 = Math.max(0, y1 - EDGE); x2 = Math.min(w, x2 + 1 + EDGE); y2 = Math.min(h, y2 + 1 + EDGE);
    steps[y1 * (w + 1) + x1]++;
    steps[y1 * (w + 1) + x2]--;
    steps[y2 * (w + 1) + x1]--;
    steps[y2 * (w + 1) + x2]++;
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) {
    const k = y * (w + 1) + x;
    steps[k] += (x ? steps[k - 1] : 0) + (y ? steps[k - w - 1] : 0) - (x && y ? steps[k - w - 2] : 0);
    if (x < w && y < h && steps[k] > 0) out[y * w + x] = 1;
  }
  return out;
}

/** How dark each pixel is as a gray level (0 black, 255 white), over white where it is see-through. */
export function grayLevels(p: Pixels): Uint8Array {
  const n = p.width * p.height, d = p.data, gray = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const a = d[i * 4 + 3] / 255;
    gray[i] = Math.round((0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]) * a + 255 * (1 - a));
  }
  return gray;
}

/** A picture no bigger than `most` pixels on its longer side (photos from phones are huge). */
export function shrinkTo(p: Pixels, most: number): Pixels {
  const k = most / Math.max(p.width, p.height);
  if (k >= 1) return p;
  // halve first, so thin pen lines aren't lost between samples
  let q = p;
  while (Math.max(q.width, q.height) * 0.5 >= most) q = resize(q, Math.max(1, Math.round(q.width / 2)), Math.max(1, Math.round(q.height / 2)));
  return resize(q, Math.max(1, Math.round(p.width * k)), Math.max(1, Math.round(p.height * k)));
}
