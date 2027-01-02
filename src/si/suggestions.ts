// Values Chemweave read but isn't sure of. Such a value is never written into its box: the box stays
// empty, and what was read waits beside it as a suggestion to accept, reject or edit (ui/si-suggestions.ts).
//
// A suggestion is kept in its field's own value, so it is saved, undone, merged and moved with it:
//
//   values.hrms: {"found": "139.0313", "undecided": {"adduct": {
//     "why": "No adduct is printed",
//     "readings": [{"label": "[M+H]⁺", "note": "…", "set": {"adduct": "[M+H]+", "formula": "C12H19N"}}],
//     "source": {"file": "Example SI.pdf", "page": 8, "text": "HRMS (ESI) …", "mark": "calcd for …"},
//     "rejected": {"by", "at"}}}}
//
// It counts only while its box is empty: anything accepted or typed there, in an older version too,
// decides it, and emptying the box brings it back. A rejected one stays, so that the box is known to be empty on
// purpose and no default is read into it.

import { cloneJson } from './pyjson';

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');

/** Where a parts field keeps the suggestions for its empty boxes, by the box's key. */
export const UNDECIDED_KEY = 'undecided';

/** One way to read what is printed: how it is shown, what it says about the compound, and the boxes it fills. */
export interface Reading { label: string; note?: string; set: Record<string, string> }
export interface SuggestionSource { file?: string; page?: number; text: string; /** The part of `text` the value was read from. */ mark?: string }
export interface Suggestion {
  /** Why it is not certain, in a few words. */
  why: string;
  /** None: nothing could be read, only the lines are shown. */
  readings: Reading[];
  source?: SuggestionSource;
  /** Something known speaks against the readings, or the ion is a rare one: not among those accepted together. */
  doubtful?: true;
  /** The other boxes its accepted reading filled: emptied again with its own box. What was typed in them stays. */
  filled?: string[];
  rejected?: { by: string; at: string };
}

function readingOf(v: unknown): Reading | null {
  if (!isObj(v) || !str(v.label) || !isObj(v.set)) return null;
  const set = Object.fromEntries(Object.entries(v.set).filter(([, x]) => typeof x === 'string')) as Record<string, string>;
  return { label: str(v.label), ...(str(v.note) ? { note: str(v.note) } : {}), set };
}

/** The suggestion for a field's empty box, open or rejected; null when there is none or the box is filled. */
export function suggestionOf(value: unknown, part: string): Suggestion | null {
  if (!isObj(value) || str(value[part]).trim() || !isObj(value[UNDECIDED_KEY])) return null;
  const all = value[UNDECIDED_KEY], s = Object.hasOwn(all, part) ? all[part] : null;
  if (!isObj(s)) return null;
  const from = isObj(s.source) && str(s.source.text) ? s.source : null, no = isObj(s.rejected) ? s.rejected : null;
  return {
    why: str(s.why),
    // (a reading that doesn't fill its own box can't be accepted)
    readings: (Array.isArray(s.readings) ? s.readings : []).map(readingOf).filter((r): r is Reading => !!r?.set[part]?.trim()),
    ...(from ? { source: { text: str(from.text), ...(str(from.file) ? { file: str(from.file) } : {}), ...(Number(from.page) > 0 ? { page: Number(from.page) } : {}), ...(str(from.mark) ? { mark: str(from.mark) } : {}) } } : {}),
    ...(s.doubtful === true ? { doubtful: true as const } : {}),
    ...(Array.isArray(s.filled) ? { filled: s.filled.filter((k): k is string => typeof k === 'string') } : {}),
    ...(no ? { rejected: { by: str(no.by), at: str(no.at) } } : {}),
  };
}

/** Whether a box is empty because its value isn't decided, or was left empty on purpose: no default is read into it. */
export const isUndecided = (value: unknown, part: string): boolean => !!suggestionOf(value, part);

/** Put a suggestion (none: take it off) at a field's box. */
export function setSuggestion(value: Json, part: string, s: Suggestion | null): void {
  const all = isObj(value[UNDECIDED_KEY]) ? { ...value[UNDECIDED_KEY] } : {};
  if (s) all[part] = s; else delete all[part];
  if (Object.keys(all).length) value[UNDECIDED_KEY] = all; else delete value[UNDECIDED_KEY];
}

/** Whether a box holds what an accepted reading of `part` put there, not what someone typed. */
export const isFilled = (value: Json, part: string, box: string): boolean => !!suggestionOf({ ...value, [part]: '' }, part)?.filled?.includes(box);

/** The field's value with a reading accepted. Another box it fills (an HRMS formula) is left as it is when something is typed there. */
export function accepted(value: Json, part: string, r: Reading): Json {
  const next = cloneJson(value) as Json, s = suggestionOf(next, part), filled: string[] = [];
  for (const [k, t] of Object.entries(r.set)) if (k === part) next[k] = t; else if (!str(next[k]).trim()) { next[k] = t; filled.push(k); }
  if (s) setSuggestion(next, part, { ...s, filled });
  return next;
}

/**
 * The value with a box typed in. One of its readings, typed out, is accepted whole; anything else
 * (or nothing) takes back what a reading accepted before had put in the other boxes.
 */
export function withTyped(value: Json, part: string, text: string, isSame: (a: string, b: string) => boolean = (a, b) => a === b): Json {
  const s = suggestionOf({ ...value, [part]: '' }, part), next = { ...value, [part]: text };
  // (a box typed in by hand is no longer one that a reading filled)
  if (isObj(next[UNDECIDED_KEY])) next[UNDECIDED_KEY] = Object.fromEntries(Object.entries(next[UNDECIDED_KEY]).map(([k, x]) => [k, isObj(x) && Array.isArray(x.filled) ? { ...x, filled: x.filled.filter((f) => f !== part) } : x]));
  if (!s) return next;
  const was = str(value[part]).trim(), same = (t: string) => s.readings.find((r) => t && isSame(r.set[part], t)), old = same(was), now = same(text.trim());
  if (old && old !== now) for (const [k, t] of Object.entries(old.set)) if (s.filled?.includes(k) && next[k] === t) delete next[k];
  if (!now || now === old) return next;
  return { ...accepted({ ...next, [part]: '' }, part, now), [part]: text };
}

/** The value with its suggestion rejected: the box stays empty. */
export function rejected(value: Json, part: string, by: string, at: string): Json {
  const next = cloneJson(value) as Json, s = suggestionOf(next, part);
  if (s) setSuggestion(next, part, { ...s, rejected: { by, at } });
  return next;
}

/** The value with a rejected suggestion open again. */
export function reopened(value: Json, part: string): Json {
  const next = cloneJson(value) as Json, s = suggestionOf(next, part);
  if (s) { const { rejected: _rejected, ...rest } = s; setSuggestion(next, part, rest); }
  return next;
}

/** The boxes of a field that have a suggestion, in the order kept. */
export const suggestedParts = (value: unknown): string[] => (isObj(value) && isObj(value[UNDECIDED_KEY]) ? Object.keys(value[UNDECIDED_KEY]).filter((k) => isUndecided(value, k)) : []);
