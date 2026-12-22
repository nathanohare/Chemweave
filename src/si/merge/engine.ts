// The changes several people made to one SI project, put together in one order.
//
// The project's history is a list of entries (one save of one person: what each changed piece
// was, and what they made of it). Applying them one after another gives the project as it is
// now and the conflicts that wait for a decision, the same on every computer that has the same
// list, so nothing but the list has to be shared or kept.
//
// - A piece only one person changed is taken as it is; pieces both changed are merged part by
//   part (values.ts). What can't be is a conflict: the version that was there first stays, and
//   the other one waits beside it.
// - The person whose version waits still sees their own (viewOf) while they work, and typing on
//   in it changes the waiting version, not the shared one.
// - Something one person deleted and another changed is kept until someone decides, whichever
//   of the two came first.
// - A decision (accept or reject, with a note) is an entry too. Two people deciding differently
//   without having seen each other's decision makes it a conflict again.

import { normaliseDoi } from '../../document/references';
import { TRASH_DIR } from '../project';
import { parseAnchor, type FlagThread } from '../flag-threads';
import { atKey, fileKeyOf, fileNameOf, folderOf, jsonKey, jsonText, jsonValue, ownerOf, pathOf, type BlobValue, type Item, type Items, type Kind } from './items';
import { follow, mergeList, mergeOrder, mergeRow, mergeRows, mergeThread, mergeTree, placeLike, putBackInTree, splitText, takeOutOfTree, treeIds, type Region } from './values';

/** One piece before and after (null: not there). */
export interface Change { key: string; kind: Kind; before: string | null; after: string | null }
export interface Decision {
  conflict: string;
  choice: 'accept' | 'reject';
  note?: string;
  /** The piece, and the version of it (or of its parts) that was chosen: two copies put together can have the two versions the other way round. */
  key?: string;
  picked?: string | null;
}
export interface Entry {
  /** `<who>.<their count>` */
  id: string;
  /** One more than the highest it had seen: later than everything it was made after. */
  n: number;
  /** Which copy of the program made it (random, one for each person's working copy). */
  who: string;
  /** The person's name, and when. */
  by: string;
  at: string;
  /** How many entries of everyone else it was made after. */
  saw: Record<string, number>;
  changes: Change[];
  decisions?: Decision[];
  /** The version (how many entries) the project was put back to. */
  restored?: number;
}

export interface Conflict {
  /** The same on every computer. */
  id: string;
  /**
   * value: the whole piece. part: some paragraphs or rows of it. order: things both moved.
   * deleted: one deleted what the other changed. check: a structure and data of the same
   * compound were changed apart; both are kept, to be checked against each other.
   */
  kind: 'value' | 'part' | 'order' | 'deleted' | 'check';
  key: string;
  /** Whose version waits (`other`), and the entry it came with. */
  who: string;
  by: string;
  entry: string;
  /**
   * What both started from, and the waiting version (as the piece's value, or a JSON list of
   * its parts). order: the shared order and theirs, when they last changed it.
   */
  base: string | null;
  other: string | null;
  /** part: where the parts are in the piece now, and what was kept when the conflict was made. */
  place?: { at: number; n: number };
  kept?: string;
  /** order: what was moved. deleted: the IDs that were deleted. */
  ids?: string[];
  /** deleted: everything the deletion did. */
  changes?: Change[];
  state: 'open' | 'accepted' | 'rejected';
  decisions: { choice: 'accept' | 'reject'; by: string; at: string; who: string; entry: string; note?: string }[];
  /** What accepting it did, to go back on it. */
  did?: Change[];
}

/** Things deleted together: what one entry in the Trash holds, or what was taken away for good. `undone`: it is not deleted by this (any more). `emptied`: it was in the Trash already. `conflict`: the one that was accepted to delete it. */
interface Unit { entry: Entry; ids: Set<string>; owners: Set<string>; files: Set<string>; changes: Change[]; lists: Change[]; undone: boolean; emptied: boolean; conflict?: string }

export interface State {
  items: Items;
  entries: Entry[];
  conflicts: Conflict[];
  /** What each piece that was ever changed was at the start (null: not there). */
  origin: Map<string, Item | null>;
  /** References added twice: the ID that went → the one that stays. */
  aliases: Map<string, string>;
  units: Unit[];
}

export const newState = (items: Items): State => ({ items: new Map(items), entries: [], conflicts: [], origin: new Map(), aliases: new Map(), units: [] });
const copy = (s: State): State => ({ ...s, items: new Map(s.items), conflicts: s.conflicts.map((c) => ({ ...c, decisions: [...c.decisions] })), origin: new Map(s.origin), units: s.units.map((u) => ({ ...u })), aliases: new Map(s.aliases), entries: [...s.entries] });

const seqOf = (e: Entry): number => Number(e.id.slice(e.id.lastIndexOf('.') + 1));
/** Whether `e` was made by someone who had `was` already. */
export const hasSeen = (e: Entry, was: Entry): boolean => e.who === was.who || (e.saw[was.who] ?? 0) >= seqOf(was);

/** What changed from one state of the pieces to another. */
export function changesBetween(before: Items, after: Items): Change[] {
  const out: Change[] = [];
  for (const [key, it] of before) {
    const now = after.get(key);
    if (!now) out.push({ key, kind: it.kind, before: it.value, after: null });
    else if (now.value !== it.value) out.push({ key, kind: now.kind, before: it.value, after: now.value });
  }
  for (const [key, it] of after) if (!before.has(key)) out.push({ key, kind: it.kind, before: null, after: it.value });
  return out.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

const get = (s: State, key: string): string | null => s.items.get(key)?.value ?? null;

const parts = (kind: Kind, v: string): unknown[] => (kind === 'text' ? splitText(v) : (jsonValue(v).v as unknown[]));
const partKeys = (kind: Kind, v: string): string[] => (kind === 'text' ? splitText(v) : parts(kind, v).map((x) => JSON.stringify(x)));
/** A piece's text from its parts, written as `like` is. */
function joined(kind: Kind, list: unknown[], like: string): string {
  if (kind === 'text') return (list as string[]).join('\n');
  const { holder, key } = jsonValue(like);
  return jsonText(holder, key, list);
}
const listOf = (v: string | null): string[] => (v === null ? [] : (JSON.parse(v) as string[]));
const threadFrom = (v: string | null): FlagThread => {
  const t = v === null ? null : (jsonValue(v).v as FlagThread | null);
  return { ...(t && typeof t === 'object' ? t : {}), replies: Array.isArray(t?.replies) ? t.replies : [] };
};

interface Outcome {
  value: string | null;
  /** Both changed it whole. */
  whole?: boolean;
  regions?: Region<unknown>[];
  moved?: string[];
  reopened?: FlagThread['resolved'] | null;
}

/** The folder a place is in: "s-1:compounds/c-1_name" → "s-1:compounds". */
const dirOf = (at: string): string => at.slice(0, Math.max(at.lastIndexOf('/'), at.indexOf(':') + 1));

/** One piece merged: `before` → `after`, onto what it is now. */
function merge(key: string, kind: Kind, before: string | null, cur: string | null, after: string | null): Outcome {
  if (after === cur || after === before) return { value: cur };
  if (cur === before) return { value: after };
  if (kind === 'order') {
    const m = mergeOrder(listOf(before), listOf(cur), listOf(after));
    return { value: JSON.stringify(m.out), moved: key.endsWith('@order') ? [] : m.moved };
  }
  if (kind === 'thread') {
    const m = mergeThread(threadFrom(before), threadFrom(cur), threadFrom(after));
    const gone = !m.out.replies.length && !m.out.resolved;
    return { value: gone ? null : jsonText({}, pathOf(key)[1] ?? '', m.out), reopened: m.reopened };
  }
  if (kind === 'quiet') {
    const c = cur === null ? null : jsonValue(cur).v, a = after === null ? null : jsonValue(after).v;
    return { value: typeof c === 'number' && typeof a === 'number' ? (a > c ? after : cur) : (after ?? cur) };
  }
  if (kind === 'obj') return { value: cur ?? after };
  if (cur === null || after === null) return { value: cur, whole: true };
  if (kind === 'at') {
    // (renamed by one and moved by the other: moved, under the name it was moved with)
    if (before !== null && dirOf(cur) === dirOf(before)) return { value: dirOf(after) === dirOf(before) ? cur : after };
    return { value: cur, whole: before === null || (dirOf(after) !== dirOf(before) && dirOf(after) !== dirOf(cur)) };
  }
  if (kind === 'tree') {
    const m = mergeTree(before === null ? [] : jsonValue(before).v, jsonValue(cur).v, jsonValue(after).v);
    return { value: joined('tree', m.out, cur), moved: m.moved };
  }
  if (kind === 'text') {
    const m = mergeList(splitText(before ?? ''), splitText(cur), splitText(after));
    return { value: m.out.join('\n'), regions: m.regions };
  }
  if (kind === 'lines' || kind === 'rows') {
    const [b, c, a] = [before === null ? [] : parts(kind, before), parts(kind, cur), parts(kind, after)];
    const m = kind === 'rows' ? mergeRows(b, c, a) : mergeList(b, c, a, (x) => JSON.stringify(x));
    return { value: joined(kind, m.out, cur), regions: m.regions };
  }
  return { value: cur, whole: true };
}

/** Set a piece (null: take it away), keep what it was at the start, and move the places of its conflicts along. */
function put(s: State, key: string, kind: Kind, value: string | null, did?: Change[]): void {
  const was = s.items.get(key);
  if ((was?.value ?? null) === value) return;
  if (!s.origin.has(key)) s.origin.set(key, was ?? null);
  did?.push({ key, kind: was?.kind ?? kind, before: was?.value ?? null, after: value });
  for (const c of s.conflicts) {
    if (c.key !== key || !c.place || !was || value === null) continue;
    c.place = follow(partKeys(was.kind, was.value), partKeys(kind, value), c.place.at, c.place.n);
  }
  if (value === null) s.items.delete(key); else s.items.set(key, { kind, value });
}

const inTrash = (at: string): boolean => at.startsWith(`:${TRASH_DIR}/`);
const ancestors = (items: Items, id: string): string[] => {
  const out: string[] = [];
  for (let k = id; k && !out.includes(k);) { out.push(k); const at = items.get(atKey(k))?.value; k = at === undefined ? '' : at.slice(0, at.indexOf(':')); }
  return out;
};
const isDeleted = (items: Items, id: string): boolean => { const f = folderOf(items, id); return f === null || f.startsWith(TRASH_DIR + '/'); };

/** What a deletion's changes deleted: folders (by ID), files and entries of lists, and what lists and trees call them. */
function namesOf(changes: readonly Change[]): Pick<Unit, 'owners' | 'files' | 'ids'> {
  const owners = new Set(changes.filter((c) => c.kind === 'at').map((c) => ownerOf(c.key)));
  const files = new Set(changes.filter((c) => c.after === null && fileKeyOf(c.key)).map((c) => (c.key.includes('#/') ? c.key : fileKeyOf(c.key))));
  const ids = new Set([...owners, ...changes.filter((c) => c.after === null).flatMap((c) => [pathOf(c.key).at(-1) ?? '', fileNameOf(c.key).replace(/\.[^.]*$/, '')])].filter(Boolean));
  return { owners, files, ids };
}

/** What an entry deleted, as units that are deleted or kept whole. */
function unitsOf(e: Entry): Unit[] {
  const byTrash = new Map<string, Change[]>();
  const trashOf = (path: string): string | null => { const [dir, entry, ...rest] = path.split('/'); return dir === `:${TRASH_DIR}` && entry && rest.length ? entry : null; };
  const add = (t: string, c: Change): void => { byTrash.set(t, [...(byTrash.get(t) ?? []), c]); };
  const gone = e.changes.filter((c) => c.after === null);
  const used = new Set<Change>();
  for (const c of e.changes) {
    const t = c.kind === 'at' ? (c.after !== null && (c.before === null || !inTrash(c.before)) ? trashOf(c.after) : null) : c.before === null ? trashOf(c.key) : null;
    if (t) { add(t, c); used.add(c); }
  }
  const units: Unit[] = [];
  // (the place of the outermost folder that went with this one)
  const lostAt = new Map(gone.filter((c) => c.kind === 'at').map((c) => [ownerOf(c.key), c]));
  const root = (c: Change): string => { let at = c; for (let n = lostAt.size; n > 0; n--) { const up = lostAt.get(at.before!.slice(0, at.before!.indexOf(':'))); if (!up) break; at = up; } return at.before!; };
  const make = (changes: Change[]): void => {
    const { owners, files, ids } = namesOf(changes);
    if (owners.size || files.size) units.push({ entry: e, ids, owners, files, changes, lists: e.changes, undone: false, emptied: changes.every((c) => c.kind !== 'at' || (c.after === null && root(c).startsWith(`:${TRASH_DIR}/`))) && (owners.size > 0 || [...files].every((f) => f.startsWith(`:${TRASH_DIR}/`))) });
  };
  for (const changes of byTrash.values()) {
    const names = new Set(changes.filter((c) => c.kind !== 'at').map((c) => fileNameOf(c.key)));
    names.delete('entry.json');
    const stems = new Set([...names].map((x) => x.replace(/\.[^.]*$/, '')));
    for (const c of gone) {
      if (used.has(c) || c.key.startsWith(`:${TRASH_DIR}/`)) continue;
      const files = c.kind === 'blob' ? (JSON.parse(c.before!) as BlobValue).map((x) => x[0]) : [fileNameOf(c.key)];
      const last = pathOf(c.key).at(-1);
      // (the file itself, and the entry of a list that is about it: a figure's, a general procedure's, a spectrum's)
      if (files.some((x) => names.has(x)) || (last !== undefined && (stems.has(last) || names.has(last) || [...names].some((x) => c.before!.includes(`${x}"`))))) { changes.push(c); used.add(c); }
    }
    make(changes);
  }
  // taken away for good (Empty Trash, or by hand): each folder, and each file, whole
  const whole = new Map<string, Change[]>();
  const files = new Set(gone.filter((c) => /#@(obj|order)$/.test(c.key)).map((c) => fileKeyOf(c.key)));
  for (const c of gone) {
    if (used.has(c)) continue;
    const id = ownerOf(c.key), f = fileKeyOf(c.key);
    const g = lostAt.has(id) ? root(lostAt.get(id)!) : files.has(f) ? f : null;
    if (g) whole.set(g, [...(whole.get(g) ?? []), c]);
  }
  for (const changes of whole.values()) make(changes);
  return units;
}

/** Whether a piece is part of what a unit deleted (or in a folder that is). */
const covers = (s: State, u: Unit, key: string): boolean =>
  (!!ownerOf(key) && ancestors(s.items, ownerOf(key)).some((id) => u.owners.has(id))) || u.files.has(key) || u.files.has(fileKeyOf(key)) || (u.owners.has(ownerOf(key)));

/** The lists (row orders, the section tree) a deletion took its things out of: which, and where they were. */
function takenFrom(u: Unit): { change: Change; ids: Set<string> }[] {
  const out: { change: Change; ids: Set<string> }[] = [];
  for (const change of u.lists) {
    if ((change.kind !== 'order' && change.kind !== 'tree') || change.before === null || u.changes.includes(change)) continue;
    const was = change.kind === 'order' ? listOf(change.before) : treeIds(jsonValue(change.before).v);
    const now = new Set(change.after === null ? [] : change.kind === 'order' ? listOf(change.after) : treeIds(jsonValue(change.after).v));
    const ids = new Set(was.filter((id) => u.ids.has(id) && !now.has(id)));
    if (ids.size) out.push({ change, ids });
  }
  return out;
}

/** A list's value with some things put back where they were. */
function putBack(change: Change, now: string | null, ids: ReadonlySet<string>): string {
  if (change.kind === 'tree') return joined('tree', putBackInTree(now === null ? [] : jsonValue(now).v, jsonValue(change.before!).v, ids), change.before!);
  const list = listOf(now), was = listOf(change.before);
  for (const id of was) if (ids.has(id) && !list.includes(id)) placeLike(list, id, was);
  return JSON.stringify(list);
}

const deletedConflict = (u: Unit): Conflict => ({
  id: `${u.entry.id}|${[...u.owners, ...u.files].sort()[0]}|deleted`, kind: 'deleted', key: [...u.owners].map(atKey)[0] ?? [...u.files][0],
  who: u.entry.who, by: u.entry.by, entry: u.entry.id, base: null, other: null, ids: [...u.ids].sort(), changes: [...u.changes, ...takenFrom(u).map((t) => t.change)].map((c) => ({ ...c })), state: 'open', decisions: [],
});

/** Bring back what a unit deleted, because someone who had not seen that changed it. */
function revive(s: State, u: Unit): void {
  u.undone = true;
  for (const c of u.changes) if (get(s, c.key) === c.after) put(s, c.key, c.kind, c.before);
  for (const { change, ids } of takenFrom(u)) put(s, change.key, change.kind, putBack(change, get(s, change.key), ids));
  settle(s, [...u.changes, ...takenFrom(u).map((t) => t.change)].map((c) => c.key));
  const c = u.conflict ? s.conflicts.find((x) => x.id === u.conflict) : undefined;
  if (c) { c.state = 'open'; c.did = undefined; return; }
  // (still in the Trash: nothing to decide)
  if (!u.emptied) s.conflicts.push(deletedConflict(u));
}

const LISTS = /#\/(compound_order|children)$/;
/**
 * Each compound and scheme page is in the lists of the section its folder is in, and in no
 * other, as the program reads a project: after folders were moved, deleted or brought back.
 */
function fixLists(s: State, did?: Change[]): void {
  const lists: [key: string, section: string][] = [], ats: [id: string, section: string][] = [];
  for (const [key, it] of s.items) {
    if (it.kind === 'at' && !key.startsWith('s-')) ats.push([ownerOf(key), it.value.slice(0, it.value.indexOf(':'))]);
    else if (it.kind === 'order' && LISTS.test(key)) { const o = ownerOf(key); lists.push([key, o.startsWith('k-') ? (get(s, atKey(o)) ?? '').split(':')[0] : o]); }
  }
  const sectionOf = new Map(ats), listed = new Set<string>();
  for (const [key, section] of lists) {
    const list = listOf(get(s, key)), left = list.filter((id) => sectionOf.get(id) === section);
    for (const id of left) listed.add(id);
    if (left.length < list.length) put(s, key, 'order', JSON.stringify(left), did);
  }
  for (const [id, section] of ats.sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const key = section ? jsonKey(section, 'section.json', 'compound_order') : '';
    if (key && !listed.has(id) && s.items.has(key)) put(s, key, 'order', JSON.stringify([...listOf(get(s, key)), id]), did);
  }
}
/** No folder without files, and no files of a folder that is gone (two people deleted it, one of them for good). */
function sweep(s: State, changes: readonly Change[]): void {
  if (!changes.some((c) => c.kind === 'at')) return;
  const owners = new Set(changes.map((c) => ownerOf(c.key)).filter(Boolean)), used = new Set<string>();
  for (const [key, it] of [...s.items]) {
    if (it.kind === 'at') used.add(it.value.slice(0, it.value.indexOf(':')));
    else { const o = ownerOf(key); if (o && owners.has(o) && !s.items.has(atKey(o))) put(s, key, it.kind, null); else used.add(o); }
  }
  for (const id of owners) if (!used.has(id)) put(s, atKey(id), 'at', null);
}
const movesThings = (changes: readonly Change[]): boolean => changes.some((c) => c.kind === 'at' || LISTS.test(c.key));

/** A list whose entries have IDs, after one of them or its order changed: its order names exactly the entries there are. */
function settle(s: State, touched: Iterable<string>, did?: Change[]): void {
  const lists = new Set<string>();
  for (const key of touched) {
    if (key.endsWith('@order')) lists.add(key.slice(0, -6));
    else if (key.includes('#/')) lists.add(key.slice(0, key.lastIndexOf('/')));
    if (key.includes('#') && !key.includes('@')) lists.add(key);
  }
  for (const list of lists) {
    if (s.items.has(`${list}@obj`)) continue;
    const order = get(s, `${list}@order`);
    const there = [...s.items.keys()].filter((k) => k.startsWith(list + '/') && !k.slice(list.length + 1).includes('/') && !k.includes('@', list.length));
    if (order === null && (!there.length || !s.items.has(list))) continue;
    const byId = new Map(there.map((k) => [pathOf(k).at(-1)!, k]));
    const now = listOf(order).filter((id) => byId.has(id));
    const ids = [...now, ...[...byId.keys()].filter((id) => !now.includes(id)).sort()];
    if (ids.length) {
      put(s, `${list}@order`, 'order', JSON.stringify(ids), did);
      put(s, list, 'json', null, did);
    } else if (order !== null) {
      put(s, `${list}@order`, 'order', null, did);
      const file = fileKeyOf(list);
      // (a list with nothing in it is written whole, unless its file is gone too)
      if (list === `${file}#` || s.items.has(`${file}#@obj`)) put(s, list, 'json', jsonText({}, pathOf(list).at(-1) ?? '', []), did);
    }
  }
}

/** An order as the one whose version waits has it: theirs, with what changed since in the shared one. */
const theirs = (c: Conflict, kind: Kind, cur: string): string | null => merge(c.key, kind, c.base, c.other, cur).value;

/** Take a conflict's waiting version (what it did is in `did`). */
function take(s: State, c: Conflict): void {
  const did: Change[] = [];
  const cur = get(s, c.key);
  const kind = s.items.get(c.key)?.kind ?? c.changes?.[0]?.kind ?? 'json';
  if (c.kind === 'value') {
    put(s, c.key, kind, c.other, did);
    settle(s, [c.key], did);
  } else if (c.kind === 'part' && cur !== null && c.place) {
    const list = parts(kind, cur), { at, n } = c.place;
    let other = JSON.parse(c.other!) as unknown[];
    const kept = JSON.parse(c.kept!) as unknown[];
    // (a row's other cells may have changed since: only the cells in question are taken)
    if (kind === 'rows' && n === 1 && other.length === 1 && kept.length === 1 && Array.isArray(list[at])) {
      const m = mergeRow(kept[0] as unknown[], list[at] as unknown[], other[0] as unknown[]);
      other = [m.other ?? m.out];
    }
    const next = [...list.slice(0, at), ...other, ...list.slice(at + n)];
    put(s, c.key, kind, joined(kind, next, cur), did);
    c.place = { at, n: other.length };
  } else if (c.kind === 'order' && cur !== null) {
    put(s, c.key, kind, theirs(c, kind, cur), did);
  } else if (c.kind === 'deleted') {
    const ids = new Set(c.ids);
    for (const ch of c.changes ?? []) {
      if ((ch.kind === 'order' || ch.kind === 'tree') && !(ch.after === null && fileKeyOf(ch.key) && !s.items.has(ch.key))) {
        const now = get(s, ch.key);
        if (now === null) continue;
        put(s, ch.key, ch.kind, ch.kind === 'order' ? JSON.stringify(listOf(now).filter((id) => !ids.has(id))) : joined('tree', takeOutOfTree(jsonValue(now).v, ids), now), did);
        continue;
      }
      if (ch.after === null && (ch.kind === 'at' || /#@(obj|order)$/.test(ch.key))) {
        // (all of it, with what was added to it since)
        const id = ch.kind === 'at' ? ownerOf(ch.key) : '', gone = new Map<string, boolean>();
        const inside = (o: string): boolean => gone.get(o) ?? gone.set(o, ancestors(s.items, o).includes(id)).get(o)!;
        for (const k of [...s.items.keys()].sort()) if (id ? inside(ownerOf(k)) : k.startsWith(`${fileKeyOf(ch.key)}#`)) put(s, k, 'json', null, did);
      }
      put(s, ch.key, ch.kind, ch.after, did);
    }
    settle(s, (c.changes ?? []).map((x) => x.key), did);
  }
  if (movesThings(did)) fixLists(s, did);
  c.did = did;
}

/** Put pieces back to what they were before some changes, keeping what was changed since. Gives the ones that can't be. */
function goBack(s: State, changes: readonly Change[], did?: Change[]): string[] {
  const stuck: string[] = [];
  for (const c of [...changes].reverse()) {
    const cur = get(s, c.key);
    const m = merge(c.key, c.kind, c.after, cur, c.before);
    if (m.whole || m.regions?.length || m.moved?.length) stuck.push(c.key);
    put(s, c.key, c.kind, m.value, did);
  }
  settle(s, changes.map((c) => c.key), did);
  if (movesThings(changes)) fixLists(s, did);
  return stuck;
}

/** What is there now where a conflict is, in the form of its waiting version. */
function standing(s: State, c: Conflict): string | null {
  const it = s.items.get(c.key);
  if (c.kind !== 'part') return it?.value ?? null;
  return it && c.place ? JSON.stringify(parts(it.kind, it.value).slice(c.place.at, c.place.at + c.place.n)) : null;
}

/** A decision about a conflict, to record as an entry (history.ts addEntry). */
export function decisionOn(s: State, c: Conflict, choice: 'accept' | 'reject', note = ''): Decision {
  const d: Decision = { conflict: c.id, choice, ...(note ? { note } : {}) };
  if (c.kind === 'value' || c.kind === 'part') { d.key = c.key; d.picked = choice === 'accept' ? c.other : c.state === 'accepted' ? null : standing(s, c); }
  return d;
}

function decide(s: State, e: Entry, d: Decision): void {
  let c = s.conflicts.find((x) => x.id === d.conflict), choice = d.choice;
  if (!c && d.key !== undefined && d.picked !== undefined) {
    // (made where the other version was the one that waited)
    c = s.conflicts.find((x) => x.key === d.key && x.state === 'open' && (x.other === d.picked || standing(s, x) === d.picked));
    if (c) choice = c.other === d.picked ? 'accept' : 'reject';
  }
  if (!c) return;
  const last = c.decisions.at(-1), now = choice === 'accept' ? 'accepted' : 'rejected';
  c.decisions.push({ choice, by: e.by, at: e.at, who: e.who, entry: e.id, ...(d.note ? { note: d.note } : {}) });
  if (c.state === now) return;
  const before = last && s.entries.find((x) => x.id === last.entry);
  const apart = c.state !== 'open' && before && !hasSeen(e, before);
  if (c.state === 'accepted' && c.did) { goBack(s, c.did); c.did = undefined; }
  if (apart) { c.state = 'open'; return; }
  for (const u of s.units) if (u.conflict === c.id) u.undone = true;
  if (now === 'accepted') take(s, c);
  c.state = now;
  // (someone who has not seen this may be changing what it deleted)
  if (now === 'accepted' && c.kind === 'deleted') {
    const lists = c.did!.filter((x) => x.kind === 'order' || x.kind === 'tree');
    s.units.push({ entry: e, ...namesOf(c.changes!.filter((x) => x.kind !== 'order' && x.kind !== 'tree')), changes: c.did!.filter((x) => !lists.includes(x)), lists, undone: false, emptied: false, conflict: c.id });
  }
}

/** The person's own waiting versions of a piece, followed into what they changed since; gives the change without them. */
function ownVersions(s: State, e: Entry, ch: Change): Change | null {
  let { before, after } = ch;
  const mine = s.conflicts.filter((c) => c.key === ch.key && c.who === e.who && c.state === 'open');
  for (const c of mine) {
    if (c.kind !== 'value' || before !== c.other) continue;
    if (after === get(s, ch.key)) s.conflicts.splice(s.conflicts.indexOf(c), 1); else c.other = after;
    return null;
  }
  const placed = mine.filter((c) => c.kind === 'part').sort((a, b) => b.place!.at - a.place!.at);
  for (const c of placed) {
    const cur = get(s, ch.key);
    if (cur === null || before === null || after === null) break;
    const keys = partKeys(ch.kind, cur), was = partKeys(ch.kind, before), now = partKeys(ch.kind, after);
    const old = follow(keys, was, c.place!.at, c.place!.n);
    const list = parts(ch.kind, before).slice(old.at, old.at + old.n);
    if (JSON.stringify(list) !== c.other) continue;
    const here = follow(was, now, old.at, old.n);
    const kept = parts(ch.kind, cur).slice(c.place!.at, c.place!.at + c.place!.n);
    const other = JSON.stringify(parts(ch.kind, after).slice(here.at, here.at + here.n));
    const swap = (v: string, at: number, n: number): string => { const x = [...parts(ch.kind, v)]; x.splice(at, n, ...kept); return joined(ch.kind, x, v); };
    before = swap(before, old.at, old.n);
    after = swap(after, here.at, here.n);
    if (other === JSON.stringify(kept)) s.conflicts.splice(s.conflicts.indexOf(c), 1); else c.other = other;
  }
  return { ...ch, before, after };
}

/**
 * What someone goes on to do with things they deleted, while others still have them (they
 * empty the Trash, or restore them), is part of the deletion that waits. Gives the other changes.
 */
function ownDeletions(s: State, e: Entry): Change[] {
  let left = e.changes;
  const from = new Map(left.filter((c) => c.kind === 'at' && c.before !== null).map((c) => [ownerOf(c.key), c.before!.slice(0, c.before!.indexOf(':'))]));
  // (in one of these folders, now or as they had it)
  const within = (id: string, owners: Set<string>): boolean => {
    if (ancestors(s.items, id).some((x) => owners.has(x))) return true;
    for (let k: string | undefined = id, n = from.size; k && n >= 0; k = from.get(k), n--) if (owners.has(k)) return true;
    return false;
  };
  // (first the deletion of the thing itself, then of what it is in)
  for (const near of [true, false]) for (const c of s.conflicts.filter((x) => x.kind === 'deleted' && x.who === e.who && x.state === 'open')) {
    const owners = new Set(c.changes!.filter((x) => x.kind === 'at').map((x) => ownerOf(x.key)));
    const lists = c.changes!.filter((x) => x.kind === 'order' || x.kind === 'tree'), waiting = new Map(c.changes!.filter((x) => !lists.includes(x)).map((x) => [x.key, x]));
    const size = left.length;
    left = left.filter((ch) => {
      const was = waiting.get(ch.key), now = get(s, ch.key), id = ownerOf(ch.key);
      if (was ? ch.before !== was.after : !(id && (near ? owners.has(id) : within(id, owners)))) return true;
      if (ch.after === now) waiting.delete(ch.key); else waiting.set(ch.key, { key: ch.key, kind: ch.kind, before: now, after: ch.after });
      return false;
    });
    if (left.length === size) continue;
    if (waiting.size) c.changes = [...waiting.values(), ...lists]; else s.conflicts.splice(s.conflicts.indexOf(c), 1);
  }
  return left;
}

/** A reference two people added apart is one: the first stays, and the other's ID now means it. */
function joinReferences(s: State, e: Entry): Entry {
  const doiOf = (v: string): string => { const x = jsonValue(v).v as { doi?: unknown } | null; return typeof x?.doi === 'string' ? normaliseDoi(x.doi).toLowerCase() : ''; };
  const base = jsonKey('', 'references.json');
  const fresh = new Map<string, string>();
  for (const x of s.entries) if (!hasSeen(e, x)) for (const c of x.changes) if (c.before === null && c.after !== null && c.key.startsWith(base + '/') && s.items.has(c.key)) fresh.set(doiOf(get(s, c.key)!), pathOf(c.key).at(-1)!);
  for (const c of e.changes) {
    if (c.before !== null || c.after === null || !c.key.startsWith(base + '/')) continue;
    const id = pathOf(c.key).at(-1)!, doi = doiOf(c.after), first = doi ? fresh.get(doi) : undefined;
    if (first && first !== id) s.aliases.set(id, first);
  }
  if (!s.aliases.size) return e;
  const fix = (t: string): string => { for (const [from, to] of s.aliases) if (t.includes(from)) t = t.split(from).join(to); return t; };
  const changes: Change[] = [];
  for (const c of e.changes) {
    const once = (v: string | null): string | null => (v === null ? null : c.kind === 'order' ? JSON.stringify([...new Set(listOf(fix(v)))]) : c.kind === 'blob' ? v : fix(v));
    const next = { ...c, key: fix(c.key), before: once(c.before), after: once(c.after) };
    // (added again under the other ID: it is there already)
    if (next.key !== c.key && next.key.startsWith(base + '/') && next.before === null && s.items.has(next.key)) continue;
    if (next.before !== next.after) changes.push(next);
  }
  return { ...e, changes };
}

/** Values of a compound to check against its structure when they were changed apart from it. */
const TOLD_BY_STRUCTURE = new Set(['name', 'hrms', 'nmr']);
function checkStructures(s: State, e: Entry): void {
  const part = ({ key, before, after }: Change): 'structure' | 'data' | null => (before === null || after === null || !ownerOf(key).startsWith('c-') ? null : /:structure\.\*$/.test(key) ? 'structure' : pathOf(key)[0] === 'values' && TOLD_BY_STRUCTURE.has(pathOf(key)[1]) ? 'data' : null);
  const mine = new Map<string, Set<string>>();
  for (const c of e.changes) { const p = part(c); if (p) mine.set(ownerOf(c.key), (mine.get(ownerOf(c.key)) ?? new Set()).add(p)); }
  if (!mine.size) return;
  const found = new Set<string>();
  for (const x of s.entries) {
    if (hasSeen(e, x)) continue;
    for (const c of x.changes) {
      const p = part(c), id = ownerOf(c.key), m = p && mine.get(id);
      if (m && m.has(p === 'data' ? 'structure' : 'data') && !isDeleted(s.items, id)) found.add(id);
    }
  }
  for (const id of found) s.conflicts.push({ id: `${e.id}|${id}|check`, kind: 'check', key: `${id}:structure.*`, who: e.who, by: e.by, entry: e.id, base: null, other: null, ids: [id], state: 'open', decisions: [] });
}

/** Apply one entry to a state (changed in place). */
export function apply(s: State, raw: Entry): void {
  for (const d of raw.decisions ?? []) decide(s, raw, d);
  const one = joinReferences(s, raw);
  const e = { ...one, changes: ownDeletions(s, one) };
  const apart = s.entries.filter((x) => !hasSeen(e, x));
  const units = unitsOf(e);
  let changes = [...e.changes];
  for (const u of units) {
    const others = u.changes.filter((c) => c.kind === 'at' || c.after === null);
    // (emptied from the Trash, where the other had put it too: gone, wherever in the Trash it is)
    const known = (x: Entry, c: Change): boolean => s.units.some((v) => v.entry.id === x.id && v.changes.some((d) => d.key === c.key));
    if (u.emptied && u.owners.size && [...u.owners].some((id) => s.items.has(atKey(id)) && isDeleted(s.items, id)) && !apart.some((x) => x.changes.some((c) => !known(x, c) && covers(s, u, c.key)))) {
      for (const [key, it] of [...s.items]) if (u.owners.has(ownerOf(key))) put(s, key, it.kind, null);
      changes = changes.filter((c) => !u.changes.includes(c));
      s.units.push(u);
      continue;
    }
    // (deleted by both: once)
    if (others.every((c) => (c.kind === 'at' ? isDeleted(s.items, ownerOf(c.key)) : get(s, c.key) === null))) { changes = changes.filter((c) => !u.changes.includes(c)); u.undone = true; s.units.push(u); continue; }
    if (!apart.some((x) => x.changes.some((c) => !known(x, c) && covers(s, u, c.key)))) { s.units.push(u); continue; }
    // kept until someone decides: the entry without this deletion
    changes = changes.filter((c) => !u.changes.includes(c));
    for (const { change, ids } of takenFrom(u)) changes = changes.map((c) => (c.key === change.key ? { ...c, after: putBack(change, c.after, ids) } : c));
    if (!u.emptied) s.conflicts.push(deletedConflict(u));
    u.undone = true;
    s.units.push(u);
  }
  // what someone deleted that this changes, not knowing
  const own = new Set(units.flatMap((u) => u.changes));
  // (changed and then deleted in one save: deleted)
  for (const c of changes) if (units.some((u) => u.owners.has(ownerOf(c.key)))) own.add(c);
  for (const u of [...s.units].reverse()) {
    if (u.undone || hasSeen(e, u.entry)) continue;
    if (changes.some((c) => !own.has(c) && c.before !== c.after && covers(s, u, c.key))) revive(s, u);
  }
  const later: (() => void)[] = [];
  for (const raw1 of changes) {
    const ch = ownVersions(s, e, raw1);
    if (!ch) continue;
    const { key, kind } = ch, cur = get(s, key);
    const m = merge(key, kind, ch.before, cur, ch.after);
    const mineOrder = s.conflicts.find((c) => c.key === key && c.who === e.who && c.state === 'open' && c.kind === 'order');
    put(s, key, kind, m.value);
    const make = (id: string, c: Omit<Conflict, 'id' | 'key' | 'who' | 'by' | 'entry' | 'state' | 'decisions'>): void => { s.conflicts.push({ id: `${e.id}|${key}${id}`, key, who: e.who, by: e.by, entry: e.id, state: 'open', decisions: [], ...c }); };
    const mineOpen = (c: Conflict): boolean => c.key === key && c.who === e.who && c.state === 'open';
    if (m.whole) { s.conflicts = s.conflicts.filter((c) => !(mineOpen(c) && c.kind === 'value')); make('', { kind: 'value', base: ch.before, other: ch.after }); }
    m.regions?.forEach((r, i) => {
      s.conflicts = s.conflicts.filter((c) => !(mineOpen(c) && c.place && c.place.at === r.at && c.place.n === r.kept.length));
      make(`|${i}`, { kind: 'part', base: JSON.stringify(r.base), kept: JSON.stringify(r.kept), other: JSON.stringify(r.other), place: { at: r.at, n: r.kept.length } });
    });
    if (mineOrder && cur !== null && m.value !== null) {
      mineOrder.other = merge(key, kind, ch.before, theirs(mineOrder, kind, cur), ch.after).value;
      mineOrder.base = m.value;
      mineOrder.ids = [...new Set([...mineOrder.ids!, ...(m.moved ?? [])])];
      if (mineOrder.other === m.value) s.conflicts = s.conflicts.filter((c) => c !== mineOrder);
    } else if (m.moved?.length) make('', { kind: 'order', base: m.value, other: merge(key, kind, ch.before, ch.after, cur).value, ids: m.moved });
    const flag = m.reopened?.flag, anchor = kind === 'thread' ? pathOf(key)[1] : '';
    if (flag) later.push(() => {
      const at = parseAnchor(anchor);
      const to = at?.kind === 'compound' ? jsonKey(at.id, 'compound.json', 'flags', at.field) : jsonKey('', 'chemweave-flags.json', 'notes', anchor);
      if (at?.kind === 'compound' && !s.items.has(atKey(at.id))) return;
      if (!s.items.has(to)) put(s, to, 'json', jsonText({}, at?.kind === 'compound' ? at.field : anchor, flag));
    });
  }
  for (const f of later) f();
  sweep(s, changes);
  settle(s, changes.map((c) => c.key));
  if (movesThings(e.changes)) fixLists(s);
  checkStructures(s, e);
  // (someone has since made the waiting version themselves: nothing is left to decide)
  s.conflicts = s.conflicts.filter((c) => !(c.state === 'open' && c.kind === 'value' && c.other === get(s, c.key)));
  s.conflicts = s.conflicts.filter((c) => !(c.state === 'open' && c.kind === 'deleted' && c.who !== e.who && c.changes!.every((x) => (x.kind === 'at' ? isDeleted(s.items, ownerOf(x.key)) : x.after !== null || x.kind === 'order' || x.kind === 'tree' || get(s, x.key) === null))));
  // (nothing is left of what it was about)
  s.conflicts = s.conflicts.filter((c) => c.state !== 'open' || c.kind === 'deleted' || !ownerOf(c.key) || s.items.has(atKey(ownerOf(c.key))));
  s.entries.push(raw);
}

/** The project as one person sees it while they work: with their own versions where those wait. */
export function viewOf(s: State, who: string): Items {
  const mine = s.conflicts.filter((c) => c.who === who && c.state === 'open' && c.kind !== 'check');
  if (!mine.length) return s.items;
  const t = copy(s);
  // (parts of one text from its end, so that the places of the others still hold)
  for (const c of t.conflicts.filter((x) => mine.some((y) => y.id === x.id)).sort((a, b) => (b.place?.at ?? 0) - (a.place?.at ?? 0))) take(t, c);
  return t.items;
}

/** What taking some changes back does to the pieces as they are now; `stuck`: pieces changed again since, left as they are. */
export function undoing(s: State, changes: readonly Change[]): { changes: Change[]; stuck: string[] } {
  const t = copy(s);
  const stuck = goBack(t, changes);
  return { changes: changesBetween(s.items, t.items), stuck };
}
