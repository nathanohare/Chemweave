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
export interface InkMark { n: number; lines: InkLine[]; box: Rect; /** An arrow, by its shape: its shaft and head alone. */ arrow?: boolean }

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

/** How sharply (degrees) a line turns back where the point of an arrow's head is, and how far its barbs may stand from the shaft. */
const TURNS_BACK = 110, BARB = [12, 70] as const;
const degrees = (a: Vec, b: Vec) => (Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y) || 1)))) * 180) / Math.PI;

/** Where along a line (points 1 apart) the shaft of an arrow ends, its head drawn in the same line: it turns back sharply there, and stays near. A small hook or barb before the shaft (`from` is then its end) is passed over. Null when it has no such head. */
function headInLine(pts: Vec[], from = 0): { from: number; tip: number } | null {
  const w = 3, turn = (i: number) => degrees(sub(pts[i], pts[i - w]), sub(pts[i + w], pts[i]));
  for (let i = from + w; i < pts.length - w; i++) {
    if (turn(i) < TURNS_BACK) continue;
    let tip = i;
    for (let j = i + 1; j <= i + w && j < pts.length - w; j++) if (turn(j) > turn(tip)) tip = j;
    // (the hook a pen makes as it lands is no head)
    if (tip - from < 6) { i = tip; continue; }
    // (nor is a longer one, before a straight shaft several times its length: the strokes of an M or N are about as long as each other)
    if (tip - from < 18) {
      const later = from ? null : headInLine(pts, tip);
      return later && later.tip - tip >= tip * 3 && dist(pts[later.tip], pts[tip]) >= (later.tip - tip) * 0.9 ? later : null;
    }
    // (a shaft long enough to be one, and a head that stays by its end)
    return pts.slice(tip).every((p) => dist(p, pts[tip]) <= (tip - from) * 0.45) ? { from, tip } : null;
  }
  return null;
}

/** An arrow's shaft: its points from tail to head, and whether a head shows at each end. */
interface Shaft { pts: Vec[]; tail: boolean; head: boolean }

/** The shaft of an arrow drawn in one line, or the whole line. */
function shaftOf(l: InkLine): Shaft {
  const pts = alongStroke(l.pts, 1), got = headInLine(pts);
  if (got) return { pts: pts.slice(got.from, got.tip + 1), tail: false, head: true };
  const back = pts.slice().reverse(), first = headInLine(back);
  return first === null ? { pts, tail: false, head: false } : { pts: back.slice(first.from, first.tip + 1), tail: false, head: true };
}

/** Whether a short line is a barb (or both barbs) of a head at the end of a shaft: it starts there and runs back beside it. */
function isBarb(l: InkLine, s: Vec[], end: 0 | 1): boolean {
  const at = end ? s[s.length - 1] : s[0], reach = Math.min(8, s.length * 0.3), back = sub(s[Math.round(end ? s.length - 1 - reach : reach)] ?? at, at);
  const pts = l.pts, tip = pts.reduce((a, b) => (dist(b, at) < dist(a, at) ? b : a));
  if (dist(tip, at) > Math.max(3, Math.min(6, s.length * 0.12))) return false;
  const arms = [pts[0], pts[pts.length - 1]].filter((p) => dist(p, tip) >= 3);
  return arms.length > 0 && arms.every((p) => { const a = degrees(sub(p, tip), back); return a >= BARB[0] && a <= BARB[1] && dist(p, tip) <= s.length * 0.5; });
}

/** The arrows among the lines, by their shape: the shaft of each with the lines of its head. An arrow drawn against a structure is then still a mark of its own. */
function arrowsIn(lines: InkLine[]): InkLine[][] {
  const long = lines.flatMap((l) => { const d = size(boxOfPoints([l.pts])); return d >= 14 ? [{ l, d, s: shaftOf(l) }] : []; }).slice(0, 400);
  const heads = new Map<InkLine, InkLine[]>(), used = new Set<InkLine>();
  // (the longest first: a barb is not taken for a shaft)
  for (const { l, d, s } of long.sort((a, b) => b.d - a.d)) {
    if (used.has(l)) continue;
    const barbs = lines.filter((o) => o !== l && !used.has(o) && !heads.has(o) && o.pts.length > 1 && size(boxOfPoints([o.pts])) <= d * 0.6 && (isBarb(o, s.pts, 0) || isBarb(o, s.pts, 1)));
    if (!barbs.length && !s.head) continue;
    heads.set(l, barbs);
    for (const b of barbs) used.add(b);
  }
  return [...heads].map(([l, barbs]) => [l, ...barbs]);
}

/** The most points kept to find a square's lines by. */
const POINTS = 6;

/** Lines no further apart than `gap` put together, but for the arrows, each on its own, in reading order (down the page, then across). */
function grouped(all: InkLine[], gap: number, arrows: InkLine[][]): InkMark[] {
  const apart = new Set(arrows.flat()), lines = all.filter((l) => !apart.has(l));
  const parent = lines.map((_, i) => i);
  const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; }; // bounded: each step goes nearer the root
  // (the points of every line in squares so small that any two in one are within the gap: a full
  // square stands for every later point in it, which keeps a dense scribble quick)
  const side = gap / Math.SQRT2, squares = new Map<string, { p: Vec; i: number }[]>();
  lines.forEach((l, i) => {
    for (const p of alongStroke(l.pts, gap / 3)) {
      const cx = Math.floor(p.x / side), cy = Math.floor(p.y / side), key = `${cx},${cy}`, had = squares.get(key);
      if (had) parent[root(had[0].i)] = root(i);
      if (had && had.length >= POINTS) continue;
      for (let x = cx - 2; x <= cx + 2; x++) for (let y = cy - 2; y <= cy + 2; y++) {
        for (const o of squares.get(`${x},${y}`) ?? []) if (root(o.i) !== root(i) && dist(o.p, p) <= gap) parent[root(o.i)] = root(i);
      }
      if (had) had.push({ p, i }); else squares.set(key, [{ p, i }]);
    }
  });
  const by = new Map<number, InkLine[]>();
  lines.forEach((l, i) => { const r = root(i); by.set(r, [...(by.get(r) ?? []), l]); });
  const mark = (ls: InkLine[]): InkMark => ({ n: 0, lines: ls, box: boxOfPoints(ls.map((l) => l.pts)) });
  const marks = [...[...by.values()].map(mark), ...arrows.map((ls) => ({ ...mark(ls), arrow: true }))];
  // (rows as tall as the tallest thing in them)
  marks.sort((a, b) => a.box.y1 - b.box.y1);
  const rows: { bottom: number; marks: InkMark[] }[] = [];
  for (const m of marks) {
    const row = rows.at(-1);
    if (row && (m.box.y1 + m.box.y2) / 2 < row.bottom) { row.marks.push(m); row.bottom = Math.max(row.bottom, m.box.y2); } else rows.push({ bottom: m.box.y2, marks: [m] });
  }
  return rows.flatMap((r) => r.marks.sort((a, b) => a.box.x1 - b.box.x1)).map((m, i) => ({ ...m, n: i + 1 }));
}

/** The lines selected put into marks: those about as close together as the lines of one letter or ring, and each arrow. */
export function inkMarks(lines: InkLine[]): InkMark[] {
  const real = lines.filter((l) => l.pts.length > 0);
  if (!real.length) return [];
  const sizes = real.map((l) => size(boxOfPoints([l.pts]))).sort((a, b) => a - b);
  let gap = Math.max(3, Math.min(14, sizes[Math.floor(sizes.length / 2)] * 0.3));
  let arrows = arrowsIn(real), marks = grouped(real, gap, arrows);
  if (marks.length > MOST_MARKS) marks = grouped(real, gap, arrows = []);
  for (let i = 0; i < 12 && marks.length > MOST_MARKS; i++) marks = grouped(real, gap *= 1.4, arrows);
  return marks;
}

/** The longer side of a picture sent, in pixels: as large as the services read without shrinking it. */
const PICTURE = 1500;

/** The ink drawn in black on white; with `numbered`, each mark boxed with its number. Null where nothing can be drawn (no browser). */
export function inkPicture(marks: InkMark[], o: { numbered?: boolean; most?: number } = {}): HTMLCanvasElement | null {
  const box = boxOfPoints(marks.flatMap((m) => m.lines.map((l) => l.pts)));
  const wide = Math.max(1, ...marks.flatMap((m) => m.lines.map((l) => l.width)));
  // (room for the numbers, which are larger on the page the more the picture is shrunk)
  const long = Math.max(box.x2 - box.x1, box.y2 - box.y1), most = o.most ?? PICTURE, px = Math.max((17 * long) / Math.max(1, most - 80), 7);
  const pad = wide + (o.numbered ? px + 4 : 6), w = box.x2 - box.x1 + 2 * pad, h = box.y2 - box.y1 + 2 * pad;
  const k = Math.min(4, most / Math.max(w, h));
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

/** The longest text taken from an answer, and the most items. */
const LONGEST = 2000, MOST_ITEMS = 200;
const text = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, LONGEST) : typeof v === 'number' ? String(v) : '');

/** Whether what the model gave was longer than `text` keeps, so what is kept is cut short. */
const cutShort = (v: unknown): boolean => typeof v === 'string' && v.trim().length > LONGEST;

/** Said about an item whose words were cut short, so the window doesn't offer it as read for sure. */
export const INK_CUT_SHORT = 'the words were too long to read whole, so they are cut short here';

/** An item's note, with the note about its words being cut short where they were. */
const noteWithCut = (note: string, cut: boolean): string => (cut ? (note ? `${note}; ${INK_CUT_SHORT}` : INK_CUT_SHORT) : note);

/** A stereo bond's backslash not doubled ("C/C=C\C") would be JSON's escape: those in a SMILES are doubled, but for JSON's own \/ and \u0023. */
const doubled = (s: string) => s.replace(/("smiles"\s*:\s*")([^"]*)"/g, (_, key: string, v: string) => `${key}${v.replace(/\\+(?![\\/]|u[0-9a-fA-F]{4})/g, (b) => (b.length % 2 ? b + '\\' : b))}"`);

/** Every item object in an answer: the "items" of the JSON, or, where that was cut off or is damaged, those that are whole. */
function rawItems(answer: string): { items: Record<string, unknown>[]; /** Not all of them: the answer was cut off, or has more than are taken. */ cut: boolean } {
  const some = (all: unknown[], cut: boolean) => { const items = all.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object'); return { items: items.slice(0, MOST_ITEMS), cut: cut || items.length > MOST_ITEMS }; };
  const s = doubled(answer);
  const parse = (j: string): unknown => { try { return JSON.parse(j) as unknown; } catch { return null; } };
  for (const j of jsonObjects(s)) {
    const items = (parse(j) as { items?: unknown } | null)?.items;
    if (Array.isArray(items)) return some(items, false);
  }
  const at = s.indexOf('[', Math.max(0, s.indexOf('"items"')));
  return at < 0 ? some([], false) : some(jsonObjects(s.slice(at)).map(parse).filter((x) => !!x && typeof x === 'object' && 'type' in x), true);
}

/** An item's marks, those there are. */
const marksOf = (r: Record<string, unknown>, known: ReadonlySet<number>) => [...new Set((Array.isArray(r.marks) ? r.marks : [r.marks]).map((n) => (typeof n === 'number' || typeof n === 'string' ? Number(n) : NaN)))].filter((n) => known.has(n));

/** How many things an answer names that go with none of the ink (they can't be placed), and whether it was cut off: the window says so. */
export function missedItems(answer: string, marks: InkMark[]): { stray: number; cut: boolean } {
  const known = new Set(marks.map((m) => m.n)), { items, cut } = rawItems(answer);
  return { stray: items.filter((r) => r.type !== 'other' && !marksOf(r, known).length).length, cut };
}

/** Whether the model says it is sure: a yes, or nothing said and nothing noted. */
const isSure = (r: Record<string, unknown>) => (r.sure === undefined ? !text(r.note) : r.sure === true || r.sure === 'true');

/** The model's answer as items, each with marks there are; whatever it left out is added as unread. Null when it isn't an answer at all. */
export function readInkAnswer(answer: string, marks: InkMark[]): InkItem[] | null {
  const raw = rawItems(answer).items;
  if (!raw.length) return null;
  const known = new Set(marks.map((m) => m.n)), told = new Set<number>(), out: InkItem[] = [];
  for (const r of raw) {
    const its = marksOf(r, known);
    // (with no mark of its own there is nowhere to put it, and nothing it would replace)
    if (!its.length) continue;
    const read: Read = { marks: its, note: text(r.note), sure: isSure(r) };
    const listed = Object.hasOwn(INK_ARROWS, String(r.arrow));
    const smiles = text(r.smiles), words = text(r.text);
    // (cut short, a SMILES would be of another structure)
    if (r.type === 'structure' && smiles && !(typeof r.smiles === 'string' && r.smiles.trim().length > LONGEST)) out.push({ ...read, kind: 'structure', smiles });
    // (words cut short are kept, since they are most of what was written, but they are never read for sure, and the window says why)
    else if (r.type === 'arrow') { const cut = cutShort(r.above) || cutShort(r.below); out.push({ ...read, note: noteWithCut(read.note, cut), sure: read.sure && !cut && (listed || r.arrow === undefined), kind: 'arrow', arrow: listed ? r.arrow as InkArrow : 'forward', direction: Object.hasOwn(DIRECTIONS, String(r.direction)) ? DIRECTIONS[String(r.direction)] : null, above: text(r.above), below: text(r.below) }); }
    else if (r.type === 'text' && words) { const cut = cutShort(r.text); out.push({ ...read, note: noteWithCut(read.note, cut), sure: read.sure && !cut, kind: 'text', text: words }); }
    else out.push({ ...read, kind: 'other', sure: false });
    for (const n of its) told.add(n);
  }
  // (each on its own: drawing one of them by hand takes away only its ink)
  for (const { n } of marks) if (!told.has(n)) out.push({ kind: 'other', marks: [n], note: '', sure: false });
  return out;
}

/** The lines the chosen items replace: a mark another item was read from too goes only when that one is chosen as well, unless that is
 * another reading of the same ink: a structure read from nothing but the marks of a structure chosen. */
export function replacedInk(chosen: InkItem[], all: InkItem[], marks: InkMark[]): number[] {
  const other = (i: InkItem) => i.kind === 'structure' && chosen.some((c) => c.kind === 'structure' && i.marks.every((n) => c.marks.includes(n)));
  const kept = new Set(all.filter((i) => !chosen.includes(i) && !other(i)).flatMap((i) => i.marks)), gone = new Set(chosen.flatMap((i) => i.marks));
  return marks.filter((m) => gone.has(m.n) && !kept.has(m.n)).flatMap((m) => m.lines.map((l) => l.id));
}

/** Within this of level or upright, an arrow drawn by hand was meant to be. */
const LEVEL = Math.tan((12 * Math.PI) / 180);

/** An arrow's own lines among its marks (the rest is writing at it); null when they can't be told from another item's, drawn in the same mark. */
export function arrowInk(item: InkItem, all: InkItem[], marks: InkMark[]): InkLine[] | null {
  const its = marks.filter((m) => item.marks.includes(m.n)), arrows = its.filter((m) => m.arrow);
  const alone = (arrows.length ? arrows : its).filter((m) => m.arrow || !all.some((o) => o !== item && o.kind !== 'other' && o.marks.includes(m.n)));
  return alone.length ? alone.flatMap((m) => m.lines) : null;
}

/**
 * Where an arrow drawn by hand runs, from its longest line: straight, or (a curved one) with the arc
 * that line bends in. The head drawn says which way it points; where none shows, the model does.
 * Null for a dot.
 */
export function arrowLine(lines: InkLine[], item: { arrow: InkArrow; direction: Vec | null }): { tail: Vec; head: Vec; sweep: number } | null {
  const curved = item.arrow === 'curved' || item.arrow === 'fishhook';
  const line = lines.reduce((a, b) => (size(boxOfPoints([b.pts])) > size(boxOfPoints([a.pts])) ? b : a));
  const { pts, head: own } = shaftOf(line);
  let tail = pts[0], head = pts[pts.length - 1];
  // (a head this doesn't see, such as a filled one, leaves the line's end somewhere on it: the point furthest off is nearer the tip)
  const far = (p: Vec) => pts.reduce((a, b) => (dist(b, p) > dist(a, p) ? b : a), p);
  if (!curved && !own) { head = far(tail); tail = far(head); }
  if (dist(tail, head) < 3) return null;
  const barbs = lines.filter((l) => l !== line && l.pts.length > 1), at = [0, 1].map((end) => (end === 1 && own) || barbs.some((l) => isBarb(l, pts, end as 0 | 1)));
  const run = sub(head, tail), said = item.direction ? run.x * item.direction.x + run.y * item.direction.y : 0;
  if (at[0] !== at[1] ? at[0] : said < -dist(tail, head) * 0.35) [tail, head] = [head, tail];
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
