// Recognising an SI's general procedures and compounds for Import SI (Chem SI Assistant's
// core/si_import.py, SPEC §13u.3).
//
// `analyse(paras)` takes the paragraphs read by si-import-read.ts and returns an ImportPlan: the
// general procedures, the compounds with their values sorted into the program's fields, the other
// text, and warnings. Nothing is written here; the review window shows the plan and
// si-import-apply.ts writes what the user keeps.
//
// Everything is best effort, and nothing is dropped: a compound's text that is neither its
// procedure nor a recognized value is kept as `unrecognised` (stored in its private Notes), and
// text outside the compounds and procedures is kept as `other`. Values are kept as printed
// (significant figures, dashes) so that the SI prints them as before; only spacing is evened out.

import type { AdductDoubt } from './hrms-evidence';
import type { Reading } from './suggestions';
import { withoutOuterSquares } from '../chem/nmr/shift-labels';
import { findSolvent, isSolventName } from '../chem/nmr/solvents';
import { parseMarkup, type Run } from './markup';
import { newId } from './ids';
import { eiIonization, negativeEsi, negativeIonization, rotationWavelength } from './fields';
import * as chem from './chem';
import { parseAdduct as hrmsAdduct, raisedMassNumbers } from '../chem/hrms';
import { labelDonates, wholeLabel } from '../chem/labels';
import { HEATING_RATE, deniedAt, meltsNot, losesWaterMelting, toCelsius, WITH_DENIED } from '../chem/source-values';
import { ligandByAbbr } from '../chem/ligands';
import { groupFormula } from '../chem/group-formula';
import { PURIFICATION_START, purificationTextOf } from './procedures';
import { boldShare, cleanSpace, mergeRuns, NEUTRAL_END, newPara, paraMarkup, paraText, R, runsMarkup, type DocObject, type Para } from './si-import-read';
import { outline } from './si-import-text';
import { readRotationBrackets } from './rotation-text';
import { finditer, fullmatch, isAlnum, isLower, isUpper, lstrip, match, matchingBlocks, rstrip, rx, search, split, strip, sub } from './py';
import { charBefore } from '../regex-behind';
import { oneSpace, trimEndChars, trimEndWhere } from '../text/space-runs';
import { pushAll } from '../io/min-max';
import { drBeforeLabel, drPattern, methodAside, plainRatios, ratioAfterIsOwn, ratioNext, ratioPoints, unclearRatios, valuesFirst, ofMaterial, METHOD_NOTE } from './dr';
import { amountPoints, decimalPoints } from './decimal-points';
import { goesOnAsSentence } from './caption-sentence';
import { findLabel, gpCitations, labelAtStart, labelInside, type GpCitation } from './gp-labels';
import { isOwnNumber, isOwnYield } from './own-number';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Values = Record<string, any>;

export interface ImportedGP {
  key: string;            // an internal key ("gp1", …)
  name: string;           // "General Procedure A"
  title: string;          // "Reduction of aryl methyl ketones"
  text: string;           // its text (markup)
  label: string;          // "A", "1", … ("" when it has none)
  sentence: string;       // the compound sentence worked out from its compounds
  named_by?: string[];    // the compounds that cite it only in their own text, as printed
  sentence_of?: ImportedCompound; // the compound whose own sentence it is made from, for the reference list its citations are to
  original: string;       // as printed (plain), for the review window
  keep: boolean;
  end: [number, number];  // PDF: [page, bottom in pt] where its text ends
  glued?: boolean;        // its heading is "GPC", Procedure C and not gel permeation chromatography
}

export interface ImportedCompound {
  cid: string;            // the compound's ID as printed ("2a")
  name: string;           // its name (plain)
  procedure: string;      // its experimental procedure (markup)
  values: Values;         // field key -> value, as compound.json
  unrecognised: string[];
  original: string;       // its whole text as printed (markup), heading excluded
  page: number;
  gp_key: string;         // the general procedure it cites ("" if none)
  gp_values: Record<string, string>;
  gp_sentence: string;    // the sentence citing the GP, as printed (markup)
  cites: string[];        // citation numbers
  hrms_calcd: string;     // the calculated m/z as printed (checked, not stored)
  warnings: string[];
  /** Its HRMS adduct, when none is printed: settled from what else is known, or left to ask (hrms-evidence.ts). */
  adduct_doubt?: AdductDoubt;
  keep: boolean;
  /** Its structure (SPEC §13u.7): a MOL block, how it was found, the ChemDraw picture (EMF) when the drawing shows just this structure. */
  structure: string;
  structure_note: string;
  structure_picture: Uint8Array | null;
  use_structure: boolean;
  /** From a PDF: [heading's page, heading's bottom, text's page, text's top] (pt), and the structure cut out of the page (a picture: `picture_ext`, ".pdf" when not given). */
  geometry: [number, number, number, number] | null;
  picture_pdf: Uint8Array | null;
  picture_ext?: string;
  end: [number, number];
}

export const newCompound = (cid: string, name: string, extra: Partial<ImportedCompound> = {}): ImportedCompound => ({
  cid, name, procedure: '', values: {}, unrecognised: [], original: '', page: 0, gp_key: '', gp_values: {}, gp_sentence: '', cites: [], hrms_calcd: '',
  warnings: [], keep: true, structure: '', structure_note: '', structure_picture: null, use_structure: true, geometry: null, picture_pdf: null, end: [0, 0], ...extra,
});

export type SeqItem = ['para', Para] | ['gp', ImportedGP] | ['compound', ImportedCompound];

export interface ImportPlan {
  gps: ImportedGP[];
  compounds: ImportedCompound[];
  other: Para[];
  section_name: string;   // the heading above the compounds ("Synthesis and …")
  warnings: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  spectra: any[];
  /** Everything in reading order. */
  sequence: SeqItem[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sections: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  references: any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  cover: any;
  body_size: number;
  headings: Para[];
  levels: Map<Para, number>;
  level_overrides: Map<Para, number>;
  /** The SI's embedded objects (Word), and each compound's own ones (in plan order), for structures and spectra. */
  objects: DocObject[];
  own_objects: DocObject[][];
}

export const newPlan = (): ImportPlan => ({
  gps: [], compounds: [], other: [], section_name: '', warnings: [], spectra: [], sequence: [], sections: [], references: [], cover: null,
  body_size: 0, headings: [], levels: new Map(), level_overrides: new Map(), objects: [], own_objects: [],
});

// ---------------------------------------------------------------------- headings

// A compound ID as printed: 2a, 3b′, 10aa, S12, SI-3, 3a-DA, int-4b (with an optional "rac-"/"(S)-"… before it, not part of the ID).
export const ID = "(?:[A-Z]{1,4}-?|[a-z]{2,4}-)?\\d{1,3}[a-z]{0,3}[′'″‴]*(?:-[A-Z][A-Za-z]{0,3})?";
// A center or double bond in such a prefix: R, (1R,2S), a racemate's (1RS,2SR) or a relative (3R*); two can follow one another, (±)-(1R,2S)-3 and (1R,2S)-rel-3.
// (r and s after a locant are pseudoasymmetric centers, (1r,4r), and alone a solid; aR and Rp an axis and a plane; M and P helices: IUPAC 2013, P-31.1.4.3.4)
const CENTER = "(?:\\d{1,2}[a-z]?[′″']{0,2}(?:RS|SR|E/Z|Z/E|[RSEZrs])|RS|SR|[RSEZ]|[ap][RS]|[RS][ap]|[MP]|E/Z|Z/E|R/S|S/R)\\*?";
const DASH = '[-‐‑–—−]';
export const STEREO = '(?:\\((?:' + CENTER + '(?:,\\s*' + CENTER + ')*|rac|DL|D,L|rel|ent|±|[+−–-])\\)' + DASH + '|(?:rac|rel|ent|DL|D,L)' + DASH + '){0,2}';
// What says the same after the ID: "3-rac", "3a (rac)", "3 (±)" (IUPAC Recommendations 2013, P-93).
const STEREO_AFTER = '(?:[-\\s]?\\((?:rac|rel|RS|±)\\)|-(?:rac|rel))?';
// An ID with capital letters after its number: 3A, 12AB, S4B, Int-4B, 3A-DA. Not a formula (H2O, D2O), and not a range (3A-C).
const CAPITAL_ID = "(?:SI?-?|[A-Z]{1,4}-|[A-Za-z][a-z]{1,3}-)?\\d{1,3}[A-Z]{1,3}[′'″‴]*(?:-[A-Z][A-Za-z]{1,3})?";
const ANY_ID = `(?:${ID}|${CAPITAL_ID})`;   // (one with capitals counts only where capitalFits says so)
// In a heading's brackets, also Int-4b; a drawing's label of that form is an ID only where the SI has it (labelId).
const HEAD_ID = `(?:Int-)?${ANY_ID}`;
// The ID after the word "compound", where a number is an ID however its letters are written ("Compound s12", "COMPOUND INT-4B"),
// but no amount ("Product 50MG"); "-rac" and "-rel" after it are left to STEREO_AFTER.
const NOT_RAC = '(?!(?i:rac|rel)(?![A-Za-z]))';
const WORD_ID = `(?:[A-Z]{1,4}-?|s|[A-Za-z][a-z]{1,3}-)?\\d{1,3}(?:[a-z]{0,3}[′'″‴]*(?:-${NOT_RAC}[A-Z][A-Za-z]{0,3})?`
  + `|(?!(?:[MK]G|ML|[MN]M|M?HZ|M?MOL|PPM|MIN|EQ)(?![A-Z]))[A-Z]{1,3}[′'″‴]*(?:-${NOT_RAC}[A-Z][A-Za-z]{1,3})?)`;
const HEAD = rx(`^(?P<name>.*?\\S)\\s*\\(\\s*(?P<stereo>${STEREO})(?P<id>${HEAD_ID})${STEREO_AFTER}\\s*\\)\\s*[.:]?\\s*$`);
const COMPOUND_WORD = rx(`^(?i:compound|product)\\s+(?P<stereo>(?i:${STEREO}))(?P<id>${WORD_ID})(?i:${STEREO_AFTER})\\s*[.:]?\\s*$`);
const RUN_IN = rx(`^(?P<name>[^.]{3,250}?)\\s*\\(\\s*(?P<stereo>${STEREO})(?P<id>${HEAD_ID})${STEREO_AFTER}\\s*\\)\\s*[.:]\\s+(?P<rest>\\S.*)$`, 's');
// Words that make a heading a sentence rather than a compound's name.
const NOT_NAME = rx('\\b(?:was|were|is|are|the|to|from|with|by|using|according|following|prepared|obtained|afforded|gave|yield|synthesis|general|procedure|see|table|scheme|figure)\\b', 'i');
// ("GPC Analysis", "GPC-MALS" and "GPC – Molecular Weight Data" are gel permeation chromatography: "GPC" is Procedure C only as a label, "GPC: Amide coupling")
const GP = rx('^(?:(?:\\d+(?:\\.\\d+)*|S\\d+|[IVX]+)\\.?\\s+)?(?P<head>(?i:general|typical|representative)\\s+(?i:experimental\\s+)?(?i:procedures?)|GP(?!(?![IVX]{1,4}[a-d]?\\b)[A-Za-z]{2}|C(?!\\s*[:.]|\\s+[–—-]\\s)|C[\\s:.–—-]+(?i:analys[ie]s|chromato|instrument|molecular\\s+weight|(?:data|traces?|curves?|measurements?|conditions?|mals|sec|ri|uv)\\b)))(?P<rest>.*)$', 's');
const LEADERS = rx('(?:\\.\\s?){5,}|…{2,}');   // a table of contents' dot leaders
export { goesOnAsSentence };
const CAPTION = rx('^(?:Scheme|Figure|Fig\\.|Table|Chart)\\s+S?\\d+[A-Za-z]?\\b', '', (m, t) => !goesOnAsSentence(t.slice(m.index + m[0].length)), false);

/** A compound's name rather than a sentence or a heading. */
export function looksLikeName(text: string): boolean {
  return text.length > 2 && text.length <= 300 && [...text].some((c) => /\p{L}/u.test(c)) && !search(NOT_NAME, text) && !text.includes('. ');
}

/** The numbers ("3", "S4") that `ids` has with capital letters after them (3A, S4B), and its IDs that have a letter ("2a", "Int-4b"): what capitalFits and isIdLabel ask for. */
export function capitalSeries(ids: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const id of ids) { const m = CAPITALS.exec(withoutStereo(id)); if (m) out.add(m[1]); if (/[A-Za-z]/.test(id)) out.add(id); }
  return out;
}
const CAPITALS = /^(\D*\d+)([A-Z]+)/;
const LEADING_STEREO = rx(`^${STEREO}`);
/** An ID without its stereo prefix, "(M)-3a" → "3a" (ownIds). */
const withoutStereo = (id: string): string => id.slice(match(LEADING_STEREO, id)?.end ?? 0);

/**
 * The IDs of these headings ([name, ID, the heading's text]): an ID that two of them have with different stereo prefixes, (M)-3a and (P)-3a or 3a and
 * ent-3a, with its prefix, so that each compound has its own spectra and structure; any other as it is.
 */
function ownIds(heads: readonly (readonly [string, string, string])[]): string[] {
  const full = heads.map(([name, id, text]) => {
    const clean = cleanSpace(text);
    // (the ID itself, not the same number in a locant before it, "((2R)-2)")
    let at = clean.indexOf(id, name.length);
    for (let k = 0; at >= 0 && k < 20 && (/[\d]/.test(clean[at - 1] ?? '') || /[\w,]/.test(clean[at + id.length] ?? '')); k++) at = clean.indexOf(id, at + 1); // bounded: 20 places
    // (the end of what is before the ID, which its prefix is; the longest prefixes have a few centers)
    const before = at < 0 ? '' : clean.slice(Math.max(0, at - 80), at);
    for (let i = 0; i < before.length; i++) { const m = /[\w-]/.test(before[i - 1] ?? ' ') ? null : fullmatch(LEADING_STEREO, before.slice(i)); if (m) return before.slice(i).replace(/[-‐‑–]/g, '-') + id; } // bounded: 80 letters
    return id;
  });
  const forms = new Map<string, Set<string>>();
  heads.forEach(([, id], k) => { if (!forms.has(id)) forms.set(id, new Set()); forms.get(id)!.add(full[k]); });
  return heads.map(([, id], k) => (forms.get(id)!.size > 1 ? full[k] : id));
}

/**
 * Whether an ID with capital letters after its number, written without the word "compound", is one and not a value: "(2H)" and
 * "(2C)" count atoms, "(1M)" is a concentration, "(2R)" a stereocenter, "(13C)" a nucleus. A and B (but for boron's nuclei) are
 * read anywhere but where the SI has the same ID with a small letter (after 2a, "Procedure (2A)" is none), any other letter only where the SI has
 * that number with a capital letter already (3A, then 3C). Other IDs always fit.
 */
function capitalFits(id: string, series?: ReadonlySet<string>): boolean {
  const m = CAPITALS.exec(id);
  return !m || /^\D/.test(id) || !!series?.has(m[1]) || (/^(?:B|A[A-Z]*)$/.test(m[2]) && !/^1[01]B$/.test(id) && !series?.has(`${m[1]}${m[2].toLowerCase()}`));
}

/** What is numbered or measured with a number and a capital letter and is no compound: "Method (2A)", "Current density (5A)", "Zeolite (4A)", "aromatic carbons (2C)". */
const NO_COMPOUND = /(?:^|[^A-Za-z])(?:sieves?|zeolites?|methods?|procedures?|protocols?|schemes?|tables?|figures?|routes?|entry|entries|peaks?|groups?|fractions?|buffers?|steps?|paths?|pathways?|conditions?|batch(?:es)?|samples?|runs?|lanes?|parts?|panels?|sections?|cycles?|phases?|current|density|electrolysis|amperes?|carbons?|protons?|hydrogens?|(?:Ar|Ph)?(?:CH[₂₃23]?|NH[₂2]?|OH))$/i;
/** Whether a match stands at a text's start or after a full stop, a semicolon or a comma. */
const startsPart = (m: RegExpExecArray, t: string): boolean => /(?:^|[.;,]\s{0,3})$/.test(t.slice(Math.max(0, m.index - 4), m.index));
/** What a low-resolution mass spectrum, a UV–vis or Raman spectrum, a purity or a formula and mass pasted from a drawing begins with: no field holds them, and they end the value before them. (νmax with no "IR" before it may be a Raman or UV–vis spectrum's.) */
const OTHER_DATA = rx('(?:(?:LR|GC|(?:UP|HP)?LC|TOF|ESI|EI|CI|APCI|APPI|FAB|FD|DART|ASAP|MALDI)(?:\\([+\\-−–]\\)|\\+)?[-‐‑–−/\\s]?){0,4}MS(?:[-‐‑–−/](?:ESI|EI|CI|APCI|FAB|MALDI))?(?=\\s*(?:\\(|:|=|,?\\s?m/z|\\[|ES[I+\\-−])|\\s\\d{2,4}(?:\\.\\d{1,4})?(?:\\s?[(\\[]|,\\s?\\d))|(?:[Ll]ow[- ]resolution\\s)?[Mm]ass\\sspectrum(?=\\s*[(:])|λ\\s?_?\\{?max\\}?(?=\\s*[(/:=]|\\s+\\d)|UV(?:[-‐‑–−/ ]?[Vv]is(?:ible)?)?(?=\\s*(?:\\(|:|[λνṽ]))|(?:FT-?)?(?:Raman|RAMAN)(?=\\s*(?:\\(|:|[νṽ]))|(?:Chemical\\sFormula|Exact\\sMass|Molecular\\sWeight)(?=\\s?:)|ν̃?\\s?_?\\{?max\\}?(?=\\s*[(/:=]|\\s+(?:\\d|Raman|UV))|(?:(?:(?:UP|HP)?LC|GC|[Cc]hemical)\\s)?[Pp]urity(?=\\s*[(:=]|\\s(?:by|>|\\d))', '',
  startsPart);
/** What no compound's name is: a list that ends in a number, "153 (25), 115", or a spectrum's line, "EI-MS 94.0 [M]+". */
const SPECTRUM = /\d\s?(?:\(\d{1,3}(?:\.\d+)?%?\)|\[[^\]]{1,12}\][•·]?[+⁺]?)[,;]\s?\d{2,4}(?:\.\d{1,4})?$|\bm\/z\b|λ\s?max|ν\u0303?\s?max|\[\d?M(?:\]|\s?[+\-−–•])|^(?:(?:LR|HR|GC|(?:UP|HP)?LC|TOF|ESI|EI|CI|APCI|APPI|FAB|FD|DART|ASAP|MALDI)(?:\([+\-−–]\)|\+)?[-‐‑–−/\s]?){1,4}MS(?![A-Za-z])|^MS[-‐‑–−/](?:ESI|EI|CI|APCI|FAB|MALDI)|^MS\s\d{2,4}(?:\.\d{1,4})?,\s?\d|^mass\s(?:spec|\()/i;
/** Whether what is before an ID in parentheses can be a name: no mass spectrum ("m/z 168 (100), 115 (10)"); before one with capitals, no NMR data ("δ 128.5 (2C)") and nothing of NO_COMPOUND. */
function nameFits(name: string, id: string): boolean {
  // ("MS 275 (2)" is a drug's number; "MS 94 (100)" a base peak)
  if (!looksLikeName(name) || SPECTRUM.test(name) || (/^MS\s\d{2,4}$/.test(name) ? id === '100' : match(OTHER_DATA, `${name} (`))) return false;
  return !CAPITALS.test(id) || (/\p{L}{3}/u.test(name) && !/\b(?:NMR|MHz|ppm)\b|δ|(?:^|[\s,;(–−-])\d+(?:\.\d+)?$/i.test(name) && !NO_COMPOUND.test(name));
}

/** [name, ID] of a paragraph that is a compound's heading ("1-Phenylethan-1-ol (2a)." → ["1-Phenylethan-1-ol", "2a"]; "Compound 3b" → ["", "3b"]); `series`: the capitalSeries of the compounds before it. */
export function compoundHeading(textIn: string, series?: ReadonlySet<string>): [string, string] | null {
  const text = cleanSpace(textIn);
  let m = match(COMPOUND_WORD, text);
  if (m) return ['', m.group('id')!];
  m = match(HEAD, text);
  if (m && nameFits(m.group('name')!, m.group('id')!) && capitalFits(m.group('id')!, series)) return [rstrip(m.group('name')!, ' ,:'), m.group('id')!];
  return null;
}

/** Whether a verb follows a procedure's name, "General Procedure A (0.5 mmol scale) gave it": a sentence about it, no heading. */
const says = (rest: string): boolean => /^\s?(?:\([^()]*\)\s)?(?:was|were|gives?|gave|affords?|afforded|provides?|provided|yields?|yielded|furnished|delivered|produced)\b/i.test(rest);
/** Whether the text after a procedure's name goes on in the same sentence: ", 24 h", "from aniline". A title stands after a colon or a point, or starts with a capital, "for" or "of". */
const goesOn = (rest: string): boolean => /^\s?(?:\([^()]*\)\s?)?(?:,|(?!(?:for|of)\b)\p{Ll})/u.test(rest);
/** What a paragraph says after the name and the label of a general procedure at its start. */
function afterGpName(text: string): string {
  const rest = match(GP, text)?.group('rest') ?? '';
  return rest.slice(labelAtStart(rest)?.end ?? 0);
}

/** [label, title] of a general procedure's heading ("" when it has no label/title). */
export function gpHeading(textIn: string): [string, string] | null {
  const text = cleanSpace(textIn);
  const m = match(GP, text);
  if (!m) return null;
  let rest = m.group('rest') ?? '';
  let label = '';
  const lm = match(rx('\\s*(?:for|of)\\b', 'i'), rest) ? null : labelAtStart(rest);
  if (lm) {
    label = lm.label;
    rest = rest.slice(lm.end);
  }
  if (says(rest)) return null;
  const inside = labelInside(rest);
  if (inside) {
    label = label || inside.label;
    rest = rest.slice(0, inside.index) + rest.slice(inside.end);
  }
  let title = strip(rest, ' :.,–—-');
  title = sub(rx('^(?:for|of)\\s+(?:the\\s+)?', 'i'), '', title);
  if (title) title = title[0].toUpperCase() + title.slice(1);
  if (search(rx('\\b(?:was|were|is|are|followed|used)\\b', 'i'), title)) return null;   // a sentence about a GP
  return [label, title];
}

export function isSectionHeading(p: Para, bodySize: number): boolean {
  if (p.heading) return true;
  const text = paraText(p);
  if (!text || text.length > 120) return false;
  if (!/[A-Za-z]{3}/.test(text)) return false;      // (e.g. a scheme's labels "2e 3")
  if (p.size && p.size > bodySize + 0.9 && text.length < 120) return true;
  if (boldShare(p) < 0.9 || text.endsWith(',') || text.endsWith(';')) return false;
  // a value's label standing alone ("Enantiomeric Excess:", "HRMS (ESI):"): it belongs to the compound
  const own = itemSpans(text).slice(0, 1);
  return !(own.length && own[0][1] === 0 && rstrip(text).endsWith(':'));
}

/** [the bold runs at the start, the rest]. */
function boldPrefix(runs: Run[]): [Run[], Run[]] {
  const head: Run[] = [];
  let i = 0;
  while (i < runs.length && (runs[i].bold || !strip(runs[i].text))) { head.push(runs[i]); i++; }
  while (head.length && !strip(head[head.length - 1].text)) { i--; head.pop(); }   // (spaces after the bold part: the rest's)
  return [head, runs.slice(i)];
}

const plainOf = (runs: Run[]): string => cleanSpace(runs.map((r) => r.text).join(''));

function stripLeading(runs: Run[], chars: string): Run[] {
  const out = [...runs];
  while (out.length) {
    const t = lstrip(out[0].text, chars);
    if (t) { out[0] = R(t, !!out[0].bold, !!out[0].italic, out[0].valign ?? 'normal', !!out[0].underline); break; }
    out.shift();
  }
  return out;
}

// ---------------------------------------------------------------------- data values

// What a pattern may not follow (Python's lookbehinds), checked in code: old WebKit has none.
/**
 * The text with each run of more than 30 digits, which is no value, as # signs (as many, so places stay the same): a pattern
 * looking for a number and its unit reads such a run again from each of its digits, minutes for a damaged file's.
 */
const noLongDigits = (text: string): string => text.replace(/\d{31,}/g, (d) => '#'.repeat(d.length));

const notFollowing = (chars: RegExp) => (m: RegExpExecArray, t: string): boolean => m.index === 0 || !chars.test(charBefore(t, m.index));
// (\w as rx() reads it: Unicode letters and digits)
const WORD = /[\p{L}\p{N}_]/u, WORD_POINT = /[\p{L}\p{N}_.]/u;

// (the mass number in plain or superscript digits: "1H NMR" or "¹H NMR"; the decoupled nuclei and the dash before NMR as
// printing reads a heading, blocks.ts NMR_HEADING: "13C{1H, 19F} NMR", "13C{H} NMR", "1H–NMR"; a long dash
// between spaces only before the heading's brackets, as "compound 3B – NMR data match" names a compound)
/** Whether what starts at `at` is in the brackets of a label's method, "dr [1H NMR] 10:1", "dr [HPLC analysis] 10:1". */
const ofLabel = (t: string, at: number): boolean => /(?:^|[^A-Za-z])(?:ee|[edr]r|[edr]\.\s?r\.?|e\.\s?e\.?)\s?\[[^()[\]]{0,20}$/.test(t.slice(Math.max(0, at - 32), at)) && /^[^()[\]]{0,40}\]/.test(t.slice(at, at + 41));
export const NMR_HEAD = rx('(?:(?P<mass>[\\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})\\s*(?P<el>[A-Z][a-z]?)|(?P<el2>[A-Z][a-z]?)-(?P<mass2>\\d{1,3}))(?:\\s*\\{\\s*(?:[\\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\\s*)?[A-Z][a-z]?(?:\\s*,\\s*(?:[\\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}\\s*)?[A-Z][a-z]?)*\\s*\\})?(?:\\s*(?:[-‐‑−]\\s*)?|[–—]\\s?|\\s[–—]\\s?(?=NMR\\s?[(:]))NMR\\b', '', (m, t) => notFollowing(/[\p{L}\p{N}_{]/u)(m, t) && !ofLabel(t, m.index));
/** A text with each spectrum's heading written the Romance way, "RMN 13C (101 MHz", "NMR ¹³C{¹H}:" or "13C RMN (", as "13C NMR": as long as before, so places stay the same. */
const plainNmrHeadings = (text: string): string => (!/RMN|NMR[\s\-‐-―]{1,3}[\d⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(text) ? text : text
  .replace(/([\d⁰¹²³⁴⁵⁶⁷⁸⁹][A-Z][a-z]?(?:\s?\{[^{}]{0,30}\})?[\s\-‐-―]{0,3})RMN(?=\s{0,3}(?:\(|:|δ))/g, '$1NMR')
  .replace(/(^|[^\p{L}\p{N}_-])(?:NMR|RMN)([\s\-‐-―]{1,3})((?:\d{1,3}|[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})[A-Z][a-z]?(?:\s?\{[^{}]{0,30}\})?)(?=\s{0,3}(?:\([^()]{0,40}MHz|:|δ))/gu, (w: string, pre: string, gap: string, nucleus: string, at: number, all: string) => (/[\d⁰¹²³⁴⁵⁶⁷⁸⁹][A-Z][a-z]?(?:\s?\{[^{}]{0,30}\})?\s{0,3}$/.test(all.slice(Math.max(0, at - 40), at + pre.length)) ? w : `${pre}${nucleus}${gap}NMR`)));
/** Whether a ratio before "dr" is that dr's, whole: not the end of a longer number, nor a time or a compound's number taken with it. */
const ownDr = (m: RegExpExecArray, t: string): boolean => notFollowing(WORD_POINT)(m, t) && !/\d\s?:\s?$/.test(t.slice(Math.max(0, m.index - 4), m.index)) && drBeforeLabel(t, m.index, m.index + m[0].length, m.groups!.v!);
/** Whether the ratio after a label at a match's start ("er 97:3"), if there is one, is that label's, not the next one's ("97:3 er 10:1 dr"). */
const ownAfter = (m: RegExpExecArray, t: string): boolean => {
  const end = m.index + /^[A-Za-z.\s]*/.exec(m[0])![0].trimEnd().length;
  return !ratioNext(t, end) || ratioAfterIsOwn(t, end);
};
/** The same of an er or ee: a ratio before its label is its own unless the label has one after it ("d.r. 10:1 e.r. 97:3"). */
const ownEr = (m: RegExpExecArray, t: string): boolean => !ofLabel(t, m.index) && (/^\s?[\d<≤>≥]/.test(m[0]) ? notFollowing(WORD_POINT)(m, t) && (m[0].includes('%') || !ratioAfterIsOwn(t, m.index + m[0].length)) : ownAfter(m, t));
/** Whether a "dr" at a match's start begins the value: not when the ratio before it is the dr ("10:1 dr (NMR)", "10:1 dr 97:3 er"). */
const drStarts = (m: RegExpExecArray, t: string): boolean => {
  if (!notFollowing(WORD)(m, t) || !ownAfter(m, t)) return false;
  // (more spaces where "97 to 3" was written "97:3")
  return !/^\s{0,8}\(/.test(t.slice(m.index + m[0].length)) || !/\d\s?:\s?\d{1,3}(?:\.\d{1,3})?\s?$/.test(t.slice(Math.max(0, m.index - 16), m.index));
};
/** How a ratio was measured, in brackets after its label ("10:1 dr (NMR)"). */
const METHOD = '\\([^()]{0,60}\\)\\s?';
/** An er or ee that goes on from a dr: ", 97:3 er", " (NMR), 97:3 e.r.", ", er 97:3", ", 94% ee". */
const ER_NEXT = `(?:${METHOD})?(?:,|(?:and|&)\\s)?\\s?(?:(?:[<≤>≥]\\s?)?\\d{1,3}(?:\\.\\d{1,3})?\\s?(?::\\s?\\d{1,3}(?:\\.\\d{1,3})?\\s?(?:[er]r\\b|[er]\\.\\s?r\\.)|%\\s?(?:ee\\b|e\\.\\s?e\\.))|(?:er|e\\.\\s?[re]\\.|ee)\\s?[=:]?\\s?[<≤>≥]?\\s?[-−–]?\\d)`;
/** A method in brackets between a label and its value, "(HPLC), " (methodAside). */
const METHOD_FIRST = '\\s?(?:\\([^()[\\]%:\\/]{0,40}(?:HPLC|UPLC|SFC|GC|NMR)[^()[\\]%:\\/]{0,20}\\)\\s?[,;–—-]|\\[[^()[\\]%:\\/]{0,40}(?:HPLC|UPLC|SFC|GC|NMR)[^()[\\]%:\\/]{0,20}\\]\\s?[,;:–—-]?)\\s?[<≤>≥]?\\s?\\d';
export const KEYS: [string, RegExp][] = [
  ['nmr', NMR_HEAD],
  ['hrms', rx('\\b(?:HRMS|HR-?MS|HR\\s?-?(?:ESI|EI|APCI|CI|FAB|MALDI)\\s?-?(?:TOF\\s?-?)?MS|(?:ESI|EI|APCI)-?HRMS)\\b')],
  ['ir', rx('\\b(?:FT-?)?IR\\b(?=\\s*[(:ν=]|\\s*\\(|\\s+\\d|\\s*ν)')],
  ['rf', rx('\\bR\\s?f\\b(?=\\s*[=:(]|\\s+\\d|\\s*\\()')],
  ['mp', rx('(?:m\\.\\s?p\\.|mp|Mp|M\\.p\\.|[Mm]elting\\s+point)(?=\\s*[=:(<>≤≥]|\\s+\\d|\\s*[–−-])', '', notFollowing(WORD_POINT))],
  ['rotation', rx('\\[\\s*[αa]\\s*\\]')],
  ['ea', rx('\\b(?:Anal\\.|Elemental\\s+analysis|Anal\\s+[Cc]alcd)')],
  ['ee', rx(`\\b[Ee]nantiomeric\\s+(?:[Ee]xcess|[Rr]atio)\\b|\\b(?:HPLC|SFC|chiral\\s+GC|GC)\\b(?=\\s*[(:]|\\s+analysis)|(?:[<≤>≥]\\s?)?\\d{1,3}(?:\\.\\d{1,20})?\\s?(?:%\\s?(?:ee\\b|e\\.\\s?e\\.)|:\\s?\\d{1,3}(?:\\.\\d{1,3})?\\s?(?:er\\b|e\\.\\s?r\\.))|\\b(?:ee|er|e\\.\\s?[re]\\.)(?=${METHOD_FIRST}|\\s*[=:]|\\s(?:[<≤>≥]\\s?)?[-−–]?\\d{1,3}(?:\\.\\d{1,3})?\\s?[:%])`, '',
    // (a percentage ee, or a ratio before er, does not go on from a word or a point)
    // (nor is one another label's: "10:1 dr" beside "97:3 er")
    ownEr, false)],
  ['yield', rx('\\b(?:[Ii]solated\\s+)?[Yy]ield\\s*:')],
  // (the ratio first only as a sentence of its own, "10:1 dr.", or after an er, "97:3 er, 10:1 dr": in running text, "the 10:1 dr mixture", it would cut that text in two)
  ['dr', rx(`(?:d\\.\\s?r\\.|dr)(?=${METHOD_FIRST}|\\s*[=:>]|\\s+\\d|\\s*\\()|dr\\.(?=\\s?[=:]\\s?\\d|\\s+\\d{1,3}(?:\\.\\d{1,3})?\\s?:\\s?\\d)|(?P<v>(?:[<≤>≥]\\s?)?\\d{1,3}(?:\\.\\d{1,3})?(?:\\s?:\\s?\\d{1,3}(?:\\.\\d{1,3})?){1,6})\\s?(?:dr\\b\\s{0,8}(?=[.;]|$|${METHOD}(?:[.;]|$)|${ER_NEXT})|d\\.\\s?r\\.\\s{0,8}(?=[.;]|$|[A-Z\\d<>≥≤]|${METHOD}(?:[.;]|$)|${ER_NEXT}))`, '',
    (m, t) => (/^\D*r/.test(m[0]) ? drStarts(m, t) : /(?:^|[.;]\s?|\d\s?e\.?\s?r\.?,?\s?(?:(?:and|&)\s)?)$/.test(t.slice(Math.max(0, m.index - 13), m.index)) && ownDr(m, t)), false)],
  ['xray', rx('\\bCCDC\\b')],
  ['references', rx('(?:[Ss]pectr(?:al|oscopic)\\s+data|[Tt]he\\s+(?:NMR\\s+)?data|[Aa]nalytical\\s+data|[Dd]ata)\\s+(?:\\w+\\s+){0,4}?(?:matched|match|were\\s+(?:consistent|in\\s+(?:good\\s+)?agreement)|(?:are|is)\\s+(?:consistent|in\\s+(?:(?:good|full)\\s+)?(?:agreement|accord(?:ance)?))|agree|corresponded|correspond)')],
];
const KEY = new Map(KEYS);
const STATE_WORDS = 'oil|solid|liquid|powder|crystals?|foam|gum|wax|syrup|semi-?solid|needles|plates|prisms|glass|film|amorphous\\s+solid|crystalline\\s+solid|resin';
const STATE = rx(`^(?P<state>(?:[A-Za-z][\\w-]*\\s+){0,4}?(?:${STATE_WORDS}))\\b\\s*(?:\\((?P<inside>[^()]*(?:\\([^()]*\\)[^()]*)*)\\))?\\s*[.;,]?\\s*`, 'i');
// "… as a white to off-white crystalline solid", "… as a pale yellow oil/crystal"
const STATE_IN_TEXT = rx(`\\bas\\s+(?:an?\\s+)?(?P<state>(?:[A-Za-z][\\w-]*\\s+){0,5}?(?:${STATE_WORDS})(?:/(?:${STATE_WORDS}|crystal))?)\\b\\s*(?:\\((?P<inside>[^()]*)\\))?`, 'i');
const YIELD_WORD = rx('^(?:Yield|Isolated\\s+yield)\\b\\s*[:=]?\\s*(?P<inside>[\\d(].*?)[.;]?\\s*$', 'i');
// (digits counted: a run of tens of thousands of them was read again from each)
// ("1,250 mg" can be 1250 or 1.25: not read, and never as 250)
const MASS = rx('(?P<v>\\d+(?:\\.\\d+)?)\\s*(?P<u>mg|g|µg|μg|kg)\\b', '', (m, t) => !/\d,\d{0,3}(?:\.\d{0,3})?$/.test(t.slice(Math.max(0, m.index - 9), m.index)));
const UNCLEAR_MASS = /\d{1,3},\d{3}(?:\.\d{1,3})?\s?(?:mg|g|µg|μg|kg)\b/, UNCLEAR_PERCENT = /\d{1,3},\d{1,3}\s?%(?!\s?(?:ee|de|e\.\s?e\.))/;
const PERCENT = rx('(?P<sign>[<>≤≥]\\s*)?(?P<v>\\d+(?:\\.\\d+)?)\\s*%(?!\\s*(?:ee|de|e\\.e\\.))', '',
  // (nor one that may be two values or one with a decimal comma, "81,55%"; nor one after its own "ee", "ee 97%", or the end of such a number)
  (m, t) => !/(?:(?:^|[^A-Za-z])(?:ee|de|e\.\s?e\.|excess)\s?[=:]?\s?[<>≤≥]?\s?(?:[-−–]\s?)?|[\d.]|\d,\d{0,3})$/.test(t.slice(Math.max(0, m.index - 12), m.index)));
const LABEL_BEFORE = rx("(?:^|[.;]\\s+)(?P<label>[A-Za-z][A-Za-z ,'′-]{1,40}(?:\\((?![^()]{0,30}\\d\\s?m?g\\b)[^()]{1,30}\\))?):\\s*$");
const unitOf = (u: string): string => (u === 'μg' ? 'µg' : u);

export function nucleusOf(report: string): string {
  const m = search(NMR_HEAD, report);
  if (!m) return '';
  return m.group('mass') ? `${superToPlain(m.group('mass')!)}${m.group('el')}` : `${m.group('mass2')}${m.group('el2')}`;
}

function cleanState(textIn: string): string {
  const text = cleanSpace(textIn);
  // "Colorless oil" → "colorless oil"; a word in capitals (e.g. "IR") stays.
  if (text && isUpper(text[0]) && (text.length < 2 || !isUpper(text[1]))) return text[0].toLowerCase() + text.slice(1);
  return text;
}

/** Mass and yield from what a state's parentheses hold: "57.4 mg, 94%", "94% yield", "57 mg, 0.47 mmol, 94%". */
function insideValues(insideIn: string): Values {
  // ("45 mg, ee (HPLC), 94%": an ee's percentage, not the yield)
  const inside = oneSpace(methodAside(insideIn));
  const out: Values = {};
  const m = search(MASS, inside);
  if (m) { out.mass = m.group('v'); out.mass_unit = unitOf(m.group('u')!); }
  const p = search(PERCENT, inside);
  if (p) {
    out.percent = strip(p.group('sign') ?? '') + p.group('v');
    const note = strip(sub(rx('^\\s*(?:yield\\b)?[\\s,;]*', 'i'), '', inside.slice(p.end)), ' ,;');
    if (note && !search(rx('\\b(?:ee|er|dr|d\\.\\s?r\\.)\\b|\\d+\\s*:\\s*\\d+', 'i'), note)) out.note = note;       // "(57.4 mg, 94% over two steps)"
  } else if (search(rx('\\bquant(?:\\.|itative)', 'i'), inside)) out.percent = 'quant.';
  return out;
}

/** The text inside the parentheses that open at `start` (nested ones kept), and the index after the closing one; ["", start] if there are none. */
function paren(text: string, start: number): [string, number] {
  if (start >= text.length || text[start] !== '(') return ['', start];
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')') { depth--; if (depth === 0) return [text.slice(start + 1, i), i + 1]; }
  }
  return [text.slice(start + 1), text.length];
}

export const ADDUCT = rx('[\\[(]\\s*(?:\\d+\\s*)?M\\s*(?:[+\\-−–]\\s*(?:\\d+\\s*)?[⁰¹²³⁴⁵⁶⁷⁸⁹]{0,3}[A-Z][A-Za-z0-9]*\\s*){0,20}[\\])]\\s*[\\d⁰¹²³⁴⁵⁶⁷⁸⁹]?\\s*[+\\-−–•·⁺⁻]+(?:\\s*[•·]|\\s+[+⁺])?|\\bM\\s*[+\\-−–]\\s*(?:(?:H|Na|K|NH4|Li|Cl|HCOO)|[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}(?:H|Na|K|NH4|Li|Cl|Br|Ag|Cs))\\b(?:\\s*[+\\-−–]\\s*(?:H2O|NH3|CO2)\\b){0,8}(?:\\s*[⁺⁻]|\\+(?![\\dA-Za-z])|\\s\\+(?=\\s?(?:$|[,;:)\\]]|found|calc|\\d{2,5}\\.\\d))|[\\-−–](?=$|[,;:)\\]]|\\.(?!\\d)))?|\\bM(?:\\s?[•·]\\s?[+⁺⁻−]|\\s?[•·]-(?![A-Za-z\\d])|\\s?[+⁺⁻−]\\s?[•·]|-\\s?[•·](?![A-Za-z\\d]))|\\bM\\s*[+•·]');

const SUPER_PLAIN: Record<string, string> = { '⁺': '+', '⁻': '−', '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };
const superToPlain = (s: string): string => s.replace(/[⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => SUPER_PLAIN[c]!);
const plainToSuper = (s: string): string => s.replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]);

/**
 * "[M + H]+" → "[M+H]+", "[M−H]−" kept, "M+Na" → "[M+Na]+". The charge is read as it is written
 * (+, −, ⁺, ⁻, a number before it, after "]" or ")" or after a bare M−H). With none written it comes
 * from the ions, as in the HRMS calculator: a lost H or an added Cl or HCOO makes an anion
 * ("M−H" is [M−H]−), an added H, Na, K, NH4 or Li a cation.
 */
export function adductText(raw: string): string {
  let t = raw.replace(/\s+/g, '').replaceAll('–', '−').replaceAll('·', '•');
  if (t.startsWith('(')) t = '[' + t.slice(1).replace(')', ']');
  if (!t.startsWith('[')) {
    if (fullmatch(rx('M[+•]'), t)) return t === 'M+' ? '[M]+' : '[M]+•';
    // (a radical ion with no brackets: "M•−", "M⁻•", "M+•")
    if (fullmatch(rx('M(?:•[+⁺⁻−-]|[+⁺⁻−-]•)'), t)) return /[+⁺]/.test(t) ? '[M]+•' : '[M]−•';
    // (a mass number stays raised, M+⁷Li)
    t = t.replace(/[⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹](?![⁰¹²³⁴⁵⁶⁷⁸⁹]{0,2}[A-Z])/g, superToPlain).replaceAll('-', '−');
    const bare = /^(M(?:[+−]\d*[⁰¹²³⁴⁵⁶⁷⁸⁹]{0,3}[A-Z][A-Za-z0-9]*)+)([+−])?$/.exec(t);
    if (bare && bare[2]) t = `[${bare[1]}]${bare[2]}`;
    else {
      let z = 1;
      try { z = hrmsAdduct(t.replaceAll('−', '-')).z; } catch { /* (a plain +) */ }
      t = `[${t}]${Math.abs(z) > 1 ? Math.abs(z) : ''}${z < 0 ? '−' : '+'}`;
    }
  }
  const close = t.indexOf(']');
  t = t.slice(0, close + 1) + superToPlain(t.slice(close + 1));
  t = sub(rx('\\](.*)$'), (m) => ']' + m.group(1)!.replaceAll('-', '−'), t);
  const inner = t.slice(1, close).replaceAll('−', '-');
  return '[' + inner.replaceAll('-', '−') + t.slice(close);
}

/** The charge an adduct in the text ends with: its number and space, its first sign with a radical's dot, and whatever dashes follow. */
const CHARGE_TAIL = /^(\s*(?:[\d⁰¹²³⁴⁵⁶⁷⁸⁹]\s*)?)(?:([•·])\s*)?([+⁺]+|[-−–⁻])\s*([•·]?)([-−–⁻]{0,3})/;

/**
 * An adduct as ADDUCT found it in a sentence, without a dash that is the sentence's own: a charge
 * has one kind of sign ("[M+H]+– found" is [M+H]+; "−−" is a charge of two only when two H, or two
 * cations, are lost, or of M itself), and a dash standing apart from the bracket is not the sign of
 * an ion that is positive by what it gained ("[M+H] − found" is read as "[M+H] found" is; in
 * "[M−H] − found" it is the charge).
 */
export function adductIn(raw: string): string {
  const close = Math.max(raw.lastIndexOf(']'), raw.lastIndexOf(')'));
  const m = /^[[(]/.test(raw) && close > 0 ? CHARGE_TAIL.exec(raw.slice(close + 1)) : null;
  if (!m) return adductText(raw);
  const body = raw.slice(0, close + 1);
  const [, count, before = '', , after, dashes] = m;
  let sign = m[3];
  if (/^[-−–⁻]$/.test(sign)) {
    // ("[M−2H]⁻⁻– found": the last one is the sentence's)
    const more = sign === '⁻' ? /^⁻*/.exec(dashes)![0] : dashes;
    // ("[M−3H]−−−": as many signs as H lost)
    if (more && !after && (more.length === 1 ? /^.\s*M\s*.$|[-−–]\s*2\s*[A-Z]/.test(body) : new Set(body.match(/[-−–]\s*\d\s*H/g)?.map((h) => Number(/\d/.exec(h)![0]))).has(more.length + 1))) sign += more;
    if (sign !== '⁻' && !before && !after && /\s$/.test(count) && body.includes('+')) {
      let z = -1;
      try { // (a mass number stays raised, [M+⁷Li] is not seven of them)
      z = hrmsAdduct(body.slice(1, -1).replace(/\s+/g, '').replace(/[−–]/g, '-')).z; } catch { /* (as written) */ }
      if (z > 0) return adductText(`${body}${z > 1 ? z : ''}+`);
    }
  }
  return adductText(body + count + before + sign + after);
}

const SUP_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
/**
 * Superscript mass numbers directly before an element symbol in a formula the reader is already
 * taking ("C5H6¹⁵N", "C¹³CH5O2") as the bracketed labels the rest of the program uses
 * ("C5H6[15N]"). A mass number that is no isotope of the element, or a symbol running on into
 * lowercase letters (a word), is left as it is.
 */
export function labelsFromSuperscripts(f: string): string {
  return f.replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})([A-Z][a-z]?)(?![a-z])/g, (all, mass: string, sym: string) => {
    const n = [...mass].map((c) => SUP_DIGITS.indexOf(c)).join('');
    try { chem.labeledFormula(`[${n}${sym}]`); } catch { return all; }
    return `[${n}${sym}]`;
  });
}

/** Subscript digits (C₈H₁₄NO, [M+NH₄]⁺) as plain ones, as the NMR reader takes them: one character each, so places in the text stay. */
const subToDigits = (s: string): string => s.replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080));

/** A group in brackets whose letters are elements' and give what it holds: O, CN, CH3, C5H5 (not COD or OAc). F or I alone can be a note of one: only with a count. */
const PLAIN_GROUP = /^(?:O|CN|NC|CO|NO|OH|SH|NCS|SCN|OCN|NCO|(?=[A-Za-z0-9]*\d|(?:Cl|Br)$)(?:(?:Cl|Br|Si|[HBCNOFPSI])\d{0,3}){1,12})$/;
/** A metal's oxidation state in brackets, [Ru(II)(bpy)3]2+: no atoms. */
const OXIDATION_STATE = /([A-Z][a-z]?)\((?:I{1,3}|IV|VI{0,3})\)(?!\d)/g;
/** What a ligand or group written by its name (bpy, PPh3, OAc, Ph) adds to a formula, as its label is read in a drawing; '' when it is none. */
function namedGroup(name: string): string {
  if (name === 'Me') return 'CH3';
  // (long ones are no ligand's name, and take time; II and VI are oxidation states)
  if (name.length > 16 || /^[IV]+$/.test(name)) return '';
  const ext = labelDonates(name) ? 0 : 1, g = wholeLabel(name, ext);
  if (!g) return '';
  const f = groupFormula(g, ext);
  if (!/^[A-Za-z0-9]+$/.test(f)) return '';
  // (one that gives up two hydrogens or more to its metal, ox or salen, has one off so far)
  const more = (ligandByAbbr(name)?.x ?? 1) - 1;
  return ext && more > 0 ? f.replace(/H(\d+)|H(?![a-z])/, (_h, n?: string) => { const left = Number(n ?? 1) - more; return left > 0 ? `H${left === 1 ? '' : left}` : ''; }) : f;
}
/** A formula's groups in brackets counted out, from the innermost: Fe(CN)6 → FeC6N6, N(CH3)4 → NC4H12, Ru(bpy)3 → RuC30H24N6. '' when one of them can't be counted, or there is none. */
function groupsOut(f: string, ion = false): string {
  // (brackets round the whole of it stay: a number after them is the charge, ((CH3)4N)2+)
  const whole = /^\((.*\(.*)\)(\d*)$/.exec(f);
  if (whole && balanced(whole[1])) { const inside = groupsOut(whole[1], ion); return inside && `(${inside})${whole[2]}`; }
  let out = f;
  for (let k = 0; k < 6 && out.includes('('); k++) {
    let known = true;
    out = out.replace(/\(([^()]{1,60})\)(\d*)/g, (all, name: string, n: string) => {
      const group = n.length > 3 || (n && !Number(n)) ? '' : PLAIN_GROUP.test(name) || ((ion || Number(n) > 1) && /^[FI]$/.test(name)) ? name : namedGroup(name);
      if (!group) known = false;
      return !group ? all : group.replace(/([A-Z][a-z]?)(\d*)/g, (_a, el: string, c: string) => { const count = Number(c || 1) * Number(n || 1); return el + (count === 1 ? '' : count); });
    });
    if (!known) return '';
  }
  // (isotope labels outside the groups stay, [13C]H3(CH2)2)
  return out === f || /[^A-Za-z0-9]/.test(out.replace(/\[\d{1,3}[A-Z][a-z]?\]|[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, '')) ? '' : out;
}
/** A whole ion's brackets, square, braces or round, with a lowered count after them, [C60]₂; not an adduct's, [M]₂. */
const COUNTED = String.raw`(?:\[(?!\s?\d?M(?![a-z]))((?:\[\d{1,3}[A-Z][a-z]?\]|[^\[\]{}]){1,120})\]|\{(?!\s?\d?M(?![a-z]))([^{}]{1,120})\}|\((?!\s?\d?M(?![a-z]))((?:[^()]|\([^()]{0,40}\)){1,120})\))([₂-₉]|[₁-₉][₀-₉])`;
/** The charge after it, with a radical's dots (not a sign that joins an adduct or a name, +Na or + Na), or what ends a neutral one. */
const COUNT_THEN = String.raw`(?=\s?[•·]{0,2}\s?(?:(?:[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,2}|[2-9])\s?[•·]{0,2}\s?)?[+\-−–⁺⁻][•·+⁺\-−⁻]{0,3}(?![A-Za-z0-9({\[]|\s(?:H|Na|K|Li|NH[4₄]|Cs|Ag|Cl|Br|I|HCOO)(?![A-Za-z]))|${NEUTRAL_END})`;
const WRAPPED_COUNT = rx(String.raw`\[(${COUNTED})\]${COUNT_THEN}`, 'g');
const WHOLE_COUNT = rx(String.raw`(^|[\s:;,=])${COUNTED}${COUNT_THEN}`, 'g');
/** Whether an m/z printed near a lowered number is that of the number as the charge and not as a count: [Fe(CN)₆]₄− typed all in subscripts, with 52.9880. */
function loweredCharge(flat: string, n: number, near: string): boolean {
  let mass: number;
  try { mass = chem.infoFromCounts(chem.labeledFormula(labelsFromSuperscripts(flat))).exact; } catch { return false; }
  const printed = (near.match(/\d{2,5}\.\d{2,6}/g) ?? []).map(Number), fits = (mz: number): boolean => printed.some((p) => Math.abs(p - mz) < 0.1);
  return fits(mass / n) && !fits(mass * n);
}
/**
 * A lowered count after a whole ion's brackets is how many of it, not the charge: [C60]₂+ is counted out, [C120]+, before
 * subscripts are read as plain digits, with a charge or none; only an m/z printed that says it is the charge keeps it as one. One whose atoms can't
 * be counted is kept in two brackets, so that no formula is read.
 */
function countedOut(text: string): string {
  // (an adduct of as many molecules, [2M+Na]+, says that the brackets hold M)
  const ofM = new Set([...text.matchAll(/[[(]\s?([2-9])\s?M(?![a-z])/g)].map((m) => m[1]));
  return text.replace(WRAPPED_COUNT, '$1').replace(WHOLE_COUNT, (all, before: string, square: string | undefined, brace: string | undefined, round: string | undefined, count: string, at: number, whole: string) => {
    const inside = subToDigits((square ?? brace ?? round)!), n = Number(subToDigits(count));
    if (ofM.has(String(n))) return all;
    const bare = plainGroups(inside).replace(OXIDATION_STATE, '$1');
    const flat = bare.includes('(') ? groupsOut(bare, true) : bare;
    if (!/^(?:(?:\[\d{1,3}[A-Z][a-z]?\]|[⁰¹²³⁴⁵⁶⁷⁸⁹]{0,3}[A-Z][a-z]?)\d{0,4})+$/.test(flat)) return `${before}[(${inside})${n}]`;
    // (with a charge of its own printed after it, ]₂⁴⁺, it is a count)
    if (!/^\s?[•·]{0,2}\s?[²³⁴⁵⁶⁷⁸⁹2-9]/.test(whole.slice(at + all.length, at + all.length + 5)) && loweredCharge(flat, n, whole.slice(Math.max(0, at - 80), at + all.length + 80))) return all;
    return `${before}[${flat.replace(/(\[\d{1,3}[A-Z][a-z]?\]|[A-Z][a-z]?)(\d*)/g, (_a, el: string, c: string) => `${el}${Number(c || 1) * n}`)}]`;
  });
}
/** Whether every bracket is closed after it is opened. */
function balanced(t: string): boolean {
  let open = 0;
  for (const c of t) if (c === '(') open++; else if (c === ')' && --open < 0) return false;
  return open === 0;
}
/** How many carbons a formula starts with, "C10H12O" or "C₁₀H₁₂O". */
const carbons = (f: string): number => Number(/^C(\d{0,3})/.exec(subToDigits(f))?.[1] || 1);
/** An ionization with its sign, "(EI)+", "[ESI-TOF]−", "(ESI+)", which is no ion. */
const IONIZED_BY = /^[[({]{0,2}\s?(?:HR-?)?(?:[nμµ]-?)?(?:GC-?)?(?:ESI|EI|CI|NICI|NCI|PCI|DCI|FAB|LSIMS|APCI|APPI|MALDI|DART|ASAP|FD|FI|TOF)(?![a-z])(?!\d)[A-Za-z\s/+-]{0,20}[34₃₄]?[\])}]{0,2}\s?[+⁺\-−⁻]$/;
/**
 * An HRMS sentence with its ion before "calcd" and none after it, "m/z: [C10H13O]⁺ calcd 149.0961", in the usual order, "m/z: calcd for
 * [C10H13O]⁺ 149.0961". One with an adduct, "[M + H]⁺ calcd", stays as it is, and so does an ionization's name, "ESI+ calcd":
 * what stands in round brackets right after "HRMS" is one whatever its name, "HRMS (Q-TOF)+" (parseHrms reads it), but for a formula with a count, "HRMS (C8H9O2)+".
 */
function ionAfterCalcd(text: string): string {
  // ("calc.", "calc.:" and "calc for" are "calcd"; not with the found mass after it, "calc. Found 148.0885")
  const t = text.replace(/\b([Cc]alc)(?:\.(?=[\s:=,]{0,4}(?:for\b|mass\b|(?!(?:Found|FOUND|Obs|OBS|Meas|MEAS|Exp|EXP))[[({A-Z\d]))|(?=\s(?:for|mass)\b))/g, '$1d')
    // ("C10H12O requires 148.0888", "C10H12O requires M+ 148.0888", "C10H13O requires [M+H]+ 149.0961")
    .replace(/^(?![^\n]*\bcalc)([^\n]*?)\brequir(?:es?|ed)(?:\s(?:M([+⁺]?)|([[(]M[^\])]{0,20}[\])]\s?[+⁺\-−⁻]?))(?=[\s,:=]))?(?=[\s:=,]{0,3}\d{2,5}\.\d{3})/, (_m, before: string, charged: string | undefined, ion: string | undefined) => `${before}${ion ? `${ion} ` : charged ? '[M]+ ' : ''}calcd`);
  const m = /\b(calc(?:ulate)?d\.?)(?:\s?for)?[\s:=,]{0,3}(?=\d{2,5}\.\d{3})/i.exec(t);
  if (!m) return t;
  const from = Math.max(0, m.index - 90), named = search(ADDUCT, t);
  if (named) {
    // (with the adduct before the formula, "[M+H]+ C10H13O calcd 149.0961", or right after it: the formula is what "calcd" is for)
    const by = /(?:^|[\s:,)])(C[\d₀-₉]{0,3}H[\d₀-₉]{1,3}(?:[A-Z][a-z]?[\d₀-₉]{0,3}){0,8}[+⁺]?)[\s,;:.]{0,3}(?:[[(]\d?M[^\])]{0,30}[\])]\s?\d?[+⁺\-−⁻]?[\s,;:.]{0,3})?$/.exec(t.slice(from, m.index));
    if (!by || /\b(?:in|from|with)\s*$/i.test(t.slice(from, from + by.index + by[0].indexOf(by[1])))) return t;
    const at = from + by.index + by[0].indexOf(by[1]);
    return `${t.slice(0, at)}${t.slice(at + by[1].length, m.index)}${m[1]} for ${by[1]} ${t.slice(m.index + m[0].length)}`;
  }
  const ion = /(?:^|[\s:,)])([[{(A-Z][^\s,;:]{1,80}[+⁺\-−⁻])[\s,;:.]{0,3}\(?$/.exec(t.slice(from, m.index));
  // (a formula with no charge too, "C10H12O calcd 148.0888": one of carbon and hydrogen, no name)
  // (or of carbon alone or with other elements, "C60 calcd", "C6Cl6 calcd", or in round brackets, "(C10H12O) calcd"; not a solvent, "(CH3OH)", nor a column, "(C18)")
  const before = t.slice(from, m.index), other = /(?:^|[\s:,)])\(?(C[\d₀-₉]{0,3}(?:(?:[HDNOFPSBIK]|Cl|Br|Si|Se|Na)[\d₀-₉]{0,3}){0,9})(?:\)[\s,;:.]{0,3}|[\s,;:.]{0,3}\(?)$/.exec(before);
  const neutral = ion ? null : /(?:^|[\s:,)])(C[\d₀-₉]{0,3}H[\d₀-₉]{1,3}(?:[A-Z][a-z]?[\d₀-₉]{0,3}){0,8})[\s,;:.]{0,3}\(?$/.exec(before) ?? (other && carbons(other[1]) >= (/^C[\d₀-₉]*$/.test(other[1]) ? 50 : 4) && !findSolvent(subToDigits(other[1])) && !isSolventName(subToDigits(other[1])) ? other : null);
  // (not the solvent it was measured in, "in CH2Cl2: calcd")
  if (neutral && !/\b(?:in|from|with)\s*$/i.test(t.slice(from, from + neutral.index + neutral[0].indexOf(neutral[1])))) { const at = from + neutral.index + neutral[0].indexOf(neutral[1]); return `${t.slice(0, at)}${m[1]} for ${neutral[1]} ${t.slice(m.index + m[0].length)}`; }
  if (!ion || IONIZED_BY.test(ion[1]) || !/[\d₀-₉]/.test(ion[1]) || !balanced(ion[1].replace(/[[{]/g, '(').replace(/[\]}]/g, ')'))) return t;
  const at = from + ion.index + ion[0].indexOf(ion[1]), head = search(KEY.get('hrms')!, t);
  if (head && ion[1].startsWith('(') && !(/[A-Za-z)][\d₀-₉]{1,3}(?![\d₀-₉])/.test(ion[1]) && !/[-‐‑/]./.test(ion[1])) && /^[\s:,-]{0,4}$/.test(t.slice(head.end, at))) return t;
  return `${t.slice(0, at)}${m[1]} for ${ion[1]} ${t.slice(m.index + m[0].length)}`;
}
/** An ion printed in square brackets or braces with groups in round ones, [Fe(CN)6]4−, {Ru(bpy)3}2+. */
const COMPLEX_ION = /\bcalc[^[{]{0,40}(?:\[\{?|\{)(?!\d?M(?![a-z]))(?:[A-Z][A-Za-z0-9]{0,30})?\([^\]}]{1,80}(?:\}?\]|\})\s?[•·⁰¹²³⁴⁵⁶⁷⁸⁹\d+\-−–⁺⁻]/i;
/** Whether a formula has an element that is no nonmetal, nor one an adduct adds (Na, K, Li). */
const hasMetal = (f: string): boolean => (f.replace(/\[\d+/g, '').match(/[A-Z][a-z]?/g) ?? []).some((e) => !/^(?:H|D|C|N|O|F|P|S|Cl|Br|I|Si|B|Se|Te|As|Na|K|Li)$/.test(e));
/**
 * Whether the digit before the sign in "C10H20N22+" is the ion's charge, not a part of the last atom's count: the reading whose
 * m/z is the calculated one printed after it, "C42H32+ [M]2+ 268.1247" (the first number with decimals); with none printed, the charge unless a count of 1 would be left.
 */
function chargeNotCount(ion: string, q: string, after: string): boolean {
  const printed = /\d{2,4}\.\d{2,6}/.exec(after)?.[0];
  const off = (formula: string): number => { try { return Math.abs(chem.infoFromCounts(chem.labeledFormula(formula)).exact / Number(q) - Number(printed)); } catch { return Infinity; } };
  const [charge, count] = printed ? [off(ion), off(ion + q)] : [Infinity, Infinity];
  return Math.min(charge, count) < 0.1 ? charge < count : !/[A-Za-z]1$/.test(ion);
}

/** "calcd for", with what may stand between it and the formula: "exact mass", and the adduct where the ion's formula comes after it, "calcd for [M+H]+ C10H12NO2+". */
const CALCD_FOR = String.raw`\bcalc(?:ulate)?d\.?\s*(?:(?:exact|accurate|monoisotopic)\s+)?(?:mass\s*)?(?:for\s*)?(?:(?:the\s+)?(?:exact|accurate|monoisotopic)\s+mass\s+(?:(?:of|for)\s+)?)?(?:(?:[[(]\s?\d?M(?![a-z])[^\])]{0,40}[\])]|M\s?[+\-−–]\s?(?:H|Na|K|NH4|Li|Cl|HCOO|[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}(?:H|Na|K|NH4|Li|Cl|Br|Ag|Cs))(?![A-Za-z0-9])(?:\s?[+\-−–]\s?(?:H2O|NH3|CO2)\b){0,8}(?!\s?[+\-−–]\s?(?:H2O|NH3|CO2)\b)|\d?M[+\-−](?:H|Na|K|NH4|Li|Cl|HCOO|[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}(?:H|Na|K|NH4|Li|Cl|Br|Ag|Cs))(?![A-Za-z0-9])(?!\s?[+\-−–]\s?(?:H2O|NH3|CO2)\b))\s?[•·]?[\d⁰¹²³⁴⁵⁶⁷⁸⁹]?[•·]?[+⁺\-−–⁻]?[•·]?[\s,:]{0,3}(?:(?:of|for)\s)?(?!found|obs|meas|calc|req)(?=[[(]{0,2}(?:\[?[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})?(?:(?:[ημκ]\d{0,2}|tert|sec|[ntisopm])-)?(?:[A-Z][a-z]?){1,4}(?:[\d\][(]|\)[\d+⁺\-−–⁻A-Z([])))?`;
const CALCD_HEAD = rx(CALCD_FOR, 'i');
/**
 * Whether a metal's ion is printed after "calcd" with groups in brackets, Fe(η5-C5H5)2+, (η5-C5H5)2Fe+ or Pd(P(CH3)3)2+, however deep
 * they go, and also with round brackets round the whole, (Fe(CN)6)4−.
 */
function complexFormula(line: string): boolean {
  // (each "calc" in the line: a "calculation" or "calcium" can stand before the one with the formula)
  return [...line.matchAll(/\bcalc/gi)].some(({ index }) => {
    const head = match(CALCD_HEAD, line.slice(index, index + 400));
    return !!head && complexAt(line.slice(index + head.end, index + head.end + 200));
  });
}
/** The usual oxidation states of the metals whose complexes with anions alone are neutral, Ir(ppy)3 and Pt(acac)2 (Greenwood and Earnshaw, Chemistry of the Elements). */
const NEUTRAL_STATES: Record<string, number[] | undefined> = Object.assign(Object.create(null) as Record<string, number[]>, {
  Al: [3], Ga: [3], In: [3], Sc: [3], Y: [3], La: [3], Ce: [3, 4], Pr: [3], Nd: [3], Sm: [3], Eu: [3], Gd: [3], Tb: [3], Dy: [3], Ho: [3], Er: [3], Tm: [3], Yb: [3], Lu: [3],
  Ti: [4], Zr: [4], Hf: [4], V: [3], Cr: [3], Mn: [2, 3], Fe: [2, 3], Ru: [2, 3], Os: [2, 3], Co: [2, 3], Rh: [3], Ir: [3], Ni: [2], Pd: [2], Pt: [2, 4], Cu: [2], Au: [3], Zn: [2], Cd: [2], Hg: [2], Mg: [2], Be: [2],
});
/** A metal with ligands in brackets and a last H, as an ion of one plus: Ir(ppy)3H+, [Ir(ppy)3H]+. */
const WITH_H = /(?:^|[^A-Za-z0-9)])([A-Z][a-z]?)((?:\([A-Za-z*]{1,12}\)\d{0,2}){1,6})H[\])}]{0,2}\s?(?:\+|⁺)(?![\d⁰¹²³⁴⁵⁶⁷⁸⁹+⁺])/;
/** The same with ligands before the metal: (ppy)3IrH+, (ppy)2Ir(acac)H+. */
const WITH_H_LAST = /(?:^|[^A-Za-z0-9)])((?:\([A-Za-z*]{1,12}\)\d{0,2}){1,6})([A-Z][a-z]?)((?:\([A-Za-z*]{1,12}\)\d{0,2}){0,5})H[\])}]{0,2}\s?(?:\+|⁺)(?![\d⁰¹²³⁴⁵⁶⁷⁸⁹+⁺])/;
/** What stands after "calcd for" in a line, from the ion's formula on. */
const afterCalcd = (line: string): string | undefined => [...line.matchAll(/\bcalc/gi)].map(({ index }) => line.slice(index + (match(CALCD_HEAD, line.slice(index, index + 400))?.end ?? line.length))).find((t) => /^[[({]*[A-Za-z(]/.test(t))?.slice(0, 200);
/**
 * Whether that H is a proton a neutral complex took up, [M+H]+: where every ligand is an anion (ppy, acac) and the metal has a usual oxidation state with them. With a neutral one, as in
 * [Ru(bpy)2(CO)H]+, it is a hydride of the ion itself, and one with ligands not known is read as it is printed.
 */
function protonated(line: string): boolean {
  // (only the calculated ion's own: the line can give another one after it, "calcd for [Ir(ppy)3]+ 655.1594, found 655.1590; [(ppy)3IrH]+ 656.1672")
  const after = afterCalcd(line);
  const ion = after === undefined ? line.split(/\d{2,4}\.\d{3}/)[0] : /^[^\s/,;|]*(?:\s[+⁺]+)?/.exec(after)![0];
  const last = WITH_H_LAST.exec(ion), [, metal, ligands = ''] = last ? ['', last[2], last[1] + last[3]] : WITH_H.exec(ion) ?? [];
  if (!metal || /\bhydrid[eo]/i.test(line)) return false;
  let charge = 0;
  for (const [, name, count] of ligands.matchAll(/\(([A-Za-z*]+)\)(\d*)/g)) {
    const ligand = ligandByAbbr(name), x = ligand?.x ?? 0;
    // (a metallocene's H is on its metal, [Zr(Cp)2H]+)
    if (!x || ligand?.hapto || /^Cp/.test(name)) return false;
    charge += x * Number(count || 1);
  }
  return !!NEUTRAL_STATES[metal]?.includes(charge);
}
/** Whether a part of a condensed formula, C16H33 or CH3(CH2)15, has one free bond: an odd number of atoms of odd valence. */
function oneBond(part: string): boolean {
  const f = part.includes('(') ? groupsOut(part) : part;
  if (!f || /[^A-Za-z0-9]/.test(f)) return false;
  let odd = 0;
  for (const [, el, n] of f.matchAll(/([A-Z][a-z]?)(\d*)/g)) if (/^(?:H|D|T|F|Cl|Br|I|N|P|B|As)$/.test(el)) odd += Number(n || 1);
  return odd % 2 === 1;
}
/** An alkyl, phenyl or benzyl group with nothing more to bond to but the charged atom: CH3, C2H5, CH2CH3. */
function closedGroup(part: string): boolean {
  if (/^(?:C6H5|C7H7|C6H5CH2)$/.test(part)) return true;
  if (!/^(?:C\d*H\d*)+$/.test(part)) return false;
  let c = 0, h = 0;
  for (const [, el, n] of part.matchAll(/([CH])(\d*)/g)) if (el === 'C') c += Number(n || 1); else h += Number(n || 1);
  return h === 2 * c + 1;
}
/** The groups at the start of a part, each in brackets with one bond, (CH3)2(C2H5): how many, and what is left after them. */
function leadingGroups(part: string): [number, string] {
  let count = 0, rest = part;
  while (rest.startsWith('(')) {
    let open = 0, end = 0;
    do { if (rest[end] === '(') open++; else if (rest[end] === ')') open--; end++; } while (open && end < rest.length);
    const n = /^\d*/.exec(rest.slice(end))![0];
    // (a CH2 has two bonds: it is a chain's, (CH2)5CH3)
    if (open || !oneBond(rest.slice(0, end))) break;
    count += Number(n || 1);
    rest = rest.slice(end + n.length);
  }
  return [count, rest];
}
/** How many bonds the groups printed on one side of an atom make to it, NaN when that can't be told. */
function bondsFrom(part: string, right: boolean, others: boolean): number {
  if (!part) return 0;
  const [count, rest] = leadingGroups(part);
  if (!rest) return count;
  // (CH3(C8H17)3N+ and (CH3)3C2H5N+: a closed group beside the others is on the atom too)
  const [plain] = /^[^(]*/.exec(rest)!, [more, left] = leadingGroups(rest.slice(plain.length));
  if (closedGroup(plain) && !left) return count + 1 + more;
  const chain = right ? rest : part;
  // (a chain with another charged nitrogen in it has one atom of odd valence more)
  if (!/C(?![a-z])/.test(chain) || (right && !/^\(?C(?![a-z])/.test(chain)) || !(oneBond(chain) || (others && /[NP]/.test(chain) && groupsOut(`(${chain})`)))) return NaN;
  return (right ? count : 0) + 1;
}
// A group in brackets on the atom itself, N(CH3)3(OH) or (CH3)3(OH)N, not on a carbon beside it, CH2CH(OH)CH2N. Between the two come any
// number of whole groups in brackets, (C6H5)2(CH(CH3)2), but not a chain's (CH2)5. (The three patterns differ only in the atom and the group.)
/** An acid's OH, on N, P, As or S. */
// redos-ok: at most 300 characters (condensedIon)
const ACID_OH = /(?:N|P|As|S)(?![a-z])\d*(?:\((?!C[HF]2\))(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\d*)*\(OH\)|(?:^|\()(?:\((?!C[HF]2\))(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\d*)*\(OH\)\d*(?:\((?!C[HF]2\))(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\d*)*(?:N|P|As|S)(?![a-z])/;
// redos-ok: at most 300 characters (condensedIon)
const BORON_OH = /B(?![a-z])\d*(?:\((?!C[HF]2\))(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\d*)*\(OH\)|(?:^|\()(?:\((?!C[HF]2\))(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\d*)*\(OH\)\d*(?:\((?!C[HF]2\))(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\d*)*B(?![a-z])/;
/** A methoxide or ethoxide on boron. */
// redos-ok: at most 300 characters (condensedIon)
const BORON_OR = /B(?![a-z])\d*(?:\((?!C[HF]2\))(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\d*)*\(O(?:CH3|Me|C2H5|CH2CH3|Et)\)|(?:^|\()(?:\((?!C[HF]2\))(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\d*)*\(O(?:CH3|Me|C2H5|CH2CH3|Et)\)\d*(?:\((?!C[HF]2\))(?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\d*)*B(?![a-z])/;
/** The ion printed after "calcd for" as a formula with its groups in brackets, with no charge, labels or brackets round the whole; '' when it is none. */
function condensedIon(line: string): string {
  const printed = plainGroups((afterCalcd(line) ?? '').replace(/^\(?\[(?!\d)|^\{/, '')).replace(/\[\d{1,3}([A-Z][a-z]?)\]/g, '$1').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}(?=[A-Z])/g, '');
  let ion = /^[A-Za-z0-9()]+/.exec(printed)?.[0] ?? '';
  // (no ion is printed this long; the patterns above take a while on a very long run of brackets)
  if (ion.length > 300) return '';
  // (brackets round the whole: (C16H33N(CH3)3)+)
  while (!balanced(ion) && ion.endsWith(')')) ion = ion.slice(0, -1);
  if (!balanced(ion)) return '';
  for (let whole = /^\((.*)\)$/.exec(ion); whole && balanced(whole[1]); whole = /^\((.*)\)$/.exec(ion)) ion = whole[1];
  return ion;
}
/**
 * Whether the ion printed after "calcd for" shows by its groups that it is charged itself, with no proton added or lost: every
 * bond of its nitrogen, phosphorus, arsenic or sulfur is to a group (C16H33N(CH3)3+, (C4H9)4N+, CH3P(C6H5)3+, (CH3)3S+), as
 * many such atoms as charges, or for a minus those of a boron (B(C6H5)4−, C6H5BF3−). A formula with only its atoms counted, C19H42N+, doesn't say.
 */
function chargedByGroups(line: string, sign: string, charges: number, name: string, halved = false): boolean {
  // (an ylide or a betaine is neutral, and took up its proton on a carbon or an oxygen)
  if (sign === '+' && /\bylide?\b|phosphoranyliden|phosphorane\b|betaine/i.test(name)) return false;
  const ion = condensedIon(line);
  if (!ion) return false;
  // (so can the inner salt of an acid: (CH3)3NCH2COOH+ is betaine's [M+H]+ as well as its chloride's cation; and an OH on the charged atom
  // is an oxide's proton, (C6H5)3P(OH)+. One on a carbon, (CH3)3NCH2CH(OH)CH3+, is an alcohol's)
  if (sign === '+' && (/COOH|CO2H|C\(O\)\(?OH|SO3H|PO3H/.test(ion) || ACID_OH.test(ion))) return false;
  if (chargedAtoms(ion, sign, charges > 1) === charges) return true;
  // (one printed as two halves, [(CH3)3N(CH2)5]₂²⁺: each has half the charges, and is bonded to the other at the end of its chain)
  if (!halved || charges % 2) return false;
  const half = /^\((.*)\)2$/.exec(ion)?.[1] ?? ion;
  return [half, `${half}H`, `H${half}`].some((h) => chargedAtoms(h, sign, charges > 2) * 2 === charges);
}
/** Whether an ion is printed as twice what is in its brackets, with a charge of its own: […]₂²⁺. */
const HALVES = /\bcalc.{0,200}[\])}]₂\s?[²⁴⁶246]\s?[+\-−–⁺⁻]/i;
/** How many atoms of a condensed ion have the bonds of a charged one: four on N, P, As or B, three on S. `others`: it has more than one. */
function chargedAtoms(ion: string, sign: string, others: boolean): number {
  let depth = 0, found = 0;
  for (const m of ion.matchAll(/[()]|[A-Z][a-z]?\d*/g)) {
    if (m[0] === '(') depth++;
    else if (m[0] === ')') depth--;
    if (depth || !(sign === '+' ? /^(?:N|P|As|S)$/ : /^B$/).test(m[0])) continue;
    const before = ion.slice(0, m.index), after = ion.slice(m.index + m[0].length);
    // (the halogens of a trifluoroborate, C6H5BF3−)
    const halogens = m[0] === 'B' ? /^(?:F|Cl|Br|I)(\d*)$/.exec(after) : null;
    const bonds = bondsFrom(before, false, others) + (halogens ? Number(halogens[1] || 1) : bondsFrom(after, true, others));
    if (bonds === (m[0] === 'S' ? 3 : 4)) found++;
  }
  return found;
}
/**
 * The base a boron compound took up in an ion printed with its groups, OH in C6H5B(OH)3− (phenylboronic acid's [M+OH]−) or OCH3 in C6H5B(OH)2(OCH3)−; '' when there
 * is none, or the name is the borate's own.
 */
function baseOnBoron(line: string, name: string): string {
  if (/oxy\W?(?:\([a-z]+\))?[a-z]*borate\b|boranuide\b/i.test(name)) return '';
  const ion = condensedIon(line), oh = BORON_OH.test(ion), or = BORON_OR.test(ion);
  if (!or) return oh ? 'OH' : '';
  const alkoxide = /\(O(CH3|Me)\)/.test(ion) ? 'OCH3' : 'OC2H5';
  // (a boronic acid keeps its two OH; an ester or a borinic acid took up the hydroxide)
  return !oh || (/\(OH\)2/.test(ion) && !/\(O(?:CH3|Me|C2H5|CH2CH3|Et)\)\d/.test(ion)) ? alkoxide : 'OH';
}
/** A name that is a neutral compound's by its ending or its acid (an amine, an amide, a hydrochloride), so that its ion took up a proton. */
function namesNeutral(name: string): boolean {
  const n = name.trim().replace(/\s*\([^()]*\)$/, '');
  if (/\b(?:di|tri)?hydro(?:chlor|brom|iod)ide\b/i.test(n)) return true;
  return /(?:ine|amide|imide|oxide|ol|one|al|ate|acid|ether|nitrile|ene|ane|yne|ole)$/i.test(n) && !/(?:choline|muscarine|neurine|hydroxide|(?:sulf|tosyl|mesyl|trifl|phosph|bor)ate)$/i.test(n);
}
/**
 * What an ion whose formula alone is printed could be besides a protonated compound, for its warning: [the neutral compound, the ion], or null when it isn't
 * likely. Of one N, only an ion with more than three H for each two C counts (C19H42N+, C10H16N+, C7H16NO2+): almost any protonated compound with a
 * nitrogen could be a quaternary ion by its atoms, and a warning on each of them would hide the ones that matter.
 */
function maybeQuaternary(bare: string, charges: number, name: string): [string, string] | null {
  // (one printed with its groups, (C4H9)3NH+, was read by them)
  const elements = bare.match(/[A-Z][a-z]?/g) ?? [];
  if (charges > 2 || new Set(elements).size < elements.length || namesNeutral(name)) return null;
  let counts: chem.Counts;
  try { counts = chem.labeledFormula(bare); } catch { return null; }
  if ([...counts.keys()].some((el) => !/^[CHNOP]$/.test(el))) return null;
  const [c, h, n, o, p] = ['C', 'H', 'N', 'O', 'P'].map((el) => counts.get(el) ?? 0);
  // (four carbons to each charged atom, an even number of electrons, and no more H than its bonds hold)
  if (n + p !== charges || (n && p) || c < 4 * charges || h % 2 || h > 2 * c + 2 + 2 * charges || h < charges) return null;
  // (a phosphorus with oxygen is most often a phosphine oxide or a phosphate with a proton)
  if (p ? o : charges === 1 && 2 * h <= 3 * c) return null;
  const two = charges === 2;
  return [o ? 'neutral compound' : `${two ? 'di' : ''}${p ? 'phosphine' : 'amine'}`, two ? `an ion with two ${p ? 'phosphonium' : 'quaternary ammonium'} groups` : p ? 'a phosphonium ion' : 'a quaternary ammonium ion'];
}
/** Whether a text begins with such an ion (complexFormula). */
function complexAt(text: string): boolean {
  let open = 0, end = 0;
  for (; end < text.length; end++) {
    const c = text[end];
    if (c === '(') open++;
    else if (c === ')') { if (--open < 0) return false; }
    else if (!(open ? /[^\s;,[\]{}]/ : /[A-Za-z0-9⁰¹²³⁴⁵⁶⁷⁸⁹]/).test(c)) break;
  }
  const f = text.slice(0, end), groups = /^\([^()]*\)\d*$/.test(f) ? '' : f;
  return !open && groups.includes('(') && !/^\(?\d?M(?![a-z])/.test(f) && /^\s?[•·⁰¹²³⁴⁵⁶⁷⁸⁹\d]{0,3}[+\-−–⁺⁻](?![A-Za-z0-9])/.test(text.slice(end));
}
const CALCD_GROUPS = rx(String.raw`(${CALCD_FOR})((?:\[\d{1,3}[A-Z][a-z]?\]|[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}(?=[A-Z])|[A-Za-z0-9*()]){2,120})`, 'i');
/** "calcd for" with a condensed formula whose bonds to a carbon are written, CH3CH=CH2, or CH3CHF-CH3 after a halogen; not a loss, C10H12O-CH3, M-CH3. */
const CALCD_BONDS = rx(String.raw`(${CALCD_FOR})((?!M(?![a-z]))(?=[A-Za-z0-9()]{0,60}(?:(?:[=≡]|[FI][-–]|H\d?[-–]CH?[=≡])C|[FI][-–]OH(?![a-z])|(?:C6H5|CH3|CF3|CH2)[-–=]C(?:H[2₂]?|\([FI]\))[-–=](?:C|OH)))[A-Z][A-Za-z0-9()]{0,60}(?:[-–=≡](?:C(?=[HNFI0-9(=≡]|$|\s)|OH(?![a-z]))[A-Za-z0-9()]{0,60}){1,12})`, 'i');
/** The same with the formula printed after it. */
const CALCD_PRINTED = rx(String.raw`${CALCD_FOR}[^\s;,]*`, 'i');
/** Groups in brackets that say how they are bound or which isomer they are, with only their atoms: (η5-C5H5) → (C5H5), (t-Bu) → (Bu), (p-Tol) → (Tol). */
const plainGroups = (t: string): string => t.replace(/\((?:[ημκ][\d⁰¹²³⁴⁵⁶⁷⁸⁹]{0,2}|tert|sec|[ntisopm])-(?=[A-Z](?:[A-Za-z0-9]|\((?:[A-Za-z0-9]|\((?:[A-Za-z0-9]|\([A-Za-z0-9]{0,20}\)){0,20}\)){0,30}\)){0,30}\))/g, '(');
/** A counted or charged group whose atoms aren't known, (Unknown)+ or (13CH3)2, or with a mass number, (79Br): not an adduct's, (M+H)+ or (Na)+, an oxidation state or a method. */
const UNKNOWN_GROUP = /\((?!M(?![a-z])|(?:H|Na|K|Li|NH4|[IVX]{1,5}|ESI|EI|CI|FAB|APCI|APPI|MALDI|DART|TOF)\))(?:\d{1,3}[A-Z][^()]*\)|[A-Za-z[][^()]*\)(?:\d|(?:[A-Z][a-z]?){0,4}(?:\d|(?:\s?\d)?\s?[•·]?\s?[+⁺−⁻-](?![A-Za-z]))))/;
/** An iodine or fluorine in brackets on a carbon: the "CH(I)" of CH3CH(I)CH2NH3+, [ClCH(I)CH2NH3]+ and (CH3CH(I))2. */
const HALOGEN_ON_CARBON = /((?:^|[^A-Za-z]|[A-Z)\]\d]|Cl|Br|Si|Me|Et|Ph|Bn)C(?:H[2₂]?)?[FI]{0,2})\(([FI])\)(?=[A-Z(\])+⁺\s,;:]|[-–=][A-Z]|$)/g;
/** The same with a hyphen in its name, C10H12(t-bu)+, which no group of a formula has once its prefix is off (plainGroups). */
const HYPHEN_GROUP = rx(String.raw`(${CALCD_FOR})(?:[A-Z][a-z]?\d{0,3}){1,20}\((?!\d?M(?![a-z]))[A-Za-z0-9]{1,20}-[A-Za-z0-9-]{1,20}\)[A-Za-z0-9]{0,40}(?:\s?\d)?\s?[•·]?\s?[+⁺−⁻-](?![A-Za-z0-9])`, 'i');

/**
 * The text after "calcd" with the charge of an ion's formula written one way, C10H16N2²+ (with a radical's dot after the
 * number), however it is printed: raised or on the line after brackets, with two signs or more, or an en dash for a minus.
 */
function ionCharges(textIn: string, adduct: string): string {
  // (a charge on the line after an atom's count, C10H18N22+, is told from the count by the adduct's, [M]2+)
  const n = /([2-9])\s?[•·]?\s?[+\-−–]\s?[•·]?\)?$/.exec(superToPlain(adduct.trim()))?.[1];
  const text = !n ? textIn : textIn.replace(/(\b(?=[A-Za-z]{1,8}\d)[A-Z][A-Za-z0-9]{0,60}[A-Za-z]\d{1,3})([2-9])([+⁺\-−⁻–])(?![A-Za-z0-9+\-−⁺⁻])/g, (all, ion: string, q: string, sign: string, at: number) => (q !== n || !chargeNotCount((/(?:(?:[A-Z][a-z]?\d{0,3}){0,8}\[\d{1,3}[A-Z][a-z]?\]\d{0,3}){1,4}$/.exec(textIn.slice(Math.max(0, at - 40), at))?.[0] ?? '') + ion, q, textIn.slice(at + all.length, at + all.length + 60)) ? all : `${ion}${plainToSuper(q)}${/[+⁺]/.test(sign) ? '+' : '−'}`));
  return plainGroups(text)
    // (an iodine or fluorine on a carbon, CH3CH(I)CH2NH3+: neither a note nor an oxidation state)
    // (three times, as up to three may stand side by side, CH3C(F)(F)(F))
    .replace(HALOGEN_ON_CARBON, '$1$2').replace(HALOGEN_ON_CARBON, '$1$2').replace(HALOGEN_ON_CARBON, '$1$2')
    // (the bonds of a condensed formula, CH3CHF-CH3 and CH3CI=CH2, are not written in one; not the hyphen of "C10H12O-H")
    .replace(CALCD_BONDS, (all, before: string, f: string, _at: number, whole: string) => (/M\s?[-−–]\s?(?:C|OH)/.test(whole) || /C\d{2}/.test(f) || !/C.*C|[=≡]/.test(f) ? all : before + f.replace(/[-–=≡](?=C(?![a-z])|OH)/g, '')))
    .replace(HYPHEN_GROUP, '$1')
    // (braces round an ion are its brackets, {Ru(bpy)3}2+ and [{Ru(bpy)3}]2+)
    .replace(/(?:\[\{|\{)(?!\d?M(?![a-z]))([A-Z(][A-Za-z0-9*()-]{1,120})(?:\}\]|\})(?=\s?(?:[•·⁰¹²³⁴⁵⁶⁷⁸⁹]|\d{0,2}[+\-−–⁺⁻](?![A-Za-z0-9({[])|\d[•·]))/g, '[$1]')
    // (a period for a radical's dot, C10H8.+, and an en dash or hyphen for the minus after one, C10H8•–)
    .replace(/([A-Z][a-z]?\d{0,3}[\])]?)\.(?=[+⁺−⁻–-](?![A-Za-z0-9+]))/g, '$1•')
    .replace(/([A-Za-z0-9\])][•·])[–-](?![A-Za-z0-9])/g, '$1−')
    // (a raised range of citations, C10H16N2²–³, is no charge)
    .replace(/([A-Za-z0-9\])])[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}[-–]\s?[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}(?![+\-−–⁺⁻⁰¹²³⁴⁵⁶⁷⁸⁹])/g, '$1')
    // (the groups of an ion in square brackets, [Fe(CN)6]4−, [Ru(bpy)3]2+, when all can be counted: any other is left as it is)
    .replace(/\[(?!\d?M(?![a-z]))(?=[A-Za-z0-9]{0,60}\()([A-Z(][A-Za-z0-9*()-]{1,120})\](?=\s?(?:[•·⁰¹²³⁴⁵⁶⁷⁸⁹]|\d{0,2}[+\-−–⁺⁻•·]))/g, (ion, all: string) => { const inside = all.replace(OXIDATION_STATE, '$1'), out = groupsOut(inside, true) || (inside !== all && !inside.includes('(') ? inside : ''); return out ? `[${out}]` : ion; })
    // (and those of a condensed formula without them, C16H33N(CH3)3+; none is read when a counted group isn't known, not only the part before it)
    .replace(CALCD_GROUPS, (all, before: string, f: string, at: number, whole: string) => (!f.includes('(') || !balanced(f) || !/^[A-Z([⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(f) || /^\([^()]*\)\d*$/.test(f) ? all : before + (groupsOut(f) || (UNKNOWN_GROUP.test(f + whole.slice(at + all.length, at + all.length + 7)) ? '' : f))))
    // (a charge set apart from the formula by a space, C10H16N2 2+ or C10H16N2 ²⁺)
    .replace(/(\b(?=[A-Za-z]{1,8}\d)[A-Z][A-Za-z0-9]{1,60})\s([2-9])([+⁺\-−⁻])(?![A-Za-z0-9(]|\s(?!m\s?\/|found|obs|meas|calc)[a-z]{3})/g, (_m, f: string, n: string, sign: string) => f + plainToSuper(n) + sign)
    .replace(/([A-Za-z0-9\])])\s([²³⁴⁵⁶⁷⁸⁹][•·]?[+⁺\-−⁻])(?![A-Za-z0-9⁰¹²³⁴⁵⁶⁷⁸⁹])/g, '$1$2')
    // (a radical's dots before, after or beside the number, and a space between them)
    .replace(/([A-Za-z0-9\])])\s?[•·]{1,2}\s?([²³⁴⁵⁶⁷⁸⁹2-9])\s?[•·]?\s?([+⁺\-−⁻–])(?![A-Za-z0-9])/g, (_m, end: string, n: string, sign: string) => `${end}${plainToSuper(n)}•${sign}`)
    .replace(/([A-Za-z0-9\])])\s?([²³⁴⁵⁶⁷⁸⁹])\s?[•·]{1,2}\s?([+⁺\-−⁻–])(?![A-Za-z0-9])/g, '$1$2•$3')
    .replace(/([\])]|[A-Za-z0-9]\s)([2-9])\s?[•·]{1,2}\s?([+⁺\-−⁻–])(?![A-Za-z0-9])/g, (_m, end: string, n: string, sign: string) => `${end.trimEnd()}${plainToSuper(n)}•${sign}`)
    // (a raised charge with an en dash after the ion's formula, C4H4O4²–, as one with a minus)
    .replace(/([A-Za-z0-9\])][²³⁴⁵⁶⁷⁸⁹][•·]?)–(?![A-Za-z0-9])/g, '$1−')
    // (a charge after an ion's brackets on the line, [C10H16N2]2+, and one of two signs or more, C10H16N2++, as raised; not an adduct's, [M+2H]2+)
    .replace(/(\[(?!\d?M(?![a-z]))[A-Z][A-Za-z0-9]{1,60}\]\s?|\((?!\d?M(?![a-z]))[A-Z][A-Za-z0-9]{1,60}\))([2-9])([+\-−–⁺⁻])(?![A-Za-z0-9])/g, (_m, ion: string, n: string, sign: string) => ion.trimEnd() + plainToSuper(n) + (/[–⁻]/.test(sign) ? '−' : sign === '⁺' ? '+' : sign))
    // (two hyphens may be typed for a dash: a charge only where no adduct gives the ion's)
    .replace(/(\[(?!\d?M(?![a-z]))[A-Z][A-Za-z0-9]{1,60}\]|\((?!\d?M(?![a-z]))[A-Z][A-Za-z0-9]{1,60}\)|\b(?=[A-Za-z]{1,8}\d)[A-Z][A-Za-z0-9]{1,60})([+⁺]{2,4}|[−⁻]{2,4}|--)(?![+\-−⁺⁻A-Za-z0-9])/g, (all, ion: string, signs: string) => (signs === '--' && adduct ? all : `${ion}${plainToSuper(String(signs.length))}${/[+⁺]/.test(signs) ? '+' : '−'}`));
}

/**
 * The measured mass of an HRMS line that prints it before its word, "169.1010 found", "93.0697 obs., 93.0699 calcd", or before the calculated one with no
 * word, "m/z = 169.1010 [M+H]+ (calcd 169.1012)"; '' where the line has not one mass on each side; 'none' where its words say that no mass can be told.
 */
function foundBefore(text: string): string {
  const masses = [...text.matchAll(/\d[\d.,]*\d/g)].filter((m) => /^\d+\.\d{3,}$/.test(m[0])), word = /\b(?:found|obs(?:d|erved)?|meas(?:ured)?|exp(?!ected)[a-z]*)(?![A-Za-z])/i.exec(text), calc = text.search(/\bcalc/i);
  if (!masses.length) return '';
  const after = (k: number): string => text.slice(masses[k].index + masses[k][0].length);
  // ("calcd/found 169.1012/169.1010": in the order of the words)
  const both = /\bcalc[a-z]{0,7}\.?\s?(?:\/|and|,)\s?(?:found|obs)[^\d]{0,40}$/i.test(text.slice(Math.max(0, masses[0].index - 70), masses[0].index));
  if (both) return masses.length > 1 && /^\s?(?:[/,;]|and)\s?$/.test(text.slice(masses[0].index + masses[0][0].length, masses[1].index)) ? masses[1][0] : 'none';
  // ("123.0802 found, 123.0804 calcd": where no word comes before the first mass and "found" comes right after it, with a new part or the calculated mass after that, it is that one's)
  const own0 = /^\s?(?:[[(]\d?M[^\])]{0,20}[\])]\d?[+⁺\-−⁻]?\s?)?\(?(?:found|obs[a-z]*|meas[a-z]*)(?![a-z])\.?/i.exec(after(0)), rest0 = own0 ? after(0).slice(own0[0].length) : '';
  if (own0 && !/\b(?:calc|found|obs|meas|theor|req)/i.test(text.slice(0, masses[0].index)) && /^\s?(?:$|[),;]|and\b|(?:for\b|calc|theor|req|expected)|\d+\.\d{3,}\s?\(?(?:calc|theor|req|expected))/i.test(rest0)) return masses[0][0];
  if (masses.length !== 2 || calc < 0) return '';
  // (the first mass after "calcd" is the calculated one, whatever follows it: "calcd 169.1012 (obs. 169.1010)")
  const calculated = masses.find((m) => m.index > calc);
  const own = word && masses.find((m) => m !== calculated && m.index < word.index && /^\s?\(?$/.test(text.slice(m.index + m[0].length, word.index)));
  if (word) return own ? own[0] : '';
  // (only where "calcd" starts a part of its own: in "169.1012 calcd for C13H13, 169.1010" it is the word of the mass before it)
  if (!(masses[0].index < calc && calc < masses[1].index && /[(,;]\s?$/.test(text.slice(0, calc)))) return '';
  // (and the second mass is in its brackets: "123.0804 (calcd for C8H10O), 123.0802" has the calculated one first)
  let depth = 0;
  if (/\(\s?$/.test(text.slice(0, calc))) for (const ch of text.slice(calc, masses[1].index)) if (ch === '(') depth++; else if (ch === ')' && --depth < 0) return '';
  return masses[0][0];
}

/** The HRMS values whose adduct no line prints: a radical's dot on the ion's formula gave it. */
const adductByDot = new WeakSet<object>();
/** [{ionization, adduct, found}, the calculated m/z as printed, the ion's formula as printed, a charge of two or more as "²+" at its end] from an HRMS sentence. */
export function parseHrms(textIn: string): [Values, string, string] {
  // (runs of spaces read as one: the patterns below would try every split of a run, taking seconds at thousands of spaces)
  // (a dimer in braces alone, {Rh(COD)Cl}₂⁺, as one in brackets too: its lowered 2 is how many, not the charge)
  // (a mass number typed below the line in an adduct is raised first, [M+₇Li]+: it is not how many)
  const read = noLongDigits(oneSpace(subToDigits(countedOut(textIn).replace(/[[(]\s?\d?\s?M(?![a-z])[^\])]{0,40}[\])](?:\s?[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,2}\s?[•·]?[+⁺\-−–⁻])?/g, (w) => raisedMassNumbers(w)).replace(/\bM\s?[+\-−–]\s?[₀-₉]{1,3}[A-Z][a-z]?(?:H[4₄])?(?![A-Za-z0-9₀-₉])/g, (w) => raisedMassNumbers(w)).replace(/(^|[^[{])\{([^{}]{1,120})\}([₂-₉])(?=\s?(?:[•·⁰¹²³⁴⁵⁶⁷⁸⁹+\-−–⁺⁻]|\d[+\-−–⁺⁻](?![A-Za-z0-9])))/g, '$1[{$2}$3]'))));
  // (no adduct stays none: adductIn('') would name one)
  const adduct = search(ADDUCT, read)?.[0];
  const calc = read.search(/\bcalc/i), from = calc < 0 ? read.length : calc, text = read.slice(0, from) + ionCharges(read.slice(from), adduct ? adductIn(adduct) : '');
  const value: Values = {};
  const head = search(KEY.get('hrms')!, text);
  const rest = head ? text.slice(head.end) : text;
  // (a dash before a voltage is no charge: "HRMS-EI-70 eV")
  // ("HRMS-ESI (m/z)", "HRMS (m/z)", "HRMS (ESI, m/z)": the method after the hyphen, and m/z says none)
  const after = match(rx('(?:\\s*[-–]\\s*|\\s+)(?P<method>(?:GC-EI(?:-?MS)?|EIMS|ESI-?MS|NICI|[Ee]lectron[ -](?:impact|ioni[sz]ation)|EI(?:[-/\\s](?:Q-?TOF|TOF|FT|MS|(?:magnetic[\\s-])?sector)\\b){1,3}|ESI|EI|APCI|CI|FAB|MALDI|DART|APPI)(?:[-/](?:Q-?TOF|TOF|FT|Orbitrap))?(?:[+⁺⁻]|[−-](?!\\s?\\d{1,3}\\s?eV))?)(?![A-Za-z])'), rest);
  // ("HRMS EI negative m/z", "HREIMS, neg., m/z": the ion's sign in words, outside brackets)
  const word = match(rx('[\\s,]{1,3}(?P<w>neg(?:ative\\b|\\.|\\b))(?:[\\s-](?:ion|mode|ionization)\\b){0,2}', 'i'), after ? rest.slice(after.end) : rest);
  // (nor do the adduct and a mass written there, "(m/z, [M+H]+)"; after "(m/z)" alone, the next brackets can: "(m/z) (ESI)")
  let brackets = '';
  let left = rest.slice((after?.end ?? 0) + (word?.end ?? 0));
  for (let k = 0; !brackets && k < 3; k++) {
    const m = match(rx('\\s*\\((?P<ion>[^()]{1,60}(?:\\([^()]{1,20}\\)[^()]{0,40})?)\\)'), left);
    if (!m) break;
    brackets = strip(sub(rx('\\bm\\s?/\\s?z\\b\\s?[:=]?|\\[\\d?M[^\\]]*\\]\\d?[+⁺\\-−⁻]?|\\b\\d+\\.\\d{3,}', 'i'), '', m.group('ion')!), ' ,;=:');
    left = left.slice(m.end);
  }
  if (after) {
    // (a hyphen before the analyzer or "positive" is no charge of an EI ion: "HRMS EI- TOF")
    const method = after.group('method')!.replace(/^EI-$/, (m) => (/^\s?(?:pos|q-?tof|tof|ft|orbitrap|magnetic|sector)/i.test(rest.slice(after.end)) ? 'EI' : m));
    // (a sign alone is the method's: "HRMS-EI (−)")
    value.ionization = /^[+⁺\-−–⁻]$/.test(brackets) && !/[+⁺⁻−-]$/.test(method) ? `${method} (${brackets})` : !brackets || brackets === method.replace(/[+⁺⁻−-]$/, '') ? method : brackets.includes(method) ? brackets : `${method}, ${brackets}`;
  } else if (brackets) {
    value.ionization = brackets;
    // (a head that says EI, with only the voltage or the like in brackets, "HREIMS (70 eV)": EI kept with it)
    const named = !head ? '' : eiIonization(head[0]) ? 'EI' : /ESI/.test(head[0]) ? 'ESI' : '';
    if (named === 'EI' && !eiIonization(value.ionization)) value.ionization = /^[+⁺\-−–⁻]$/.test(brackets) ? `EI (${brackets})` : `EI, ${value.ionization}`;
    else if (named === 'ESI' && /^[+⁺\-−–⁻]$/.test(brackets)) value.ionization = `ESI (${brackets})`;
  } else if (head) {
    const inline = search(rx('(ESI|EI|APCI|CI|FAB|MALDI|DART|APPI)'), head[0]);
    // (a sign right after the name is the ion's: "HREIMS− m/z"; a dash apart from it, a long one, or one that joins a word is the sentence's)
    if (inline) value.ionization = inline.group(1)! + (/^(?:[−⁻](?=\s*(?:$|[,;:([]|m\s?\/|calc|found))|-(?!\s?\d{1,3}\s?eV)(?=\s|$|[,;:(]))/i.test(rest) ? '−' : '');
  }
  if (word && value.ionization && !/neg/i.test(value.ionization)) value.ionization += ', negative';
  // (the ion's sign after all that: "HRMS EI −ve m/z", "HRMS (EI)− m/z", "HRMS EI‑ m/z"; a long dash, or one that stands apart, is the sentence's)
  // (and wherever else it stands before the m/z or the formula, "HRMS (EI) negative", "HRMS EI, 70 eV, − m/z")
  const ei = value.ionization ?? '';
  const upTo = left.slice(0, 80).split(/m\s?\/|\bcalc|\bfound|\[\d?M|\b[A-Z][a-z]?\d/i)[0];
  const said = /\bneg(?:ative)?(?![a-z])/i.test(upTo) || /[,(]\s?[-‐‑−⁻]\s?(?:$|[),;\]])/.test(upTo);
  // (an electrospray's too, "HRMS (ESI) negative")
  // (but only right after it: a "(−)" further on is a name's, "HRMS (ESI) for (−)-12a")
  const esi = /ESI/.test(ei) && !eiIonization(ei) && !negativeEsi(ei) && /^[\s,]{0,3}(?:\(?neg(?:ative)?(?![a-z])(?! and| or|\/)|\([-‐‑−⁻]\)(?=\s?(?:$|[:,;]|m\s?\/|calc|found)))/i.test(left);
  if ((esi || (eiIonization(ei) && said)) && !negativeIonization(ei) && !/[+⁺]|\bpos/i.test(ei)) value.ionization = `${ei}, −`;
  // (a true minus is one also when it stands apart, "HRMS (EI) − m/z"; and any after a slash or in square brackets, "EI/−", "EI [−]")
  else if (eiIonization(ei) && !negativeIonization(ei) && !/[+⁺]|\bpos/i.test(ei) && /^\s?(?:−|\/\s?[-‐‑−–]|\[\s?[-‐‑−–⁻]\s?\])(?=\s?(?:$|[,;:([]|m\s?\/|calc|found|for\b|[A-Z][a-z]?\d))/i.test(left)) value.ionization = `${ei}, −`;
  else if (eiIonization(ei) && !negativeIonization(ei) && /^(?:[\s,(]{0,3}[-‐‑−–]\s?ve(?![a-z])|[-‐‑−⁻](?=\s?(?:$|[,;:([]|m\s?\/|calc|found)))/i.test(left)) value.ionization = `${ei}, −`;
  const a = search(ADDUCT, text);
  // (M• with no charge written is the ion the ionization says: negative EI gives the radical anion)
  if (a) value.adduct = /^(?:M|[[(]\s*M\s*[\])])\s*[•·]$/.test(a[0]) && eiIonization(value.ionization ?? '') ? (negativeIonization(value.ionization ?? '') ? '[M]−•' : '[M]+•') : adductIn(a[0]);
  const found = search(rx('\\b(?:found|obsd\\.?|observed|measured)\\b(?:\\s(?:value|mass))?\\s?[,:]?\\s?(?:\\[\\d?M[^\\]]*\\]\\d?[+⁺\\-−⁻]?\\s?[,:]?\\s?)?(?:m\\s?/\\s?z)?\\s?[:=]?\\s?(?:\\[\\d?M[^\\]]*\\]\\d?[+⁺\\-−⁻]?\\s?[,:=]?\\s?)?(?P<v>\\d+\\.\\d+)(?!,?\\d|\\s?ppm)', 'i'), text);
  const before = foundBefore(text), measured = before === 'none' ? '' : before || found?.group('v');
  if (measured) value.found = measured;
  let calcd = '', formula = '';
  // "calcd for C10H11BrNaO2", "calculated for [C12H12N]+:", "calcd for (C9H12NO)+", and with
  // isotope labels as in "calcd for C[13C]H5O2+" (the labels' brackets kept, the ion's taken off);
  // a dash that stands apart from the formula with a word after it is the sentence's own ("C10H12NO2 − found")
  const c = search(rx(CALCD_FOR + '(?P<f>[\\[(]?(?:\\[\\d+[A-Z][a-z]?\\]|[⁰¹²³⁴⁵⁶⁷⁸⁹]{0,3}[A-Z])(?:\\[\\d+[A-Z][a-z]?\\]|[A-Za-z0-9⁰¹²³⁴⁵⁶⁷⁸⁹])*(?:[\\])](?:[²³⁴⁵⁶⁷⁸⁹](?=[•·]?[+⁺⁻\\-−]))?)?(?:\\s*[•·]?[+⁺⁻]|\\s*[•·][\\-−]|[\\-−]|\\s+[\\-−](?!\\s*[A-Za-z])|\\s*[•·])?[•·]?)?', 'i'), text);
  if (c) {
    // (a charge written as a superscript, C6F6⁻, is read as one written on the line; how many charges, C10H16N2²⁺, is put back at the end)
    let printed = c.group('f') ?? '';
    // (a dash apart from the formula is the sentence's own when the ion is written as a cation)
    if (a && /^[[(]/.test(a[0]) && /\+[•·]?$/.test(value.adduct)) printed = printed.replace(/\s[-−]$/, '').trimEnd();
    let f = trimEndChars(printed.replace(/\s/g, ''), '•·').replace(/[•·]([+\-−⁺⁻])$/, '$1').replace(/⁻$/, '−').replace(/⁺$/, '+');
    const many = /([⁰¹²³⁴⁵⁶⁷⁸⁹]{1,2})[+\-−]$/.exec(f);
    // (a radical's dot by its charge says the ion is M itself, C10H8•+, where no adduct is printed; a dot before
    // another formula is a salt's or a solvate's, C19H42N+·Br−)
    if (!a && /[•·]\s?[⁰¹²³⁴⁵⁶⁷⁸⁹]{0,2}[+⁺\-−⁻]$|[+⁺\-−⁻][•·]$/.test(printed) && !(/[•·]$/.test(printed) && /^\s?\d*[[(]?[A-Z]/.test(text.slice(c.end)))) { value.adduct = `[M]${many ? Number(superToPlain(many[1])) : ''}${/[+⁺]/.test(printed) ? '+' : '−'}•`; adductByDot.add(value); }
    if (many) f = f.slice(0, many.index) + f.slice(-1);
    f = f.replace(/\[(\d+[A-Z][a-z]?)\]/g, '{$1}').replace(/[[\]()]/g, '').replace(/\{(\d+[A-Z][a-z]?)\}/g, '[$1]');
    // (a formula written with bracketed labels and no counts, "[13C]O", is a formula; labels made from
    // superscripts are not enough on their own: "[¹³C]glucose", "³HPLC")
    const bracketed = /\[\d+[A-Z]/.test(f);
    f = labelsFromSuperscripts(f);
    if (fullmatch(rx('(?:(?:\\[\\d+[A-Z][a-z]?\\]|[A-Z][a-z]?)\\d*)+[+\\-−]?'), f) && (/\d/.test(f.replace(/\[\d+/g, '[')) || (bracketed && /[A-Z]/.test(f.replace(/\[\d+[A-Z][a-z]?\]/g, ''))))) formula = many && !/^⁰*¹?$/.test(many[1]) ? `${f.slice(0, -1)}${many[1]}${f.endsWith('+') ? '+' : '−'}` : f;
    const num = search(rx('\\d+\\.\\d{3,}'), text.slice(c.end));
    if (num) calcd = num[0];
    // (the mass after "found" is not the calculated one: "169.1012 calcd for C13H13; found 169.1010")
    const isFounds = !!num && !before && !!found && c.end + num.index === text.indexOf(found.group('v')!, found.index + found[0].length - found.group('v')!.length);
    // (a mass right before its word is that word's: "123.0804 calcd for C7H11N2, 123.0802 found", "123.0802 found, 123.0804 calcd")
    const own = /(\d+\.\d{3,})\s?\(?\s?$/.exec(text.slice(Math.max(0, c.index - 30), c.index))?.[1] ?? '', next = num ? text.slice(c.end + num.end, c.end + num.end + 60) : '';
    if (num && /^\s?\(?(?:found|obs|meas)/i.test(next) && !/^\s?(?:\(?[a-z]+[^\d,;]{0,25}|\([a-z]+[,;:]\s?)\d+\.\d{3,}/i.test(next)) { calcd = own; if (own && /^\s?\(?(?:found|obs[a-z]*|meas[a-z]*)\.?\)?\s?(?:$|[.,;)])/i.test(next)) value.found ??= num[0]; }
    // (with no word at the second mass, "123.0804 calcd for C7H11N2, 123.0802" may be either way round: unread)
    else if (isFounds) calcd = own;
    else if (num && own && /^[^()]{0,60}[,;]\s?$/.test(text.slice(c.end, c.end + num.index)) && !/\(\s?$/.test(text.slice(0, c.index))) calcd = '';
    else if (!num && value.found && own !== value.found && /\b(?:found|obs|meas)/i.test(text.slice(0, c.index))) calcd = own;
  }
  // ("found/calcd 169.1010/169.1012", "found and calcd for …": neither mass is at its own word)
  if (/\b(?:found|obsd?|observed|measured)\.?\s?(?:[/,&]|and\s)\s?calc[a-z]*\.?[^.;]{0,60}?\d+\.\d{3,}\s?(?:[/,;]|and)\s?\d+\.\d{3,}/i.test(text) && !/\d+\.\d{3,}[^\d]{0,12}\b(?:found|obs|meas)/i.test(text)) { delete value.found; calcd = ''; }
  return [value, calcd, formula];
}

const positive = (c: chem.Counts): chem.Counts => new Map([...c].filter(([, n]) => n > 0));

/**
 * The neutral M formula from the ion formula printed with "calcd for": the adduct taken off. "" when
 * it can't be told. `o.labeled`: the line or the compound's name says the compound is labeled or
 * enriched (see naturalPeak); `o.natural`: the isotope labels read as a natural peak's that are worth
 * saying (not the most common isotope's) are added to it; `o.kept`: ¹⁰B and ⁶Li labels kept although
 * the line could be the natural compound's peak.
 */
export function mFormula(ionFormula: string, adduct: string, calcd: string, o: { labeled?: (isotope: string) => boolean; natural?: string[]; kept?: string[] } = {}): string {
  if (!ionFormula || !adduct) return '';
  let counts: chem.Counts, add: chem.Adduct;
  try {
    // (with its isotope labels, as in C[13C]H5O2: a labeled ion gives a labeled M)
    counts = chem.labeledFormula(rstrip(rstrip(ionFormula, '+-−'), SUP_DIGITS));
    add = chem.parseAdduct(adduct);
  } catch { return ''; }
  const t = calcd ? Number(calcd) : NaN;
  const target = calcd && Number.isFinite(t) && /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(calcd) ? t : null;
  const candidates: chem.Counts[] = [];
  const stripped = new Map(counts);
  let ok = true;
  // (the adduct's atom as the ion writes it: D is [2H] and T is [3H] ([M+D]+ of C2H6[2H]O), and an
  // element of one isotope may carry its mass number ([M+Na]+ of C6H6O[23Na]))
  const asWritten = (el: string): string => {
    if (stripped.has(el)) return el;
    const other = ({ D: '2H', '2H': 'D', T: '3H', '3H': 'T' } as Record<string, string>)[el];
    if (other && stripped.has(other)) return other;
    // (the adduct's atom labeled, [M+⁷Li]+, and the ion's formula not: the m/z tells if it is so)
    const plain = el.replace(/^\d+/, '');
    if (plain !== el && stripped.has(plain)) return plain;
    try { const top = `${chem.naturalIsotopes(el)[0][0]}${el}`; if (stripped.has(top)) return top; } catch { /* no such element */ }
    return el;
  };
  for (const [adds, n] of add.delta) {
    const el = asWritten(adds);
    stripped.set(el, (stripped.get(el) ?? 0) - n);
    if (stripped.get(el)! < 0) ok = false;
  }
  // [2M+Na]⁺: what is left is two M, so each count is halved (a count that doesn't divide means
  // the printed formula isn't this ion's)
  if (ok && add.multimer > 1) {
    for (const [el, n] of stripped) {
      if (n % add.multimer) { ok = false; break; }
      stripped.set(el, n / add.multimer);
    }
  }
  if (ok) candidates.push(positive(stripped));
  candidates.push(positive(counts));     // the printed formula is M's already
  for (const cand of candidates) {
    let mz: number, mzs: number[];
    try {
      const info = chem.infoFromCounts(cand);
      mz = chem.ionMz(info, adduct).mz;
      // (the printed value may be for an isotope peak, e.g. the ⁸¹Br one)
      mzs = [mz, ...chem.isotopePattern(info, adduct, 20.0).map((pk) => pk.mz)];
    } catch { continue; }
    if (target === null || mzs.some((x) => Math.abs(x - target) < 0.003)) {
      // (a label naming a natural peak only when the printed m/z is the labeled ion's own)
      const plain = target !== null && Math.abs(mz - target) < 0.003 ? naturalPeak(cand, o.labeled ?? (() => false)) : null;
      if (plain) { o.natural?.push(...plain.isotopes); o.kept?.push(...plain.kept); }
      return chem.hillFormula(plain?.counts ?? cand);
    }
  }
  return '';
}

/**
 * M without the isotope labels that only pick out a peak of the natural compound: "calcd for
 * C2H5[81Br]" is the m/z of bromoethane's ⁸¹Br peak, which writers (and Chemweave's own SI) give
 * with the isotope named. A label is read so when its isotope is 5% or more of the element in
 * nature (⁸¹Br, ³⁷Cl, ⁶⁵Cu, ¹¹B), so that the natural compound has that peak, and nothing says the
 * compound is labeled (`labeled`, by the isotope as "81Br"). ¹⁰B and ⁶Li, also enriched on purpose
 * (boronophenylalanine-¹⁰B), stay labels (`kept`, to be said), as do ¹³C, ²H, ¹⁵N and ¹⁸O.
 * `isotopes`: those read so that are worth saying (a label on the most common isotope, [79Br] or
 * [1H], only writes out what the formula means anyway). null when there is nothing to tell.
 */
function naturalPeak(cand: chem.Counts, labeled: (isotope: string) => boolean): { counts: chem.Counts; isotopes: string[]; kept: string[] } | null {
  const counts: chem.Counts = new Map();
  const isotopes: string[] = [], kept: string[] = [];
  let changed = false;
  for (const [k, n] of cand) {
    const [sym, mass] = chem.splitKey(k);
    let common = false, top = false;
    if (mass && !labeled(k)) {
      try {
        const nat = chem.naturalIsotopes(sym);
        common = nat.some(([a, , fraction]) => a === mass && fraction >= 0.05);
        top = nat[0][0] === mass;
      } catch { /* not in nature */ }
      if (common && (k === '10B' || k === '6Li')) { common = false; kept.push(k); }
    }
    if (common) { changed = true; if (!top) isotopes.push(k); }
    const key = common ? sym : k;
    counts.set(key, (counts.get(key) ?? 0) + n);
  }
  return changed || kept.length ? { counts, isotopes, kept } : null;
}

/**
 * Whether the compound's name or its HRMS line (leaving out the printed formula) says it is labeled
 * with this isotope (⁸¹Br, [81Br] or (81Br) as written; 81Br or Br-81 when 81 is a mass number Br
 * has, so a locant such as 4-Br is not one), or labeled or enriched at all.
 */
function saysLabeled(name: string, line: string): (isotope: string) => boolean {
  const text = `${name} ${line.replace(CALCD_PRINTED, '')}`;
  if (/\b(?:labell?ed|enriched)\b/i.test(text)) return () => true;
  const named = new Set<string>();
  const isotope = (mass: string, sym: string): boolean => { try { chem.labeledFormula(`[${mass}${sym}]`); return true; } catch { return false; } };
  // (superscript or in brackets: a mass number as written)
  for (const m of text.matchAll(/([⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3})([A-Z][a-z]?)(?![a-z])/g)) named.add(superToPlain(m[1]) + m[2]);
  for (const m of text.matchAll(/[[(](\d{1,3})([A-Z][a-z]?)[\])]/g)) named.add(m[1] + m[2]);
  // (plain 81Br or Br-81, when that is an isotope; the character before each is checked by hand:
  // no lookbehind, for older WebKit)
  const before = (m: RegExpMatchArray) => text[(m.index ?? 0) - 1] ?? '';
  for (const m of text.matchAll(/(\d{1,3})([A-Z][a-z]?)(?![a-z])/g)) if (!/[\d.]/.test(before(m)) && isotope(m[1], m[2])) named.add(m[1] + m[2]);
  for (const m of text.matchAll(/([A-Z][a-z]?)-(\d{1,3})(?!\d)/g)) if (!/[A-Za-z]/.test(before(m)) && isotope(m[2], m[1])) named.add(m[2] + m[1]);
  return (isotope) => named.has(isotope);
}

/** An IR line with its wavenumber sign and unit written plainly: "ν̃" and "ṽ" as ν, and no "cm−1" in the brackets or after a slash, "IR (KBr, cm−1)", "νmax/cm−1", "νmax (film)/cm−1". */
const plainWavenumbers = (text: string): string => text.replace(/[ν𝜈v]\u0303|ṽ/gu, 'ν')
  .replace(/^([^()]{0,30}(?:\([^()]{1,40}\)[^()]{0,20})?)\(\s?cm\s?[-−–⁻]\s?[¹1]\s?\)/, '$1').replace(/^([^()]{0,30}\([^()]{1,24}?)(?:[,;/]\s?)?(?:ν(?:max)?\s?[/,]?\s?)?cm\s?[-−–⁻]\s?[¹1]\s?\)/, '$1)')
  .replace(/^([^()]{0,10}\([^()]{1,40}\)),\s?(?=ν)/, '$1 ').replace(/^([^/]{0,60}?)\s?\/\s?\(?cm\s?[-−–⁻]\s?[¹1]\)?/, '$1');

export function parseIr(textIn: string): Values {
  // (runs of spaces read as one: the patterns below would try every split of a run, taking seconds at thousands of spaces)
  const text = plainWavenumbers(oneSpace(textIn));
  const head = search(KEY.get('ir')!, text);
  let rest = head ? text.slice(head.end) : text;
  const value: Values = {};
  const [inside, end] = paren(lstrip(rest), 0);
  if (inside && inside.length < 25 && !/\d{3}/.test(inside)) {
    value.method = strip(inside);
    rest = lstrip(rest).slice(end);
  }
  rest = sub(rx('^\\s*[:=]?\\s*(?:ν|v|nu)?\\s*(?:_?\\{?max\\}?)?\\s*[:=]?\\s*'), '', rest);
  rest = sub(rx('\\s*\\(?\\s*cm\\s*[-−–⁻]?\\s*[¹1]\\s*\\)?\\s*[.;,]?\\s*$'), '', rest);
  rest = strip(sub(rx('\\s*cm\\s*[-−–⁻]\\s*[¹1]'), '', rest), ' .;:');
  if (/\d{3}/.test(rest)) value.bands = rest;
  return value;
}

const STAINS = rx('^(?:UV.*|KMnO.*|(?:CAM|PMA|p-?anisaldehyde|anisaldehyde|vanillin|ninhydrin|I[2₂]|iodine)(?: (?:spray|dip|chamber|vapou?rs?|reagent|solution))?|phosphomolybdic.*|ceric.*|Dragendorff.*|.*\\bstain)$', 'i');
/** UV as a way to see a spot, after the brackets of an Rf value or with none: not a UV–vis spectrum ("UV (MeOH) λmax 254 nm") or a word. */
const UV_LIGHT = rx('^UV(?:[ -]?(?:light|lamp|active))?[ –—-]{0,3}(?:at )?(?:\\(?\\d{3}(?:(?:/| and )\\d{3})?(?: ?nm)?\\)?)?$', 'i');
/** What a list of stains can begin with ("visualized with UV"). */
const SEEN_WITH = rx('^(?:and )?(?:then )?(?:(?:visuali[sz](?:ed|ation)|stained|stain(?=:)|detected|detection)\\s*:?\\s*(?:(?:with|by|under|using|in)\\s+)?(?:an? |the )?)?', 'i');
/** What joins two stains named together ("UV and KMnO4", "UV + CAM", "UV/KMnO4"; not the wavelengths of "254/366 nm"). */
const TWO_STAINS = rx(' (?:and|then|&|\\+) | ?/ ?(?=[A-Za-z])');

export const parseRf = (text: string): Values => readRf(text).value;

/** An Rf value with its eluent and stains, and what stands after them, which no box holds. */
function readRf(textIn: string): { value: Values; left: string } {
  // (runs of spaces read as one, as in parseEe: the patterns below would try every split of a run)
  const text = oneSpace(textIn);
  const m = search(rx('R\\s?f\\s*(?:value)?\\s*[=:]?\\s*(?P<v>\\d?\\.\\d+|\\d(?:\\.\\d+)?)'), text);
  if (!m) return { value: {}, left: '' };
  const value: Values = { value: m.group('v') };
  const after = lstrip(text.slice(m.end));
  const [inside, end] = paren(after, 0);
  const vis: string[] = [];
  // (a stain without the words it is given with, or null; `loose`: outside brackets, where anything can follow)
  const stainOf = (part: string, loose = false): string | null => {
    const bare = sub(SEEN_WITH, '', strip(part)), one = (s: string) => !!match(STAINS, s) && (!loose || !/^UV/i.test(s) || !!match(UV_LIGHT, s));
    return one(bare) || split(TWO_STAINS, bare).every(one) ? bare : null;
  };
  if (inside) {
    const eluent: string[] = [];
    for (const part of split(rx('[,;]\\s*'), inside)) { const stain = stainOf(part); if (stain === null) eluent.push(strip(part)); else vis.push(stain); }
    if (eluent.length) value.eluent = eluent.join(', ');
  }
  // the stains may follow the parentheses: "(100% Et2O), UV – 254 nm, KMnO4 stain"
  // (or the value itself: "Rf = 0.35; UV"), up to the end of the sentence or the first thing that is no stain
  const rest = strip(inside ? after.slice(end) : after, ' ,;.'), tail = split(rx('\\. '), rest)[0];
  let read = 0;
  for (const part of tail ? split(rx('[,;]\\s*'), tail) : []) {
    const stain = stainOf(strip(part, ' .'), true);
    if (stain === null) break;
    vis.push(stain);
    read = rest.indexOf(part, read) + part.length;
  }
  if (vis.length) value.visualization = [...new Set(vis)].join(', ');
  return { value, left: strip(rest.slice(read), ' ,;.') };
}

const STEPS = rx('^\\s*(?:over|in|for)\\s+(?:\\w+|\\d+)\\s+steps?\\b', 'i');
const QUALIFIED = rx('\\b(?:ee|er|dr|d\\.\\s?r\\.)\\b|\\d+\\s*:\\s*\\d+', 'i');

/** What qualifies a yield (the Yield field's note): [note, start, end] in `text`; ["", 0, 0] if none. */
function yieldNote(text: string, percent: { index: number; end: number }): [string, number, number] {
  const open = text.slice(0, percent.index).lastIndexOf('(');
  const close = text.indexOf(')', percent.end);
  if (open >= 0 && close >= 0 && !text.slice(open, percent.index).includes(')')) {
    const inside = text.slice(percent.end, close);
    const note = strip(sub(rx('^\\s*(?:yield\\b)?[\\s,;]*', 'i'), '', inside), ' ,;');
    if (note && !search(QUALIFIED, note)) return [note, percent.end, close];
    const m = match(STEPS, text.slice(close + 1));
    if (m) return [strip(m[0]), close + 1, close + 1 + m.end];
  }
  const m = match(STEPS, text.slice(percent.end));
  if (m) return [strip(m[0]), percent.end, percent.end + m.end];
  return ['', 0, 0];
}

/** From "Isolated Yield: 1.25 g (64%) as a pale-yellow crystalline solid.": the Yield field's value, the physical state, and whether there is more. */
export function parseYield(textIn: string): [Values, string, boolean] {
  const text = noLongDigits(textIn);
  const body = sub(rx('^\\s*(?:[Ii]solated\\s+)?[Yy]ield\\s*:\\s*'), '', text);
  const value: Values = {};
  let rest = body;
  const m = search(MASS, body);
  if (m) {
    value.mass = m.group('v'); value.mass_unit = unitOf(m.group('u')!);
    rest = rest.replace(m[0], ' ');
  }
  const p = search(PERCENT, rest);
  if (p) {
    value.percent = strip(p.group('sign') ?? '') + p.group('v');
    const [note, start, end] = yieldNote(rest, p);
    if (note) {
      value.note = note;
      rest = rest.slice(0, start) + ' ' + rest.slice(end);
    }
    rest = rest.replace(p[0], ' ');
  } else if (search(rx('\\bquant(?:\\.|itative)', 'i'), rest)) value.percent = 'quant.';
  let state = '';
  const s = search(STATE_IN_TEXT, rest);
  if (s) {
    state = s.group('state')!;
    rest = rest.slice(0, s.index) + ' ' + rest.slice(s.index + 'as'.length + 1).replace(state, ' ');
  }
  rest = sub(rx('\\b(?:an?|as|yield)\\b'), ' ', rest);
  return [value, state, /[A-Za-z]{3}/.test(rest)];
}

export const parseMp = (text: string): Values => readMp(text).value;

/** A temperature with its unit right after a remark on the one before it, ", 210–212 °C" or "; melts at 210 °C"; not a heating rate, ", 10 °C min⁻¹", or a literature value, ", 112 °C (lit.)". */
const MELTS_NEXT = /^[\s,;]{0,4}(?:(?:and|then) )?(?:(?:melts(?: at)?|m\.?\s?p\.?:?) )?[<>~]?[-−–]?\d{1,4}(?:\.\d{1,2})?(?:\s?[-–—]\s?\d{1,4}(?:\.\d{1,2})?)?\s?°\s?C?(?!\s?[CFK]?\s?(?:\/|[·⋅*]\s?min|per\s|min|\(lit[.a-z]{0,8}\s?(?:\[\d{1,3}\]\s?)?\)|\(ref(?![a-z]{3})[^()°]{0,20}\)))/i;

/** The same in kelvins, ", 450 K"; not a rate, "10 K·min⁻¹", nor what something else was measured at, ", 298 K 1H NMR". */
const MELTS_NEXT_K = /^[\s,;]{0,4}(?:(?:and|then) )?(?:(?:melts(?: at)?|m\.?\s?p\.?:?) )?[<>~]?[2-9]\d\d(?:\.\d{1,2})?(?:\s?[-–—]\s?\d{3}(?:\.\d{1,2})?)?\s?K(?=\s?(?:$|[,;]|\.(?:\s|$)|\((?!lit|ref)))/;

/** A bracket on how a temperature was measured, "(DSC)" or "(DSC, 10 °C/min)". */
const MEASURED_BY = /^\s?\(\s?(?:DSC|DTA|TGA?|(?:open |sealed )?capillary|hot[- ]stage|Kofler)\b[^();]{0,40}\)/i;
/** What says of a temperature that it is not the compound's own melting point. */
const NOT_ITS_MELTING = /\b(?:b\.?\s?p|boil\w*|lit|literature|ref|reported|rate|DSC|density)\b/i;
/** The °F or K after a temperature read as a number, "248 °F", "393 K": the letter, or ''. */
const otherUnit = (read: string, after: string): string => (/C\s*$/.test(read) ? '' : (/°/.test(read) ? /^\s?([FK])(?![A-Za-z\d])/ : /^\s?(K)(?![A-Za-z\d])/).exec(after)?.[1] ?? '');
/** Whether the text goes on with the same temperature, or a range that starts there, in another unit: "120 °C (loses H2O), 248 °F", "(loses H2O) (DSC), 248–252 °F". */
const sameAgain = (v: string, unit: string, next: string): boolean => {
  const m = /^[\s,;]{0,4}([-−–]?\d{1,4}(?:\.\d{1,2})?)(?:\s?[-–—]\s?\d{1,4}(?:\.\d{1,2})?)?\s?°?\s?([CFK])(?![A-Za-z\d])/.exec(next.replace(MEASURED_BY, ''));
  return !!m && m[2] !== (unit || 'C') && Math.abs(toCelsius(m[1].replace('–', '-'), m[2]) - toCelsius(v, unit || 'C')) <= 1.5;
};
/** The last clause of a text: what follows its last comma or semicolon outside brackets, or its last open bracket. */
const clauseEnd = (text: string): string => text.replace(/\([^()]*\)/g, ' ').split(/[,;(]/).pop()!;
/** A remark in brackets up to the temperature it says the compound melts at, "(loses water, melts at >300 °C)": up to the limit or the number. */
const MELTS_IN_BRACKET = /^\s?(?:\([^()]{1,20}°\s?[CFK]\)\s?)?\((?![^()]{0,60}\b(?:lit|literature|reported|refs?|not?|never|without|before)\b)[^()\d]{0,40}(?:(?:\d(?:[./]\d)?)?\s?H[2₂]O[^()\d]{0,30})?\b(?:(?:re)?melts|(?:re)?melting|m\.?\s?p\.?)[^()\d<>≤≥]{0,30}(?=[<>≤≥]?=?\s?\d{2,4}(?:\.\d)?\d{0,2}(?:\s?[-–]\s?\d{2,4}(?:\.\d{1,2})?)?\s?°?\s?C)/i;
/** A melting point, and what stands after it that isn't its solvent ("(lit. 99–101 °C)", ", lit. 99 °C"), which no box holds. */
function readMp(textIn: string): { value: Values; left: string } {
  // (a hyphen or en dash touching the label, "mp-85 °C" or "mp–120–122 °C", is a separator, never a sign;
  // a true minus sign, "mp−20 °C", is one)
  // (only the dash right after the label, before the first number; a range whose other end has a sign,
  // "mp-20 to -15 °C", is below zero at both ends, and its first dash is a sign too)
  const at = textIn.search(/\d/);
  const label = /(?:^|[^A-Za-z])(?:m\.?\s?p\.?|melting\s+point)$/i.test(textIn.slice(0, Math.max(0, at - 1)).trim());
  const signedRange = /^\d+(?:\.\d+)?\s*(?:[-–—]|to)\s*[-−–]\d/.test(textIn.slice(at));
  // (after a space, "mp –120–122 °C", only before a range: "mp –20 °C" alone is below zero)
  const spaced = /\s/.test(textIn[at - 2] ?? '');
  const range = /^\d+(?:\.\d+)?\s*(?:[-–—]|to)\s*\d/.test(textIn.slice(at));
  const text = at > 1 && '-–'.includes(textIn[at - 1]) && label && !signedRange && (!spaced || range) ? `${textIn.slice(0, at - 1)} ${textIn.slice(at)}` : textIn;
  // (a melting point below zero keeps its sign, "-20 °C" or "−20 to −15 °C": written with a true minus sign;
  // the match starts at the first number or the sign before it, so a range's own dash is never taken for one)
  // (">250 °C" is a limit, not a melting point: its sign stays with it)
  // (a temperature its water is lost at, a glass transition or one it does not melt or decompose at is no melting point, "mp: loses
  // 2H2O at 120 °C, melts at 210 °C", nor is the 2 of "2H2O": what was read past stays with the text no box holds)
  const start = /^\s?(?:m\.?\s?p\.?|melting\s+point)?[\s:=.,]*/i.exec(text)![0].length;
  const pattern = rx('(?:(?P<limit>[<>]=|[<>≤≥])\\s?)?(?P<s1>[-−–])?(?P<lo>\\d+(?:\\.\\d+)?)(?:\\s*(?:[-–—]|to)\\s*(?P<s2>[-−–](?=\\d))?(?P<hi>\\d+(?:\\.\\d+)?))?\\s*°?\\s*C?');
  let inBracket = false, m = search(pattern, text), from = start, seen = start, denied = false, lost = false, last: { v: string; unit: string; end: number } | null = null;
  for (let k = 0; m && k < 40; k++) { // bounded: 40 numbers
    const before = text.slice(Math.max(from, m.index - 200), m.index), scale = otherUnit(m[0], text.slice(m.end, m.end + 4)), behind = text.slice(m.end, m.end + 80), after = scale ? behind.replace(/^\s?[FK]/, '') : behind, unit = m[0].includes('°') || (scale !== '' && MELTS_NEXT_K.test(text.slice(m.index)) && !/\b(?:at|to|under|below|above)\s?$/i.test(before));
    // (the numbers of "2H2O", "2 molecules of water" and "1/2 H2O")
    const water = !unit && ((/los|water|dehydr/i.test(before) && /^\s?(?:\/\s?\d\s?)?(?:H[2₂]O|mol(?:es?|ecules?)?\b|equiv|water)/i.test(after)) || /^\s?(?:\/\s?\d\s?)?(?:(?:mol(?:es?|ecules?)?|equiv(?:alents?|\.)?) (?:of )?)?(?:H[2₂]O|water) (?:(?:is|was|are|were) )?(?:lost|loss)/i.test(after) || (/H$/.test(before) && after.startsWith('O')));
    denied = !water && ((/[a-z]{4}/i.test(before) && deniedAt(before)) || (denied && WITH_DENIED.test(before)));
    lost = !water && (/[(,;]\s?[-−–]\s?\d{0,2}(?:\.5)?\s?H[2₂]O (?:at|above|by|from) (?:(?:ca\.?|about|approx\.?|~) ?)?$/.test(before) || (/[a-z]{2}/i.test(before) && meltsNot(before, '')) || (lost && WITH_DENIED.test(before)) || (!!last && sameAgain(last.v, last.unit, text.slice(last.end)) && !/[a-z]{3}/i.test(text.slice(last.end, m.index))));
    // (nor a heating rate, "10 K/min, 180 °C", "10 °C/min; 180 °C")
    const rate = m.end > start && HEATING_RATE.exec(after);
    if (rate && (scale === 'K' || /°\s?C?$/.test(m[0].trimEnd()))) {
      from = m.end + text.slice(m.end).indexOf(rate[0].trim()) + rate[0].trim().length;
      // (with the end of its bracket, "(DSC, 10 °C/min), melts at 210 °C")
      if (text[from] === ')') from++;
      seen = from;
      last = null;
      m = search(pattern, text, from);
      continue;
    }
    // (the bracket after it says where it melts instead, "120 °C (loses water, melts at >300 °C)")
    const elsewhere = !water && !denied && !lost && meltsNot('', after) ? MELTS_IN_BRACKET.exec(after) : null;
    if (elsewhere) {
      from = m.end + elsewhere[0].length;
      inBracket = true;
      seen = from;
      last = null;
      m = search(pattern, text, from);
      continue;
    }
    // (said after a temperature, only where the melting point comes right after it, "105 °C (Tg), 210 °C", or it is the glass transition's
    // name alone: "mp 150 °C (−H2O)" and "150 °C (loses H2O), lit. 148 °C" stay melting points)
    const remark = /^\s?(?:\([^()]{1,20}°\s?[CFK]\)\s?)?\([^()]{0,60}\)/.exec(after)?.[0] ?? '', passedTo = m.end + (scale ? text.slice(m.end).indexOf(scale) + 1 : 0) + remark.length;
    const passes = !!remark && meltsNot('', after) && (/^\s?(?:\([^()]*\)\s?)?\(\s?(?:Tg|glass transition)\s?\)$/.test(remark) || ([MELTS_NEXT, MELTS_NEXT_K].some((r) => r.test(text.slice(passedTo).replace(MEASURED_BY, ''))) && !sameAgain((m.group('s1') ? '-' : '') + m.group('lo')!, scale, text.slice(passedTo))));
    // (once past one, only a temperature with its unit or said to be the melting point, not a heating rate, a boiling point or a literature value)
    // (what a bracket after the temperature before says, "(DSC)" or "(ref. 5)", is of that one)
    // (said in its own clause where that one says it melts: "loses 2H2O at 120 °C (DSC, 10 °C/min), melts at 210 °C")
    const melting = /melt|\bm\.?\s?p\b/i.test(clauseEnd(before));
    const other = from > start && ((!unit && !melting) || /^\s?(?:(?:\/|[·⋅*]|per)\s?min|min|\(lit[.a-z]{0,8}\s?(?:\[\d{1,3}\]\s?)?\)|\(ref(?![a-z]{3})[^()°]{0,20}\))/i.test(after) || NOT_ITS_MELTING.test(melting ? clauseEnd(before) : before.replace(/\([^()]*\)/g, ' ')));
    if (!water && !denied && !lost && !passes && !other) break;
    // (with the rest of its bracket, "(248 °F)", and of a heating rate)
    // (not past the temperature the water of "(loses 2H2O at 120 °C)" is lost at)
    const next = m.end + (water && (/los[ets]|dehydr|[(,;]\s?[-−–]\s?\d{0,2}(?:\.5)?\s?H?$/i.test(before) || /^[^(),;]{0,30}\blos[ts]/i.test(after)) ? 0 : passes ? passedTo - m.end : /^(?:\s?(?:(?:\/|per)\s?min|[·⋅*]?\s?min\s?(?:[-−⁻][1¹])?))?(?:[^(),;]{0,40}\))?/.exec(after)![0].length + passedTo - m.end - remark.length), more = water ? '' : /^\s?\([^()°]{0,40}\)/.exec(text.slice(next))?.[0] ?? '';
    // (the same temperature given again in another unit, "loses water at 120 °C, 393 K", is that one)
    last = !water && (denied || lost) ? { v: (m.group('s1') ? '-' : '') + m.group('lo')!, unit: scale, end: m.end + (scale ? text.slice(m.end).indexOf(scale) + 1 : 0) } : null;
    // (with a bracket on it, "(DSC)" or "(ref. 5)")
    if (!water) { seen = next + more.length; if (!other) from = next; }
    m = search(pattern, text, next);
  }
  if (!m) return { value: {}, left: '' };
  const passed = from > start ? strip(text.slice(start, seen), ' ,;') : '';
  const minus = (sign: string | null | undefined) => (sign ? '−' : '');
  // (the box is in °C)
  const scale = otherUnit(m[0], text.slice(m.end)), inC = (sign: string | null | undefined, n: string): string => (scale ? String(toCelsius(minus(sign) + n, scale)).replace('-', '−') : minus(sign) + n);
  const value: Values = { value: (m.group('limit') ?? '').replace('>=', '≥').replace('<=', '≤') + inC(m.group('s1'), m.group('lo')!) + (m.group('hi') ? '–' + inC(m.group('s2'), m.group('hi')!) : '') };
  // (the first brackets that hold no other temperature are the solvent: "(CH2Cl2/hexane)")
  const left: string[] = passed ? [passed] : [];
  // (past the end of the bracket it was read in, with what else that says)
  const closes = inBracket ? /^[^()]{0,120}\)/.exec(text.slice(m.end))?.[0] : undefined;
  if (closes && strip(closes.slice(0, -1), ' ,;')) left.push(strip(closes.slice(0, -1), ' ,;'));
  const rest = text.slice(m.end + (closes?.length ?? 0));
  // (its unit in another writing, "120 oC", "120 ºC" or "120 deg C", says no more)
  let tail = lstrip(scale && !closes ? rest.replace(/^\s?[FK]/, '') : rest.replace(/^\s?(?:[°º˚◦∘]\s?C?|℃|[o0]\s?C|deg(?:rees?)?\.?(?:\s?C)?)(?![A-Za-z])/, ''), ' .,;');
  while (/^[([]/.test(tail)) {
    const square = tail[0] === '[' ? /^\[([^\]]*)\]?/.exec(tail)! : null;
    const [inside, end] = square ? [square[1], square[0].length] : paren(tail, 0);
    // (nor how it was measured)
    // (nor what happens at it, "(loses H2O)")
    if (!value.solvent && !meltsNot('', `(${inside})`) && !losesWaterMelting(`(${inside})`) && !MEASURED_BY.test(`(${inside})`) && !/\blit\b|°|\d\s?[-–—]\s?\d{2}|^\s?[<>≥≤]?\s?\d+(?:\.\d+)?\s?$/i.test(inside)) { const { solvent, said } = solventOnly(strip(inside)); if (solvent) value.solvent = solvent; if (said) left.push(said); }
    else if (strip(inside)) left.push(strip(tail.slice(0, end)));
    tail = lstrip(tail.slice(end), ' .,;');
  }
  // (whatever else is said after it, "dec." or a sentence: no box holds it)
  // (but for a citation's number, "120 °C.5")
  if (tail && !/^\d{1,3}(?:\s?[-–,]\s?\d{1,3}){0,5}\.?$/.test(tail)) left.push(strip(tail, ' ,;'));
  return { value, left: left.join(passed ? '; ' : ' ') };
}

/** What the brackets after a melting point say of the melting, "melts to a red oil", with the comma or "and" before it. */
const SAYS_MELTS = /(?:^|\s?[,;]\s?|\s)(?:(?:and|then|and then)\s)?(?:softens\s(?:and|then|and then)\s)?(?:melts|melting|melted)(?![A-Za-z])[^,;]{0,200}/i;
/** What stands in those brackets without that: the solvent (none in "melts to a red oil" alone), and what is said. */
function solventOnly(inside: string): { solvent: string; said: string } {
  const m = SAYS_MELTS.exec(inside);
  return m ? { solvent: strip(inside.slice(0, m.index) + inside.slice(m.index + m[0].length), ' ,;'), said: strip(m[0], ' ,;') } : { solvent: inside, said: '' };
}

export const parseRotation = (text: string): Values => readRotation(text).value;

/** The unit of a specific rotation written out, up to its brackets: "deg cm3 g−1 dm−1", "deg·mL/(g·dm)"; signs and digits may be raised. */
const ROTATION_UNIT = /^\s?(?:°|º|deg(?:rees?)?\.?)?[\s·∙⋅•]?(?:cm(?:\^\{|<sup>)?[3³](?:\}|<\/sup>)?|m[lL])(?:\s?\/\s?\(\s?(?:g[\s·∙⋅•]?dm|dm[\s·∙⋅•]?g)\s?\)|(?:[\s·∙⋅•]?(?:g|dm)(?:\^\{|<sup>)?[-−–⁻][1¹](?:\}|<\/sup>)?){2})(?=\s?[([,;.]|\s?$)/;
/** The same with centimeters, "10^{−1} deg cm^{2} g^{−1}" in any order and spelling: the number before it is the usual one. */
const TENTH_UNIT = /^\s?[×x·∙⋅•*]?\s?10(?:\^\{|<sup>)?[-−–⁻][1¹](?:\}|<\/sup>)?[\s·∙⋅•]{0,2}\(?(?:(?:°|º|deg(?:rees?)?|cm(?:\^\{|<sup>)?[2²](?:\}|<\/sup>)?|g(?:\^\{|<sup>)?[-−–⁻][1¹](?:\}|<\/sup>)?|\/\s?g)[\s·∙⋅•.]{0,2}){3}\)?(?=\s?[([,;.]|\s?$)/;
/** A rotation's brackets before its value, "[α]D20 (c 1.0, CHCl3) = +12.5", and a temperature in brackets there, "[α]D (20 °C) = −7.5". */
const BRACKETS_FIRST = /^([^[\]]{0,40}\[\s?[αa]\s?\](?![^()]{0,24}(?:[+\-−–]\s?\d|\s\d+(?:\.\d+)?\s?°?\s?\([^()]{0,84}\)(?!\s?[=:])))[^[\]=:()]{0,24}?)\s?\((c\s?[=:]?\s?\d[^()]{2,80})\)\s?(?=[=:+\-−–])[=:]?\s?([+\-−–]?\s?\d{1,4}(?:[.,]\d{1,3})?)(?![\d.,]*\d)\s?°?(?:[⁰¹²³⁴⁵⁶⁷⁸⁹][⁰¹²³⁴⁵⁶⁷⁸⁹ᵃᵇᶜᵈᵉᶠ,– -]{0,15})?(?=\s?(?:$|[;,.]\s?$))/, WARM_FIRST = /^([^[\]]{0,40}\[\s?[αa]\s?\][^[\]=:()\d]{0,24}?)\s?\(\s?(\d{1,3}(?:\.\d)?)\s?°\s?C\s?\)\s?[=:]?(?=\s?[+\-−–\d])/;

/** What says that a value can be the literature's. */
const PUBLISHED = /(?:^|[^A-Za-z])(?:litt?|literature|reported|published|previously|known|refs?|references?|cf(?!\d)|natural|authentic)(?![A-Za-z])/i;
/** Words that lead in the literature's values, "Literature data (ref 3): …", not its way of making the compound, "by the published procedure: …". */
const PUBLISHED_DATA = /(?:^|[^A-Za-z])(?:litt?|literature|reported|published|previously|known|refs?|references?|natural|authentic)(?![A-Za-z])(?![^.;:]{0,60}(?:procedure|method|protocol|route|conditions))[^.;:]{0,60}:/i;
/**
 * Whether what stands before a rotation says that it can be the literature's: in the same clause, "White solid, reported [α]D …", or as a lead-in with a colon anywhere before it,
 * "Literature data: mp 100 °C; [α]D …". Not in the brackets of another value, "mp 99–101 °C (lit. 100 °C). [α]D …", nor in an earlier sentence, "The data matched those reported."
 */
function isPublished(before: string): boolean {
  // (twice, for brackets in brackets; the last ones stay where they have no number: "(lit.) [α]D …")
  const less = (t: string): string => t.replace(/[([][^()[\]]{0,200}[)\]]/g, (b: string, at: number) => (/\d/.test(b) || t.slice(at + b.length, at + b.length + 200).trim() ? ' ' : b));
  const own = less(less(before)).replace(/(^|[^A-Za-z])(litt?|refs?|cf)\./gi, '$1$2');
  return PUBLISHED_DATA.test(own) || PUBLISHED.test(own.split(/[.;](?:\s|$)/).pop()!);
}
/** The same in brackets after a value, with no other value there: "−12.5 (lit.)", "(lit.^{14}, c 1.0, CHCl3)"; not "−12.5 (lit. −12.0)". */
const PUBLISHED_ALONE = /[([](?:[^()[\]]{0,80}[^A-Za-z()[\]])?(?:litt?|literature|reported|published|previously|known|refs?|references?|natural(?!\sproduct:)|authentic)(?![A-Za-z])(?!\.?:?\s?(?:values?:?\s)?\d{1,4}\.\d|[^()[\]]{0,80}(?:[+\-−–]\s?\d|\d\s?°(?!\s?C)))/i;
/**
 * All that may stand between "[α]" and the value, with its markup, "=" and ":" taken out: a temperature (or "rt") and a line, in either order. Anything else (a sign, a
 * second number, a word) can be the value itself or a part of it, "[α]D −12.5, ±0.5", so nothing is read.
 */
const ROTATION_LINE = /^(?:at )?(?:(?:\d{1,2}(?:\.\d)?(?: ?[°º] ?C)?|rt|RT)?[ ,;/]{0,2}(?:(?:Na)?D|Na|\d{3}(?:\.\d{1,2})?(?: ?nm)?)?|(?:(?:Na)?D|Na|\d{3}(?:\.\d{1,2})?(?: ?nm)?)[ ,;/]{0,2}(?:\d{1,2}(?:\.\d)?(?: ?[°º] ?C?)?|rt|RT))$/;
/** Brackets after a value that speak of the literature before anything of the measurement, unless its value is next: not "(lit. −12.0)", but "(lit., J. Example 2015, 80, 1234)" and "(lit. for the enantiomer, c 1.0, CHCl3)". */
const PUBLISHED_FIRST = /^[^()[\]]{0,40}[([]\s?(?:litt?|literature|reported|published|previously|known|refs?|references?)(?![A-Za-z])(?!(?:\.|,|:|\s|\^\{[^{}]{1,12}\}|[⁰¹²³⁴⁵⁶⁷⁸⁹]|values?|\[\s?[αa]\s?\]\s?_?\{?[D\d_^{}]{0,8}\}?|=){0,8}(?:[+\-−–]\s?\d|\d{1,4}\.\d))/i;
/** A second value right after the first, "−12.5, −13.0" or "−12.5–+13.0": which one is the compound's is not known. */
const SECOND_VALUE = /^\s?°?\s?(?:[,;–—-]|and|or|to)?\s?[+\-−–]\s?\d|^\s?°?\s?,\s\d{1,4}\.\d{1,3}\s?°?\s?(?:\(|$)/;
/** The value again after brackets, "20 (c 1.0, CHCl3) 12.5°": the first number is none then. */
const VALUE_AGAIN = /^\s?°?\s?[([][^()[\]]{0,80}[)\]]\s?[=:]?\s?(?:[+\-−–]\s?\d|\d{1,4}\.\d|\d{1,4}\s?°(?!\s?C))/;
/** An optical rotation that wasn't read, by the kind of piece it is. */
const ROTATION_UNREAD = 'An optical rotation is written in a way that is not read for certain, so its box stays empty. Its text is under Not recognized: type the value in.';
const ROTATION_CITED = 'The text before the optical rotation speaks of the literature or a reference, so the value can be a published one: its box stays empty. If it is this compound’s own, type it in.';

/** A rotation, and what stands after it that no box holds (", lit. +12.0 (c 1.0, CHCl3)"). */
function readRotation(textIn: string): { value: Values; left: string } {
  const none = { value: {}, left: '' };
  // (runs of spaces read as one, as in parseEe: the patterns below would try every split of a run)
  // ("[α]λ=546 +10" and "[α]λ 546": the λ says what the number after it is)
  // (subscript and superscript digits as plain ones, those of each apart: "[α]₅₄₆²⁰", "[α] ²⁰ ₅₄₆"; and "[α]546, 20 °C = −12.3" as "[α]546 20 = −12.3")
  const text = oneSpace(textIn).replace(/(\[\s?[αa]\s?\])\s?([₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹D](?:\s?[₀-₉⁰¹²³⁴⁵⁶⁷⁸⁹D]){0,11})/, (_, head: string, digits: string) => head + digits.replace(/\s/g, '').replace(/[₀-₉]+|[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (run) => `_${subToDigits(run).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => String(SUP_DIGITS.indexOf(c)))}`))
    .replace(/(\[\s?[αa]\s?\][^=:\s(]{0,40}?)λ\s?=?\s?(?=\d)/, '$1')
    // ("[α]λ=546²⁰": the temperature raised after it)
    .replace(/(\[\s?[αa]\s?\])\s?(\d{3})([⁰¹²³⁴⁵⁶⁷⁸⁹]{2})(?![⁰¹²³⁴⁵⁶⁷⁸⁹])/, (_, head: string, nm: string, warm: string) => `${head}_${nm}_${[...warm].map((c) => SUP_DIGITS.indexOf(c)).join('')}`)
    .replace(/(\[\s?[αa]\s?\]\s?[^=:\s(,]{0,40}),?\s(\d{1,3}(?:\.\d)?)\s?°\s?C(?=\s?[=:+\-−–]|\s\d)/, '$1 $2')
    // ("[α]D20- 12.5": the sign is the value's)
    .replace(/^([^[\]]{0,40}\[\s?[αa]\s?\][^=:\s(]{0,30}[D\d])([+\-−–])\s(?=\d)/, '$1 $2')
    .replace(BRACKETS_FIRST, '$1 = $3 ($2)').replace(WARM_FIRST, '$1 $2 =');
  // (the temperature and line, "D20", "20D", "^{20}_{D}" or "D 20", then "=", ":", a space or the
  // sign before the value: "[α]D20 +12.3" is +12.3, not a temperature "D20 +12." and a value "3";
  // a temperature with decimals only before "=" or ":", "[α]D 22.5 = +10.2")
  const m = search(rx('\\[\\s*[αa]\\s*\\]\\s*(?P<a>[^=:\\s(]*)(?:\\s+(?P<b>[^=:\\s(+\\-−–\\d][^=:\\s(]*|\\d{1,3}(?:\\.\\d+)?(?=\\s*[=:])|\\d{1,3}(?![\\d.,])))?(?:\\s*[=:]\\s*|\\s+|(?=[+\\-−–]))(?P<v>[+\\-−–]?\\s*\\d+(?:[.,]\\d+)?)'), text);
  if (!m) return none;
  // (what is read must be all of the value: a number with a unit of temperature or length, a range, or another "=" and
  // number after it is no value read, and the text is kept; a degree sign after the value is its unit)
  // (a reference's raised number after it, "−12¹⁴", is none of its digits)
  const rest = text.slice(m.end).replace(/^(\s?°)?,{0,2}[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}[ᵃᵇᶜᵈᵉᶠ]?(?:\s?[,–−-]{1,2}\s?[⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}[ᵃᵇᶜᵈᵉᶠ]?){0,4}(?:,{1,2}(?=\s|$))?/, '$1').replace(TENTH_UNIT, '');
  // ("[α]D 20 (c 1.0, CHCl3) −12.5" and "[α] 20 546 −12.5": a number with no sign, and one with a sign after it, is the temperature or the wavelength)
  if (/^\d/.test(m.group('v')!) && /^\s?°?\s?(?:[([][^()[\]]{0,80}[)\]]\s?)?[=:]?\s?(?:[+\-−–]\s?\d|\d{1,4}\.\d{1,3}\s?°?\s?\.?$)/.test(rest)) return none;
  if (/^(?:\s?[°ºo]\s?[CF](?![a-z])|\s?(?:K|nm)(?![A-Za-z])|[.,]\d|\s?[-–—−]\s?\d|[^(]{0,40}[=:]\s?[+\-−–]?\d)/.test(rest)) return none;
  // (nor is the number before a power of ten, "−1.2 × 10²", before an arrow, "+112 → +52.7", or with a comma that can be the thousands', "−1,250")
  if (/^\s?°?\s?[×x·∙⋅•*]\s?10(?!\d?[.,]\d)|^\s?°?\s?(?:→|⟶|->|(?:to|and|or|\/)\s?[+\-−–]?\s?\d)/.test(rest) || /[1-9]\d{0,2},\d{3}$/.test(m.group('v')!)) return none;
  const line = oneSpace(text.slice(m.index + text.slice(m.index).indexOf(']') + 1, m.end - m.group('v')!.length).replace(/<\/?su[bp]>|[_^{}=:()]/g, ' ')).trim();
  // (nor is a number cut in two, "−12·5", "+12 .5", "+1 250", or the first of a mutarotation, "+112 (10 min) → +52.7 (24 h)")
  if (/^\s?[.·∙⋅•]\s?\d|^\s\d/.test(rest) || /^[^[\]]{0,60}(?:→|⟶|->)/.test(rest)) return none;
  if (!ROTATION_LINE.test(line) || VALUE_AGAIN.test(rest) || SECOND_VALUE.test(rest) || PUBLISHED_ALONE.test(rest) || PUBLISHED_FIRST.test(rest)) return none;
  const value: Values = { value: m.group('v')!.replaceAll(' ', '').replaceAll('−', '-').replaceAll('–', '-').replace(',', '.') };
  // (with no D, a number of 300 or more is the wavelength, "[α]546" or "[α]^{20}_{546}", and so is one from 200 up to
  // 272, too hot to be the temperature; 589 is the D line, which the empty box means. What can't be told is kept as
  // text: a wavelength no rotation is measured at, "20546" with the two run together, two of a kind, "[α]293", which can
  // be 293 K or nm, and a temperature in kelvin, "[α]^{300 K}_{D}", as the box is in °C, and "Hg", which is several lines)
  // (nor is one of three decimals or more: "546.120" is 546.1 with the 20 °C above it)
  const about = `${m.group('a') ?? ''} ${m.group('b') ?? ''}`;
  if (/\d\s?K(?![A-Za-z])|\d\.\d{3}/.test(about)) return none;
  const nums = [...about.matchAll(/\d+(?:\.\d+)?/g)].map((t) => t[0]);
  const isD = /D/.test(about) || nums.some((t) => /^589(?:\.[0-6]\d*)?$/.test(t));
  const others = nums.filter((t) => !/^589(?:\.[0-6]\d*)?$/.test(t));
  const temps = others.filter((t) => Number(t) < 200), high = others.filter((t) => Number(t) >= 200);
  if (/Hg/i.test(about) || temps.length > 1 || high.length > 1 || (isD && high.length)) return none;
  if (high.length && (!rotationWavelength(high[0]) || (Number(high[0]) >= 273 && Number(high[0]) < 300))) return none;
  if (high.length) value.wavelength = high[0];
  if (temps.length) value.temperature = temps[0];
  // ("−12.5 ± 0.5 (c 1.0, CHCl3)": the error has no box; "+12.5 at 20 °C (c 1.0, CHCl3)")
  const unit = rest.replace(ROTATION_UNIT, '').replace(/^\s?(?:[°º◦˚∘]|deg(?:rees?)?\b\.?|o(?=\s?(?:[([,;.]|$)))/, ''), spread = /^\s?(?:±|\+\/[-−–])\s?\d{1,3}(?:[.,]\d{1,3})?\s?°?(?=\s?\()/.exec(unit)?.[0] ?? '';
  const warm = temps.length ? null : /^\s?(?:,\s)?at\s(\d{1,3}(?:\.\d)?)\s?°\s?C(?=\s?\()/.exec(unit);
  if (warm) value.temperature = warm[1];
  const after = lstrip(unit.slice(spread.length || (warm?.[0].length ?? 0)).replace(/^(\s?)\[(c\s?[=:]?\s?\d[^()[\]]{2,80})\]/, '$1($2)'), ' ,');
  const [within, end] = paren(after, 0);
  const { left: aside, ...said } = within ? readRotationBrackets(within, { isD, temperature: value.temperature as string | undefined, wavelength: value.wavelength as string | undefined }) : { left: [] as string[] };
  Object.assign(value, said);
  return { value, left: [strip(spread), ...aside, strip(after.slice(end), ' ,;.')].filter(Boolean).join('; ') };
}

export function parseEa(textIn: string): Values {
  // (runs of spaces read as one, as in parseEe: the patterns below would try every split of a run)
  const text = oneSpace(subToDigits(textIn));
  const value: Values = {};
  const f = search(rx('calc(?:ulate)?d\\.?\\s*(?:for\\s*)?(?P<f>[⁰¹²³⁴⁵⁶⁷⁸⁹]{0,3}[A-Z][A-Za-z0-9⁰¹²³⁴⁵⁶⁷⁸⁹·•.]*)\\s*[:;,]?', 'i'), text);
  const typed = f ? labelsFromSuperscripts(f.group('f')!) : '';
  if (f && /\d/.test(typed)) value.formula = rstrip(typed, ':;,.');
  // (what stands between "calcd" and the values, "for C9H8O4:", read to 200 characters: unbounded,
  // it was read to the text's end from each "calcd", seconds for a few thousand lines of them)
  const calcd = search(rx('calc(?:ulate)?d[^:]{0,200}?:?\\s*(?P<v>(?:[A-Z][a-z]?\\s*,?\\s*\\d+\\.\\d+\\s*[;,]?\\s*)+)', 'i'), text);
  const found = search(rx('found\\s*[:]?\\s*(?P<v>(?:[A-Z][a-z]?\\s*,?\\s*\\d+\\.\\d+\\s*[;,]?\\s*)+)', 'i'), text);
  if (calcd) value.calcd = strip(calcd.group('v')!, ' ;,.');
  if (found) value.found = strip(found.group('v')!, ' ;,.');
  return 'calcd' in value || 'found' in value ? value : {};
}

/** The label of an ee, er or dr that has no value yet, with how it was measured in brackets: what stands before the "=>" of "ee =>99%" and "ee (HPLC) =>99%", not of "95% ee =>" or "ee (95%) =>". */
const LABEL_WAITS = /(?:^|[^A-Za-z\d%\s])\s*(?:[A-Za-z]+\s)*(?:[ed][er]|[ed]\.\s?[er]\.|enantiomeric\s(?:excess|ratio)|diastereomeric\sratio)\s?(?:\((?!\s?(?:[<≤>≥]?\s?\d{1,3}(?:\.\d{1,3})?\s?[%:]|(?:was|from|before|prior)\s|[^()]{0,80}(?:\d\s?%\s?e\.?\s?e|\d\s?:\s?\d{1,3}(?:\.\d{1,3})?\s?[ed]\.?\s?r)(?![A-Za-z])))[^()]{1,80}\)\s?)?$/i;
/** A text with each typed arrow, "->", "-->" or "=>", as →, whose ">" is no "more than" ("starting material (95% ee) -> 99% ee"); not the one of "ee =>99%". As many characters. */
const arrowsRead = (text: string): string => text
  .replace(/[-–—=]{1,3}>/g, (m, at: number, all: string) => (m === '=>' && LABEL_WAITS.test(all.slice(Math.max(0, at - 120), at)) ? m : `→${' '.repeat(m.length - 1)}`));
/** A text as an ee, er or dr is read from it: a ratio's comma as its point, no long runs of digits, each value beside its label (valuesFirst), and arrows as →. As many characters. */
const selectivityText = (text: string): string => arrowsRead(ratioPoints(valuesFirst(noLongDigits(text))));

/** A dr with its label before it, all its parts ("dr 90:5:5"). */
const DR_LABELLED = rx(`(?:d\\.\\s?r\\.|dr\\.?)\\s*[=:]?\\s*(?P<v>[>≥]?\\s*${drPattern('\\d+(?:\\.\\d+)?')})`, '', ownAfter, false);

/** A dr with its label after it ("10:1 dr", "90:5:5 d.r."). */
const DR_AFTER = rx('(?P<v>(?:[<≤>≥]\\s?)?\\d{1,3}(?:\\.\\d{1,3})?(?:\\s?:\\s?\\d{1,3}(?:\\.\\d{1,3})?){1,6})\\s?(?:dr\\b(?:\\.(?=\\s?\\())?|d\\.\\s?r\\.)', '', ownDr, false);
/** The dr a text gives: the ratio after its label ("er 97:3 dr 10:1" is 10:1), else the one before it. */
const drIn = (text: string): ReturnType<typeof search> => search(DR_LABELLED, text) ?? search(DR_AFTER, text);

export const parseDr = (text: string): Values => readDr(text).value;

/** A dr with how it was measured, and what else the text says ("The minor isomer decomposes"), which no box holds. */
function readDr(textIn: string): { value: Values; left: string } {
  // (runs of spaces read as one, as in parseEe: the patterns below would try every split of a run)
  const text = selectivityText(oneSpace(textIn));
  const m = drIn(methodAside(text));
  if (!m) return { value: {}, left: '' };
  const value: Values = { value: m.group('v')!.replace(/\s+/g, '') };
  // ("dr (NMR), 10:1": the method stands before the ratio)
  const how = /[([]([^()[\]]{1,60})[)\]]/.exec(text.slice(m.index, m.end));
  if (how) value.method = strip(how[1], ' ,;');
  let after = lstrip(text.slice(m.end), ' ,');
  const [inside, end] = paren(after, 0);
  // (a person, "(Dr. Lee)", is no way of measuring it)
  if (inside && !/\d+\s*:\s*\d+/.test(inside) && !/^\s?(?:Dr|Prof|Mr|Mrs|Ms)\b\.?\s?\p{Lu}/u.test(inside)) { value.method = [how && strip(how[1], ' ,;'), strip(inside, ' ,;')].filter((t, i, all) => t && all.indexOf(t) === i).join(', '); after = after.slice(end); }
  const left = [text.slice(0, m.index), after].map((t) => strip(t, ' ,;')).map((t) => t.replace(/^(?:and|&)(?:\s|$)|(?:^|\s)(?:and|&)$/g, '')).filter((t) => /[\p{L}\p{N}]/u.test(t)).map((t) => lstrip(t, ' .,;')).join(' ');
  return { value, left };
}

const COLUMN = rx('\\b(?:chiral(?:pak|cel)|lux|whelk|cyclobond|daicel|regis|phenomenex)', 'i');
/** What a bracket after a column's name holds when it is the conditions, "(hexane/i-PrOH = 90/10, 1.0 mL/min)", and not a part of the name or its size, "(S,S)", "(25 cm × 4.6 mm)". */
const CONDITIONS = /%|\d\s?[:/]\s?\d|mL|\bnm\b|\bmin\b|hexane|heptane|PrOH|EtOH|MeOH|propanol|ethanol|methanol|\bflow\b/i;
/** The chiral column a text names, with the brackets of its name and size, "Regis (S,S)-Whelk-O1", but not the bracket it stands in, "HPLC (Chiralpak IA)", nor the one of its conditions. */
function columnIn(text: string): { name: string; end: number } | null {
  for (const m of finditer(COLUMN, text)) { // bounded: one pass for each column's name in the text
    let at = m.end;
    for (; at < text.length; at++) { // bounded: each pass goes on in the text
      const c = text[at];
      if (c === ',' || c === ';' || c === ')' || (/[.:]/.test(c) && !/\S/.test(text[at + 1] ?? ''))) break;
      if (c !== '(') continue;
      const [inside, end] = paren(text, at);
      if (text[end - 1] !== ')' || CONDITIONS.test(inside)) break;
      at = end - 1;
    }
    // (a maker in brackets before the column: "(Daicel) Chiralpak IA")
    if (text[at] === ')' && /^(?:daicel|regis|phenomenex)$/i.test(text.slice(m.index, at)) && COLUMN_NEXT.test(text.slice(at + 1, at + 20))) continue;
    return { name: text.slice(m.index, at), end: at };
  }
  return null;
}
const COLUMN_NEXT = /^\s?(?:chiral(?:pak|cel)|lux|whelk|cyclobond)/i;
/**
 * A word of an eluent. The eluent of an HPLC or SFC is never saved: written in too many ways (gradients, additives, buffers, ratios, a purity's own run), a part
 * of one passed for the whole each time it was read. The line is listed instead, for a person to type it in.
 */
const ELUENT_SAID = /(?:[Hh]ex(?:anes?)?|[Hh]eptanes?|[Pp]entanes?|[Oo]ctane|[Pp]r\W?OH|[Pp]ropanol|[Bb]u\W?OH|[Bb]utanol|[Ee]t\s?OH|[Ee]thanol|[Mm]e\s?OH|[Mm]ethanol|CH3OH|[Aa]lcohol|IPA|Et\s?OAc|[Aa]cetate|[Mm]e\s?CN|CH3CN|ACN|[Nn]itrile|CO2|CH2Cl2|DCM|[Mm]ethane|CHCl3|[Cc]hloroform|Et2O|\b(?:[Dd]iethyl\s?)?[Ee]ther|petrol(?:eum)?|MTBE|TBME|THF|[Dd]ioxane|[Aa]cetone|[Tt]oluene|[Ww]ater|H2O|DEA|TEA|TFA|FA|AcOH|HCO2H|HCOOH|Et2NH|Et3N|[Aa]cid|[Aa]mine|NH[34]\w*)(?![A-Za-z\d])|[Gg]radient|[Ii]socratic|[Mm]obile\s?phase|\b[Ee]lu(?:t|en|an)|[Bb]uffer|[Mm]odifier|[Aa]dditive|[Ss]olvent|\d\s?%\s?[A-D](?![\w-])|\b[A-D]\s?[/:]\s?[A-D]\b/;
/** Whether an ee's line tells an eluent: by a solvent's name or, beside a method, a column or a flow, by any percentage, ratio, concentration or pH that is not the ee's or er's own. */
function tellsEluent(line: string, value: Values): boolean {
  if (ELUENT_SAID.test(line)) return true;
  if (!value.method && !value.column && !value.flow) return false;
  const rest = line.replace(/\d\s?%\s?(?:[ed][er]|e\.\s?e|yield|isolated|recover|purity|major|minor)|(?:\be\.?[er]|excess|ratio|purity|yield)\b[^\d,;]{0,40}\d{1,3}(?:\.\d{1,3})?\s?[%:]|\d\s?:\s?\d{1,3}(?:\.\d{1,3})?\s?(?:[ed]r|[ed]\.\s?r)\b/gi, ' ');
  // (a percentage with nothing after it, "HPLC: 99%", is a result)
  return /\d\s?%\s?[A-Za-z]|\d\s?:\s?\d|\d\/\d|\bpH\b|\d\s?[mµμ]?M\b/.test(rest);
}
/** A whole printed number, whatever its points and commas: a pattern that stops at the comma of "10,876" reads 10. `plainNumber` says what it is. */
const NUMBER = '\\d+(?:[.,]\\d+)*';
/** Whether a match is not the rest of a number before it (guards such a pattern, which would try every start of a long list too). */
const startsNumber = (m: RegExpExecArray, t: string): boolean => !/\d\s?(?:[–—−-]|to)\s?$/.test(t.slice(Math.max(0, m.index - 6), m.index)) && !/(?:\d|[.,/])$/.test(t.slice(Math.max(0, m.index - 1), m.index)) && !/\d[.,]$/.test(t.slice(Math.max(0, m.index - 2), m.index));
/** Such a number with a point, where a comma can only be a decimal one (a retention time, a flow rate): "10,876" as 10.876; '' for "1.234,5". */
const plainNumber = (v: string): string => (/^\d+(?:[.,]\d+)?$/.test(v) ? v.replace(',', '.') : '');
/** A unit of seconds after a retention time, not the S of a stereocenter or a compound's "3s". */
const SECONDS = '(?:s|secs?|seconds?)(?![A-Za-z-])';
/** What may stand after "(major" for it to be one peak's label: not "(major/minor)", "(major enantiomer and minor enantiomer)", "(major 99%, minor 1%)", which name two. */
const ONE_PEAK = '(?:or)?(?![a-z])(?![^()\\d]{0,40}[^()A-Za-z](?:maj|min))(?![^()]{0,60}[^()A-Za-z](?:maj|minor))';
/** A peak's retention time in the text and its unit ('' for none): "tR (major) = 10.9 min", "10.9 min (major)", "tmajor = 10.9 min". */
function peakTime(text: string, peak: 'maj' | 'min'): { v: string; unit: string } | null {
  // ("t (min) =" gives the unit, unless the text has "t (maj) =" too)
  const isShort = peak === 'maj' || /\bt\s?_?\{?R?\}?\s?[({]?\s?maj(?![a-z])/i.test(text);
  const which = `${peak}${isShort ? '(?:or)?' : 'or'}`, value = `(?P<v>${NUMBER})(?!\\d|[.,]\\d|\\s?(?:[–—−-]|to\\s)\\s?\\d)(?:\\s?(?P<u>min|${SECONDS}))?`;
  const m = search(rx(`t\\s?_?\\{?R\\}?\\s*\\(?\\s*${which}\\s*\\)?\\s*[=:]?\\s*${value}`, 'i'), text)
    ?? search(rx(`(?P<v>${NUMBER})(?:\\s*(?=min)|\\s(?=s))(?P<u>min|${SECONDS})\\s*\\(\\s*${peak}${ONE_PEAK}`, 'i', (x, t) => startsNumber(x, t) && !/\d\s{1,3}S\s?\(/.test(x[0])), text)
    ?? search(rx(`\\bt\\s?_?[({]?${which}[)}]?\\s*[=:]\\s*${value}`, 'i'), text);
  const v = plainNumber(m?.group('v') ?? '');
  return v ? { v, unit: m!.group('u') ?? '' } : null;
}
/** Two times each with its peak after them and the unit before or after, "t (min) = 9.1 (major), 12.0 (minor)". */
const LABELLED_TIMES = rx(`\\bt\\s?_?\\{?R?\\}?\\s?(?:[([]\\s?(?P<h>min)\\s?[)\\]])?\\s?[=:]\\s?(?P<a>${NUMBER})(?:\\s?(?P<u>min|${SECONDS}))?\\s?\\(\\s?(?P<p>maj|min)(?:or)?\\.?\\s?\\)\\s?(?:[,;/]|and|,\\s?and)?\\s?(?P<b>${NUMBER})(?:\\s?(?P<w>min|${SECONDS}))?\\s?\\(\\s?(?P<q>maj|min)(?:or)?\\.?\\s?\\)`, 'i');
/** Times whose unit isn't plain: a unit of seconds after both, "9.1 (major), 12.0 (minor) s", in brackets or at the label, "84 (sec.)", "tR/s =", "tR in seconds =", and minutes with seconds, "9 min, 30 s". */
const LATE_SECONDS = rx(`\\(\\s?(?:maj|min)(?:or)?\\.?\\s?\\)\\s?(?:${SECONDS})|[\\d)]\\s?[([]\\s?(?:s|[Ss][Ee][Cc][A-Za-z]{0,4})\\.?\\s?[)\\]]|(?:\\b(?:[Rr]?[Tt]|[Tt]imes?)|τ)[^\\d=:;]{0,40}[\\s,([/](?:s|[Ss][Ee][Cc][A-Za-z]{0,4})\\.?\\s?[)\\]]?\\s?(?:[=:]|\\bt)|\\b[Ii]n\\s(?:s|[Ss]ec[a-z]{0,4})(?![A-Za-z-])|\\d\\s?min[a-z]*\\.?,?\\s?(?:and\\s)?\\d{1,2}(?:[.,]\\d+)?\\s?(?:${SECONDS})|\\d\\s?(?:m\\s?\\d{1,2}\\s?s(?![A-Za-z])|['′’]\\s?\\d|h\\s?\\d)`);
/** One label for both peaks, "tmajor/tminor = 9.1/12.0 min", "tR (major) and tR (minor) = 9.1, 12.0": which time is whose isn't said at each. */
const BOTH_PEAKS = rx('(?:\\bt[^\\d=:;]{0,8}maj(?:or)?\\.?\\s?[)}]?\\s?(?:[/,&]|,?\\s?and\\s)[^\\d=:;]{0,8}min(?:or)?|\\bt[^\\d=:;]{0,8}min(?:or)?\\.?\\s?[)}]?\\s?(?:[/,&]|,?\\s?and\\s)[^\\d=:;]{0,8}maj(?:or)?)\\.?\\s?[)}]?\\s?[=:]?\\s?\\d', 'i');
/** Both peaks' retention times in minutes: those printed in seconds are worked out, "84 s" as 1.4, and a unit printed once is both's, "tmajor = 84, tminor = 100 s". */
function retention(textIn: string): { major: string; minor: string } {
  // ("9 min 30 s" is 9.5 min; "9:30" stays unread)
  const text = textIn.replace(/\bselectivity[^();\d]{0,20}\(\s?s\s?\)/gi, 'selectivity').replace(/(\d{1,3})\s?min(?:ute)?s?\.?\s?(\d{1,2})\s?s(?:ecs?|econds?)?(?![A-Za-z])/g, (_m, min: string, sec: string) => `${Number((Number(min) + Number(sec) / 60).toFixed(2))} min`)
    .replace(/(\bt\s?_?\{?R?\}?[^=:\d]{0,14}[=:]\s?)\d{1,3}:\d{2}(?!\d)/gi, '$1').replace(/(^|[^\d.:])\d{1,3}:\d{2}(?=\s?min)/g, '$1');
  if (search(LATE_SECONDS, text) || search(BOTH_PEAKS, text)) return { major: '', minor: '' };
  const pair = search(LABELLED_TIMES, text), a = plainNumber(pair?.group('a') ?? ''), b = plainNumber(pair?.group('b') ?? '');
  const isMajorFirst = /^maj/i.test(pair?.group('p') ?? ''), isPair = !!a && !!b && pair!.group('p')!.toLowerCase() !== pair!.group('q')!.toLowerCase();
  const header = pair?.group('h') ?? '', first = { v: a, unit: pair?.group('u') ?? header }, second = { v: b, unit: pair?.group('w') ?? header };
  const major = isPair ? (isMajorFirst ? first : second) : peakTime(text, 'maj'), minor = isPair ? (isMajorFirst ? second : first) : peakTime(text, 'min');
  const minutes = (own: typeof major, other: typeof major): string => (!own ? '' : /^(?:s$|[Ss][Ee][Cc])/.test(own.unit || other?.unit || '') ? String(Number((Number(own.v) / 60).toFixed(2))) : own.v);
  return { major: minutes(major, minor), minor: minutes(minor, major) };
}

/** An er written after its ratio: "97:3 er", "97:3 e.r.". */
const RATIO_ER = rx('(?P<v>(?:[<≤>≥]\\s?)?\\d{1,3}(?:\\.\\d{1,3})?\\s?:\\s?\\d{1,3}(?:\\.\\d{1,3})?)\\s?(?:er\\b|e\\.\\s?r\\.)', '', ownEr, false);

/** Whether a text gives more than one ee or er that differ, "97:3 er (major), 80:20 er (minor)": there is one box. (An ee beside the er it comes from is one.) */
export function eeDiffer(textIn: string): boolean {
  const text = methodAside(selectivityText(oneSpace(textIn))), ers: number[] = [], ees: number[] = [];
  const ratio = (v: string): void => { const [a, b] = v.replace(/[<≤>≥\s]/g, '').split(':').map(Number); if (a + b > 0) ers.push((Math.abs(a - b) / (a + b)) * 100); };
  for (const m of finditer(RATIO_ER, text)) ratio(m.group('v')!);
  for (const m of finditer(rx('\\b(?:er|e\\.\\s?r\\.)\\s*[=:]?\\s*[<≤>≥]?\\s*(?P<v>\\d+(?:\\.\\d+)?\\s*:\\s*\\d+(?:\\.\\d+)?)', '', ownAfter, false), text)) ratio(m.group('v')!);
  for (const m of finditer(rx('(?P<v>\\d+(?:\\.\\d+)?)\\s*%\\s*(?:ee\\b|e\\.\\s?e\\.)|\\b(?:ee|e\\.\\s?e\\.)\\s*(?:[=:]|of)?\\s*[<≤>≥]?\\s*(?P<s>[-−–]\\s?)?(?P<w>\\d+(?:\\.\\d+)?)\\s*%'), text)) {
    const v = m.group('v'), minus = v ? minusBefore(text, m.index, v).includes('−') : m.group('s') && (/[=:]|of/.test(m[0]) || m.group('s')!.startsWith('−'));
    ees.push(Number(v ?? m.group('w')) * (minus ? -1 : 1));
  }
  for (const m of finditer(EE_IN_WORDS, text)) { const v = m.group('v')!; if (v.endsWith('%')) ees.push(Number(v.replace(/[<≤>≥%\s]/g, ''))); else if (!BEFORE_ELUENT.test(text.slice(m.end, m.end + 60))) ratio(v); }
  // (an ee is worked from an er rounded to the last figure printed)
  return ers.some((v) => Math.abs(v - ers[0]) > 0.01) || ees.some((v) => v !== ees[0]) || (ers.length > 0 && ees.length > 0 && Math.abs(ers[0] - Math.abs(ees[0])) > 1);
}

/** Which way round an er is, after it or before it: "3:97 er (S/R)", "er 3:97 (HPLC, R:S)", "er = 3:97 (90:10, hexanes/iPrOH) (S/R)", "S/R = 3:97 er"; not of a ratio of its own, "97:3 er (S/R 3:97)", nor of a ligand, "97:3 er (R/S-BINAP used)". */
const ORDER_AFTER = /^\s?(?:[([][^()[\]]{0,120}[)\]]\s?)?(?:[([]\s?(?:[^()[\]]{0,40}[,;]\s?)?)?(S\s?[/:]\s?R|R\s?[/:]\s?S)(?=\s?(?:[)\]](?![\w-])|[,;]|\.?\s?$|\.\s|(?:by|via)\s))/i;
const ORDER_BEFORE = /(?:^|[^A-Za-z/:])(S\s?[/:]\s?R|R\s?[/:]\s?S)\s?[=:]?\s?$/i;
/** That order as it is kept after the er, with a slash however it is written, " (S/R)", or '' for none. */
function erOrder(text: string, from: number, end: number): string {
  const order = (ORDER_AFTER.exec(text.slice(end, end + 180)) ?? ORDER_BEFORE.exec(text.slice(Math.max(0, from - 12), from)))?.[1];
  return order ? ` (${order.replace(/\s/g, '').replace(':', '/').toUpperCase()})` : '';
}
/** The same er, where only one of the two says which way round it is, "3:97 er" and "3:97 er (S/R)": the one that does; else ''. */
const fullerEr = (a: string, b: string): string => [[a, b], [b, a]].find(([x, y]) => /^ \([SR]\/[SR]\)$/.test(x.slice(y.length)) && x.startsWith(y))?.[0] ?? '';

/**
 * An ee's number as kept, with the minus printed before it, "−94" (the other enantiomer): a true minus wherever it doesn't follow a number, "10:1 dr − 94% ee"
 * too; a hyphen or an en dash only right before the number and after the start, a bracket, a comma or "=" (elsewhere it is a dash).
 */
function minusBefore(text: string, at: number, v: string): string {
  const before = text.slice(Math.max(0, at - 24), at), number = v.replace(/\s+/g, '');
  const m = /(^|[^\d%\s])\s?([<≤>≥]?)(?:−\s?|[-–])$/.exec(before);
  if (!m || (/^\s/.test(v) && !/−$/.test(before))) return number;
  return /−\s?$/.test(before) || !m[1] || /[([=:,;/]/.test(m[1]) ? `${m[2]}−${number}` : number;
}

/** Where an ee read from `at` starts: at the minus before its number, "White solid, −94% ee". */
function eeStart(text: string, at: number): number {
  const number = /^[<≤>≥]?\s?\d+/.exec(text.slice(at, at + 12))?.[0];
  return number && minusBefore(text, at, number).includes('−') ? at - /[<≤>≥]?\s?(?:−\s?|[-–])$/.exec(text.slice(Math.max(0, at - 6), at))![0].length : at;
}

/** The end of a text inside brackets after a label and its value, "ee = 99% (HPLC) (starting material ": the label, and what the brackets say so far. */
const LABELLED_EE = /(?:^|[^A-Za-z.])(e[er]|e\.\s?[er]\.|enantiomeric\s(?:excess|ratio))\s?[=:]?\s?[<≤>≥]?\s?[-−–]?\s?\d{1,3}(?:\.\d{1,3})?\s?(?:%|:\s?\d{1,3}(?:\.\d{1,3})?)\s?(?:\([^()]{0,120}\)\s?)?(\([^()]{0,120})$/i;
/** Whether the ee at `at` stands in the brackets of another material, after the compound's own value: "ee = 99% (starting material 95% ee)". */
function eeOfAnother(text: string, at: number): boolean {
  const before = LABELLED_EE.exec(text.slice(Math.max(0, at - 300), at));
  return !!before && ofMaterial(before[2] + (/^[^()]{0,120}\)/.exec(text.slice(at, at + 122))?.[0] ?? ''), before[1]);
}
/**
 * The ee or er a sentence says in words: its value right after its label, "The enantiomeric excess (of the product) was 95%", or after "determined (by chiral HPLC) to be", with nothing else
 * between them, and nothing but a bracket or the method between it and the sentence's end. A number reached over other words (an eluent, a conversion, another material) isn't read: the box stays empty.
 */
const EE_STATED = rx('^\\s*(?:the\\s|its\\s)?enantiomeric\\s(?:excess|ratio)(?:\\s\\((?:ee|er|e\\.\\s?[er]\\.|S[:/]R|R[:/]S)\\)|\\s(?:S:R|R:S))?(?:\\sof\\sthe\\s(?:title\\s)?(?:product|compound))?(?:\\s(?:was|is))?(?:\\s?[=:]|\\sof)?\\s?'
  + '(?:(?:determined|measured|found)\\s(?:(?:by|via|using)\\s(?:chiral\\s)?(?:U?HPLC|UPLC|SFC|GC)(?:\\sanalysis)?\\s(?:\\([^()]{0,160}\\)\\s)?)?to\\sbe\\s)?'
  + '(?P<v>[<≤>≥]?\\s?\\d{1,3}(?:\\.\\d{1,2})?\\s?(?:%|:\\s?\\d{1,3}(?:\\.\\d{1,2})?))(?=(?:\\s?\\([^()]{0,160}\\)|\\s?\\[[^[\\]]{0,160}\\]|\\s(?:as\\sdetermined\\s)?by\\s(?:chiral\\s)?(?:U?HPLC|UPLC|SFC|GC)(?:\\sanalysis)?(?:\\s\\([^()]{0,160}\\))?)?\\s?$)', 'i');
/** What follows a ratio that is an eluent's: two solvents, "90:10 (hexane/2-propanol)", "90:10 hexane/iPrOH", or "(v/v)"; not "97:3 (R/S)". */
const BEFORE_ELUENT = /^\s?,?\s?[([]?\s?(?:v\s?[/:]\s?v\b|\d{1,2}(?:\.\d{1,3})?\s?mL\s?\/|(?!(?:[RS]|major|minor)\b)[A-Za-z\d][A-Za-z\d-]{1,20}\s?[/:]\s?[A-Za-z\d-]{0,8}[A-Za-z][A-Za-z\d-]{0,20}\s?(?:\)|[.,;]|$))/i;
/** The ee or er a sentence states by EE_STATED, with the order of an er its brackets give; null where no sentence does, or two different ones. */
function statedRatio(text: string): { value: string; order: string } | null {
  const found: { value: string; order: string }[] = [];
  for (const part of text.split(/[.;](?:\s|$)/)) {
    const m = search(EE_STATED, part);
    if (!m) continue;
    const v = m.group('v')!.replace(/\s+/g, '');
    // (brackets that speak of another material or time, "95% (99% after recrystallization)", and "90:10 (hexane/iPrOH)", the eluent)
    if (ANOTHER_TIME.test(part) || (!v.endsWith('%') && BEFORE_ELUENT.test(part.slice(m.index).replace(/^.*?\d\s?:\s?[\d.]+/, '')))) return null;
    const said = v.endsWith('%') ? null : /(?:^|[^A-Za-z\d,-])([SR])\s?[/:]\s?([SR])(?![A-Za-z)]{0,1}-)/.exec(part);
    found.push({ value: v, order: said && said[1] !== said[2] ? ` (${said[1]}/${said[2]})` : '' });
  }
  return found.length && found.every((x) => x.value === found[0].value) ? found[0] : null;
}
/** An ee or er by its label in words, with nothing but its short name, its order or the method in brackets before the value: "Enantiomeric excess (HPLC): 95%"; not "(starting material): 60:40". */
const EE_IN_WORDS = rx('\\benantiomeric\\s(?:excess|ratio)\\s?(?:(?:\\((?:ee|er|e\\.\\s?[er]\\.|[SR]\\s?[:/]\\s?[SR]|(?:by\\s|chiral\\s){0,2}(?:U?HPLC|UPLC|SFC|GC)(?:\\sanalysis)?)\\)\\s?)?[=:]\\s?|\\([SR][:/][SR]\\s?[=:]?\\s?)(?P<v>[<≤>≥]?\\s?\\d{1,3}(?:\\.\\d{1,3})?\\s?(?:%|:\\s?\\d{1,3}(?:\\.\\d{1,3})?))', 'i');
/** Words of another value beside an ee: after or before a recrystallization, or the starting material's. */
const ANOTHER_TIME = /recrystalli[sz]|triturat|\b(?:before|after|starting\smaterial|substrate|precursor)\b/i;
/** Whether what stands right after an ee or er says that it is not the last one: "90% ee (99% after recrystallization)". */
const anotherTime = (text: string, end: number): boolean => {
  const next = text.slice(end, end + 124), inside = /^\s?\([^()]{0,120}\)/.exec(next)?.[0] ?? '';
  return /\bafter\b/i.test(inside) && /\d\s?(?:%|:\s?\d)/.test(inside);
};
/** Where "95/80% ee" or "95 and 80% ee" starts, given where its last number does: two values, of which neither is read. */
const pairStart = (text: string, at: number): number => at - (/(?:(?:^|[.;]\s)(?=\d{1,3}(?:\.\d{1,2})?\s?%\sand\s)|(?:^|[\s(,;])(?!\d{1,3}(?:\.\d{1,2})?\s?%\sand))(\d{1,3}(?:\.\d{1,2})?(?:\s?%?\s?\/|\s?%?\sand|\s?:\s?\d{1,3}(?:\.\d{1,2})?(?:\s?\/|\sand))\s?)$/.exec(text.slice(Math.max(0, at - 20), at))?.[1].length ?? 0);
/** What a text says plainly of another time or material: in brackets, "(starting material: 95% ee)", before an arrow, or "was 80:20 before recrystallization". */
const TOLD_APART = /\([^()]{0,160}\b(?:crude:|before|prior|starting\smaterial|substrate|precursor|SM)(?![A-Za-z])[^()]{0,160}\)|(?:(?:ee|er|e\.\s?[er]\.)\s?[=:]?\s?[-−–]?\s?\d{1,3}(?:\.\d{1,3})?\s?(?:%|:\s?\d{1,3}(?:\.\d{1,3})?)|[-−–]?\s?\d{1,3}(?:\.\d{1,3})?\s?(?:%|:\s?\d{1,3}(?:\.\d{1,3})?)\s?(?:ee|er|e\.\s?[er]\.))\s\(?minor(?![A-Za-z])|^.{0,200}?(?:->|[→⟶⇒])|\d{1,3}(?:\.\d{1,3})?\s?(?:%|:\s?\d{1,3}(?:\.\d{1,3})?)(?:\s?[ed]\.?\s?[er]\.?)?\s(?:before\b|prior\sto\b|\(crude\))/gi;
/** A percentage that is no ee: another quantity's, by the word after it or before it, or a solvent's share of an eluent, "10% i-PrOH in hexane". */
const NO_EE_AFTER = /^\s?%?\s?(?:(?:per\s|\/\s?)min|[A-Za-z\d-]{2,15}\sin\s|(?:[a-z]{1,12}\s)?(?:yield|purity|pure|conversion|conv|brsm|de|es|cee|D|NMR)(?![A-Za-z])|(?:[a-z\d-]{0,4}-?PrOH|IPA|EtOH|MeOH|TFA|DEA|TEA|Et2NH|Et3N|AcOH|H2O|water|EtOAc|hexanes?|n-hexane|heptanes?|MeCN|CO2|[a-z\d-]{0,12}(?:propanol|ethanol|amine|acid|alcohol))(?![A-Za-z]))/i;
const NO_EE_BEFORE = /(?:yield|[\s(,]c|purity(?:\s[^%;]{1,30})?|conv(?:ersion|\.)?|de|brsm|PrOH|IPA|EtOH|MeOH|TFA|hexanes?|heptanes?|propanol|ethanol|MeCN|CO2|\d\s?min|(?:^|[\s(])[AB]|\d\s?[–-]|^(?:U?HPLC|UPLC|SFC|GC)(?:\s?\([^()]{0,160}\))?)\s?(?:[=:(,]|of|was)?\s?[<≤>≥~]?\s?$/i;
/** A ratio that is no er: a dr, rr or E/Z, or an eluent's, by a solvent or a column before it, or a solvent or a flow after it; or one listed by itself before the er, "10:1, 97:3 er". */
const NO_ER_AFTER = /^\s?mixture|^\s?,\s?\d{1,3}(?:\.\d{1,3})?\s?:\s?\d{1,3}(?:\.\d{1,3})?\s?e\.?\s?r|^\s?(?:[dr]\.?\s?r\b|rr\b|[EZ]\s?[/:]\s?[EZ]\b)|^\s?,?\s?(?:flow\s?(?:rate)?\s?[=:]?\s?)?\d{1,2}(?:\.\d{1,3})?\s?mL/i;
const NO_ER_BEFORE = /(?:\b[dr]\.?\s?r\.?|[EZ]\s?[/:]\s?[EZ]|diastereomeric\sratio|[A-Za-z\d)][/:][A-Za-z(][A-Za-z\d().-]*|PrOH|IPA|EtOH|MeOH|hexanes?|heptanes?|propanol|ethanol|MeCN|CO2|eluent|phase|A[DSYZ](?:-3?R?H?)?|O[DJXZ](?:-3?R?H?)?|I[A-N](?:-3)?|column)\)?\s?(?:\(?v\s?[/:]\s?v\)?)?\s?[=:,(]?\s?(?:of\s)?[<≤>≥~]?\s?$/i;
/** Whether brackets right after a label or a value name another material: "er (substrate): 95:5", "94% ee (recovered starting material)". */
const OF_MATERIAL = /(?:(?:^|[^A-Za-z.])(?:e[er]|e\.\s?[er]\.)|enantiomeric\s(?:excess|ratio)|(?:e[er]|e\.\s?[er]\.|enantiomeric\s(?:excess|ratio))\s?[=:]?\s?[<≤>≥]?\s?\d{1,3}(?:\.\d{1,3})?\s?(?:%|:\s?\d{1,3}(?:\.\d{1,3})?))\s?[([]\s?(?:of\s|for\s|the\s|recovered\s|remaining\s|unreacted\s)*(?:starting|substrate|precursor|reactant|recovered|SM)(?![A-Za-z])[^()[\]\d]{0,60}[)\]]/i;
/** The brackets after a value that tell the run, "(SFC, OD-H, 15% B)" or "(90:10, Chiralpak AD-H)": their numbers with no label are the eluent's. Not one that speaks of another time. */
const RUN_BRACKETS = /(\d\s?%?\s?(?:ee|er|e\.\s?[er]\.)?\s?)\((?=[^()]{0,160}(?:HPLC|UPLC|SFC|(?:^|[^A-Za-z])GC(?![A-Za-z])|Chiral|column|mL))(?![^()]{0,160}(?:\b(?:after|before|crude|recryst|from|to)\b|(?:^|[^A-Za-z])e\.?\s?[er](?![A-Za-z])))[^()]{1,160}\)/gi;
/**
 * Whether a text with one ee or er read from it says another number that may be one: which is the compound's isn't settled. Every percentage
 * (for an ee) or ratio (for an er) counts that isn't told to be something else, whatever words stand by it.
 */
function severalEe(textIn: string, value: string): boolean {
  // (a sentence after the value's, with no word of another time or material, is listed by itself: "95% ee (HPLC). 99% ee (GC).")
  const isTold = ANOTHER_TIME.test(textIn) || /\b(?:crude|recryst|product|found|lit)\b|enantiomeric/i.test(textIn);
  const text = (isTold ? textIn : sentencesOf(textIn)[0]).replace(TOLD_APART, ' ').replace(RUN_BRACKETS, '$1'), own = value.replace(/^[^\d]+|(?:%|\ser).*$/g, '').replace(/\s/g, '');
  if (isApart(text)) return true;
  const all = value.includes('%')
    ? [...text.matchAll(/(\d{1,3}(?:\.\d{1,3})?)\s?(?=%|(?:\/|and\s|,)\s?\d{1,3}(?:\.\d{1,3})?\s?%)/g)].filter((m) => !/[\d.]$/.test(text.slice(0, m.index)) && !NO_EE_AFTER.test(text.slice(m.index + m[0].length)) && !NO_EE_BEFORE.test(text.slice(Math.max(0, m.index - 200), m.index))).map((m) => m[1])
    : [...text.matchAll(/(\d{1,3}(?:\.\d{1,3})?)\s?:\s?(\d{1,3}(?:\.\d{1,3})?)/g)].filter((m) => { const after = text.slice(m.index + m[0].length); return !/[\d.:]$/.test(text.slice(0, m.index)) && !/^:/.test(after) && !BEFORE_ELUENT.test(after.replace(/^,/, '')) && !NO_ER_AFTER.test(after) && !NO_ER_BEFORE.test(text.slice(Math.max(0, m.index - 40), m.index)); }).map((m) => `${m[1]}:${m[2]}`);
  return all.some((v) => v !== own);
}
/** An ee and an er with their labels that don't agree: "80% (crude), 99:1 er". */
const isApart = (text: string): boolean => eeDiffer(text) && /\d\s?%/.test(text) && /\d\s?:\s?\d/.test(text);
/** A reading without its value where severalEe says it isn't settled, or where brackets name another material (looked for in the text as `printed`). */
const settledEe = (v: Values, text: string, into?: ImportedCompound, printed = text): Values => {
  const isOther = OF_MATERIAL.test(printed);
  if (!v.value || (!isOther && !severalEe(methodAside(selectivityText(oneSpace(text))), String(v.value)))) return v;
  const { value: _, ...rest } = v;
  into?.warnings.push(isOther ? OTHERS_EE : SEVERAL_EE);
  return rest;
};
/** The start of a sentence about another material, up to its ee: "Starting material: ", "The starting alcohol had ". */
const BEFORE_OTHERS = /(?:^|[.;(]\s?)(?:the\s)?(?:recovered\s|unreacted\s)?(?:starting\s|SM(?![A-Za-z])|substrate(?![A-Za-z])|precursor(?![A-Za-z])|recovered\s|prepared\sfrom\s)[^.;%\d]{0,60}$/i;
const OTHERS_EE = 'ee: the text gives another material’s value, so none was saved. Type the compound’s own.';
const SEVERAL_EE = 'ee: the text gives more than one value, so none was saved. Type the compound’s own.';
/** ee or er with how it was measured. */
export function parseEe(textIn: string): Values {
  // (runs of spaces read as one: the patterns below would try every split of a run, taking seconds at thousands of spaces)
  // (two values with no space after the comma are two: "95:5,1 mL/min", "9.1,12.0 min")
  const text = selectivityText(oneSpace(textIn)).replace(/([^\d\s]),(?=\d)/g, '$1, ').replace(/([:/]\s?\d{1,3}),(?=(?!0+\s?mL)\d{1,2}(?:\.\d{1,3})?\s?mL)|(\d\.\d{1,4}),(?=\d{1,3}\.\d)/g, '$1$2, '), said = methodAside(text);
  const value: Values = {};
  let m = search(rx('(?P<v>[<≤>≥]?\\s*\\d+(?:\\.\\d+)?)\\s*%\\s*(?:ee\\b|e\\.\\s?e\\.)'), said);
  // (a label with its value before that one has it: "ee = 99% (starting material 95% ee)")
  if (m && eeOfAnother(said, m.index)) m = null;
  // (over 100 is the end of a cut number, "98,555% ee": unread)
  if (m && parseFloat(m.group('v')!.replace(/^\D*/, '')) > 100) m = null;
  else if (m && !anotherTime(said, m.end)) value.value = minusBefore(said, m.index, m.group('v')!) + '% ee';
  else {
    // (an ee's minus, for the other enantiomer: "ee = −94%"; a hyphen or a dash is one only after "=" or ":", "ee – 94%" has a dash)
    const signed = search(rx('\\b(?:ee|e\\.\\s?e\\.|enantiomeric\\s+excess)\\s*(?:(?:[=:]|of)\\s*(?P<w>[<≤>≥]?)\\s*[-−–]|−)\\s?(?P<v>\\d+(?:\\.\\d+)?)\\s*%'), said);
    const plain = search(rx('\\b(?:ee|er|e\\.\\s?[re]\\.)\\s*[=:]?\\s*(?P<v>[<≤>≥]?\\s*\\d+(?:\\.\\d+)?\\s*(?:%|:\\s*\\d+(?:\\.\\d+)?))', '', ownAfter, false), said);
    // (the first of the two, "ee = 94% (major), ee = −80% (minor)")
    const minus = signed && plain && plain.index < signed.index ? null : signed;
    if (minus) value.value = `${minus.group('w') ?? ''}−${minus.group('v')}% ee`;
    m = minus ? null : plain
      ?? search(RATIO_ER, said)
      ?? search(EE_IN_WORDS, said);
    const stated = minus || m ? null : statedRatio(said);
    if (stated) value.value = stated.value.endsWith('%') ? `${stated.value} ee` : `${stated.value} er${stated.order}`;
    if (m && !anotherTime(said, m.end)) {
      const v = m.group('v')!.replace(/\s+/g, '');
      if (v.endsWith('%')) value.value = `${v} ee`;
      else if (!/^enantiomeric/i.test(said.slice(m.index)) || !BEFORE_ELUENT.test(said.slice(m.end, m.end + 60))) value.value = `${v} er${erOrder(said, m.index, m.end)}`;
    }
  }
  // ("(S)-1a of 99% ee … The enantiomeric excess was determined by HPLC to be 95%": two values, the first another material's)
  const inWords = value.value ? statedRatio(said) : null;
  if (inWords && !value.value!.toString().startsWith(inWords.value) && eeDiffer(`${inWords.value} ${inWords.value.endsWith('%') ? 'ee' : 'er'}, ${value.value}`)) delete value.value;
  const method = search(rx('\\b(U?HPLC|UPLC|SFC|GC)\\b'), text);
  if (method) value.method = method.group(1);
  const col = columnIn(text);
  // (without its maker's word right after the method, "(HPLC, AD-H)")
  const short = col ? null : /\b(?:HPLC|UPLC|SFC|GC)(?:\sanalysis)?,\s?((?:A[DSYZ]|O[DJXZ]|I[A-N])(?:-(?:3R?|R?H|R))?)(?:\scolumn)?\s?[),]/.exec(text);
  if (col) value.column = rstrip(cleanSpace(col.name), ' ,;.');
  else if (short) value.column = short[1];
  // (a dash after a ratio is none of a range: "90/10 - 1.0 mL/min")
  const flow = plainNumber(search(rx(`(${NUMBER})\\s*mL\\s*/\\s*min`, '', startsNumber), text.replace(/((?:\d\s?[:/]\s?|[A-Z]-)\d{1,3})\s[–—−-]\s(?=\d)/g, '$1, '))?.group(1) || '');
  if (flow) value.flow = flow;
  const nm = search(rx('(?:λ\\s*=?\\s*)?(\\d{3})\\s*nm\\b'), text);
  if (nm) value.wavelength = nm.group(1);
  const { major, minor } = retention(text);
  if (major) value.t_major = major;
  if (minor) value.t_minor = minor;
  return value.value || value.t_major ? value : {};
}

/** An ee, er, de, dr, rr or E/Z ratio by its label; and the same without the ee and er. */
const SELECTIVITY = rx('(?:^|[^A-Za-z.])(?:(?:ee|er|de|dr|rr)(?![A-Za-z])|[eEdr]\\.\\s?[er]\\.|[EZ]\\s?/\\s?[EZ](?![A-Za-z]))');
const OTHER_SELECTIVITY = rx('(?:^|[^A-Za-z.])(?:(?:de|dr|rr)(?![A-Za-z])|[dr]\\.\\s?[er]\\.|[EZ]\\s?/\\s?[EZ](?![A-Za-z]))');
const EE_VALUE = rx('[<≤>≥]?\\s?(?:−\\s?|-)?\\d+(?:\\.\\d+)?\\s*%\\s*(?:ee\\b|e\\.\\s?e\\.)|\\b(?:ee|e\\.\\s?e\\.)\\s*[=:]?\\s*[<≤>≥]?\\s*(?:[-−–]\\s?)?\\d+(?:\\.\\d+)?\\s*%');
const ER_LABELLED = rx('\\b(?:er|e\\.\\s?r\\.)\\s*[=:]?\\s*[<≤>≥]?\\s*\\d+(?:\\.\\d+)?\\s*:\\s*\\d+(?:\\.\\d+)?', '', ownAfter, false);

/** A text with these parts of it blanked out, each character by a space. */
function blanked(text: string, spans: [number, number][]): string {
  let out = '', at = 0;
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
    if (b <= at) continue;
    out += text.slice(at, Math.max(a, at)) + ' '.repeat(b - Math.max(a, at));
    at = b;
  }
  return out + text.slice(at);
}
/** Where a text's ee and er are. */
const eeSpans = (text: string): [number, number][] => [RATIO_ER, ER_LABELLED, EE_VALUE].flatMap((p) => [...finditer(p, methodAside(text))].map((m): [number, number] => [m.index, m.end]));
/** Where the dr that was read from a text is, and the brackets after it that say how it was measured. */
function drSpans(text: string, dr: string): { value: [number, number][]; method: [number, number][] } {
  const m = drIn(methodAside(text));
  if (!m || m.group('v')!.replace(/\s+/g, '') !== dr) return { value: [], method: [] };
  const from = m.end + /^\s*/.exec(text.slice(m.end))![0].length, [inside, end] = paren(text, from);
  return { value: [[m.index, m.end]], method: inside && !/\d\s*:\s*\d/.test(inside) ? [[from, end]] : [] };
}

/** Brackets that say what a compound was made from: a dr or er in them is not its own, "94% ee (from 10:1 dr starting material)". */
const OF_ANOTHER = /\((?:(?:made|prepared|obtained|derived|starting)\s)?(?:from|using)\s[^()]{0,200}\)/gi;
/** The same in a sentence, up to a comma, an arrow or its end: "prepared from 2a (10:1 dr)", "using 2a of 10:1 dr", "the starting material had 10:1 dr". Not what a ratio was measured from. */
const OF_ANOTHER_CLAUSE = /\b(?:(?:made|prepared|obtained|derived|starting)\s(?:from|using)|from|using|starting\smaterial|precursor)\s(?!(?:the\s|a\s|its\s)?(?:crude|chiral|integrat|(?:[\d¹³¹⁹]{1,3}[A-Z]\s)?NMR|HPLC|SFC|GC))(?:[ed]\.\s?[er]\.|\d[.,]\d|\([^()]{0,120}\)|[^.,;()→⟶⇒]){1,120}/gi;
/** A ratio or ee of another time, "10:1 dr before recrystallization", or of another material, "10:1 dr starting material". */
const BEFORE_NOW = /\(?(?:(?:[<≤>≥]\s?)?\d{1,3}(?:\.\d{1,3})?(?:\s?:\s?\d{1,3}(?:\.\d{1,3})?){1,6}\s?(?:[ed]r|[ed]\.\s?r\.)|(?:[ed]r|[ed]\.\s?r\.)\s{0,8}(?:\((?:[^()]|\([^()]{0,40}\)){1,120}\)\s?)?(?:[=:]|of|is|was)?\s?\d{1,3}(?:\.\d{1,3})?(?:\s?:\s?\d{1,3}(?:\.\d{1,3})?){1,6}|\d{1,3}(?:\.\d{1,3})?\s?%\s?ee|ee\s?(?:\((?:[^()]|\([^()]{0,40}\)){1,120}\)\s?)?(?:[=:]|of|is|was)?\s?\d{1,3}(?:\.\d{1,3})?\s?%)(?:\s|(?=\())(?:(?:\((?:[^()]|\([^()]{0,40}\)){1,120}\)\s?)?(?:\((?![^()]{0,80}\d\s?[%:]))?(?:before(?!\sand\safter)|prior\sto)(?![A-Za-z])(?:(?!\s(?:and|to|but|then)\s(?:[A-Za-z]{1,12}\s){0,3}[<≤>≥]?\s?\d)[^(),;.→⟶⇒]){0,80}(?:\)|\((?!(?:[^()]|\([^()]{0,40}\)){0,120}\d\s?%\s?ee|(?:(?:[^()]|\([^()]{0,40}\)){0,120}[^A-Za-z()])?[ed]\.?\s?r\b)(?=(?:[^()]|\([^()]{0,40}\)){0,120}(?:HPLC|SFC|GC|[Cc]hiral|OD-?H|mL\/min))(?:[^()]|\([^()]{0,40}\)){1,120}\))?|\((?:of\s)?(?:the\s)?(?:starting\smaterial|precursor)\)|of\s(?:the\s)?(?:recovered\s)?(?:starting\smaterial|precursor)(?![A-Za-z])|(?:in\s)?(?:the\s)?(?:starting\smaterial|precursor)(?=\s{0,4}(?:[),;.→⟶⇒]|$)))/gi;
/** Another material's ee or er with how it was measured, "94% ee (Chiralpak AD-H) in starting material", "er 96:4 (SFC) in the recovered starting material". */
const ANOTHER_MEASURED = /(?:(?:[<≤>≥]\s?)?\d{1,3}(?:\.\d{1,3})?\s?(?:%\s?ee|:\s?\d{1,3}(?:\.\d{1,3})?\s?[ed]\.?\s?r\.?)|(?:ee|[ed]r|[ed]\.\s?r\.)\s?[=:]?\s?\d{1,3}(?:\.\d{1,3})?\s?(?:%|:\s?\d{1,3}(?:\.\d{1,3})?))\s?(?:\((?:[^()]|\([^()]{0,40}\)){1,80}\)|\[[^[\]]{1,80}\])\s?(?:in|of|for)\s(?:the\s)?(?:recovered\s)?(?:starting\smaterial|precursor)(?:\s(?:compound\s)?(?:\((?:±|\d{0,2}[RS](?:,\s?\d{0,2}[RS]){0,4})\)-|rac-)?\(?S?\d{1,3}[a-z]{0,2}['′]?\)?)?(?=\s?(?:$|[,;.)]))/gi;
/** Whether a part of a text gives a ratio or an ee with its label. */
const GIVES_SELECTIVITY = /(?:\d\s?:\s?\d|%).*?(?:[^A-Za-z.](?:[ed]r|ee|de)(?![A-Za-z])|[ed]\.\s?[er]\.)|(?:[^A-Za-z.](?:[ed]r|ee|de)|[ed]\.\s?[er]\.)\s?[=:]?\s?[<≤>≥]?\s?\d/;
/** A clause that names a procedure, a catalyst, a column or an amount before its brackets, or whose brackets start with the yield: they are the compound's own, "using GP2 (90%, 95% ee)", "from 50 mg of 2a (90%, 97:3 er)". */
const ITS_OWN_RESULT = /\(\s?(?:[<≤>≥~]\s?)?\d{1,3}(?:\.\d{1,3})?\s?%(?!\s?(?:ee|de)(?![A-Za-z]))|\b(?:GP|general|procedure|method|conditions|cat(?:alyst|\.)|ligand|column|chiralcel|chiralpak|mol\s?%)(?![A-Za-z])/i;
/** A text with what it says of another material's ee, er or dr blanked out, those parts, and where each starts. */
function withoutAnother(textIn: string): { text: string; parts: string[]; at: number[] } {
  const found: { part: string; at: number }[] = [];
  // (each part as it was printed; an arrow read as → has as many characters)
  const blank = (p: string, at: number): string => { found.push({ part: textIn.slice(at, at + p.length).trim(), at }); return ' '.repeat(p.length); };
  // (what a value was measured from stays after it, "dr 20:1 (from crude NMR)")
  const out = arrowsRead(textIn).replace(OF_ANOTHER, (p, at: number, all: string) => (METHOD_NOTE.test(p) && /\d\s?$/.test(all.slice(Math.max(0, at - 2), at)) ? p : /\d\s?:\s?\d|%/.test(p) ? blank(p, at) : ' '.repeat(p.length)))
    .replace(ANOTHER_MEASURED, blank)
    // (a bracket opened or closed round more than this part stays)
    .replace(BEFORE_NOW, (p, at: number) => {
      const open = p.startsWith('(') && !p.endsWith(')') ? 1 : 0, close = p.endsWith(')') && p.split('(').length < p.split(')').length ? 1 : 0;
      return p.slice(0, open) + blank(p.slice(open, p.length - close), at + open) + p.slice(p.length - close);
    })
    .replace(OF_ANOTHER_CLAUSE, (p, at: number) => (GIVES_SELECTIVITY.test(p) && !ITS_OWN_RESULT.test(p) ? blank(p, at) : p));
  return { text: out, parts: found.map((f) => f.part), at: found.map((f) => f.at) };
}

/**
 * The parts of a text about a compound's selectivity that no box took: a second dr, "99% de", "5:1 rr", "er not
 * determined"; with `inYield`, a ratio with no label as well. They are kept as text, not dropped. (Several ee or er that
 * differ are told by eeDiffer, and the whole text is kept.)
 */
function unreadSelectivity(textIn: string, values: Values, inYield: boolean): string[] {
  // (what `selectivity` lists itself is left out: of another compound, and two ratios with one label)
  const listed = inYield ? unclearRatios(textIn) : '', listedAt = listed ? textIn.indexOf(listed) : -1;
  const text = selectivityText(withoutAnother(textIn).text), dr = drSpans(text, String(values.dr?.value ?? ''));
  const read = blanked(text, [...eeSpans(text), ...dr.value, ...dr.method]);
  const out: string[] = [];
  let past = 0;
  // (split at commas and semicolons, but not in a number, "5,5:1", or in brackets that hold none, "20:1 dr (isolated)", and at the ends of sentences)
  for (const m of text.matchAll(/(?:\([^(),;]{0,60}\)|\d,(?=\d)|[^,;])+/g)) {
    let at = m.index;
    for (const part of m[0].split(/(?=\. [A-Z\d<>])/)) {
      const left = read.slice(at, at + part.length), from = at;
      at += part.length;
      if (from < past) continue;
      if (!search(inYield ? SELECTIVITY : OTHER_SELECTIVITY, left) && !(inYield && /\d\s?:\s?\d/.test(left))) continue;
      // (only what was not read, where that is a value of its own: the "5:1 rr" of "10:1 dr 5:1 rr")
      const rest = strip(left, ' ,;.)(');
      let own = strip(part, ' ,;.');
      if (/^[<≤>≥]?\s?\d/.test(rest)) own = strip(part.slice(left.length - left.trimStart().length, left.trimEnd().length), ' ,;.');
      if ((own.match(/\(/g)?.length ?? 0) < (own.match(/\)/g)?.length ?? 0)) own = own.replace(/\)$/, '');
      // (cut in a bracket: kept to the bracket's end, and with the value after it where the label has none yet, "ee (HPLC, AD-H), −94% (S,S) major")
      const start = text.indexOf(own, from), open = own.indexOf('(');
      if (open >= 0 && start >= from && (own.match(/\(/g)?.length ?? 0) > (own.match(/\)/g)?.length ?? 0)) {
        const [inside, end] = paren(text.slice(start + open), 0);
        if (inside && !/\s{3}/.test(inside)) {
          let to = start + open + end;
          if (!/\d/.test(own.slice(0, open))) to += /^\s?,?\s?[<≤>≥]?\s?[-−–]?\s?\d{1,3}(?:\.\d{1,3})?\s?%(?:\s?\([^()]{0,20}\))?[^,;.()%]{0,40}/.exec(read.slice(to))?.[0].length ?? 0;
          own = strip(text.slice(start, to), ' ,;.');
          past = to;
        }
      }
      if (listed.includes(own) && from < listedAt + listed.length && at > listedAt) continue;
      // ("99% de" is in the yield's note already)
      if (!String(values.yield?.note ?? '').includes(own) || !search(OTHER_SELECTIVITY, own)) out.push(own);
    }
  }
  return out;
}

/** The dr printed beside an ee or er, "94% ee, 5:1 dr (NMR)", as a value of its own: not one a sentence speaks of, "from the 5:1 dr mixture". */
function drBeside(textIn: string): Values | null {
  const text = selectivityText(oneSpace(textIn)), read = blanked(text, eeSpans(text));
  // (brackets with a comma are kept whole when they only say how it was measured, "(NMR, crude sample)": no other ratio, ee taken out or dr in them)
  for (const m of read.matchAll(/(?:\((?![^();]{0,120}(?:\d\s?:\s?\d|\s{3}|[\s(,]d\.?\s?r(?![A-Za-z])))[^();]{0,120}\)|\([^(),;]{0,60}\)|\d,(?=\d)|[^,;])+/g)) {
    if (!/d\.?\s?r/.test(m[0])) continue;
    const { value, left } = readDr(m[0].trim());
    if (value.value && !left) return value;
  }
  return null;
}

/** Words of a sentence about how an ee was measured. */
const EE_METHOD = rx('\\b(?:HPLC|SFC|GC|chiral\\w*|column|nm|flow|detect\\w*|elut\\w*|major|minor|retention|enantiomer\\w*|isocratic|ee|er|hexanes?|heptane)\\b|\\bt\\s?_?\\{?R(?![aeiou])|λ|e\\.\\s?[er]\\.', 'i');
/** Words that are about the measurement too, unless the sentence says what was done with the compound: "Stored at room temperature.", "Dried under reduced pressure for 10 min.". */
const EE_SETTING = /\b(?:min|temp\w*|pressure)\b/i;
const DONE_WITH_IT = /\b(?:stored?|kept|dried|stirred|heated|cooled|warmed|refluxed|sonicated|concentrated|evaporated|distilled|recrystalli[sz]ed|stable|reaction|room temperature|reduced pressure)\b/i;
/** A retention time's symbol; "rt" is room temperature. */
const RETENTION = /\bRt\b|\bRT(?=\s?[=:]\s?\d)/;
const saysHow = (t: string): boolean => search(EE_METHOD, t) !== null || RETENTION.test(t) || (EE_SETTING.test(t) && !DONE_WITH_IT.test(t));
/** Elements (and "medium", "equilibrium") whose names end like a cation's: an "iridium complex" or a "selenium derivative" is neutral, a sodium or lithium compound a salt. */
const ELEMENT_IUM = /(?:\b|(?:organo|di|bi|aryl|alkyl|phenyl|benzyl|methyl|ethyl|butyl|vinyl|silyl|fluoro))(?:beryllium|alumini?um|scandium|titanium|vanadium|chromium|gallium|germanium|selenium|yttrium|zirconium|niobium|technetium|ruthenium|rhodium|palladium|cadmium|indium|tellurium|hafnium|rhenium|osmium|iridium|thallium|cerium|praseodymium|neodymium|samarium|europium|gadolinium|terbium|dysprosium|holmium|erbium|thulium|ytterbium|lutetium|thorium|uranium|deuterium|tritium|medium|equilibrium)\b/gi;
/** An anion in a name, "iridium(III) hexafluorophosphate", "ruthenium(II) chloride", "iridium(III) PF6": right after the metal, or one no neutral compound's name ends with (not the "amide" of a "selenium-containing amide"). */
const NAMED_ANION = /(?:ium|\((?:0|[IV]{1,4})\)|\]) [\w(),'′’[\]-]{0,60}(?:ate|ide|ite)\b|hexafluoro(?:phosphate|antimonate|arsenate)\b|(?:borate|perchlorate)\b(?! ester)|\b(?:PF6|BF4|SbF6|AsF6|BArF\w*|OTf|NTf2|ClO4)\b|\]\s?(?:PF6|BF4|SbF6|OTf|NTf2|ClO4|Cl|Br|I)/;
/** A permanent cation whose name doesn't end like one, with its counterion and maybe its deuterium count: "choline chloride-d9", "deuterium-labeled acetylcholine bromide"; phosphocholine is a zwitterion. */
const namesCation = (name: string): boolean => {
  if (!/(?:choline|viologen|paraquat|diquat|thiamine)\b|\btri\w*(?:selen|tellur)ium\b/i.test(name.replace(/phosph\w*choline/gi, ''))) return false;
  // (up to its counterion; after that, the labels: "choline chloride-trimethyl-d9", "choline iodide-13C", "choline chloride-d9 (99% D)")
  const m = /^.*?(?:ide|ate)\b(?! \w)/i.exec(name.trim().slice(0, 300).replace(/hydro(?=chloride|bromide)/gi, '')), rest = m ? name.trim().slice(0, 300).replace(/hydro(?=chloride|bromide)/gi, '').slice(m[0].length) : '';
  return !!m && ENDS_COUNTERION.test(m[0]) && (!rest || /d_?\{?\d|1[35]_?\}?[CN]/i.test(rest) || /^\W*$/.test(rest));
};
/** Those of them whose compounds are no salts of a cation of theirs. */
const NO_CATION = /^[a-z]*?(?:selenium|tellurium|germanium|deuterium|tritium|medium|equilibrium)$/i;
/** A name that ends with a common counterion. */
const ENDS_COUNTERION = /(?:^|[\s(])(?:mono|di|tri|tetra|bis\(?)?(?:chloride|bromide|iodide|fluoride|cyanide|azide|(?:thio|iso|isothio)?cyanate|(?:trifluoro)?acetate|benzoate|formate|propionate|pivalate|(?:hydrogen)?(?:carbonate|sulfate|phosphate)|oxalate|nitrate|triflate|tosylate|mesylate|(?:trifluoromethane|methane|(?:p-|4-)?toluene)sulfonate|triflimide|bistriflimide|triflimidate|hydroxide|perchlorate|perrhenate|tetraphenylborate|tetrafluoroborate|hexafluoro(?:phosphate|antimonate|arsenate))\)?(?: (?:(?:hemi|sesqui|mono|di|tri|tetra|penta|hexa|hepta|octa|nona|deca)?hydrate|\(?(?:\d{1,2}|[1-9]\/\d)(?::\d{1,2}|[- ]?hydrate)\)?)|\s?[·•∙⋅]\s?(?:\d{0,2}|x|n)\s?H[2₂]O)?(?: \(?\d{1,3}[a-z]?\)?)?[.,]?$/i;
/** Metals without a name in -ium, right before words that end with a counterion: "copper bis(phenanthroline) chloride", "zinc acetate dihydrate"; not a "tributyltin chloride". */
const OTHER_METAL = /(?:^|[\s)\]-])(?:chromium|manganese|iron|cobalt|nickel|copper|zinc|molybdenum|silver|tungsten|platinum|gold)(?:\s?\((?:0|[IV]{1,4})\))?\s/i;
/** What says that such a name is no salt's: a group bonded to the metal ("phenyl zinc bromide") or to what looks like the anion ("copper complex with ethyl acetate"), or a metal that is no part of the compound ("copper mediated aryl fluoride", "gold standard"). */
const NO_METAL_SALT = /\bcomplex(?:es)? of\b|\b(?:compound|optimi[sz]ation|standard|nano[a-z]{1,12}|free|mediated|cataly[a-z]{1,6}|promoted|surface)\b|yl(?:ic)? (?:zinc|copper|gold|silver|platinum|nickel|iron|cobalt)|(?:yl(?:ic)?|yne) \S{1,40}(?: \(?\d{1,3}[a-z]?\)?)?[.,]?$/i;
/** The same with words between, after the metal's oxidation state: "ruthenium(II) tris(2,2′-bipyridine) acetate", not an "iridium(III) complex of an amide"; with none, or after "complex with", a common counterion at the end: "ruthenium tris(bipyridine) chloride". */
const anionLater = (name: string): boolean => {
  // (the "allyl chloride" of "palladium(II) complex of allyl chloride" is a ligand, and an "aryl fluoride" made with palladium has none of it)
  if (!NO_METAL_SALT.test(name) && ENDS_COUNTERION.test(name.trim()) && [...name.matchAll(ELEMENT_IUM)].some((m) => !NO_CATION.test(m[0]) && /[\s(]/.test(name[m.index + m[0].length] ?? ''))) return true;
  const after = /\((?:0|[IV]{1,4})\)([^;]{0,120})/.exec(name)?.[1] ?? '';
  return !/\bcomplex (?:of|with)\b/i.test(after) && after.split(/\s/).some((w) => /(?:ate|ide|ite)\)?[.,]?$/i.test(w) && (!/(?:am|im)ide\)?[.,]?$/i.test(w) || /sul(?:f|ph)onyl\)imide|trifl[a-z]{0,8}imide|\(trifluoromethane\)sul(?:f|ph)onimide/i.test(w)));
};
/** Whether a compound's name is a salt's: "salt", a cation's name ("triethylammonium"), or a complex's metal with an anion. */
const namesSalt = (name: string): boolean => (OTHER_METAL.test(name) && !NO_METAL_SALT.test(name) && ENDS_COUNTERION.test(name.trim())) || search(rx('ium\\b|\\bsalt\\b', 'i'), NAMED_ANION.test(name) || anionLater(name) ? name : name.replace(ELEMENT_IUM, '')) !== null;
/** A person's title before its point, "(Dr. Example)"; "10:1 dr." ends a sentence. */
const PERSON = /(?:^|[\s(])(?:Dr|Prof|Mrs?|Ms)$/;
/** An abbreviation at a sentence's end, whose point ends no sentence. */
const ABBREVIATED = /(?:^|[\s(])(?:[ed]\.(?:\s?[er])?|ca|approx|temp|conc|no|vs|i\.\s?d|i)$|\((?:[^()]{0,8}\s)?(?:det|ref|lit|e\.\s?g)$/i;
/** The sentences of an ee's text. */
function sentencesOf(piece: string): string[] {
  const out: string[] = [];
  for (const part of piece.split('. ')) {
    const last = out[out.length - 1];
    if (last !== undefined && (!/^(?:[A-Z\d<>(]|t\s?_?\{?R)/.test(part) || ABBREVIATED.test(last.slice(-12)) || PERSON.test(last.slice(-12)))) out[out.length - 1] = `${last}. ${part}`;
    else out.push(part);
  }
  return out;
}
/** The words a sentence with such a value is made of, beside its ions, formulas and numbers. */
const VALUE_WORDS = new Set("the for and was were with calc calcd calc'd calculated theor theoretical requires required expected found observed obsd measured exact accurate monoisotopic molecular mass masses value ion peak adduct formula anal analysis elemental error tof orbitrap positive negative mode ppm sodium potassium ammonium".split(' '));
/** How a sentence that gives such a value starts: "Found 120.0572 (1.7 ppm).", "Found: C, 79.90", "Calcd for C8H8O". */
const VALUE_START = /^(?:(?:Also|And)\s)?(?:[Ff]ound|[Oo]bs(?:erve)?d|[Mm]easured|[Cc]alc(?:ulate|['’])?d?|[Aa]nal)[.\s:,]{1,3}(?:for\s(?=\S*\d)|C[,\s:]{1,2}\d|m\/z|[[(]\d?M|[A-Z][a-z]?_?\{?\d|\d{2,4}\.\d{3})/;
/** The sentences after a mass, analysis or CCDC number that say anything but its values: "The reaction requires 1.5 equivalents of base.", not "Found 120.0572." */
const saidAfter = (piece: string): string[] => sentencesOf(piece).slice(1).filter((t) => /[a-z]{3}/.test(t) && !/CCDC/i.test(t) && !VALUE_START.test(t) && (!/\d|[[(]M\b/.test(t) || (t.match(/[A-Za-z'’]*[a-z]{3}[a-z]*/g) ?? []).some((w) => !VALUE_WORDS.has(w.toLowerCase().replace('’', "'")))));
/** The first words of the next value, left at the end of this one: "The" of "The enantiomeric excess was", "Specific" of "Specific rotation". */
const LEADS_ON = /([.;]\s?)(?:(?:(?:The|All|Its|Chiral|Specific|Optical|rotation|Analytical|TLC|NMR|HPLC|SFC|GC)\s?){1,4}|\{1H\})$/i;
/** Whether a sentence, or a part of one up to a semicolon, gives the compound's purity, "Purity 98% by GC", not the ee by another name ("enantiomeric purity") nor retention times. */
const isPurity = (t: string): boolean => /\bpurity\b/i.test(t) && !/\b(?:enantio\w*|optical|chiral|peak)\s+purity\b|\b(?:ee|er)\b|\bt\s?_?\{?R(?![aeiou])/i.test(t);
/** The sentences after an ee's own, each in its parts that give a purity and the rest. */
const afterEe = (piece: string): { purity: string[]; rest: string }[] => sentencesOf(piece).slice(1).map((t) => {
  const parts = t.split('; ');
  return { purity: parts.filter(isPurity), rest: parts.filter((p) => !isPurity(p)).join('; ') };
});
/**
 * The er or ee, or the dr (`dr`), "after", with its label, where only the one before has it, the nearest before it: "er = 90:10 before
 * recrystallization, 97:3 after", "ee 90% before, 97% after"; and the text without that value.
 */
function laterRatio({ text, parts, at }: { text: string; parts: string[]; at: number[] }, dr = false): { labelled: string; text: string; after: string } | null {
  if (!parts.length) return null;
  const m = /(?:^|[,;(→⟶⇒]|\b(?:and|but|then|to))\s*([<≤>≥]?\s?\d{1,3}(?:\.\d{1,3})?(?:\s?(?::|to)\s?\d{1,3}(?:\.\d{1,3})?|\s?%))\s(?:after|thereafter)(?![A-Za-z]|\srecovery)/.exec(text);
  if (!m) return null;
  let label: string | undefined, from = -1;
  parts.forEach((p, k) => {
    const own = /(?:^|[^A-Za-z.])([ed]r|ee|[ed]\.\s?r\.)(?![A-Za-z])/i.exec(p)?.[1];
    if (own && at[k] > from && at[k] <= m.index) { label = own; from = at[k]; }
  });
  if (!label || /^d/i.test(label) !== dr || /^ee/i.test(label) !== m[1].endsWith('%')) return null;
  const end = m.index + m[0].length;
  // (a yield after it, "72% after chromatography (isolated yield)")
  if (!dr && m[1].endsWith('%') && /^[^,;.\d(]{0,60}\(\s?(?:(?:isolated|overall|combined|total|crude) ){0,2}yield(?:[\s,;:](?![^()]*%)[^()]{0,40})?\)/i.test(text.slice(end, end + 90))) return null;
  return { labelled: `${label} ${m[1].trim().replace(/\s?to\s?/, ':')}`, text: `${text.slice(0, m.index)}${' '.repeat(m[0].length)}${text.slice(end)}`, after: text.slice(end) };
}
/** What a dr's text may say after its value when an earlier one is named: "after recrystallization (NMR)". */
const AFTER_ONLY = /^\.?\s?(?:after|thereafter)(?:\s[A-Za-z]{1,20}){0,3}(?:\s?\(([^()\d:]{1,60})\))?\.?$/;
/** The dr a text gives now, with what else it says: not the one before; the last one's label may stand with the first only, "6:1 dr before recrystallization, 10:1 after (NMR).". */
function drNow(own: { text: string; parts: string[]; at: number[] }): { value: Values; left: string } {
  const read = readDr(rstrip(own.text, ' ;,')), later = read.value.value ? null : laterRatio(own, true);
  if (later) {
    // (a sentence after it is none of its words: "10:1 after. Product decomposed.")
    const dot = [...later.after.matchAll(/\.\s+(?=[A-Z])/g)].find((m) => !ABBREVIATED.test(later.after.slice(0, m.index).slice(-12)))?.index ?? -1, others = dot < 0 ? '' : strip(later.after.slice(dot), ' ,;.');
    const value = parseDr(later.labelled), left = strip(dot < 0 ? later.text : later.text.slice(0, later.text.length - later.after.length + dot), ' ,;.'), after = AFTER_ONLY.exec(`after ${left}`);
    return after ? { value: { ...value, ...(after[1] ? { method: after[1].trim() } : {}) }, left: others } : { value, left: [left, others].filter(Boolean).join('. ') };
  }
  const after = own.parts.length ? AFTER_ONLY.exec(read.left) : null;
  return after ? { value: { ...read.value, ...(after[1] && !read.value.method ? { method: after[1].trim() } : {}) }, left: '' } : read;
}
/** An ee or er with how it was measured; a purity after it, "97:3 er. Purity 98% by GC.", is not how. */
function eeOf(piece: string, into?: ImportedCompound): Values {
  const after = afterEe(piece);
  const text = after.some((t) => t.purity.length) ? [sentencesOf(piece)[0], ...after.map((t) => t.rest)].filter(Boolean).join('. ') : piece, value = parseEe(text);
  // (an ee before recrystallization, or the starting material's, is not the compound's: "94% ee before recrystallization, 99% ee after")
  const own = value.value ? withoutAnother(text) : null;
  if (!own?.parts.length) return settledEe(value, text, into);
  const first = parseEe(own.text), got = settledEe(first, own.text, into, text);
  // (its label may stand before the earlier one only: "er = 90:10 before recrystallization, 97:3 after (HPLC, …)")
  const later = first.value ? null : laterRatio(own);
  return later ? parseEe(`${later.text}; ${later.labelled}`) : got;
}
/** The sentences after an ee that no box took ("Purity 98% by GC.", "Stored at −20 °C."): a purity always, as no box holds it. */
function eeOthers(piece: string, value: Values): string[] {
  const taken = Object.entries(value).filter(([k]) => k !== 'value').map(([, v]) => String(v));
  // (a yield in the ee's own sentence, "94% ee, 85% isolated yield": no box holds it; one in a sentence after it is in `afterEe`)
  const after = afterEe(piece), yields = [...(sentencesOf(piece)[0] ?? '').matchAll(/(?:^|[,;]\s?|\band\s|\bin\s)((?:[<≤>≥~≈]\s?)?\d{1,3}(?:\.\d{1,3})?\s?%\s(?:(?:isolated|overall|crude|combined)\s)?yield)\b/gi)].map((m) => m[1]);
  return [...yields.filter((y) => !after.some((t) => t.rest.includes(y) || t.purity.some((p) => p.includes(y)))), ...after.flatMap(({ purity, rest }) => [...purity, ...(saysHow(rest) || taken.some((v) => ratioPoints(oneSpace(rest)).includes(v)) ? [] : [rest])])]
    .filter((t) => /[\p{L}\d]/u.test(t))
    .map((t) => (/[.;]$/.test(t) ? t : t + '.'));
}

export function parseCcdc(text: string): Values {
  const m = search(rx('CCDC\\s*(?:No\\.?|number)?\\s*[:#]?\\s*(?P<v>\\d{6,8})'), text);
  return m ? { ccdc: m.group('v') } : {};
}

/** The most characters at a sentence's end read as its citation numbers ("[3-5, 12]", "3,4"). */
const CITE_REACH = 400;

/**
 * Whether the numbers at a sentence's end cite references rather than belong to it ("J. Org. Chem. 2010, 75,
 * 1234-1240", "reported in 2015"; the 3 of "in CDCl3"): of one to three digits, in brackets, or touching the text
 * before them as a superscript does. A PDF's superscript can have a space before it: read after a full stop, or a
 * word that says the data are in the literature.
 */
function citesReferences(bracketed: string | undefined, bare: string | undefined, all: string, before: string): boolean {
  if (/\d{4}/.test(bracketed ?? bare ?? '')) return false;
  if (bare === undefined) return !(/^\s*\(/.test(all) && /\d\s*$/.test(before));      // ("75 (12)": an issue number; "compound 12 [3]" cites 3)
  if (/^\s/.test(all)) return /(?:^|\s)(?!(?:vol|coll|ser|suppl|fig|eq|pt|chap|no)\.)[a-z]{3,}[.)]$/.test(before)
    || /(?:^|[\s(])(?:literature|reported|described|published|previously|before|earlier|elsewhere|reports?|refs?\.?|references?|al\.?|works?|stud(?:y|ies))$/i.test(before);
  const word = before.slice(trimEndWhere(before, (c) => !/\s/.test(c)).length);
  // (a formula's count, not a superscript: CDCl3, Pd(PPh3)4, DMSO-d6)
  if (!word.endsWith('.') && (/[A-Z][^.]*[A-Z]/.test(word) || /^[A-Z][a-z]?$/.test(word) || /-d$/.test(word))) return false;
  return /[a-z.)]$/.test(before);
}

/** [the sentence without its citation numbers, the numbers]: "…literature.3,4" → ["…literature.", ["3", "4"]]. */
export function citations(textIn: string): [string, string[]] {
  // (the text as it was given, its spaces and line breaks kept: the pattern below is only tried in its
  // last CITE_REACH characters, so a long run of spaces costs little)
  let text = textIn;
  let cites: string[] = [];
  const numbers = (spec: string): string[] => {
    const out: string[] = [];
    for (const part of split(rx('\\s*,\\s*'), spec)) {
      const r = match(rx('(\\d+)\\s*[-–]\\s*(\\d+)$'), part);
      if (r && Number(r.group(2)) - Number(r.group(1)) < 50) for (let i = Number(r.group(1)); i <= Number(r.group(2)); i++) out.push(String(i));
      else if (/^\d+$/.test(part)) out.push(part);
    }
    return out;
  };
  // (looked for in the last CITE_REACH characters: tried from each place before, a long run of
  // "1,1,1…" took seconds, and the numbers at a sentence's end are never that long)
  const m = search(rx('(?:\\s*(?:\\[|\\()\\s*(?P<a>\\d+(?:\\s*[-–,]\\s*\\d+)*)\\s*(?:\\]|\\))|\\s?(?P<b>\\d+(?:\\s*[-–,]\\s*\\d+)*))\\s*\\.?\\s*$', '',
    (m, t) => citesReferences(m.groups!.a, m.groups!.b, m[0], t.slice(Math.max(0, m.index - 40), m.index)), false), text, Math.max(0, text.length - CITE_REACH));
  if (m) {
    cites = numbers(m.group('a') ?? m.group('b')!);
    text = rstrip(text.slice(0, m.index));
  }
  text = rstrip(text, ' ;,');
  if (text && !text.endsWith('.')) text += '.';
  return [text, cites];
}

// ---------------------------------------------------------------------- one compound

/** Where the sentence of a word at `at` starts, when only a few words stand before it, "The characterization data match …"; else `at`. */
const sentenceStart = (text: string, at: number): number => at - (/[.;]\s((?:[A-Za-z]{1,20}\s){1,4})$/.exec(text.slice(Math.max(0, at - 90), at))?.[1].length ?? 0);
/** [kind, start, end] of every value in a data paragraph, in order. */
export function itemSpans(textIn: string): [string, number, number][] {
  const text = selectivityText(plainNmrHeadings(textIn));
  const starts: [number, string][] = [];
  for (const [kind, pattern] of KEYS) for (const m of finditer(pattern, text)) starts.push([kind === 'ee' ? eeStart(text, pairStart(text, m.index)) : kind === 'references' ? sentenceStart(text, m.index) : m.index, kind]);
  for (const m of finditer(OTHER_DATA, text)) starts.push([m.index, 'other']);
  starts.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  // How deep in parentheses each character is: a value inside parentheses belongs to what they follow.
  let depth = 0;
  const depths: number[] = [];
  for (const ch of text) {      // (one entry per UTF-16 unit, as JS indexes strings)
    if (ch === '(') depth++;
    for (let k = 0; k < ch.length; k++) depths.push(depth);
    if (ch === ')' && depth > 0) depth--;
  }
  // one start per place; an "ee" start inside an HPLC description belongs to it
  const merged: [number, string][] = [];
  /** Where what is no ee begins. */
  const others = starts.filter(([pos, kind]) => kind !== 'ee' && !depths[pos]).map(([pos]) => pos);
  for (const [pos, kind] of starts) {
    if (depths[pos] > 0) continue;
    if (merged.length && pos - merged[merged.length - 1][0] < 3) continue;
    const before = merged[merged.length - 1];
    if (before && kind === 'ee' && before[1] === 'ee') continue;
    // (a mass or UV spectrum after an NMR report or IR bands is no part of them; elsewhere the value before it says what to do with it)
    if (kind === 'other' && !(before && ['nmr', 'ir', 'other'].includes(before[1]))) continue;
    // (the method of "Purity by HPLC: 99%", and the "νmax" of "IR (neat): νmax 3028")
    if (before && ((kind === 'ee' && before[1] === 'other' && /^[HUS]/.test(text[pos]) && /^(?:HPLC\s)?purity[^.;:,\d%]*$/i.test(text.slice(before[0], pos))
      // (one with an ee, "Purity by HPLC: 99% (98% ee)", is the ee's)
      && !/(?:\b(?:ee|er|dr|t_?R|Chiral\w*|Daicel|Lux)\b|\be\.\s?[er]\.)/i.test(text.slice(pos, others.find((x) => x > pos) ?? text.length))) || (kind === 'other' && before[1] !== 'nmr' && /[νṽ]/.test(text[pos]) && ((before[1] === 'ir' && !/^[^:;=\d]{0,20}(?:Raman|UV)/i.test(text.slice(pos, pos + 30))) || !/\d{3}/.test(text.slice(before[0], pos)))))) continue;
    merged.push([pos, kind]);
  }
  return merged.map(([pos, kind], i) => [kind, pos, i + 1 < merged.length ? merged[i + 1][0] : text.length]);
}

const LABEL_START = rx("^[A-Z][A-Za-z ,'′-]{1,40}:\\s*");

/** Whether a paragraph is (mostly) characterisation data. */
export function isData(text: string): boolean {
  const own = itemSpans(text).slice(0, 1);
  if (own.length && own[0][1] === 0) return true;     // it starts with a value
  const body = sub(LABEL_START, '', text);              // "Major isomer: …"
  if ((match(STATE, body) && body.length < 400) || match(YIELD_WORD, body)) return true;
  const spans = itemSpans(body);
  if (!spans.length) return false;
  if (spans[0][1] <= 3) return true;
  const covered = spans.reduce((s, [, a, b]) => s + (b - a), 0);
  return covered > 0.6 * body.length;
}

/** What a piece is compared by with the text as printed: "er (97 to 3)" and "er =97:3" are one, whatever the order. */
const sameRatio = (t: string): string => [...t.toLowerCase().replace(/(\d),(?=\d)/g, '$1.').replace(/(\d\s*)(?:to|\/)(?=\s*\d)/g, '$1').replace(/\b(?:of|is|was)\b|\b[sr]\s?[/:]\s?[sr]\b|[\s()[\]=,:;]/g, '')].sort().join('');
/**
 * The piece `own`, read at `at`, as it stands in the text as printed, `raw`. The two are as long as each other, but a ratio
 * read as "97:3" stands a few characters from its "97 to 3": the shortest run of words and marks near it that says the same.
 */
function asPrinted(raw: string, at: number, own: string): string {
  if (raw.startsWith(own, at)) return own;
  const from = Math.max(0, at - 12), near = raw.slice(from, at + own.length + 12), want = sameRatio(own);
  const starts = [...near.matchAll(/[^\s]/g)].map((m) => m.index).filter((k) => k <= 24 && (k === 0 || !/[\w.,]/.test(near[k - 1]) || !/\w/.test(near[k])));
  let best = '';
  // bounded: at most 24 starts, each over ends within 24 characters of the piece's length
  // (a longer piece is a paragraph nothing was read of: its ends are at spaces)
  if (own.length <= 400) for (const a of starts) for (let b = Math.max(a + 1, a + own.length - 12); b <= Math.min(near.length, a + own.length + 12); b++) {
    if ((best && b - a >= best.length) || (/^(?:\d|\.\d)/.test(near.slice(b, b + 2)) && /\d/.test(near[b - 1])) || sameRatio(near.slice(a, b)) !== want) continue;
    best = near.slice(a, b);
    // (its brackets whole)
    if (/^[^([]*[)\]]/.test(best) && /[([]/.test(near[a - 1] ?? '')) best = near[a - 1] + best;
    if (/[([][^)\]]*$/.test(best) && /[)\]]/.test(near[b] ?? '')) best += near[b];
  }
  if (best) return best.trim();
  // (a ratio read before its label's brackets moves them further: "er (90:10, hexanes/iPrOH) was determined to be 97:3")
  if (own && raw.slice(Math.max(0, at - 60), at + own.length + 60).includes(own)) return own;
  let a = at, b = at + own.length;
  while (a > 0 && raw[a - 1] !== ' ' && raw[a] !== ' ') a--;
  while (b < raw.length && raw[b] !== ' ' && raw[b - 1] !== ' ') b++;
  return raw.slice(a, b).trim();
}

/** Sort one data paragraph's values into the compound's fields (as printed); what is not recognized goes into `into.unrecognised`. `before`: the procedure before it in its paragraph. */
export function parseData(textIn: string, into: ImportedCompound, before = ''): void {
  const values = into.values;
  // (spaces a PDF puts inside parentheses: "7.47 ( d, J = 8.5 Hz, 2H )")
  const raw = sub(rx('\\(\\s+'), '(', sub(rx('\\s+\\)'), ')', cleanSpace(plainNmrHeadings(withoutOuterSquares(textIn)))));
  // (an er or ee in brackets after a dr is a value of its own, "10:1 dr (97:3 er)", "10:1 dr (94% ee)", but not another isomer's, "10:1 dr (75:25 er) for the minor diastereomer"; as many characters)
  const text = ratioPoints(plainRatios(valuesFirst(decimalPoints(raw)))).replace(/(\d\s?(?:dr|d\.\s?r\.)|(?:dr|d\.\s?r\.)\s?[=:]?\s?[<≤>≥]?\s?\d{1,3}(?:\.\d{1,3})?\s?:\s?\d{1,3})(\s{1,8})[([](\s{0,8}(?:[<≤>≥]?\s?\d{1,3}(?:\.\d{1,3})?\s?(?:%\s?(?:ee|e\.\s?e\.)|:\s?\d{1,3}(?:\.\d{1,3})?\s?(?:er|e\.\s?r\.))|(?:er|e\.\s?r\.)\s?[=:]?\s?\d{1,3}(?:\.\d{1,3})?\s?:\s?\d{1,3}(?:\.\d{1,3})?)\s{0,8})(?:,?\s?major(?:\s(?:isomer|diastereomer))?\s?)?[)\]](?!\s{0,3}[,(]?\s{0,3}(?:(?:for|of|in|as)\s)?(?:the\s|a\s|its\s)?(?:minor|other|second|starting|SM|recovered|before)\b)/g, (w: string, a: string, sp: string, value: string) => `${a},${sp}${value}`.padEnd(w.length)), kept = into.unrecognised.length;
  const spans = itemSpans(text);
  const prefix = spans.length ? text.slice(0, spans[0][1]) : text;
  let labelNext = '';
  // The text before the first value: a physical state with mass and yield, a label.
  let rest = strip(prefix);
  if (rest) {
    let lm = match(rx("^(?P<label>[A-Z][A-Za-z ,'′-]{1,40}):\\s*(?P<rest>.*)$"), rest);
    if (lm && !match(STATE, rest)) { labelNext = lm.group('label')!; rest = strip(lm.group('rest')!); }
    const sm = match(STATE, rest);
    const ym = match(YIELD_WORD, rest);
    if (sm) {
      setState(into, sm.group('state')!, sm.group('inside') ?? '');
      // (an ee or er there that couldn't be read is shown, not lost: "(45 mg, 90%, er not determined)")
      keepUnread(into, sm.group('inside') ?? '');
      rest = strip(rest.slice(sm.end));
    } else if (ym) {
      const got = insideValues(ym.group('inside')!);
      if (Object.keys(got).length) {
        const y = (values.yield ??= {});
        for (const [k, v] of Object.entries(got)) if (!(k in y)) y[k] = v;
        rest = '';
      }
      selectivity(into, ym.group('inside')!);
      keepUnread(into, ym.group('inside')!);
    }
    if (rest) {
      lm = search(LABEL_BEFORE, rest);
      if (lm && spans.length && (spans[0][0] === 'nmr' || !lm.group('label')!.includes('('))) { labelNext = lm.group('label')!; rest = strip(rest.slice(0, lm.index)); }
    }
    // ("10:1 dr (NMR), 97:3 er.": a dr alone before the first value)
    // ("6:1 dr before recrystallization, 10:1 dr after.": the one before is kept as text)
    const own = withoutAnother(rest), dr = 'dr' in values ? null : drNow(own);
    if (dr?.value.value && !dr.left) { values.dr = dr.value; pushAll(into.unrecognised, own.parts); }
    else {
      // ("10:1 dr. The minor isomer decomposes.": the sentence after it is kept as text)
      // (not where what follows names another ratio, "3:1 dr. After recrystallization, 20:1 dr.", or has another dr further on, "the dr was 20:1": which is the compound's is for the person to say)
      const all = strip(rest), head = /^[^.]{0,80}(?:\.\d[^.]{0,80}){0,4}\bd\.\s?r\.(?=\s[A-Z])/.exec(all)?.[0] ?? sentencesOf(all)[0], after = lstrip(all.slice(head.length), ' .');
      const first = after && !('dr' in values) && !spans.some(([kind]) => kind === 'dr') && !/\d\s?:\s?\d|(?:^|[^A-Za-z])(?:dr|d\.\s?r\.|ratio|diastereo[a-z]{0,20})(?![A-Za-z])/i.test(after) ? withoutAnother(head) : null, alone = first && drNow(first);
      if (first && alone?.value.value && !alone.left) { values.dr = alone.value; pushAll(into.unrecognised, [...first.parts, after]); }
      else if (strip(rest, ' .;,')) into.unrecognised.push(strip(rest));
    }
  }
  for (const [k, [kind, start, end]] of spans.entries()) {
    let piece = strip(text.slice(start, end));
    const alone = kind === 'hrms' || kind === 'ea' || kind === 'xray';
    if (k + 1 < spans.length && (alone || kind === 'mp')) piece = piece.replace(LEADS_ON, '$1');
    // A label for the next value written at the end of this one ("…; minor isomer:")
    let nextLabel = '';
    const lm = search(LABEL_BEFORE, piece);
    // (one with brackets, "Minor rotamer (25 °C):", only before an NMR report: "TLC (hexanes): Rf" keeps its eluent)
    if (lm && kind !== 'references' && (spans[k + 1]?.[0] === 'nmr' || !lm.group('label')!.includes('('))) { nextLabel = lm.group('label')!; piece = rstrip(piece.slice(0, lm.index)); }
    piece = rstrip(piece, ' ;,');
    // ("…; lit. [α]D20 −12.5": a rotation that can be the literature's is left for the person to put in)
    const maybeCited = kind === 'rotation' && (isPublished(before + text.slice(0, start)) || PUBLISHED.test(/^[^\]]{0,20}\][^(+−–-]{0,40}/.exec(piece)?.[0] ?? ''));
    if (maybeCited && !into.values.rotation && !into.warnings.includes(ROTATION_CITED)) into.warnings.push(ROTATION_CITED);
    // ("Lit.: 99% ee", "Starting material: 99% ee": another's value is listed)
    const isOthers = kind === 'ee' && !into.values.ee && (BEFORE_OTHERS.test(text.slice(Math.max(0, start - 100), start)) || /\blit\b[^\]]{0,90}$/i.test(text.slice(Math.max(0, start - 100), start)));
    if (isOthers) into.warnings.push(OTHERS_EE);
    if ((maybeCited || isOthers || !parseItem(kind, piece, into, labelNext)) && piece) {
      into.unrecognised.push(piece);
      if (kind === 'rotation' && !maybeCited && !into.values.rotation && /\d/.test(piece) && !into.warnings.includes(ROTATION_UNREAD)) into.warnings.push(ROTATION_UNREAD);
    }
    else if (alone) pushAll(into.unrecognised, saidAfter(piece));
    labelNext = nextLabel;
  }
  // (kept as printed: "5,5:1", not as it was read, 5.5:1)
  if (text !== raw) {
    let from = 0;
    into.unrecognised = into.unrecognised.map((t, k) => {
      const own = t.replace(/\.$/, ''), after = k < kept ? -1 : text.indexOf(own, from), at = k < kept || after >= 0 ? after : text.indexOf(own);
      if (at < 0) return k < kept ? t : t.replace(/\s+\)/g, ')');
      from = at;
      const printed = asPrinted(raw, at, own);
      return printed + (printed.endsWith('.') ? '' : t.slice(own.length));
    });
  }
}

/** Keep, as text, what the text of a yield's brackets says of the selectivity and no box took. */
function keepUnread(into: ImportedCompound, inside: string): void {
  const mass = into.values.yield?.mass ? null : UNCLEAR_MASS.exec(inside);
  if (mass) into.unrecognised.push(mass[0]);
  const percent = into.values.yield?.percent ? null : UNCLEAR_PERCENT.exec(inside);
  if (percent) into.unrecognised.push(percent[0]);
  if (into.values.ee && eeDiffer(withoutAnother(inside).text)) into.unrecognised.push(strip(inside));
  else pushAll(into.unrecognised, unreadSelectivity(inside, into.values, true));
}

function setState(into: ImportedCompound, state: string, inside: string): void {
  const values = into.values;
  if (!('physical_state' in values)) values.physical_state = { text: cleanState(state) };
  const got = insideValues(inside);
  if (Object.keys(got).length) {
    const y = (values.yield ??= {});
    for (const [k, v] of Object.entries(got)) if (!(k in y)) y[k] = v;
  }
  selectivity(into, inside);
}

/** The ee or er and the dr printed with a yield ("45 mg (90%, 97:3 er, 10:1 dr)"), where there is none yet; gives the ee. */
function selectivity(into: ImportedCompound, textIn: string): string {
  // (a dr or er of what it was made from is not its own: "94% ee (from 10:1 dr starting material)")
  const { text, parts } = withoutAnother(textIn);
  pushAll(into.unrecognised, parts);
  const values = into.values, unclear = unclearRatios(text);
  if (unclear) into.unrecognised.push(unclear);
  // (the yield before it is no ee)
  const said = parseEe(text), ee = settledEe(said, text.replace(/^[^%]{0,80}\d\s?%(?!\s?(?:ee|e\.\s?e|\())/, ''), into, textIn).value;
  if (ee && !('ee' in values)) values.ee = { value: ee };
  // (an ee or er beside that of another time, "90% ee (99% after recrystallization)": listed, as no box takes it)
  const unsettled = !ee && !('ee' in values) ? /(?:[<≤>≥]\s?)?\d{1,3}(?:\.\d{1,3})?(?:\s?%)?(?:\s?[:/]\s?\d{1,3}(?:\.\d{1,3})?|\sand\s\d{1,3})?\s?(?:%\s?ee|er)\b(?:\s?\([^()]{0,120}\))?[^,()]{0,80}/.exec(text) : null;
  if (unsettled) into.unrecognised.push(strip(unsettled[0], ' ,;.'));
  const dr = parseDr(text);
  if (dr.value && !('dr' in values)) values.dr = dr;
  if (said.value && !ee && !unsettled && !('ee' in values)) into.unrecognised.push(strip(textIn));
  return ee ?? '';
}

const PARSERS: Record<string, (t: string) => Values> = { ir: parseIr, rf: parseRf, mp: parseMp, rotation: parseRotation, ea: parseEa, ee: parseEe, dr: parseDr, xray: parseCcdc };

/** The text each rotation read was printed as, to be kept as text when another one takes the field. */
const rotationText = new WeakMap<object, string>();

/** A ratio of another time that has no label: "97:3 before recrystallization". */
const NO_LABEL_BEFORE = /\b\d{1,3}(?:\.\d{1,3})?(?:\s?:\s?|\sto\s)\d{1,3}(?:\.\d{1,3})?\s(?:before(?!\sand\safter)|prior\sto)(?![A-Za-z])[^.,;()]{0,80}/gi;
/** An ee or er item's values. */
function eeItem(piece: string, value: Values, into: ImportedCompound): boolean {
  const had = into.values.ee;
  if (!Object.keys(value).length) return false;
  // (the ee or er printed with the yield, then how it was measured: the HPLC line fills in the rest)
  if (had) {
    // (one of them may say which way round the er is, "3:97 er (S/R)", and the other not)
    const both = fullerEr(String(had.value ?? ''), String(value.value ?? ''));
    if (both) had.value = value.value = both;
    if (Object.entries(value).some(([k, v]) => k in had && had[k] !== v)) return false;
    Object.assign(had, value);
  } else into.values.ee = value;
  // (an ee or er that couldn't be read is shown with the unrecognized text, and so is one with a second ee or er, of the other diastereomer)
  const own = withoutAnother(piece);
  if (eeDiffer(own.text) || (!value.value && search(rx('\\b(?:ee|er)\\b|\\be\\.\\s?[re]\\.|enantiomeric', 'i'), piece))) into.unrecognised.push(piece);
  // (the eluent has no reader: the line that tells it is shown)
  else if (tellsEluent(subToDigits(own.text), value)) into.unrecognised.push(piece);
  // (an earlier ratio with no label is listed by itself: "94% ee; 97:3 before recrystallization")
  else pushAll(into.unrecognised, [...own.text.matchAll(NO_LABEL_BEFORE)].map((m) => m[0].trim()));
  return true;
}

function parseItem(kind: string, pieceIn: string, into: ImportedCompound, labelIn: string): boolean {
  let piece = pieceIn;
  const values = into.values;
  if (kind === 'yield') {
    const [got, state, more] = parseYield(piece);
    if (!Object.keys(got).length && !state) return false;
    if (Object.keys(got).length) {
      const y = (values.yield ??= {});
      for (const [k, v] of Object.entries(got)) if (!(k in y)) y[k] = v;
    }
    if (state && !('physical_state' in values)) values.physical_state = { text: cleanState(state) };
    // (the ee or er printed with it: "Yield: 45 mg (90%, 97:3 er)")
    const had = into.unrecognised.length, ee = selectivity(into, piece);
    // (the words of a dr's method, "10:1 dr (NMR)", are read)
    // (nor are those of an earlier er, "97:3 er before recrystallization, 99:1 er after", which is listed by itself)
    const now = more ? withoutAnother(piece).text.replace(/((?:[^A-Za-z.](?:[ed]r|ee)|[ed]\.\s?r\.)\s)(?:after|thereafter)(?=\s?[),;.])/g, '$1') : '';
    // (an amount that may be read two ways, "1,250 mg", "81,55%", is listed too)
    if (UNCLEAR_MASS.test(piece) || UNCLEAR_PERCENT.test(piece) || (more && parseYield(blanked(now, drSpans(now, String(values.dr?.value ?? '')).method))[2]) || (ee && eeDiffer(withoutAnother(piece).text))) {
      // (kept, to print by hand; a part of it listed already is in it)
      for (let k = into.unrecognised.length - 1; k >= had; k--) if (piece.includes(into.unrecognised[k])) into.unrecognised.splice(k, 1);
      into.unrecognised.push(piece.endsWith('.') ? piece : piece + '.');
    }
    else pushAll(into.unrecognised, unreadSelectivity(piece, values, true));
    return true;
  }
  if (kind === 'nmr') {
    // "1H NMR: (500 MHz, …)" → "1H NMR (500 MHz, …)"
    piece = sub(rx('^(.{0,25}?NMR)\\s*:\\s*'), '\\1 ', piece);
    let report = piece.endsWith('.') ? piece : piece + '.';
    if (report.slice(-2, -1) === '.') report = report.slice(0, -1);
    let label = strip(labelIn);
    // A label is printed in the report's conditions: a short description only (not counting its brackets); a sentence is kept as text.
    if (label && (label.replace(/\s?\(.*/, '').length > 30 || search(rx('\\b(?:is|are|was|were|be|been)\\b'), label))) {
      into.unrecognised.push(label + ':');
      label = '';
    } else if (label && isUpper(label[0]) && isLower(label.slice(1, 2))) label = label[0].toLowerCase() + label.slice(1);
    (values.nmr ??= []).push({ id: newId('r'), nucleus: nucleusOf(piece), label, text: report });
    return true;
  }
  if (kind === 'hrms') {
    piece = ionAfterCalcd(piece);
    let [value, calcd, printed] = parseHrms(piece);
    // (two hyphens typed for one minus, C10H13O2-- 165.0921: the m/z tells)
    if (/²−$/.test(printed) && calcd && /[A-Za-z0-9\])]--(?!-)/.test(piece) && !mFormula(printed.slice(0, -2), '[M]2−', calcd)) [value, calcd, printed] = parseHrms(piece.replace(/--/g, '-'));
    let formula = printed;
    // (a metal's complex printed as an ion with its groups in brackets, [Fe(CN)6]4−, is M itself, with no H added or lost)
    const line = subToDigits(piece);
    // (nothing in the name, such as iridium, makes one printed with its proton a salt)
    const plainM = protonated(line) && !/\bhydrid[eo]|\bsalt\b|(?:phosph|bor|trifl|nitr|perchlor)ate\b/i.test(into.name);
    const complexIon = (COMPLEX_ION.test(line) || complexFormula(line)) && hasMetal(printed);
    // (a negative ion of an "iridium complex" is that of a neutral compound, as with no charge printed)
    const ofSalt = (sign: string) => !plainM && (complexIon || (chargedByGroups(line, sign, charges, into.name, HALVES.test(piece)) && !(sign === '−' && baseOnBoron(line, into.name))) || /\bate\b/i.test(into.name) || (sign === '−' ? namesSalt(into.name) : namesCation(into.name) || /ium\b|\bsalt\b/i.test(into.name.replace(ELEMENT_IUM, (m) => (NO_CATION.test(m) ? '' : m)))));
    const charges = Number(superToPlain(/([⁰¹²³⁴⁵⁶⁷⁸⁹]{1,2})[+\-−]$/.exec(printed)?.[1] ?? '')) || 1;
    const shown = (f: string) => chem.hillFormula(chem.labeledFormula(f)).replace(/\d/g, (d) => String.fromCharCode(0x2080 + Number(d)));
    // (a formula alone can't tell a protonated compound from a quaternary ion, so it is said)
    // (and is settled by the structure or the name when they are known, else asked after the import: hrms-evidence.ts)
    const calcAt = piece.search(/calc/i), calcEnd = calcd ? piece.indexOf(calcd, Math.max(0, calcAt)) + calcd.length : 0;
    const doubt = (why: string, readings: Reading[], more: Partial<AdductDoubt> = {}): void => {
      const minus = '-−'.includes((formula ?? '').slice(-1) || 'x'), plus = (formula ?? '').endsWith('+');
      into.adduct_doubt = { why, readings, ion: rstrip(rstrip(formula ?? '', '+-−'), SUP_DIGITS), sign: minus ? -1 : plus ? 1 : 0, calcd: calcd ?? '', text: piece,
        mark: calcAt >= 0 && calcEnd > calcAt ? piece.slice(calcAt, calcEnd) : calcd || piece, warnings: into.warnings.slice(said).filter((w) => /^HRMS: (?:no adduct is printed|the formula printed)/.test(w)), ...more };
    };
    const said = into.warnings.length, isByDot = adductByDot.has(value), isAdductPrinted = !!value.adduct && !isByDot;
    const reading = (adduct: string, f: string, note: string): Reading => ({ label: chem.adductDisplay(adduct), note, set: { adduct, formula: f } });
    const shownM = (t: string): string => { const at = t.search(/[+\-⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]/); return at < 0 ? shown(t) : shown(t.slice(0, at)) + plainToSuper(t.slice(at)).replace('+', '⁺').replace('-', '⁻'); };
    const warnQuaternary = (bare: string) => {
      const either = maybeQuaternary(bare, charges, into.name);
      if (!either) return;
      const q = charges > 1 ? '²⁺' : '⁺', took = charges > 1 ? '[M+2H]²⁺' : '[M+H]⁺', ion = shown(bare) + q;
      into.warnings.push(`HRMS: no adduct is printed, and the ion ${ion} can be ${took} of the ${either[0]} ${shown(value.formula!)} or ${either[1]}, [M]${q}. ${took} was taken; if the compound is a salt of such an ion, change the adduct to [M]${q} and the formula to ${ion}.`);
      doubt('No adduct is printed', [reading(value.adduct!, value.formula!, `M is the ${either[0]} ${shown(value.formula!)}`), reading(charges > 1 ? '[M]2+' : '[M]+', plainOf(bare) + (charges > 1 ? '²⁺' : '+'), `M is ${either[1]}, ${ion}`)]);
    };
    const plainOf = (bare: string): string => chem.hillFormula(chem.labeledFormula(bare));
    if (!value.found && !calcd) return false;
    // (isotope labels that only name a natural peak, unless the name or line says it is labeled)
    const labeled = saysLabeled(into.name, line), natural: string[] = [], kept: string[] = [];
    if ('hrms' in values) return false;          // (a second HRMS: kept as text)
    let f: string;
    // (electron ionization with no adduct printed gives the radical cation, M⁺•: an empty adduct would be read as
    // [M+H]+, printed so and with a protonated calculated mass beside an EI measurement)
    // (EI read as an HRMS item's ionization is: "EI", "GC-EI", "HREIMS", "electron ionization"…; fields.ts eiIonization)
    const ion = value.ionization ?? '';
    // (a negative ion said so, "EI−", "negative", "NI", or a formula printed with a minus, C6F6−; "EI-70 eV" is no sign)
    const signed = trimEndChars(formula ?? '', '•·').slice(-1);
    const negative = negativeIonization(ion) || (!!signed && '-−'.includes(signed));
    // (a negative EI ion, said so or printed with its charge, C6F6−, is the radical anion, M⁻•, the electron
    // taken on, as an HRMS item with no adduct is read (fields.ts defaultAdduct); only a formula printed with a
    // plus, against the ionization, is left to the formula below)
    if (!value.adduct && charges === 1 && eiIonization(ion)) {
      if (!negative) value.adduct = '[M]+•';
      else if (signed !== '+') value.adduct = '[M]−•';
    }
    // (negative-mode electrospray with no ion printed is [M−H]−, as an HRMS item with no adduct is read: fields.ts defaultAdduct)
    // (a salt's anion is [M]−, as with its charge printed below; and "[M]" printed is not [M−H]−)
    if (!value.adduct && charges === 1 && !'+-−'.includes(signed || 'x') && negativeEsi(ion) && !/\[\s?M\s?\]/.test(piece)) {
      if (formula && namesSalt(into.name)) formula += '−';
      else value.adduct = '[M−H]−';
    }
    // ("[M]" printed with no charge is the ion as it is, [M]−: with none typed it would be read as [M−H]−)
    if (!value.adduct && charges === 1 && !'+-−'.includes(signed || 'x') && negativeEsi(ion) && /\[\s?M\s?\](?!\s?(?:\d\s?)?[+\-−–⁺⁻])/.test(piece)
      // (not where the mass found is a proton less than the one printed)
      && !(value.found && calcd && Math.abs(Number(value.found) - Number(calcd)) > 0.5)) value.adduct = '[M]−';
    if (!value.adduct && formula && '+-−'.includes(formula.slice(-1))) {
      // Only the ion's formula, no adduct: a salt's cation is [M]+ with M charged; anything else was protonated (or took Na).
      const sign = '-−'.includes(formula.slice(-1)) ? '−' : '+';
      if (charges > 1) {
        // (an ion of two charges or more, C10H16N2²⁺: as many protons on or off, or M's own charge for a salt or electron ionization)
        const bare = rstrip(rstrip(formula, '+-−'), SUP_DIGITS), own = `[M]${charges}${sign}`;
        const tries = eiIonization(ion) || ofSalt(sign) ? [own] : [`[M${sign}${charges}H]${charges}${sign}`, own];
        for (const adduct of tries) {
          const g = mFormula(bare, adduct, calcd, { labeled, natural: [], kept: [] });
          if (!g || (adduct !== own && g === chem.hillFormula(chem.labeledFormula(bare)))) continue;
          value.adduct = adduct;
          value.formula = mFormula(bare, adduct, calcd, { labeled, natural, kept }) + (adduct === own && !eiIonization(ion) ? `${plainToSuper(String(charges))}${sign === '+' ? '⁺' : '⁻'}` : '');
          break;
        }
        if (value.adduct === '[M+2H]2+') warnQuaternary(bare);
      } else if (ofSalt(sign)) {
        value.adduct = `[M]${sign}`;
        const g = mFormula(formula, value.adduct, calcd, { labeled, natural, kept });
        if (g) value.formula = g + (sign === '+' ? '+' : '-');
      } else {
        const bare = rstrip(formula, '+-−');
        // ([M+H]+ always fits the calculated m/z, since M is worked out from the ion: an ion with
        // sodium, potassium or lithium in it is tried as that metal's adduct first, as C8H8NaO2+ is
        // the [M+Na]+ of C8H8O2 rather than the [M+H]+ of C8H7NaO2; both fit, so a warning says so
        // and the adduct can be changed by hand, for a compound that is itself a sodium salt)
        let ionCounts: chem.Counts = new Map();
        try { ionCounts = chem.labeledFormula(bare); } catch { /* (read below as before) */ }
        const metals = ['[M+Na]+', '[M+K]+', '[M+Li]+'].filter((a) => ionCounts.has(a.slice(3, -2)));
        const tries = sign === '+' ? [...metals, ...['[M+H]+', '[M+Na]+', '[M+K]+', '[M]+'].filter((a) => !metals.includes(a))] : ['[M−H]−', '[M+Cl]−', '[M+HCOO]−', '[M]−'];
        // (a boronic acid or its ester with the solvent's hydroxide or methoxide on its boron)
        const base = sign === '−' && chargedByGroups(line, sign, charges, into.name) ? baseOnBoron(line, into.name) : '';
        if (base) tries.unshift(`[M+${base}]−`);
        for (const adduct of tries) {
          const g = mFormula(bare, adduct, calcd, { labeled, natural: [], kept: [] });
          if (g && (adduct.startsWith('[M]') || chem.hillFormula(chem.labeledFormula(bare)) !== g)) { value.adduct = adduct; value.formula = mFormula(bare, adduct, calcd, { labeled, natural, kept }); break; }
        }
        if (value.adduct === '[M+H]+') warnQuaternary(bare);
        if (base && value.adduct === tries[0]) {
          into.warnings.push(`HRMS: no adduct is printed, and the ion ${shown(bare)}⁻ was read as [M+${base.replace('3', '₃').replace('C2H5', 'C₂H₅')}]⁻ of ${shown(value.formula!)}. If the compound is a salt of this borate ion itself, change the adduct to [M]⁻ and the formula to ${shown(bare)}⁻.`);
          doubt('No adduct is printed', [reading(value.adduct, value.formula!, `M is the boron compound ${shown(value.formula!)}`), reading('[M]−', plainOf(bare) + '-', `M is the borate ion itself, ${shown(bare)}⁻`)]);
        }
        const protonated = tries.find((a) => a.includes('+H]'))!;
        // (only a fit that takes the H off: with no calculated value the printed formula itself is
        // accepted as M, which is no [M+H]+ of anything, as for C2F3NaO2+ with no H)
        let other = metals.includes(value.adduct) ? mFormula(bare, protonated, calcd) : '';
        if (other && other === chem.hillFormula(chem.labeledFormula(bare))) other = '';
        if (other) {
          into.warnings.push(`HRMS: no adduct is printed, and the ion ${formula} fits both ${value.adduct} of ${value.formula} and ${protonated} of ${other}. ${value.adduct} was taken; change the adduct if the compound itself holds the metal.`);
          doubt('No adduct is printed', [reading(value.adduct!, value.formula!, `M is ${shown(value.formula!)}, which took on ${value.adduct!.slice(3, -2)}⁺`), reading(protonated, other, `M is ${shown(other)}, which holds the metal`)]);
        }
      }
      f = value.formula ?? '';
    } else f = mFormula(formula, value.adduct ?? '', calcd, { labeled, natural, kept });
    if (f) {
      value.formula = f;
      // (said, so a labeled compound read as the natural one can be put right)
      if (natural.length) {
        const named = natural.map((k) => k.replace(/^(\d+)/, (d) => plainToSuper(d))).join(', ');
        into.warnings.push(`HRMS: ${formula.replace(/[+\-−]$/, '')} was read as the ${named} peak of the natural compound, ${f.replace(/[+\-−]$/, '')}. If the compound is labeled, add the label to its formula or name.`);
      }
      if (kept.length) {
        const named = kept.map((k) => k.replace(/^(\d+)/, (d) => plainToSuper(d))).join(', ');
        into.warnings.push(`HRMS: ${f.replace(/[+\-−]$/, '')} is taken as ${named}-labeled, as printed. If the m/z is the natural compound's ${named} peak, take the label off its formula.`);
      }
    } else if (formula && calcd && value.adduct) {
      into.warnings.push(`HRMS: the formula printed (${formula}) does not give the calculated m/z printed (${calcd}) for ${value.adduct}; check which is wrong. No formula was taken from it.`);
    } else if (formula && calcd) {
      const told = formula.replace(/(\[\d+)|\d/g, (d, label?: string) => (label ? d : String.fromCharCode(0x2080 + Number(d))));
      into.warnings.push(`HRMS: no adduct is printed, ${/[+\-−]$/.test(formula) ? `and no usual one gives the calculated m/z printed (${calcd}) from the formula printed (${told}), so no formula was taken` : `so the formula printed (${told}) was not taken`}. Set the formula and the adduct by hand.`);
    }
    into.hrms_calcd = calcd;
    // (the usual reading of an ion's formula, or the one its ionization gives)
    if (!isAdductPrinted && !into.adduct_doubt) doubt('No adduct is printed', !value.adduct ? [] : f ? [reading(value.adduct, f, `M is ${shownM(f)}`)] : [{ label: chem.adductDisplay(value.adduct), set: { adduct: value.adduct } }], isByDot ? { isRadical: true } : { quaternary: formula && charges === 1 ? maybeQuaternary(formula, 1, into.name)?.[1] : undefined });
    values.hrms = value;
    return true;
  }
  if (kind === 'ee') {
    // (what follows the ee in its piece, up to the next value: a dr, and sentences of their own)
    const value = eeOf(piece, into), had = values.dr, dr = drBeside(withoutAnother(sentencesOf(piece)[0]).text);
    if (!eeItem(piece, value, into)) return false;
    if (dr && !had) values.dr = dr;
    if (!eeDiffer(withoutAnother(piece).text)) pushAll(into.unrecognised, unreadSelectivity(sentencesOf(piece)[0], values, false));
    if (into.unrecognised[into.unrecognised.length - 1] !== piece) {
      const others = eeOthers(piece, value);
      for (const other of sentencesOf(piece).flatMap((t) => withoutAnother(t).parts)) if (!others.some((t) => t.includes(other))) into.unrecognised.push(other);
      pushAll(into.unrecognised, others);
    }
    return true;
  }
  if (kind in PARSERS) {
    // ("10:1 dr before recrystallization" is not what the compound has: the ratio beside it is)
    const own = kind === 'dr' ? withoutAnother(piece) : null, dr = own && drNow(own);
    const value = dr ? dr.value : PARSERS[kind](piece);
    if (kind === 'rotation' && value.value && values.rotation?.wavelength && !value.wavelength && rotationText.has(values.rotation)) {
      // (measured at several lines: the field holds the one at the D line, as before the wavelength box, and the other is kept as text)
      into.unrecognised.push(rotationText.get(values.rotation)!);
      values.rotation = value;
      return true;
    }
    if (!Object.keys(value).length) return false;
    if (kind in values) return false;
    // ("1700. The band moved on standing", "1700. A white solid", "1700. 20 mg of it": a sentence after the bands is none)
    const bands = kind === 'ir' ? String(value.bands ?? '') : '', ends = bands.search(/\.\s(?:[A-Z][a-z]|A\s[a-z]|\d{1,2}\s[a-z])/);
    if (ends > 0) { value.bands = bands.slice(0, ends); into.unrecognised.push(strip(bands.slice(ends + 1))); }
    values[kind] = value;
    // (what was read of it is kept; what no box holds is shown with the unrecognized text)
    if (own && dr) pushAll(into.unrecognised, dr.left ? [...own.parts, dr.left] : own.parts);
    if (kind === 'rf') { const { left } = readRf(piece); if (left) into.unrecognised.push(left); }
    if (kind === 'mp') { const { left } = readMp(piece); if (left) into.unrecognised.push(left); }
    if (kind === 'rotation') {
      rotationText.set(value, piece);
      const { left } = readRotation(piece);
      if (left) into.unrecognised.push(left);
    }
    return true;
  }
  if (kind === 'references') {
    const [sentence, cites] = citations(piece);
    if ('references' in values) return false;
    values.references = { text: sentence, refs: [] };
    into.cites = cites;
    return true;
  }
  return false;
}

const SENTENCE_START = rx('\\s+(?=[A-Z0-9(\\[])', '', (m, t) => m.index > 0 && /[.;]/.test(t[m.index - 1]));

/** How much of a sentence's start is looked at to tell a value there (a label, a few words and the value's name). */
const START_REACH = 400;
/** The most text read, in characters, to tell whether sentences that start as data do are (each is read with all after it; a real paragraph has one or two). */
const MOST_CHECKED = 2_000_000;

/** Where the data begin in a paragraph that starts with the procedure; 0 if it starts with data or has none. */
export function dataStart(text: string): number {
  // (the start only: reading all the rest of the paragraph at each sentence took minutes over a list
  // of thousands of names, "Smith, J. ")
  const startsWithData = (whole: string): boolean => {
    const t = whole.slice(0, START_REACH);
    const own = itemSpans(t).slice(0, 1);
    if (own.length && own[0][1] === 0) return true;
    // (a label may come first: "Both rotamers are described together: ¹H NMR …")
    const unlabeled = sub(LABEL_START, '', t);
    const first = itemSpans(unlabeled).slice(0, 1);
    return !!(match(STATE, unlabeled) || (first.length && first[0][1] <= 3));
  };
  if (startsWithData(text)) return 0;      // (the whole paragraph is data)
  let read = 0;
  for (const m of finditer(SENTENCE_START, text)) {
    const rest = text.slice(m.end), end = rest.indexOf('. ');
    if (!startsWithData(rest) && !match(YIELD_WORD, end < 0 ? rest : rest.slice(0, end))) continue;
    if (isData(rest)) return m.end;
    if ((read += rest.length) > MOST_CHECKED) break;
  }
  return 0;
}

const isPySpace = (ch: string): boolean => /^\s$/u.test(ch) && ch !== '\ufeff';

/** The runs cut at character `index` of their plain (spaces evened) text. */
export function splitRuns(runs: Run[], index: number): [Run[], Run[]] {
  const raw = runs.map((r) => r.text).join('');
  const lead = raw.length - lstrip(raw).length;
  let cleaned = 0, rawCut = raw.length, prevSpace = true;
  const body = lstrip(raw);
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (cleaned >= index && !isPySpace(ch)) { rawCut = i + lead; break; }
    if (isPySpace(ch) || '\u00a0\u2009\u202f'.includes(ch)) {
      if (!prevSpace) cleaned++;
      prevSpace = true;
    } else { cleaned++; prevSpace = false; }
  }
  const before: Run[] = [], after: Run[] = [];
  let pos = 0;
  for (const r of runs) {
    const end = pos + r.text.length;
    if (end <= rawCut) before.push(r);
    else if (pos >= rawCut) after.push(r);
    else {
      const k = rawCut - pos;
      // (both halves keep the run's look, its underline too)
      before.push(R(r.text.slice(0, k), !!r.bold, !!r.italic, r.valign ?? 'normal', !!r.underline));
      after.push(R(r.text.slice(k), !!r.bold, !!r.italic, r.valign ?? 'normal', !!r.underline));
    }
    pos = end;
  }
  return [mergeRuns(before), mergeRuns(after)];
}

const WARN_TWICE = 'The procedure text gives the physical state or yield, which were put in their fields. Printed from the fields, they would appear twice: remove them from the procedure text, or print this compound exactly as imported.';

/** One compound's block (its paragraphs after the heading) into an ImportedCompound. */
export function parseCompound(cid: string, name: string, paras: Para[]): ImportedCompound {
  const c = newCompound(cid, name, { page: paras.length ? paras[0].page : 0 });
  c.original = paras.map(paraMarkup).join('\n');
  let dataSeen = false;
  const procedure: string[] = [];
  // (a paragraph that ends "Literature data:" says whose the next one's are)
  let last = '', cited = '';
  for (const p of paras) {
    const text = paraText(p);
    if (!text) continue;
    // ("Literature data:" holds for every paragraph of the compound after it)
    if (/:\s*$/.test(last) && PUBLISHED.test(last.slice(-120))) cited = last.slice(-120);
    const led = /:\s*$/.test(last) ? last.slice(-120) : cited;
    last = text;
    if (!dataSeen) {
      const cut = dataStart(text);
      if (cut) {     // the procedure, then the data, in one paragraph
        procedure.push(runsMarkup(splitRuns(p.runs, cut)[0]));
        dataSeen = true;
        parseData(text.slice(cut), c, `${led} ${text.slice(0, cut)}`);
        continue;
      }
    }
    if (isData(text)) { dataSeen = true; parseData(text, c, led); } else if (!dataSeen) procedure.push(paraMarkup(p));
    else c.unrecognised.push(text);
  }
  c.procedure = procedure.join('\n');
  // The state, mass and yield written in the procedure when the data don't give them.
  if (!('physical_state' in c.values) || !('yield' in c.values)) {
    const plain = cleanSpace(procedure.filter((line) => strip(line)).map((line) => plainOf(parseMarkup(line)[0]?.runs ?? [])).join(' '));
    const m = search(STATE_IN_TEXT, decimalPoints(plain));
    if (m) {
      const before = Object.keys(c.values).length;
      setState(c, m.group('state')!, m.group('inside') ?? '');
      if (Object.keys(c.values).length !== before) c.warnings.push(WARN_TWICE);
    }
  }
  if ('hrms' in c.values && (c.values.hrms.found === undefined || c.values.hrms.found === null)) c.warnings.push('HRMS: no found m/z was recognized.');
  return c;
}

// ---------------------------------------------------------------------- the whole SI

interface Block {
  kind: 'gp' | 'compound' | 'other';
  head: string[];        // gp: [label, title]; compound: [name, id]; other: []
  headingPara: Para | null;
  paras: Para[];
  objects: DocObject[];
}

const NUCLEUS = /^(?:[123]H|1[01]B|13C|1[45]N|17O|19F|31P|33S|45Sc|6[35]Cu|133Cs)$/;
const ONLY_ID = rx(`${STEREO}(?P<id>${HEAD_ID})${STEREO_AFTER}\\s*[.:]`);

/** A paragraph that starts a block: [kind, head, heading runs, the rest as a paragraph or null]; ["", [], [], null] if it starts none. `series`: as for compoundHeading. */
export function splitRunIn(p: Para, series?: ReadonlySet<string>): [string, string[], Run[], Para | null] {
  const text = paraText(p);
  const wholeGp = text.length <= 200 && !rstrip(text, '.').includes('. ') ? gpHeading(text) : null;
  const [headRuns, restRuns] = boldPrefix(p.runs);
  const headText = plainOf(headRuns);
  let restPara: Para | null = null;
  if (headRuns.length && restRuns.length && plainOf(restRuns)) restPara = newPara(mergeRuns(stripLeading(restRuns, ' .:–—-')), { page: p.page, size: p.size });
  // a compound heading on its own, or run in (bold, or "Name (2a). Text…")
  let h = compoundHeading(text, series);
  if (h) return ['compound', h, p.runs, null];
  if (headRuns.length && restPara) {
    h = compoundHeading(headText, series);
    if (h) return ['compound', h, headRuns, restPara];
    // only the ID, in bold, starting the text: "**SI-01.** Acetone (56 mL, …", and "**Int-4b**: …", its colon not bold
    const onlyId = fullmatch(ONLY_ID, /^\s?:/.test(plainOf(restRuns)) ? `${headText}:` : headText);
    // (never a nucleus: "**1H:** 7.26 (s)" is data, also after a compound 1A)
    if (onlyId && capitalFits(onlyId.group('id')!, series) && !NUCLEUS.test(onlyId.group('id')!)) return ['compound', ['', onlyId.group('id')!], headRuns, restPara];
  }
  let m = match(RUN_IN, text);
  if (m && nameFits(m.group('name')!, m.group('id')!) && capitalFits(m.group('id')!, series) && m.group('name')!.length < 200) {
    const cut = text.indexOf(m.group('rest')!);
    return ['compound', [m.group('name')!, m.group('id')!], [], newPara(splitRuns(p.runs, cut)[1], { page: p.page, size: p.size })];
  }
  // a general procedure's heading
  if (wholeGp) return ['gp', wholeGp, p.runs, null];
  if (headRuns.length && restPara) {
    const g = gpHeading(headText);
    // ("**General Procedure A** was followed with …" is a sentence)
    if (g && (/[:.]$/.test(headText) || !says(plainOf(restRuns)))) return ['gp', g, headRuns, restPara];
  }
  m = match(GP, text);
  if (m) {
    const colon = match(rx('^(.{0,80}?):\\s+(?P<rest>\\S.*)$', 's'), text);
    if (colon) {
      const g = gpHeading(colon.group(1)!);
      if (g) {
        const cut = text.indexOf(colon.group('rest')!, colon.index + colon.group(1)!.length);
        return ['gp', g, [], newPara(splitRuns(p.runs, cut)[1], { page: p.page, size: p.size })];
      }
    }
  }
  return ['', [], [], null];
}

/** [page, bottom] of a PDF block's last paragraph; [0, 0] from Word. */
function endOf(blk: Block): [number, number] {
  const last = blk.paras.length ? blk.paras[blk.paras.length - 1] : blk.headingPara;
  return last && last.page ? [last.page, last.bottom] : [0, 0];
}

/** The SI's general procedures, compounds and other text. Structures, spectra and the outline come after (see their modules). */
export function analyse(paras: Para[]): ImportPlan {
  const plan = newPlan();
  const sizes = paras.filter((p) => p.size).map((p) => p.size).sort((a, b) => a - b);
  const bodySize = sizes.length ? sizes[Math.floor(sizes.length / 2)] : 0;
  const blocks: Block[] = [{ kind: 'other', head: [], headingPara: null, paras: [], objects: [] }];
  const last = (): Block => blocks[blocks.length - 1];
  let lastHeading = '', sectionForCompounds = '', compoundSeen = false;
  const allObjects: DocObject[] = [];
  const series = new Set<string>();
  for (const p of paras) {
    pushAll(allObjects, p.objects);
    const text = paraText(p);
    if (p.table || (text && search(LEADERS, text))) {     // (a table, a contents line)
      if (last().kind === 'other') last().paras.push(p);
      else blocks.push({ kind: 'other', head: [], headingPara: null, paras: [p], objects: [] });
      pushAll(last().objects, p.objects);
      continue;
    }
    if (!text) {
      pushAll(last().objects, p.objects);      // (a paragraph with only a drawing)
      if (last().kind === 'other' && p.objects.length) last().paras.push(p);   // (in the text: a figure)
      continue;
    }
    if (match(CAPTION, text)) {
      // A figure's caption ends a compound's block; the short pieces of text just before it are the figure's own.
      const blk = last();
      const moved: Para[] = [];
      while (blk.kind !== 'other' && blk.paras.length && paraText(blk.paras[blk.paras.length - 1]).length < 90
        && !isData(paraText(blk.paras[blk.paras.length - 1])) && blk.paras[blk.paras.length - 1].page === p.page && blk.paras.length > 1) {
        moved.unshift(blk.paras.pop()!);
      }
      blocks.push({ kind: 'other', head: [], headingPara: null, paras: [...moved, p], objects: [] });
      continue;
    }
    const [kind, head, , rest] = splitRunIn(p, series);
    // (a procedure's name that starts a compound's text and goes on in a sentence, or one that the SI has already, before the compound's data, is cited there: only a line formatted as a heading starts one)
    const cited = kind === 'gp' && last().kind === 'compound' && !p.heading && (!!rest || boldShare(p) < 0.8) 
      && ((!last().paras.length && goesOn(afterGpName(text))) || (!!head[0] && !last().paras.some((q) => isData(paraText(q))) && blocks.some((b) => b.kind === 'gp' && b.head[0] === head[0])));
    if (kind && !cited) {
      // The Data section's name: the heading above the first compound (or above the first GP).
      if (kind === 'compound' && !compoundSeen) {
        compoundSeen = true;
        sectionForCompounds = lastHeading || sectionForCompounds;
      } else if (!sectionForCompounds) sectionForCompounds = lastHeading;
      if (kind === 'compound') { lastHeading = ''; for (const n of capitalSeries([head[1]])) series.add(n); }
      const blk: Block = { kind: kind as Block['kind'], head, headingPara: p, paras: [], objects: [...p.objects] };
      if (rest) blk.paras.push(rest);
      blocks.push(blk);
      continue;
    }
    if (isSectionHeading(p, bodySize)) {
      lastHeading = text;
      blocks.push({ kind: 'other', head: [], headingPara: p, paras: [], objects: [...p.objects] });
      continue;
    }
    last().paras.push(p);
    pushAll(last().objects, p.objects);
  }
  plan.section_name = sectionForCompounds;
  const seenIds = new Map<string, number>();
  const compounds = blocks.filter((b) => b.kind === 'compound'), ids = ownIds(compounds.map((b) => [b.head[0], b.head[1], b.headingPara ? paraText(b.headingPara) : ''] as const));
  const idOf = new Map(compounds.map((b, k) => [b, ids[k]]));
  let gpCount = 0;
  for (const blk of blocks) {
    if (blk.kind === 'other') {
      const own = [...(blk.headingPara ? [blk.headingPara] : []), ...blk.paras];
      pushAll(plan.other, own.filter((p) => paraText(p)));
      for (const p of own) plan.sequence.push(['para', p]);
    } else if (blk.kind === 'gp') {
      gpCount++;
      const [label, title] = blk.head;
      const gp: ImportedGP = {
        key: `gp${gpCount}`, name: label ? `General Procedure ${label}` : 'General Procedure', title, text: blk.paras.map(paraMarkup).join('\n'), label,
        sentence: '', original: [blk.headingPara, ...blk.paras].filter((p): p is Para => !!p).map(paraText).join('\n'), keep: true, end: endOf(blk), glued: blk.headingPara !== null && /\bGPC\b/.test(paraText(blk.headingPara).slice(0, 40)),
      };
      plan.gps.push(gp);
      plan.sequence.push(['gp', gp]);
    } else {
      const name = blk.head[0], cid = idOf.get(blk)!;
      const c = parseCompound(cid, name, blk.paras);
      if (!blk.paras.length) c.warnings.push('No text was found for this compound.');
      if (seenIds.has(cid)) {
        c.warnings.push(`The ID ${cid} is used by another compound of this SI too.`);
        c.keep = false;
      }
      seenIds.set(cid, plan.compounds.length);
      if (blk.headingPara && !c.page) c.page = blk.headingPara.page;
      const head = blk.headingPara;
      if (head && head.page) {
        const first = blk.paras[0] ?? null;
        c.geometry = [head.page, head.bottom, first ? first.page : 0, first ? first.top : 0];
      }
      c.end = endOf(blk);
      plan.compounds.push(c);
      plan.sequence.push(['compound', c]);
      plan.own_objects.push(blk.objects);
    }
  }
  plan.objects = allObjects;
  linkGeneralProcedures(plan);
  nameUnlabeledGps(plan);
  for (const c of plan.compounds) purificationFromText(c);
  plan.body_size = bodySize;
  outline(plan, bodySize);
  if (!plan.compounds.length) {
    plan.warnings.push('No compounds were recognized. Compound headings are expected as a name followed by the ID in parentheses, e.g. “1-Phenylethan-1-ol (2a).”');
  }
  return plan;
}

function nameUnlabeledGps(plan: ImportPlan): void {
  const unlabeled = plan.gps.filter((g) => !g.label);
  if (plan.gps.length > 1 && unlabeled.length) {
    // (nor a label that a compound cites: this one is not known to be meant)
    const used = new Set([...plan.gps.map((g) => g.label), ...plan.compounds.flatMap((c) => gpCitations(c.original)).map((c) => c.label)]);
    // (A–Z, then 1, 2, 3…, as a new general procedure is named in a project)
    const marks = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ', ...Array.from({ length: unlabeled.length }, (_x, i) => String(i + 1))].filter((ch) => !used.has(ch));
    unlabeled.forEach((g, i) => { g.label = marks[i]; g.name = `General Procedure ${g.label}`; });
  }
}

// ---------------------------------------------------------------------- general procedures

const SENTENCE_END = rx('\\.\\s+(?=[A-Z0-9(*])');
// A full stop after these is not a sentence's end ("ca. 5 mL", "e.g. THF", "Fig. 2").
const ABBREVIATIONS = new Set(['ca', 'vs', 'eq', 'equiv', 'approx', 'ref', 'refs', 'e.g', 'i.e', 'cf', 'fig', 'no', 'vol', 'al', 'resp', 'conc', 'sat', 'aq', 'anhyd', 'temp']);
/** The word before `at` in `text` (letters, digits and points, from `from` on), as far as an abbreviation could reach. */
function wordBefore(text: string, from: number, at: number): string {
  let k = at;
  while (k > from && at - k < 40 && WORD_POINT.test(text[k - 1])) k--;
  return text.slice(k, at);
}

/** A procedure's text (markup) cut into sentences (not inside parentheses). */
export function sentences(markup: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0, i = 0;
  while (i < markup.length) {
    const ch = markup[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === '\n' && depth === 0) { out.push(markup.slice(start, i + 1)); start = i + 1; } else if (ch === '.' && depth === 0) {
      const m = match(SENTENCE_END, markup, i);
      if (m && !ABBREVIATIONS.has(strip(wordBefore(markup, start, i).toLowerCase(), '.'))) {
        out.push(markup.slice(start, m.end));
        start = m.end;
        i = m.end;
        continue;
      }
    }
    i++;
  }
  if (start < markup.length) out.push(markup.slice(start));
  return out.filter((s) => strip(s));
}

/** Whether a citation names `gp`, one of `gps`: by its whole label, or as "the general procedure" where it is the `onlyOne`. */
function namesGp(cited: GpCitation, gp: ImportedGP, onlyOne: boolean, gps: readonly ImportedGP[]): boolean {
  if (cited.glued && cited.label === 'C' && !gp.glued) return false;      // (gel permeation chromatography)
  if (cited.literature) return false;
  if (!cited.label) return onlyOne;
  const at = findLabel(cited.label, gps.map((g) => g.label));
  return at >= 0 && gps[at].label === gp.label;
}

export const citesGp = (sentence: string, gp: ImportedGP, onlyOne: boolean, gps: readonly ImportedGP[] = [gp]): boolean => gpCitations(sentence).some((c) => namesGp(c, gp, onlyOne, gps));

// Words (with their digits and hyphens: "4-methylphenol", "4a", "CH2Cl2" are one each), numbers ("54.1", "88%"), markup marks, spaces, single characters.
const TOKEN = /\*\*|\^\{|_\{|\}|[\p{L}\p{N}_′'-]*[\p{L}\p{Nl}\p{No}][\p{L}\p{N}_′'-]*|\p{Nd}+(?:\.\p{Nd}+|,\p{Nd}{1,3}(?=\s?(?:%|(?:[mkµμ]?g|[mµμ]?mol|[mµμ]L|equiv|h|min)(?![\p{L}\p{N}]))))?%?|\s+|./gu;

export const tokens = (text: string): string[] => text.match(TOKEN) ?? [];

/** Positions in `seq` of the tokens of `common`, in order; null if `common` is not a subsequence of `seq`. */
function alignTokens(common: string[], seq: string[]): number[] | null {
  const out: number[] = [];
  // (the first place each can have: all of them have one that way whenever they have one at all)
  for (let j = 0; j < seq.length && out.length < common.length; j++) if (seq[j] === common[out.length]) out.push(j);
  return out.length === common.length ? out : null;
}

const reversed = (s: string): string => [...s].reverse().join('');

/** The most tokens of a sentence compared with others, about 500 words: the time grows with the square of them, and with how often they repeat, and one so long is no sentence (a bracket never closed, say). */
const MOST_TOKENS = 1000;
/** From how many on they are compared by their words alone: half of the tokens are spaces, each like all the others, which made nearly all of the work. */
const LONG_TOKENS = 200;

/** The tokens that two long sentences share: their words, each with the space after it where both have one. */
function sharedWords(a: string[], b: string[]): string[] {
  const wordsOf = (l: string[]): number[] => l.flatMap((x, i) => (strip(x) ? [i] : [])), at = [wordsOf(a), wordsOf(b)];
  return matchingBlocks(at[0].map((i) => a[i]), at[1].map((j) => b[j])).flatMap(([x, y, size]) => Array.from({ length: size }, (_, k) => {
    const i = at[0][x + k], j = at[1][y + k], space = a[i + 1];
    return space !== undefined && !strip(space) && space === b[j + 1] ? [a[i], space] : [a[i]];
  }).flat());
}

/**
 * What a general procedure's sentences in several compounds share: [the template's pieces —
 * literal text and null for a blank alternately —, the blanks' values per sentence]. null if they
 * share too little to be one sentence with blanks.
 */
export function induceTemplate(texts: string[]): [(string | null)[], string[][]] | null {
  const seqs = texts.map(tokens);
  if (seqs.some((s) => s.length > MOST_TOKENS)) return null;
  let common = seqs[0];
  const avgLen = texts.reduce((s, t) => s + t.length, 0) / texts.length;
  for (const s of seqs.slice(1)) {
    common = Math.max(common.length, s.length) > LONG_TOKENS ? sharedWords(common, s) : matchingBlocks(common, s).flatMap(([a, , size]) => common.slice(a, a + size));
    // (nearly nothing in common, as the last check here asks: known before many more long ones are compared)
    if (s.length > LONG_TOKENS && common.join('').length < 0.1 * avgLen) return null;
  }
  const alignments: number[][] = [];
  for (const s of seqs) {
    const al = alignTokens(common, s);
    if (!al) return null;
    alignments.push(al);
  }
  // gaps: before common[0], between common[k] and common[k+1], after the last
  const n = common.length;
  const gapValues = seqs.map((s, i) => {
    const bounds = [-1, ...alignments[i], s.length];
    return Array.from({ length: n + 1 }, (_x, k) => s.slice(bounds[k] + 1, bounds[k + 1]).join(''));
  });
  const pieces: (string | null)[] = [];
  const values: string[][] = seqs.map(() => []);
  let literal = '';
  for (let k = 0; k <= n; k++) {
    if (gapValues.some((g) => g[k])) {
      pieces.push(pieces.length || literal ? literal : '');
      pieces.push(null);
      gapValues.forEach((g, i) => values[i].push(g[k]));
      literal = '';
    }
    if (k < n) literal += common[k];
  }
  pieces.push(literal);
  // Merge blanks separated only by a space, a hyphen or a slash (one value, cut up).
  const mergedPieces: (string | null)[] = [pieces[0]];
  const mergedValues: string[][] = seqs.map(() => []);
  let blankIndex = 0;
  let i = 1;
  while (i < pieces.length) {
    if (pieces[i] === null) {
      let vals = values.map((v) => v[blankIndex]);
      blankIndex++;
      while (i + 2 < pieces.length && pieces[i + 2] === null && fullmatch(rx('\\s*[-–/]?\\s*'), pieces[i + 1]!)) {
        const sep = pieces[i + 1]!;
        vals = vals.map((a, j) => a + sep + values[j][blankIndex]);
        blankIndex++;
        i += 2;
      }
      mergedPieces.push(null);
      vals.forEach((v, j) => mergedValues[j].push(v));
    } else mergedPieces.push(pieces[i]);
    i++;
  }
  // What every value of a blank starts or ends with is part of the sentence.
  let blank = 0;
  mergedPieces.forEach((piece, k) => {
    if (piece !== null) return;
    const vals = mergedValues.map((v) => v[blank]);
    const prefix = commonPrefix(vals);
    const suffix = reversed(commonPrefix(vals.map((v) => reversed(v.slice(prefix.length)))));
    if (prefix || suffix) {
      mergedPieces[k - 1] = (mergedPieces[k - 1] || '') + prefix;
      if (k + 1 < mergedPieces.length) mergedPieces[k + 1] = suffix + (mergedPieces[k + 1] || '');
      for (const v of mergedValues) v[blank] = v[blank].slice(prefix.length, v[blank].length - suffix.length);
    }
    blank++;
  });
  const literalLen = mergedPieces.reduce((s, p) => s + (p ? p.length : 0), 0);
  const avg = texts.reduce((s, t) => s + t.length, 0) / texts.length;
  const blanks = mergedPieces.filter((p) => p === null).length;
  if (blanks > 8 || literalLen < 0.4 * avg) return null;
  return [mergedPieces, mergedValues];
}

/** The longest start all of them share, ended at a whole word. */
export function commonPrefix(values: string[]): string {
  if (!values.length) return '';
  const first = values[0];
  let n = 0;
  while (values.every((v) => v.length > n && v[n] === first[n])) n++;
  if (n === Math.min(...values.map((v) => v.length))) return first.slice(0, n);   // (a whole value: it may end anywhere)
  // never inside a word ("4-methylphenol", "4-bromophenol" share no "4-")
  // (nor inside a number at its decimal point or comma: "1.5 mmol", "2.5 mmol" share " mmol", not ".5 mmol")
  const inNumber = (at: number): boolean => /[.,]/.test(first[at - 1]) && /\d/.test(first[at - 2] ?? '') && values.every((v) => /\d/.test(v[at] ?? ''));
  while (n && (isAlnum(first[n - 1]) || "-′'".includes(first[n - 1]) || inNumber(n))) n--;
  return first.slice(0, n);
}

/** A name for a blank of the template, and whether it is one the program fills. */
function blankName(before: string, after: string, vals: string[], comps: ImportedCompound[], used: Set<string>, around: [string, string][]): [string, boolean] {
  const stripped = vals.map((v) => strip(v.replace(/\*\*/g, '')));
  // ("on a 1.0 mmol scale" and "on a 2.0 mmol scale": only the number differs)
  if (AMOUNT_UNIT.test(after) && !used.has('scale') && isScale(before, after.replace(AMOUNT_UNIT, '')) && stripped.every((s) => amountPoints(s) && /^\d+(?:[.,]\d+)?$/.test(s))) return ['scale', true];
  // (the same digits are the compound's number or yield only where they stand for it: "{product} mmol scale" would be wrong once it is renumbered)
  if (!AMOUNT_UNIT.test(after) && stripped.every((s, i) => s === comps[i].cid && isOwnNumber(around[i].join(vals[i]), around[i][0].length + vals[i].indexOf(s), s))) return ['product', true];
  const yields = comps.map((c) => String(c.values.yield?.percent ?? ''));
  const isYield = stripped.every((_s, i) => isOwnYield(around[i][0], around[i][1].replace(/^%/, '')));
  if (isYield && ((stripped.every((s, i) => yields[i] && (s === `${yields[i]}%` || s === yields[i])) && stripped.every((s) => s.endsWith('%')))
    || (stripped.every((s, i) => yields[i] && s === yields[i]) && after.startsWith('%')))) return ['yield', true];
  let isAmount = false;
  if (stripped.every((s) => fullmatch(rx('\\d+(?:[.,]\\d+)?(?:-|\\s*)(?:mmol|µmol|μmol|mol)'), s) && amountPoints(s.split(/[\s-]|(?=[mµμ])/)[0]))) {
    if (!used.has('scale') && isScale(before, after)) return ['scale', true];
    isAmount = true;
  }
  let base = isAmount ? 'amount' : 'value';
  if (stripped.every((s) => fullmatch(rx(ID), s)) && (stripped.some((s) => /[a-z]/.test(s)) || search(rx('(?:\\(|\\*\\*)\\s*$'), before))) {
    base = used.has('starting material') ? 'starting material ID' : 'ID';
  } else if (search(rx('\\bfrom\\s*\\(?\\s*$'), before)) base = 'starting material';
  else if (match(rx('\\s*(?:mg|g)\\b'), after)) base = 'mass';
  let name = base, n = 2;
  while (used.has(name)) { name = `${base} ${n}`; n++; }
  return [name, false];
}

/** Said of compounds that cite a procedure after other sentences: its own would stand first, and turn the order of the steps round. */
const CITED_LATER = (name: string, ids: string): string => `${ids} ${ids.includes(',') ? 'cite' : 'cites'} ${name} after other sentences: the text is kept as printed and not linked to it.`;
/** A reference's raised number between a full stop and the next sentence. */
const AFTER_REFERENCE = /\.\s?\^\{[^{}]{1,40}\}\s+(?=[A-Z]|\*\*)/;
const GIVES = /\b(?:(?:to|which|and)\s(?:give|gave|afford|provide|yield|furnish|deliver|obtain)|(?:giv|afford|provid|yield|furnish|deliver)ing|gave|afforded|provided|yielded|furnished|(?:obtained|isolated)(?!\s(?:according|by|following|from|as|using|via|with)\b))/;
/** The amounts in mol, mmol or µmol a sentence names before its product: not "5 mol%", "0.1 mol/L" or "0.2 mmol mL−1"; an "L-alanine" after one is no liter. */
const startingAmounts = (text: string): RegExpMatchArray[] => [...text.slice(0, GIVES.exec(text)?.index ?? text.length).matchAll(/(\d+(?:[.,]\d+)?)[\s-]?([mµμ]?)mol(?![A-Za-z%/]|[\s-]?%|\s?\/|\sper\s|[\s·∙⋅•.]{0,2}[mµμ]?(?:L|g|dm)\s?(?:\^\{|<sup>)?[-−–⁻]\s?[1¹3³](?![,\d-])|\s[mµμ]?L(?:[\s).,;]|$))/g)];
/** The unit after an amount whose number alone differs between the compounds. */
const AMOUNT_UNIT = /^[\s-]?(mmol|[µμ]mol)(?![A-Za-z%/])/;
const SCALE_WORD = /^[\s-](?:reaction\s)?scale\b(?!\srun)/;
/** Whether an amount between two texts is called the scale: "on a 0.50 mmol scale", "on a scale of 0.50 mmol"; not in brackets with a yield, "(78% on a 5.0 mmol scale)", nor "instead of the 5 mmol scale". */
const isScale = (before: string, after: string): boolean => {
  const open = before.lastIndexOf('('), inside = open > before.lastIndexOf(')') ? before.slice(open) : '';
  return !/%|\byields?\b/.test(inside) && !/(?:[\d}]\s?%(?:\s(?:[a-z]{1,12}\s)?yield)?|\byield)\s(?:on|at|in)\s(?:an?\s)?$/.test(before) && (/\bscale(?:\sof|:)\s?$/.test(before) || (SCALE_WORD.test(after) && (/(?:\b(?:on|at|in)\s(?:an?\s)?|[(,:]\s?)$/.test(before) || !before.trim())));
};
/** "Prepared … from benzoic acid (61.0 mg, 0.50 mmol).": the one material a compound is made from, and nothing after it, so its amount is the scale too. */
const FROM_ONE = /\sfrom\s(?:(?!\s(?:and|with|using|in|or|by|via|plus|from)\s|,\s)[^;:])*\((?:[^()%]*,\s)?\d+(?:[.,]\d+)?\s?[mµμ]mol\)\.?$/;
/** Whether FROM_ONE is the only amount of a sentence, of any reagent and in any unit. */
const isFromOne = (text: string): boolean => {
  const m = FROM_ONE.exec(text), at = m ? text.lastIndexOf('(') : -1;
  // ("with the ylide prepared from …" is another reagent's)
  return !!m && !/\b(?:with|using|generated|derived|obtained)\b/.test(text.slice(0, m.index)) && !/\b(?:equiv|eq)\b/.test(text) && !/\d\s?(?:[mµμ]?(?:mol|L|g)\b|M\b|%)/.test(text.slice(0, at));
};
/** The amount before "scale" is the reaction scale, "on a 0.50 mmol scale"; any other amount is some reagent's, and which one's the words don't settle. */
const SCALE_UNSAID = (name: string): string => `The compounds made by ${name} have amounts in mmol, but none is called the scale: their Reaction scale boxes stay empty. Type them in.`;
const TOO_DIFFERENT = (name: string): string => `The compounds made by ${name} cite it in sentences too different to share one compound sentence: they keep their own text and are not linked to it.`;

/** Find each compound's sentence citing a general procedure, work out the GP's compound sentence from them, and link the compounds whose sentence fits it. */
export function linkGeneralProcedures(plan: ImportPlan): void {
  const onlyOne = plan.gps.length === 1, asPrinted = new Set<ImportedCompound>();
  for (const gp of plan.gps) {
    const users: [ImportedCompound, string][] = [], later = new Map<ImportedCompound, { procedure: string; scaled: boolean }>();
    for (const c of plan.compounds) {
      if (c.gp_key || asPrinted.has(c)) continue;
      const own = sentences(c.procedure), at = own.findIndex((s) => citesGp(s, gp, onlyOne, plan.gps));
      if (at < 0) continue;
      users.push([c, own[at]]);
      // (what stands before it can be a step in any words, "We reduced nitrobenzene with iron."; a reference's raised number hides the end of a sentence)
      if (at > 0 || own[at].split(AFTER_REFERENCE).findIndex((s) => citesGp(s, gp, onlyOne, plan.gps)) > 0) later.set(c, { procedure: c.procedure, scaled: 'scale' in c.values });
    }
    // (a compound that cites it later helps to make its sentence, as the others' sentences depend on it, and then keeps its own text)
    const unlink = (): void => {
      const cids = [...later].filter(([c]) => c.gp_key === gp.key).map(([c, had]) => {
        c.gp_key = c.gp_sentence = '';
        c.gp_values = {};
        c.procedure = had.procedure;
        if (!had.scaled) delete c.values.scale;
        asPrinted.add(c);
        return c.cid;
      });
      if (!cids.length) return;
      gp.named_by = cids;
      plan.warnings.push(CITED_LATER(gp.name, cids.join(', ')));
    };
    if (!users.length) continue;
    gp.sentence_of = users[0][0];
    const texts = users.map(([, s]) => strip(s));
    const comps = users.map(([c]) => c);
    if (users.length === 1) {
      gp.sentence = withProduct(gpPlaceholder(texts[0], gp, plan.gps), comps[0].cid);
      link(comps[0], gp, texts[0], {});
      unlink();
      continue;
    }
    const induced = induceTemplate(texts);
    if (!induced) { plan.warnings.push(TOO_DIFFERENT(gp.name)); continue; }
    const [templ, values] = induced;
    const pieces = [...templ];
    const names: string[] = [];
    const used = new Set<string>();
    let out = '';
    let blank = 0, scaleAt = -1;
    for (let k = 0; k < pieces.length; k++) {
      const piece = pieces[k];
      if (piece === null) {
        const before = out;
        const after = k + 1 < pieces.length ? pieces[k + 1] || '' : '';
        const vals = values.map((v) => v[blank]);
        const whole = (v: string[], from: number, to: number): string => { let b = templ.slice(0, from).filter((x) => x === null).length; return templ.slice(from, to).map((x) => x ?? v[b++]).join(''); };
        let [name] = blankName(before, after, vals, comps, used, values.map((v) => [whole(v, 0, k), whole(v, k + 1, templ.length)]));
        // ("a 0.2-mmol scale" is printed as it is written, and its number still goes to the box)
        if (name === 'scale' && (after.startsWith('-') || vals.some((v) => /\d(?:-|[mµμ])/.test(v)))) { for (let n = 1; n === 1 || used.has(name); n++) name = n === 1 ? 'amount' : `amount ${n}`; scaleAt = names.length; } // bounded: one more than the blanks
        const unit = name === 'scale' || scaleAt === names.length ? AMOUNT_UNIT.exec(after) : null;
        if (unit) { pieces[k + 1] = after.slice(unit[0].length); for (const v of values) v[names.length] += unit[0]; }
        if (name === 'yield' && after.startsWith('%')) pieces[k + 1] = after.slice(1);   // ({yield} gives "88%")
        used.add(name);
        names.push(name);
        out += '{' + name + '}';
        blank++;
      } else out += piece;
    }
    // Blanks the program can't name make a sentence nobody can read: with more than three, no link.
    if (names.filter((x) => x.startsWith('value')).length > 3) { plan.warnings.push(TOO_DIFFERENT(gp.name)); continue; }
    // The amount every compound's sentence calls the scale: {scale}, with each compound's Reaction scale field filled.
    let commonScale: [string, string] | null = null;
    if (!names.includes('scale') && scaleAt < 0) {
      const amounts = startingAmounts(out).filter((m) => m[2] && !/[\p{L}\p{N}_.{]$/u.test(out.slice(0, m.index!))).map((m) => ({ index: m.index!, end: m.index! + m[0].length, value: m[1], unit: `${m[2]}mol` }));
      const said = amounts.filter((m) => isScale(out.slice(0, m.index), out.slice(m.end)));
      const one = said.length === 1 ? said[0] : amounts.length === 1 && texts.every(isFromOne) ? amounts[0] : null;
      if (one && amountPoints(one.value)) {
        commonScale = [amountPoints(one.value), one.unit];
        if (/^\d+(?:\.\d+)?\s[mµ]?mol$/.test(out.slice(one.index, one.end))) out = `${out.slice(0, one.index)}{scale}${out.slice(one.end)}`;
      } else if (!said.length && texts.some((t) => startingAmounts(t).length) && comps.some((c) => !('scale' in c.values))) plan.warnings.push(SCALE_UNSAID(gp.name));
    }
    gp.sentence = gpPlaceholder(out, gp, plan.gps);
    for (const c of comps) if (commonScale && !('scale' in c.values)) c.values.scale = { value: commonScale[0], unit: commonScale[1].replaceAll('μ', 'µ') };
    comps.forEach((c, i) => {
      const own: Record<string, string> = {};
      names.forEach((name, j) => {
        const v = values[i][j];
        if (name === 'product' || name === 'yield') return;
        if (name === 'scale' || j === scaleAt) {
          const sm = fullmatch(rx('(\\d+(?:[.,]\\d+)?)(?:-|\\s*)(\\S+)'), strip(v));
          if (sm && !('scale' in c.values)) c.values.scale = { value: amountPoints(sm.group(1)!), unit: sm.group(2)!.replaceAll('μ', 'µ') };
          if (j !== scaleAt) return;
        }
        own[name] = strip(v);
      });
      link(c, gp, texts[i], own);
    });
    unlink();
  }
  // a label that no procedure here has (one from a paper, or a heading that was not recognized): said, as nothing is linked
  const unknown = new Map<string, string[]>();
  for (const c of plan.compounds) for (const { label, glued, literature } of gpCitations(c.original)) {
    if (!label || literature || (glued && !/\d/.test(label)) || findLabel(label, plan.gps.map((g) => g.label)) >= 0) continue;
    const ids = unknown.get(label) ?? [];
    if (!ids.includes(c.cid)) unknown.set(label, [...ids, c.cid]);
  }
  for (const [label, ids] of unknown) plan.warnings.push(`${ids.join(', ')} ${ids.length > 1 ? 'cite' : 'cites'} General Procedure ${label}, but no procedure with that label was found: the text is kept as printed and not linked to one.`);
}

const PURIFIED = rx('^The crude product was purified by (?P<method>[^()]+?)(?:\\s*\\((?P<inside>[^()]*(?:\\([^()]*\\)[^()]*)*)\\))?\\.$');
const PHASE = rx('^(?:SiO2|SiO₂|silica(?:\\s+gel)?|Al2O3|Al₂O₃|(?:neutral|basic|acidic)?\\s*alumina|C18|florisil|Celite)$', 'i');

/** The procedure's last sentence, when it is word for word the Purification field's automatic sentence, becomes that field. */
export function purificationFromText(c: ImportedCompound): void {
  if ('purification' in c.values) return;
  const parts = sentences(c.procedure);
  if (!parts.length) return;
  const last = strip(parts[parts.length - 1]);
  const plain = last.includes('\n') ? '' : cleanSpace(plainOf(parseMarkup(last)[0]?.runs ?? []));
  const m = match(PURIFIED, plain);
  if (!m) return;
  const value: Values = { method: strip(m.group('method')!), phase: '', eluent: '', sentence: '' };
  const inside = strip(m.group('inside') ?? '');
  if (inside) {
    const at = inside.indexOf(', ');
    const [first, rest] = at >= 0 ? [inside.slice(0, at), inside.slice(at + 2)] : [inside, ''];
    if (match(PHASE, strip(first))) { value.phase = strip(first); value.eluent = strip(rest); } else value.eluent = inside;
  }
  const t = purificationTextOf(value as Record<string, string>);
  if ((t ? `${PURIFICATION_START}${t}.` : '') !== plain) return;
  c.values.purification = value;
  c.procedure = rstrip(c.procedure.slice(0, c.procedure.lastIndexOf(parts[parts.length - 1])));
}

/** The GP's own name in its compound sentence becomes {GP}. ("GPC" names one only when its heading does.) */
function gpPlaceholder(sentence: string, gp: ImportedGP, gps: readonly ImportedGP[]): string {
  const cited = gpCitations(sentence).find((c) => c.label && namesGp(c, gp, false, gps));
  return cited ? `${sentence.slice(0, cited.index)}{GP}${cited.marks}${sentence.slice(cited.end)}` : sentence;
}

/** A compound's sentence with {product} where its number stands for it. */
function withProduct(sentence: string, cid: string): string {
  let out = '', from = 0;
  for (let at = sentence.indexOf(cid); at >= 0; at = sentence.indexOf(cid, at + 1)) {
    if (at < from || !isOwnNumber(sentence, at, cid)) continue;
    // (its bold is the number's own, in {product} too)
    const bold = sentence.slice(from, at).endsWith('**') && sentence.startsWith('**', at + cid.length) ? 2 : 0;
    out += `${sentence.slice(from, at - bold)}{product}`;
    from = at + cid.length + bold;
  }
  return out + sentence.slice(from);
}

function link(c: ImportedCompound, gp: ImportedGP, sentence: string, values: Record<string, string>): void {
  c.gp_key = gp.key;
  c.gp_values = values;
  c.gp_sentence = sentence;
  let rest = c.procedure;
  const idx = rest.indexOf(sentence);
  if (idx >= 0) rest = rest.slice(0, idx) + rest.slice(idx + sentence.length);
  c.procedure = strip(rest.replace(/[ \t]+\n/g, '\n'));
}

const LABEL = rx(`${STEREO}(?P<id>${ANY_ID})${STEREO_AFTER}`);
/** The same round an ID written as no other label is, Int-4b or s12. */
const LABEL_OF_SI = rx(`${STEREO}(?P<id>[A-Za-z]{1,4}-?\\d{1,3}[A-Za-z]{0,3}[′'″‴]*(?:-[A-Z][A-Za-z]{0,3})?)${STEREO_AFTER}`);

/** The compound ID of a structure label, without its stereo prefix or what says the same after it, or null for another text. */
function labelId(textIn: string, series?: ReadonlySet<string>): string | null {
  const text = strip(textIn), m = fullmatch(LABEL, text);
  // (an ID that the SI has with its prefix, (M)-3a beside (P)-3a: ownIds)
  const whole = text.replace(/[-‐‑–]/g, '-');
  if (m && whole !== m.group('id') && series?.has(whole)) return whole;
  if (m) return capitalFits(m.group('id')!, series) ? m.group('id')! : null;
  if (series?.has(text)) return text;
  // (only where the SI has it, or has it without the label's prime, "Int-4b′")
  const id = fullmatch(LABEL_OF_SI, text)?.group('id');
  return id && (series?.has(id) || series?.has(id.replace(/[′'″‴]+/, ''))) ? id : null;
}

/** A structure label: a compound ID (with its stereo prefix). `series`: the capitalSeries of the SI's compounds. */
export const isIdLabel = (text: string, series?: ReadonlySet<string>): boolean => labelId(text, series) !== null;

/** A structure label's compound ID without its stereo prefix ("(S)-3a" → "3a", "(S)-Int-4b" → "Int-4b"), as a compound heading's ID is. */
export const bareId = (text: string, series?: ReadonlySet<string>): string => labelId(text, series) ?? fullmatch(LABEL, strip(text))?.group('id') ?? strip(text);
