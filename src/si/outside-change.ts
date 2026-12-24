// What another program changed in one of an SI project's files since it was read, put together with
// what was changed here, before the file is saved: each value changed on one side only is that
// side's, and one changed on both is a clash, so nothing is saved over it unasked (project.ts,
// writeJson).

import { cloneJson, isFloat, markFloat } from './pyjson';

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** A list of things told apart by their IDs (the references), by ID; null for any other list. */
function byId(v: unknown): Map<string, Record<string, unknown>> | null {
  if (!Array.isArray(v)) return null;
  const out = new Map<string, Record<string, unknown>>();
  for (const x of v) {
    if (!isObj(x) || typeof x.id !== 'string' || !x.id || out.has(x.id)) return null;
    out.set(x.id, x);
  }
  return out;
}
const join = (at: string, key: string): string => (at ? `${at} ▸ ${key}` : key);

/**
 * Where `mine` and `theirs`, both made from `base`, can't be put together: the name of the first
 * value changed in both (and not to the same), or null. `whole`: names at the top whose value is
 * never taken from the other side (the order of pages, which this program holds in memory another way).
 */
export function clashOf(base: unknown, mine: unknown, theirs: unknown, whole: ReadonlySet<string> = new Set(), at = ''): string | null {
  if (same(base, theirs) || same(mine, theirs)) return null;
  if (isObj(base) && isObj(mine) && isObj(theirs)) {
    for (const k of new Set([...Object.keys(base), ...Object.keys(theirs)])) {
      const b = own(base, k), t = own(theirs, k);
      if (whole.has(k) && !same(b, t) && !same(own(mine, k), t)) return join(at, k);
      const c = clashOf(b, own(mine, k), t, undefined, join(at, k));
      if (c !== null) return c;
    }
    return null;
  }
  const [b, m, t] = [byId(base), byId(mine), byId(theirs)];
  if (b && m && t) {
    for (const id of new Set([...b.keys(), ...t.keys()])) {
      const c = clashOf(b.get(id), m.get(id), t.get(id), undefined, join(at, id));
      if (c !== null) return c;
    }
    return null;
  }
  return same(base, mine) ? null : at || 'its contents';
}
const own = (o: Record<string, unknown>, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);

/** Put what `theirs` changed into `mine` (an object, or a list told by IDs), where clashOf found nothing. */
export function takeOutside(base: unknown, mine: unknown, theirs: unknown): void {
  if (isObj(base) && isObj(mine) && isObj(theirs)) {
    for (const k of new Set([...Object.keys(base), ...Object.keys(theirs)])) {
      const b = own(base, k), m = own(mine, k), t = own(theirs, k);
      if (same(b, t) || same(m, t)) continue;
      if (!same(b, m)) { takeOutside(b, m, t); continue; }
      if (t === undefined) delete mine[k];
      else {
        Object.defineProperty(mine, k, { value: cloneJson(t), enumerable: true, configurable: true, writable: true });
        // (written as the file has it: 5.0 stays 5.0)
        if (isFloat(theirs, k)) markFloat(mine, k);
      }
    }
    return;
  }
  const [b, t] = [byId(base), byId(theirs)];
  if (!b || !t || !Array.isArray(mine)) return;
  for (let i = mine.length - 1; i >= 0; i--) {
    const m = mine[i] as Record<string, unknown>, id = m.id as string, was = b.get(id), now = t.get(id);
    if (was && !now) mine.splice(i, 1);
    else if (was && now) takeOutside(was, m, now);
  }
  const has = new Set(mine.map((x) => (x as { id: string }).id));
  for (const [id, x] of t) if (!b.has(id) && !has.has(id)) mine.push(cloneJson(x));
}
