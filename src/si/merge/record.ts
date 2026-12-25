// What one person does to an SI project, as changes to its registers (engine.ts): a save, a
// decision, a step back, and putting the whole project back to an earlier version.

import { pushAll } from '../../io/min-max';
import { atKey, dec, enc, fileKeyOf, jsonText, jsonValue, ownerOf, pathOf, type Blobs, type BlobValue, type Items } from './items';
import { differences, filesOfForm, FIRST, flagIn, goesWith, gridOf, hasSeen, idOf, isEmptyList, isWhole, names, newState, NO_ID, replaces, replyIds, seqOf, splitAt, State, threadOf, type Change, type Conflict, type Decision, type Deletion, type Entry, type Put, type Ver, type View } from './engine';
import { compoundAnchor, parseAnchor } from '../flag-threads';
import { isByPlace } from '../ids';
import { parsePyJson } from '../pyjson';
import { SNAPSHOTS_DIR } from '../snapshot';
import { markOf } from '../table-ids';
import { BLANK, flagOf, HOLDERS, hashText, threadOn, inTrash, isByRow, isObj, LISTS, listsIn, oneText, placeOf, regOf, THREADS, TREE, WHOLE, type Reg } from './registers';
import { columnsOf, isEmptyCell, knownBy, placeAfter, rowsOf } from './tables';
import { alikeText, movedIn, splitText, stretches, type Alike } from './values';

/** What an entry does, before it is one. */
export interface Draft { changes: Change[]; deletions: Deletion[] }
const refOf = (v: Ver | undefined): string | undefined => (v?.value ? v.value.slice(v.value.indexOf('|') + 1) : undefined);
const isThere = (r: Reg, v: string | null): boolean => v !== null && (r.type !== 'in' || !inTrash(placeOf(v)));
/** Whether what a register's parts are in goes when it is `want` instead of `cur`: a folder, a file (or what kind it is), a row or column, a thread, a list. */
export function drops(r: Reg, cur: string | null, want: string | null): boolean {
  if (cur === null || cur === want) return false;
  if (r.type === 'in' || r.type === 'row' || r.type === 'col') return isThere(r, cur) && !isThere(r, want);
  if (r.type === 'file') return want === null || cur === 'text' || cur === 'json';
  return r.type === 'value' && (WHOLE.has(cur) || (HOLDERS.includes(cur) && want !== null));
}
/** What a register is a part of, from the row or list it is in to the folders around it (a folder, file, row or list is one of its own too). */
export function holdersOf(view: View, key: string): Set<string> {
  const r = regOf(key)!, out = new Set<string>();
  if (r.type === 'cell') out.add(`${r.item}@r/${r.part}`).add(`${r.item}@c/${r.col}`);
  if (r.type === 'pos' && r.part) out.add(r.of!);
  if (r.item.includes('#')) for (let k = r.item; k.length > r.file.length + 1; k = k.slice(0, Math.max(k.lastIndexOf('/'), r.file.length + 1))) out.add(k);
  if (r.file) out.add(`${r.file}@file`);
  for (let up = r.owner, n = 0; up && n < 99; n++) { out.add(`${up}@in`); const at = view.shown(`${up}@in`)?.value; up = at ? placeOf(at).up : ''; }
  return out;
}
/** The versions nobody replaced, also the ones that count for nothing now. */
const FLAGS_FILE = ':chemweave-flags.json';
/** The project's comments file and what every one of them has. */
const COMMENTS: ReadonlySet<string> = new Set(['@file', '#', '#/version', '#/threads', '#/notes'].map((x) => FLAGS_FILE + x));
function loose(s: State, key: string): Ver[] {
  const out: Ver[] = [], all = s.versions(key), gone = new Set<Ver>();
  for (let i = all.length - 1; i >= 0; i--) {
    const v = all[i];
    if (!v.undo && !gone.has(v)) out.unshift(v);
    if (v.undo) continue;
    for (const left = [...v.over]; left.length;) { const x = left.pop()!; if (gone.has(x)) continue; gone.add(x); pushAll(left, x.over); }
  }
  return out;
}

/** Whether a version of a file says what is in it (a text or JSON file's is in its paragraphs and values). */
const isBlobbed = (v: Ver): boolean => v.reg.type === 'file' && !!v.value?.startsWith('[');

class Writer {
  changes = new Map<string, Change>();
  deletions: Deletion[] = [];
  readonly all: View;
  /** What others changed in things they deleted, and that they don't have before them: that is not replaced by what they make there anew. */
  readonly unseen: Set<Ver>;
  /** What others say of a reference that is one with theirs, and that waits. */
  readonly clash: Set<Ver>;
  constructor(readonly s: State, readonly view: View) {
    this.all = s.view(null);
    this.clash = new Set([...s.aliases.values()].flatMap((l) => view.reference(l)?.clash ?? []));
    this.unseen = new Set(s.groups.flatMap((g) => (g.contested && g.kind === 'file' && g.entry.who === view.who && g.of.some((v) => view.shown(v.key) === v) ? g.touches : [])));
  }
  /** Put a value in a register, in place of the versions of it that were before them. */
  write(key: string, after: string | null, more: Partial<Change> = {}): void {
    const r = regOf(key);
    if (!r) throw new Error(`Not a register: ${key}`);
    let over: Ver[];
    const container = r.type === 'in' || r.type === 'file' || r.type === 'row' || r.type === 'col';
    const shown = this.view.shown(key);
    if (more.over) over = [];
    // (a file's contents: only the ones they had, whether it is taken out, put back or changed)
    else if (r.type === 'file') over = loose(this.s, key).filter((v) => !isBlobbed(v) || v.value === shown?.value || (after !== null && v.value === after)).filter((v) => after === null || !this.unseen.has(v));
    else if (container && (!isThere(r, after) || !isThere(r, shown?.value ?? null))) over = loose(this.s, key);
    else {
      const now = this.view.val(key);
      // (nobody is asked about these: what is said last is it, except of another comment than theirs)
      const all = FIRST.has(r.type) && r.type !== 'resolved', same = (v: Ver): boolean => r.type === 'resolved' && !!v.value && !!shown?.value && flagIn(v.value) === flagIn(shown.value);
      over = this.view.heads(key).filter((v) => all || same(v) || !shown || v.value === shown.value || (now !== null && v.value === now));
      // (there again: also in place of what waited to take it out)
      if (r.type === 'value' && after !== null && !shown?.value) over = [...over, ...loose(this.s, key).filter((v) => v.value === null && !over.includes(v))];
      if (!container) over = over.filter((v) => !this.unseen.has(v) && !this.clash.has(v));
      if (r.type === 'pos' && !r.file) {
        // (a place in a list it was not in before them says nothing to them)
        const at = this.view.shown(`${r.owner}@in`)?.value, list = at ? placeOf(at).list : null;
        for (const v of this.view.heads(key)) if (!over.includes(v) && v.value?.slice(0, v.value.indexOf('|')) !== list) over.push(v);
      }
    }
    this.changes.set(key, { key, after, over: over.map(idOf), ...more });
  }
  get draft(): Draft { return { changes: [...this.changes.values()], deletions: this.deletions }; }
}

/** What someone changed: `now` is the project as they have it. */
export function changesOf(s: State, who: string, now: Items): Draft {
  const view = s.view(who), w = new Writer(s, view), ord = s.entries.length;
  // (a new row or an empty line says nothing by which two could be one: two people's are two)
  const own = `${who} ${ord}`;
  const formIn = (items: Items): Map<string, string> => { const m = new Map<string, string>(); for (const [k, it] of items) { const f = fileKeyOf(k); if (f) m.set(f, it.kind === 'blob' ? it.value : it.kind === 'text' ? 'text' : 'json'); } return m; };
  const forms = formIn(now), shownForms = formIn(view.items);
  // what comes back is what it was, changed
  const back = new Map<string, string>();
  for (const k of now.keys()) if (k.endsWith('@at') && !view.items.has(k)) { const id = ownerOf(k); if (s.owned(id).length) back.set(id, ''); }
  for (const [f, form] of forms) if (shownForms.get(f) !== form && s.file(f)) back.set(f, form);
  const base = back.size ? view.build(back) : view.items;
  const changed = differences(base, now);

  // folders, and the lists they are in
  const lists = listsIn(now), shownLists = view.lists(), listOf = new Map<string, string>();
  const spaceOf = (id: string, list: string): string => (id.startsWith('s-') ? `tree/${list}` : list);
  for (const [space, ids] of shownLists) for (const id of ids) listOf.set(id, space.startsWith('tree/') ? space.slice(5) : space);
  const gone = new Set<string>();
  for (const [k, it] of now) {
    if (it.kind !== 'at') continue;
    const id = ownerOf(k), { dir, name } = splitAt(it.value), to = `${dir}|${lists.list.get(id) ?? '-'}`;
    const at = view.shown(`${id}@in`)?.value, p = at ? placeOf(at) : null;
    if (!p || !view.items.has(k) || `${p.up}:${p.dir}|${listOf.get(id) ?? '-'}` !== to) w.write(`${id}@in`, to);
    if ((view.shown(`${id}@name`)?.value ?? null) !== name) w.write(`${id}@name`, name);
    const node = lists.nodes.get(id) ?? null;
    if (id.startsWith('s-') && view.val(`${id}@node`) !== node) w.write(`${id}@node`, node);
  }
  for (const [k, it] of view.items) if (it.kind === 'at' && !now.has(k)) { gone.add(ownerOf(k)); w.write(k.replace(/@at$/, '@in'), null); }
  /** Things with IDs of their own in a list, as they are ordered now. */
  const arrange = (space: string, had: readonly string[], keys: readonly string[], refIn: (key: string) => string | undefined, put: (key: string, ref: string, at: [string, 'L' | 'R']) => void): void => {
    const tree = s.tree(space), refs = new Map<string, string>();
    for (const k of keys) { const r = refIn(k); if (r !== undefined) refs.set(k, r); }
    const placed = keys.filter((k) => refs.has(k)).sort((a, b) => tree.at(refs.get(a)) - tree.at(refs.get(b)));
    if (had.length === keys.length && had.every((k, i) => k === keys[i])) return;
    const moved = movedIn(placed, keys);
    let prev = '';
    for (const k of keys) {
      if (refs.has(k) && !moved.has(k)) { prev = refs.get(k)!; continue; }
      prev = hang(space, prev, k, (ref, at) => put(k, ref, at));
    }
  };
  /** A new node after another one. */
  const hang = (space: string, prev: string, what: string, put: (ref: string, at: [string, 'L' | 'R']) => void): string => {
    const tree = s.tree(space), { parent, side } = tree.after(prev), said = [space, parent, side, what];
    // (it was there before, and others came between since: that place is another one)
    let ref = `n${hashText(JSON.stringify(said))}`;
    for (let salt = 1; tree.has(ref); salt++) ref = `n${hashText(JSON.stringify([...said, salt]))}`;
    tree.add(ref, parent, side, ord);
    put(ref, [parent, side]);
    return ref;
  };
  for (const [list, ids] of lists.orders) {
    for (const group of [ids.filter((x) => x.startsWith('s-')), ids.filter((x) => !x.startsWith('s-'))]) {
      if (!group.length) continue;
      const space = spaceOf(group[0], list);
      arrange(space, shownLists.get(space) ?? [], group, (id) => {
        const here = view.heads(`${id}@pos`).filter((v) => v.value?.slice(0, v.value.indexOf('|')) === list);
        return refOf(here.filter((v) => v.entry?.who === who).at(-1) ?? here[0]);
      }, (id, ref, at) => {
        w.write(`${id}@pos`, `${list}|${ref}`, { at });
        // (it says another list, that is gone: from now on it is in this one)
        const was = view.shown(`${id}@in`)?.value;
        if (was && placeOf(was).list !== list && !w.changes.has(`${id}@in`)) w.write(`${id}@in`, `${splitAt(now.get(atKey(id))!.value).dir}|${list}`);
      });
    }
  }

  // files
  const dropped: string[] = [];
  for (const [f, form] of forms) {
    const had = view.form(f);
    if (had === form) continue;
    w.write(`${f}@file`, form);
    // (or did before: someone may not know yet)
    const known = s.file(f);
    if (known && known.paras.length + known.values.length > 0 && s.versions(`${f}@file`).some((v) => v.value !== null && v.value !== form)) w.deletions.push({ of: [`${f}@file`], with: [], ids: [] });
  }
  for (const f of shownForms.keys()) if (!forms.has(f)) {
    const id = ownerOf(`${f}#`);
    if (id && gone.has(id)) continue;
    w.write(`${f}@file`, null);
    dropped.push(f);
  }

  // what is in them
  /** Texts without IDs: which became which is told once, here. */
  const align = (space: string, had: readonly { key: string; text: string }[], after: readonly string[], alike: Alike | undefined, change: (key: string, i: number) => void, make: (id: string, i: number) => string, remove: (key: string) => void, idBy: (i: number) => string | null = () => null, asOne = true, known?: readonly (number | null)[], called?: readonly string[], placed?: (isOut: (i: number) => boolean) => (at: number, i: number) => number): (string | null)[] => {
    const from = had.map((x) => x.text), kept = new Array<string | null>(after.length).fill(null), out: number[] = [], instead = new Map<number, string>();
    if (known) { const there = new Set(known); known.forEach((i, j) => { if (i !== null) kept[j] = had[i].key; }); had.forEach((_, i) => { if (!there.has(i)) out.push(i); }); }
    else for (const x of stretches(from, after, alike)) {
      const n = x.b1 - x.b0, m = x.x1 - x.x0;
      // (what is written in place of something, one after the other: two people's are two versions of each, not one after the other's)
      if (asOne && from.slice(x.b0, x.b1).some((t) => t.trim())) for (let j = x.x0; j < x.x1; j++) instead.set(j, `instead ${had[x.b0].key} ${j - x.x0}`);
      if (n === 1 && m === 1 && fits(from[x.b0], after[x.x0])) kept[x.x0] = had[x.b0].key; else for (let i = x.b0, j = x.x0; i < x.b1; i++, j++) {
        // (written anew as more or fewer: still what became of it, so that two people's are two versions of it)
        if (asOne && j < x.x1 && from[i].trim() && fits(from[i], after[j])) kept[j] = had[i].key; else out.push(i);
      }
    }
    // (taken out in one place and put in another)
    const moved = known ? movedIn(had.map((x) => x.key), kept.filter((k) => k !== null)) : new Set<string>();
    for (const i of out) {
      const j = from[i].trim() && !known ? after.findIndex((t, k) => !kept[k] && t === from[i]) : -1;
      if (j < 0) { remove(had[i].key); continue; }
      kept[j] = had[i].key; moved.add(had[i].key);
    }
    let prev = '', last = -1;
    const isOut = new Set(out), whereTo = placed && out.length ? placed((i) => isOut.has(i)) : null;
    after.forEach((t, i) => {
      const key = kept[i], ref = key && !moved.has(key) ? refOf(view.shown(`${key}@pos`)) : undefined;
      if (whereTo) {
        // (after rows that are taken out, that would be read as its own if they stay)
        if (ref) last = known![i]!; else { const at = whereTo(last, i), past = at > last ? refOf(view.shown(`${had[at].key}@pos`)) : undefined; if (past) { prev = past; last = at; } }
      }
      if (key && ref) { prev = ref; if (had.find((x) => x.key === key)!.text !== t) change(key, i); return; }
      if (key) { prev = hang(space, prev, key, (r, at) => w.write(`${key}@pos`, r, { at })); if (had.find((x) => x.key === key)!.text !== t) change(key, i); return; }
      // (it has a name of its own, also when it was there before)
      if (called) { const was = make(called[i], i); prev = hang(space, prev, was, (r, at) => w.write(`${was}@pos`, r, { at })); kept[i] = was; return; }
      const tree = s.tree(space), { parent, side } = tree.after(prev);
      const by = idBy(i) ?? instead.get(i) ?? null, said = [space, parent, side, by ?? t, ...(by ?? t.trim() ? [] : [own])];
      let id = hashText(JSON.stringify(said));
      for (let salt = 1; used.has(`${space}/${id}`) || view.val(`${space}/${id}`) !== null; salt++) id = hashText(JSON.stringify([...said, salt]));
      used.add(`${space}/${id}`);
      tree.add(`n${id}`, parent, side, ord);
      const made = make(id, i);
      w.write(`${made}@pos`, `n${id}`, { at: [parent, side] });
      kept[i] = made;
      prev = `n${id}`;
    });
    return kept;
  };
  const used = new Set<string>();
  const text = (f: string, t: string): void => {
    if (isWhole(f)) { if (view.val(`${f}@p/w`) !== t) w.write(`${f}@p/w`, t); return; }
    const l = splitText(t), had = view.there(s.file(f)?.paras).map((key) => ({ key, text: view.val(key)! }));
    align(`${f}@p`, had, l, alikeText, (key, i) => w.write(key, l[i]), (id, i) => { w.write(`${f}@p/${id}`, l[i]); return `${f}@p/${id}`; }, (key) => w.write(key, null),
      // (a text begun: its first paragraph is the one of everyone who begins it, so that two first texts are not put in one)
      (i) => (had.length ? null : `first ${i}`));
  };
  const lines = (item: string, list: readonly unknown[]): void => {
    const l = list.map((_, i) => oneText(list, i));
    if (isByRow(item)) {
      const keys = new Set([...(s.file(fileKeyOf(item))?.parts.get(item)?.line ?? []), ...l.map((_, i) => `${item}@l/${i}`)]);
      for (const key of keys) {
        const i = Number(regOf(key)?.part ?? NaN), want = l[i] ?? null, is = view.val(key);
        // (an empty row only because of the ones after it says nothing)
        if (want !== is && !(is === null && want === NO_ID && i < l.length - 1)) w.write(key, want);
      }
      return;
    }
    const had = view.there(s.file(fileKeyOf(item))?.parts.get(item)?.line).map((key) => ({ key, text: view.val(key)! }));
    align(`${item}@l`, had, l, undefined, (key, i) => w.write(key, l[i]), (id, i) => { w.write(`${item}@l/${id}`, l[i]); return `${item}@l/${id}`; }, (key) => w.write(key, null));
  };
  const thread = (item: string, t: NonNullable<ReturnType<typeof threadOf>>): void => {
    const keys = replyIds(t.replies).map((id) => `${item}@y/${id}`), had = view.there(s.file(fileKeyOf(item))?.parts.get(item)?.reply);
    keys.forEach((k, i) => { if (view.val(k) !== t.replies[i]) w.write(k, t.replies[i]); });
    for (const k of had) if (!keys.includes(k)) w.write(k, null);
    arrange(`${item}@y`, had, keys, (k) => refOf(view.shown(`${k}@pos`)), (k, ref, at) => w.write(`${k}@pos`, ref, { at }));
    for (const part of ['resolved', 'rest'] as const) if (view.val(`${item}@${part}`) !== t[part]) w.write(`${item}@${part}`, t[part]);
  };
  const table = (item: string, t: string): void => {
    const g = gridOf(t)!, cur = view.grid(item);
    // (last columns with nothing at all in them are not in the file: they aren't taken out of it either)
    while (cur.cols.length && view.val(cur.cols.at(-1)!) === '-' && cur.cells.every((r) => r.at(-1) === '-')) { cur.cols.pop(); for (const r of cur.cells) r.pop(); }
    if (view.val(`${item}@cols`) !== g.head) w.write(`${item}@cols`, g.head);
    // its columns
    const headRows = (v: string | undefined): number => { const x = v === undefined ? 1 : Number(jsonValue(v).v); return Number.isFinite(x) ? Math.max(0, Math.floor(x)) : 1; }, at = item.replace(/rows$/, 'header_rows');
    const heads = [headRows(view.items.get(at)?.value), headRows(now.get(at)?.value)] as const;
    const parts = s.file(fileKeyOf(item))?.parts.get(item), partsOf = (keys: readonly string[]): string[] => keys.map((k) => regOf(k)!.part!);
    // what they are called: in the table; or by place, in one that nobody has. (One numbered by place that the history doesn't know: another program had changed it, and that says nothing)
    let ids = g.ids;
    if (!parts?.row?.length && !parts?.col?.length) ids ??= { rows: g.rows.map((_, i) => String(i)), cols: g.cols.map((_, i) => String(i)) };
    else if (ids?.from !== undefined && !s.isNumberedAs(item, ids) && !(isByPlace({ rows: partsOf(cur.rows), cols: partsOf(cur.cols) }) && ids.from === markOf(cur.cells))) ids = null;
    const colIds = ids?.cols, colKeys: (string | null)[] = colIds ? colIds.map((x) => (cur.cols.includes(`${item}@c/${x}`) ? `${item}@c/${x}` : null)) : columnsOf(cur.cells, g.rows, cur.cols.length, g.cols.length, heads).map((i) => (i === null ? null : cur.cols[i]));
    const column = (key: string): number => cur.cols.indexOf(key);
    const movedCols = movedIn(cur.cols, colKeys.filter((k) => k !== null));
    let prev = '';
    const oldCols = colKeys.map((k) => (k ? column(k) : -1));
    colKeys.forEach((k, j) => {
      if (k && movedCols.has(k)) prev = hang(`${item}@c`, prev, k, (ref, at) => w.write(`${k}@pos`, ref, { at }));
      else if (k) prev = refOf(view.shown(`${k}@pos`)) ?? prev;
      if (k) { if (view.val(k) !== g.cols[j]) w.write(k, g.cols[j]); return; }
      if (colIds) {
        const own = (colKeys[j] = `${item}@c/${colIds[j]}`);
        w.write(own, g.cols[j]); prev = hang(`${item}@c`, prev, own, (ref, at) => w.write(`${own}@pos`, ref, { at }));
        return;
      }
      const { parent, side } = s.tree(`${item}@c`).after(prev), id = hashText(JSON.stringify([item, 'c', parent, side, g.cols[j], g.rows.map((r) => r[j]), own]));
      s.tree(`${item}@c`).add(`n${id}`, parent, side, ord);
      const key = (colKeys[j] = `${item}@c/${id}`);
      w.write(key, g.cols[j]); w.write(`${key}@pos`, `n${id}`, { at: [parent, side] });
      prev = `n${id}`;
    });
    const outs = new Map<string, Deletion>(), takeOut = (k: string, more: Partial<Deletion> = {}): void => { const d = { of: [k], with: [], ids: [], ...more }; w.write(k, null); w.deletions.push(d); outs.set(k, d); };
    for (const k of cur.cols) if (!colKeys.includes(k)) takeOut(k);
    // its rows, by the columns there were
    const text = (r: readonly string[], of: readonly number[]): string => JSON.stringify(of.map((i) => r[i])), both = oldCols.flatMap((i, j) => (i < 0 ? [] : [[i, j] as const]));
    const had = cur.rows.map((key, i) => ({ key, text: text(cur.cells[i], both.map((x) => x[0])) })), after = g.rows.map((r) => text(r, both.map((x) => x[1])));
    const rowAt = new Map(cur.rows.map((k, i) => [k, i]));
    const rowIds = ids?.rows, rows = rowIds ? rowIds.map((x) => rowAt.get(`${item}@r/${x}`) ?? null) : rowsOf(cur.cells, g.rows, oldCols.map((i) => (i < 0 ? null : i)), heads);
    const known = new Map<string, string[]>(), thereNow = new Set(oldCols);
    let byWhat: ReturnType<typeof knownBy> | null = null;
    const rowKeys = align(`${item}@r`, had, after, undefined, () => undefined, (id) => { w.write(`${item}@r/${id}`, '1'); return `${item}@r/${id}`; }, (key) => { byWhat ??= knownBy(cur.cells, heads[0], (c) => thereNow.has(c)); const { about, rows: l, cols } = byWhat(rowAt.get(key)!); takeOut(key, about.length ? { about } : {}); known.set(key, [...l.map((i) => cur.rows[i]), ...cols.map((c) => cur.cols[c])]); }, (i) => `${own} ${after[i]}`, false, rows, rowIds,
      rowIds ? undefined : (isOut) => placeAfter(cur.cells, g.rows, oldCols.map((i) => (i < 0 ? null : i)), heads, isOut));
    // (rows told by what they say, that are others now: what they were known by, and went as well, stays as long as they do)
    if (!rowIds) for (const [key, l] of known) for (const k of l) { const d = outs.get(k); if (d) (d.names ??= []).push(key); }
    rowKeys.forEach((rk, i) => colKeys.forEach((ck, j) => {
      const key = `${item}@x/${regOf(rk!)!.part}/${regOf(ck!)!.part}`, r = rowAt.get(rk!) ?? -1, c = oldCols[j];
      const was = r >= 0 && c >= 0 ? cur.cells[r][c] : (view.val(key) ?? BLANK);
      if (g.rows[i][j] !== was) w.write(key, g.rows[i][j]);
    }));
  };
  /** Whether something was a holder once. */
  const held = (item: string): boolean => { const f = s.file(fileKeyOf(item)); return !!f?.parts.has(item) || !!f?.kids.has(item); };
  /** One JSON piece: what kind of holder it is, and what is in it. */
  const piece = (item: string): void => {
    const it = now.get(item), cur = view.val(item);
    const want = now.has(`${item}@order`) ? '@list' : now.has(`${item}@obj`) ? '@obj' : !it ? null
      : it.kind === 'order' && LISTS.test(item) ? '@order' : it.kind === 'tree' && item === TREE ? '@tree' : it.kind === 'lines' ? '@lines'
      : it.kind === 'rows' && gridOf(it.value) ? '@rows' : it.kind === 'thread' && threadOf(it.value) ? '@thread' : isEmptyList(it.value) ? '@list'
      : it.kind === 'order' ? jsonText({}, pathOf(item).at(-1) ?? '', JSON.parse(it.value)) : it.value;
    if (want !== cur) {
      w.write(item, want);
      if (cur && (drops(regOf(item)!, cur, want) || held(item))) w.deletions.push({ of: [item], with: [], ids: [] });
    }
    if (!it) { if (want === '@list') order(item); return; }
    if (want === '@lines') lines(item, jsonValue(it.value).v as unknown[]);
    else if (want === '@rows') table(item, it.value);
    else if (want === '@thread') thread(item, threadOf(it.value)!);
  };
  const order = (item: string): void => {
    const keys = (JSON.parse(now.get(`${item}@order`)!.value) as string[]).map((id) => `${item}/${enc(id)}`);
    arrange(item, view.there(s.file(fileKeyOf(item))?.kids.get(item)), keys, (k) => refOf(view.shown(`${k}@pos`)), (k, ref, at) => w.write(`${k}@pos`, ref, { at }));
  };
  const done = new Set<string>();
  for (const key of changed) {
    const f = fileKeyOf(key);
    if (!f || !forms.has(f)) continue;
    const it = now.get(key) ?? base.get(key)!;
    if (it.kind === 'blob') continue;
    if (forms.get(f) === 'text') { if (it.kind === 'text' && now.has(key)) text(f, it.value); continue; }
    if (it.kind === 'text') continue;
    const item = key.replace(/@(order|obj)$/, '');
    if (!done.has(item)) { done.add(item); piece(item); }
  }
  // (what comes back as they had it: what others moved into it meanwhile, which they did not see, waits beside that)
  const isBack = (key: string): boolean => { const c = w.changes.get(key); return !!c && c.after !== null && !inTrash(placeOf(c.after)); };
  for (const g of s.groups) if (g.contested && g.kind === 'folder' && g.entry.who === who && g.of.some((v) => isBack(v.key))) for (const v of g.touches) {
    const has = view.shown(v.key);
    if (v.reg.type === 'in' && !w.changes.has(v.key) && now.has(atKey(v.reg.owner)) && has && has !== v && view.isHidden(v)) w.write(v.key, has.value);
  }
  withThreads(w);
  // (a thread begun again under a comment they had taken out with it, and that is there all the same: so it is)
  for (const g of s.groups) if (g.contested && g.entry.who === who) for (const v of g.of) {
    if (!(w.changes.get(v.key)?.after ?? null) || !v.key.startsWith(':chemweave-flags.json#/threads/')) continue;
    const at = flagOf(v.key), has = view.val(at);
    if (has !== null && !w.changes.has(at)) for (const x of g.with) if (x.key === at) w.write(at, has, { over: [...new Set([...view.heads(at).filter((y) => y.value === has), x])].map(idOf) });
  }
  together(w, now, view, gone, dropped);
  mergedReferences(w);
  for (const c of w.changes.values()) { const on = c.after === null ? undefined : goesWith(view, c.key); if (on) c.on = withNew(w, c.key, on); }
  return w.draft;
}

/** Whether someone else's comment is in the same place as one that is taken out, waiting beside it: that one stays. */
function hasOther(w: Writer, c: Change): boolean {
  return [...w.view.heads(c.key), ...w.all.heads(c.key)].some((v) => v.value !== null && idOf(v) !== c.undo && !c.over.includes(idOf(v)) && !!v.entry && v.entry.who !== w.view.who);
}
/** A comment that is taken out goes with its thread, also with one that someone is just beginning. */
function withThreads(w: Writer): void {
  for (const c of [...w.changes.values()]) {
    const on = c.after === null ? threadOn(c.key) : null;
    // (taking back a change of it, or that it was taken out, takes nothing out)
    const was = c.undo === undefined ? undefined : w.s.version(c.key, c.undo);
    // (someone else's comment that waits there is shown then, and what it has with it)
    if (!on || hasOther(w, c) || w.changes.has(on) || w.view.val(on) !== null || (was && (was.value === null || was.over.some((o) => o.value !== null)))) continue;
    // (one they had deleted before, which waits for an answer, waits still)
    const before = w.view.shown(on)?.group, waits = !!before?.contested && before.entry.who === w.view.who;
    w.write(on, null); w.deletions.push({ of: [on], with: [c.key], ids: [], ...(waits ? { waits } : {}) });
  }
}

/** Two paragraphs with different tables, figures… in them are not one, changed. */
function fits(a: string, b: string): boolean { const m = (t: string): string => /^!\w+\{([^}]*)\}/.exec(t)?.[1] ?? ''; return m(a) === m(b); }

/** What was deleted together, and what went with it: its copy in the Trash, and what says it is there. */
function together(w: Writer, now: Items, view: View, gone: ReadonlySet<string>, dropped: readonly string[]): void {
  const trashOf = (key: string): string | null => /^:trash\/([^/]+)\//.exec(key)?.[1] ?? null;
  const inEntry = new Map<string, string[]>();
  for (const key of w.changes.keys()) { const e = trashOf(key); if (e) inEntry.set(e, [...(inEntry.get(e) ?? []), key]); }
  const folders = new Map<string, string[]>();
  const add = (k: string, id: string): void => { folders.set(k, [...(folders.get(k) ?? []), id]); };
  for (const c of w.changes.values()) {
    const r = regOf(c.key)!;
    if (r.type !== 'in') continue;
    const at = view.shown(c.key)?.value;
    if (c.after === null) {
      let root = r.owner;
      for (let up = at ? placeOf(at).up : '', n = 0; up && gone.has(up) && n < 99; n++, up = placeOf(view.shown(`${up}@in`)!.value!).up) root = up;
      add(`gone ${root}`, r.owner);
    } else if (inTrash(placeOf(c.after))) add(`trash ${placeOf(c.after).dir.split('/')[1]}`, r.owner);
  }
  for (const [name, ids] of folders) {
    // (what they deleted before and everyone else still has in it goes too)
    for (const id of inside(w, now, ids)) if (view.where(id) === 'gone' && !w.changes.has(`${id}@in`)) { w.write(`${id}@in`, null); ids.push(id); }
    // (the same for what they put in the Trash by itself: it stays there as they have it)
    const own: string[] = [];
    for (const g of w.s.groups) if (g.contested && g.kind === 'folder' && g.entry.who === view.who && !w.all.isQuiet(g) && g.of.some((v) => view.where(v.reg.owner) === 'trash') && inside(w, now, ids).some((id) => g.of.some((v) => v.reg.owner === id))) for (const v of [...g.of, ...g.with]) {
      if (w.changes.has(v.key) || v.undo || view.shown(v.key) !== v || v.value === null) continue;
      w.write(v.key, v.value);
      if (v.reg.type === 'in') ids.push(v.reg.owner); else own.push(v.key);
    }
    const e = name.startsWith('trash ') ? name.slice(6) : null, from = new Set(ids.flatMap((id) => { const at = view.shown(`${id}@in`)?.value, p = at ? placeOf(at) : null; return p && inTrash(p) ? [p.dir.split('/')[1]] : []; }));
    w.deletions.push({ of: ids.map((id) => `${id}@in`), with: [...new Set([...(e ? (inEntry.get(e) ?? []) : []), ...own, ...[...from].flatMap((x) => inEntry.get(x) ?? [])])], ids: inside(w, now, ids) });
  }
  // files, each with the entry of the Trash that has it
  const left = new Set(dropped.filter((f) => !trashOf(f))), groups: { files: string[]; entry: string | null }[] = [];
  const contents = (f: string): string => { const x = view.form(f) === null ? w.all : view, form = x.form(f); return form === 'text' ? x.text(f) : (form ?? ''); }, formOf = (f: string): string | null => view.form(f) ?? w.all.form(f);
  for (const [e, keys] of inEntry) {
    const files = keys.filter((k) => k.endsWith('@file') && w.changes.get(k)!.after !== null).map((k) => k.slice(0, -5)).filter((f) => !f.endsWith('/entry.json'));
    const got: string[] = [];
    for (const t of files) {
      const name = filesOfForm(t, now.get(t)?.kind === 'blob' ? now.get(t)!.value : 'text')[0];
      const from = [...left].filter((f) => filesOfForm(f, formOf(f)).includes(name)), same = now.get(t)?.value ?? '';
      const f = from.find((x) => contents(x) === same) ?? from[0];
      if (f) { left.delete(f); got.push(f); }
    }
    if (got.length) groups.push({ files: got, entry: e });
  }
  for (const f of left) groups.push({ files: [f], entry: null });
  for (const { files, entry } of groups) w.deletions.push({ of: files.map((f) => `${f}@file`), with: [...(entry ? inEntry.get(entry)! : []), ...files.flatMap((f) => naming(w, view, f, (c) => c.after === null))], ids: [] });
  // (still waiting, as what they deleted of it before does)
  for (const d of w.deletions) if (d.of.some((k) => { const v = view.shown(k); return !!v?.group?.contested && v.group.entry.who === view.who; })) d.waits = true;
  // a thread, with the flag it is about (as long as the thread waits, the flag that waited beside theirs does too)
  for (const d of w.deletions) {
    // (all of them, when their file is)
    if (d.of.includes(`${FLAGS_FILE}@file`)) for (const c of w.changes.values()) if (c.after === null && c.undo === undefined && threadOn(c.key) && !d.with.includes(c.key) && !hasOther(w, c)) d.with.push(c.key);
    const r = regOf(d.of[0])!;
    if (!r.item.startsWith(':chemweave-flags.json#/threads/')) continue;
    const flag = flagOf(r.item);
    if (w.changes.get(flag)?.after === null && !d.with.includes(flag)) d.with.push(flag);
  }
}
/** The changes of the entries of lists, and paragraphs, that say a file is there. */
function naming(w: Writer, view: View, file: string, which: (c: Change) => boolean): string[] {
  const owner = ownerOf(`${file}#`), all = filesOfForm(file, view.form(file) ?? w.all.form(file) ?? w.changes.get(`${file}@file`)?.after ?? null), stems = all.map((n) => n.replace(/\.[^.]*$/, ''));
  return [...w.changes.values()].filter((c) => {
    const r = regOf(c.key)!;
    if (r.owner !== owner || !which(c)) return false;
    const t = view.val(c.key) ?? w.all.val(c.key) ?? c.after ?? '';
    if (r.type === 'para') return stems.some((x) => t.includes(`{${x}}`));
    if (r.type !== 'value' || !r.item.includes('/')) return false;
    const last = pathOf(c.key).at(-1)!;
    return stems.includes(last) || all.includes(last) || all.some((n) => names(t, n)) || stems.some((x) => t.includes(`"${x}"`));
  }).map((c) => c.key);
}
/** Everything in some folders, as the one who deletes them has it or as everyone does. */
function inside(w: Writer, now: Items | null, ids: readonly string[]): string[] {
  const out = new Set(ids);
  for (const view of [w.view, w.all]) for (let more = true; more;) {
    more = false;
    for (const id of w.s.owners()) {
      if (!id || out.has(id)) continue;
      const at = view.shown(`${id}@in`)?.value;
      if (!at || !out.has(placeOf(at).up)) continue;
      // (taken out of it in the same save)
      const to = w.changes.get(`${id}@in`)?.after;
      if (now && to && !out.has(placeOf(to).up)) continue;
      out.add(id); more = true;
    }
  }
  return [...out].sort();
}
/** Several references that are one, changed: that is the only one from now on (what one of them says otherwise still waits). */
function mergedReferences(w: Writer): void {
  for (const [lead, all] of w.s.aliases) {
    if (!w.changes.has(lead)) continue;
    // (taken out: all of them, but for what one says otherwise, which waits)
    if (w.changes.get(lead)!.after === null) { for (const k of all.slice(1)) if (w.view.shown(k)?.value?.startsWith('{')) w.write(k, null); continue; }
    const waits = new Set(w.view.reference(all)?.clash.map((v) => v.key));
    for (const k of all.slice(1)) if (!waits.has(k) && w.view.shown(k)?.value?.startsWith('{')) w.write(k, `=${dec(lead.slice(lead.indexOf('/') + 1))}`);
  }
}
/** What a structure goes with, counting what is saved with it. */
function withNew(w: Writer, key: string, on: string[]): string[] {
  const id = ownerOf(key);
  if (key !== `${id}:structure.*@file`) return on;
  return on.filter((x) => !w.changes.has(x.slice(0, x.lastIndexOf(' '))));
}

/** A decision about a conflict, with what it does. */
export type DecisionDraft = Decision & Draft;
export function decisionOn(s: State, c: Conflict, choice: 'accept' | 'reject', note = ''): DecisionDraft {
  const all = s.view(null), w = new Writer(s, all);
  const { state, decisions: _, ...was } = c;
  const puts = c[choice], both = [...c.accept, ...c.reject];
  const valueOf = ([key, entry, text]: Put): string | null => (text !== undefined ? text : entry === null ? null : (s.version(key, entry)?.value ?? null));
  const decided = (v: Ver): boolean => !!v.entry?.decisions?.some((d) => d.conflict === c.id);
  // (what they decided about: other changes to the same thing still wait)
  const named = new Set([...all.reference(s.aliases.get(c.key) ?? [])?.of ?? [], ...both.flatMap(([k, e]) => (e === null ? [] : s.version(k, e) ?? []))]);
  const isContainer = (key: string): boolean => { const r = regOf(key)!; return ['in', 'file', 'row', 'col'].includes(r.type) || WHOLE.has(all.val(key) ?? ''); };
  const deletion = both.some((p) => { const r = regOf(p[0])!; return isContainer(p[0]) && !isThere(r, valueOf(p)); }) || c.kind === 'deleted' || c.id.endsWith('|deleted');
  // (one of several who typed in a deleted row or column lets theirs go: it stays for the others until they do)
  const [row] = c.id.split('+'), isRow = c.id.includes('+') && c.id.endsWith('|deleted') && regOf(both[0]?.[0] ?? '')?.type.match(/^(row|col)$/);
  if (isRow && choice === 'reject' && s.conflicts.some((x) => x.state === 'open' && x.id !== c.id && x.id.startsWith(`${row}+`) && x.id.endsWith(c.id.slice(c.id.indexOf('|'))))) return { conflict: c.id, choice, ...(note ? { note } : {}), was, ...w.draft };
  const goes = deletion && c.id.endsWith('|deleted') && both.length > 0 && !(regOf(c.accept[0][0])!.type === 'row' || regOf(c.accept[0][0])!.type === 'col' ? valueOf(puts[0]) !== null : choice === 'reject');
  // (an earlier decision about this one that was taken back, made over what waits for its own answer now)
  const waiting = s.conflicts.flatMap((x) => (x.state === 'open' && x.id !== c.id ? x.accept.flatMap(([k, e]) => (e === null ? [] : s.version(k, e) ?? [])) : [])).filter((v) => !named.has(v));
  const isOverOthers = (v: Ver): boolean => waiting.some((x) => x.key === v.key && replaces(v, x));
  if (c.id.endsWith('|deleted')) {
    const first = puts[0]?.[0], now = first ? all.shown(first) : undefined, there = !!first && isThere(regOf(first)!, now?.value ?? null);
    // (it is there already, wherever it was put since)
    // (a file that someone else put there waits still, whichever of these it is, and so does that someone else deleted it)
    if (goes || state === 'open' || !there) {
      for (const p of puts) {
        const [key, entry] = p, l = loose(s, key).filter((v) => !(all.isTakenBack(v) && isOverOthers(v)) && !(v.value === null && valueOf(p) !== null && waiting.includes(v)) && ((goes && !isBlobbed(v)) || (isContainer(key) && !isBlobbed(v)) || v.value === null || named.has(v) || (decided(v) && (state !== 'open' || all.isTakenBack(v)))));
        // (also what a decision about another of these was made over, which was taken back)
        if (isContainer(key)) for (const v of named) if (v.key === key && !l.includes(v) && !all.isTakenBack(v) && !s.versions(key).some((x) => !x.undo && !all.isTakenBack(x) && replaces(x, v))) l.push(v);
        if (state !== 'open' && !isContainer(key) && !l.some(decided)) continue;
        if (!isContainer(key) && l.length === 1 && l[0].value === valueOf(p) && all.shown(key) === l[0]) continue;
        // (a file that stays: that it was taken out is taken back, so that all there was of it is there again)
        const out = l.filter((v) => v.value === null && !all.isTakenBack(v));
        if (!goes && state === 'open' && regOf(key)!.type === 'file' && valueOf(p)?.startsWith('[') && out.length === 1 && out[0].entry) { w.changes.set(key, { key, after: null, over: [], undo: out[0].entry.id }); continue; }
        w.write(key, valueOf(p), { over: l.map(idOf), ...(entry === null ? {} : { origin: entry }) });
      }
      if (goes) {
        const of = puts.map(([k]) => k).filter((k) => w.changes.has(k) && k !== undefined && (regOf(k)!.type === regOf(puts[0][0])!.type && !k.startsWith(':trash/')));
        const ids = of.filter((k) => regOf(k)!.type === 'in').map((k) => regOf(k)!.owner);
        if (of.length) w.deletions.push({ of, with: [...w.changes.keys()].filter((k) => !of.includes(k)), ids: ids.length ? inside(w, null, ids) : [], decided: true });
      }
    }
  } else for (const p of puts) {
    const [key, entry] = p, values = new Set(both.filter((x) => x[0] === key).map(valueOf));
    const over = all.heads(key).filter((v) => (state === 'open' ? values.has(v.value) || named.has(v) : decided(v)));
    w.write(key, valueOf(p), { over: over.map(idOf), ...(entry === null ? {} : { origin: entry }) });
  }
  return { conflict: c.id, choice, ...(note ? { note } : {}), was, ...w.draft };
}

/** Whether something was made of a version since, other than what was itself taken back again. */
function isMadeOf(s: State, key: string, v: Ver): boolean {
  const since = s.versions(key).filter((x) => x.ord > v.ord).sort((a, b) => b.ord - a.ord), back = new Set<Ver>();
  for (const x of since) { if (back.has(x)) continue; if (!x.undo || x.undo.ord <= v.ord) return true; back.add(x.undo); }
  return false;
}

/**
 * Taking back what one save (or decision) did, or only some of it (`which`): each thing is again
 * what it was before, unless something was made of it since. Those stay, and are in `stuck`.
 */
export function undoing(s: State, who: string, e: Entry, only: readonly Change[] = e.changes): Draft & { stuck: string[] } {
  // (a new comment's card is taken back with what it moved: the older comment of the field comes back to it)
  const moved = new Set(only === e.changes ? [] : [...new Set(only.flatMap((c) => commentThread(c.key) ?? []))].flatMap((t) => movedFrom(s, e, t))), which = moved.size ? e.changes.filter((c) => only.includes(c) || (c.key.startsWith(THREADS) && moved.has(commentThread(c.key)!))) : only;
  const view = s.view(who), w = new Writer(s, view), stuck = new Set<string>();
  // (the project's comments file stays, empty, with the save that first made it taken back: others may have written in it since, and nobody would know that their comments go with it)
  const all = which.flatMap((c) => { const v = s.version(c.key, e.id); return v && !(COMMENTS.has(c.key) && v.value !== null && !v.undo && !v.over.some((x) => x.value !== null)) ? [v] : []; });
  const holders = all.filter((v) => !v.undo && (v.reg.type === 'in' || v.reg.type === 'file'));
  // (a folder that is put back once more is written over the first time, which was taken back: what was there before is what that was written over)
  const before = (v: Ver): Ver | undefined => { let o: Ver | undefined = v.over[0]; if (v.reg.type === 'in') while (o && view.isTakenBack(o)) o = o.over[0]; return o; };
  const holds = new Map<string, Set<string>>();
  const holdersIn = (k: string): Set<string> => { let h = holds.get(k); if (!h) holds.set(k, (h = holdersOf(view, k))); return h; };
  /** What was changed in each holder since. */
  let recent: Map<string, string[]> | null = null;
  const sinceIn = (v: Ver): string[] => {
    if (!recent) {
      recent = new Map();
      for (const k of s.regs()) {
        // (also what waits beside theirs)
        const x = view.heads(k).find((o) => !!o.entry && o.entry !== e && (o.ord > v.ord || !hasSeen(e, o.entry)));
        if (x) for (const h of holdersIn(k).add(k)) { const l = recent.get(h); if (l) l.push(k); else recent.set(h, [k]); }
      }
    }
    return recent.get(v.key) ?? [];
  };
  // what was made then goes whole, or stays whole
  const stays = new Set<Ver>(), goes = new Set<Ver>(), left = new Set<string>();
  const made = all.filter((v) => !v.undo && drops(v.reg, v.value, before(v)?.value ?? null));
  for (const v of made) {
    // (what was decided, beside what they put there themselves, which waits: that is what they have before them)
    const isBeside = view.shown(v.key) !== v && !!e.decisions?.length && view.heads(v.key).includes(v);
    if (view.shown(v.key) !== v && !isBeside) { stays.add(v); stuck.add(v.key); continue; }
    const since = sinceIn(v);
    if (since.length) { stays.add(v); for (const k of since) stuck.add(k); }
    // (what brought something back only stops counting: it is deleted again as it was, waiting for whom it waited. So does a choice between two: both wait again)
    else if (!isBeside && !before(v)?.group && !(e.decisions?.length && v.over.length > 1)) goes.add(v);
  }
  // (and what was brought back by taking back that it was deleted)
  for (const v of all) if (v.undo && drops(v.reg, view.shown(v.key)?.value ?? null, v.undo.value)) {
    const since = sinceIn(v);
    if (since.length) { stays.add(v); for (const k of [v.key, ...since]) stuck.add(k); }
  }
  for (const v of stays) {
    left.add(v.key);
    for (const x of all) if (holdersIn(x.key).has(v.key)) left.add(x.key);
    if (v.reg.type === 'file') { const names = new Writer(s, view); for (const x of all) names.changes.set(x.key, { key: x.key, after: x.undo ? (view.shown(x.key)?.value ?? null) : x.value, over: [] }); for (const k of naming(names, view, v.reg.file, (c) => c.after !== null)) left.add(k); }
  }
  // (names of rows go by place: when one was changed since, the others can't go back past it)
  const byRow = all.filter((v) => v.reg.type === 'line' && isByRow(v.reg.item)), since = new Set(byRow.filter((v) => !v.undo && !view.heads(v.key).includes(v)).map((v) => v.reg.item));
  for (const v of byRow) if (since.has(v.reg.item)) { left.add(v.key); stuck.add(v.key); }
  const going = new Set([...goes].map((g) => g.key)), under = (k: string): boolean => [...holdersIn(k)].some((h) => h !== k && going.has(h));
  for (const v of all) {
    if (left.has(v.key) || (under(v.key) && !v.undo)) continue;
    const { reg, key } = v;
    if (v.undo) {
      // (taking back what was taken back: when nothing was made of it since)
      if (isMadeOf(s, key, v)) stuck.add(key); else w.changes.set(key, { key, after: null, over: [], undo: e.id });
      continue;
    }
    const isIn = reg.type === 'in' || (reg.type === 'pos' && !reg.file);
    if (!isIn && ((reg.owner && view.where(reg.owner) === 'gone' && !holders.some((h) => h.reg.type === 'in' && h.reg.owner === reg.owner)) || (reg.file && reg.type !== 'file' && view.form(reg.file) === null && !holders.some((h) => h.key === `${reg.file}@file`)))) { if (v.value !== null || before(v)?.value) stuck.add(key); continue; }
    // (a reply in a thread that they deleted since: it went with that)
    if ((reg.type === 'reply' || reg.type === 'pos') && reg.item.startsWith(':chemweave-flags.json#/threads/') && view.val(reg.item) === null && !which.some((c) => c.key === reg.item)) { stuck.add(key); continue; }
    if (goes.has(v)) {
      const to = before(v)?.value ?? null;
      w.write(key, to);
      w.deletions.push({ of: [key], with: [], ids: reg.type === 'in' ? inside(w, null, [reg.owner]) : [] });
      continue;
    }
    if (reg.type === 'in' && before(v)?.value && !before(v)!.group) {
      const up = placeOf(before(v)!.value!).up;
      if (view.shown(key) !== v || (up && view.where(up) !== 'live' && !which.some((c) => c.key === `${up}@in`))) { stuck.add(key); continue; }
      w.write(key, before(v)!.value, { over: loose(s, key).filter((x) => x === v || x.entry?.who === who || view.isTakenBack(x)).map(idOf), weak: true });
      continue;
    }
    // (written again as it was: what someone else makes of that place meanwhile is asked about)
    if (reg.type === 'line' && isByRow(reg.item)) { w.write(key, before(v)?.value ?? null); continue; }
    if (view.heads(key).includes(v)) w.changes.set(key, { key, after: null, over: [], undo: e.id });
    else if (reg.type === 'pos' ? !reg.file : view.val(key) !== (before(v)?.value ?? null)) stuck.add(key);
  }
  // (what that save moved from one cell to another stays where it is now when it can't go back to where it was: it would be in neither)
  const cells = all.filter((v) => v.reg.type === 'cell' && v.value !== before(v)?.value), backTo = (v: Ver): string | null => (v.undo ?? before(v))?.value ?? null;
  for (let more = cells.some((v) => stuck.has(v.key)); more;) {
    more = false;
    const homeless = new Set(cells.filter((v) => stuck.has(v.key)).map((v) => `${v.reg.item} ${backTo(v)}`)), kept = new Set(cells.filter((v) => w.changes.has(v.key)).map((v) => `${v.reg.item} ${backTo(v)}`));
    for (const v of cells) { const t = view.val(v.key), at = `${v.reg.item} ${t}`; if (w.changes.has(v.key) && t !== null && !isEmptyCell(t) && homeless.has(at) && !kept.has(at)) { w.changes.delete(v.key); stuck.add(v.key); more = true; } }
  }
  // (what stays, stays where it is)
  for (const k of [...w.changes.keys()]) if (k.endsWith('@pos')) { const v = s.version(k, e.id), of = k.slice(0, -4); if (v?.reg.file && !v.undo && !v.over.length && !w.changes.has(of) && view.val(of) !== null) { w.changes.delete(k); stuck.add(of); } }
  wholeComments(w, e, stuck);
  withThreads(w);
  return { ...w.draft, stuck: [...stuck].sort() };
}

/** The comment that a flag or a resolved thread has, as text (null: none). */
function saidIn(value: string | null, isResolved: boolean): string | null {
  if (value === null) return null;
  const x = isResolved ? (parsePyJson(value) as Record<string, unknown> | null)?.flag : jsonValue(value).v;
  return x ? JSON.stringify(isObj(x) ? [x.comment, x.by, x.at] : x) : null;
}
/** Whether two of those are one comment, whatever it says: written by the same person at the same time. */
function isOneComment(a: string, b: string): boolean { const [x, y] = [a, b].map((t) => JSON.parse(t) as unknown); return Array.isArray(x) && Array.isArray(y) && x[1] === y[1] && x[2] === y[2]; }
/** The thread that a register is about: of the comment it is, or that it is in (null: about no comment). */
function commentThread(k: string): string | null { return threadOn(k) ?? (k.startsWith(THREADS) ? THREADS + k.slice(THREADS.length).split(/[/@]/)[0] : null); }
/** The threads of their own that a save moved the older, resolved comment of a field to, when someone wrote a new one there, or that it moved back from there. */
function movedFrom(s: State, e: Entry, main: string): string[] {
  const saidOn = (t: string): string[] => s.versions(`${t}@resolved`).flatMap((x) => (x.value !== null ? [saidIn(x.value, true) ?? ''] : [])), said = new Set(saidOn(main));
  // (only what went out of the field's thread with that save, or into it: another one deleted in the same save is no part of it)
  const ord = s.entries.indexOf(e);
  /** What a register was for whoever made that save, just before or just after it: of what they had seen, what stands when all that was taken back is left out. */
  const at = (key: string, until: number): string | null => {
    const l = s.versions(key).filter((v) => v.ord < until && (!v.entry || hasSeen(e, v.entry))), back = new Set<Ver>();
    for (let i = l.length - 1; i >= 0; i--) if (l[i].undo && !back.has(l[i])) back.add(l[i].undo!);
    const left = l.filter((v) => !v.undo && !back.has(v));
    return left.filter((v) => !left.some((x) => x !== v && replaces(x, v))).at(-1)?.value ?? null;
  };
  const [was, then] = [ord, ord + 1].map((until) => (at(main, until) === null ? null : saidIn(at(`${main}@resolved`, until), true))), given = was === then ? [] : [was, then];
  // (or that was open there until that save, which resolved it and wrote the new one)
  const opened = saidIn(at(flagOf(main), ord), false);
  if (opened) said.add(opened);
  return !said.size ? [] : e.changes.flatMap(({ key }) => {
    if (!key.startsWith(THREADS) || commentThread(key) !== key || mainThread(key) !== main) return [];
    const v = s.version(key, e.id)!, made = v.undo ?? v, done = s.version(`${key}@resolved`, e.id);
    if (made.over.some((x) => x.value !== null)) return made.value === null && saidOn(key).some((x) => given.includes(x)) ? [key] : [];
    const own = (done?.undo ?? done)?.value;
    return made.value !== null && own && said.has(saidIn(own, true) ?? '') ? [key] : [];
  });
}
/** How often each comment and answer is on a field (or on a section, by its thread), by who wrote it and when: resolved or not, in the field's thread or one of its own. */
function saidOnField(view: View, threads: readonly string[]): Map<string, number> {
  const out = new Map<string, number>(), hasFile = view.form(FLAGS_FILE) !== null;
  const add = (kind: string, x: unknown): void => { if (!isObj(x)) return; const id = JSON.stringify([kind, x.by, x.at]); out.set(id, (out.get(id) ?? 0) + 1); };
  for (const t of threads) {
    const flag = flagOf(t), { owner } = regOf(flag)!, on = owner ? view.where(owner) !== 'gone' : hasFile, text = on ? view.val(flag) : null;
    if (text !== null) add('comment', jsonValue(text).v);
    if (!hasFile || view.val(t) === null) continue;
    const done = view.val(`${t}@resolved`);
    if (done !== null) add('comment', (parsePyJson(done) as Record<string, unknown> | null)?.flag);
    for (const k of view.s.file(FLAGS_FILE)?.parts.get(t)?.reply ?? []) { const r = view.val(k); if (r !== null) for (const x of [parsePyJson(r)].flat()) add('answer', x); }
  }
  return out;
}
/** The thread of the field that a comment of its own is on (null: it is that one, or on no field). */
function mainThread(thread: string): string | null { const at = parseAnchor(pathOf(thread)[1]); return at?.kind === 'note' ? THREADS + enc(compoundAnchor(at.id, at.field)) : null; }

/**
 * A comment is in its field or in its thread (resolved), never in both, and what was answered to
 * it is never without it. Taking something back that would leave one so does nothing to that
 * comment: what is about it is in `stuck`, all of it. And each comment and answer on a field comes
 * or goes only as that save made it go or come: none is there twice after it, none is lost, and
 * none is back that someone deleted since.
 */
function wholeComments(w: Writer, e: Entry, stuck: Set<string>): void {
  const { s, view } = w, fieldOf = (t: string): string => mainThread(t) ?? t;
  /** What was on each field just before and just after that save, for this person: what waits is before them as it is now. */
  let around: Map<string, Map<string, number>[]> | null = null;
  const threads = new Map<string, Set<string>>();
  const threadsOn = (field: string): string[] => {
    if (!threads.size) for (const k of s.regs()) { const t = commentThread(k); if (t) { const f = fieldOf(t), l = threads.get(f); if (l) l.add(t); else threads.set(f, new Set([f, t])); } }
    return [...(threads.get(field) ?? [field])];
  };
  // bounded: each round holds back a comment that is in the changes, or ends
  for (;;) {
    const about = new Map<string, string[]>();
    for (const k of w.changes.keys()) { const t = commentThread(k); if (t) { const l = about.get(t); if (l) l.push(k); else about.set(t, [k]); } }
    if (!about.size) return;
    const next = newState(s.start);
    for (const x of s.entries) next.add(x);
    next.add(entryAfter(s, view.who!, w.draft));
    const after = next.view(view.who);
    // (all threads are gone with their file)
    const isThere = (x: View, t: string): boolean => x.form(FLAGS_FILE) !== null && x.val(t) !== null, resolvedIn = (x: View, t: string): string | null => (isThere(x, t) ? saidIn(x.val(`${t}@resolved`), true) : null);
    const isBad = (t: string): boolean => {
      const flag = flagOf(t), at = `${t}@resolved`, { owner } = regOf(flag)!, open = [view, after].map((x) => (owner && x.where(owner) === 'gone' ? null : saidIn(x.val(flag), false))), done = [view, after].map((x) => resolvedIn(x, t));
      // (two comments, one of them resolved: the program lists both. One comment is only both while that is a question, which is there again when its decision is taken back)
      if (open[1] !== null && done[1] !== null) return (open[0] === null || done[0] === null) && !e.decisions?.some((d) => d.was.key === flag) && isOneComment(open[1], done[1]);
      if (!isThere(after, t)) {
        // (resolved in a thread that isn't there, or in the field again without the thread that was deleted since)
        if (!isThere(view, t) && after.form(FLAGS_FILE) !== null && after.val(at) !== null && w.changes.has(at)) return true;
        return open[0] === null && done[0] === null && open[1] !== null && !w.changes.has(t) && s.versions(t).some((v) => v.value !== null && (!v.entry || v.entry === e || hasSeen(e, v.entry)));
      }
      const had = open[0] ?? done[0], has = open[1] ?? done[1], isMoved = (open[1] === null) !== (open[0] === null);
      const replies = (s.file(fileKeyOf(t))?.parts.get(t)?.reply ?? []).filter((k) => after.val(k) !== null);
      if (!isThere(view, t)) return has === null && replies.length > 0;
      return had !== null && (has === null || (isMoved && has !== had)) && replies.some((k) => view.val(k) !== null);
    };
    const isMiscounted = (field: string): boolean => {
      if (!around) {
        // (one pass over the history for both)
        const t = newState(s.start), fields = [...new Set([...about.keys()].map(fieldOf))], count = (): Map<string, number>[] => { const x = t.view(view.who); return fields.map((f) => saidOnField(x, threadsOn(f))); };
        for (const x of s.entries.slice(0, s.entries.indexOf(e))) t.add(x);
        const was = count(); t.add(e); const then = count();
        around = new Map(fields.map((f, k) => [f, [was[k], then[k]]]));
      }
      const [was, then] = around.get(field)!, [now, next] = [view, after].map((x) => saidOnField(x, threadsOn(field))), n = (m: Map<string, number>, id: string): number => m.get(id) ?? 0;
      return [...new Set([...now.keys(), ...next.keys()])].some((id) => {
        const [before, made, has, gets] = [was, then, now, next].map((m) => n(m, id)), by = gets - has, back = before - made, most = Math.max(before, made);
        // (two answers of one person in the same second count as one, and only one of them may be taken back; one that was there twice already may be put right)
        return by !== 0 && (Math.sign(by) !== Math.sign(back) || Math.abs(by) > Math.abs(back) || gets > Math.max(most, has)) && !(most > 0 && has > most && gets === most);
      });
    };
    const bad = [...about.keys()].filter(isBad), fields = new Set([...about.keys()].map(fieldOf).filter(isMiscounted));
    if (!bad.length && !fields.size) return;
    for (const t of bad) {
      for (const [u, keys] of about) if (u === t || (mainThread(u) === t && s.version(`${u}@resolved`, e.id)?.value)) for (const k of keys) { w.changes.delete(k); stuck.add(k); }
    }
    for (const [u, keys] of about) if (fields.has(fieldOf(u))) for (const k of keys) { w.changes.delete(k); stuck.add(k); }
    // (the file stays for what stays in it)
    if (w.changes.delete(`${FLAGS_FILE}@file`)) stuck.add(`${FLAGS_FILE}@file`);
    w.deletions = w.deletions.flatMap((d) => { const of = d.of.filter((k) => w.changes.has(k)); return of.length ? [{ ...d, of, with: d.with.filter((k) => w.changes.has(k)) }] : []; });
  }
}
/** An entry with these changes, by someone who has seen all there is. */
function entryAfter(s: State, who: string, draft: Draft): Entry {
  const saw: Record<string, number> = Object.create(null) as Record<string, number>;
  let n = 0;
  for (const x of s.entries) { saw[x.who] = Math.max(saw[x.who] ?? 0, seqOf(x)); n = Math.max(n, x.n); }
  const { [who]: own = 0, ...others } = saw;
  return { id: `${who}.${own + 1}`, n: n + 1, who, by: '', at: '', saw: others, changes: draft.changes, ...(draft.deletions.length ? { deletions: draft.deletions } : {}) };
}

const hashesIn = (v: string | null): BlobValue => (v?.startsWith('[') ? (JSON.parse(v) as BlobValue) : []);
/**
 * Putting the whole project back to its version `count` (after that many entries), as `who` has
 * it. `missing`: files that were not kept, which stay as they are now. Zipped snapshots stay too.
 */
export function restoring(s: State, who: string, was: State, blobs: Blobs): Draft & { missing: string[] } {
  const view = s.view(who), all = s.view(null), to = was.view(null), w = new Writer(s, view), missing: string[] = [], gone = new Set<string>(), dropped: string[] = [];
  const old = (key: string): Ver | undefined => to.shown(key);
  for (const key of s.regs()) {
    const r = regOf(key)!;
    if (key.startsWith(`:${SNAPSHOTS_DIR}/`)) continue;
    const v = old(key), value = v?.value ?? null;
    // (what was not there is as good as gone with what it was in)
    if (r.type !== 'in' && r.owner && to.where(r.owner) === 'gone') continue;
    if (r.file && r.type !== 'file' && to.form(r.file) === null) continue;
    if (r.type === 'pos' && (value === null || (r.file && to.val(r.of!) === null))) continue;
    if (r.part && r.type !== 'row' && r.type !== 'col' && ((r.type === 'cell' && (to.val(`${r.item}@r/${r.part}`) === null || to.val(`${r.item}@c/${r.col}`) === null)) || (r.type !== 'para' && r.type !== 'pos' && to.val(r.item) === null))) continue;
    if (view.shown(key)?.value === value && all.shown(key)?.value === value && view.heads(key).length < 2) continue;
    if ((view.shown(key)?.value ?? null) === value && (all.shown(key)?.value ?? null) === value && !((r.type === 'value' || r.type === 'para' || r.type === 'cell' || r.type === 'line' || r.type === 'reply' || r.type === 'file') && all.heads(key).some((v) => v.value !== value))) continue;
    const lost = hashesIn(r.type === 'file' ? value : null).filter(([, h]) => !blobs.has(h));
    if (lost.length) { pushAll(missing, lost.map(([n]) => n)); continue; }
    w.write(key, value, { over: loose(s, key).map(idOf) });
    if (![view, all].some((x) => drops(r, x.shown(key)?.value ?? null, value))) continue;
    if (r.type === 'in') { if (value === null) gone.add(r.owner); } else if (r.type === 'file' && value === null) dropped.push(r.file); else w.deletions.push({ of: [key], with: [], ids: [] });
  }
  together(w, to.items, view, gone, dropped.filter((f) => !gone.has(ownerOf(`${f}#`))));
  for (const d of w.deletions) { d.decided = true; delete d.waits; }
  withThreads(w);
  for (const c of w.changes.values()) { const on = c.after === null ? undefined : goesWith(to, c.key); if (on) c.on = on; }
  return { ...w.draft, missing };
}
