// A third look at a merge, from the outside: what was in each copy that went in must be in what
// came out.
//
// check.ts asks whether what each entry says is there. This asks nothing of the entries but who
// took something out: it counts every text and every value in both copies as people had them, file
// by file, and counts them again in the project put together. One that is there fewer times than
// before must be in a change that waits, or some entry the copy did not have must have replaced
// or deleted exactly that. It shares no reasoning with engine.ts or check.ts (only how pieces are
// keyed), and it finds what they can't: that one of two equal values is gone, or that something
// was lost before it became an entry.

import { normaliseDoi } from '../../document/references';
import { parsePyJson } from '../pyjson';
import { rename, type Change, type Conflict, type Entry, type State, type Ver, type View } from './engine';
import { dec, fileKeyOf, ownerOf, type Item, type Items } from './items';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const FLAGS = ':chemweave-flags.json';
/** Names the program gives, who and when, and how many cells one spans: nobody's words. */
const LEFT_OUT = new Set(['id', 'by', 'at', 'colspan', 'rowspan', 'saved_by_version', 'format_version']);

/** The texts and values in some text or JSON. */
function* leaves(v: unknown, name = ''): Generator<string> {
  if (Array.isArray(v)) for (const x of v) yield* leaves(x, name);
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) yield* leaves(x, k);
  else if (LEFT_OUT.has(name) || v === '' || v === null || v === undefined) return;
  else yield name === 'doi' ? normaliseDoi(String(v)).toLowerCase() : String(v);
}
/** The same for a piece, or what a change says. */
export function saysOf(text: string | null | undefined, plain: boolean): string[] {
  if (!text) return [];
  if (!plain && /^[[{"\d-]/.test(text)) try { return [...leaves(parsePyJson(text))]; } catch { /* a paragraph */ }
  return text.startsWith('@') && !plain ? [] : text.split('\n').filter((l) => l.trim());
}
type Count = Map<string, number>;
const count = (l: Iterable<string>, into: Count = new Map()): Count => { for (const x of l) into.set(x, (into.get(x) ?? 0) + 1); return into; };
/** What each file says, and how often. */
function byFile(items: Items, as: (t: string) => string): Map<string, Count> {
  const out = new Map<string, Count>();
  for (const [key, it] of items) {
    const file = fileKeyOf(key);
    // (which folders a list names, and in what order, is said by where they are)
    if (!file || it.kind === 'order' || it.kind === 'tree' || it.kind === 'quiet' || it.kind === 'obj' || /^:trash\/[^/]+\/entry\.json$/.test(file)) continue;
    out.set(file, count(textOf(it).map(as), out.get(file)));
  }
  return out;
}
const textOf = (it: Item): string[] => (it.kind === 'blob' ? (JSON.parse(it.value) as [string, string][]).map((x) => x[1]) : saysOf(it.value, it.kind === 'text'));
/** The folders around a folder, itself first. */
function around(items: Items, id: string): string[] {
  const out: string[] = [];
  for (let at = id; at && !out.includes(at);) { out.push(at); const v = items.get(`${at}@at`)?.value ?? ''; at = v.slice(0, Math.max(0, v.indexOf(':'))); }
  return out;
}

/**
 * What a copy had (`had`, made of the entries in `known`) that is not there now (in `view`) and
 * that nobody replaced, deleted or has waiting: `<file> <text>` each.
 */
export function missingAfter(s: State, had: Items, known: ReadonlySet<string>, view: View, conflicts: readonly Conflict[]): string[] {
  const now = view.items;
  // (references that are one go by one ID, also in the texts)
  const last = (key: string): string => dec(key.slice(key.lastIndexOf('/') + 1)), to = new Map([...s.aliases].flatMap(([one, l]) => l.slice(1).map((k): [string, string] => [last(k), last(one)])));
  const as = (t: string): string => (to.size ? rename(t, to) : t), says = (t: string | null | undefined, plain: boolean): string[] => saysOf(t, plain).map(as);
  const before = byFile(had, as), after = byFile(now, as), lost: string[] = [];
  // (for one person also what everyone else has of it, which is shown beside theirs)
  let waits: Set<string> | null = null;
  const isWaiting = (t: string): boolean => {
    if (!waits) {
      waits = new Set();
      const put = (x: string | null | undefined): void => { for (const plain of [false, true]) for (const y of says(x, plain)) waits!.add(y); for (const h of (x ?? '').match(/[0-9a-f]{64}/g) ?? []) waits!.add(h); };
      for (const c of conflicts) if (c.state === 'open') { put(c.other); for (const [k, e, x] of c.accept) put(x ?? (e === null ? null : s.version(k, e)?.value)); if (view.who !== null) for (const [, , x] of c.reject) put(x); }
      // (and what others say in something they deleted, which waits for an answer)
      if (view.who !== null) for (const g of s.groups) if (g.contested && g.entry.who === view.who) for (const v of g.touches) put(v.value);
    }
    return waits.has(t);
  };
  const isOf = (key: string, file: string): boolean => key === file || key.startsWith(`${file}@`) || key.startsWith(`${file}#`);
  // (also what they had already, that waited then and counts now)
  const isNew = (e: Entry, c: Change): boolean => !known.has(e.id) || (c.undo === undefined && view.heads(c.key).some((v) => v.entry === e));
  /** How often entries this copy did not have took a text out of a file. */
  const takenOut = (file: string, t: string): number => {
    let n = 0;
    for (const e of s.entries) for (const c of e.changes) {
      if (!isOf(c.key, file) || !isNew(e, c)) continue;
      const plain = c.key.includes('@p/'), times = (v: Ver): number => says(v.value, plain).filter((x) => x === t).length;
      // (what it replaced, or took back, and what that had replaced: going back and forth ends at one of them)
      const seen = new Set<Ver>(), left = (c.undo === undefined ? c.over : [c.undo]).flatMap((id) => s.version(c.key, id) ?? []);
      for (let v = left.pop(); v; v = left.pop()) if (!seen.has(v)) { seen.add(v); left.push(...v.over, ...(v.undo ? [v.undo] : [])); }
      n += Math.max(0, Math.max(0, ...[...seen].map(times)) - (c.undo === undefined ? says(c.after, plain).filter((x) => x === t).length : 0));
    }
    return n;
  };
  const seq = (id: string): number => Number(id.slice(id.lastIndexOf('.') + 1));
  const sees = (e: Entry, w: Entry | null): boolean => !w || e.who === w.who || (e.saw[w.who] ?? 0) >= seq(w.id);
  /** How often a text was in something such an entry deleted, having seen it there. */
  const deleted = (file: string, t: string): number => {
    let n = 0;
    const folders = around(had, ownerOf(`${file}#`)).map((f) => `${f}@in`);
    for (const key of s.regs()) {
      if (!isOf(key, file)) continue;
      const cell = /^(.*)@x\/([^/]+)\/([^/]+)$/.exec(key), in_ = cell ? [`${cell[1]}@r/${cell[2]}`, `${cell[1]}@c/${cell[3]}`] : [];
      const goes = (c: Change): boolean => {
        if (c.key === key) return false;
        // (going back on adding something takes it out, and so does going back on bringing it back)
        const was = c.undo === undefined ? undefined : s.version(c.key, c.undo), none = c.undo === undefined ? c.after === null : was?.undo ? !was.undo.undo && was.undo.value === null : !!was && was.value !== null && was.over.every((o) => o.value === null);
        if (folders.includes(c.key)) return none || !!c.after?.startsWith(':trash/');
        if (c.key === `${file}@file`) return none || (c.undo === undefined && c.after !== 'text' && c.after !== 'json');
        return none && (in_.includes(c.key) || (c.key.startsWith(`${file}#`) && (key.startsWith(`${c.key}/`) || key.startsWith(`${c.key}@`))));
      };
      n += Math.max(0, ...s.versions(key).filter((v) => !v.entry || known.has(v.entry.id)).map((v) => {
        const times = says(v.value, key.includes('@p/')).filter((x) => x === t).length;
        return times && s.entries.some((e) => sees(e, v.entry) && e.changes.some((c) => goes(c) && isNew(e, c))) ? times : 0;
      }));
    }
    return n;
  };
  // (the copy in the Trash of what waits to be deleted: the thing itself is there)
  const copies = new Set(s.groups.flatMap((g) => (g.contested ? g.with : [])).map((v) => v.key));
  for (const [file, texts] of before) {
    if (file.startsWith(':trash/') && !after.has(file) && [...copies].some((k) => isOf(k, file))) continue;
    const there = after.get(file) ?? new Map<string, number>();
    for (const [t, n] of texts) {
      let still = there.get(t) ?? 0;
      // (a comment resolved, or opened again, goes to the other file; two references that are one say it once)
      if (still < n) {
        const more = (f: string): number => Math.max(0, (after.get(f)?.get(t) ?? 0) - (before.get(f)?.get(t) ?? 0));
        if (file === FLAGS) for (const f of after.keys()) still += more(f); else still += more(FLAGS);
        if (file === ':references.json' && to.size && still) still = n;
      }
      const gone = n - still;
      if (gone > 0 && !isWaiting(t) && takenOut(file, t) < gone && takenOut(file, t) + deleted(file, t) < gone) lost.push(`${file} ${t.slice(0, 60)}`);
    }
  }
  return lost;
}
