// Convert Ink with AI: the lines of ink selected, put into marks (lines near each other), drawn as
// pictures for the linked AI model, and its answer read back as structures, arrows and text, each
// with the marks it was read from. Where a thing goes comes from its marks, not from the model.

import { dist, norm, perp, sub, type Rect, type Vec } from '../geom';
import { alongStroke } from '../design/ink-snap';
import { jsonObjects } from '../recognise/ai-json';
import type { AiQuestion } from './link';

/** A line of ink to read, on the page it is on (points). */
export interface InkLine { id: number; pts: Vec[]; width: number }
/** Lines near each other: a letter, an arrow, a whole structure. `n` is its number in the picture, from 1. */
export interface InkMark { n: number; lines: InkLine[]; box: Rect }

export type InkArrow = 'forward' | 'equilibrium' | 'resonance' | 'retro' | 'curved' | 'fishhook';
export const INK_ARROWS: Record<InkArrow, string> = {
  forward: 'Reaction Arrow', equilibrium: 'Equilibrium Arrow', resonance: 'Resonance Arrow', retro: 'Retrosynthetic Arrow', curved: 'Curved Arrow (Electron Pair)', fishhook: 'Curved Arrow (Single Electron)',
};
const DIRECTIONS: Record<string, Vec> = { right: { x: 1, y: 0 }, left: { x: -1, y: 0 }, up: { x: 0, y: -1 }, down: { x: 0, y: 1 } };

interface Read { /** The marks it was read from, by number. */ marks: number[]; /** What the model said is unclear. */ note: string; /** False when the model wasn't sure of it. */ sure: boolean }
export type InkItem =
  | Read & { kind: 'structure'; smiles: string }
  | Read & { kind: 'arrow'; arrow: InkArrow; direction: Vec | null; above: string; below: string }
  | Read & { kind: 'text'; text: string }
  /** Something it could not read, or didn't mention: it stays as ink. */
  | Read & { kind: 'other' };

export function boxOfPoints(all: Iterable<Vec[]>): Rect {
  const r = { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity };
  for (const pts of all) for (const p of pts) { r.x1 = Math.min(r.x1, p.x); r.y1 = Math.min(r.y1, p.y); r.x2 = Math.max(r.x2, p.x); r.y2 = Math.max(r.y2, p.y); }
  return r;
}
const size = (r: Rect) => Math.hypot(r.x2 - r.x1, r.y2 - r.y1);

/** The most marks a picture is given: more than this and their numbers can't be read. */
const MOST_MARKS = 60;

/** Lines no further apart than `gap` put together, in reading order (down the page, then across). */
function grouped(lines: InkLine[], gap: number): InkMark[] {
  const parent = lines.map((_, i) => i);
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; }; // bounded: each step goes nearer the root
  // (the points of every line in squares a gap wide: only those in squares beside each other are compared)
  const squares = new Map<string, { p: Vec; i: number }[]>();
  lines.forEach((l, i) => {
    for (const p of alongStroke(l.pts, gap / 3)) {
      const cx = Math.floor(p.x / gap), cy = Math.floor(p.y / gap);
      for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++) {
        for (const o of squares.get(`${x},${y}`) ?? []) if (root(o.i) !== root(i) && dist(o.p, p) <= gap) parent[root(o.i)] = root(i);
      }
      const key = `${cx},${cy}`, had = squares.get(key);
      // (one point of a line to a square is enough to find it by, and keeps a scribble quick)
      if (!had) squares.set(key, [{ p, i }]); else if (had.filter((o) => o.i === i).length < 4) had.push({ p, i });
    }
  });
  const by = new Map<number, InkLine[]>();
  lines.forEach((l, i) => { const r = root(i); by.set(r, [...(by.get(r) ?? []), l]); });
  const marks = [...by.values()].map((ls) => ({ n: 0, lines: ls, box: boxOfPoints(ls.map((l) => l.pts)) }));
  // (rows as tall as the tallest thing in them)
  marks.sort((a, b) => a.box.y1 - b.box.y1);
  const rows: { bottom: number; marks: InkMark[] }[] = [];
  for (const m of marks) {
    const row = rows.at(-1);
    if (row && (m.box.y1 + m.box.y2) / 2 < row.bottom) { row.marks.push(m); row.bottom = Math.max(row.bottom, m.box.y2); } else rows.push({ bottom: m.box.y2, marks: [m] });
  }
  return rows.flatMap((r) => r.marks.sort((a, b) => a.box.x1 - b.box.x1)).map((m, i) => ({ ...m, n: i + 1 }));
}

/** The lines selected put into marks: those about as close together as the lines of one letter or ring. */
export function inkMarks(lines: InkLine[]): InkMark[] {
  const real = lines.filter((l) => l.pts.length > 0);
  if (!real.length) return [];
  const sizes = real.map((l) => size(boxOfPoints([l.pts]))).sort((a, b) => a - b);
  let gap = Math.max(3, Math.min(14, sizes[Math.floor(sizes.length / 2)] * 0.3));
  let marks = grouped(real, gap);
  for (let i = 0; i < 12 && marks.length > MOST_MARKS; i++) marks = grouped(real, gap *= 1.4);
  return marks;
}

/** The longer side of a picture sent, in pixels: as large as the services read without shrinking it. */
const PICTURE = 1500;

/** The ink drawn in black on white; with `numbered`, each mark boxed with its number. Null where nothing can be drawn (no browser). */
export function inkPicture(marks: InkMark[], o: { numbered?: boolean; most?: number } = {}): HTMLCanvasElement | null {
  const box = boxOfPoints(marks.flatMap((m) => m.lines.map((l) => l.pts)));
  const wide = Math.max(1, ...marks.flatMap((m) => m.lines.map((l) => l.width)));
  const pad = wide + (o.numbered ? 14 : 6), w = box.x2 - box.x1 + 2 * pad, h = box.y2 - box.y1 + 2 * pad;
  const k = Math.min(4, (o.most ?? PICTURE) / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.setTransform(k, 0, 0, k, (pad - box.x1) * k, (pad - box.y1) * k);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = '#000';
  for (const m of marks) for (const l of m.lines) {
    // (never under a pixel and a half, nor so broad that a small letter fills in)
    ctx.lineWidth = Math.max(1.5 / k, Math.min(l.width, 3));
    ctx.beginPath();
    l.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    if (l.pts.length === 1) ctx.lineTo(l.pts[0].x + 0.01, l.pts[0].y);
    ctx.stroke();
  }
  if (o.numbered) {
    const px = Math.max(16 / k, 7);
    ctx.font = `bold ${px}px Arial, sans-serif`;
    ctx.textBaseline = 'bottom';
    ctx.strokeStyle = ctx.fillStyle = '#1e5bd8';
    ctx.lineWidth = 1 / k;
    for (const m of marks) {
      const e = m.lines[0].width / 2 + 2;
      ctx.strokeRect(m.box.x1 - e, m.box.y1 - e, m.box.x2 - m.box.x1 + 2 * e, m.box.y2 - m.box.y1 + 2 * e);
      ctx.fillText(String(m.n), m.box.x1 - e, m.box.y1 - e);
    }
  }
  return c;
}

const SYSTEM = 'You are an expert synthetic organic chemist transcribing a colleague\'s handwritten chemistry exactly as drawn. '
  + 'Work atom by atom: count ring sizes and chain carbons, place every heteroatom, charge and multiple bond, and keep the stereochemistry the wedges and hashes show. '
  + 'Expand abbreviations drawn on a structure (Ph, OMe, Boc, Ts, TBS, CO2Et) into atoms. Handwriting may be messy: read what the chemist meant, but never add anything that is not drawn, and say what you are unsure of.';

const ASK = 'Both pictures show the same handwriting. In the second, each mark has a blue box with its number at the top left; the boxes and numbers are not part of the drawing. '
  + 'List everything drawn, in reading order, as JSON only: {"items": [...]}. Each item is one of:\n'
  + '{"type": "structure", "marks": [1, 2], "smiles": "...", "note": "", "sure": true} for one molecule, with all the marks that make it up (letters and charges on it too);\n'
  + '{"type": "arrow", "marks": [3, 4], "arrow": "forward|equilibrium|resonance|retro|curved|fishhook", "direction": "right|left|up|down", "above": "text over it", "below": "text under it", "note": "", "sure": true} for an arrow with the reagents and conditions written at it as text ("curved" and "fishhook" are electron-pushing arrows; direction is where the head points);\n'
  + '{"type": "text", "marks": [5], "text": "...", "note": "", "sure": true} for any other writing, such as a plus sign, a compound number or a yield;\n'
  + '{"type": "other", "marks": [6], "note": "what it looks like"} for anything you cannot read or that is none of these.\n'
  + 'A molecule drawn over or under an arrow is a structure of its own. Give every mark to an item. Write formulas in text plainly (K2CO3, 80 °C). '
  + 'Double every backslash in SMILES, as JSON needs. Set "sure" to false when any part of an item is a guess, and say which part in "note".';

/** What is asked of the model, with the two pictures (PNG, base64). */
export function inkQuestion(plain: string, numbered: string): AiQuestion {
  return { system: SYSTEM, text: ASK, images: [plain, numbered].map((data) => ({ mime: 'image/png', data })), maxTokens: 6000 };
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 2000) : typeof v === 'number' ? String(v) : '');

/** A stereo bond's backslash not doubled ("C/C=C\C") would be JSON's escape: those in a SMILES are doubled. */
const doubled = (s: string) => s.replace(/("smiles"\s*:\s*")([^"]*)"/g, (_, key: string, v: string) => `${key}${v.replace(/\\+(?!\/)/g, (b) => (b.length % 2 ? b + '\\' : b))}"`);

/** Every item object in an answer: the "items" of the JSON, or, where that was cut off or is damaged, those that are whole. */
function rawItems(answer: string): Record<string, unknown>[] {
  const s = doubled(answer);
  const parse = (j: string): unknown => { try { return JSON.parse(j) as unknown; } catch { return null; } };
  for (const j of jsonObjects(s)) {
    const items = (parse(j) as { items?: unknown } | null)?.items;
    if (Array.isArray(items)) return items.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object');
  }
  const at = s.indexOf('[', Math.max(0, s.indexOf('"items"')));
  return at < 0 ? [] : jsonObjects(s.slice(at)).map(parse).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && 'type' in x);
}

/** An item's marks, those there are. */
const marksOf = (r: Record<string, unknown>, known: ReadonlySet<number>) => [...new Set((Array.isArray(r.marks) ? r.marks : [r.marks]).map(Number))].filter((n) => known.has(n));

/** How many things an answer names that go with none of the ink: they can't be placed, so the window says they were left out. */
export function strayItems(answer: string, marks: InkMark[]): number {
  const known = new Set(marks.map((m) => m.n));
  return rawItems(answer).filter((r) => r.type !== 'other' && !marksOf(r, known).length).length;
}

/** The model's answer as items, each with marks there are; whatever it left out is added as unread. Null when it isn't an answer at all. */
export function readInkAnswer(answer: string, marks: InkMark[]): InkItem[] | null {
  const raw = rawItems(answer);
  if (!raw.length) return null;
  const known = new Set(marks.map((m) => m.n)), told = new Set<number>(), out: InkItem[] = [];
  for (const r of raw) {
    const its = marksOf(r, known);
    // (with no mark of its own there is nowhere to put it, and nothing it would replace)
    if (!its.length) continue;
    const read: Read = { marks: its, note: text(r.note), sure: r.sure !== false };
    const smiles = text(r.smiles), words = text(r.text);
    if (r.type === 'structure' && smiles) out.push({ ...read, kind: 'structure', smiles });
    else if (r.type === 'arrow') out.push({ ...read, kind: 'arrow', arrow: Object.hasOwn(INK_ARROWS, String(r.arrow)) ? r.arrow as InkArrow : 'forward', direction: Object.hasOwn(DIRECTIONS, String(r.direction)) ? DIRECTIONS[String(r.direction)] : null, above: text(r.above), below: text(r.below) });
    else if (r.type === 'text' && words) out.push({ ...read, kind: 'text', text: words });
    else out.push({ ...read, kind: 'other', sure: false });
    for (const n of its) told.add(n);
  }
  const left = marks.filter((m) => !told.has(m.n)).map((m) => m.n);
  if (left.length) out.push({ kind: 'other', marks: left, note: '', sure: false });
  return out;
}

/** The lines the chosen items replace: a mark another item was read from too goes only when that one is chosen as well. */
export function replacedInk(chosen: InkItem[], all: InkItem[], marks: InkMark[]): number[] {
  const kept = new Set(all.filter((i) => !chosen.includes(i)).flatMap((i) => i.marks)), gone = new Set(chosen.flatMap((i) => i.marks));
  return marks.filter((m) => gone.has(m.n) && !kept.has(m.n)).flatMap((m) => m.lines.map((l) => l.id));
}

/** Within this of level or upright, an arrow drawn by hand was meant to be. */
const LEVEL = Math.tan((12 * Math.PI) / 180);

/** Where an arrow drawn by hand runs, from its longest line: straight, or (a curved one) with the arc that line bends in. */
export function arrowLine(lines: InkLine[], item: { arrow: InkArrow; direction: Vec | null }): { tail: Vec; head: Vec; sweep: number } {
  const curved = item.arrow === 'curved' || item.arrow === 'fishhook';
  const shaft = lines.reduce((a, b) => (size(boxOfPoints([b.pts])) > size(boxOfPoints([a.pts])) ? b : a));
  const pts = alongStroke(shaft.pts, 1), start = pts[0];
  // (its two ends: where it starts, or the point furthest from there when the head was drawn in the same line)
  const far = (p: Vec) => pts.reduce((a, b) => (dist(b, p) > dist(a, p) ? b : a), p);
  let tail = start, head = far(start);
  if (!curved) tail = far(head);
  // (the short lines of a head drawn apart show which end it is at)
  const others = lines.filter((l) => l !== shaft && size(boxOfPoints([l.pts])) < size(boxOfPoints([shaft.pts])) * 0.5).flatMap((l) => l.pts);
  const near = (p: Vec) => Math.min(Infinity, ...others.slice(0, 5000).map((q) => dist(p, q)));
  const run = sub(head, tail), said = item.direction ? run.x * item.direction.x + run.y * item.direction.y : 0;
  const across = item.direction && Math.abs(said) > dist(tail, head) * 0.35;
  if (across ? said < 0 : near(tail) < near(head) * 0.6) [tail, head] = [head, tail];
  if (!curved) {
    const mid = { x: (tail.x + head.x) / 2, y: (tail.y + head.y) / 2 }, half = Math.max(8, dist(tail, head) / 2);
    const d = sub(head, tail), way = Math.abs(d.y) <= Math.abs(d.x) * LEVEL ? { x: Math.sign(d.x) || 1, y: 0 } : Math.abs(d.x) <= Math.abs(d.y) * LEVEL ? { x: 0, y: Math.sign(d.y) } : norm(d);
    return { tail: { x: mid.x - way.x * half, y: mid.y - way.y * half }, head: { x: mid.x + way.x * half, y: mid.y + way.y * half }, sweep: 0 };
  }
  // (how far it bends from the straight line between its ends, and to which side: arcCenter's turn)
  const n = perp(norm(sub(head, tail)));
  let bend = 0;
  for (const p of pts) { const b = (p.x - tail.x) * n.x + (p.y - tail.y) * n.y; if (Math.abs(b) > Math.abs(bend)) bend = b; }
  const turn = 4 * Math.atan((2 * Math.abs(bend)) / Math.max(1, dist(tail, head)));
  return { tail, head, sweep: -Math.sign(bend || -1) * Math.max(0.6, Math.min(5, turn)) };
}
