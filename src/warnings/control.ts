// What the person has chosen to see of the warnings: which types are listed and which a review stops on
// (Settings ▸ Warnings, kept with the settings), which types are off in this file, and which single warnings
// are ignored (both kept in the file). Nothing here checks anything, and nothing here ever stops anything.

import { currentId, WARNING_TYPES, warningType, type WarningId, type WarningType } from './types';

/** Something a check found: its type (types.ts), what to say, and the facts it was made from. */
export interface Finding {
  type: WarningId;
  text: string;
  /** What it was made from beyond the atom, bond or text it is on (facts.ts): a dismissal lasts while this is the same. */
  facts?: string;
  /** Other atoms it is about: what an atom sits on or near. */
  with?: number[];
  /** Bonds it is as much on as the one it is given on: those of a ring. */
  ring?: number[];
  /** A change that is certainly what was meant (fixes.ts). */
  fix?: 'plus' | 'ion-charge' | 'stereo' | 'line';
}

/** Where a warning may show: the Warnings list (and the marks on the drawing), or Review Warnings. */
export type WarningPlace = 'list' | 'review';

/** Each type's switches where they differ from the type's own. */
export type WarningSwitches = Record<string, { list?: boolean; review?: boolean }>;

/** The person's switches (Settings ▸ Warnings), and a number that goes up when one changes. */
export const warningPrefs: { switches: WarningSwitches; version: number } = { switches: {}, version: 0 };

export function setWarningSwitches(next: WarningSwitches): void {
  warningPrefs.switches = next;
  warningPrefs.version++;
  for (const f of listeners) f();
}

const listeners = new Set<() => void>();
/** Be told when the switches change (the typing preferences hold some of them too: text/typing.ts). */
export function onWarningSwitches(f: () => void): void { listeners.add(f); }

const usual = (t: WarningType | undefined, place: WarningPlace): boolean => place === 'review' || !t?.reviewOnly;

/** Whether the person wants a type in this place, in every file. */
export function switchOn(id: string, place: WarningPlace, switches: WarningSwitches = warningPrefs.switches): boolean {
  const now = currentId(id);
  return switches[now]?.[place] ?? usual(warningType(now), place);
}

/** The switches with one type's changed (what is the type's own is not kept, so a better default reaches everyone who never chose). */
export function withSwitch(switches: WarningSwitches, id: string, change: { list?: boolean; review?: boolean }): WarningSwitches {
  const now = currentId(id), t = warningType(now), one: { list?: boolean; review?: boolean } = { ...switches[now] };
  for (const place of ['list', 'review'] as const) {
    if (change[place] === undefined) continue;
    if (change[place] === usual(t, place)) delete one[place]; else one[place] = change[place];
  }
  const { [now]: _was, ...rest } = switches;
  return Object.keys(one).length ? { ...rest, [now]: one } : rest;
}

/** The switches as read from saved settings (anything else left out; a type this version doesn't know is kept for the one that does). */
export function cleanSwitches(raw: unknown): WarningSwitches {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  let out: WarningSwitches = {};
  for (const [id, v] of Object.entries(raw).slice(0, MOST)) {
    if (!soundId(id) || !v || typeof v !== 'object') continue;
    const { list, review } = v as { list?: unknown; review?: unknown };
    out = withSwitch(out, id, { ...(typeof list === 'boolean' ? { list } : {}), ...(typeof review === 'boolean' ? { review } : {}) });
  }
  return out;
}

/** The switches with a type turned off everywhere, or on again as it usually is. */
export const withOffEverywhere = (switches: WarningSwitches, id: string, off: boolean): WarningSwitches =>
  withSwitch(switches, id, off ? { list: false, review: false } : { list: usual(warningType(currentId(id)), 'list'), review: usual(warningType(currentId(id)), 'review') });

/** Turned off everywhere: neither listed nor reviewed. */
export const offEverywhere = (id: string): boolean => !switchOn(id, 'list') && !switchOn(id, 'review');

/** Whether a type is one that a drawing, document or workbook (`structure`) or an SI project (`si`) has. Both have text. */
const inFile = (t: WarningType, area: 'structure' | 'si'): boolean => t.area === area || t.area === 'text';

/** Turned off everywhere, of the types a file has. */
export const typesOff = (area: 'structure' | 'si'): WarningType[] => (WARNING_TYPES as readonly WarningType[]).filter((t) => inFile(t, area) && offEverywhere(t.id));

/** Whether a type shows in a place, with the file's own list of types that are off. `any`: whatever is off. */
export function typeShown(id: string, place: WarningPlace | 'any', fileOff: readonly string[] | undefined): boolean {
  if (place === 'any') return true;
  return switchOn(id, place) && !(fileOff?.length && isOff(fileOff, id));
}

const isOff = (off: readonly string[], id: string): boolean => { const now = currentId(id); return off.some((x) => currentId(x) === now); };

// ---------------------------------------------------------------- what is saved in a file

/** An id as it may stand in a file: a newer version's, not known here, is kept as it is. */
const ID = /^[a-z][a-z0-9]*(?:[.-][a-z0-9]+){0,12}$/;
const MOST = 200;
const soundId = (x: unknown): x is string => typeof x === 'string' && x.length <= 80 && ID.test(x);

/** A file's list of types that are off, as read from it (anything else left out); undefined when there is none. */
export function cleanTypesOff(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = [...new Set(raw.slice(0, MOST).filter(soundId))].sort();
  return out.length ? out : undefined;
}

/** The file's list with a type turned off or on again. */
export function withTypeOff(off: readonly string[] | undefined, id: string, isNowOff: boolean): string[] | undefined {
  const now = currentId(id), rest = (off ?? []).filter((x) => currentId(x) !== now);
  return cleanTypesOff(isNowOff ? [...rest, now] : rest);
}

/** A file's list of types that are off with those it has itself on again (one no version here knows counts as its own); null: none is left, undefined: none was off. */
export function withoutArea(off: readonly string[] | undefined, area: 'structure' | 'si'): string[] | null | undefined {
  const left = (off ?? []).filter((id) => { const t = warningType(currentId(id)); return t && !inFile(t, area); });
  return left.length === (off?.length ?? 0) ? undefined : cleanTypesOff(left) ?? null;
}

/** A slip in text as a file's list of ignored ones names it: its type and its words, so it is the same wherever it is written in the file. */
export const slipKey = (type: string, words: string): string => `${currentId(type)}|${words.replace(/\s+/g, ' ').trim().slice(0, 120)}`;
const MOST_SLIPS = 1000;

/** A file's list of ignored slips in its text, as read from it (anything else left out; the newest where there are too many); undefined when there is none. */
export function cleanIgnoredText(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = [...new Set(raw.slice(-MOST_SLIPS).filter((x): x is string => typeof x === 'string' && x.length <= 201 && soundId(x.split('|', 1)[0]) && x.includes('|')))];
  return out.length ? out : undefined;
}

/** What a file keeps of the person's choices about its warnings: the types that are off, and the slips in its text that are ignored. */
export interface FileChoices { warningsOff?: string[]; textIgnored?: string[] }

/** The warnings ignored on one atom, bond, text box or shape: each type with the code of the facts it was ignored for. */
export type Ignored = Record<string, string>;

/** What can have its warnings ignored. */
export interface Ignores {
  /**
   * Every warning on it is ignored. On its own, from an older version or another program: whatever they are and will be.
   * With `ignored`, it only tells other programs so: `ignored` says which.
   */
  ignoreWarnings?: boolean;
  ignored?: Ignored;
}

/** Ignored warnings as read from a file (anything else left out); undefined when there are none. */
export function cleanIgnored(raw: unknown): Ignored | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: Ignored = {};
  for (const [id, code] of Object.entries(raw).slice(0, MOST)) if (soundId(id) && typeof code === 'string' && /^[0-9a-z.]{1,40}$/.test(code)) out[id] = code;
  return Object.keys(out).length ? out : undefined;
}

/** Whether warnings of a type are ignored on something, whatever they were ignored for. */
export function ignoresType(x: Ignores, id: string): boolean {
  if (!x.ignored) return !!x.ignoreWarnings;
  const now = currentId(id);
  return Object.keys(x.ignored).some((k) => currentId(k) === now);
}

/** Whether one warning is ignored; `code` is asked for only when its type is. */
export function isIgnored(x: Ignores, id: string, code: () => string): boolean {
  if (!x.ignored) return !!x.ignoreWarnings;
  const now = currentId(id), kept = x.ignored[now] ?? Object.entries(x.ignored).find(([k]) => currentId(k) === now)?.[1];
  return kept !== undefined && kept === code();
}

/** `ignored` with a type's warning ignored for these facts, or (null) no longer ignored. */
export function withIgnored(was: Ignored | undefined, id: string, code: string | null): Ignored | undefined {
  const now = currentId(id), out: Ignored = {};
  for (const [k, v] of Object.entries(was ?? {})) if (currentId(k) !== now) out[k] = v;
  if (code !== null) out[now] = code;
  return Object.keys(out).length ? out : undefined;
}

/** The hidden tag that keeps them in a CDXML or CDX file. `all`: the file's own mark that every warning is ignored is there too. */
export const ignoredTag = (x: Ignores): string | null => (x.ignored ? JSON.stringify({ v: 1, ...(x.ignoreWarnings ? { all: true } : {}), types: x.ignored }) : null);

/**
 * What a file says is ignored on something, from the tag above (null: none) and the mark other programs know (`mark`).
 * A mark the tag doesn't know of was set in another program: every warning is ignored, as it says. One the tag has and
 * the file no longer does was taken away there: none is.
 */
export function readIgnored(tag: string | null | undefined, mark: boolean): Ignores {
  const blanket: Ignores = mark ? { ignoreWarnings: true } : {};
  if (!tag) return blanket;
  let v: { all?: unknown; types?: unknown } | null;
  try { v = JSON.parse(tag) as typeof v; } catch { return blanket; }
  const ignored = cleanIgnored(v?.types);
  if (!ignored || !v) return blanket;
  if (v.all === true) return mark ? { ignoreWarnings: true, ignored } : {};
  return mark ? blanket : { ignored };
}
