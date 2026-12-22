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
import { atKey, copyValue, fileKeyOf, fileNameOf, folderOf, jsonKey, jsonText, jsonValue, ownerOf, pathOf, rowsText, type BlobValue, type Items, type Kind } from './items';
import { alikeRow, alikeText, follow, mergeList, mergeOrder, mergeRow, mergeRows, mergeThread, mergeTree, movedIn, placeLike, putBackInTree, splitText, takeOutOfTree, treeIds, type Alike, type Place, type Region } from './values';

/** One piece before and after (null: not there). */
export interface Change { key: string; kind: Kind; before: string | null; after: string | null }
export interface Decision {
  conflict: string;
  choice: 'accept' | 'reject';
  note?: string;
  /**
   * What it was about, so that it holds only for that: two copies put together can have the two
   * versions the other way round, and either can have changed without the one who decided seeing
   * it. `entry`: whose version waited. `picked`, `against`: the version chosen, and the other
   * (value and part only).
   */
  key: string;
  entry: string;
  picked?: string | null;
  against?: string | null;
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
  /** The project was put back to what it was after this entry ('' for the start). */
  restored?: string;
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
  /** value: what kind of piece it is (it may not be there any more). */
  piece?: Kind;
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
  place?: Place;
  kept?: string;
  /** order: what was moved. deleted: the IDs that were deleted. */
  ids?: string[];
  /** deleted: everything the deletion did. */
  changes?: Change[];
  state: 'open' | 'accepted' | 'rejected';
  decisions: { choice: 'accept' | 'reject'; by: string; at: string; who: string; entry: string; note?: string }[];
  /** What accepting it did, to go back on it, and the version that was there instead. */
  did?: Change[];
  first?: string | null;
}

/** Things deleted together: what one entry in the Trash holds, or what was taken away for good. `undone`: it is not deleted by this (any more). `emptied`: it was in the Trash already. `conflict`: the one that was accepted to delete it. */
interface Unit { entry: Entry; ids: Set<string>; owners: Set<string>; files: Set<string>; changes: Change[]; lists: Change[]; undone: boolean; emptied: boolean; conflict?: string }

export interface State {
  items: Items;
  entries: Entry[];
  conflicts: Conflict[];
  /** The project before the first entry (never changed). */
  start: Items;
  /** References added twice: the ID that went → the one that stays. */
  aliases: Map<string, string>;
  units: Unit[];
}

export const newState = (items: Items): State => ({ items: new Map(items), entries: [], conflicts: [], start: items, aliases: new Map(), units: [] });
const copy = (s: State): State => ({ ...s, items: new Map(s.items), conflicts: s.conflicts.map((c) => ({ ...c, decisions: [...c.decisions] })), units: s.units.map((u) => ({ ...u })), aliases: new Map(s.aliases), entries: [...s.entries] });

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
const partKeysOf = (kind: Kind, list: readonly unknown[]): string[] => (kind === 'text' ? [...(list as string[])] : list.map((x) => JSON.stringify(x)));
const partKeys = (kind: Kind, v: string): string[] => partKeysOf(kind, parts(kind, v));
/** A piece's text from its parts, written as `like` is. */
function joined(kind: Kind, list: unknown[], like: string): string {
  if (kind === 'text') return (list as string[]).join('\n');
  const { holder, key } = jsonValue(like);
  return kind === 'rows' ? rowsText({ ...holder, rows: list }, holder) : jsonText(holder, key, list);
}
/** Which parts are one, changed (an ID table's rows go by their place only). */
const alikeOf = (kind: Kind): Alike | undefined => (kind === 'text' ? alikeText : kind === 'rows' ? alikeRow : undefined);
/** How many columns a table has. */
const widthOf = (v: string): number => { const { holder, v: rows } = jsonValue(v); return Array.isArray(holder.columns) ? holder.columns.length : Math.max(0, ...(rows as unknown[][]).map((x) => x.length)); };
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
    // (where in the Trash it is says nothing: put back by one is put back)
    if (before !== null && inTrash(before) && inTrash(cur)) return { value: inTrash(after) ? cur : after };
    // (renamed by one and moved by the other: moved, under the name it was moved with)
    if (before !== null && dirOf(cur) === dirOf(before)) return { value: dirOf(after) === dirOf(before) ? cur : after };
    return { value: cur, whole: before === null || (dirOf(after) !== dirOf(before) && dirOf(after) !== dirOf(cur)) };
  }
  if (kind === 'tree') {
    const m = mergeTree(before === null ? [] : jsonValue(before).v, jsonValue(cur).v, jsonValue(after).v);
    return { value: joined('tree', m.out, cur), moved: m.moved };
  }
  if (kind === 'text') {
    const m = mergeList(splitText(before ?? ''), splitText(cur), splitText(after), String, alikeText);
    return { value: m.out.join('\n'), regions: m.regions };
  }
  if (kind === 'lines') {
    const m = mergeList(before === null ? [] : parts(kind, before), parts(kind, cur), parts(kind, after), (x) => JSON.stringify(x));
    return { value: joined(kind, m.out, cur), regions: m.regions };
  }
  // (a table with other columns than the other has can't be merged row by row)
  if (kind === 'rows' && before !== null && widthOf(before) === widthOf(cur) && widthOf(cur) === widthOf(after)) {
    const [b, c, a] = [before, cur, after].map((v) => JSON.stringify(jsonValue(v).holder.columns));
    if (a === b || c === b || a === c) {
      const m = mergeRows(parts(kind, before), parts(kind, cur), parts(kind, after));
      return { value: joined(kind, m.out, a === b ? cur : after), regions: m.regions };
    }
  }
  return { value: cur, whole: true };
}

/** The waiting version of some rows: when it is one row, its other cells are as they are now. */
function rowsTaken(c: Conflict, list: readonly unknown[]): unknown[] {
  const other = JSON.parse(c.other!) as unknown[], kept = JSON.parse(c.kept!) as unknown[], { at, n } = c.place!;
  if (n !== 1 || other.length !== 1 || kept.length !== 1 || !Array.isArray(list[at])) return other;
  const m = mergeRow(kept[0] as unknown[], list[at] as unknown[], other[0] as unknown[]);
  return [m.other ?? m.out];
}

/** Parts of one list from its end, so that taking one leaves the places of the others (one that only adds comes after the one it is before). */
const fromEnd = (a: Conflict, b: Conflict): number => (b.place?.at ?? 0) - (a.place?.at ?? 0) || (b.place?.n ?? 0) - (a.place?.n ?? 0);

/** Set a piece (null: take it away), and move the places of its conflicts along. */
function put(s: State, key: string, kind: Kind, value: string | null, did?: Change[]): void {
  const was = s.items.get(key);
  if ((was?.value ?? null) === value) return;
  did?.push({ key, kind: was?.kind ?? kind, before: was?.value ?? null, after: value });
  // (the columns changed: rows that wait are a whole table that waits, as it was with them)
  if (was?.kind === 'rows' && value !== null && kind === 'rows' && widthOf(was.value) !== widthOf(value)) {
    for (const who of new Set(s.conflicts.filter((c) => c.key === key && c.place && c.state === 'open').map((c) => c.who))) {
      const waiting = s.conflicts.filter((c) => c.key === key && c.place && c.state === 'open' && c.who === who).reverse().sort(fromEnd), first = waiting[0];
      const rows = [...parts('rows', was.value)];
      for (const c of waiting) rows.splice(c.place!.at, c.place!.n, ...rowsTaken(c, rows));
      s.conflicts = s.conflicts.filter((c) => c === first || !waiting.includes(c));
      Object.assign(first, { kind: 'value', piece: 'rows', base: was.value, other: joined('rows', rows, was.value), place: undefined, kept: undefined });
    }
  }
  for (const c of s.conflicts) {
    if (c.key !== key || !c.place || !was || value === null) continue;
    const { at, n } = follow(partKeys(was.kind, was.value), partKeys(kind, value), c.place.at, c.place.n, alikeOf(kind));
    c.place = { at, n };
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
    const t = c.kind === 'at' ? (c.after !== null && c.before !== null && !inTrash(c.before) ? trashOf(c.after) : null) : c.before === null ? trashOf(c.key) : null;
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
    const filesIn = (c: Change): string[] => (c.kind === 'blob' ? (JSON.parse(c.before!) as BlobValue).map((x) => x[0]) : [fileNameOf(c.key)]);
    // (files of the same name in two compounds: the one with what is in the Trash)
    const from = gone.filter((c) => !used.has(c) && !c.key.startsWith(`:${TRASH_DIR}/`) && !c.key.includes('#') && filesIn(c).some((x) => names.has(x)));
    const same = from.find((c) => changes.some((x) => x.after === c.before)) ?? from[0], several = new Set(from.map((c) => ownerOf(c.key))).size > 1;
    for (const c of gone) {
      if (used.has(c) || c.key.startsWith(`:${TRASH_DIR}/`) || (several && ownerOf(c.key) !== ownerOf(same.key))) continue;
      const files = filesIn(c);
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
const covers = (s: State, u: Pick<Unit, 'owners' | 'files'>, key: string): boolean =>
  (!!ownerOf(key) && ancestors(s.items, ownerOf(key)).some((id) => u.owners.has(id))) || u.files.has(key) || u.files.has(fileKeyOf(key)) || (u.owners.has(ownerOf(key)));

/** The lists that say where compounds and scheme pages are. */
const LISTS = /#\/(compound_order|children)$/;
/** Whether a change is one to what a unit deleted: in it, or putting it in another section or scheme. */
const touches = (s: State, u: Unit, c: Change): boolean =>
  covers(s, u, c.key) || (LISTS.test(c.key) && c.kind === 'order' && u.owners.size > 0 && c.after !== null && c.before !== null && listOf(c.after).some((id) => u.owners.has(id) && !listOf(c.before).includes(id)));

const namesIn = (kind: Kind, v: string | null): string[] => (v === null ? [] : kind === 'order' ? listOf(v) : treeIds(jsonValue(v).v));
/** The lists (row orders, the section tree) a deletion took its things out of: which, and where they were. */
function takenFrom(u: Unit): { change: Change; ids: Set<string> }[] {
  const out: { change: Change; ids: Set<string> }[] = [];
  for (const change of u.lists) {
    if ((change.kind !== 'order' && change.kind !== 'tree') || change.before === null || u.changes.includes(change)) continue;
    const was = namesIn(change.kind, change.before), now = new Set(namesIn(change.kind, change.after));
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
  if (movesThings(u.changes)) fixLists(s);
  const c = u.conflict ? s.conflicts.find((x) => x.id === u.conflict) : undefined;
  if (c) { c.state = 'open'; c.did = undefined; return; }
  // (still in the Trash: nothing to decide)
  if (!u.emptied) s.conflicts.push(deletedConflict(u));
}

/**
 * Each compound and scheme page is in the lists of the section its folder is in, and in no
 * other, as the program reads a project: after folders were moved, deleted or brought back.
 * `first`: whether an ID in two of them stays in this one. Gives the ones it was taken out of.
 */
function fixLists(s: State, did?: Change[], first?: (id: string, key: string) => boolean): { id: string; key: string; was: string }[] {
  const twice: { id: string; key: string; was: string }[] = [];
  const lists: [key: string, section: string][] = [], ats: [id: string, section: string][] = [];
  for (const [key, it] of s.items) {
    if (it.kind === 'at' && !key.startsWith('s-')) ats.push([ownerOf(key), it.value.slice(0, it.value.indexOf(':'))]);
    else if (it.kind === 'order' && LISTS.test(key)) { const o = ownerOf(key); lists.push([key, o.startsWith('k-') ? (get(s, atKey(o)) ?? '').split(':')[0] : o]); }
  }
  const sectionOf = new Map(ats), listed = new Set<string>();
  const home = new Map<string, string>();
  for (const [key, section] of lists.sort((a, b) => (a[0] < b[0] ? -1 : 1))) for (const id of listOf(get(s, key))) if (sectionOf.get(id) === section && (!home.has(id) || (first?.(id, key) && !first(id, home.get(id)!)))) home.set(id, key);
  for (const [key, section] of lists) {
    const was = get(s, key)!, list = listOf(was), left = list.filter((id) => sectionOf.get(id) === section && home.get(id) === key);
    for (const id of list) if (home.has(id) && home.get(id) !== key && sectionOf.get(id) === section) twice.push({ id, key, was });
    for (const id of left) listed.add(id);
    if (left.length < list.length) put(s, key, 'order', JSON.stringify(left), did);
  }
  for (const [id, section] of ats.sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const key = section ? jsonKey(section, 'section.json', 'compound_order') : '';
    if (key && !listed.has(id) && s.items.has(key)) put(s, key, 'order', JSON.stringify([...listOf(get(s, key)), id]), did);
  }
  return twice;
}
/** Which list each compound and scheme page is in. */
const listsOf = (s: State): Map<string, string> => new Map([...s.items].flatMap(([key, it]) => (it.kind === 'order' && LISTS.test(key) ? listOf(it.value).map((id): [string, string] => [id, key]) : [])));
/** No folder without files, and no files of a folder that is gone (two people deleted it, one of them for good). */
function sweep(s: State, changes: readonly Change[], did?: Change[]): void {
  if (!changes.some((c) => c.kind === 'at')) return;
  const owners = new Set(changes.map((c) => ownerOf(c.key)).filter(Boolean)), used = new Set<string>();
  for (const [key, it] of [...s.items]) {
    if (it.kind === 'at') used.add(it.value.slice(0, it.value.indexOf(':')));
    else { const o = ownerOf(key); if (o && owners.has(o) && !s.items.has(atKey(o))) put(s, key, it.kind, null, did); else used.add(o); }
  }
  for (const id of owners) if (!used.has(id)) put(s, atKey(id), 'at', null, did);
}
const movesThings = (changes: readonly Change[]): boolean => changes.some((c) => c.kind === 'at' || LISTS.test(c.key));

/** A list whose entries have IDs, after one of them or its order changed: its order names exactly the entries there are. */
function settle(s: State, touched: Iterable<string>, did?: Change[]): void {
  const lists = new Map<string, string[]>();
  const add = (list: string): void => { if (!s.items.has(`${list}@obj`) && (s.items.has(`${list}@order`) || s.items.has(list))) lists.set(list, []); };
  for (const key of touched) {
    if (key.endsWith('@order')) add(key.slice(0, -6));
    else if (key.includes('#/')) add(key.slice(0, key.lastIndexOf('/')));
    if (key.includes('#') && s.items.has(`${key}@order`)) add(key);
  }
  if (!lists.size) return;
  // (the entries there are, found in one go: a project has thousands of pieces)
  for (const k of s.items.keys()) { const i = k.lastIndexOf('/'); if (i > 0 && !k.includes('@', i)) lists.get(k.slice(0, i))?.push(k); }
  for (const [list, there] of lists) {
    const order = get(s, `${list}@order`);
    if (order === null && !there.length) continue;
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
  const kind = s.items.get(c.key)?.kind ?? c.changes?.[0]?.kind ?? c.piece ?? 'json';
  if (c.state !== 'accepted') c.first = standing(s, c);
  if (c.kind === 'value') {
    put(s, c.key, kind, c.other, did);
    settle(s, [c.key], did);
  } else if (c.kind === 'part' && cur !== null && c.place) {
    const list = parts(kind, cur), { at, n } = c.place;
    const other = kind === 'rows' ? rowsTaken(c, list) : (JSON.parse(c.other!) as unknown[]);
    // (decided long ago, and the table has other columns now)
    if (kind === 'rows' && other.some((x) => (x as unknown[]).length !== widthOf(cur)) && list.every((x) => (x as unknown[]).length === widthOf(cur))) { c.did = did; return; }
    const next = [...list.slice(0, at), ...other, ...list.slice(at + n)];
    put(s, c.key, kind, joined(kind, next, cur), did);
    c.place = { at, n: other.length };
  } else if (c.kind === 'order' && cur !== null) {
    put(s, c.key, kind, theirs(c, kind, cur), did);
  } else if (c.kind === 'deleted') {
    const ids = new Set(c.ids);
    // (what is taken away for good goes whole, with what was added to it since)
    const folders = new Set((c.changes ?? []).filter((x) => x.kind === 'at' && x.after === null).map((x) => ownerOf(x.key)));
    const files = new Set((c.changes ?? []).filter((x) => x.after === null && /#@(obj|order)$/.test(x.key)).map((x) => fileKeyOf(x.key)));
    const inside = new Map<string, boolean>();
    const goes = (o: string): boolean => inside.get(o) ?? inside.set(o, ancestors(s.items, o).some((x) => folders.has(x))).get(o)!;
    if (folders.size || files.size) for (const k of [...s.items.keys()].filter((x) => files.has(fileKeyOf(x)) || (folders.size > 0 && goes(ownerOf(x)))).sort()) put(s, k, 'json', null, did);
    for (const ch of c.changes ?? []) {
      if ((ch.kind === 'order' || ch.kind === 'tree') && !(ch.after === null && fileKeyOf(ch.key) && !s.items.has(ch.key))) {
        const now = get(s, ch.key);
        if (now === null) continue;
        put(s, ch.key, ch.kind, ch.kind === 'order' ? JSON.stringify(listOf(now).filter((id) => !ids.has(id))) : joined('tree', takeOutOfTree(jsonValue(now).v, ids), now), did);
        continue;
      }
      put(s, ch.key, ch.kind, ch.after, did);
    }
    settle(s, (c.changes ?? []).map((x) => x.key), did);
    sweep(s, c.changes ?? [], did);
  }
  if (movesThings(did)) fixLists(s, did, (_, key) => c.kind === 'order' && key === c.key);
  c.did = did;
}

/** What some changes added that someone has changed since (or added something to): it stays, whole. `ids`: what lists call it. */
function changedSince(s: State, changes: readonly Change[]): { stay: Set<Change>; ids: Set<string>; stuck: Set<string> } {
  const added = new Map(changes.filter((c) => c.before === null && c.after !== null).map((c) => [c.key, c]));
  const stay = new Set<Change>(), ids = new Set<string>(), stuck = new Set<string>();
  const folders = new Set([...added.values()].filter((c) => c.kind === 'at').map((c) => ownerOf(c.key)));
  if (folders.size) for (const [key, it] of s.items) {
    const o = ownerOf(key);
    if (!o || added.get(key)?.after === it.value) continue;
    for (const id of ancestors(s.items, o)) if (folders.has(id)) { ids.add(id); stuck.add(key); }
  }
  for (const c of added.values()) if (ids.has(ownerOf(c.key))) stay.add(c);
  // (a file and its entry in a list: a general procedure's, a figure's, a spectrum's)
  const names = (key: string): string[] => { const f = fileNameOf(key); return [`${ownerOf(key)}:${key.includes('#') ? (pathOf(key).at(-1) ?? '') : f.replace(/\.[^.]*$/, '')}`, ...(key.includes('#') ? [] : [`${ownerOf(key)}:${f}`])]; };
  const kept = new Set<string>();
  for (const c of added.values()) { const cur = get(s, c.key); if (!stay.has(c) && !isFrame(c.key) && cur !== null && cur !== c.after) for (const n of names(c.key)) kept.add(n); }
  if (kept.size) for (const c of added.values()) if (!stay.has(c) && !isFrame(c.key) && names(c.key).some((n) => kept.has(n))) {
    stay.add(c);
    if (get(s, c.key) !== c.after) stuck.add(c.key);
    for (const n of names(c.key)) ids.add(n.slice(n.indexOf(':') + 1));
  }
  return { stay, ids, stuck };
}
/** Whether a piece only says that an object, or an order, is there. */
const isFrame = (key: string): boolean => /@(obj|order|at)$/.test(key);

/** Put pieces back to what they were before some changes, keeping what was changed since. Gives the ones that can't be. */
function goBack(s: State, changes: readonly Change[], did?: Change[]): string[] {
  const { stay, ids, stuck } = changedSince(s, changes);
  for (const c of [...changes].reverse()) {
    if (stay.has(c)) continue;
    const cur = get(s, c.key);
    const m = merge(c.key, c.kind, c.after, cur, c.before);
    if (m.whole || m.regions?.length || m.moved?.length) stuck.add(c.key);
    const list = (c.kind === 'order' || c.kind === 'tree') && cur !== null && m.value !== null;
    put(s, c.key, c.kind, list ? putBack({ ...c, before: cur }, m.value, new Set(namesIn(c.kind, cur).filter((id) => ids.has(id)))) : m.value, did);
  }
  settle(s, changes.map((c) => c.key), did);
  sweep(s, changes, did);
  // (what it was in is gone since: there is nowhere to put it back)
  const lost = new Set([...new Set(changes.map((c) => ownerOf(c.key)))].filter((id) => id && folderOf(s.items, id) === null));
  if (lost.size) for (const [key, it] of [...s.items]) if (ancestors(s.items, ownerOf(key)).some((id) => lost.has(id))) put(s, key, it.kind, null, did);
  for (const c of changes) if (lost.has(ownerOf(c.key)) && c.before !== null) stuck.add(c.key);
  if (movesThings(changes)) fixLists(s, did);
  return [...stuck];
}

/** What is there now where a conflict is, in the form of its waiting version. */
function standing(s: State, c: Conflict): string | null {
  const it = s.items.get(c.key);
  if (c.kind !== 'part') return it?.value ?? null;
  return it && c.place ? JSON.stringify(parts(it.kind, it.value).slice(c.place.at, c.place.at + c.place.n)) : null;
}

const hasVersions = (c: Conflict): boolean => c.kind === 'value' || c.kind === 'part';
/** The version of a conflict that is there, or was before the other one was accepted. */
const against = (s: State, c: Conflict): string | null => (c.state === 'accepted' ? (c.first ?? null) : standing(s, c));

/** A decision about a conflict, to record as an entry (history.ts addEntry). */
export function decisionOn(s: State, c: Conflict, choice: 'accept' | 'reject', note = ''): Decision {
  const d: Decision = { conflict: c.id, choice, key: c.key, entry: c.entry, ...(note ? { note } : {}) };
  if (hasVersions(c)) [d.picked, d.against] = choice === 'accept' ? [c.other, against(s, c)] : [against(s, c), c.other];
  return d;
}

/** The conflict a decision is about, and what it chose there; `changed`: one of the two versions is another now. */
function conflictOf(s: State, d: Decision): { c: Conflict; choice: Decision['choice']; changed: boolean } | null {
  const same = s.conflicts.find((x) => x.id === d.conflict);
  const other = d.choice === 'accept' ? 'reject' : 'accept';
  if (d.picked !== undefined && d.against !== undefined) {
    const versions = (c: Conflict): Decision['choice'] | null => { const x = against(s, c); return c.other === d.picked && x === d.against ? 'accept' : c.other === d.against && x === d.picked ? 'reject' : null; };
    for (const c of [...(same ? [same] : []), ...s.conflicts.filter((x) => x !== same && x.key === d.key && hasVersions(x))]) { const choice = versions(c); if (choice) return { c, choice, changed: false }; }
    return same ? { c: same, choice: d.choice, changed: true } : null;
  }
  if (same) return { c: same, choice: d.choice, changed: false };
  // (made where the other version was the one that waited)
  const theirs = s.entries.find((x) => x.id === d.entry);
  const c = s.conflicts.find((x) => { const e = x.key === d.key && x.kind === (d.conflict.endsWith('|check') ? 'check' : 'order') ? s.entries.find((y) => y.id === x.entry) : undefined; return !!e && !!theirs && !hasSeen(e, theirs) && !hasSeen(theirs, e); });
  return c ? { c, choice: c.kind === 'check' ? d.choice : other, changed: false } : null;
}

function decide(s: State, e: Entry, d: Decision): void {
  const got = conflictOf(s, d);
  if (!got) return;
  const { c, choice } = got;
  let { changed } = got;
  if (c.kind === 'deleted' && c.state === 'open') {
    // (someone changed what was deleted, or went on deleting it, and `e` had not seen that)
    const what = c.changes!.filter((x) => x.kind !== 'order' && x.kind !== 'tree'), { owners, files } = namesOf(what);
    changed = s.entries.some((x) => !hasSeen(e, x) && x.changes.some((y) => covers(s, { owners, files }, y.key)));
  }
  const now = choice === 'accept' ? 'accepted' : 'rejected';
  const apart = c.decisions.some((x) => { const was = x.choice !== choice && s.entries.find((y) => y.id === x.entry); return was && !hasSeen(e, was); });
  c.decisions.push({ choice, by: e.by, at: e.at, who: e.who, entry: e.id, ...(d.note ? { note: d.note } : {}) });
  if (c.state === now && !apart) return;
  if (c.state === 'accepted' && c.did) { goBack(s, c.did); c.did = undefined; }
  for (const u of s.units) if (u.conflict === c.id) u.undone = true;
  if (apart || changed) { c.state = 'open'; return; }
  if (now === 'accepted') take(s, c);
  c.state = now;
  // (someone who has not seen this may be changing what it deleted)
  if (now === 'accepted' && c.kind === 'deleted') {
    // (the lists it was taken out of; one that went with it is part of it)
    const lists = c.did!.filter((x) => (x.kind === 'order' || x.kind === 'tree') && x.after !== null);
    const went = c.did!.filter((x) => !lists.includes(x));
    s.units.push({ entry: e, ...namesOf([...c.changes!.filter((x) => x.kind !== 'order' && x.kind !== 'tree'), ...went]), changes: went, lists, undone: false, emptied: false, conflict: c.id });
  }
}

/** Where some entries are in a list, as near as can be to a place. */
function findNear(list: readonly string[], what: readonly string[], near: number): number {
  let best = -1;
  for (let i = 0; i + what.length <= list.length; i++) if (what.every((x, k) => list[i + k] === x) && (best < 0 || Math.abs(i - near) < Math.abs(best - near))) best = i;
  return best;
}
const sameParts = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** The person's own waiting versions of a piece, followed into what they changed since; gives the change without them, and where in it they belong. */
function ownVersions(s: State, e: Entry, ch: Change): Change & { own: { c: Conflict; place: Place }[] } | null {
  const at: { c: Conflict; place: Place }[] = [];
  let { before, after } = ch;
  const mine = s.conflicts.filter((c) => c.who === e.who && c.state === 'open' && c.key === ch.key);
  const end = (c: Conflict): void => { s.conflicts = s.conflicts.filter((x) => x !== c); };
  for (const c of mine) {
    if (c.kind !== 'value' || before !== c.other) continue;
    c.other = after;
    if (after === get(s, c.key)) end(c);
    return null;
  }
  const { kind } = ch, alike = alikeOf(kind);
  const placed = mine.filter((c) => c.kind === 'part').reverse().sort(fromEnd);
  // (rows of theirs wait, and now they change the columns: the whole table waits)
  if (kind === 'rows' && placed.length && before !== null && after !== null && widthOf(before) !== widthOf(after)) {
    for (const c of placed) end(c);
    s.conflicts.push({ id: `${e.id}|${ch.key}`, kind: 'value', piece: kind, key: ch.key, who: e.who, by: e.by, entry: e.id, base: before, other: after, state: 'open', decisions: [] });
    return null;
  }
  // (where each is in what they see: the shared one with all of them in it)
  const seen = new Map<Conflict, Place>();
  const there = get(s, ch.key);
  if (placed.length && there !== null && before !== null) {
    const list = parts(kind, there), view = partKeys(kind, there), was = partKeys(kind, before);
    const taken = new Map(placed.map((c) => [c, partKeysOf(kind, kind === 'rows' ? rowsTaken(c, list) : (JSON.parse(c.other!) as unknown[]))]));
    for (const c of placed) view.splice(c.place!.at, c.place!.n, ...taken.get(c)!);
    let by = 0;
    if (sameParts(view, was)) for (const c of [...placed].reverse()) { const n = taken.get(c)!.length; seen.set(c, { at: c.place!.at + by, n }); by += n - c.place!.n; }
  }
  for (const c of placed) {
    const cur = get(s, ch.key);
    if (cur === null || before === null || after === null) break;
    if (!s.conflicts.includes(c)) continue;
    const keys = partKeys(kind, cur), was = partKeys(kind, before), now = partKeys(kind, after);
    const own = partKeysOf(kind, JSON.parse(c.other!) as unknown[]);
    let place = c.place!;
    const found = seen.get(c)?.at ?? findNear(was, own, follow(keys, was, place.at, place.n, alike).at);
    if (found < 0) continue;
    let old: Place = { at: found, n: seen.get(c)?.n ?? own.length };
    const got = follow(was, now, old.at, old.n, alike);
    let here: Place = got;
    if (got.wide) {
      // (rewritten together with what is beside it: all of that waits, and stays as it is in the shared one)
      const { from, to } = got.wide, left = old.at - from.at, right = from.at + from.n - old.at - old.n;
      const wide: Place = { at: place.at - left, n: left + place.n + right };
      if (wide.at < 0 || !sameParts(keys.slice(wide.at, place.at), was.slice(from.at, old.at)) || !sameParts(keys.slice(place.at + place.n, wide.at + wide.n), was.slice(old.at + old.n, from.at + from.n))) continue;
      for (const x of placed) if (x !== c && x.place!.at >= wide.at && x.place!.at + x.place!.n <= wide.at + wide.n) end(x);
      old = from; here = to; place = wide;
    }
    const kept = parts(kind, cur).slice(place.at, place.at + place.n), other = parts(kind, after).slice(here.at, here.at + here.n);
    let shown = kept;
    // (another cell of a row whose version waits: that one is changed for everyone)
    if (kind === 'rows' && kept.length === 1 && other.length === 1 && old.n === 1) shown = [mergeRow(parts(kind, before)[old.at] as unknown[], kept[0] as unknown[], other[0] as unknown[]).out];
    const swap = (v: string, p: Place, by: unknown[]): string => { const x = [...parts(kind, v)]; x.splice(p.at, p.n, ...by); return joined(kind, x, v); };
    before = swap(before, old, kept);
    after = swap(after, here, shown);
    for (const x of at) x.place.at += shown.length - here.n;
    at.push({ c, place: { at: here.at, n: shown.length } });
    if (JSON.stringify(other) === JSON.stringify(shown)) { end(c); continue; }
    c.other = JSON.stringify(other);
    if (got.wide) { c.place = place; c.kept = JSON.stringify(kept); }
  }
  return { ...ch, before, after, own: at };
}

/**
 * What someone goes on to do with things they deleted, while others still have them (they
 * empty the Trash, or restore them), is part of the deletion that waits. Gives the other changes.
 */
function ownDeletions(s: State, e: Entry): Change[] {
  let left = e.changes;
  const mine = s.conflicts.filter((x) => x.who === e.who && x.state === 'open');
  // (deleted for good by them, while the others have it and only its place in the Trash waited: that deletion waits)
  for (const at of left.filter((c) => c.kind === 'at' && c.before !== null && c.after === null && get(s, c.key) !== null && mine.some((x) => x.kind === 'value' && x.key === c.key && x.other === c.before))) {
    const id = ownerOf(at.key), gone = left.filter((c) => ownerOf(c.key) === id && get(s, c.key) !== null).map((c) => ({ ...c, before: get(s, c.key), after: null }));
    s.conflicts = s.conflicts.filter((x) => !(mine.includes(x) && ownerOf(x.key) === id && x.kind !== 'check'));
    s.conflicts.push({ id: `${e.id}|${id}|deleted`, kind: 'deleted', key: at.key, who: e.who, by: e.by, entry: e.id, base: null, other: null, ids: [id], changes: gone, state: 'open', decisions: [] });
    left = left.filter((c) => ownerOf(c.key) !== id);
  }
  // (put somewhere by them now: that is where they have it, whatever of theirs waited about it)
  const placed = new Set<string>();
  for (const c of left) {
    if (c.kind === 'at' && c.after !== null && mine.some((x) => x.kind === 'deleted' && x.changes!.some((y) => y.key === c.key && y.after === c.before))) s.conflicts = s.conflicts.filter((x) => !(mine.includes(x) && x.kind === 'value' && x.key === c.key));
    if (c.kind !== 'order' || !LISTS.test(c.key)) continue;
    const had = namesIn('order', c.before), put = namesIn('order', c.after).filter((id) => !had.includes(id));
    if (put.length) for (const x of mine) if (x.kind === 'order' && x.key !== c.key && LISTS.test(x.key) && x.ids!.some((id) => put.includes(id))) {
      for (const id of x.ids!) if (put.includes(id)) placed.add(id);
      x.ids = x.ids!.filter((id) => !put.includes(id));
      x.other = JSON.stringify(listOf(x.other).filter((id) => !put.includes(id)));
      if (!x.ids.length) s.conflicts = s.conflicts.filter((y) => y !== x);
    }
  }
  // (put back by them, or moved, where a version of theirs waited that had it elsewhere: where the others have it)
  const again = new Set(left.filter((c) => c.kind === 'at' && c.before !== null && c.after !== null && inTrash(c.before) && !inTrash(c.after) && mine.some((x) => (x.kind === 'value' && x.key === c.key) || (x.kind === 'deleted' && x.changes!.some((y) => y.key === c.key)))).map((c) => ownerOf(c.key)));
  for (const x of mine) if (x.kind === 'order') for (const id of x.ids!) again.add(id);
  for (const id of placed) again.add(id);
  if (again.size) left = left.map((ch) => {
    if (ch.kind !== 'order' || ch.before === null) return ch;
    const now = get(s, ch.key), had = namesIn('order', ch.before), there = namesIn('order', now);
    const back = namesIn('order', ch.after).filter((id) => again.has(id) && !had.includes(id) && there.includes(id));
    return back.length ? { ...ch, before: putBack({ ...ch, before: now }, ch.before, new Set(back)) } : ch;
  });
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
    // (put back from the Trash: where the others have it, and moved from there to where they have it now)
    const back = new Set(left.filter((ch) => ch.kind === 'order' || ch.kind === 'tree').flatMap((ch) => namesIn(ch.kind, ch.after)).filter((id) => c.ids!.includes(id)));
    left = left.map((ch) => { const now = get(s, ch.key); return back.size && now !== null && ch.before !== null && lists.some((x) => x.key === ch.key) ? { ...ch, before: putBack({ ...ch, before: now }, ch.before, back) } : ch; });
    let still = [...waiting.values()];
    // (deleted by the others too since, and put back by them: it is back for everyone)
    const ats = still.filter((x) => x.kind === 'at');
    const isBack = ats.length > 0 && ats.every((x) => x.after !== null && !inTrash(x.after) && (x.before === null || inTrash(x.before)));
    if (isBack) {
      left.push(...still.filter((x) => x.kind === 'at' || x.before === null));
      still = still.filter((x) => x.kind !== 'at' && x.before !== null);
    }
    if (!isBack && still.some((x) => x.kind === 'at' || x.after === null)) { const { ids } = namesOf(still); c.changes = [...still, ...lists]; c.ids = c.ids!.filter((id) => ids.has(id)); continue; }
    // (nothing is deleted any more: what they have otherwise than the others is an ordinary conflict)
    s.conflicts.splice(s.conflicts.indexOf(c), 1);
    for (const x of still) if (LISTS.test(x.key) && x.kind === 'order' && x.before !== null && x.after !== null) {
      const a = listOf(x.before), b = listOf(x.after), ids = [...new Set([...a, ...b])].filter((id) => !a.includes(id) || !b.includes(id) || movedIn(a, b).has(id));
      s.conflicts.push({ id: `${e.id}|${x.key}`, kind: 'order', key: x.key, who: e.who, by: e.by, entry: e.id, base: x.before, other: x.after, ids, state: 'open', decisions: [] });
    } else s.conflicts.push({ id: `${e.id}|${x.key}`, kind: 'value', piece: x.kind, key: x.key, who: e.who, by: e.by, entry: e.id, base: x.before, other: x.after, state: 'open', decisions: [] });
  }
  return left;
}

/** A reference with what only the other version of it says; null when they say different things. */
function filledIn(a: string, b: string): string | null {
  const x = jsonValue(a), y = jsonValue(b), out = copyValue(x), more = y.v as Record<string, unknown>;
  const into = out.v as Record<string, unknown>, empty = (v: unknown): boolean => v === undefined || v === null || v === '';
  for (const k of Object.keys(more)) {
    if (k === 'id' || empty(more[k]) || JSON.stringify(more[k]) === JSON.stringify(into[k])) continue;
    if (k.toLowerCase() === 'doi') continue;
    if (!empty(into[k])) return null;
    into[k] = more[k];
  }
  return jsonText(out.holder, out.key, out.v);
}

/** An ID in a text or a key made another, where it is a whole one (not the start of a longer one). */
function replaceId(t: string, from: string, to: string): string {
  let out = '', at = 0;
  for (let i = t.indexOf(from); i >= 0; i = t.indexOf(from, i + from.length)) {
    const left = t.slice(0, i), right = t.slice(i + from.length);
    // (~1 is a / in a key: items.ts)
    if ((/[\w-]$/.test(left.slice(-2)) && !/~\d$/.test(left.slice(-2))) || /^[\w-]/.test(right.slice(0, 1))) continue;
    out += t.slice(at, i) + to;
    at = i + from.length;
  }
  return out + t.slice(at);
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
  const fix = (t: string): string => { for (const [from, to] of s.aliases) if (t.includes(from)) t = replaceId(t, from, to); return t; };
  const changes: Change[] = [];
  for (const c of e.changes) {
    const once = (v: string | null): string | null => (v === null ? null : c.kind === 'order' ? JSON.stringify([...new Set(listOf(fix(v)))]) : c.kind === 'blob' ? v : fix(v));
    const next = { ...c, key: fix(c.key), before: once(c.before), after: once(c.after) };
    // (added again under the other ID: it is there already)
    if (next.key !== c.key && next.key.startsWith(base + '/') && next.before === null && next.after !== null && s.items.has(next.key)) {
      const cur = get(s, next.key)!, whole = filledIn(cur, next.after);
      if (whole !== cur) changes.push(whole === null ? { ...next, after: next.after } : { ...next, before: cur, after: whole });
      continue;
    }
    if (next.before !== next.after) changes.push(next);
  }
  return { ...e, changes };
}

/** Values of a compound to check against its structure when they were changed apart from it. */
const TOLD_BY_STRUCTURE = new Set(['name', 'hrms', 'nmr', 'ea', 'yield']);
function checkStructures(s: State, e: Entry): void {
  const part = ({ key, before, after }: Change): 'structure' | 'data' | null => (after === null || before === after || !ownerOf(key).startsWith('c-') ? null : /:structure\.\*$/.test(key) ? 'structure' : pathOf(key)[0] === 'values' && TOLD_BY_STRUCTURE.has(pathOf(key)[1]) ? 'data' : null);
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
  // (going back to a version is that version, not their own that waited: those can still be taken up again)
  if (raw.restored !== undefined) for (const c of s.conflicts) if (c.who === raw.who && c.state === 'open' && c.kind !== 'check') { c.state = 'rejected'; c.decisions.push({ choice: 'reject', by: raw.by, at: raw.at, who: raw.who, entry: raw.id }); }
  const one = joinReferences(s, raw);
  const e = { ...one, changes: ownDeletions(s, one) };
  const apart = s.entries.filter((x) => !hasSeen(e, x));
  const units = unitsOf(e);
  let changes = [...e.changes];
  // a folder that goes for good goes with what is still in it here: something they had deleted, while that waited
  const whole = (u: Unit): void => {
    const gone = new Set(u.changes.filter((c) => c.kind === 'at' && c.after === null).map((c) => ownerOf(c.key)));
    if (!gone.size) return;
    const inside = new Map<string, boolean>();
    const goes = (id: string): boolean => inside.get(id) ?? inside.set(id, !gone.has(id) && ancestors(s.items, id).some((x) => gone.has(x))).get(id)!;
    for (const [key, it] of [...s.items].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const id = ownerOf(key);
      if (!id || !goes(id)) continue;
      const c: Change = { key, kind: it.kind, before: it.value, after: null };
      u.changes.push(c); u.owners.add(id); changes.push(c);
    }
  };
  for (const u of units) {
    const others = u.changes.filter((c) => c.kind === 'at' || c.after === null);
    // (emptied from the Trash, where the other had put it too: gone, wherever in the Trash it is)
    const known = (x: Entry, c: Change): boolean => s.units.some((v) => v.entry.id === x.id && v.changes.some((d) => d.key === c.key));
    if (u.emptied && u.owners.size && [...u.owners].some((id) => s.items.has(atKey(id)) && isDeleted(s.items, id)) && !apart.some((x) => x.changes.some((c) => !known(x, c) && touches(s, u, c)))) {
      whole(u);
      for (const [key, it] of [...s.items]) if (u.owners.has(ownerOf(key))) put(s, key, it.kind, null);
      changes = changes.filter((c) => !u.changes.includes(c));
      s.units.push(u);
      continue;
    }
    // (deleted by both: once)
    if (others.every((c) => (c.kind === 'at' ? isDeleted(s.items, ownerOf(c.key)) : get(s, c.key) === null))) {
      // (a version of theirs waited, of something the others had deleted: it goes, to the Trash as they put it)
      const mine = s.conflicts.filter((c) => c.who === e.who && c.state === 'open' && c.kind !== 'deleted' && c.kind !== 'check' && covers(s, u, c.key));
      s.conflicts = s.conflicts.filter((c) => !mine.includes(c));
      changes = changes.filter((c) => !u.changes.includes(c) || (mine.length > 0 && c.before === null));
      // (what they changed in it first comes back with it, if the other deletion is undone)
      for (const v of s.units) if (!v.undone) v.changes = v.changes.map((d) => { const c = d.after === null ? changes.find((x) => x.key === d.key && x.before === d.before && covers(s, u, x.key)) : undefined; return c ? { ...d, before: c.after } : d; });
      // (and what they changed in it first, when the other one deleted it for good)
      const away = changes.filter((c) => u.owners.has(ownerOf(c.key)) && !s.items.has(atKey(ownerOf(c.key))));
      changes = changes.filter((c) => !away.includes(c));
      u.undone = true;
      s.units.push(u);
      continue;
    }
    if (!apart.some((x) => x.changes.some((c) => !known(x, c) && touches(s, u, c)))) {
      whole(u);
      s.units.push(u);
      continue;
    }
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
    // (put back already, by the one who deleted it or someone else: it is no deletion any more)
    if (!u.changes.some((c) => (c.kind === 'at' ? isDeleted(s.items, ownerOf(c.key)) : c.after === null && get(s, c.key) === null))) continue;
    if (changes.some((c) => !own.has(c) && c.before !== c.after && touches(s, u, c))) revive(s, u);
  }
  const later: (() => void)[] = [];
  const inList = movesThings(e.changes) ? listsOf(s) : new Map<string, string>();
  for (const raw1 of changes) {
    const ch = ownVersions(s, e, raw1);
    if (!ch) continue;
    const { key, kind } = ch, cur = get(s, key);
    const m = merge(key, kind, ch.before, cur, ch.after);
    const mineOrder = s.conflicts.find((c) => c.key === key && c.who === e.who && c.state === 'open' && c.kind === 'order');
    put(s, key, kind, m.value);
    if (m.value !== null && ch.after !== null) for (const { c, place } of ch.own) if (c.kind === 'part') { const { at, n } = follow(partKeys(kind, ch.after), partKeys(kind, m.value), place.at, place.n, alikeOf(kind)); c.place = { at, n }; }
    const make = (id: string, c: Omit<Conflict, 'id' | 'key' | 'who' | 'by' | 'entry' | 'state' | 'decisions'>): void => { s.conflicts.push({ id: `${e.id}|${key}${id}`, key, who: e.who, by: e.by, entry: e.id, state: 'open', decisions: [], ...c }); };
    const mineOpen = (c: Conflict): boolean => c.key === key && c.who === e.who && c.state === 'open';
    if (m.whole) { s.conflicts = s.conflicts.filter((c) => !(mineOpen(c) && c.kind === 'value')); make('', { kind: 'value', piece: kind, base: ch.before, other: ch.after }); }
    m.regions?.forEach((r, i) => {
      s.conflicts = s.conflicts.filter((c) => !(mineOpen(c) && c.place && c.place.at === r.at && c.place.n === r.kept.length));
      make(`|${i}`, { kind: 'part', base: JSON.stringify(r.base), kept: JSON.stringify(r.kept), other: JSON.stringify(r.other), place: { at: r.at, n: r.kept.length } });
    });
    if (mineOrder && cur !== null && m.value !== null) {
      const has = theirs(mineOrder, kind, cur), had = namesIn(kind, ch.before), there = namesIn(kind, has);
      // (put back by them: where their version has it, moved from there)
      const back = kind === 'order' && ch.before !== null ? namesIn(kind, ch.after).filter((id) => !had.includes(id) && there.includes(id)) : [];
      mineOrder.other = merge(key, kind, back.length ? putBack({ key, kind, before: has, after: null }, ch.before, new Set(back)) : ch.before, has, ch.after).value;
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
  settle(s, changes.map((c) => c.key));
  sweep(s, changes);
  // (put in one scheme by them and in another by someone else: it stays in the first)
  if (movesThings(e.changes)) for (const { id, key, was } of fixLists(s, undefined, (x, k) => inList.get(x) === k)) {
    if (!e.changes.some((c) => c.key === key && !namesIn('order', c.before).includes(id) && namesIn('order', c.after).includes(id))) continue;
    const open = s.conflicts.find((c) => c.key === key && c.who === e.who && c.state === 'open' && c.kind === 'order');
    if (open) { open.ids = [...new Set([...open.ids!, id])]; open.other = putBack({ key, kind: 'order', before: was, after: null }, open.other, new Set([id])); open.base = get(s, key); }
    else s.conflicts.push({ id: `${e.id}|${key}`, key, who: e.who, by: e.by, entry: e.id, state: 'open', decisions: [], kind: 'order', base: get(s, key), other: was, ids: [id] });
  }
  checkStructures(s, e);
  // (someone has since made the waiting version themselves: nothing is left to decide)
  s.conflicts = s.conflicts.filter((c) => !(c.state === 'open' && c.kind === 'value' && c.other === get(s, c.key)));
  s.conflicts = s.conflicts.filter((c) => !(c.state === 'open' && c.kind === 'deleted' && c.who !== e.who && c.changes!.every((x) => (x.kind === 'at' ? isDeleted(s.items, ownerOf(x.key)) : x.after !== null || x.kind === 'order' || x.kind === 'tree' || get(s, x.key) === null))));
  // (nothing is left of what it was about)
  const gone = (c: Conflict): boolean => c.changes!.some((x) => x.kind === 'at') && c.changes!.every((x) => x.kind !== 'at' || !s.items.has(x.key));
  s.conflicts = s.conflicts.filter((c) => c.state !== 'open' || (c.kind === 'deleted' && !gone(c)) || !ownerOf(c.key) || s.items.has(atKey(ownerOf(c.key))));
  s.entries.push(raw);
}

/** The project as one person sees it while they work: with their own versions where those wait. */
export function viewOf(s: State, who: string): Items {
  const mine = s.conflicts.filter((c) => c.who === who && c.state === 'open' && c.kind !== 'check');
  if (!mine.length) return s.items;
  const t = copy(s);
  // (parts of one text from its end, so that the places of the others still hold)
  for (const c of t.conflicts.filter((x) => mine.some((y) => y.id === x.id)).sort(fromEnd)) take(t, c);
  // (a version of a piece whose folder they deleted since)
  sweep(t, mine.flatMap((c) => c.changes ?? []));
  return t.items;
}

/** What taking some changes back does to the pieces as `who` has them now; `stuck`: pieces changed again since, left as they are. */
export function undoing(s: State, who: string, changes: readonly Change[]): { changes: Change[]; stuck: string[] } {
  const now = viewOf(s, who), t = { ...copy(s), items: new Map(now), conflicts: [] };
  const stuck = goBack(t, changes);
  return { changes: changesBetween(now, t.items), stuck };
}
