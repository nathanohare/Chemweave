// What changed in each version, for the What's New window (src/ui/whats-new-window.ts). The app
// carries the newest versions' changes (whats-new.json, made by scripts/changelog.mjs app when it is
// built), every one of them and with no connection needed. CHANGELOG.md on GitHub has the versions
// before those, and one newer than this copy of the app that an update offers.

import { NO_AREA, AREAS, areaOf } from '../scripts/change-areas.mjs';
import { LEFT_OUT, cleanNotes, compareVersions, noteLine } from './updates';

/** The kinds of change, in the order they are listed (scripts/changelog.mjs, TYPES). */
export const CHANGE_TYPES = ['Added', 'Changed', 'Fixed', 'Removed', 'Under the hood'] as const;
export type ChangeType = (typeof CHANGE_TYPES)[number];
/** The kinds people notice: what the filters are for (Under the hood has a group of its own). */
export const SEEN_TYPES = CHANGE_TYPES.slice(0, 4);
export const UNDER_THE_HOOD: ChangeType = 'Under the hood';

export interface VersionNotes {
  /** '' for a build with no number of its own (the web version). */
  version: string;
  /** Year-month-day, or '' when it isn't known. */
  date: string;
  highlights: string[];
  changes: { type: ChangeType; text: string }[];
  /** Changes its release notes left out (they are cut to fit GitHub's limit), when that is all there is to read. */
  missing?: number;
}

/** The app's own data file, read once checked (anything else in it is left out). */
export function readBundled(data: unknown): VersionNotes[] {
  const list = (data as { versions?: unknown } | null)?.versions;
  if (!Array.isArray(list)) return [];
  const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string') : []);
  return list.flatMap((v: { version?: unknown; date?: unknown; highlights?: unknown; changes?: unknown } | null) => {
    if (typeof v?.version !== 'string' || !Array.isArray(v.changes)) return [];
    const changes = v.changes.flatMap((c: unknown) => {
      const [t, text] = Array.isArray(c) ? c : [];
      const type = Number.isInteger(t) ? CHANGE_TYPES[t as number] : undefined;
      return type && typeof text === 'string' ? [{ type, text }] : [];
    });
    return [{ version: v.version, date: typeof v.date === 'string' ? v.date : '', highlights: texts(v.highlights), changes }];
  });
}

/** One line of a list of changes without its pull request number at the end ("... (#40)"). */
const withoutPr = (text: string): string => text.replace(/ ?\(#\d+\)$/, '');

/** Lines of cleaned notes (cleanNotes) as changes: under their headings, or all as Changed when there are none (older releases). */
function changesOf(lines: readonly string[]): Pick<VersionNotes, 'highlights' | 'changes' | 'missing'> {
  const highlights: string[] = [], changes: VersionNotes['changes'] = [];
  let type: ChangeType | 'Highlights' = 'Changed', missing = 0;
  for (const line of lines) {
    if (/^#{1,6}\s+Highlights$/i.test(line)) { type = 'Highlights'; continue; }
    const { heading, text } = noteLine(line);
    if (heading) { type = CHANGE_TYPES.find((t) => t.toLowerCase() === heading.toLowerCase())!; continue; }
    if (!text) continue;
    const more = LEFT_OUT.exec(text);
    if (more) missing += +more[1];
    else if (type === 'Highlights') highlights.push(withoutPr(text));
    else changes.push({ type, text: withoutPr(text) });
  }
  return { highlights, changes, ...(missing ? { missing } : {}) };
}

/** A release's own notes from GitHub, for when nothing fuller can be read. */
export function readNotes(notes: string, version: string): VersionNotes {
  return { version: version.replace(/^v/, ''), date: '', ...changesOf(cleanNotes(notes).split('\n')) };
}

/** CHANGELOG.md's versions, newest first ("## 0.1.388 (2026-12-29)" and what is under it). */
export function readChangelog(md: string): VersionNotes[] {
  return md.split(/^## /m).slice(1).flatMap((part) => {
    const end = part.indexOf('\n');
    const head = /^(\d+(?:\.\d+)+)(?: \((\d{4}-\d\d-\d\d)\))?/.exec(part);
    if (!head) return [];
    return [{ version: head[1], date: head[2] ?? '', ...changesOf(end < 0 ? [] : cleanNotes(part.slice(end)).split('\n')) }];
  });
}

/** Two lists of versions as one, newest first; a version in both is taken from `a`, unless only `b` has all of it. */
export function mergeVersions(a: readonly VersionNotes[], b: readonly VersionNotes[]): VersionNotes[] {
  // (the web version's own build has no number: it holds what every version published since the
  // newest numbered one beside it brought, so those are not listed a second time)
  const own = a.some((v) => !v.version) ? a.find((v) => v.version)?.version : undefined;
  const by = new Map(b.filter((v) => !own || compareVersions(v.version, own) <= 0).map((v) => [v.version, v]));
  for (const v of a) if (!v.missing || !by.has(v.version)) by.set(v.version, v);
  return [...by.values()].sort((x, y) => (!x.version ? -1 : !y.version ? 1 : compareVersions(y.version, x.version)));
}

/** The versions newer than `after` ('' for only the newest), up to `upTo`. */
export function versionsSince(list: readonly VersionNotes[], after: string, upTo?: string): VersionNotes[] {
  const upto = upTo ? list.filter((v) => !v.version || compareVersions(v.version, upTo) <= 0) : [...list];
  return after ? upto.filter((v) => !v.version || compareVersions(v.version, after) > 0) : upto.slice(0, 1);
}

/** A change as the window lists it. */
export interface Change {
  type: ChangeType;
  area: string;
  /** The feature or page inside the area ("Review"), or ''. */
  part: string;
  text: string;
  version: string;
  /** What a search looks in, in small letters. */
  lower: string;
}

/** Units and prefixes, small wherever they stand (Mg is magnesium, not a milligram). */
const STAY_SMALL = /^(?:[kmn]g|[cmnpk]m|m?mol|m[ls]|m?bar|dpp[a-z]*|ppm|ppb|equiv|cis|trans|tert|sec|iso|rac|fac|mer|ortho|meta|para|syn|anti|endo|exo)\b/;

/** A sentence that lost the area it began with, starting with a capital: only an ordinary word (not pKa, tert-butyl or n). */
export function capitalized(text: string): string {
  if (STAY_SMALL.test(text)) return text;
  return /^[a-z]{2,}(?=[\s,'’])/.test(text) || /^a\s/.test(text) ? text[0].toUpperCase() + text.slice(1) : text;
}

/** An *italic* prefix or word of chemistry; not a SMILES of aromatic atoms between two open ends (*cc*). */
const ITALIC = /(^|[^*])\*(tert|sec|cis|trans|fac|mer|syn|anti|rac|ortho|meta|para|exo|endo|[a-z](?=\*-))\*(?!\*)/g;

/**
 * A change file's text without its Markdown: backticks round a name typed as it is, **bold**, and
 * *italic* small words (*tert*). An asterisk that is part of a pattern or a SMILES stays, and so does
 * anything in backticks.
 */
export function plainText(text: string): string {
  return text.split('`').map((s, i) => (i % 2 ? s : s.replace(/\*\*([^\s*][^*]*)\*\*/g, '$1').replace(ITALIC, '$1$2'))).join('');
}

/** Every change of these versions, with its area, in the versions' order. */
export function listChanges(versions: readonly VersionNotes[]): Change[] {
  return versions.flatMap((v) => v.changes.map(({ type, text }) => {
    const a = type === UNDER_THE_HOOD ? { area: UNDER_THE_HOOD, part: '', text } : areaOf(text);
    const said = plainText(a.area === NO_AREA ? text : capitalized(a.text));
    return { type, area: a.area, part: plainText(a.part), text: said, version: v.version, lower: `${plainText(text)} ${a.area}`.toLowerCase() };
  }));
}

export interface ChangeGroup { name: string; count: number; parts: { name: string; changes: Change[] }[] }

const AREA_ORDER = [...AREAS.map((a) => a.name), NO_AREA];

/** The changes in groups: by area with the kinds inside, or by kind with the areas inside. Under the hood is a group of its own, last, either way. */
export function groupChanges(changes: readonly Change[], by: 'area' | 'type'): ChangeGroup[] {
  const outer = by === 'area' ? AREA_ORDER : SEEN_TYPES as readonly string[];
  const inner = by === 'area' ? SEEN_TYPES as readonly string[] : AREA_ORDER;
  const cells = new Map<string, Map<string, Change[]>>();
  for (const c of changes) {
    const [o, i] = c.type === UNDER_THE_HOOD ? [UNDER_THE_HOOD, UNDER_THE_HOOD] : by === 'area' ? [c.area, c.type] : [c.type, c.area];
    let row = cells.get(o);
    if (!row) cells.set(o, row = new Map());
    const cell = row.get(i);
    if (cell) cell.push(c); else row.set(i, [c]);
  }
  return [...outer, UNDER_THE_HOOD].flatMap((name) => {
    const row = cells.get(name);
    if (!row) return [];
    const parts = (name === UNDER_THE_HOOD ? [UNDER_THE_HOOD] : inner).flatMap((n) => (row.has(n) ? [{ name: n, changes: row.get(n)! }] : []));
    return [{ name, count: parts.reduce((n, p) => n + p.changes.length, 0), parts }];
  });
}

/** Every version's changes, on GitHub (the desktop app's security policy allows exactly this address). */
export const CHANGELOG_URL = 'https://raw.githubusercontent.com/nathanohare/Chemweave/main/CHANGELOG.md';

let bundled: Promise<VersionNotes[]> | null = null;

/** The changes this copy of the app carries; none in a copy built without them (one run from the code). */
export function bundledVersions(): Promise<VersionNotes[]> {
  bundled ??= fetch('./whats-new.json').then(async (r) => (r.ok ? readBundled(await r.json()) : [])).catch(() => []).then((list) => {
    // (a read that failed is tried again the next time)
    if (!list.length) bundled = null;
    return list;
  });
  return bundled;
}

let published: VersionNotes[] | null = null;
let reading: Promise<VersionNotes[]> | null = null;
/** How long GitHub is waited for, in milliseconds (the file is a few megabytes). */
const GITHUB_WAIT = 60_000;

/**
 * Every version published, from CHANGELOG.md on GitHub. Throws when it can't be read. What was read
 * is kept while the app runs, and read again only for a version (`need`) it doesn't have.
 */
export async function publishedVersions(need = ''): Promise<VersionNotes[]> {
  if (published && (!need || published.some((v) => v.version === need))) return published;
  // (asked for twice at once: one read does for both)
  reading ??= readPublished().finally(() => { reading = null; });
  return reading;
}

async function readPublished(): Promise<VersionNotes[]> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), GITHUB_WAIT);
  try {
    const r = await fetch(CHANGELOG_URL, { signal: stop.signal });
    if (!r.ok) throw new Error(`GitHub said ${r.status}`);
    const list = readChangelog(await r.text());
    if (list.length) published = list;
    return list;
  } finally {
    clearTimeout(timer);
  }
}
