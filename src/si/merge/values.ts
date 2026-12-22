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

/** For each entry of `a`, where it is in `b` (-1: not there). */
function matches(a: readonly string[], b: readonly string[]): number[] {
  const out: number[] = [];
  let j = 0;
  for (const op of diff(a as string[], b as string[])) {
    if (op === 'eq') out.push(j++); else if (op === 'del') out.push(-1); else j++;
  }
  return out;
}

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);
const startsWith = (a: readonly string[], b: readonly string[]): boolean => b.length <= a.length && b.every((x, i) => x === a[i]);

/**
 * Three versions of a list merged entry by entry. `one` merges an entry both changed, when that
 * can be done (a table's row): the entry, and the other's version of it when parts still conflict.
 */
export function mergeList<T>(before: readonly T[], cur: readonly T[], after: readonly T[], keyOf: (x: T) => string = String, one?: (b: T, c: T, a: T) => { out: T; other?: T }): Merged<T> {
  const B = before.map(keyOf), C = cur.map(keyOf), A = after.map(keyOf);
  if (same(B, C) || same(C, A)) return { out: [...(same(B, C) ? after : cur)], regions: [] };
  if (same(B, A)) return { out: [...cur], regions: [] };
  const inC = matches(B, C), inA = matches(B, A);
  const out: T[] = [], regions: Region<T>[] = [];
  const conflict = (base: T[], kept: T[], other: T[]): void => { regions.push({ at: out.length, base, kept, other }); out.push(...kept); };
  const entry = (b: number, c: number, a: number): void => {
    if (C[c] === A[a] || A[a] === B[b]) out.push(cur[c]);
    else if (C[c] === B[b]) out.push(after[a]);
    else {
      const got = one?.(before[b], cur[c], after[a]);
      if (got && got.other === undefined) out.push(got.out);
      else conflict([before[b]], [got ? got.out : cur[c]], [got ? got.other! : after[a]]);
    }
  };
  // the entries between two that nobody changed
  const between = (b0: number, b1: number, c0: number, c1: number, a0: number, a1: number): void => {
    const b = B.slice(b0, b1), c = C.slice(c0, c1), a = A.slice(a0, a1);
    if (same(b, a) || same(c, a)) { out.push(...cur.slice(c0, c1)); return; }
    if (same(b, c)) { out.push(...after.slice(a0, a1)); return; }
    // (added in one place by both: both stay, the first first, unless one is the start of the other)
    if (!b.length) {
      if (startsWith(c, a)) out.push(...cur.slice(c0, c1));
      else if (startsWith(a, c)) out.push(...after.slice(a0, a1));
      else out.push(...cur.slice(c0, c1), ...after.slice(a0, a1));
      return;
    }
    // each entry of one side stands for the same entry of `before` (some of them changed, none added or taken out)
    const level = (m: number[], n: number, from: number): boolean => n === b.length && b.every((_, i) => m[b0 + i] < 0 || m[b0 + i] === from + i);
    const all = (m: number[]): boolean => b.every((_, i) => m[b0 + i] >= 0);
    const levelC = level(inC, c.length, c0), levelA = level(inA, a.length, a0);
    if (levelC && levelA) { b.forEach((_, i) => entry(b0 + i, c0 + i, a0 + i)); return; }
    // one only added entries, the other only changed some: both, each in its place
    if (levelC && all(inA)) { const at = new Map(b.map((_, i) => [inA[b0 + i], c0 + i])); for (let k = a0; k < a1; k++) out.push(at.has(k) ? cur[at.get(k)!] : after[k]); return; }
    if (levelA && all(inC)) { const at = new Map(b.map((_, i) => [inC[b0 + i], a0 + i])); for (let k = c0; k < c1; k++) out.push(at.has(k) ? after[at.get(k)!] : cur[k]); return; }
    conflict(before.slice(b0, b1), cur.slice(c0, c1), after.slice(a0, a1));
  };
  let b0 = 0, c0 = 0, a0 = 0;
  for (let i = 0; i <= B.length; i++) {
    const end = i === B.length;
    if (!end && (inC[i] < 0 || inA[i] < 0)) continue;
    const c1 = end ? C.length : inC[i], a1 = end ? A.length : inA[i];
    between(b0, i, c0, c1, a0, a1);
    if (!end) out.push(cur[c1]);
    b0 = i + 1; c0 = c1 + 1; a0 = a1 + 1;
  }
  return { out, regions };
}

/** One table row, cell by cell; `other`: the row with the later person's cells where both changed one. */
export function mergeRow(before: unknown[], cur: unknown[], after: unknown[]): { out: unknown[]; other?: unknown[] } {
  const m = mergeList(before, cur, after, (x) => JSON.stringify(x));
  if (!m.regions.length) return { out: m.out };
  const other = [...m.out];
  for (const r of [...m.regions].reverse()) other.splice(r.at, r.kept.length, ...r.other);
  return { out: m.out, other };
}
export const mergeRows = (before: unknown[], cur: unknown[], after: unknown[]): Merged<unknown> =>
  mergeList(before, cur, after, (x) => JSON.stringify(x), (b, c, a) => (Array.isArray(b) && Array.isArray(c) && Array.isArray(a) ? mergeRow(b, c, a) : { out: c, other: a }));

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

/**
 * Where entries [at, at + n) of `from` are in `to`, after other changes: what replaced them
 * counts as them, what was added just before or after them does not.
 */
export function follow(from: readonly string[], to: readonly string[], at: number, n: number): { at: number; n: number } {
  const stop = at + n;
  let i = 0, j = 0, start = -1, end = -1;
  const ops = diff(from as string[], to as string[]);
  for (let k = 0; k <= ops.length;) {
    // one stretch that changed (it may be empty), then the entries that didn't
    const i0 = i, j0 = j;
    while (k < ops.length && ops[k] !== 'eq') { if (ops[k] === 'del') i++; else j++; k++; }
    const place = (x: number, last: boolean): number => {
      if (i === i0) return last ? j0 : j; // (only added here)
      if (x === i0) return j0;
      if (x === i) return j;
      return i - i0 === j - j0 ? j0 + (x - i0) : last ? j : j0;
    };
    if (start < 0 && at >= i0 && at <= i) start = place(at, false);
    if (end < 0 && stop >= i0 && stop <= i) end = place(stop, true);
    if (k >= ops.length) break;
    while (k < ops.length && ops[k] === 'eq') {
      i++; j++; k++;
      if (start < 0 && at === i && ops[k] === 'eq') start = j;
      if (end < 0 && stop === i && ops[k] === 'eq') end = j;
    }
  }
  return { at: Math.max(0, start), n: Math.max(0, end - Math.max(0, start)) };
}
