// How one piece of an SI project (items.ts) that two people changed is put together: `before`
// is what the later one started from, `cur` what is there now, `after` what they made of it.
// Whatever only one of them changed is kept; what both changed, differently, stays as it is in
// `cur` and is given back as a conflict. The same change made twice is never one.

import { diff } from '../../document/compare';
import type { FlagNote, FlagThread } from '../flag-threads';

/** Entries both changed: where they are in the merged list (`kept`, from `at`), and what the other made of them. */
export interface Region<T> { at: number; base: T[]; kept: T[]; other: T[] }
export interface Merged<T> { out: T[]; regions: Region<T>[] }

/** A text's paragraphs, and back with join('\n') (a "\r" stays at its paragraph's end). */
export const splitText = (t: string): string[] => t.split('\n');

/**
 * How one version of a list became another, stretch by stretch: entries [b0, b1) of the first are
 * [x0, x1) of the second. One entry to one (the same, or changed), one to none (taken out), none
 * to some (added), or, where it can't be told which became which, several to several.
 */
interface Stretch { b0: number; b1: number; x0: number; x1: number }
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

function stretches(from: readonly string[], to: readonly string[], alike?: Alike): Stretch[] {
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

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const startsWith = (a: readonly string[], b: readonly string[]): boolean => b.length <= a.length && b.every((x, i) => x === a[i]);

/**
 * Three versions of a list merged entry by entry. `one` merges an entry both changed, when that
 * can be done (a table's row): the entry, and the other's version of it when parts still conflict.
 */
export function mergeList<T>(before: readonly T[], cur: readonly T[], after: readonly T[], keyOf: (x: T) => string = String, alike?: Alike, one?: (b: T, c: T, a: T) => { out: T; other?: T }): Merged<T> {
  const B = before.map(keyOf), C = cur.map(keyOf), A = after.map(keyOf);
  if (same(B, C) || same(C, A)) return { out: [...(same(B, C) ? after : cur)], regions: [] };
  if (same(B, A)) return { out: [...cur], regions: [] };
  const inC = stretches(B, C, alike), inA = stretches(B, A, alike);
  const out: T[] = [], regions: Region<T>[] = [];
  const conflict = (base: T[], kept: T[], other: T[]): void => { regions.push({ at: out.length, base, kept, other }); out.push(...kept); };
  let c = 0, a = 0;
  /** The entries added at a place. */
  const added = (list: Stretch[], k: number, at: number): [number, number] | null => (list[k] && list[k].b0 === at && list[k].b1 === at ? [list[k].x0, list[k].x1] : null);
  for (let at = 0; at <= B.length;) {
    const newC = added(inC, c, at), newA = added(inA, a, at);
    if (newC) c++;
    if (newA) a++;
    const cs = newC ? cur.slice(...newC) : [], as = newA ? after.slice(...newA) : [], cKeys = cs.map(keyOf), aKeys = as.map(keyOf);
    // (added in one place by both: both stay, the first first, unless one is the start of the other)
    if (startsWith(cKeys, aKeys)) out.push(...cs);
    else if (startsWith(aKeys, cKeys)) out.push(...as);
    else out.push(...cs, ...as);
    if (at === B.length) break;
    // the shortest stretch that ends at one place in both
    const c0 = c, a0 = a;
    let stop = 0;
    for (let endC = inC[c++].b1, endA = inA[a++].b1; !stop;) {
      if (endC === endA) stop = endC;
      else if (endC < endA) endC = inC[c++].b1;
      else endA = inA[a++].b1;
    }
    const [cx, cy, ax, ay] = [inC[c0].x0, inC[c - 1].x1, inA[a0].x0, inA[a - 1].x1];
    const b = B.slice(at, stop), cc = C.slice(cx, cy), aa = A.slice(ax, ay);
    if (same(b, aa) || same(cc, aa)) out.push(...cur.slice(cx, cy));
    else if (same(b, cc)) out.push(...after.slice(ax, ay));
    else {
      const got = b.length === 1 && cc.length === 1 && aa.length === 1 ? one?.(before[at], cur[cx], after[ax]) : undefined;
      if (got && got.other === undefined) out.push(got.out);
      else conflict(before.slice(at, stop), got ? [got.out] : cur.slice(cx, cy), got ? [got.other!] : after.slice(ax, ay));
    }
    at = stop;
  }
  return { out, regions };
}

/** One table row, cell by cell; `other`: the row with the later person's cells where both changed one. */
export function mergeRow(before: unknown[], cur: unknown[], after: unknown[]): { out: unknown[]; other?: unknown[] } {
  if (before.length === cur.length && cur.length === after.length) {
    // (a cell is the same one by its place)
    const [B, C, A] = [before, cur, after].map((l) => l.map((x) => JSON.stringify(x)));
    const out = cur.map((x, i) => (C[i] === B[i] ? after[i] : x)), clash = A.some((x, i) => x !== B[i] && C[i] !== B[i] && x !== C[i]);
    return clash ? { out, other: out.map((x, i) => (A[i] !== B[i] ? after[i] : x)) } : { out };
  }
  const m = mergeList(before, cur, after, (x) => JSON.stringify(x));
  if (!m.regions.length) return { out: m.out };
  const other = [...m.out];
  for (const r of [...m.regions].reverse()) other.splice(r.at, r.kept.length, ...r.other);
  return { out: m.out, other };
}
export const mergeRows = (before: unknown[], cur: unknown[], after: unknown[]): Merged<unknown> =>
  mergeList(before, cur, after, (x) => JSON.stringify(x), alikeRow, (b, c, a) => (Array.isArray(b) && Array.isArray(c) && Array.isArray(a) ? mergeRow(b, c, a) : { out: c, other: a }));

/** The IDs that were moved among the ones both lists have. */
export function movedIn(before: readonly string[], after: readonly string[]): Set<string> {
  const b = new Set(before), a = new Set(after);
  const from = before.filter((x) => a.has(x)), to = after.filter((x) => b.has(x));
  const moved = new Set<string>();
  let i = 0;
  for (const op of diff(from, to)) { if (op === 'del') moved.add(from[i]); if (op !== 'ins') i++; }
  return moved;
}

/**
 * Put `id` where it is in `like`: after the nearest one before it there that is in `list` too,
 * and after anything someone else added at the same place.
 */
export function placeLike(list: string[], id: string, like: readonly string[], added: ReadonlySet<string> = new Set()): void {
  const was = list.indexOf(id);
  if (was >= 0) list.splice(was, 1);
  let at = 0;
  for (let i = like.indexOf(id) - 1; i >= 0; i--) {
    const k = list.indexOf(like[i]);
    if (k >= 0) { at = k + 1; break; }
  }
  while (at < list.length && added.has(list[at])) at++;
  list.splice(at, 0, id);
}

/** The order of things with IDs. `moved`: the ones both moved, to different places (left where `cur` has them). */
export function mergeOrder(before: readonly string[], cur: readonly string[], after: readonly string[]): { out: string[]; moved: string[] } {
  const b = new Set(before), a = new Set(after), c = new Set(cur);
  const out = cur.filter((x) => a.has(x) || !b.has(x));
  const added = new Set(out.filter((x) => !b.has(x) && !a.has(x)));
  const mine = movedIn(before, after), theirs = movedIn(before, cur);
  const moved: string[] = [];
  for (const id of after) {
    if (b.has(id) ? !mine.has(id) || !c.has(id) : c.has(id)) continue;
    const next = [...out];
    placeLike(next, id, after, added);
    if (theirs.has(id) && !same(next, out)) { moved.push(id); continue; }
    out.splice(0, out.length, ...next);
  }
  return { out, moved };
}

type Node = Record<string, unknown> & { id: string };
interface Flat { nodes: Map<string, Node>; parent: Map<string, string>; kids: Map<string, string[]> }
function flat(tree: unknown): Flat {
  const f: Flat = { nodes: new Map(), parent: new Map(), kids: new Map() };
  const walk = (list: unknown, up: string): void => {
    for (const x of Array.isArray(list) ? list : []) {
      const node = typeof x === 'string' ? { id: x } : (x as Node | null);
      if (!node || typeof node !== 'object' || typeof node.id !== 'string' || f.nodes.has(node.id)) continue;
      const { children, ...own } = node;
      f.nodes.set(node.id, own as Node);
      f.parent.set(node.id, up);
      f.kids.set(up, [...(f.kids.get(up) ?? []), node.id]);
      walk(children, node.id);
    }
  };
  walk(tree, '');
  return f;
}

/** The sections and sub-sections (project.json's section_tree). `moved`: sections both moved, to different places. */
export function mergeTree(before: unknown, cur: unknown, after: unknown): { out: unknown[]; moved: string[] } {
  const b = flat(before), c = flat(cur), a = flat(after);
  const moved: string[] = [], parent = new Map(c.parent), nodes = new Map(c.nodes);
  const under = (id: string, up: string): boolean => { for (let k = up; k; k = parent.get(k) ?? '') if (k === id) return true; return false; };
  for (const id of b.nodes.keys()) if (!a.nodes.has(id)) { parent.delete(id); nodes.delete(id); }
  for (const [id, node] of a.nodes) {
    const to = a.parent.get(id)!, was = b.parent.get(id), now = parent.get(id);
    if (was === undefined ? now !== undefined : now === undefined || to === was) continue;
    if (to === now) continue;
    const place = to && !nodes.has(to) ? '' : to;
    if ((now !== undefined && now !== was) || under(id, place)) { moved.push(id); continue; }
    parent.set(id, place);
    if (!nodes.has(id)) nodes.set(id, node);
  }
  // (what is under a section one of them took out goes to the top)
  for (const [id, up] of parent) if (up && !nodes.has(up)) parent.set(id, '');
  const here = (f: Flat, up: string): string[] => (f.kids.get(up) ?? []).filter((id) => parent.get(id) === up);
  const build = (up: string): Node[] => {
    const m = mergeOrder(here(b, up), here(c, up), here(a, up));
    moved.push(...m.moved.filter((id) => !moved.includes(id)));
    const ids = [...m.out, ...[...parent].filter(([id, p]) => p === up && !m.out.includes(id)).map(([id]) => id)];
    return ids.map((id) => { const children = build(id); return { ...nodes.get(id)!, ...(children.length ? { children } : {}) }; });
  };
  return { out: build(''), moved };
}

const replyKey = (n: FlagNote): string => JSON.stringify([n.text, n.by, n.at]);
/**
 * A flag's replies: everyone's. A reply made while someone else resolved the thread opens it
 * again: `reopened` is then what the thread was resolved with (it holds the flag to put back).
 */
export function mergeThread(before: FlagThread, cur: FlagThread, after: FlagThread): { out: FlagThread; reopened: FlagThread['resolved'] | null } {
  const has = (t: FlagThread): Set<string> => new Set(t.replies.map(replyKey));
  const b = has(before), c = has(cur), a = has(after);
  const added = after.replies.filter((r) => !b.has(replyKey(r)) && !c.has(replyKey(r)));
  const replies = [...cur.replies.filter((r) => a.has(replyKey(r)) || !b.has(replyKey(r))), ...added];
  const news = (s: Set<string>): boolean => [...s].some((k) => !b.has(k));
  const { replies: _r, resolved: _d, ...rest } = cur;
  let resolved = cur.resolved, reopened: FlagThread['resolved'] | null = null;
  if (!before.resolved && cur.resolved && !after.resolved && news(a)) { reopened = cur.resolved; resolved = undefined; }
  else if (!before.resolved && !cur.resolved && after.resolved) { if (news(c)) reopened = after.resolved; else resolved = after.resolved; }
  else if (before.resolved && !after.resolved) resolved = undefined;
  return { out: { ...rest, replies, ...(resolved ? { resolved } : {}) }, reopened };
}

/** Put sections back where they were in `from` (with the ones under them that are gone too). */
export function putBackInTree(tree: unknown, from: unknown, ids: ReadonlySet<string>): unknown[] {
  const now = flat(tree), was = flat(from);
  for (const [id, node] of was.nodes) {
    if (!ids.has(id) || now.nodes.has(id)) continue;
    const up = was.parent.get(id)!, to = up && now.nodes.has(up) ? up : '';
    now.nodes.set(id, node);
    now.parent.set(id, to);
    const kids = now.kids.get(to) ?? [];
    placeLike(kids, id, was.kids.get(up) ?? []);
    now.kids.set(to, kids);
  }
  return grown(now);
}

/** A tree without some sections (what is under them, and not taken out too, goes to the top). */
export function takeOutOfTree(tree: unknown, ids: ReadonlySet<string>): unknown[] {
  const now = flat(tree);
  for (const id of ids) {
    if (!now.nodes.delete(id)) continue;
    const up = now.parent.get(id)!;
    now.kids.set(up, (now.kids.get(up) ?? []).filter((x) => x !== id));
    const left = (now.kids.get(id) ?? []).filter((x) => !ids.has(x));
    now.kids.set(id, []);
    for (const x of left) now.parent.set(x, '');
    now.kids.set('', [...(now.kids.get('') ?? []), ...left]);
  }
  return grown(now);
}

function grown(f: Flat, up = ''): Node[] {
  return (f.kids.get(up) ?? []).filter((id) => f.nodes.has(id)).map((id) => { const children = grown(f, id); return { ...f.nodes.get(id)!, ...(children.length ? { children } : {}) }; });
}

/** The IDs of every section in a tree. */
export const treeIds = (tree: unknown): string[] => [...flat(tree).nodes.keys()];

export interface Place { at: number; n: number }
/**
 * Where entries [at, at + n) of `from` are in `to`, after other changes. What was added just
 * before or after them is not part of them. `wide`: they were rewritten together with entries
 * beside them, and it can't be told which became which: all of those, before and after; the
 * place is then after them, with nothing in it.
 */
export function follow(from: readonly string[], to: readonly string[], at: number, n: number, alike?: Alike): Place & { wide?: { from: Place; to: Place } } {
  const stop = at + n;
  const all = stretches(from, to, alike);
  const inside = all.filter((x) => (x.b0 === x.b1 ? x.b0 > at && x.b0 < stop : n ? x.b0 < stop && x.b1 > at : x.b0 < at && x.b1 > at));
  if (!inside.length) return { at: all.find((x) => x.b1 > x.b0 && x.b0 >= at)?.x0 ?? to.length, n: 0 };
  const first = inside[0], last = inside[inside.length - 1];
  if (first.b0 >= at && last.b1 <= stop) return { at: first.x0, n: last.x1 - first.x0 };
  const b0 = Math.min(first.b0, at), b1 = Math.max(last.b1, stop);
  return { at: last.x1, n: 0, wide: { from: { at: b0, n: b1 - b0 }, to: { at: first.x0, n: last.x1 - first.x0 } } };
}
