// What another program changed in one of an SI project's files since it was read, put together with
// what was changed here, before the file is saved: each value changed on one side only is that
// side's, and one changed on both is a clash, so nothing is saved over it unasked (project.ts,
// writeJson).

import { pushAll } from '../io/min-max';
import { cloneJson, isFloat, markFloat } from './pyjson';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o: Record<string, unknown>, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);
// (null and a number that is none are one: what a file held is kept as JSON, which has only null)
const plain = (v: unknown): unknown => (typeof v === 'number' && !Number.isFinite(v) ? null : v);

/** Whether two values say the same, whatever order their names are written in. */
export function same(a: unknown, b: unknown): boolean {
  if (plain(a) === plain(b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  const k = Object.keys(a);
  return k.length === Object.keys(b).length && k.every((x) => Object.hasOwn(b, x) && same(a[x], b[x]));
}

/** A list of things told apart by their IDs (the references, a scheme's steps), by ID; null for any other list. */
function byId(v: unknown): Map<string, Record<string, unknown>> | null {
  if (!Array.isArray(v)) return null;
  const out = new Map<string, Record<string, unknown>>();
  for (const x of v) {
    if (!isObj(x) || typeof x.id !== 'string' || !x.id || out.has(x.id)) return null;
    out.set(x.id, x);
  }
  return out;
}

/**
 * The order of a list of IDs changed on both sides: what one side added or took off is so, and what
 * was moved on one side only is there; null when both moved the same ones to different places.
 */
export function orderOf(base: readonly string[], mine: readonly string[], theirs: readonly string[]): string[] | null {
  const [b, m, t] = [new Set(base), new Set(mine), new Set(theirs)];
  const inAll = (l: Iterable<string>): string => JSON.stringify([...l].filter((x) => b.has(x) && m.has(x) && t.has(x)));
  const [was, here, there] = [inAll(b), inAll(m), inAll(t)];
  if (here !== was && there !== was && here !== there) return null;
  const [lead, other] = there !== was ? [t, m] : [m, t];
  const out = [...lead].filter((x) => other.has(x) || !b.has(x));
  const has = new Set(out);
  let before: string | null = null;
  for (const x of other) {
    // (new on that side: after the one it follows there)
    if (!lead.has(x) && !b.has(x)) { out.splice(before === null ? 0 : out.indexOf(before) + 1, 0, x); has.add(x); }
    if (has.has(x)) before = x;
  }
  return out;
}

/** Whether two rows are plainly one, changed: they share a text. */
const kin = (a: unknown, b: unknown): boolean => isObj(a) && isObj(b) && Object.entries(a).some(([k, v]) => typeof v === 'string' && !!v && own(b, k) === v);

/**
 * A list of rows without IDs (a paper's authors) that both sides changed: joined where each row is known, with what each
 * side typed in its rows. One side may have moved, added or taken off rows meanwhile, not both. Null when a row was changed
 * on both sides, or can't be told from another. (`base` can be older than what both sides already agree on.)
 */
export function joinRows(base: unknown, mine: unknown, theirs: unknown): unknown[] | null {
  if (!Array.isArray(base) || !Array.isArray(mine) || !Array.isArray(theirs)) return null;
  const has = (l: readonly unknown[], x: unknown): boolean => l.some((y) => same(x, y));
  // (as many rows on both sides, in one order: each that differs is as it was on one of them)
  if (mine.length === theirs.length) {
    const at = mine.flatMap((x, i) => (same(x, theirs[i]) ? [] : [i])), [ms, ts] = [at.map((i): unknown => mine[i]), at.map((i): unknown => theirs[i])];
    const known = at.every((i) => {
      const [m, t] = [mine[i], theirs[i]] as [unknown, unknown], [mWas, tWas] = [has(base, m), has(base, t)];
      return mWas !== tWas && !has(ts, m) && !has(ms, t) && (same(base[i], mWas ? m : t) || kin(m, t));
    });
    if (known) return mine.map((x: unknown, i) => (at.includes(i) && has(base, x) ? theirs[i] : x));
  }
  const put = (typed: readonly unknown[], other: readonly unknown[]): unknown[] | null => {
    if (typed.length !== base.length) return null;
    const at = base.flatMap((x, i) => (same(x, typed[i]) ? [] : [i])), [was, now] = [at.map((i): unknown => base[i]), at.map((i) => typed[i])];
    if (now.some((x) => has(was, x))) return null;
    const out = [...other];
    for (const i of at) {
      const there = other.flatMap((x, k) => (same(x, base[i]) ? [k] : []));
      if (!there.length && has(other, typed[i])) continue;
      const k = other.length === base.length && there.includes(i) ? i : there.length === 1 && base.filter((x) => same(x, base[i])).length === 1 ? there[0] : -1;
      if (k < 0) return null;
      out[k] = typed[i];
    }
    return out;
  };
  return put(mine, theirs) ?? put(theirs, mine);
}

export interface OutsideRules {
  /** Names at the top that are lists of rows without IDs: joined row by row (joinRows). */
  rows?: ReadonlySet<string>;
  /** Names at the top that are lists of page IDs in their order. */
  orders?: ReadonlySet<string>;
  /** Names at the top that stay this side's. */
  mine?: ReadonlySet<string>;
  /** Whether the person has been told that this value was changed there too (to `theirs`), and changed it here again. */
  told?: (name: string, theirs: unknown) => boolean;
}

/**
 * Put what `theirs` changed since `base` into `mine` (in place). `clashes`: the names of the values
 * changed on both sides ('' for the whole), left as they are here; `took`: whether anything in `mine` is now theirs.
 */
export function takeOutside(base: unknown, mine: unknown, theirs: unknown, rules: OutsideRules = {}): { clashes: { name: string; theirs: unknown }[]; took: boolean } {
  const clashes: { name: string; theirs: unknown }[] = [];
  let took = false;
  const clash = (at: string, m: unknown, t: unknown): unknown => {
    if (!rules.told?.(at, t)) clashes.push({ name: at, theirs: t });
    return m;
  };
  const merge = (b: unknown, m: unknown, t: unknown, at: string, top = false): unknown => {
    if (same(b, t) || same(m, t)) return m;
    if (!top && same(b, m)) { took = true; return cloneJson(t); }
    if (isObj(m) && isObj(t) && (isObj(b) || b === undefined)) {
      const was = isObj(b) ? b : {};
      for (const k of new Set([...Object.keys(was), ...Object.keys(t)])) {
        if (top && rules.mine?.has(k)) continue;
        const name = at ? `${at} ▸ ${k}` : k, had = own(m, k), there = own(t, k);
        let got: unknown;
        if (top && rules.orders?.has(k)) {
          const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
          const order = orderOf(ids(own(was, k)), ids(had), ids(there));
          got = order === null ? clash(name, had, there) : same(order, had) ? had : ((took = true), order);
        } else got = merge(own(was, k), had, there, name);
        if (got === had) continue;
        if (got === undefined) { delete m[k]; continue; }
        Object.defineProperty(m, k, { value: got, enumerable: true, configurable: true, writable: true });
        // (written as the file has it: 5.0 stays 5.0)
        if (isFloat(t, k)) markFloat(m, k);
      }
      return m;
    }
    const [bs, ms, ts] = [byId(b), byId(m), byId(t)];
    if (bs && ms && ts) {
      const got = new Map<string, unknown>();
      for (const id of new Set([...ms.keys(), ...ts.keys(), ...bs.keys()])) {
        const x = merge(bs.get(id), ms.get(id), ts.get(id), at ? `${at} ▸ ${id}` : id);
        if (x !== undefined) got.set(id, x);
      }
      let order = orderOf([...bs.keys()], [...ms.keys()], [...ts.keys()]);
      if (order === null) { clash(at ? `${at} ▸ order` : 'order', m, [...ts.keys()]); order = [...ms.keys()]; }
      const list = m as unknown[], all = [...new Set([...order, ...got.keys()])].filter((id) => got.has(id)).map((id) => got.get(id));
      if (list.length !== all.length || list.some((x, i) => x !== all[i])) { took = true; list.length = 0; pushAll(list, all); }
      return m;
    }
    // (a whole list or value that can't be changed where it is)
    const joined = rules.rows?.has(at) ? joinRows(b, m, t) : null;
    if (joined) { if (!same(joined, m)) took = true; return cloneJson(joined); }
    if (top && same(b, m) && Array.isArray(m) && Array.isArray(t)) { took = true; replaceContents(m, t); return m; }
    return clash(at, m, t);
  };
  merge(base, mine, theirs, '', true);
  return { clashes, took };
}

/** Make an object or a list hold what `now` holds, staying the same one. */
export function replaceContents(held: object, now: unknown): void {
  const next = cloneJson(now) as object;
  if (Array.isArray(held)) { held.length = 0; if (Array.isArray(next)) pushAll(held, next); return; }
  for (const k of Object.keys(held)) delete (held as Record<string, unknown>)[k];
  for (const [k, v] of Object.entries(next)) {
    Object.defineProperty(held, k, { value: v, enumerable: true, configurable: true, writable: true });
    if (isFloat(next, k)) markFloat(held, k);
  }
}

interface TreeNode { id: string; children?: TreeNode[] }
/**
 * A tree of sections changed on both sides: a section moved on one side only is where that side has
 * it, and one moved on both is where `mine` has it. A section is never lost.
 */
export function mergeTrees(base: unknown, mine: unknown, theirs: unknown): TreeNode[] {
  const read = (v: unknown): { parent: Map<string, string>; kids: Map<string, string[]> } => {
    const parent = new Map<string, string>(), kids = new Map<string, string[]>();
    const walk = (l: unknown, under: string): void => {
      for (const n of Array.isArray(l) ? l : []) {
        const id = typeof n === 'string' ? n : isObj(n) && typeof n.id === 'string' ? n.id : '';
        if (!id || parent.has(id)) continue;
        parent.set(id, under);
        kids.set(under, [...(kids.get(under) ?? []), id]);
        if (isObj(n)) walk(n.children, id);
      }
    };
    walk(v, '');
    return { parent, kids };
  };
  const b = read(base), m = read(mine), t = read(theirs), at = new Map<string, string>();
  for (const id of new Set([...m.parent.keys(), ...t.parent.keys()])) {
    const was = b.parent.get(id), here = m.parent.get(id), there = t.parent.get(id);
    // (taken off on one side: gone, unless the other moved it)
    if (here === undefined ? was !== undefined && there === was : there === undefined && was !== undefined && here === was) continue;
    at.set(id, here === undefined || (here === was && there !== undefined) ? there! : here);
  }
  const done = new Set<string>();
  const build = (under: string): TreeNode[] => {
    const lists = [b, m, t].map((x) => x.kids.get(under) ?? []) as [string[], string[], string[]];
    const order = [...(orderOf(...lists) ?? lists[1]), ...lists[1], ...lists[2], ...at.keys()];
    const out: TreeNode[] = [];
    for (const id of order) {
      if (done.has(id) || at.get(id) !== under) continue;
      done.add(id);
      const children = build(id);
      out.push({ id, ...(children.length ? { children } : {}) });
    }
    return out;
  };
  const top = build('');
  // (each put under the other, or under one that is gone: at the end)
  for (const id of at.keys()) if (!done.has(id)) { done.add(id); const children = build(id); top.push({ id, ...(children.length ? { children } : {}) }); }
  return top;
}
