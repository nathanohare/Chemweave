// Where new things go so they land clear of what is already drawn (File > Import > Import Structures
// places what it read here): the drawing is marked on a coarse grid, and the free rectangle of
// the size needed nearest the middle of the window is found.

import type { Doc } from '../model';
import { arrowPoints, shapeRect, turnsIn } from '../objects';
import type { Rect, Vec } from '../geom';

/**
 * The centre of a w × h rectangle, as near `near` as can be, that overlaps nothing in `doc`
 * with at least `margin` around it. `near` itself when the drawing is empty there.
 */
export function freeSpace(doc: Doc, w: number, h: number, near: Vec, margin: number): Vec {
  const b = doc.bounds();
  if (!b) return near;
  let cell = Math.max(1, margin / 2), ox = 0, oy = 0, gw = 0, gh = 0;
  // (a drawing too spread out for a grid this fine takes a coarser one)
  for (let tries = 0; tries < 60; tries++) {
    // the grid covers the drawing and the place asked for, with room for the rectangle all round
    // (and a little more: a tall one just fitted above or below touched the drawing, and went to its far end)
    const pad = Math.max(w, h) + 2 * margin + Math.max(margin, 2 * cell);
    ox = Math.min(b.x1, near.x) - pad; oy = Math.min(b.y1, near.y) - pad;
    gw = Math.ceil((Math.max(b.x2, near.x) + pad - ox) / cell) + 1;
    gh = Math.ceil((Math.max(b.y2, near.y) + pad - oy) / cell) + 1;
    if (gw * gh <= 4e6) break;
    cell *= 1.5;
  }
  if (!(gw * gh <= 4e6)) return { x: near.x, y: b.y2 + margin + h / 2 };
  const used = new Uint8Array(gw * gh);
  const fill = (r: Rect) => {
    const i1 = Math.max(0, Math.floor((r.x1 - ox) / cell)), i2 = Math.min(gw - 1, Math.floor((r.x2 - ox) / cell));
    const j1 = Math.max(0, Math.floor((r.y1 - oy) / cell)), j2 = Math.min(gh - 1, Math.floor((r.y2 - oy) / cell));
    for (let j = j1; j <= j2; j++) used.fill(1, j * gw + i1, j * gw + i2 + 1);
  };
  const dot = (p: Vec, r: number) => fill({ x1: p.x - r, y1: p.y - r, x2: p.x + r, y2: p.y + r });
  const L = margin / 2;
  for (const a of doc.atoms.values()) dot(a, L / 3);
  // each bond and arrow along its whole length (a long one would otherwise leave room beside its middle)
  const along = (a: Vec, c: Vec) => {
    const n = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.y - a.y) / cell));
    for (let k = 1; k < n; k++) dot({ x: a.x + ((c.x - a.x) * k) / n, y: a.y + ((c.y - a.y) * k) / n }, L / 3);
    if (n === 1) dot({ x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }, L / 3);
  };
  for (const bd of doc.bonds.values()) {
    const a = doc.atoms.get(bd.a1), c = doc.atoms.get(bd.a2);
    if (a && c) along(a, c);
  }
  // each caption as the drawing's bounds measure it (the whole text, every line)
  for (const c of doc.captions.values()) fill(doc.captionExtent(c));
  for (const r of doc.arrows.values()) {
    const pts = arrowPoints(r, 12, turnsIn(doc.shapes));
    for (const p of pts) dot(p, L / 3);
    // (a straight arrow is just its two ends: its shaft is marked too)
    for (let i = 1; i < pts.length; i++) along(pts[i - 1], pts[i]);
  }
  // (a turned shape takes the room its turned box does; coordinators #1151)
  for (const s of doc.shapes.values()) fill(shapeRect(s));
  // sums over the grid, so any rectangle's count of used cells takes four look-ups
  const sum = new Uint32Array((gw + 1) * (gh + 1));
  for (let j = 0; j < gh; j++) {
    let row = 0;
    for (let i = 0; i < gw; i++) {
      row += used[j * gw + i];
      sum[(j + 1) * (gw + 1) + i + 1] = sum[j * (gw + 1) + i + 1] + row;
    }
  }
  const cw = Math.ceil((w + 2 * margin) / cell), ch = Math.ceil((h + 2 * margin) / cell);
  const ni = Math.round((near.x - ox) / cell - cw / 2), nj = Math.round((near.y - oy) / cell - ch / 2);
  const clear = (i: number, j: number) => i >= 0 && j >= 0 && i + cw <= gw && j + ch <= gh
    && sum[(j + ch) * (gw + 1) + i + cw] - sum[j * (gw + 1) + i + cw] - sum[(j + ch) * (gw + 1) + i] + sum[j * (gw + 1) + i] === 0;
  // rings of growing size round the place asked for: the first clear spot is the nearest
  const most = Math.max(gw, gh);
  for (let k = 0; k <= most; k++) {
    let best = null as [number, number] | null, bestD = Infinity;
    const look = (di: number, dj: number) => {
      const i = ni + di, j = nj + dj, d = di * di + dj * dj;
      if (d < bestD && clear(i, j)) { best = [i, j]; bestD = d; }
    };
    // (only the part of the ring that is on the grid, so each cell is looked at once: a long, narrow grid has rings a thousand times its size)
    const left = Math.max(-k, -ni), right = Math.min(k, gw - 1 - ni), sides = left === -k || right === k;
    for (let dj = Math.max(-k, -nj), end = Math.min(k, gh - 1 - nj); dj <= end; dj++) {
      if (Math.abs(dj) === k) for (let di = left; di <= right; di++) look(di, dj);
      else if (sides) { look(-k, dj); look(k, dj); }
      else dj = Math.max(dj, k - 1);
    }
    if (best) return { x: ox + (best[0] + cw / 2) * cell, y: oy + (best[1] + ch / 2) * cell };
  }
  return { x: near.x, y: b.y2 + margin + h / 2 };
}
