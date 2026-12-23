// Arranging the figures, pictures and text boxes that float on the page (Picture Format and
// Layout > Arrange, as in Word): Position (nine places on the page, with the text round them),
// Rotate and Flip, Group, Bring Forward and Send Backward, and the Selection Pane's names and
// hidden figures.

import { isInkObject } from './ink-objects';
import { cellHolding, floatOf, objectOffsets, withFloat, type DocObject, type DocText, type Float, type PageSetup } from './document';
import { pushAll } from '../io/min-max';

/** Position's nine places, as Word's gallery has them: row (top, middle, bottom) then column (left, centre, right). */
export type PositionPlace = `${'top' | 'middle' | 'bottom'}-${'left' | 'center' | 'right'}`;

export const POSITION_PLACES: PositionPlace[] = [
  'top-left', 'top-center', 'top-right',
  'middle-left', 'middle-center', 'middle-right',
  'bottom-left', 'bottom-center', 'bottom-right',
];

/** A place's name, as a menu shows it. */
export function placeName(p: PositionPlace): string {
  const [row, col] = p.split('-');
  return `${row[0].toUpperCase()}${row.slice(1)} ${col === 'center' ? 'Center' : col[0].toUpperCase() + col.slice(1)}`;
}

/**
 * A figure put at one of the nine places inside the margins (its frame and shadow `extent`
 * included), with the text wrapping round it on its wider side, as Word's Position does.
 */
export function positioned(fl: Float | undefined, place: PositionPlace, size: { w: number; h: number }, page: PageSetup, extent: [number, number, number, number] = [0, 0, 0, 0]): Float {
  const [row, col] = place.split('-');
  const [el, et, er, eb] = extent;
  const w = size.w + el + er, h = size.h + et + eb;
  const roomW = page.w - page.left - page.right, roomH = page.h - page.top - page.bottom;
  const x = col === 'left' ? 0 : col === 'center' ? (roomW - w) / 2 : roomW - w;
  const y = row === 'top' ? 0 : row === 'middle' ? (roomH - h) / 2 : roomH - h;
  const keep = fl && fl.wrap !== 'behind' && fl.wrap !== 'front' ? fl.wrap : 'square';
  return { ...fl, wrap: keep, x, y, xFrom: 'margin', yFrom: 'margin', align: undefined, side: undefined };
}

/**
 * A float lined up in the margins or on the page (Float.align) at the place that puts it, as an
 * x of its own: to be moved from there by hand (a drag, the Layout panel's position).
 */
export function unaligned(fl: Float, w: number, page: PageSetup): Float {
  if (!fl.align) return fl;
  const room = fl.xFrom === 'page' ? page.w : page.w - page.left - page.right;
  const x = fl.align === 'center' ? (room - w) / 2 : fl.align === 'right' ? room - w : 0;
  return { ...fl, x: Math.round(x * 100) / 100, align: undefined };
}

export type Turn = 'right' | 'left' | 'flipH' | 'flipV';

/** The figures Arrange > Rotate turns: pictures, and drawings (an icon, a shape, a structure as a whole). */
export type Turnable = Extract<DocObject, { kind: 'picture' | 'drawing' }>;

/** A figure turned a quarter right or left, or flipped across or up and down. */
export function turned<T extends Turnable>(o: T, how: Turn | number): T {
  let rot = o.rot ?? 0;
  let flipH = !!o.flipH, flipV = !!o.flipV;
  if (typeof how === 'number') rot = how;
  else if (how === 'right') rot += 90;
  else if (how === 'left') rot -= 90;
  else if (how === 'flipH') flipH = !flipH;
  else flipV = !flipV;
  rot = ((rot % 360) + 360) % 360;
  const { rot: _r, flipH: _h, flipV: _v, ...rest } = o;
  return { ...rest, ...(rot ? { rot } : {}), ...(flipH ? { flipH } : {}), ...(flipV ? { flipV } : {}) } as T;
}

/** How a picture or drawing is turned and flipped (null when it isn't). */
export function turnOf(o: DocObject | undefined): { rot: number; flipH: boolean; flipV: boolean } | null {
  if ((o?.kind !== 'picture' && o?.kind !== 'drawing') || (!o.rot && !o.flipH && !o.flipV)) return null;
  return { rot: o.rot ?? 0, flipH: !!o.flipH, flipV: !!o.flipV };
}

/** The floating figures of a document, in the order of the text. */
export function floatingIds(t: Pick<DocText, 'runs' | 'objects'>): number[] {
  return [...objectOffsets(t.runs).entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id).filter((id) => floatOf(t.objects[id]) !== undefined);
}

/** The floating figures from back to front (as drawn): by `z`, else in the order of the text. */
export function stackOrder(t: Pick<DocText, 'runs' | 'objects'>): number[] {
  const ids = floatingIds(t);
  const z = (id: number, i: number) => floatOf(t.objects[id])?.z ?? i;
  return ids.map((id, i) => ({ id, z: z(id, i), i })).sort((a, b) => a.z - b.z || a.i - b.i).map((x) => x.id);
}

/** `t` with its floating figures drawn over one another as they are in `was`, where moving them in the text changed that (they are numbered then, as Bring Forward does). */
export function sameStack(was: Pick<DocText, 'runs' | 'objects'>, t: DocText): DocText {
  const order = stackOrder(was), now = stackOrder(t);
  return order.length !== now.length || order.every((id, i) => id === now[i]) ? t : withFloats(t, order.map((id, z) => [id, { z }]));
}

export type Restack = 'front' | 'back' | 'forward' | 'backward';

/** Bring to Front, Send to Back, Bring Forward or Send Backward: every floating figure numbered again from the back. */
export function restacked(t: DocText, id: number, how: Restack): DocText {
  const order = stackOrder(t);
  const at = order.indexOf(id);
  if (at < 0) return t;
  order.splice(at, 1);
  const to = how === 'front' ? order.length : how === 'back' ? 0 : how === 'forward' ? Math.min(order.length, at + 1) : Math.max(0, at - 1);
  order.splice(to, 0, id);
  return withFloats(t, order.map((x, z) => [x, { z }]));
}

/**
 * Bring Forward, Send Backward, Bring to Front or Send to Back for a group: its figures move as
 * one block (keeping the order they have), one place past the nearest figure outside the group.
 */
export function restackedGroup(t: DocText, ids: number[], how: Restack): DocText {
  const order = stackOrder(t);
  const members = order.filter((id) => ids.includes(id));
  if (!members.length) return t;
  const rest = order.filter((id) => !members.includes(id));
  if (how === 'front') pushAll(rest, members);
  else if (how === 'back') rest.unshift(...members);
  else if (how === 'forward') {
    const above = order[order.lastIndexOf(members[members.length - 1]) + 1];
    rest.splice(above === undefined ? rest.length : rest.indexOf(above) + 1, 0, ...members);
  } else {
    const below = order[order.indexOf(members[0]) - 1];
    rest.splice(below === undefined ? 0 : rest.indexOf(below), 0, ...members);
  }
  return withFloats(t, rest.map((x, z) => [x, { z }]));
}

/** The figures grouped with this one (itself included), in the order of the text. */
export function groupOf(t: Pick<DocText, 'runs' | 'objects'>, id: number): number[] {
  const g = floatOf(t.objects[id])?.group;
  if (g === undefined) return [id];
  return floatingIds(t).filter((x) => floatOf(t.objects[x])?.group === g);
}

/** Group floating figures (two or more): they move together. Grouping figures already in groups joins the groups. */
export function grouped(t: DocText, ids: number[]): DocText {
  const all = [...new Set(ids.flatMap((id) => groupOf(t, id)))].filter((id) => floatOf(t.objects[id]));
  if (all.length < 2) return t;
  const used = new Set(floatingIds(t).map((id) => floatOf(t.objects[id])?.group).filter((g): g is number => g !== undefined));
  let g = 1;
  while (used.has(g) && !all.some((id) => floatOf(t.objects[id])?.group === g)) g++;
  return withFloats(t, all.map((id) => [id, { group: g }]));
}

/** Why a figure can't float on the page, in words for a message; null when it can. */
export function staysInLine(t: DocText, id: number): string | null {
  const o = t.objects[id];
  if (o?.kind === 'picture' && o.embed) return 'Embedded objects stay in line with the text, as Word keeps them.';
  if (cellHolding(t, id)) return 'A structure or picture in a table cell stays in its line.';
  if (!objectOffsets(t.runs).has(id)) return 'A structure or picture in a header, footer, note or text box stays in its line.';
  return null;
}

/**
 * In Line with Text: a floating figure back in its line, with its group (a group's text boxes
 * always float; one left on its own is in no group).
 */
export function inLine(t: DocText, id: number): DocText {
  const ids = groupOf(t, id);
  const boxes = ids.filter((x) => t.objects[x]?.kind === 'textbox');
  const objects = { ...t.objects };
  for (const x of ids) if (!boxes.includes(x) && floatOf(objects[x])) objects[x] = withFloat(objects[x], undefined);
  return withFloats({ ...t, objects }, boxes.length === 1 ? [[boxes[0], { group: undefined }]] : []);
}

/** Ungroup the group a figure is in. */
export function ungrouped(t: DocText, id: number): DocText {
  return withFloats(t, groupOf(t, id).map((x) => [x, { group: undefined }]));
}

/** Changes to some figures' Float. */
export function withFloats(t: DocText, changes: [number, Partial<Float>][]): DocText {
  const objects = { ...t.objects };
  for (const [id, patch] of changes) {
    const o = objects[id];
    const fl = floatOf(o);
    if (!o || !fl) continue;
    const next: Float = { ...fl, ...patch };
    // (moved to a place of its own: no longer lined up in the margins)
    if (patch.x !== undefined && !('align' in patch)) delete next.align;
    for (const k of Object.keys(next) as (keyof Float)[]) if (next[k] === undefined) delete next[k];
    objects[id] = { ...o, float: next } as DocObject;
  }
  return { ...t, objects };
}

/** A figure's name in the Selection Pane: its own, or its kind and number. */
export function objectName(t: Pick<DocText, 'objects'>, id: number): string {
  const o = t.objects[id];
  const own = floatOf(o)?.name;
  if (own) return own;
  if (isInkObject(o)) return `Ink ${id}`;
  if (o?.kind === 'textbox') return `Text Box ${id}`;
  if (o?.kind === 'picture') return o.chart ? `Chart ${id}` : `Picture ${id}`;
  // an icon or shape from Insert, on its own (laptop bench: an icon was listed as "Drawing 1")
  const c = o?.kind === 'drawing' ? o.contents : undefined;
  if (c && !c.atoms.length && !c.bonds.length && !c.arrows.length && !c.captions.length && c.shapes.length === 1 && c.shapes[0].kind === 'geo') return `${c.shapes[0].geo?.startsWith('icon:') ? 'Icon' : 'Shape'} ${id}`;
  return `Drawing ${id}`;
}

/** Whether a point is on a figure turned `rot` degrees about the middle of its box, with `near` points of room round it (the empty corners of a turned one's box aren't it). */
export function inTurned(b: { x: number; y: number; w: number; h: number }, rot: number, p: { x: number; y: number }, near = 0): boolean {
  const a = (-rot * Math.PI) / 180, dx = p.x - b.x - b.w / 2, dy = p.y - b.y - b.h / 2;
  // (not turned: the box's own edges, with nothing rounded)
  if (!a) return p.x >= b.x - near && p.x <= b.x + b.w + near && p.y >= b.y - near && p.y <= b.y + b.h + near;
  return Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) <= b.w / 2 + near && Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) <= b.h / 2 + near;
}
