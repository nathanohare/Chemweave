// A third look at a merge, from the outside: what was in each copy that went in must be in what
// came out.
//
// check.ts asks whether what each entry says is there. This asks nothing of the entries but who
// took something out: it counts every text and every value in both copies as people had them, file
// by file, and counts them again in the project put together. One that is there fewer times than
// before must be in a change that waits, or some entry the copy did not have must have replaced
// or deleted exactly that. It takes nothing from how engine.ts and check.ts reason about versions
// (only how pieces are keyed, and what a change that waits is about), and it finds what they can't: that one of two equal values is gone, or that something
// was lost before it became an entry.

import { pushAll } from '../../io/min-max';
import { normaliseDoi } from '../../document/references';
import { IDS_KEY } from '../ids';
import { parsePyJson } from '../pyjson';
import { isHeld, waitIn, type Waits } from './check';
import { rename, saidByPut, type Change, type Conflict, type Entry, type State, type Ver, type View } from './engine';
import { dec, fileKeyOf, ownerOf, type Item, type Items } from './items';
import { HOLDERS, regOf } from './registers';

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const FLAGS = ':chemweave-flags.json';
/** Names the program gives, who and when, and how many cells one spans: nobody's words. */
const LEFT_OUT = new Set(['id', 'by', 'at', 'colspan', 'rowspan', 'saved_by_version', 'format_version']);

/** The texts and values in some text or JSON. */
function* leaves(v: unknown, name = ''): Generator<string> {
  if (Array.isArray(v)) for (const x of v) yield* leaves(x, name);
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) { if (k !== IDS_KEY) yield* leaves(x, k); }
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
/** The registers of what a register is in, in a JSON file: `f#/a/b@c/1` is in `f#/a/b` and in `f#/a`. */
function above(key: string, file: string): string[] {
  const out: string[] = [];
  if (key.startsWith(`${file}#`)) for (let i = file.length + 2; i < key.length; i++) if (key[i] === '/' || key[i] === '@') out.push(key.slice(0, i));
  return out;
}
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
  let waits: Waits | null = null;
  const isWaiting = (file: string, t: string): boolean => {
    if (!waits) {
      const to: Waits = (waits = new Map());
      const hold = (c: Conflict, x: string | null | undefined): void => waitIn(to, c, [...says(x, false), ...says(x, true), ...((x ?? '').match(/[0-9a-f]{64}/g) ?? [])]);
      for (const c of conflicts) if (c.state === 'open') { hold(c, c.other); if (c.kind === 'part' && c.id.endsWith('|deleted')) hold(c, c.base); for (const p of c.accept) for (const x of saidByPut(s, p)) hold(c, x); if (view.who !== null) for (const p of c.reject) if (p[2] !== undefined || p[0].endsWith('@file')) for (const x of saidByPut(s, p)) hold(c, x); }
      // (and what others say in something they deleted, which waits for an answer)
      if (view.who !== null) for (const g of s.groups) if (g.contested && g.entry.who === view.who) for (const v of g.touches) hold({ key: v.key, accept: [], reject: [], ids: g.d.ids } as unknown as Conflict, v.value);
    }
    return file === FLAGS ? [...waits.values()].some((l) => l.has(t)) : isHeld(waits, `${file}#`, t);
  };
  const isOf = (key: string, file: string): boolean => key === file || key.startsWith(`${file}@`) || key.startsWith(`${file}#`);
  // (also what they had already, that waited then and counts now)
  const isNew = (e: Entry, c: Change): boolean => !known.has(e.id) || (c.undo === undefined && view.heads(c.key).some((v) => v.entry === e));
  /** What everything in a file, and every change of it, is: found once, however many texts are missing. */
  const keysIn = new Map<string, string[]>(), changesIn = new Map<string, [Entry, Change][]>(), moves = new Map<string, [Entry, Change][]>();
  let isIndexed = false;
  const put = <X>(m: Map<string, X[]>, k: string, x: X): void => { const l = m.get(k); if (l) l.push(x); else m.set(k, [x]); };
  const index = (): void => {
    if (isIndexed) return;
    isIndexed = true;
    for (const k of s.regs()) { const f = s.versions(k)[0].reg.file; if (f) put(keysIn, f, k); }
    for (const e of s.entries) for (const c of e.changes) { const f = regOf(c.key)?.file; if (f) { if (isNew(e, c)) put(changesIn, f, [e, c]); } else if (c.key.endsWith('@in') && isNew(e, c)) put(moves, c.key, [e, c]); }
  };
  const counts = new Map<Ver, Count>(), saysIn = (v: Ver): Count => { let c = counts.get(v); if (!c) counts.set(v, (c = count(says(v.value, v.key.includes('@p/'))))); return c; };
  const most = (into: Count, c: Count): void => { for (const [t, n] of c) if (n > (into.get(t) ?? 0)) into.set(t, n); };
  const plus = (into: Count, c: Count): void => { for (const [t, n] of c) into.set(t, (into.get(t) ?? 0) + n); };
  const once = (f: (file: string) => Count): ((file: string) => Count) => { const m = new Map<string, Count>(); return (file) => { let c = m.get(file); if (!c) m.set(file, (c = (index(), f(file)))); return c; }; };
  /** How often entries this copy did not have took each text out of a file. */
  const takenOut = once((file) => {
    const out: Count = new Map();
    for (const [, c] of changesIn.get(file) ?? []) {
      // (what it replaced, or took back, and what that had replaced: going back and forth ends at one of them)
      const seen = new Set<Ver>(), left = (c.undo === undefined ? c.over : [c.undo]).flatMap((id) => s.version(c.key, id) ?? []), was: Count = new Map();
      for (let v = left.pop(); v; v = left.pop()) if (!seen.has(v)) { seen.add(v); most(was, saysIn(v)); pushAll(left, v.over); if (v.undo) left.push(v.undo); }
      const now = c.undo === undefined ? count(says(c.after, c.key.includes('@p/'))) : new Map<string, number>();
      for (const [t, n] of was) { const less = n - (now.get(t) ?? 0); if (less > 0) out.set(t, (out.get(t) ?? 0) + less); }
    }
    return out;
  });
  const seq = (id: string): number => Number(id.slice(id.lastIndexOf('.') + 1));
  const sees = (e: Entry, w: Entry | null): boolean => !w || e.who === w.who || (e.saw[w.who] ?? 0) >= seq(w.id);
  /** Whether a change takes something out (going back on adding it does, and so does going back on bringing it back). */
  const isNone = (c: Change): boolean => { const was = c.undo === undefined ? undefined : s.version(c.key, c.undo); return c.undo === undefined ? c.after === null : was?.undo ? !was.undo.undo && was.undo.value === null : !!was && was.value !== null && was.over.every((o) => o.value === null); };
  /** Whether a change makes what was kept in parts one piece: the parts are gone then, and what they said is in the piece or not. */
  const isWhole = (c: Change): boolean => c.undo === undefined && c.after !== null && !HOLDERS.includes(c.after) && c.over.some((id) => HOLDERS.includes(s.version(c.key, id)?.value ?? ''));
  /** How often each text was in something such an entry deleted, having seen it there. */
  const deleted = once((file) => {
    const out: Count = new Map(), folder: Entry[] = [], whole: Entry[] = [], parts = new Map<string, Entry[]>();
    for (const f of around(had, ownerOf(`${file}#`))) for (const [e, c] of moves.get(`${f}@in`) ?? []) if (isNone(c) || c.after?.startsWith(':trash/')) folder.push(e);
    for (const [e, c] of changesIn.get(file) ?? []) {
      if (c.key === `${file}@file`) { if (isNone(c) || (c.undo === undefined && c.after !== 'text' && c.after !== 'json')) whole.push(e); } else if (isNone(c) || isWhole(c)) put(parts, c.key, e);
    }
    if (!folder.length && !whole.length && !parts.size) return out;
    for (const key of keysIn.get(file) ?? []) {
      const cell = /^(.*)@x\/([^/]+)\/([^/]+)$/.exec(key), in_ = cell ? [`${cell[1]}@r/${cell[2]}`, `${cell[1]}@c/${cell[3]}`] : [];
      const by = [...folder, ...(key === `${file}@file` ? [] : whole), ...(parts.size ? [...in_, ...above(key, file)].flatMap((k) => parts.get(k) ?? []) : [])];
      if (!by.length) continue;
      const was: Count = new Map();
      for (const v of s.versions(key)) if ((!v.entry || known.has(v.entry.id)) && by.some((e) => sees(e, v.entry))) most(was, saysIn(v));
      plus(out, was);
    }
    return out;
  });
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
      if (gone > 0 && !isWaiting(file, t) && (takenOut(file).get(t) ?? 0) < gone && (takenOut(file).get(t) ?? 0) + (deleted(file).get(t) ?? 0) < gone) lost.push(`${file} ${t.slice(0, 60)}`);
    }
  }
  return lost;
}
