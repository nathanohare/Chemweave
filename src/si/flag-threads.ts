// What Chemweave adds to SI Assistant's flags (compound.json "flags": {field: {comment, by, at}}):
// replies, @mentions, resolving and flags on a section's heading, kept in a file of Chemweave's own
// in the project folder so SI Assistant's files stay as SI Assistant writes them:
//
//   chemweave-flags.json: {"version": 1,
//     "threads": {<anchor>: {"replies": [{"text", "by", "at", "to" (an answer to a resolved comment: that comment's "at")}], "resolved": {"by", "at", "flag": {comment, by, at, flag?}}}},
//     "notes": {<anchor>: {"comment", "by", "at", "flag": false (a comment only; absent: a flag)}}}
//
// Anchors: "c:<compound id>/<field>" is SI Assistant's own flag on a field (in compound.json);
// "s:<section id>/<id>" a flag or comment on a section's heading, and "n:<compound id>/<field>/<id>"
// one more on a compound's field (a comment left in the Live Preview), kept here only, as SI
// Assistant has neither. A resolved SI Assistant flag is taken out of compound.json (so SI
// Assistant's warnings clear too) and kept here with who resolved it; reopening puts it back.
// Deleting a flag deletes its thread too.

import { hashLong } from '../long-hash';

export const FLAGS_FILE = 'chemweave-flags.json';
const VERSION = 1;

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** A flag as SI Assistant keeps it: what to check, who flagged it and when (`flag` false: a comment only, Chemweave's). */
export interface FlagRecord { comment: string; by: string; at: string; flag?: false }
export interface FlagNote { text: string; by: string; at: string; to?: string }
export interface FlagThread {
  replies: FlagNote[];
  /** Resolved: who and when, and the flag as it was (put back on Reopen). */
  resolved?: { by: string; at: string; flag: FlagRecord };
}
export interface FlagFile {
  threads: Record<string, FlagThread>;
  /** Flags and comments kept here only (anchors "s:" and "n:"). */
  notes: Record<string, FlagRecord>;
  /** What else the file holds (places of a newer Chemweave or of a file changed by hand): not shown, and written back as it is. */
  other?: { top: Json; threads: Json; notes: Json };
}

/** Where a flag is: a compound's field, or a flag on a section's heading. */
export const compoundAnchor = (compound: string, field: string): string => `c:${compound}/${field}`;
export const sectionAnchor = (section: string, id: string): string => `s:${section}/${id}`;
export const noteAnchor = (compound: string, field: string, id: string): string => `n:${compound}/${field}/${id}`;
export type Anchor = { kind: 'compound'; id: string; field: string } | { kind: 'section'; id: string; note: string } | { kind: 'note'; id: string; field: string; note: string };
export function parseAnchor(a: string): Anchor | null {
  let m = /^c:([^/]+)\/([^/]+)$/.exec(a);
  if (m) return { kind: 'compound', id: m[1], field: m[2] };
  m = /^s:([^/]+)\/([^/]+)$/.exec(a);
  if (m) return { kind: 'section', id: m[1], note: m[2] };
  m = /^n:([^/]+)\/([^/]+)\/([^/]+)$/.exec(a);
  if (m) return { kind: 'note', id: m[1], field: m[2], note: m[3] };
  return null;
}

export const emptyFlagFile = (): FlagFile => ({ threads: {}, notes: {} });

export function flagRecord(v: unknown): FlagRecord | null {
  if (!isObj(v)) return null;
  return { comment: str(v.comment), by: str(v.by), at: str(v.at), ...(v.flag === false ? { flag: false as const } : {}) };
}

function note(v: unknown): FlagNote | null {
  if (!isObj(v) || !str(v.text).trim()) return null;
  return { text: str(v.text), by: str(v.by), at: str(v.at), ...(str(v.to) ? { to: str(v.to) } : {}) };
}

/** Set `o[k]`, also for a key such as "__proto__" (from the file). */
const put = (o: Json, k: string, v: unknown): void => { Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true }); };

/** The file as read; null when it is there but can't be read (it is then never written over). */
export function parseFlagFile(raw: string | null | undefined): FlagFile | null {
  if (raw === null || raw === undefined || !raw.trim()) return emptyFlagFile();
  let j: unknown;
  try { j = JSON.parse(raw); } catch { return null; }
  if (!isObj(j)) return null;
  // (written by a newer Chemweave: shown as far as it goes, never written over)
  if (typeof j.version === 'number' && j.version > VERSION) return null;
  const out = emptyFlagFile();
  const { version: _version, threads: _threads, notes: _notes, ...top } = j;
  const other = { top, threads: {} as Json, notes: {} as Json };
  if (isObj(j.threads)) {
    for (const [a, t] of Object.entries(j.threads)) {
      if (!parseAnchor(a) || !isObj(t)) { put(other.threads, a, t); continue; }
      const replies = Array.isArray(t.replies) ? t.replies.map(note).filter((n): n is FlagNote => !!n) : [];
      const r = isObj(t.resolved) ? t.resolved : null;
      const flag = r ? flagRecord(r.flag) : null;
      const thread: FlagThread = { replies };
      if (r && flag) thread.resolved = { by: str(r.by), at: str(r.at), flag };
      if (thread.replies.length || thread.resolved) out.threads[a] = thread;
    }
  }
  if (isObj(j.notes)) {
    for (const [a, v] of Object.entries(j.notes)) {
      const at = parseAnchor(a);
      const r = flagRecord(v);
      if (at && at.kind !== 'compound' && r) out.notes[a] = r; else put(other.notes, a, v);
    }
  }
  if ([other.top, other.threads, other.notes].some((x) => Object.keys(x).length)) out.other = other;
  return out;
}

export function flagFileJson(f: FlagFile): string {
  // (empty threads aren't kept)
  const threads = Object.fromEntries(Object.entries(f.threads).filter(([, t]) => t.replies.length || t.resolved));
  const o = f.other;
  return JSON.stringify({ ...o?.top, version: VERSION, threads: { ...o?.threads, ...threads }, notes: { ...o?.notes, ...f.notes } }, null, 2) + '\n';
}

let counter = 0;
export const newFlagId = (): string => `f-${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Whether two are one comment, whatever it says now: written by the same person at the same time (with no time, only one that says the same). */
const isOne = (a: FlagRecord, b: FlagRecord): boolean => a.by === b.by && a.at === b.at && (a.comment === b.comment || !Number.isNaN(Date.parse(a.at)));

/** The ID of the thread a resolved comment is set apart in: from the comment, so that every copy makes the same one. */
const apartId = (r: FlagRecord): string => `f-${hashLong(JSON.stringify([r.by, r.at, r.comment])).replaceAll(':', '-')}`;

/**
 * Sets apart each resolved comment in the thread of a field that has another one open now (`open`):
 * two people can comment on one field at once. It goes to a thread of its own, where a new flag on
 * the field puts it too. An answer goes with the comment that was the only one open when it was
 * written; when that can't be told, both have it, so that it stays when either is deleted. The
 * thread's ID comes from the comment, so that every copy that does this makes the same one.
 * Whether there were any.
 */
export function setOlderApart(f: FlagFile, open: (compound: string, field: string) => FlagRecord | null): boolean {
  let any = false, notes: Map<string, FlagThread[]> | null = null, reopened: Map<string, string[]> | null = null;
  /** The threads of their own on a field whose comment is open. */
  const openNotes = (main: string): string[] => {
    if (!reopened) { reopened = new Map(); for (const a of Object.keys(f.notes)) { const on = parseAnchor(a); if (on?.kind === 'note') { const k = compoundAnchor(on.id, on.field), l = reopened.get(k); if (l) l.push(a); else reopened.set(k, [a]); } } }
    return reopened.get(main) ?? [];
  };
  for (const [a, t] of Object.entries(f.threads)) {
    // (one set apart here, opened again by one person while another changed what it says: both wrote a thread the other
    // had not seen, so nothing asks. The open one is still as it was when set apart, as its ID says; what the resolved
    // one says is kept as an answer to it, so that neither is lost)
    const old = t.resolved, on = old ? parseAnchor(a) : null, now = on?.kind === 'note' ? f.notes[a] : undefined;
    if (!old || on?.kind !== 'note' || !now || !isOne(old.flag, now) || old.flag.comment === now.comment || on.note !== apartId(now)) continue;
    any = true;
    if (old.flag.comment.trim() && !t.replies.some((x) => x.text === old.flag.comment && x.by === old.flag.by && x.at === old.flag.at)) t.replies.push({ text: old.flag.comment, by: old.flag.by, at: old.flag.at });
    delete t.resolved;
  }
  for (const [main, t] of Object.entries(f.threads)) {
    const old = t.resolved, at = old ? parseAnchor(main) : null, now = at?.kind === 'compound' ? open(at.id, at.field) : null;
    if (!old || at?.kind !== 'compound' || !now || isOne(old.flag, now)) continue;
    any = true;
    // (after both were written: the open one's once the other was resolved. With a time that can't be read, or before both: with both)
    const [from, until, since] = [old.flag.at, old.at, now.at].map((x) => Date.parse(x)), isAfter = (r: FlagNote, x: number): boolean => !(Date.parse(r.at) < x), named = (r: FlagNote): boolean => r.to !== undefined && (r.to === old.flag.at || r.to === now.at), forOld = (r: FlagNote): boolean => (named(r) ? r.to === old.flag.at : isAfter(r, from) && !(isAfter(r, since) && Date.parse(r.at) > until)), forNow = (r: FlagNote): boolean => (named(r) ? r.to === now.at : isAfter(r, since));
    const answers = t.replies.filter((r) => forOld(r) || !forNow(r)), left = t.replies.filter((r) => forNow(r) || !forOld(r));
    if (!notes) { notes = new Map(); for (const [a, x] of Object.entries(f.threads)) { const on = x.resolved ? parseAnchor(a) : null; if (on?.kind === 'note') { const k = compoundAnchor(on.id, on.field), l = notes.get(k); if (l) l.push(x); else notes.set(k, [x]); } } }
    // (a copy that flagged the field again has put it in one already)
    // (or it is open again in one of its own, whatever it says now: it stays so, with these answers too. So does one that was changed there since)
    const own = noteAnchor(at.id, at.field, apartId(old.flag));
    const again = own in f.notes ? own : openNotes(main).find((a) => isOne(f.notes[a], old.flag) && f.notes[a].comment === old.flag.comment);
    const there = again !== undefined ? threadOf(f, again) : notes.get(main)?.find((x) => isOne(x.resolved!.flag, old.flag) && x.resolved!.flag.comment === old.flag.comment) ?? threadOf(f, own);
    for (const r of answers) if (!there.replies.some((x) => x.text === r.text && x.by === r.by && x.at === r.at)) there.replies.push({ ...r });
    if (again === undefined) there.resolved ??= old;
    if (left.length) f.threads[main] = { replies: left }; else delete f.threads[main];
  }
  return any;
}

/** The thread of a flag, made when missing. */
export function threadOf(f: FlagFile, anchor: string): FlagThread {
  return f.threads[anchor] ?? (f.threads[anchor] = { replies: [] });
}

/**
 * The people a text mentions: each "@" followed by one of `people`' names (the longest that
 * fits, so "@Alex Example" is Alex Example, not someone called Alex), in the order mentioned.
 */
export function mentionsIn(text: string, people: readonly string[]): string[] {
  const names = [...new Set(people.map((p) => p.trim()).filter(Boolean))];
  const out: string[] = [];
  for (const [a, b] of mentionRanges(text, names)) {
    const who = names.find((n) => n.toLowerCase() === text.slice(a + 1, b).toLowerCase());
    if (who && !out.includes(who)) out.push(who);
  }
  return out;
}

/** How much of a text's start is `name`, in any capitals; 0 when it does not start with it. (Small letters can be longer than the capital: İ, also typed as i and a dot.) */
function nameEnd(text: string, name: string): number {
  const want = name.toLowerCase();
  if (text.slice(0, name.length).toLowerCase() === want) return Math.min(name.length, text.length);
  let at = 0, k = 0;
  // bounded: by the name's length (one letter at a time, to the first that differs)
  while (at < want.length && k < text.length) {
    const letter = String.fromCodePoint(text.codePointAt(k)!), small = letter.toLowerCase();
    if (!want.startsWith(small, at)) return 0;
    at += small.length; k += letter.length;
  }
  return at === want.length ? k : 0;
}

/** Where the mentions are in a text: [start, end) of each "@Name", for showing them. */
export function mentionRanges(text: string, people: readonly string[]): [number, number][] {
  const names = [...new Set(people.map((p) => p.trim()).filter(Boolean))];
  const out: [number, number][] = [];
  let last = 0;
  for (let i = text.indexOf('@'); i >= 0; i = text.indexOf('@', i + 1)) {
    // (not an e-mail address, nor inside a mention already found)
    if (i < last || (i > 0 && /[\p{L}\p{N}_.]/u.test(text[i - 1]))) continue;
    const rest = text.slice(i + 1);
    let end = 0;
    for (const n of names) { const e = nameEnd(rest, n); if (e > end && !/[\p{L}\p{N}\u0300-\u036f]/u.test(rest[e] ?? '')) end = e; }
    if (end) { out.push([i, i + 1 + end]); last = i + 1 + end; }
  }
  return out;
}
