// Finding the structures on a page (File > Import > Import Structures from PDF): the page is drawn, the
// lines of prose are rubbed out (the PDF says where its text is), and what ink is left is grouped
// into blobs, each drawing on its own. Atom labels (O, N, OMe, CO2Et) are short and aren't prose,
// so they stay with their structure. Blobs too small, too thin (arrows, rules) or, on a page, too
// big (a whole-page picture) are passed over; the reader then judges the rest, and pictures that turn
// out not to be structures are put aside on the review screen.

export interface Box { x: number; y: number; w: number; h: number }

/** Text the PDF holds that isn't part of a structure: prose (words), and compound numbers under one (12, 3a, (4)). Atom labels aren't. */
export function isProse(s: string): boolean {
  const t = s.trim();
  return /[a-z]{4,}/.test(t) || (/\S\s+\S/.test(t) && t.length > 6) || /^\(?\d+[a-z]?\)?[.,]?$/.test(t);
}

/**
 * The drawings on a page: `ink` is 1 where the page is dark (w × h), `prose` the boxes of its
 * prose. `gap` is how far apart two strokes can be and still be one drawing (pixels).
 * `picture`: it is one picture, not a page, so a drawing may fill most of it.
 */
export function findDrawings(ink: Uint8Array, w: number, h: number, prose: Box[], gap: number, labels: Box[] = [], picture = false): Box[] {
  const m = ink.slice();
  // ink that is the PDF's own short text (atom labels, reagents written over an arrow)
  const lettered = new Uint8Array(w * h);
  for (const b of labels) {
    const x1 = Math.max(0, Math.floor(b.x)), y1 = Math.max(0, Math.floor(b.y)), x2 = Math.min(w, Math.ceil(b.x + b.w)), y2 = Math.min(h, Math.ceil(b.y + b.h));
    for (let y = y1; y < y2; y++) lettered.fill(1, y * w + x1, y * w + x2);
  }
  for (const b of prose) {
    const x1 = Math.max(0, Math.floor(b.x)), y1 = Math.max(0, Math.floor(b.y)), x2 = Math.min(w, Math.ceil(b.x + b.w)), y2 = Math.min(h, Math.ceil(b.y + b.h));
    for (let y = y1; y < y2; y++) m.fill(0, y * w + x1, y * w + x2);
  }
  // group on a coarse grid: a cell is inked if any pixel in it is; cells within `gap` join
  const c = Math.max(1, Math.round(gap / 2));
  const gw = Math.ceil(w / c), gh = Math.ceil(h / c);
  const grid = new Uint8Array(gw * gh);
  const count = new Uint32Array(gw * gh), text = new Uint32Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const row = y * w, grow = Math.floor(y / c) * gw;
    for (let x = 0; x < w; x++) if (m[row + x]) { const k = grow + Math.floor(x / c); grid[k] = 1; count[k]++; if (lettered[row + x]) text[k]++; }
  }
  const label = new Int32Array(gw * gh).fill(-1);
  const boxes: (Box & { ink: number; text: number; id: number })[] = [];
  const reach = 2;
  for (let s = 0; s < gw * gh; s++) {
    if (!grid[s] || label[s] >= 0) continue;
    const id = boxes.length;
    let x1 = gw, y1 = gh, x2 = -1, y2 = -1, inked = 0, texted = 0;
    const stack = [s];
    label[s] = id;
    while (stack.length) {
      const k = stack.pop()!;
      const gx = k % gw, gy = (k - gx) / gw;
      if (gx < x1) x1 = gx;
      if (gx > x2) x2 = gx;
      if (gy < y1) y1 = gy;
      if (gy > y2) y2 = gy;
      inked += count[k];
      texted += text[k];
      for (let dy = -reach; dy <= reach; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= gh) continue;
        for (let dx = -reach; dx <= reach; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= gw) continue;
          const n = ny * gw + nx;
          if (grid[n] && label[n] < 0) { label[n] = id; stack.push(n); }
        }
      }
    }
    boxes.push({ x: x1 * c, y: y1 * c, w: Math.min(w, (x2 + 1) * c) - x1 * c, h: Math.min(h, (y2 + 1) * c) - y1 * c, ink: inked, text: texted, id });
  }
  const small = gap * 4;
  const big = (b: Box) => b.w >= small && b.h >= small * 0.6;
  const fills = (b: Box) => b.w * b.h >= w * h * 0.5;
  let found = boxes
    .filter(big)
    .filter((b) => Math.max(b.w / b.h, b.h / b.w) < 6)
    .filter((b) => picture || !fills(b))
    // a drawing is mostly paper: solid blocks (photos, filled panels) are not structures
    .filter((b) => b.ink / (b.w * b.h) < 0.35)
    // mostly letters (conditions, a table, a heading): a structure is mostly bonds
    .filter((b) => b.text < b.ink * 0.55);
  // one that fills most of a picture with others inside its box: lines drawn round them (a border, a
  // table's grid, a catalytic cycle's ring) are passed over; a structure (a macrocycle, a long
  // chain) is read with what lies in its box
  for (const b of found.filter(fills)) {
    const inside = found.filter((o) => o !== b && o.x >= b.x && o.y >= b.y && o.x + o.w <= b.x + b.w && o.y + o.h <= b.y + b.h);
    if (!inside.length) continue;
    const own = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && !!m[y * w + x] && label[Math.floor(y / c) * gw + Math.floor(x / c)] === b.id;
    const out = new Set<Box>(ruled(b, (gx, gy) => (label[gy * gw + gx] === b.id ? count[gy * gw + gx] : 0), c, reach) || ruledAskew(b, own, gap) || smoothRound(b, own, gap) ? [b] : inside);
    found = found.filter((o) => !out.has(o));
  }
  const kept = found
    .map(({ x, y, w: bw, h: bh }) => ({ x, y, w: bw, h: bh }));
  // labels a little apart from their bonds (Me, H, OH, a charge) belong to the drawing beside them
  const bits = boxes.filter((b) => !big(b));
  const near = gap * 1.5;
  for (const k of kept) {
    for (let grew = true; grew;) {
      grew = false;
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        const dx = Math.max(0, k.x - (b.x + b.w), b.x - (k.x + k.w)), dy = Math.max(0, k.y - (b.y + b.h), b.y - (k.y + k.h));
        if (dx > near || dy > near) continue;
        const x1 = Math.min(k.x, b.x), y1 = Math.min(k.y, b.y);
        k.w = Math.max(k.x + k.w, b.x + b.w) - x1; k.h = Math.max(k.y + k.h, b.y + b.h) - y1; k.x = x1; k.y = y1;
        bits.splice(i, 1);
        grew = true;
      }
    }
  }
  return kept.sort((a, b) => a.y - b.y || a.x - b.x);
}

/**
 * Whether a drawing is ruled lines (a border, a table's grid): most of its ink lies on level or
 * upright lines that go most of the way across its box. Bonds are short beside the whole drawing.
 * `at` gives the ink in a cell of the coarse grid (`c` pixels), `reach` the gap a dashed line may have.
 */
function ruled(b: Box & { ink: number }, at: (gx: number, gy: number) => number, c: number, reach: number): boolean {
  const gx0 = Math.floor(b.x / c), gy0 = Math.floor(b.y / c), nx = Math.ceil(b.w / c), ny = Math.ceil(b.h / c);
  const on = new Uint8Array(nx * ny);
  const lines = (many: number, long: number, cell: (line: number, i: number) => number) => {
    for (let line = 0; line < many; line++) {
      for (let i = 0; i < long; i++) {
        if (!at(gx0 + (cell(line, i) % nx), gy0 + Math.floor(cell(line, i) / nx))) continue;
        let end = i;
        for (let j = i + 1; j < long && j - end <= reach; j++) if (at(gx0 + (cell(line, j) % nx), gy0 + Math.floor(cell(line, j) / nx))) end = j;
        if (end - i + 1 >= 0.6 * long) for (let j = i; j <= end; j++) on[cell(line, j)] = 1;
        i = end;
      }
    }
  };
  lines(ny, nx, (y, x) => y * nx + x);
  lines(nx, ny, (x, y) => y * nx + x);
  let level = 0;
  for (let k = 0; k < on.length; k++) if (on[k]) level += at(gx0 + (k % nx), gy0 + Math.floor(k / nx));
  return level >= 0.5 * b.ink;
}

/**
 * The same for lines a little askew, as on a scanned or photographed page: up to 5 degrees either way, and thin and straight, so that a
 * zigzag chain of bonds is none, however long. Most of the ink lies in narrow bands that are inked most of the way across the box.
 */
function ruledAskew(b: Box & { ink: number }, own: (x: number, y: number) => boolean, gap: number): boolean {
  // (in a very small picture a chain's zigzag is no wider than a line)
  if (gap < 6) return false;
  // the ink at places evenly spaced along the lines, looked across (for level lines: whole columns of pixels)
  const inkAcross = (along: number, across: number, at: (i: number, j: number) => boolean) => {
    const every = Math.max(1, Math.floor(along / 200)), places = Math.ceil(along / every), pts: [number, number][] = [];
    for (let i = 0; i < places; i++) for (let j = 0; j < across; j++) if (at(i * every, j)) pts.push([i, j]);
    return { every, places, pts, across };
  };
  const level = inkAcross(b.w, b.h, (i, j) => own(b.x + i, b.y + j)), upright = inkAcross(b.h, b.w, (i, j) => own(b.x + j, b.y + i));
  const BAND = 2;
  /** The ink on lines that drift to the side by `turn` for each pixel along them. */
  const onLines = ({ every, places, pts, across }: typeof level, turn: number): number => {
    const off = Math.ceil(Math.abs(turn) * places * every), n = Math.ceil((across + 2 * off) / BAND) + 2;
    const inked = new Uint16Array(n), last = new Int32Array(n).fill(-1);
    const band = ([i, j]: [number, number]) => Math.floor((j - turn * i * every + off) / BAND);
    // (a line that lies on the edge of two bands is in both: each place counts for its own band and the next)
    for (const p of pts) { const k = band(p); for (const q of [k, k + 1]) if (last[q] !== p[0]) { last[q] = p[0]; inked[q]++; } }
    const line = (q: number) => inked[q] >= 0.75 * places;
    return every * pts.reduce((sum, p) => { const k = band(p); return sum + (line(k) || line(k + 1) ? 1 : 0); }, 0);
  };
  // (each step moves the far end of a line by 3 pixels at most, 1.5 from its true place)
  const steps = Math.ceil((0.09 * Math.max(b.w, b.h)) / 3);
  for (let k = 1; k <= steps; k++) for (const turn of [(0.09 * k) / steps, (-0.09 * k) / steps]) if (onLines(level, turn) + onLines(upright, -turn) >= 0.7 * b.ink) return true;
  return false;
}

/**
 * Whether a drawing is one smooth round line (a circle, an oval, or a good part of one, with
 * arrowheads or not, as round a catalytic cycle): an oval is fitted to its ink, and most of the ink
 * runs along the oval. A ring of bonds is straight between its corners, so little of it does.
 */
function smoothRound(b: Box & { ink: number }, own: (x: number, y: number) => boolean, gap: number): boolean {
  const pts: [number, number][] = [];
  const step = Math.max(1, Math.floor(b.ink / 1500));
  let n = 0;
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) if (own(x, y) && n++ % step === 0) pts.push([x, y]);
  if (pts.length < 20) return false;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, rx = b.w / 2, ry = b.h / 2;
  // A x² + B y² + C x + D y = 1 over the box made 2 by 2, twice: again without what is off the first (an arrowhead)
  let fit: number[] | null = null;
  const off = (u: number, v: number, [A, B, C, D]: number[]) => A * u * u + B * v * v + C * u + D * v - 1;
  for (let pass = 0; pass < 2; pass++) {
    const M = Array.from({ length: 4 }, () => [0, 0, 0, 0, 0]);
    for (const [x, y] of pts) {
      const u = (x - cx) / rx, v = (y - cy) / ry;
      if (fit && Math.abs(off(u, v, fit)) > 0.12) continue;
      const q = [u * u, v * v, u, v, 1];
      for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) M[i][j] += q[i] * q[j];
    }
    const got = solve(M);
    if (!got || got[0] <= 0 || got[1] <= 0) return false;
    fit = got;
  }
  const [A, B, C, D] = fit!;
  const r = Math.max(4, Math.min(Math.round(gap), Math.round(Math.min(b.w, b.h) / 12)));
  let along = 0;
  for (const [x, y] of pts) {
    const u = (x - cx) / rx, v = (y - cy) / ry;
    if (Math.abs(off(u, v, fit!)) > 0.12) continue;
    // the way the line goes here, and the way the oval does
    let k = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r || !own(x + dx, y + dy)) continue;
      k++; sx += dx; sy += dy; xx += dx * dx; yy += dy * dy; xy += dx * dy;
    }
    const line = 0.5 * Math.atan2(2 * (xy - (sx * sy) / k), xx - (sx * sx) / k - yy + (sy * sy) / k);
    const oval = Math.atan2((2 * A * u + C) / rx, -(2 * B * v + D) / ry);
    if (Math.abs(Math.sin(line - oval)) < 0.12) along++;
  }
  return along >= 0.65 * pts.length;
}

/** Four equations (each with its right side last) solved; null when they have no one answer. */
function solve(M: number[][]): number[] | null {
  for (let i = 0; i < 4; i++) {
    let top = i;
    for (let r = i + 1; r < 4; r++) if (Math.abs(M[r][i]) > Math.abs(M[top][i])) top = r;
    [M[i], M[top]] = [M[top], M[i]];
    if (Math.abs(M[i][i]) < 1e-9) return null;
    for (let r = 0; r < 4; r++) {
      if (r === i) continue;
      const f = M[r][i] / M[i][i];
      for (let j = i; j < 5; j++) M[r][j] -= f * M[i][j];
    }
  }
  return M.map((row, i) => row[4] / row[i]);
}
