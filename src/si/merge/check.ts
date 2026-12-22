// A second look at a merge before anything is written: that all anyone entered is still there.
//
// This reads the entries and the finished project by itself, and shares as little as it can with
// what put them together (engine.ts), so that a mistake there is found here and not by whoever
// misses their work. Whoever merges stops when it finds something: both copies then stay as they
// were (merged in history.ts).
//
// What each entry wrote must be in the project, or in a change that waits for a decision, unless
// someone who had seen it wrote something else there, or deleted what it was in. Only what is
// said counts, not where: places in lists, folders' names, and the program's own version numbers
// are left out, as the first of two counts there, and so is that a comment was resolved (a reply
// opens it again), but not what the comment said.

import { normaliseDoi } from '../../document/references';
import { parsePyJson } from '../pyjson';
import { differences, flagIn, hasSeen, rename, type Entry, type State, type Ver } from './engine';
import { atKey, dec, fileKeyOf, filesOf, itemsOf, type Blobs, type Items } from './items';
import { flagOf, HOLDERS, inTrash, isObj, kindAt, placeOf, type Reg } from './registers';

const CHECKED = new Set<Reg['type']>(['node', 'file', 'para', 'value', 'line', 'cell', 'reply', 'resolved']);
const REFS = ':references.json';
/** Joined cells come apart when something was typed in one of them. */
const LAYOUT = new Set(['colspan', 'rowspan']);

/** Everything some JSON says, one by one (a reference's own ID left out: two that are one go by one). */
function* saidIn(v: unknown, ref: boolean, name = ''): Generator<string> {
  if (Array.isArray(v)) for (const x of v) yield* saidIn(x, ref);
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) { if (!LAYOUT.has(k)) yield* saidIn(x, ref, k); }
  else if (typeof v === 'string' ? v !== '' : typeof v === 'number' || typeof v === 'boolean') { if (!ref || name !== 'id') yield ref && name === 'doi' ? normaliseDoi(String(v)).toLowerCase() : String(v); }
}
/** What a version of a register, or a piece, says. */
function said(text: string, json: boolean, ref: boolean): string[] {
  if (!json) return [text, ...text.split('\n')].filter((x) => x);
  try { return [...saidIn(parsePyJson(text), ref)]; } catch { return [text]; }
}

/** What is said in each piece of a project, or in all of a file. */
class Said {
  #said = new Map<string, Set<string>>();
  #keys = new Map<string, string[]>();
  constructor(readonly items: Items) { for (const k of items.keys()) { const f = fileKeyOf(k); if (f) { const l = this.#keys.get(f); if (l) l.push(k); else this.#keys.set(f, [k]); } } }
  /** Whether a folder is in the Trash, by itself or in another one. */
  isTrashed(id: string): boolean {
    let at = this.items.get(atKey(id))?.value;
    for (let n = 0; at !== undefined && n < 99; n++) { const i = at.indexOf(':'); if (at.startsWith(':')) return at.startsWith(':trash/'); at = this.items.get(atKey(at.slice(0, i)))?.value; }
    return false;
  }
  in(at: string): Set<string> {
    let out = this.#said.get(at);
    if (!out) {
      this.#said.set(at, (out = new Set()));
      const file = fileKeyOf(at);
      for (const k of this.items.has(at) ? [at] : at === file ? this.#keys.get(at) ?? [] : []) { const it = this.items.get(k)!; for (const x of said(it.value, it.kind !== 'text', file === REFS)) out.add(x); }
    }
    return out;
  }
}

/** The versions of a register that someone went back on. */
function takenBack(all: readonly Ver[]): Set<Ver> {
  const out = new Set<Ver>();
  for (let i = all.length - 1; i >= 0; i--) if (!out.has(all[i]) && all[i].undo) out.add(all[i].undo!);
  return out;
}
/** The versions that count and that nobody replaced, read from the entries. */
function standing(s: State, key: string): Ver[] {
  const all = s.versions(key), out = takenBack(all), over = new Set<Ver>();
  for (let i = all.length - 1; i >= 0; i--) {
    const v = all[i];
    if (out.has(v)) continue;
    if (v.undo) continue;
    for (const left = [...v.over]; left.length;) { const o = left.pop()!; if (over.has(o)) continue; over.add(o); left.push(...o.over); }
  }
  return all.filter((v) => !v.undo && !out.has(v) && !over.has(v) && !v.weak);
}

/**
 * The versions that were replaced together with others said apart from them: at most one of those
 * was before the person who replaced them, whatever the entry says. Not the ones a decision
 * named or the project was put back over, nor what the new one says too, nor what someone else
 * replaced as well.
 */
function* notBefore(all: readonly Ver[]): Generator<Ver> {
  const back = takenBack(all), count = new Map<Ver, number>();
  for (const v of all) if (!v.undo && !back.has(v)) for (const o of v.over) count.set(o, (count.get(o) ?? 0) + 1);
  for (const v of all) {
    const e = v.entry;
    if (!e || v.undo || back.has(v) || e.restored !== undefined || new Set(v.over.map((o) => o.value)).size < 2) continue;
    const named = new Set((e.decisions ?? []).flatMap((d) => [...d.was.accept, ...d.was.reject]).filter(([k]) => k === v.key).map(([, id]) => id));
    for (const o of v.over) if (o.value !== null && o.value !== v.value && !o.weak && count.get(o) === 1 && !named.has(o.entry?.id ?? '')) yield o;
  }
}

/** What was entered that is nowhere any more, as `<register> <entry>` (empty: nothing). `who`: also what they entered that they do not have before them. */
export function lostIn(s: State, who: string | null = null): string[] {
  const all = new Said(s.items), own = who === null ? null : new Said(s.view(who).items), waits = new Set<string>(), waiting = new Set<Ver>(), lost: string[] = [];
  /** What the other side of those says: everyone has that, and who has the waiting one is shown it beside theirs. */
  const beside = new Set<string>();
  const wait = (t: string | null | undefined, to = waits): void => { if (t) { for (const x of said(t, false, false)) to.add(x); if (/^[[{]/.test(t)) for (const ref of [false, true]) for (const x of said(t, true, ref)) to.add(x); } };
  for (const c of s.conflicts) if (c.state === 'open') {
    // (only the side that waits: the other one has to be there itself)
    wait(c.other);
    for (const [key, entry, text] of c.accept) { const v = entry === null ? undefined : s.version(key, entry); if (v) waiting.add(v); wait(text ?? v?.value); }
    if (own) for (const [, , text] of c.reject) wait(text, beside);
  }
  const to = new Map([...s.aliases].flatMap(([one, l]) => l.map((k): [string, string] => [last(k), last(one)])));
  const isIn = (x: string, there: Set<string>): boolean => {
    if (there.has(x) || waits.has(x)) return true;
    const y = rename(x, to);
    return y !== x && (there.has(y) || waits.has(y));
  };
  const at = new Map(s.entries.map((e, i) => [e, i])), since = (a: Entry, e: Entry): boolean => at.get(a)! > at.get(e)! && hasSeen(a, e);
  // (the copy in the Trash of what is not deleted yet: the thing itself is there)
  const copies = new Set(s.groups.flatMap((g) => (g.contested ? g.with : [])));
  /** Whether someone who had seen `e` deleted, or put something else in place of, one of these. `mine`: for them (a deletion that waits is one only for who made it; a row's that came first is one for all, and what others typed in it waits). */
  const wasSeen = (e: Entry | null, key: string, gone: (v: Ver) => boolean, mine: boolean): boolean => s.versions(key).some((v, _, l) => !!v.entry && !v.undo && gone(v) && !takenBack(l).has(v) && (!v.group?.contested || (mine && v.entry.who === who) || v.group.wins) && (!e || v.entry === e || since(v.entry, e)));
  // (one picked in a decision says what the one it was picked from said: who had seen that one had seen it)
  const isDeleted = (v: Ver, mine: boolean): boolean => {
    const { reg } = v, e = v.origin.entry, none = (x: Ver): boolean => x.value === null;
    // (the comment was put away in its own place, by someone who had it there)
    if (reg.type === 'resolved') {
      const own = said(flagIn(v.value!) || '[]', true, false), has = (o: Ver): boolean => { const l = o.value === null ? [] : said(o.value, true, false); return l.length > 0 && own.every((t) => l.includes(t)); };
      const l = s.versions(flagOf(reg.item)), back = takenBack(l);
      if (l.some((x) => !!x.entry && x.entry !== e && !x.undo && !back.has(x) && x.over.some(has) && (x.value !== null || !e || since(x.entry, e)))) return true;
      // (or with all that it was in)
      if (l[0] && isDeleted({ ...l[0], origin: { ...l[0], entry: e } }, mine)) return true;
    }
    if (reg.file) {
      const text = reg.type === 'para' ? 'text' : 'json';
      if (reg.type !== 'file' && wasSeen(e, `${reg.file}@file`, (x) => x.value !== text, mine)) return true;
      if (reg.type === 'cell' && (wasSeen(e, `${reg.item}@r/${reg.part}`, none, mine) || wasSeen(e, `${reg.item}@c/${reg.col}`, none, mine))) return true;
      const other = (x: Ver): boolean => x.value === null || !HOLDERS.includes(x.value);
      if (reg.type !== 'value' && reg.type !== 'para' && reg.type !== 'file' && wasSeen(e, reg.item, other, mine)) return true;
      if (reg.type !== 'file' && reg.type !== 'para') for (let i = reg.item.lastIndexOf('/'); i >= reg.file.length; i = i > reg.file.length + 1 ? reg.item.lastIndexOf('/', i - 1) : -1) if (wasSeen(e, reg.item.slice(0, i), other, mine)) return true;
    }
    const seen = new Set<string>(), left = [reg.owner];
    for (let id = left.pop(); id !== undefined; id = left.pop()) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      if (wasSeen(e, `${id}@in`, (x) => x.value === null || inTrash(placeOf(x.value)), mine)) return true;
      for (const x of s.versions(`${id}@in`)) if (x.value) left.push(placeOf(x.value).up);
    }
    return false;
  };
  for (const key of s.regs()) {
    const l = s.versions(key), { reg } = l[0];
    // (a Trash entry's own note is there as long as something is in it)
    if (/^:trash\/[^/]+\/entry\.json$/.test(reg.file)) continue;
    if (!CHECKED.has(reg.type) || (reg.type === 'value' && kindAt(key) === 'quiet')) continue;
    const left = standing(s, key), unseen = new Set(notBefore(l));
    for (const v of [...left, ...unseen]) {
      if (v.value === null || v.value === '-' || v.value === 'text' || v.value === 'json' || HOLDERS.includes(v.value) || v.value.startsWith('=') || copies.has(v)) continue;
      // (a reference that is one with another is there under that one's name)
      const file = reg.type === 'node' ? ':project.json' : reg.type === 'file' || reg.type === 'para' || reg.file === REFS ? reg.file : reg.item;
      const says = (w: Ver): string[] => said(reg.type === 'resolved' ? flagIn(w.value!) || '[]' : w.value!, reg.type !== 'para', file === REFS);
      const places = reg.type === 'resolved' ? [file, flagOf(file)] : [file];
      const there = (x: Said, w = v): boolean => x.items.get(file)?.value === w.value || waiting.has(w) || ((reg.type !== 'value' || reg.file === REFS || x.items.has(reg.item)) && places.some((p) => says(w).every((t) => isIn(t, x.in(p)))));
      // (in the Trash it is there, but someone who had it must have put it there)
      const here = there(all) && !(v.entry && reg.owner && all.isTrashed(reg.owner)), mine = !own || v.entry?.who !== who || there(own) || (here && says(v).every((t) => isIn(t, beside) || places.some((p) => isIn(t, own.in(p))))) || left.some((x) => x !== v && x.value !== null && x.entry?.who === who && there(own, x));
      // (of several versions replaced at once, one was before whoever did it: that one may be gone)
      if (unseen.has(v)) { if (here || isDeleted(v, false)) unseen.delete(v); continue; }
      if ((!here && !isDeleted(v, false)) || (!mine && !isDeleted(v, true))) lost.push(`${key} ${v.entry?.id ?? ''}`.trimEnd());
    }
    for (const v of l) { const gone = v.over.filter((o) => unseen.has(o)); if (new Set(gone.map((o) => o.value)).size > 1) lost.push(`${key} ${gone.map((o) => o.entry?.id ?? '').join('+')}`); }
  }
  const folders = new Set(s.owners());
  // (which folders a list names is said by where each of them is, not here)
  // (what an entry could only say as a whole piece: gone when someone else's change to that piece is put in it)
  for (const e of s.entries) for (const [key, , kind, text] of e.exact ?? []) {
    const file = fileKeyOf(key);
    if (text === null || !file || s.items.get(key)?.value === text || said(text, kind !== 'text', file === REFS).every((x) => folders.has(x) || isIn(x, all.in(file)))) continue;
    const l = [...s.regs()].flatMap((k) => s.versions(k)[0]).filter((v) => v.reg.file === file);
    if (l.some((v) => s.versions(v.key).some((x) => x.entry && since(x.entry, e))) || (l[0] && isDeleted({ ...l[0], origin: { ...l[0], entry: e } }, false))) continue;
    lost.push(`${key} ${e.id}`);
  }
  return lost;
}
const last = (key: string): string => dec(key.slice(key.lastIndexOf('/') + 1));

/** What is wrong with a project's pieces when they are written as files and read again (empty: nothing). */
export function unreadable(items: Items, blobs: Blobs): string[] {
  const { files, missing } = filesOf(items, blobs, new Map());
  return [...missing, ...differences(itemsOf(files).items, items), ...[...files.keys()].filter((p) => p.startsWith('recovered/'))];
}
