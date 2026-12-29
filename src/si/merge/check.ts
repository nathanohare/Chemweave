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

import { pushAll } from '../../io/min-max';
import { normaliseDoi } from '../../document/references';
import { IDS_KEY } from '../ids';
import { parsePyJson } from '../pyjson';
import { differences, fieldsOf, fileOfPut, flagIn, hasSeen, rename, saidByPut, stoodFor, type Conflict, type Entry, type State, type Ver } from './engine';
import { atKey, dec, fileKeyOf, filesOf, itemsOf, ownerOf, type Blobs, type Items } from './items';
import { commentedOn, flagOf, HOLDERS, inTrash, isObj, kindAt, placeOf, type Reg } from './registers';

const CHECKED = new Set<Reg['type']>(['node', 'file', 'para', 'value', 'line', 'cell', 'reply', 'resolved']);
const REFS = ':references.json';
/** Joined cells come apart when something was typed in one of them. */
const LAYOUT = new Set(['colspan', 'rowspan', IDS_KEY]);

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

/** What waits, by the folder it is about. */
export type Waits = Map<string, Set<string>>;
const about = (key: string): string => commentedOn(key) ?? ownerOf(key);
/** Texts that wait in a conflict: they do so only for what that is about. */
export function waitIn(to: Waits, c: Conflict, texts: readonly string[]): void {
  for (const id of new Set([c.key, ...[...c.accept, ...c.reject].map(([k]) => k)].map(about).concat(c.ids ?? []))) { let l = to.get(id); if (!l) to.set(id, (l = new Set())); for (const t of texts) l.add(t); }
}
export const isHeld = (waits: Waits, key: string, text: string): boolean => !!waits.get(about(key))?.has(text);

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
    for (const left = [...v.over]; left.length;) { const o = left.pop()!; if (over.has(o)) continue; over.add(o); pushAll(left, o.over); }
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
  const back = takenBack(all), count = new Map<Ver, number>(), by = new Map<Ver, Ver[]>();
  for (const v of all) if (!v.undo) for (const o of v.over) { if (!back.has(v)) count.set(o, (count.get(o) ?? 0) + 1); const l = by.get(o); if (l) l.push(v); else by.set(o, [v]); }
  for (const v of all) {
    const e = v.entry;
    if (!e || v.undo || back.has(v) || e.restored !== undefined || e.deletions?.some((d) => d.decided && (d.of.includes(v.key) || d.with.includes(v.key)))) continue;
    // (a comment two people resolved is one: only who did differs)
    if (new Set(v.over.map((o) => (o.reg.type === 'resolved' && o.value !== null ? flagIn(o.value) : o.value))).size < 2 && !(v.over.length && !v.over.some((o) => o.entry?.who === e.who) && stays(all, v, back, by))) continue;
    const named = new Set((e.decisions ?? []).flatMap((d) => [...d.was.accept, ...d.was.reject]).filter(([k]) => k === v.key).map(([, id]) => id));
    // (or shown in it as the text itself: references that are one)
    const texts = (e.decisions ?? []).flatMap((d) => [...d.was.accept, ...d.was.reject]).flatMap(([k, , t]) => (k === v.key && t ? [fieldsOf(t) ?? {}] : [])), isShown = (t: string): boolean => texts.length > 0 && t.startsWith('{') && ((l) => l.length > 0 && texts.some((x) => l.every(([k, y]) => JSON.stringify(x[k]) === JSON.stringify(y))))(Object.entries(fieldsOf(t) ?? {}).filter(([k, y]) => k !== 'id' && y !== ''));
    for (const o of v.over) if (o.value !== null && o.value !== v.value && !o.weak && count.get(o) === 1 && !named.has(o.entry?.id ?? '') && !named.has(o.origin.entry?.id ?? '') && !isShown(o.value) && !o.entry?.decisions?.some((d) => e.decisions?.some((x) => x.conflict === d.conflict))) yield o;
  }
}

/** Whether a version of their own, that nobody they had seen replaced, was there beside what someone replaced: that is the one they had before them. */
function stays(all: readonly Ver[], v: Ver, back: ReadonlySet<Ver>, by: ReadonlyMap<Ver, readonly Ver[]>): boolean {
  const e = v.entry!;
  let own: Ver | undefined;
  for (let i = all.indexOf(v) - 1; i >= 0 && !own; i--) { const x = all[i]; if (x.entry?.who === e.who && !x.undo && !back.has(x) && !x.weak) own = x; }
  if (!own || own.value === v.over[0].value) return false;
  // (a reference that is one with another: what each says was shown there)
  if (own.reg.type !== 'para' && own.value?.startsWith('=')) return false;
  // (what went with something they took out, which waits when someone changed that: then the change is what is there)
  if (own.value === null && own.entry!.deletions?.some((d) => d.of.includes(v.key) || d.with.includes(v.key))) return false;
  // (replaced by one they had seen, or by one that such a one, or `v`, replaced)
  const seen = new Set<Ver>(), left = [own];
  for (let x = left.pop(); x; x = left.pop()) for (const r of by.get(x) ?? []) {
    if (r === v || (r.ord < v.ord && r.entry && hasSeen(e, r.entry))) return false;
    if (r.ord < v.ord && !seen.has(r)) { seen.add(r); left.push(r); }
  }
  return true;
}

/** What was entered that is nowhere any more, as `<register> <entry>` (empty: nothing). `who`: also what they entered that they do not have before them. */
export function lostIn(s: State, who: string | null = null): string[] {
  const all = new Said(s.items), own = who === null ? null : new Said(s.view(who).items), waits: Waits = new Map(), waiting = new Set<Ver>(), lost: string[] = [];
  /** What the other side of those says: everyone has that, and who has the waiting one is shown it beside theirs. */
  const beside: Waits = new Map();
  const wait = (c: Conflict, t: string | null | undefined, to = waits): void => { if (!t) return; const l = said(t, false, false); if (/^[[{]/.test(t)) for (const ref of [false, true]) pushAll(l, said(t, true, ref)); waitIn(to, c, l); };
  for (const c of s.conflicts) if (c.state === 'open') {
    // (only the side that waits, and whoever else says exactly that: the other one has to be there itself)
    wait(c, c.other);
    // (and what is in a row or column that is asked about)
    if (c.kind === 'part' && c.id.endsWith('|deleted')) wait(c, c.base);
    for (const [key, entry, text] of c.accept) { const v = entry === null ? undefined : s.version(key, entry); if (v) for (const x of s.versions(key)) if (x.value === v.value) waiting.add(x); for (const t of saidByPut(s, [key, entry, text])) wait(c, t);
      // (a whole file: with everything in it)
      const of = fileOfPut(s, [key, entry, text]);
      if (of) for (const k of s.regs()) if (k.startsWith(`${of.file}#`)) { const x = of.view.shown(k); if (x) waiting.add(x); }
    }
    if (own) for (const p of c.reject) for (const t of saidByPut(s, p)) wait(c, t, beside);
  }
  const to = new Map([...s.aliases].flatMap(([one, l]) => l.map((k): [string, string] => [last(k), last(one)])));
  const isIn = (x: string, there: Set<string>, key: string, held = waits): boolean => {
    const is = (y: string): boolean => there.has(y) || isHeld(held, key, y);
    if (is(x)) return true;
    const y = rename(x, to);
    return y !== x && is(y);
  };
  const at = new Map(s.entries.map((e, i) => [e, i])), since = (a: Entry, e: Entry): boolean => at.get(a)! > at.get(e)! && hasSeen(a, e);
  // (the copy in the Trash of what is not deleted yet: the thing itself is there)
  const copies = new Set(s.groups.flatMap((g) => (g.contested ? g.with : [])));
  /** Whether someone who had seen `e` deleted, or put something else in place of, one of these. `mine`: for them (a deletion that waits is one only for who made it, and a row's, column's or file's also for what they typed in it themselves; a row's that came first is one for all, and what others typed in it waits). */
  const wasSeen = (e: Entry | null, key: string, gone: (v: Ver) => boolean, mine: boolean): boolean => s.versions(key).some((v, _, l) => !!v.entry && !v.undo && gone(v) && !takenBack(l).has(v) && (!v.group?.contested || (mine && v.entry.who === who) || v.group.wins || ((v.group.kind === 'row' || (v.group.kind === 'file' && v.reg.type === 'file')) && v.entry.who === e?.who)) && (!e || v.entry === e || since(v.entry, e) || (!!v.group?.wins && v.group.letGo.has(e.who))));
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
  /** Whether what someone changed was in the Trash for them already: that is where they left it. */
  const wasInTrash = (e: Entry, owner: string): boolean => {
    const seen = new Set<string>(), left = [owner];
    // bounded: each folder is looked at once (seen)
    for (let id = left.pop(); id !== undefined; id = left.pop()) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      // (where they last saw it: something put back since the Trash is in use again)
      for (const x of stoodFor(s.versions(`${id}@in`), e, (v) => !v.entry || at.get(v.entry)! < at.get(e)!)) if (x.value) { if (inTrash(placeOf(x.value))) return true; left.push(placeOf(x.value).up); }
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
      // (a paragraph can say "text", "-" or "=…" itself: then that is what must be there)
      if (v.value === null || copies.has(v) || (reg.type !== 'para' && (v.value === '-' || v.value === 'text' || v.value === 'json' || HOLDERS.includes(v.value) || v.value.startsWith('=')))) continue;
      // (a reference that is one with another is there under that one's name)
      const file = reg.type === 'node' ? ':project.json' : reg.type === 'file' || reg.type === 'para' || reg.file === REFS ? reg.file : reg.item;
      const says = (w: Ver): string[] => said(reg.type === 'resolved' ? flagIn(w.value!) || '[]' : w.value!, reg.type !== 'para', file === REFS);
      const places = reg.type === 'resolved' ? [file, flagOf(file)] : [file];
      const there = (x: Said, w = v): boolean => x.items.get(file)?.value === w.value || waiting.has(w) || ((reg.type !== 'value' || reg.file === REFS || x.items.has(reg.item)) && places.some((p) => says(w).every((t) => isIn(t, x.in(p), key))));
      // (what they picked in something they deleted is someone else's: that everyone has it is enough)
      // (in the Trash it is there, but someone who had it must have put it there)
      const here = there(all) && !(v.entry && reg.owner && all.isTrashed(reg.owner) && !wasInTrash(v.entry, reg.owner)), mine = !own || v.entry?.who !== who || v.origin.entry?.who !== who || there(own) || (here && says(v).every((t) => isHeld(beside, key, t) || places.some((p) => isIn(t, own.in(p), key)))) || left.some((x) => x !== v && x.value !== null && x.entry?.who === who && there(own, x));
      // (of several versions replaced at once, one was before whoever did it: that one may be gone)
      if (unseen.has(v)) { if (here || isDeleted(v, false)) unseen.delete(v); continue; }
      if ((!here && !isDeleted(v, false)) || (!mine && !isDeleted(v, true))) lost.push(`${key} ${v.entry?.id ?? ''}`.trimEnd());
    }
    for (const v of l) { const gone = v.over.filter((o) => unseen.has(o)); if (new Set(gone.map((o) => o.value)).size > (new Set(v.over.map((o) => o.value)).size < 2 ? 0 : 1)) lost.push(`${key} ${gone.map((o) => o.entry?.id ?? '').join('+')}`); }
  }
  const folders = new Set(s.owners());
  // (which folders a list names is said by where each of them is, not here)
  // (what an entry could only say as a whole piece: gone when someone else's change to that piece is put in it)
  // (what someone else's change, or the project from the start, says is looked for as theirs)
  const known = new Map<string, Map<string, Set<Entry | null>>>();
  const whose = (file: string): Map<string, Set<Entry | null>> => {
    let m = known.get(file);
    if (!m) { known.set(file, (m = new Map())); for (const k of s.regs()) for (const v of s.versions(k)) if (v.reg.file === file && v.value !== null && !v.undo) for (const x of said(v.value, v.reg.type !== 'para', file === REFS)) { const l = m.get(x); if (l) l.add(v.entry); else m.set(x, new Set([v.entry])); } }
    return m;
  };
  for (const e of s.entries) for (const [key, , kind, text] of e.exact ?? []) {
    const file = fileKeyOf(key);
    if (text === null || !file || s.items.get(key)?.value === text || said(text, kind !== 'text', file === REFS).every((x) => folders.has(x) || isIn(x, all.in(file), key) || [...(whose(file).get(x) ?? [])].some((o) => o !== e))) continue;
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
