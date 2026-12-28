// Group numbers for things grouped together (Atom.grp and the like). A file keeps one for each group
// as a whole number from 1 up to GROUP_LIMIT, and a PowerPoint file drops one outside that when it is
// read again (io/pptx-read.ts), so every place that hands a group a new number takes it from here: the
// next number after the highest in use, and, once that would reach GROUP_LIMIT, the lowest free one.

import type { Doc } from './model';

/** Group numbers are 1 up to, not including, this. */
export const GROUP_LIMIT = 2 ** 30;

/**
 * A source of group numbers that are not in `used` and not given before: each the next above the
 * highest `used` while that is below GROUP_LIMIT, else the lowest free number from 1.
 */
export function groupNumberSource(used: Iterable<number>): () => number {
  const taken = new Set<number>();
  let top = 0;
  for (const n of used) { taken.add(n); if (Number.isInteger(n) && n > top && n < GROUP_LIMIT) top = n; }
  let low = 0;
  return () => {
    let n: number;
    if (top + 1 < GROUP_LIMIT) n = ++top;
    else { do low++; while (taken.has(low) && low < GROUP_LIMIT); n = low; }
    taken.add(n);
    return n;
  };
}

/** The group numbers in a drawing, except those of things `skip` names (`a` + id for an atom, `c` caption, `r` arrow, `s` shape). */
export function groupsInUse(doc: Doc, skip?: (key: string) => boolean): number[] {
  const out: number[] = [];
  const lists: [string, Map<number, { id: number; grp?: number; grpPath?: number[] }>][] = [['a', doc.atoms], ['c', doc.captions], ['r', doc.arrows], ['s', doc.shapes]];
  // (and the groups inside each group, numbered from the same row)
  for (const [k, m] of lists) for (const e of m.values()) if (e.grp !== undefined && !skip?.(k + e.id)) { out.push(e.grp); if (e.grpPath) for (const g of e.grpPath) out.push(g); }
  return out;
}

/** A group number no one in the drawing has yet. */
export function newGroupNumber(doc: Doc): number {
  return groupNumberSource(groupsInUse(doc))();
}

/** The most characters read of a name that a file gives to many things at once: a group's, on each of its members, or a figure's kept with our own data. */
export const MAX_KEPT_NAME = 1000;

/** Such a name, cut to MAX_KEPT_NAME characters (never through the middle of one such as an emoji). */
export const keptName = (name: string): string => (name.length > MAX_KEPT_NAME ? name.slice(0, MAX_KEPT_NAME).replace(/[\uD800-\uDBFF]$/, '').trimEnd() : name);
