// The manuscript check (SI Assistant SPEC §13o): does the manuscript agree with the SI? A port of
// Chem SI Assistant's core/manuscript.py.
//
// The person adds the manuscript (PDF, Word .docx, or a Chemweave document, which is saved as
// .docx) and its ChemDraw files (.cdxml) to the project's manuscript/ folder (never printed).
// They are read (ms-read.ts) into compound records, which are compared, by compound ID, with the
// SI (only the manuscript → SI direction: a compound only in the SI is not reported):
// * manuscript IDs with data that no SI compound has;
// * the structure (InChIKey of the ChemDraw structure vs the SI's; a different stereochemistry
//   or charge is said so; a salt is compared by its largest piece);
// * yield (the printed numbers must be identical), ee/er (er converted to ee) and dr; values in
//   running-text sentences only give notes;
// * names (ignoring spacing, capitals, kinds of hyphens and quotes);
// * conditions: what a compound's footnote says must be in its SI procedure, and an SI procedure
//   that differs from its general procedure needs a footnote in the manuscript.
//
// Every result is a Finding with a stable key and a fingerprint of its values: it can be dismissed
// (manuscript/dismissed.json, readable) and comes back when the values change. What was read is
// kept in manuscript/check.json, file by file, and read again when a file changes.

import { avoidDeviceName, newFilename, newId } from './ids';
import { genericAtoms, type MolFacts } from './chem';
import { parseSmiles } from '../chem/labels';
import { eeWithUnit, partText, percentText } from './fields';
import { plainMarkup } from './markup';
import * as P from './ms-parse';
import { READER_VERSION, newSource, readFile, type Progress, type Source } from './ms-read';
import { autoValues, fillSentence } from './procedures';
import { dumpPyJson, parsePyJson } from './pyjson';
import { fp } from './pyrepr';
import { allBoxes } from './scheme-edit';
import { compoundsOf, printedName, fieldKeys, valuesOf, type Json, type SiCompound, type SiProject } from './project';
import { drPattern, slashErs } from './dr';
import { charBefore, GuardedRegExp } from '../regex-behind';
import { oneSpace, trimEndChars } from '../text/space-runs';
import { withoutBom } from '../text/bom';
import { pushAll } from '../io/min-max';

export const MANUSCRIPT_DIR = 'manuscript';
export const CACHE_FILE = 'check.json';
export const DISMISSED_FILE = 'dismissed.json';
const DAMAGED_FILE = 'dismissed.damaged.json';
const OWN_FILES = [CACHE_FILE, DISMISSED_FILE, DAMAGED_FILE];
export const MANUSCRIPT_EXTENSIONS = ['.pdf', '.docx', '.doc'];
export const CHEMDRAW_EXTENSIONS = ['.cdxml', '.cdx'];
const CACHE_VERSION = 1;

export const PROBLEM = 'problem', NOTE = 'note', OK = 'ok', DISMISSED = 'dismissed';
export type Status = typeof PROBLEM | typeof NOTE | typeof OK | typeof DISMISSED;

/** What each kind of finding is called in the summary line ("2 yield differences"). */
export const KIND_SUMMARY: Record<string, [string, string]> = {
  missing_si: ['missing in the SI', 'missing in the SI'],
  structure: ['structure difference', 'structure differences'],
  yield: ['yield difference', 'yield differences'],
  ee: ['ee/er difference', 'ee/er differences'],
  dr: ['dr difference', 'dr differences'],
  name: ['name difference', 'name differences'],
  conditions: ['footnote not matched in the SI', 'footnotes not matched in the SI'],
  deviation: ['SI deviation without a footnote', 'SI deviations without a footnote'],
  internal: ['disagreement within the manuscript', 'disagreements within the manuscript'],
};
export const WHAT: Record<string, string> = {
  missing_si: 'ID', structure: 'Structure', yield: 'Yield', ee: 'ee / er', dr: 'dr', name: 'Name',
  conditions: 'Conditions', deviation: 'Conditions', internal: 'Manuscript', mention: 'ID',
};
/** The compound field to open for a finding ('' = the page's top). */
export const FIELD_OF: Record<string, string> = {
  structure: 'structure', yield: 'yield', ee: 'ee', dr: 'dr', name: 'name', conditions: 'procedure', deviation: 'procedure',
};

export interface Finding {
  kind: string;
  /** The compound ID as shown. */
  label: string;
  message: string;
  status: Status;
  /** The SI compound's internal id ('' if none). */
  compound_id: string;
  ms_value: string;
  si_value: string;
  where: string;
  key: string;
  fingerprint: string;
  /** Why it was dismissed (when it was). */
  reason: string;
}

export const findingWhat = (f: Finding): string => WHAT[f.kind] ?? f.kind.charAt(0).toUpperCase() + f.kind.slice(1);

export interface Result {
  findings: Finding[];
  /** SI compounds found in the manuscript. */
  checked: number;
  notes: string[];
  files: number;
}

export const problemsOf = (r: Result): Finding[] => r.findings.filter((f) => f.status === PROBLEM);

export function summary(r: Result): string {
  if (!r.files) return 'No manuscript added yet.';
  const counts = new Map<string, number>();
  for (const f of problemsOf(r)) counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1);
  const what = `${r.checked} compound${r.checked !== 1 ? 's' : ''} checked`;
  const gone = r.findings.filter((f) => f.status === DISMISSED).length;
  const tail = gone ? ` (${gone} dismissed)` : '';
  if (!counts.size) return `${what}: no differences found.${tail}`;
  const parts: string[] = [];
  for (const [kind, [one, many]] of Object.entries(KIND_SUMMARY)) {
    const n = counts.get(kind) ?? 0;
    if (n) parts.push(`${n} ${n === 1 ? one : many}`);
  }
  return `${what}: ${parts.join(', ')}.${tail}`;
}

const join = (...parts: string[]): string => parts.filter(Boolean).join('/');
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v));

// ---------------------------------------------------------------- the folder

const SYSTEM_FILES = new Set(['desktop.ini', 'thumbs.db', 'ehthumbs.db', 'ehthumbs_vista.db', 'icon\r']);
const damagedCopy = (name: string): boolean => /^dismissed\.damaged(-.+)?\.json$/i.test(name);
const conflictCopy = (name: string): boolean => /^(check|dismissed)-.+\.json$/i.test(name);

/** The program's own files (and OneDrive's conflict copies of them), temporary files and hidden or system files. */
export function hiddenFile(name: string): boolean {
  return OWN_FILES.includes(name) || name.startsWith('.') || name.startsWith('~$') || SYSTEM_FILES.has(name.toLowerCase()) || conflictCopy(name) || damagedCopy(name);
}

/** The manuscript files (not the program's own check.json and dismissed.json), by name. */
export async function manuscriptFiles(p: SiProject): Promise<string[]> {
  try {
    const entries = await p.folder.entries(MANUSCRIPT_DIR);
    return entries.filter((e) => !e.folder && !hiddenFile(e.name)).map((e) => e.name).sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0));
  } catch {
    return [];
  }
}

const safeName = (name: string): string => {
  // (a file whose name starts with a dot or ~$ is a hidden one, which the list leaves out: ".draft.docx" is kept as "draft.docx", ".docx" and "~$.docx" as "file.docx")
  const n = trimEndChars(name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_'), '. ').trim();
  const shown = n.replace(/^(?:[. ]|~\$){1,200}/, ''), bare = shown !== n && /^[a-z]{1,5}$/i.test(shown) && n.endsWith(`.${shown}`);
  // (a device's name, aux.docx, as the project's other files: aux_.docx)
  return avoidDeviceName((bare ? 'file.' : '') + shown || 'file');
};

/**
 * Copy a file into manuscript/ (a second file of the same name gets " (2)"). `replace`: a file of
 * that name already there is the same document as it was before (an open document added again):
 * once this one is written, it is moved to the project Trash (restorable) and this one takes its
 * place, so the check does not read both. The name it was stored under.
 */
export async function addManuscriptFile(p: SiProject, name: string, bytes: Uint8Array, replace = false): Promise<string> {
  if (p.readOnly) throw new Error('This SI project is open read-only.');
  let base = safeName(name);
  // (one with nothing of its own name left, ..docx kept as file.docx, is not the file that has that name already)
  if (/^file\.[a-z]{1,5}$/i.test(base) && !/^\s{0,200}(?:[. ]|~\$){0,200}file/i.test(name)) replace = false;
  if (damagedCopy(base)) base = base.replace(/^dismissed\./i, 'dismissed_');
  const named = (n: number): string => { const { stem, ext } = newFilename(base, n); return stem + ext; };
  // (a file already there under its whole name, longer than a new file's is made, is the one replaced)
  // (by the folder's own list: a folder can find a name too long for it under a shorter one)
  const whole = replace && !OWN_FILES.includes(base) && (await manuscriptFiles(p)).includes(base);
  const first = whole ? base : named(1);
  // (a name cut to fit may be another document's, alike to where it was cut: that one stays, and this one gets " (2)")
  if (!whole && first !== base) replace = false;
  let pick = first;
  let trashed: string | null = null;
  if (replace && !OWN_FILES.includes(pick) && (await p.folder.exists(join(MANUSCRIPT_DIR, pick)))) {
    // (the new one is written first, under a hidden name the check never reads: when it can't be,
    // the old one stays where it was; only then does the old one go to the Trash)
    const passing = join(MANUSCRIPT_DIR, `.incoming-${newId('t').slice(2)}`);
    await p.folder.writeBytes(passing, bytes);
    try {
      trashed = await p.trashFiles([join(MANUSCRIPT_DIR, pick)], 'manuscript_file', pick, {});
    } catch (e) {
      await p.setAside(passing).catch(() => {});
      throw e;
    }
    try {
      await p.folder.move(passing, join(MANUSCRIPT_DIR, pick));
      return pick;
    } catch {
      // (written again below, by name)
      await p.setAside(passing).catch(() => {});
    }
  }
  for (let n = 2; OWN_FILES.includes(pick) || (await p.folder.exists(join(MANUSCRIPT_DIR, pick))); n++) pick = named(n);
  try {
    await p.folder.writeBytes(join(MANUSCRIPT_DIR, pick), bytes);
  } catch (e) {
    // (the old one, sent to the Trash for it, comes back: the manuscript keeps the file it had)
    if (trashed) await p.untrashOrSay(trashed, join(MANUSCRIPT_DIR, first), [], e);
    throw e;
  }
  return pick;
}

/** Move a manuscript file to the project Trash (restorable). */
export async function removeManuscriptFile(p: SiProject, name: string): Promise<void> {
  if (p.readOnly) throw new Error('This SI project is open read-only.');
  await p.trashFiles([join(MANUSCRIPT_DIR, name)], 'manuscript_file', name, {});
}

// ---------------------------------------------------------------- reading (cached)

/** A file's stamp: its size and a hash of its bytes (the same file gives the same stamp). */
function stampOf(bytes: Uint8Array): [number, string] {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i++) { h1 = Math.imul(h1 ^ bytes[i], 0x01000193) >>> 0; h2 = Math.imul(h2 + bytes[i], 0x5bd1e995) >>> 0; }
  return [bytes.length, `cw-${h1.toString(16)}${h2.toString(16)}`];
}
const sameStamp = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

interface Cached { stamps: Record<string, unknown>; sources: Source[] }
const memory = new WeakMap<SiProject, Cached>();

function wellFormed(s: Source): boolean {
  const strings = (x: unknown): boolean => Array.isArray(x) && x.every((v) => typeof v === 'string');
  return [s.file, s.kind, s.error].every((x) => typeof x === 'string') && Array.isArray(s.records) && Array.isArray(s.names)
    && s.records.every(isObj) && s.names.every((n) => isObj(n) && typeof n.name === 'string')
    && strings(s.mentioned) && strings(s.tokens) && strings(s.notes);
}

/** check.json: (the files' stamps, what they gave); null when there is none or it can't be used. */
async function stored(p: SiProject): Promise<Cached | null> {
  let data: unknown;
  try {
    const text = await p.folder.readText(join(MANUSCRIPT_DIR, CACHE_FILE));
    if (text === null) return null;
    data = parsePyJson(text);
  } catch { return null; }
  if (!isObj(data) || data.version !== CACHE_VERSION || data.reader !== READER_VERSION || !isObj(data.files)) return null;
  const sources: Source[] = [];
  for (const s of Array.isArray(data.sources) ? data.sources : []) {
    if (!isObj(s)) return null;
    const src = newSource(str(s.file), str(s.kind));
    for (const k of Object.keys(src) as (keyof Source)[]) if (k in s) (src as unknown as Json)[k] = s[k];
    if (!wellFormed(src)) return null;
    sources.push(src);
  }
  return { stamps: data.files, sources };
}

async function currentStamps(p: SiProject, names: string[]): Promise<{ stamps: Record<string, unknown>; bytes: Map<string, Uint8Array | null> }> {
  const stamps: Record<string, unknown> = {}, bytes = new Map<string, Uint8Array | null>();
  for (const n of names) {
    let b: Uint8Array | null = null;
    try { b = await p.folder.readBytes(join(MANUSCRIPT_DIR, n)); } catch { b = null; }
    bytes.set(n, b);
    if (b) stamps[n] = stampOf(b);
  }
  return { stamps, bytes };
}

/** What was read last time, with the files that can't be opened now (they have no stamp then or now, and aren't written down) said to be so. */
async function withUnopened(sources: Source[], names: string[], stamps: Record<string, unknown>): Promise<Source[]> {
  const known = new Map(sources.map((s) => [s.file, s]));
  const out: Source[] = [];
  for (const n of names) {
    const s = known.get(n) ?? (stamps[n] ? undefined : await readFile(n, null));
    if (s) out.push(s);
  }
  return out;
}

/** What was read last time, if the files haven't changed since (else null). */
export async function cachedSources(p: SiProject): Promise<Source[] | null> {
  const names = await manuscriptFiles(p);
  const { stamps } = await currentStamps(p, names);
  const hit = memory.get(p);
  if (hit && sameStamp(hit.stamps, stamps)) {
    // (a file that can't be opened has no stamp: one added or taken away since)
    if (hit.sources.length !== names.length || hit.sources.some((s) => !names.includes(s.file))) hit.sources = await withUnopened(hit.sources, names, stamps);
    return hit.sources;
  }
  const st = await stored(p);
  if (!st || !sameStamp(st.stamps, stamps)) return null;
  const sources = await withUnopened(st.sources, names, stamps);
  memory.set(p, { stamps, sources });
  return sources;
}

export interface ReadAllOptions { force?: boolean; progress?: Progress; smiles?: (molblock: string) => Promise<string | null> }

/**
 * Read the manuscript files: a file that hasn't changed since it was last read is not read
 * again, unless `force` ("Check again"). Throws Stopped if the progress callback says stop.
 */
export async function readAll(p: SiProject, opts: ReadAllOptions = {}): Promise<Source[]> {
  const names = await manuscriptFiles(p);
  const { stamps: now, bytes } = await currentStamps(p, names);
  const hit = memory.get(p) ?? (await stored(p));
  if (!opts.force && hit && sameStamp(hit.stamps, now) && !hit.sources.some((s) => s.transient) && names.every((n) => now[n])) {
    memory.set(p, { stamps: now, sources: hit.sources });
    return hit.sources;
  }
  const before = new Map<string, Source>();
  if (!opts.force && hit) for (const s of hit.sources) if (!s.transient) before.set(s.file, s);
  const { prepareReaders } = await import('./ms-read');
  await prepareReaders();
  const sources: Source[] = [];
  for (const n of names) {
    const old = before.get(n);
    if (old && now[n] && hit && sameStamp(hit.stamps[n], now[n])) sources.push(old); // unchanged since it was read
    else sources.push(await readFile(n, bytes.get(n) ?? null, { progress: opts.progress, smiles: opts.smiles }));
  }
  memory.set(p, { stamps: now, sources });
  // a file that could not be opened just now is not written down: read again next time
  const later = new Set(sources.filter((s) => s.transient).map((s) => s.file));
  const kept = Object.fromEntries(Object.entries(now).filter(([n]) => !later.has(n)));
  if (!p.readOnly && Object.keys(kept).length) {
    const at = new Date();
    const pad = (n: number): string => String(n).padStart(2, '0');
    try {
      await p.folder.writeText(join(MANUSCRIPT_DIR, CACHE_FILE), dumpPyJson({
        version: CACHE_VERSION, reader: READER_VERSION, files: kept,
        checked_at: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}T${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`,
        note: 'What the Manuscript check read from the files beside this one. Made by Chemweave; safe to delete.',
        sources: sources.filter((s) => !s.transient),
      }));
    } catch { /* only a cache */ }
  }
  return sources;
}

export function forget(p: SiProject): void { memory.delete(p); }

// ---------------------------------------------------------------- dismissals

/** dismissed.json: {} if there is none, null if it is there but doesn't hold JSON. */
async function loadDismissed(p: SiProject): Promise<Json | null> {
  const text = await p.folder.readText(join(MANUSCRIPT_DIR, DISMISSED_FILE));
  if (text === null) return {};
  try {
    const v = parsePyJson(withoutBom(text));
    return isObj(v) ? v : null;
  } catch { return null; }
}

export async function dismissedOf(p: SiProject): Promise<Json> {
  try { return (await loadDismissed(p)) ?? {}; } catch { return {}; }
}

function localIso(d: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export async function dismissFinding(p: SiProject, f: Finding, reason = '', by = ''): Promise<void> {
  if (p.readOnly) throw new Error('This SI project is open read-only.');
  let data = await loadDismissed(p);
  if (data === null) {
    // don't lose what it held: keep a dated copy, never written over
    const old = await p.folder.readBytes(join(MANUSCRIPT_DIR, DISMISSED_FILE));
    const at = localIso(new Date()).replace('T', '_').replace(/:/g, '').replace(/-(\d\d)_/, '-$1_');
    let pick = `dismissed.damaged-${at}.json`;
    for (let n = 2; await p.folder.exists(join(MANUSCRIPT_DIR, pick)); n++) pick = `dismissed.damaged-${at} (${n}).json`;
    if (old) await p.folder.writeBytes(join(MANUSCRIPT_DIR, pick), old);
    data = {};
  }
  data[f.key] = { fingerprint: f.fingerprint, message: f.message, reason: reason.trim(), by, at: localIso(new Date()) };
  await p.folder.writeText(join(MANUSCRIPT_DIR, DISMISSED_FILE), dumpPyJson(data));
}

export async function restoreFinding(p: SiProject, key: string): Promise<void> {
  if (p.readOnly) throw new Error('This SI project is open read-only.');
  const data = (await loadDismissed(p)) ?? {};
  if (key in data) {
    delete data[key];
    await p.folder.writeText(join(MANUSCRIPT_DIR, DISMISSED_FILE), dumpPyJson(data));
  }
}

// ---------------------------------------------------------------- the SI side

const plain = (text: string): string => plainMarkup(text ?? '');

interface SiEntry { compound: SiCompound; label: string; section: string }

/** ({ID key: the SI compound}, {ID key: label} of labels on scheme boxes not linked to a compound). */
export function siCompounds(p: SiProject): [Map<string, SiEntry>, Map<string, string>] {
  const report = p.idReport();
  const out = new Map<string, SiEntry>();
  for (const s of p.dataSections) {
    for (const c of compoundsOf(s)) {
      const label = report.ids.get(c.id);
      if (label && !out.has(P.idKey(label))) out.set(P.idKey(label), { compound: c, label, section: s.name });
    }
  }
  const extra = new Map<string, string>();
  try {
    for (const k of p.schemes) {
      for (const [box] of allBoxes(k)) {
        if (box.compound) continue;
        const label = plain(str(box.label)).trim();
        if (label && !out.has(P.idKey(label))) extra.set(P.idKey(label), label);
      }
    }
  } catch { /* scheme pages are an extra; never stop the check */ }
  return [out, extra];
}

/**
 * Which SI ID a manuscript ID stands for: the same full ID if the SI has it; else its racemate written another way ("(RS)-5" → rac-5);
 * else the same ID
 * without a stereo prefix that only says racemic or "the enantiomer" ("(±)-5", "rac-5", "ent-5"
 * → 5); else the ID without any stereo prefix, if exactly one SI ID is so and its prefix doesn't say another thing. Otherwise the
 * manuscript ID itself (not in the SI).
 */
export function resolver(keysIn: Iterable<string>): (label: string) => string {
  const keys = new Set(keysIn);
  const byBase = new Map<string, Set<string>>();
  for (const k of keys) {
    const b = P.idBase(k);
    if (!byBase.has(b)) byBase.set(b, new Set());
    byBase.get(b)!.add(k);
  }
  // (each racemate by its ID without what says so; null where the SI has two written differently)
  const racemic = (k: string) => !k.startsWith('ent-') && P.idWithoutRac(k) !== k;
  const racemates = new Map<string, string | null>();
  for (const k of keys) if (racemic(k)) { const b = P.idWithoutRac(k); racemates.set(b, racemates.has(b) ? null : k); }
  return (label) => {
    const key = P.idKey(label);
    if (keys.has(key)) return key;
    const noRac = P.idWithoutRac(label);
    // (the SI's racemate, however each writes it: (RS)-3 is its rac-3, not its 3)
    const same = racemic(key) ? racemates.get(noRac) : undefined;
    // (but (1RS,2SR)-3 is not its (1RS,2RS)-3, a diastereomer)
    const hands = same ? [P.racemateHands(key), P.racemateHands(same)] : [];
    if (hands[0] && hands[1] && hands[0] !== hands[1]) return key;
    if (same) return same;
    if (keys.has(noRac)) return noRac;
    const found = byBase.get(P.idBase(label)) ?? new Set();
    // (nor is (aS)-3a the SI's (aR)-3a: its other hand)
    return found.size === 1 && !P.stereoDiffers(key, [...found][0]) ? [...found][0] : key;
  };
}

/** (the compound's own procedure text and typed placeholder values, its general procedure's sentence filled in, the general procedure's text) as plain text. */
export async function siProcedureText(p: SiProject, c: SiCompound, gpTexts?: Map<string, string>): Promise<[string, string, string]> {
  const keys = fieldKeys(c);
  const own: string[] = [];
  for (const key of ['procedure', 'si_text']) if (keys.includes(key)) own.push(plain(p.compoundText(c, key)));
  const gp = p.compoundGp(c);
  let sentence = '', gpText = '';
  if (gp) {
    const choice = valuesOf(c).procedure;
    const typed = isObj(choice) && isObj(choice.values) ? choice.values : {};
    for (const v of Object.values(typed)) if (str(v).trim()) own.push(plain(str(v)));
    try {
      sentence = fillSentence(partText(gp.sentence), typed, autoValues(c, gp)).map((r) => r.text).join('');
    } catch {
      sentence = partText(gp.sentence);
    }
    const id = str(gp.id);
    const known = gpTexts?.get(id);
    if (known !== undefined) gpText = known;
    else {
      const where = p.generalProcedure(id);
      try { gpText = where ? plain(await p.readGpText(where.section, id)) : ''; } catch { gpText = ''; }
      gpTexts?.set(id, gpText);
    }
  }
  const scale = valuesOf(c).scale;
  if (keys.includes('scale') && isObj(scale) && str(scale.value).trim()) own.push(`${str(scale.value).trim()} ${str(scale.unit) || 'mmol'}`);
  return [own.filter(Boolean).join('\n'), sentence, gpText];
}

function siYield(c: SiCompound): string {
  if (!fieldKeys(c).includes('yield')) return '';
  const y = valuesOf(c).yield;
  return isObj(y) ? str(y.percent).trim() : '';
}

function siPart(c: SiCompound, key: string): string {
  if (!fieldKeys(c).includes(key)) return '';
  const v = valuesOf(c)[key];
  return isObj(v) ? str(v.value).trim() : '';
}

// ---------------------------------------------------------------- values

const NUMBER = /([<>≥≤]?)\s*(\d+(?:[.,]\d+)?)/;

// (numberOf, ratioOf and drRange read runs of spaces as one: their patterns would retry from each space of a long run)
function numberOf(text: string): [string, number] | null {
  const m = NUMBER.exec(oneSpace(P.normalize(str(text))));
  return m ? [m[1], parseFloat(m[2].replace(',', '.'))] : null;
}

/** The first ratio in a text: its sign and all its parts as written. (Tried only where a number begins: from inside a long one it would be read to its end again from each digit.) */
const RATIO_PARTS = new GuardedRegExp(String.raw`([<>≥≤]?)\s*(${drPattern(String.raw`\d+(?:[.,]\d+)?`, true)})`, '', (m, t) => !/\d/.test(t[m.index]) || !/\d/.test(charBefore(t, m.index)), true);
/** A value that is one ratio and nothing else, however its colons are spaced ("90 :5:5"); not with a year after it ("90:5:5 : 2024"). */
const ONLY_RATIO = /^\s?[<>≥≤]?\s?\d+(?:[.,]\d+)?(?:\s?:\s?(?!(?:19|20)\d\d\s?$)\d+(?:[.,]\d+)?)+\s?$/;
function ratioText(text: unknown): [sign: string, ...parts: string[]] | null {
  const t = oneSpace(P.normalize(str(text)));
  const m = RATIO_PARTS.exec(ONLY_RATIO.test(t) ? t.replace(/ /g, '') : t);
  return m ? [m[1], ...m[2].split(':').map((x) => x.trim().replace(',', '.'))] : null;
}

function ratioOf(text: string): [string, number, number] | null {
  const r = ratioText(text);
  return r && [r[0], parseFloat(r[1]), parseFloat(r[2])];
}

const sameTuple = (a: unknown[] | null, b: unknown[] | null): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Two yields agree when their numbers do; "quant." agrees with "quant." and with 99, >99 or 100%. */
export function sameYield(a: string, b: string): boolean {
  if (P.isQuant(a) || P.isQuant(b)) {
    const other = P.isQuant(a) ? b : a;
    const n = numberOf(other);
    return P.isQuant(other) || (n !== null && ['', '>', '≥'].includes(n[0]) && n[1] >= 99);
  }
  return sameTuple(numberOf(a), numberOf(b));
}

/** A yield as it is shown: "92%", also where its % sign was typed with it, but "quant." without one. */
const pct = (value: string): string => percentText(String(value));

const DR = /(?:^|[^A-Za-z])d\.?\s?r(?![A-Za-z])/i;
/** A value's text without its diastereomers' ratio: the brackets that name it, "(dr ca. 10:1)", the part between commas that does, "10:1:1 dr", or only the ratio. */
const withoutDr = (text: string): string => {
  const t = text.replace(/[([][^()[\]]{0,80}(?:\([^()]{0,40}\)[^()[\]]{0,80})?[)\]]/g, (part) => (DR.test(part) && /\d/.test(part) ? ' ' : part));
  if (!DR.test(t)) return t.trim();
  const parts = t.split(/[,;](?!\d)/), kept = parts.filter((part) => !DR.test(part));
  return (kept.length ? kept.join(', ') : t
    // ("97:3 dr = 10:1", "97:3 dr >20:1": the dr is the one after its sign)
    .replace(/(^|[^A-Za-z])d\.?\s?r\.?\s?(?:[=:]\s?[<>≤≥~≈]?|[<>≤≥~≈]=?)\s?\d{1,4}(?:[.,]\d{1,3})?(?:\s?[:/]\s?\d{1,4}(?:[.,]\d{1,3})?){1,3}/gi, '$1 ')
    .replace(/\d{1,4}(?:[.,]\d{1,3})?(?:\s?[:/]\s?\d{1,4}(?:[.,]\d{1,3})?){1,3}\s?\(?d\.?\s?r\.?(?![A-Za-z])\)?/gi, ' ')
    .replace(/(^|[^A-Za-z])d\.?\s?r\.?[^\d]{0,24}\d{1,4}(?:[.,]\d{1,3})?(?:\s?[:/]\s?\d{1,4}(?:[.,]\d{1,3})?){1,3}/gi, '$1 ')).trim();
};

/** (sign, ee, converted) from "94% ee", "94", ">99% ee" or "97:3 er" (converted); "rac" is 0% ee. */
export function eeValue(textIn: string): [string, number, boolean] | null {
  // (runs of spaces read as one: the patterns below would try every split of a run, taking seconds at thousands of spaces)
  // (an er with a slash, "97/3 er" or "97/3", is read as 97:3, not as an ee of 97)
  const text = slashErs(oneSpace(textIn), true);
  if (P.isRacemic(text)) return ['', 0, false];
  // (beside a dr, the ratio that is the er's, or the ee: "10:1 dr, 97:3 er", "94% ee, 10:1 dr")
  const named = DR.test(text), beside = named ? P.parseValues(text) : {};
  // (with neither named, "94 (dr 10:1)", the value is what is there without the dr)
  const bare = named && !beside.er && !beside.ee ? slashErs(withoutDr(text), true) : text;
  if (bare !== text && P.isRacemic(bare)) return ['', 0, false];
  const r = ratioOf(str(beside.er ?? (beside.ee ? '' : bare)));
  if (r) {
    const [sign, a, b] = r;
    if (a + b <= 0) return null;
    return [sign, Math.round((Math.abs(a - b) / (a + b)) * 1000) / 10, true];
  }
  // (the number that is the ee's, with its sign: "ee = −94%")
  const ee = str(beside.ee ?? (/(?:^|[^A-Za-z])ee(?![A-Za-z])|excess/i.test(text) ? P.parseValues(text).ee : undefined) ?? bare), n = numberOf(ee);
  // (an ee below 0, "−95", is of the other enantiomer: never the same as 95; also after its name, "ee = −95", "e.e.: − 95%", and
  // with no "=" where it is a true minus, not a dash, "ee − 95")
  const minus = /^(?:\D*(?:[=:]|\sof\s|(?:ee|e\.\s?e\.|excess)(?=\s?[<>≥≤]?\s?−)))?\s?([<>≥≤]?)\s?[-−–]\s?\d/.exec(ee);
  return n ? [n[0] || (minus?.[1] ?? /^\s?([<>≥≤])/.exec(ee)?.[1] ?? ''), minus ? -n[1] : n[1], false] : null;
}

export function sameEe(a: [string, number, boolean], b: [string, number, boolean]): boolean {
  // (an er converted: equal to the precision printed, with a sign the same way: never a bound above
  // beside one below, ">97:3" beside "<94% ee", nor a bound beside a plain value, ">95:5 er" beside
  // "90% ee"; ">" and "≥" count as the same way)
  const dir = (sign: string): number => (sign === '>' || sign === '≥' ? 1 : sign === '<' || sign === '≤' ? -1 : 0);
  if (a[2] || b[2]) return dir(a[0]) === dir(b[0]) && Math.abs(a[1] - b[1]) <= 0.5;
  return a[0] === b[0] && a[1] === b[1];
}

/** Half of the last figure a number is printed to. */
const half = (s: string): number => 0.5 * 10 ** -(s.includes('.') ? s.split('.')[1].length : 0);

/** The range of major:minor ratios a printed dr stands for, at the precision printed. */
function drRange(text: string): [number, number] {
  const [, as, bs] = ratioText(text)!;
  const a = parseFloat(as), b = parseFloat(bs), ha = half(as), hb = half(bs);
  if (b === 1) return [a - ha, a + ha];
  if (a === 1) return [1 / (b + hb), 1 / Math.max(b - hb, 1e-9)];
  return [(a - ha) / (b + hb), (a + ha) / Math.max(b - hb, 1e-9)];
}

/** The share of the whole that each part of a dr is, with its range at the precision printed (in a ratio to 1, "10:1:1", the 1 is exact, as in drRange). */
function drShares(parts: readonly string[], toOne: boolean): { share: number; lo: number; hi: number }[] {
  const n = parts.map(Number), h = parts.map((p, i) => (toOne && n[i] === 1 ? 0 : half(p)));
  const sum = n.reduce((a, b) => a + b, 0), slack = h.reduce((a, b) => a + b, 0);
  return n.map((x, i) => ({
    share: x / sum,
    lo: (x - h[i]) / (sum - h[i] + (slack - h[i])),
    hi: (x + h[i]) / Math.max(sum + h[i] - (slack - h[i]), 1e-9),
  }));
}

/** sameDr for a ratio of three or more: as many parts, each the same share of the whole by the rules two parts have. */
function sameShares([sa, ...pa]: string[], [sb, ...pb]: string[]): boolean {
  if (sa !== sb || pa.length !== pb.length) return false;
  const na = pa.map(Number), nb = pb.map(Number);
  if (na.every((x, i) => x === nb[i])) return true;
  if (na.includes(0) || nb.includes(0)) return false;
  const oneA = Math.min(...na) === 1, oneB = Math.min(...nb) === 1;
  const A = drShares(pa, oneA), B = drShares(pb, oneB);
  // the same format: must be the same ratio
  if (oneA === oneB) return A.every((x, i) => Math.abs(x.share - B[i].share) <= 1e-9);
  return A.every((x, i) => Math.abs(x.share - B[i].share) <= 0.02 * Math.max(x.share, B[i].share) || (x.lo <= B[i].hi && B[i].lo <= x.hi));
}

/** Two dr values agree when written the same; written two ways they agree within 2 %, or at the precision printed. */
export function sameDr(a: string, b: string): boolean {
  // (a ratio of three or more diastereomers agrees only with one of as many)
  const ta = ratioText(a), tb = ratioText(b);
  if (ta && tb && (ta.length > 3 || tb.length > 3)) return sameShares(ta, tb);
  const ra = ratioOf(a), rb = ratioOf(b);
  if (!ra || !rb) return P.normalize(a).replace(/ /g, '') === P.normalize(b).replace(/ /g, '');
  if (ra[0] !== rb[0] || ra[2] === 0 || rb[2] === 0) return sameTuple(ra, rb);
  if (ra[1] === rb[1] && ra[2] === rb[2]) return true;
  const x = ra[1] / ra[2], y = rb[1] / rb[2];
  // the same format: must be the same ratio (90:10 is 18:2, but 91:9 is not 90:10)
  const toOne = (r: readonly unknown[]): boolean => r[1] === 1 || r[2] === 1;
  if (toOne(ra) === toOne(rb)) return Math.abs(x - y) <= 1e-9 * Math.max(x, y);
  if (Math.abs(x - y) <= 0.02 * Math.max(x, y)) return true;
  const [loA, hiA] = drRange(a), [loB, hiB] = drRange(b);
  return loA <= hiB && loB <= hiA;
}

/** Names are compared ignoring spacing, capitals, kinds of hyphens and quotes and a final full stop. */
export function nameKey(name: string): string {
  const text = P.normalize(name).replace(/`/g, "'").replace(/″/g, "''").replace(/"/g, "''");
  return trimEndChars(text.replace(/\s+/g, '').toLowerCase().replace(/ß/g, 'ss'), '.');
}

/** Names agree as nameKey() says, or once hyphens are left out too. */
export function sameName(a: string, b: string): boolean {
  const ka = nameKey(a), kb = nameKey(b);
  return ka === kb || ka.replace(/-/g, '') === kb.replace(/-/g, '');
}

function msEeText(rec: Json): string {
  if (P.isRacemic(rec.ee)) return P.RACEMIC;
  if (rec.ee) return `${str(rec.ee)}% ee`;
  if (rec.er) return `${str(rec.er)} er`;
  return '';
}

// ---------------------------------------------------------------- structures

/** One piece of a structure as the comparison sees it. */
interface PieceKeys {
  smiles: string;
  /** InChIKey of the piece ('' when it has none). */
  key: string;
  formula: string;
  /** Its copies' SMILES, to tell whether two sides' counter-ions are the same. */
  copies: string[];
  /** A common counter-ion (chem.COUNTER_ION_SMILES), a charged piece, a neutral Brønsted acid, a solvent of crystallization, a neutral amine, a cation. */
  listed: boolean; charged: boolean; acid: boolean; solvent: boolean; amine: boolean; cation: boolean;
  /** Its atoms but the hydrogens. */
  heavy: number;
}

/** What the comparison needs of a structure (keysOf). */
interface Keys {
  /** InChIKey of the whole. */
  whole: string;
  /** Formula of the whole. */
  formula: string;
  /** Its pieces, the largest first. */
  pieces: PieceKeys[];
}

/** What the comparison of structures needs: the facts of molfiles or SMILES (RDKit, see chem.molFacts). */
export type FactsOf = (mols: string[]) => Promise<(MolFacts | null)[]>;

const formulaOf = (info: { formula: string; charge: number }): string => info.formula + (info.charge ? (Math.abs(info.charge) > 1 ? String(Math.abs(info.charge)) : '') + (info.charge > 0 ? '+' : '-') : '');

/** The atoms of a formula but its hydrogens. */
const heavyAtoms = (formula: string): number => [...formula.matchAll(/([A-Z][a-z]?)(\d*)/g)].reduce((t, [, el, n]) => t + (el === 'H' || el === 'D' || el === 'T' ? 0 : Number(n || 1)), 0);

const keysMemo = new Map<string, Keys | null>();

/**
 * Water and common solvents of crystallization (a solvate holds them in its crystal: IUPAC Gold
 * Book, "solvate"): the residual solvents of ICH Q3C that crystals are usually grown from.
 */
const SOLVENT_SMILES = [
  'O', 'CO', 'CCO', 'CCCO', 'CC(C)O', 'CCCCO', 'CC(C)=O', 'CCC(C)=O', 'CC#N', 'ClCCl', 'ClC(Cl)Cl',
  'ClC(Cl)(Cl)Cl', 'ClCCCl', 'C1CCOC1', 'CCOCC', 'COC(C)(C)C', 'CC(C)OC(C)C', 'C1COCCO1', 'COCCOC',
  'CCOC(C)=O', 'COC(C)=O', 'Cc1ccccc1', 'c1ccccc1', 'Clc1ccccc1', 'CCCCC', 'CCCCCC', 'CCCCCCC',
  'C1CCCCC1', 'CN(C)C=O', 'CC(=O)N(C)C', 'CS(C)=O', 'c1ccncc1', 'CN1CCCC1=O',
];
const solventSets = new WeakMap<FactsOf, Promise<Set<string>>>();
/** The solvents' SMILES as the engine writes them (so a piece is compared with them as it writes it). */
function solventSmiles(facts: FactsOf): Promise<Set<string>> {
  let got = solventSets.get(facts);
  if (!got) {
    got = facts(SOLVENT_SMILES).then((fs) => new Set(fs.flatMap((f) => (f?.pieces.length === 1 && f.pieces[0].smiles ? [f.pieces[0].smiles] : []))));
    got.catch(() => solventSets.delete(facts));
    solventSets.set(facts, got);
  }
  return got;
}

/**
 * Whether a neutral piece is a Brønsted acid, told by its structure (an acid addition salt is often
 * drawn with the acid as a neutral piece): a hydrogen halide, or an OH or SH on an atom that has a
 * double bond to oxygen (a carboxylic, sulfonic, sulfuric, phosphoric, nitric or carbonic acid…).
 */
export function bronstedAcid(smiles: string): boolean {
  if (['F', 'Cl', 'Br', 'I'].includes(smiles)) return true;
  const g = parseSmiles(smiles);
  if (g.atoms.some((a) => a.dummy)) return false;
  const sum = g.atoms.map(() => 0);
  for (const b of g.bonds) { sum[b.a] += b.order; sum[b.b] += b.order; }
  const oxo = (j: number): boolean => g.bonds.some((b) => b.order === 2 && (b.a === j || b.b === j) && g.atoms[b.a === j ? b.b : b.a].z === 8);
  return g.atoms.some((a, i) => {
    if ((a.z !== 8 && a.z !== 16) || a.charge || sum[i] !== 1) return false;
    if ((a.hCount ?? 2 - sum[i]) < 1) return false;
    const bond = g.bonds.find((b) => b.a === i || b.b === i)!;
    return bond.order === 1 && oxo(bond.a === i ? bond.b : bond.a);
  });
}

/**
 * Whether a neutral piece is an amine that takes a proton from an acid (an ammonium salt drawn as
 * the neutral amine beside the acid): an N with single bonds only, not on a C=O or S=O (no amide
 * or sulfonamide).
 */
export function basicAmine(smiles: string): boolean {
  const g = parseSmiles(smiles);
  if (g.atoms.some((a) => a.dummy)) return false;
  const bondsOf = (i: number) => g.bonds.filter((b) => b.a === i || b.b === i);
  const other = (b: { a: number; b: number }, i: number) => (b.a === i ? b.b : b.a);
  const oxo = (j: number): boolean => bondsOf(j).some((b) => b.order === 2 && [8, 16].includes(g.atoms[other(b, j)].z));
  return g.atoms.some((a, i) => a.z === 7 && !a.charge && !a.aromatic && bondsOf(i).every((b) => b.order === 1 && !oxo(other(b, i))));
}

/** An ammonium with a hydrogen to give, an amine's salt drawn with its charges. */
const AMMONIUM = /\[N(?:@{1,2})?H\d?\+\]/;
/** Whether a charged piece is an acid's anion (a carboxylate, a sulfonate), not one such as tetraphenylborate. */
const acidAnion = (p: PieceKeys): boolean => p.charged && !p.cation && bronstedAcid(p.smiles.replaceAll('[O-]', 'O'));

/** Facts of a structure for the comparison; null when it can't be read. */
async function keysOf(facts: FactsOf, mol: string): Promise<Keys | null> {
  if (keysMemo.has(mol)) return keysMemo.get(mol)!;
  let out: Keys | null = null;
  try {
    const [f] = await facts([mol]);
    if (f?.info && f.inchikey) {
      if (f.pieces.length < 2) {
        const p = f.pieces[0];
        const one: PieceKeys = { smiles: p?.smiles ?? '', key: f.inchikey, formula: formulaOf(f.info), copies: [p?.smiles ?? ''], listed: false, charged: false, acid: false, solvent: false, amine: false, cation: f.info.charge > 0, heavy: heavyAtoms(f.info.formula) };
        out = { whole: f.inchikey, formula: formulaOf(f.info), pieces: [one] };
      } else {
        const solvents = await solventSmiles(facts);
        const each = await facts(f.pieces.map((p) => p.smiles));
        const pieces = f.pieces.map((p, j): PieceKeys => {
          const neutral = p.info.charge === 0;
          return {
            smiles: p.smiles, key: each[j]?.inchikey ?? '', formula: formulaOf(p.info), copies: Array<string>(p.copies ?? 1).fill(p.smiles),
            listed: p.counterIon, charged: !neutral, cation: p.info.charge > 0, acid: neutral && bronstedAcid(p.smiles), solvent: neutral && solvents.has(p.smiles), amine: neutral && basicAmine(p.smiles), heavy: heavyAtoms(p.info.formula),
          };
        });
        out = { whole: f.inchikey, formula: formulaOf(f.info), pieces };
      }
    }
  } catch {
    // (the chemistry engine failed, not the structure: asked again next time, once it may work)
    return null;
  }
  if (keysMemo.size > 4000) keysMemo.clear();
  keysMemo.set(mol, out);
  return out;
}

/**
 * The pieces that can be the compound, most likely first: by size, the neutral ones that are no
 * counter-ion, acid or solvent; then acids; then charged pieces (a salt of an organic cation and an
 * organic anion); a common counter-ion or solvent only when there is nothing else.
 */
function candidates(k: Keys): PieceKeys[] {
  const ps = k.pieces;
  const tiers = [
    ps.filter((p) => !p.listed && !p.charged && !p.acid && !p.solvent),
    ps.filter((p) => !p.listed && p.acid),
    ps.filter((p) => !p.listed && p.charged),
  ].flat();
  return (tiers.length ? tiers : ps).filter((p) => p.key);
}

/** The other pieces beside the compound: (counter-ions and acids or bases of a salt, solvents, any second compound). */
function besides(k: Keys, main: PieceKeys): { ions: string; solvents: string; mixture: boolean } {
  const ions: string[] = [], solvents: string[] = [];
  let mixture = false;
  for (const p of k.pieces) {
    if (p === main) continue;
    // a counter-ion (a salt is an assembly of cations and anions: IUPAC Gold Book, "salt"), the
    // acid of an acid addition salt, or the amine of an acid's ammonium salt, drawn neutral
    if (p.listed || p.charged || p.acid || (main.acid && p.amine)) pushAll(ions, p.copies);
    else if (p.solvent) pushAll(solvents, p.copies);
    else mixture = true;
  }
  return { ions: ions.sort().join('.'), solvents: solvents.sort().join('.'), mixture };
}

/**
 * (status, fingerprint, manuscript formula, SI formula): status "same", "solvent" (the same but for
 * water or a solvent of crystallization), "salt" (the same once counter-ions, acids and solvents are
 * left out), "stereo", "charge", "different" or "" (not comparable). The pieces that are the
 * compound are compared first, so a salt or solvate with other stereo is still told as such; a
 * second compound beside one of them makes them different.
 */
export async function compareStructures(facts: FactsOf | undefined, msSmiles: string, siMolblock: string): Promise<[string, string, string, string]> {
  if (!siMolblock || !facts) return ['', '', '', ''];
  const a = await keysOf(facts, msSmiles), b = await keysOf(facts, siMolblock);
  if (!a || !b || !a.whole || !b.whole) return ['', '', '', ''];
  const f = fp(a.whole, b.whole);
  if (a.whole === b.whole) return ['same', f, a.formula, b.formula];
  const ca = candidates(a), cb = candidates(b);
  // the compound on each side: a piece the other side has too, else each side's likeliest
  let pair: [PieceKeys, PieceKeys] | null = null;
  for (const x of ca) { const y = cb.find((p) => p.key === x.key); if (y) { pair = [x, y]; break; } }
  if (!pair && ca.length && cb.length) pair = [ca[0], cb[0]];
  if (!pair) return ['different', f, a.formula, b.formula];
  // (two salts of one acid with different amines, or of one anion with different organic cations, each larger than it: these are the
  // compounds. A smaller one, as the triethylamine or cyclohexylamine of an acid's salts, is a counter-ion like any other. And the
  // other way round: naproxen's and ibuprofen's salts with triethylamine. An amino acid can be either)
  const [sa0, sb0] = pair, base = sa0.amine || AMMONIUM.test(sa0.smiles);
  const larger = (is: (p: PieceKeys) => boolean): void => {
    const [ba, bb] = [[a, sa0], [b, sb0]].map(([k, shared]) => (k as Keys).pieces.filter((p) => p.key && !p.listed && !p.solvent && is(p) && p.heavy > (shared as PieceKeys).heavy));
    if (ba.length && bb.length && !ba.some((p) => bb.some((q) => p.key.slice(0, 25) === q.key.slice(0, 25)))) pair = [ba[0], bb[0]];
  };
  if (sa0.acid || (!sa0.amine && !sa0.cation)) larger((p) => p.amine || p.cation);
  if (pair[0] === sa0 && base && sa0.key === sb0.key) larger((p) => p.acid || acidAnion(p));
  const [ma, mb] = pair, ra = besides(a, ma), rb = besides(b, mb);
  const formulas = (whole: boolean): [string, string] => (whole ? [a.formula, b.formula] : [ma.formula, mb.formula]);
  const mixture = ra.mixture || rb.mixture;
  const [x, y] = mixture ? [a.whole, b.whole] : [ma.key, mb.key];
  if (!mixture && x === y) return [ra.ions === rb.ions ? 'solvent' : 'salt', f, ...formulas(false)];
  if (x.slice(0, 14) === y.slice(0, 14)) {
    if (x.slice(15, 23) === y.slice(15, 23)) return ['charge', f, ...formulas(mixture)];
    // (the key's second block holds isotopes as well as stereochemistry: the same once the isotope labels go is an isotope difference)
    const sa = mixture ? a.pieces.flatMap((p) => p.copies).join('.') : ma.smiles, sb = mixture ? b.pieces.flatMap((p) => p.copies).join('.') : mb.smiles;
    if (ISOTOPE_LABEL.test(sa) || ISOTOPE_LABEL.test(sb)) {
      const [ua, ub] = [await keysOf(facts, unlabelled(sa)), await keysOf(facts, unlabelled(sb))];
      if (ua?.whole && ua.whole === ub?.whole) {
        // (other labels, or the same labels on other atoms, "[2H]CCO" and "CC([2H])O": an isotope difference; the same
        // labels in the same places differ only in stereochemistry, also at a centre that is one only by its label)
        if (isotopeLabels(sa) !== isotopeLabels(sb)) return ['isotope', f, ...formulas(mixture)];
        const [na, nb] = [await keysOf(facts, unstereo(sa)), await keysOf(facts, unstereo(sb))];
        if (na?.whole && nb?.whole && na.whole !== nb.whole) return ['isotope', f, ...formulas(mixture)];
      }
    }
    return ['stereo', f, ...formulas(mixture)];
  }
  return ['different', f, ...formulas(mixture)];
}

/** An isotope label in a SMILES ("[2H]", "[13CH3]"). */
const ISOTOPE_LABEL = /\[\d+[A-Za-z*]/;
/** The isotope labels of a SMILES, sorted: "13C.2H.2H". */
const isotopeLabels = (smiles: string): string => (smiles.match(/\[\d+(?:[A-Z][a-z]?|[a-z*])/g) ?? []).map((l) => l.slice(1)).sort().join('.');
/** A SMILES without its isotope labels. */
const unlabelled = (smiles: string): string => smiles.replace(/\[\d+(?=[A-Za-z*])/g, '[');
/** A SMILES without its stereochemistry (tetrahedral and double-bond marks). */
const unstereo = (smiles: string): string => smiles.replace(/@+/g, '').replace(/[/\\]/g, '');

// ---------------------------------------------------------------- merging

const FILE_TYPE: Record<string, string> = { pdf: 'PDF', docx: 'Word' };

/** A place in the manuscript with its file type: "Table 1, p. 1 (PDF)", "Word file, paragraph 4"; a ChemDraw place is its file name. */
export function place(where: string, kind: string): string {
  if (!where) return '';
  if (kind === 'docx' && where.startsWith('paragraph')) return `Word file, ${where}`;
  if (kind in FILE_TYPE) return `${where} (${FILE_TYPE[kind]})`;
  return where;
}

const filled = (v: unknown): boolean => !(v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length));

/** Everything the manuscript says about one compound ID. */
class MsCompound {
  records: Json[] = [];
  names: Json[] = [];
  mentioned = false;
  constructor(readonly label: string) {}

  /** A record that gives this compound's own values: not a repeated row of an optimization table, not running text. */
  static own(r: Json): boolean { return !r.repeated && r.source !== 'text'; }

  get where(): string {
    const places = [...this.records.map((r) => str(r.place)), ...this.names.map((n) => str(n.place))];
    return [...new Set(places)].filter(Boolean).join('; ');
  }

  values(key: string): [string, string][] {
    return this.records.filter((r) => MsCompound.own(r) && filled(r[key])).map((r) => [str(r[key]), str(r.place)]);
  }

  /** Does the manuscript give values for it (a yield, ee/er or dr in a scheme or table)? */
  get hasData(): boolean {
    return this.records.some((r) => MsCompound.own(r) && ['yield', 'ee', 'er', 'dr'].some((k) => r[k]));
  }

  get textRecords(): Json[] {
    return this.records.filter((r) => r.source === 'text' && ['yield', 'ee', 'er', 'dr'].some((k) => r[k]));
  }

  /** (marker, footnote text, place) of the footnotes on this compound (not those of an optimization table's repeated rows). */
  get markers(): [string, string, string][] {
    const out: [string, string, string][] = [];
    const seen = new Set<string>();
    for (const r of this.records) {
      if (r.repeated) continue;
      for (const m of Array.isArray(r.footnotes) ? r.footnotes.map(str) : []) {
        const text = isObj(r.conditions) ? str(r.conditions[m]) : '';
        const k = JSON.stringify([m, text]);
        if (!seen.has(k)) { seen.add(k); out.push([m, text, str(r.place)]); }
      }
    }
    return out;
  }
}

/** The manuscript's compounds by ID key (as `resolve` gives it: the SI ID it stands for). */
function merge(sources: Source[], resolve: (label: string) => string = P.idKey): Map<string, MsCompound> {
  const out = new Map<string, MsCompound>();
  const at = (key: string, label: string): MsCompound => {
    if (!out.has(key)) out.set(key, new MsCompound(label));
    return out.get(key)!;
  };
  for (const src of sources) {
    for (const recIn of src.records) {
      const label = str(recIn.id).trim();
      if (!label) continue;
      at(resolve(label), label).records.push({ ...recIn, place: place(str(recIn.where), src.kind) });
    }
    for (const n of src.names) {
      const label = str(n.id);
      if (label) at(resolve(label), label).names.push({ ...n, place: place(str(n.where), src.kind) });
    }
    for (const label of src.mentioned) at(resolve(label), label).mentioned = true;
  }
  return out;
}

// ---------------------------------------------------------------- the comparison

export interface CheckOptions {
  facts?: FactsOf;
  /** How many manuscript files there are (for the summary); read from the folder when left out. */
  files?: number;
}

const finding = (kind: string, label: string, message: string, status: Status, extra: Partial<Finding> = {}): Finding => ({
  kind, label, message, status, compound_id: '', ms_value: '', si_value: '', where: '', key: '', fingerprint: '', reason: '', ...extra,
});

/**
 * Compare what the manuscript says with the SI (quick: nothing is read from the manuscript files
 * here). Only the manuscript → SI direction: an SI compound the manuscript doesn't show is not reported.
 */
export async function checkManuscript(p: SiProject, sources: Source[] | null, opts: CheckOptions = {}): Promise<Result> {
  const result: Result = { findings: [], checked: 0, notes: [], files: opts.files ?? (await manuscriptFiles(p)).length };
  if (!sources?.length) return result;
  for (const src of sources) {
    if (src.error) result.notes.push(src.error);
    pushAll(result.notes, src.notes);
  }
  const [si, extra] = siCompounds(p);
  const ms = merge(sources, resolver([...si.keys(), ...extra.keys()]));
  const out: Finding[] = [];
  const gpTexts = new Map<string, string>();
  for (const [key, mc] of ms) {
    const sc = si.get(key);
    if (!sc) {
      if (extra.has(key) && !mc.hasData) continue; // a starting material labeled on a scheme: known, no data
      if (mc.hasData) {
        const data = dataText(mc);
        out.push(finding('missing_si', mc.label, `${mc.label}: the manuscript gives data for it (${data}) but no compound in the SI has this ID.`, PROBLEM, { ms_value: data, si_value: 'no compound with this ID', where: mc.where }));
      } else {
        const what = mc.records.some((r) => r.smiles) ? 'a labeled structure' : mc.textRecords.length ? 'a value in the text' : 'mentioned';
        // (its fingerprint from SI Assistant's wording, "labelled", so a note dismissed there or before the
        // American spelling of G5-09 stays dismissed)
        const print = fp(what.replace('labeled', 'labelled'), 'no compound with this ID', '');
        out.push(finding('mention', mc.label, `${mc.label} is in the manuscript (${what}) but no compound in the SI has this ID. That is fine for a known compound, a starting material or a reagent.`, NOTE, { fingerprint: print, ms_value: what, si_value: 'no compound with this ID', where: mc.where }));
      }
      continue;
    }
    result.checked++;
    pushAll(out, await compareOne(p, mc, sc, gpTexts, opts.facts));
  }
  for (const f of out) {
    if (!f.key) f.key = `${f.kind}:${P.idKey(f.label)}`;
    if (!f.fingerprint) f.fingerprint = fp(f.ms_value, f.si_value, ['conditions', 'deviation'].includes(f.kind) ? f.message : '');
  }
  // Two findings can share a key: those get their fingerprint in the key, so each can be dismissed on its own.
  const prints = new Map<string, Set<string>>();
  for (const f of out) { if (!prints.has(f.key)) prints.set(f.key, new Set()); prints.get(f.key)!.add(f.fingerprint); }
  const gone = await dismissedOf(p);
  for (const f of out) {
    const base = f.key, own = `${f.key}:${f.fingerprint}`;
    if (prints.get(base)!.size > 1) f.key = own;
    if (f.status !== PROBLEM) continue;
    for (const k of [...new Set([f.key, base, own])]) {
      const d = gone[k];
      if (isObj(d) && d.fingerprint === f.fingerprint) {
        f.key = k; // so that Restore removes this very entry
        f.status = DISMISSED;
        f.reason = str(d.reason);
        break;
      }
    }
  }
  const order: Record<string, number> = { [PROBLEM]: 0, [NOTE]: 1, [DISMISSED]: 2, [OK]: 3 };
  const decorated = out.map((f, i) => ({ f, i, s: idSort(f.label) }));
  decorated.sort((x, y) => (order[x.f.status] ?? 9) - (order[y.f.status] ?? 9) || cmpSort(x.s, y.s) || (x.f.kind < y.f.kind ? -1 : x.f.kind > y.f.kind ? 1 : 0) || x.i - y.i);
  result.findings = decorated.map((d) => d.f);
  return result;
}

function idSort(label: string): [number, string] {
  const m = /^\D*(\d+)([\s\S]*)/.exec(label);
  return m ? [parseInt(m[1], 10), m[2]] : [1e6, label];
}
const cmpSort = (a: [number, string], b: [number, string]): number => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);

function dataText(mc: MsCompound): string {
  const parts: string[] = [];
  const y = mc.values('yield');
  if (y.length) parts.push(`${pct(y[0][0])} yield`);
  const ee = mc.records.filter((r) => msEeText(r) && MsCompound.own(r));
  if (ee.length) parts.push(msEeText(ee[0]));
  const d = mc.values('dr');
  if (d.length) parts.push(`${d[0][0]} dr`);
  if (mc.records.some((r) => r.smiles)) parts.push('a structure');
  return parts.join(', ');
}

const pyG = (x: number): string => {
  if (Number.isInteger(x)) return String(x);
  return String(Number(x.toPrecision(6)));
};

async function compareOne(p: SiProject, mc: MsCompound, sc: SiEntry, gpTexts: Map<string, string>, facts: FactsOf | undefined): Promise<Finding[]> {
  const c = sc.compound, label = sc.label;
  const out: Finding[] = [];
  const add = (kind: string, message: string, status: Status = PROBLEM, msValue = '', siValue = '', where = '', key = '', fingerprint = ''): void => {
    out.push(finding(kind, label, message, status, { compound_id: c.id, ms_value: msValue, si_value: siValue, where: where || mc.where, key, fingerprint }));
  };

  // --- structure
  const drawn: [string, string][] = mc.records.filter((r) => r.smiles).map((r) => [str(r.smiles), str(r.place)]);
  // (every drawing, each structure once in each place, told by its InChIKey however its SMILES is
  // written; the engine's answers are remembered, so this is quick)
  const seen = new Set<string>(), structures: [string, string][] = [];
  for (const [smiles, where] of drawn) {
    const key = JSON.stringify([(facts && (await keysOf(facts, smiles))?.whole) || smiles, where]);
    if (!seen.has(key)) { seen.add(key); structures.push([smiles, where]); }
  }
  if (structures.length) {
    let molblock = '';
    try { molblock = await p.readStructure(c); } catch { molblock = ''; }
    // (a V2000 structure.mol's generic atoms are read from it, R1 as R1; a V3000 one's, which a
    // structure kept as written for files may be, as the engine's facts read them, a hapto ring's
    // "*" atom included: only those need the engine)
    const v3000 = /V3000/.test(molblock.replace(/\r\n?/g, '\n').split('\n')[3] ?? '');
    const known = molblock && v3000 && facts ? (await facts([molblock]).catch(() => [null]))[0] : null;
    const generic = !molblock ? [] : known && !known.error ? known.generic : genericAtoms(molblock);
    if (molblock && generic.length) {
      add('structure', `${label}: the SI structure has a generic atom (${generic.join(', ')}), so it was not compared with the ChemDraw file.`, NOTE, 'structure', 'generic structure', structures[0][1]);
    } else if (!molblock) {
      add('structure', `${label}: the ChemDraw file has a structure but the SI compound has none yet.`, NOTE, 'structure', '—', structures[0][1]);
    } else {
      for (const [smiles, where] of structures) {
        const [status, f, aF, bF] = await compareStructures(facts, smiles, molblock);
        const key = `structure:${P.idKey(label)}:${where}`;
        if (status === 'same') add('structure', `${label}: the structure agrees (${bF}).`, OK, aF, bF, where);
        else if (status === 'salt') add('structure', `${label}: the structure agrees once the counter-ion is omitted (compared by the piece ${bF}).`, OK, aF, bF, where);
        else if (status === 'solvent') add('structure', `${label}: the structure agrees; only the water or solvent of crystallization drawn with it differs (${bF}).`, OK, aF, bF, where);
        else if (status === 'stereo') add('structure', `${label}: ${where} and the SI have the same compound with different stereochemistry (wedges, E/Z or R/S).`, PROBLEM, `${aF}, other stereo`, bF, where, key, f);
        else if (status === 'isotope') add('structure', `${label}: ${where} and the SI have the same compound with different isotope labels (such as D for H, or ¹³C).`, PROBLEM, `${aF}, other isotopes`, bF, where, key, f);
        else if (status === 'charge') add('structure', `${label}: ${where} and the SI have the same compound with a different charge or protonation.`, PROBLEM, aF, bF, where, key, f);
        else if (status === 'different') add('structure', `${label}: the structure in ${where} (${aF}) is not the SI structure (${bF}).`, PROBLEM, aF, bF, where, key, f);
      }
    }
  }

  // --- yield
  const yields = mc.values('yield');
  const siY = siYield(c);
  if (yields.length) {
    pushAll(out, internal(label, c.id, 'yield', yields, pct, sameYield));
    const printed = [...new Set(yields.map(([v]) => v))].map(pct).join(', ');
    if (!siY) add('yield', `${label}: the manuscript gives ${printed} yield; the SI's Yield field is empty.`, PROBLEM, printed, '—', yields[0][1]);
    else if (yields.some(([v]) => sameYield(v, siY))) add('yield', `${label}: the yield agrees (${pct(siY)}).`, OK, printed, pct(siY));
    else add('yield', `${label}: the manuscript gives ${printed} yield, the SI ${pct(siY)}.`, PROBLEM, printed, pct(siY), yields[0][1]);
  }
  const nmr = mc.values('yield_nmr');
  if (nmr.length && !yields.length) {
    add('yield', `${label}: the manuscript gives only an NMR/GC yield (${pct(nmr[0][0])}); it is not compared with the SI's isolated yield.`, NOTE, `${pct(nmr[0][0])} (NMR)`, siY ? pct(siY) : '—', nmr[0][1]);
  }

  // --- ee / er
  const eeRecs = mc.records.filter((r) => msEeText(r) && MsCompound.own(r)).map((r): [Json, string] => [r, msEeText(r)]);
  const siEeText = siPart(c, 'ee');
  if (eeRecs.length) {
    const vals: [string, string][] = eeRecs.map(([r, t]) => [t, str(r.place)]);
    pushAll(out, internal(label, c.id, 'ee', vals, (v) => v, sameEeText));
    const printed = [...new Set(vals.map(([t]) => t))].join(', ');
    if (!siEeText) {
      // (a racemic product with no ee in the SI is as expected)
      if (!vals.every(([t]) => t === P.RACEMIC)) add('ee', `${label}: the manuscript gives ${printed}; the SI has no ee/er.`, PROBLEM, printed, '—', vals[0][1]);
    } else {
      const siEe = eeValue(siEeText);
      const match = siEe !== null && vals.some(([t]) => { const m = eeValue(t); return m !== null && sameEe(m, siEe); });
      if (match) add('ee', `${label}: the ee/er agrees (${siEeText}).`, OK, printed, siEeText);
      else {
        const conv: string[] = [];
        for (const [t] of vals) { const m = eeValue(t); if (m && m[2]) conv.push(`${t} = ${pyG(m[1])}% ee`); }
        if (siEe && siEe[2]) conv.push(`SI ${siEeText} = ${pyG(siEe[1])}% ee`);
        const more = conv.length ? `; ${conv.join('; ')}` : '';
        add('ee', `${label}: the manuscript gives ${printed}, the SI ${eeWithUnit(siEeText)}${more}.`, PROBLEM, printed, siEeText, vals[0][1]);
      }
    }
  }

  // --- dr
  const drs = mc.values('dr');
  const siDr = siPart(c, 'dr');
  if (drs.length) {
    pushAll(out, internal(label, c.id, 'dr', drs, (v) => `${v} dr`, sameDr));
    const printed = [...new Set(drs.map(([v]) => v))].join(', ');
    if (!siDr) add('dr', `${label}: the manuscript gives ${printed} dr; the SI has no dr.`, PROBLEM, printed, '—', drs[0][1]);
    else if (drs.some(([v]) => sameDr(v, siDr))) add('dr', `${label}: the dr agrees (${siDr}).`, OK, printed, siDr);
    else add('dr', `${label}: the manuscript gives ${printed} dr, the SI ${siDr}.`, PROBLEM, printed, siDr, drs[0][1]);
  }

  // --- values in running text: notes only
  pushAll(out, textNotes(label, c, mc));

  // --- names
  if (mc.names.length) {
    const siName = printedName(c);
    const msNames = [...new Set(mc.names.map((n) => str(n.name)))];
    const distinct: string[] = [];
    for (const n of msNames) if (!distinct.some((d) => sameName(n, d))) distinct.push(n);
    if (distinct.length > 1) {
      add('internal', `${label}: the manuscript names it in different ways: ${distinct.map((n) => `“${n}”`).join('; ')}.`, PROBLEM, distinct.join(' / '), '', str(mc.names[0].place), `internal:name:${P.idKey(label)}`);
    }
    if (siName) {
      if (msNames.some((n) => sameName(n, siName))) add('name', `${label}: the name agrees.`, OK, msNames[0], siName);
      else add('name', `${label}: the manuscript calls it “${msNames[0]}”; the SI name is “${siName}”.`, PROBLEM, msNames[0], siName, str(mc.names[0].place));
    }
  }

  // --- conditions
  const [own, sentence, gpText] = await siProcedureText(p, c, gpTexts);
  const siQ = P.quantities([own, sentence, gpText].join('\n'));
  const markers = mc.markers;
  for (const [marker, text, where] of markers) {
    const key = `conditions:${P.idKey(label)}:${marker}`;
    if (!text) {
      add('conditions', `${label}: footnote ${marker} was not found in the manuscript, so its conditions could not be checked.`, NOTE, `footnote ${marker}`, '', where, key);
      continue;
    }
    const wanted = P.quantities(text);
    if (!wanted.length) continue;
    const missing = wanted.filter((q) => !siQ.some((s) => P.sameQuantity(q, s)));
    if (!missing.length) add('conditions', `${label}: footnote ${marker} (“${text}”) agrees with its SI procedure.`, OK, text, 'found', where, key);
    else {
      const listed = [...new Set(missing.map((q) => q.text))].join(', ');
      add('conditions', `${label}: footnote ${marker} of the manuscript (“${text}”) mentions ${listed}, which ${new Set(missing.map((q) => q.text)).size === 1 ? 'is' : 'are'} not in its SI procedure: its own text and its general procedure.`, PROBLEM, text, `not in the SI: ${listed}`, where, key);
    }
  }
  const gp = p.compoundGp(c);
  if (!markers.length && gp) pushAll(out, deviations(label, c, mc, own, `${gpText}\n${partText(gp.sentence)}`, partText(gp.name) || 'its general procedure'));
  return out;
}

// What the check of an SI procedure against its general procedure compares (not the scale, which is expected to differ).
const DEVIATION_KINDS: [string, string][] = [['time', 'time'], ['temperature', 'temperature'], ['loading', 'catalyst loading'], ['equiv', 'equivalents'], ['solvent', 'solvent']];

/** The time, temperature, loading, equivalents and solvent of the reaction itself (the work-up's sentences left out). */
function reactionQuantities(text: string): P.Quantity[] {
  const part = P.reactionPart(text);
  const out = P.quantities(part, false).filter((q) => ['time', 'temperature', 'loading', 'equiv'].includes(q.kind));
  pushAll(out, P.reagents(part).filter((q) => P.SOLVENTS.has(String(q.value))).map((q) => ({ kind: 'solvent', value: q.value, text: q.text })));
  return out;
}

/** An SI procedure whose reaction uses another time, temperature, loading, equivalents or solvent than its general procedure, while the manuscript has no footnote saying so. */
function deviations(label: string, c: SiCompound, mc: MsCompound, own: string, gpText: string, gpName: string): Finding[] {
  const out: Finding[] = [];
  const gpQ = reactionQuantities(gpText), ownQ = reactionQuantities(own);
  for (const [kind, word] of DEVIATION_KINDS) {
    const mine = ownQ.filter((q) => q.kind === kind), theirs = gpQ.filter((q) => q.kind === kind);
    if (!mine.length || !theirs.length) continue;
    const fresh = mine.filter((q) => !theirs.some((t) => P.sameQuantity(q, t)));
    if (fresh.length) {
      const ownText = [...new Set(fresh.map((q) => q.text))].join(', ');
      const gpVals = [...new Set(theirs.map((q) => q.text))].join(', ');
      out.push(finding('deviation', label, `${label}: its SI procedure uses ${ownText}, where ${gpName} has ${gpVals}, but the manuscript has no footnote on ${label} saying so.`, PROBLEM, {
        compound_id: c.id, ms_value: 'no footnote', si_value: `${word}: ${ownText}`, where: mc.where, key: `deviation:${P.idKey(label)}:${kind}`,
      }));
    }
  }
  return out;
}

/** Yields, ee and dr stated in running-text sentences: compared with the SI but only ever notes, quoting the sentence. */
function textNotes(label: string, c: SiCompound, mc: MsCompound): Finding[] {
  const out: Finding[] = [];
  const si: Record<string, string> = { yield: siYield(c), ee: siPart(c, 'ee'), dr: siPart(c, 'dr') };
  mc.textRecords.forEach((r, n) => {
    let quote = str(r.text).trim();
    if (Array.from(quote).length > 220) quote = Array.from(quote).slice(0, 217).join('').trimEnd() + '…';
    for (const kind of ['yield', 'ee', 'dr']) {
      let msText: string;
      if (kind === 'ee') msText = msEeText(r);
      else {
        msText = str(r[kind]);
        msText = kind === 'yield' && msText ? pct(msText) : msText ? (kind === 'dr' ? `${msText} dr` : msText) : '';
      }
      if (!msText) continue;
      const siText = si[kind];
      let agrees: boolean, siShown: string;
      if (kind === 'yield') { agrees = !!siText && sameYield(str(r.yield), siText); siShown = siText ? pct(siText) : ''; } else if (kind === 'ee') {
        const a = eeValue(msText), b = siText ? eeValue(siText) : null;
        agrees = a !== null && b !== null && sameEe(a, b);
        siShown = siText;
      } else { agrees = !!siText && sameDr(str(r.dr), siText); siShown = siText; }
      const what = { yield: 'yield', ee: 'ee/er', dr: 'dr' }[kind as 'yield' | 'ee' | 'dr'];
      let msg: string;
      if (agrees) msg = `${label}: the ${what} in the text agrees (${msText}): “${quote}”`;
      else if (siShown) msg = `${label}: the text says “${quote}”, giving ${msText}; the SI has ${siShown}. Running text is only noted: check whether this sentence is about the same experiment.`;
      else msg = `${label}: the text says “${quote}”, giving ${msText}; the SI has no ${what} for it. Running text is only noted.`;
      out.push(finding(kind, label, msg, agrees ? OK : NOTE, { compound_id: c.id, ms_value: `${msText} (in the text)`, si_value: siShown || '—', where: str(r.place), key: `text:${kind}:${P.idKey(label)}:${n}` }));
    }
  });
  return out;
}

function sameEeText(a: string, b: string): boolean {
  const x = eeValue(a), y = eeValue(b);
  return x !== null && y !== null && sameEe(x, y);
}

/** A finding if the manuscript itself gives different values of one kind. */
function internal(label: string, compoundId: string, kind: string, vals: [string, string][], show: (v: string) => string, same: (a: string, b: string) => boolean): Finding[] {
  const distinct: [string, string][] = [];
  for (const [v, w] of vals) if (!distinct.some(([d]) => same(v, d))) distinct.push([v, w]);
  if (distinct.length < 2) return [];
  const listed = distinct.map(([v, w]) => (w ? `${show(v)} in ${w}` : show(v))).join(' and ');
  const word = { yield: 'yields', ee: 'ee/er values', dr: 'dr values' }[kind as 'yield' | 'ee' | 'dr'];
  return [finding('internal', label, `${label}: the manuscript gives different ${word}: ${listed}.`, PROBLEM, {
    compound_id: compoundId, ms_value: distinct.map(([v]) => show(v)).join(' / '), where: distinct[0][1], key: `internal:${kind}:${P.idKey(label)}`,
  })];
}

/** The comparison made with what was read last time (no file is read): for the Warnings list. Null if nothing was read yet or the files changed since. */
export async function cachedResult(p: SiProject, opts: CheckOptions = {}): Promise<Result | null> {
  try {
    const names = await manuscriptFiles(p);
    if (!names.length) return null;
    const sources = await cachedSources(p);
    return sources ? await checkManuscript(p, sources, { ...opts, files: names.length }) : null;
  } catch {
    return null;
  }
}
