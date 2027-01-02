// The Spectra section of an SI project (SI Assistant's SPEC §13k.12, core/spectra.py): which
// spectra each compound prints, in which order, how each is set out (the section's defaults,
// then the file's own settings, then its page's), the line above it ("2 — ¹H NMR (400 MHz,
// CDCl3)"), the caption under its structure, and the sizes the journal style gives them.
// Kept in the folder exactly as SI Assistant keeps it, so either program can set them.
//
// No interface code here, so it can be tested directly.

import { elementNucleus, NUCLEI, SPECTRUM_TYPES, partText } from './fields';
import { SYMBOLS } from '../chem/elements';
import { fieldKeys, valuesOf, type Json, type SiCompound, type SiSection } from './project';
import { parseMarkup } from './markup';
import { findSolvent, formulaShaped, headerSolvent, headerWritten, namedSolvent } from './nmr';
import { reportFrequency } from '../chem/nmr/frequency';
import { plainDigits } from '../chem/nmr/peak-details';
import { fieldDef } from './fields';
import { markFloat } from './pyjson';
import { trimEndNewlines } from '../text/space-runs';
import { pushAll } from '../io/min-max';

export const PER_PAGE = [1, 2, 4] as const;
export const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
export type Corner = (typeof CORNERS)[number];
/**
 * Where the structure box goes (SI Assistant's issue #1): over the spectrum in its corner (or
 * where it was dragged), over it where it covers only blank paper (auto), or above or beside it,
 * the spectrum made smaller to leave it room.
 */
export const PLACES = ['on', 'auto', 'above', 'beside'] as const;
export type Place = (typeof PLACES)[number];
/** A new project prints two spectra on a page (SI Assistant's NEW_PROJECT_PER_PAGE; DEFAULTS keeps one, so older projects print as they did). */
export const NEW_PROJECT_PER_PAGE = 2;
/** The settings that are decimals in SI Assistant's files (written 1.0, not 1, so its files stay as it writes them). */
export const FLOAT_KEYS = ['auto_min_scale', 'struct_frame_width', 'id_size', 'struct_scale', 'spectrum_frame_width', 'caption_size', 'x', 'y'] as const;

/** How spectra are set out. The defaults reproduce SI Assistant's: one per portrait page, the header line, the structure + ID on a white box top left. */
export interface SpectrumLayout {
  per_page: 1 | 2 | 4;
  orientation: 'portrait' | 'landscape';
  header_line: boolean;
  struct_box: boolean;
  corner: Corner;
  struct_place: Place;
  /** Auto placement: make the structure smaller to fit blank space, down to `auto_min_scale`. */
  auto_shrink: boolean;
  auto_min_scale: number;
  struct_frame: boolean;
  struct_frame_color: string;
  struct_frame_width: number;
  struct_bg: string;
  /** The ID's size in points; 0 = the style's text size. */
  id_size: number;
  id_bold: boolean;
  /** 1 = the structure's own size, no larger than 1.5 × 1.1 in. */
  struct_scale: number;
  spectrum_frame: boolean;
  spectrum_frame_color: string;
  spectrum_frame_width: number;
  auto_crop: boolean;
  caption: boolean;
  caption_size: number;
  nmr_links: boolean;
  link_style: 'plain' | 'blue' | 'blue_underline';
  /** The links' color for "blue" and "blue_underline" (Chemweave's; SI Assistant's blue is #0563c1). */
  link_color: string;
  link_back: boolean;
  hrms_reports: boolean;
  /** A dragged box's centre, as fractions of the spectrum shown (a page's own settings only). */
  x?: number;
  y?: number;
  /**
   * The ID and caption moved on their own (Alt-drag), in points from their place under the
   * structure: a page's own settings, Chemweave's only (SI Assistant keeps them in place).
   */
  label_dx?: number;
  label_dy?: number;
}

export const DEFAULTS: SpectrumLayout = {
  per_page: 1, orientation: 'portrait', header_line: true, struct_box: true, corner: 'top-left',
  struct_place: 'on', auto_shrink: false, auto_min_scale: 0.5, struct_frame: false, struct_frame_color: '#000000', struct_frame_width: 0.5, struct_bg: '#ffffff',
  id_size: 0, id_bold: true, struct_scale: 1, spectrum_frame: false, spectrum_frame_color: '#000000',
  spectrum_frame_width: 0.5, auto_crop: false, caption: false, caption_size: 9,
  nmr_links: false, link_style: 'plain', link_color: '#0563c1', link_back: false, hrms_reports: false,
};
/** Settings for the whole section, never one spectrum's (the links in the PDF, the HRMS reports). */
const SECTION_ONLY = new Set(['nmr_links', 'link_style', 'link_color', 'link_back', 'hrms_reports']);
const COLOUR = /^#[0-9a-fA-F]{6}$/;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
/** A page's own place for its box (dragged) and for the ID and caption (Alt-dragged). */
export const POSITION_KEYS = ['x', 'y', 'label_dx', 'label_dy'] as const;
/** The structure size a box can be resized to (as SI Assistant's). */
export const SCALE_RANGE = [0.25, 4] as const;

/** A value checked for its setting, or undefined when it can't be used (it is then ignored, so a file edited by hand never stops a compile). */
function cleanValue(key: string, value: unknown): unknown {
  const def = (DEFAULTS as unknown as Record<string, unknown>)[key];
  const num = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (key === 'x' || key === 'y') return Number.isFinite(num) ? clamp(num, 0, 1) : undefined;
  if (key === 'label_dx' || key === 'label_dy') return Number.isFinite(num) && typeof value === 'number' ? clamp(num, -500, 500) : undefined;
  if (key === 'per_page') return PER_PAGE.includes(Math.trunc(num) as 1) && Number.isInteger(num) ? num : undefined;
  if (key === 'orientation') return value === 'portrait' || value === 'landscape' ? value : undefined;
  if (key === 'corner') return CORNERS.includes(value as Corner) ? value : undefined;
  if (key === 'struct_place') return PLACES.includes(value as Place) ? value : undefined;
  if (key === 'auto_min_scale') return Number.isFinite(num) && typeof value !== 'boolean' ? clamp(num, 0.25, 4) : undefined;
  if (key === 'link_style') return value === 'plain' || value === 'blue' || value === 'blue_underline' ? value : undefined;
  if (typeof def === 'boolean') return typeof value === 'boolean' ? value : undefined;
  if (key.endsWith('_color') || key === 'struct_bg') return typeof value === 'string' && COLOUR.test(value) ? value.toLowerCase() : undefined;
  if (!Number.isFinite(num) || typeof value === 'boolean') return undefined;
  if (key === 'struct_scale') return clamp(num, 0.25, 4);
  if (key === 'id_size') return num <= 0 ? 0 : clamp(num, 5, 24);
  if (key === 'caption_size') return clamp(num, 5, 18);
  if (key.endsWith('_width')) return clamp(num, 0.1, 5);
  return undefined;
}

/** Only the known settings with usable values. `positions`: also "x"/"y"; `spectrum`: no section-wide ones. */
export function clean(values: unknown, positions = false, spectrum = false): Partial<SpectrumLayout> {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return {};
  const v = values as Json;
  const out: Record<string, unknown> = {};
  const keys = Object.keys(DEFAULTS).filter((k) => !((spectrum || positions) && SECTION_ONLY.has(k)));
  if (positions) pushAll(keys, POSITION_KEYS);
  for (const k of keys) {
    if (!(k in v)) continue;
    const got = cleanValue(k, v[k]);
    if (got !== undefined) out[k] = got;
  }
  return out as Partial<SpectrumLayout>;
}

/** The defaults in force: SI Assistant's, then the older project settings (no Spectra section), then the section's own. */
export function sectionDefaults(section: SiSection | null, settings: Json = {}): SpectrumLayout {
  const out = { ...DEFAULTS };
  if (!section) Object.assign(out, clean({ ...(settings.spectra_per_page !== undefined ? { per_page: settings.spectra_per_page } : {}), ...(settings.structure_corner !== undefined ? { corner: settings.structure_corner } : {}) }));
  else Object.assign(out, clean((section.data as Json).defaults));
  return out;
}

/**
 * The Spectra section's "defaults" as SI Assistant writes them: every setting, in its order, the
 * decimals written as decimals (1.0), so a project saved by either program reads the same.
 */
export function defaultsJson(values: Partial<SpectrumLayout>): Json {
  const all = { ...DEFAULTS, ...clean(values) } as unknown as Json;
  const out: Json = {};
  for (const k of Object.keys(DEFAULTS)) {
    // (Chemweave's own setting, written only when it isn't the default, so the file is SI Assistant's otherwise)
    if (k === 'link_color' && all[k] === DEFAULTS.link_color) continue;
    out[k] = all[k];
  }
  for (const k of FLOAT_KEYS) if (k in out) markFloat(out, k);
  return out;
}

/** One page of a spectrum file: the defaults, the file's own settings, then the page's (with a dragged place). */
export function effective(defaults: SpectrumLayout, item: Json, page: string): SpectrumLayout {
  const out: SpectrumLayout = { ...defaults, ...clean(item.layout, false, true) };
  const pages = item.pages;
  if (pages && typeof pages === 'object' && !Array.isArray(pages)) Object.assign(out, clean((pages as Json)[page], true));
  return out;
}

const listValue = (c: SiCompound, key: string): unknown[] => {
  const v = valuesOf(c)[key];
  return Array.isArray(v) ? v : [];
};

/** The order of a compound's spectrum files set by hand ([field key, file name]), or [] for the automatic order. */
export function manualOrder(c: SiCompound): [string, string][] {
  const raw = c.data.spectra_order;
  if (!Array.isArray(raw)) return [];
  return raw.filter((e): e is unknown[] => Array.isArray(e) && e.length === 2).map((e) => [String(e[0]), String(e[1])]);
}

/** [field key, item] of everything a compound prints in the Spectra section, in order (core/spectra.spectrum_items). */
export function spectrumItems(c: SiCompound, automatic = false): [string, Json][] {
  const order = new Map<string, number>(SPECTRUM_TYPES.map((t, i) => [t, i]));
  const keys = fieldKeys(c);
  const items: [string, Json][] = keys.includes('spectra')
    ? listValue(c, 'spectra').filter((i): i is Json => !!i && typeof i === 'object' && !Array.isArray(i)).map((i) => ['spectra', i])
    : [];
  items.sort((a, b) => (order.get(String(a[1].type ?? '')) ?? order.size) - (order.get(String(b[1].type ?? '')) ?? order.size));
  const fields = Array.isArray(c.data.fields) ? (c.data.fields as Json[]) : [];
  for (const e of fields) {
    const def = fieldDef(e);
    if (!def || def.kind !== 'attachments' || def.key === 'spectra') continue;
    for (const i of listValue(c, def.key)) if (i && typeof i === 'object' && !Array.isArray(i) && (i as Json).placement === 'appendix') items.push([def.key, i as Json]);
  }
  const manual = automatic ? new Map<string, number>() : new Map(manualOrder(c).map(([k, n], i) => [`${k}\u0000${n}`, i]));
  if (manual.size) {
    const at = (t: [string, Json]) => manual.get(`${t[0]}\u0000${partText(t[1].file)}`) ?? manual.size;
    items.sort((a, b) => at(a) - at(b));
  }
  return items;
}

/** The folder a compound's attachment field keeps its files in. */
export function attachmentDir(c: SiCompound, key: string): string {
  const fields = Array.isArray(c.data.fields) ? (c.data.fields as Json[]) : [];
  const def = fields.map((e) => fieldDef(e)).find((d) => d?.key === key);
  return def?.subdir ?? (key === 'spectra' ? 'spectra' : 'files');
}

/** A spectrum file's own extension (only these are taken off: "3a.13C" ends in a nucleus, not an extension). */
const FILE_EXT = /\.(?:pdf|png|jpe?g|tiff?|gif|bmp|svg|emf|wmf|eps|jdx|dx|jcamp|mnova|csv|txt|zip|docx?|pptx?|xlsx?|cdxml|cdx)$/i;
const ELEMENT_SYMBOLS = new Set<string>(SYMBOLS.filter(Boolean));
const LISTED = new Map<string, string>(NUCLEI.map((n) => [n.toLowerCase(), n]));
const isDigit = (c: string): boolean => c >= '0' && c <= '9';
const isLetter = (c: string): boolean => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
const isLower = (c: string): boolean => c >= 'a' && c <= 'z';

/** Words a file name puts right before a nucleus or a compound's number, run on ("SI13c", "ESI13c") or after separators (written in capitals or small letters, not "Si", silicon). */
const PREFIX_WORDS = new Set(['SI', 'si', 'ESI', 'esi', 'Fig', 'fig', 'FIG']);
/** A prefix word and separators just before a number ("batch_SI_13c", "ESI-2h", "Fig 3a", "Fig.13c", "Fig. 13c"), on its own: not run on from a letter or digit (a combining accent or a letter outside the Basic Multilingual Plane too). */
const PREFIX_THEN_GAP = /(?:^|[^\p{L}\p{N}\p{M}])(?:SI|si|ESI|esi|Fig|fig|FIG)[\s._-]+$/u;

/**
 * The NMR nuclei a spectrum's file name names, the one it is most likely a spectrum of first:
 * one followed by "NMR" or a brace, then the first. A nucleus is one of NUCLEI in any case
 * ("29si"), or another isotope written as a mass and an element ("7Li NMR") when "NMR" or a brace
 * follows it. It stands on its own or is run on into a word ("3a_13Cdept", "NMR13C", "3a13C"),
 * but not into a number or a formula ("C11H13ClO", "C10H15N"). Left out (`lenient` keeps them,
 * for a file already said to be an NMR spectrum):
 * - one in braces beside another nucleus: the one decoupled ("29Si{1H}", "{1H}19F");
 * - 1H or 2H as a name's indicated hydrogen: "1H-indole", "1H-1,2,4-triazole", "2(1H)-pyridone",
 *   "1H,1H,2H,2H-perfluorooctanol";
 * - "2h" in small letters (a compound's number) unless "NMR" or a brace follows it directly or
 *   after a space;
 * - a compound's number at the start, right after "SI", or after a prefix word (SI, ESI, Fig) and
 *   separators with nothing named before it ("13c_…", "batch_SI11b_…", "SI_13c_…", "2H_…"): used
 *   only when nothing else is named. `lenient` keeps this rule after a prefix word ("batch_SI2H_13C"
 *   names no nucleus of its own), not at the very start ("2H_1H" is a 2H spectrum).
 */
export function nucleiInFileName(name: string, opts: { lenient?: boolean; isStrict?: boolean } = {}): string[] {
  // (superscript mass numbers, ²⁹Si{¹H}, as plain ones; no longer than a file name can be, so text from a project file is read quickly)
  const stem = name.replace(/^.*[\\/]/, '').replace(FILE_EXT, '').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+(?=[A-Za-z])/g, (ds) => [...ds].map((d) => String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(d))).join('')).slice(0, 255);
  const hits: { at: number; n: string; named: boolean; braced: boolean; weak: boolean }[] = [];
  for (let i = 0; i < stem.length; i++) {
    if (!isDigit(stem[i]) || (i > 0 && isDigit(stem[i - 1]))) continue;
    let j = i;
    while (j < stem.length && isDigit(stem[j])) j++;
    if (j - i > 3) continue;
    // (the letters before: a separator, a brace, a compound's letter after its number ("3a13C") or a word ("NMR13C"); not an element in a formula)
    const before = i > 0 ? stem[i - 1] : '';
    // (where the name starts, for a compound's number: the stem's start, or right after an "SI" word: "SI13c_1H", "batch_SI13c_1H")
    // (or after separators alone, "_13c_1H", or a prefix word and separators, "SI_13c_1H", "batch_ESI-13c_1H")
    // (and with nothing named before it: "13c_SI_1h" names 1H, its 13c is the compound's number)
    const gapPrefix = !hits.length && PREFIX_THEN_GAP.test(stem.slice(0, i));
    let start = i === 0 || (!hits.length && /^[\s_-]+$/.test(stem.slice(0, i))) || gapPrefix;
    // (after a prefix word: read as a compound's number even as an NMR spectrum's name, "batch_SI2H_13C";
    // at the very start, an NMR spectrum's name may still begin with its nucleus, "2H_1H")
    let afterPrefix = gapPrefix;
    // (after a formula's last element, "CHCO2H": its count, never a hydrogen nucleus; after a word, COSY13C or POCl31P, a nucleus)
    let afterFormula = false;
    if (isLetter(before)) {
      let k = i;
      while (k > 0 && isLetter(stem[k - 1])) k--;
      const run = stem.slice(k, i);
      // ("SI", Supporting Information, is a word too, though it also reads as S and I: "SI13C"; only on its
      // own, at the start or after a separator, not run on from a formula: "C6H5SI13C", "Me3si13C")
      // (any letter or digit before it, a subscript one too, "C₆H₅SI13C", is a formula's)
      const prefix = PREFIX_WORDS.has(run) && (k === 0 || !/[\p{L}\p{N}\p{M}]$/u.test(stem.slice(0, k)));
      afterFormula = !prefix && /^(?:[A-Z][a-z]?)+$/.test(run) && [...run.matchAll(/[A-Z][a-z]?/g)].every((e) => ELEMENT_SYMBOLS.has(e[0]));
      if (!(run.length >= 3 || prefix || (run.length === 1 && isLower(run) && k > 0 && isDigit(stem[k - 1])))) continue;
      if (prefix && !hits.length) { start = true; afterPrefix = true; }
    }
    for (const len of [2, 1]) {
      const el = stem.slice(j, j + len);
      if (el.length !== len || ![...el].every(isLetter)) continue;
      const listed = LISTED.get(`${stem.slice(i, j)}${el}`.toLowerCase());
      const rest = stem.slice(j + len);
      const named = /^[\s_-]*nmr/i.test(rest) || /^\s*\{/.test(rest);
      // (a mass number no smaller than the element's number of protons: "1B NMR" is compound 1B's spectrum, not a boron isotope)
      if (!listed && !(named && ELEMENT_SYMBOLS.has(el) && Number(stem.slice(i, j)) >= SYMBOLS.indexOf(el))) continue;
      // (after it: not a number; a small letter only where it starts a word, not where it makes an element of a formula: "13Cdept" but not "13ClO")
      const next = rest.charAt(0);
      if (isDigit(next)) continue;
      if (len === 1 && isLower(next) && ELEMENT_SYMBOLS.has(el.toUpperCase() + next) && !isLower(rest.charAt(1))) continue;
      // (nor a capital that is an element on its own, as in a formula: "13CO", "29SiO2"; a word's capitals are no formula: "13CDEPT", "13CCDCl3")
      if (isLetter(next) && !isLower(next) && ELEMENT_SYMBOLS.has(next) && !isLetter(rest.charAt(1))) continue;
      const n = listed ?? `${stem.slice(i, j)}${el}`;
      if (afterFormula && (n === '1H' || n === '2H')) break;
      let weak = false;
      if (!named) {
        const hydrogen = n === '1H' || n === '2H';
        // (but not 1H before another nucleus: "1H-13C", "1H,31P"; "1H,1H,2H,2H-" is indicated hydrogen all along)
        const pair = /^[-,](\d{1,3}[A-Za-z]{1,2})(?![a-z0-9])/i.exec(rest);
        const other = pair ? (LISTED.get(pair[1].toLowerCase()) ?? LISTED.get(pair[1].slice(0, -1).toLowerCase())) : undefined;
        const second = !!other && other !== '1H' && other !== '2H';
        if (!opts.lenient && hydrogen && !second && (/^-[A-Za-z0-9]/.test(rest) || rest.startsWith(',') || (before === '(' && rest.startsWith(')')))) break;
        if (!opts.lenient && len === 1 && isLower(el) && n === '2H') break;
        // (a compound's number where the name starts is used only when nothing else is named; read as an
        // NMR spectrum's name, only one after a prefix word)
        if (start && (!opts.lenient || afterPrefix) && ((len === 1 && isLower(el)) || n === '2H')) weak = true;
      }
      if (!opts.lenient && n === '2H' && isLower(el) && !/^\s*(?:nmr|\{)/i.test(rest)) break;
      hits.push({ at: i, n, named, braced: before === '{' || (before === '[' && /^\][\s_-]*\d{1,3}[A-Za-z]/.test(rest)), weak });
      break;
    }
  }
  // (a braced nucleus, decoupled, is the spectrum's own only with no plain one before it or after it: "29Si{1H}", "{1H}19F", "[1H]19F")
  const plain = hits.some((o) => !o.weak && !o.braced), strong = hits.filter((h) => !h.weak && !(h.braced && plain));
  const order = (list: typeof hits) => list.sort((p, q) => Number(q.named) - Number(p.named) || p.at - q.at).map((h) => h.n);
  // (`isStrict`: none that may be a compound's number, "1h_HRMS", or is only what was decoupled, "P31{1H}")
  if (opts.isStrict) return order(strong.filter((h) => !h.braced));
  return strong.length ? order(strong) : order(hits.filter((h) => h.weak));
}

// (each of these three starts with a compound's number and what parts it from the word after it: "3a_", "S12 ", "ABC-2-45_")
const SAID_LAST = /(?:^|[\s_-])S?\d{1,4}[a-z]{0,2}['′]?[\s_-]{1,3}([A-Za-z]{1,10})-?(\d{0,3})$/;
const LETTER_NMR = /(?:^|[\s_-])S?\d{1,4}[a-z]{0,2}['′]?[\s_-]{1,3}([A-Z][a-z]?)[\s_-]NMR(?![A-Za-z])/;
const MEASURED_LAST = /(?:^|[\s_-])S?\d{1,4}[a-z]{0,2}['′]?[\s_-]{1,3}(?:(?:LC|GC|ESI|EI|MALDI)[\s_-]?)?(?:MS|UV(?:[\s_-]?vis)?|DSC|TGA|P?XRD|EPR)$/i;
const WORD_NMR = /(?:^|[\s_-])([A-Za-z]{1,10})(?:[\s_-]?(\d{1,3}))?([\s_-]?)NMR(?![A-Za-z])/i;
const MASS_SPECTRUM = /(?:^|[^A-Za-z])(?:HR|LR)[\s_-]?(?:ESI|EI|FAB)?[\s_-]?MS(?![A-Za-z])/i;
/** A file's name without its folder, extension and the " (2)" of a second one of that name, no longer than one can be. */
const stemOf = (name: string): string => name.replace(/^.*[\\/]/, '').replace(FILE_EXT, '').slice(0, 255).replace(/\s?\(\d{1,3}\)$/, '');

/**
 * The nucleus of a spectrum whose file name doesn't write it mass first ("3a_13C", nucleiInFileName), '' for none. Only
 * where it can hardly be anything else: with NMR after it ("C13 NMR 3a", "3a_CNMR", "3a carbon NMR"; a letter apart,
 * "3a C NMR", only after a number, as "isomer B NMR" is an isomer's), or as the last word after a compound's number
 * ("3a_C13", "3a_carbon"; not "col2_F19", a fraction, nor "3a_H2"), or DEPT, a 13C experiment.
 */
export function nucleusSaid(name: string): string {
  // (what was decoupled is not the spectrum's nucleus: "P31{1H} NMR")
  const stem = stemOf(name).replace(/\s?[{[]\d{1,3}[A-Za-z]{1,2}[}\]]/g, ''), nmr = WORD_NMR.exec(stem), letter = LETTER_NMR.exec(stem), last = SAID_LAST.exec(stem);
  // (a symbol without its mass number, run on into NMR, "CNMR", or a whole word)
  if (nmr && (nmr[2] || !nmr[3] || nmr[1].length > 2)) { const n = elementNucleus(nmr[1], nmr[2]); if (n) return n; }
  if (letter && elementNucleus(letter[1]).endsWith(letter[1])) return elementNucleus(letter[1]);
  if (last && last[2] !== '2' && (last[2] || last[1].length > 2)) { const n = elementNucleus(last[1], last[2]); if (n) return n; }
  return /(?:^|[^A-Za-z])DEPT-?Q?(?![A-Za-z])/i.test(stem) ? '13C' : '';
}

/** Whether a file is named as a mass spectrum or another measurement that is no NMR spectrum: "3a_HRMS", "3a_UV-vis"; not "3a_after_UV", nor someone's initials. */
export function otherMeasurement(name: string): boolean {
  const stem = stemOf(name);
  return MASS_SPECTRUM.test(stem) || MEASURED_LAST.test(stem);
}

const isNucleus = (t: string): boolean => (NUCLEI as readonly string[]).includes(t) || /^\d+[A-Z][a-z]?$/.test(t);

/** The nucleus of an NMR spectrum ("1H"), or null for anything else (HPLC, IR, 2D NMR…). */
export function nmrNucleus(item: Json, c?: SiCompound): string | null {
  const kind = String(item.type ?? '');
  if (isNucleus(kind)) return kind;
  if (kind !== 'Other NMR') return null;
  const own = new Set<string>(SPECTRUM_TYPES);
  // (read as any name first; only when that finds nothing, as an NMR spectrum's: "2H.pdf" names its nucleus, but "2h_29Si.pdf" is compound 2h's 29Si spectrum)
  const file = String(item.file ?? '');
  const named = [...nucleiInFileName(file, { isStrict: true }), nucleusSaid(file), ...nucleiInFileName(file)].find((n) => n && !own.has(n));
  if (named) return named;
  // (then the compound's one NMR report of another nucleus, before a name read as any NMR spectrum's: "2h.pdf" of compound 2h is its own)
  if (c) {
    // (a decoupled nucleus is its own isotope, as the report's other readers take it (leadingIsotope): "29Si{1H}",
    // "²⁹Si{¹H}", "29Si-{1H}", "31P { 1H }", "29Si{1H}{31P}", "29Si{1H} NMR" are 29Si; never a 2D report's first nucleus,
    // "29Si-1H HMBC"; outside review of PR #1282)
    const found = [...new Set((fieldKeys(c).includes('nmr') ? listValue(c, 'nmr') : []).map((r) => (r && typeof r === 'object' ? oneDIsotope(String((r as Json).nucleus ?? '')) : '')))].filter((n) => n && !own.has(n) && isNucleus(n)).sort();
    if (found.length === 1) return found[0];
  }
  return nucleiInFileName(file, { lenient: true }).find((n) => !own.has(n)) ?? null;
}

/** Nuclei whose spectra are normally run in a protiated solvent: the header's solvent is not read as deuterated. */
export const PROTIATED_NUCLEI: ReadonlySet<string> = new Set(['2H']);
/** The leading isotope of a nucleus field ("2H", "2H{1H}", "²H"), else, when that is none ("", "Other NMR"), of the
 *  report's own NMR label ("2H NMR", "²H{¹H} NMR"); null when neither gives one. */
function reportIsotope(nucleus: string, text: string): string | null {
  const own = /^\s*(\d{1,3}[A-Z][a-z]?)(?![a-z])/.exec(plainDigits(nucleus)) ?? /(?:^|[^\w])(\d{1,3}[A-Z][a-z]?)\s{0,3}(?:\{[^}]{0,20}\})?[\s\-‐‑–—−]{0,3}NMR/.exec(plainDigits(text));
  return own ? own[1] : null;
}
/** The leading isotope of a nucleus field ("13C" for "13C{1H}" and "¹³C"), or '' when it has none. */
export const leadingIsotope = (nucleus: string): string => reportIsotope(nucleus, '') ?? '';
/** The isotope of a 1D nucleus field: the whole field is one isotope, with its decoupled nuclei in braces and "NMR" after
 *  it or not ("29Si" for "29Si{1H}", "²⁹Si{¹H}", "29Si-{1H}", "29Si{1H}{31P}" or "29Si{1H} NMR"), else '': a 2D report
 *  ("1H-13C HSQC", "15N HMBC", "29Si HMBC") or a dimension, never a nucleus ("2D NMR"), or "Other NMR" (outside review of
 *  PR #1315). */
function oneDIsotope(nucleus: string): string {
  const m = /^\s{0,3}(\d{1,3}[A-Z][a-z]?)(?:[\s-]{0,3}\{[^{}]{0,20}\}){0,4}(?:\s{0,3}NMR)?\s{0,3}$/.exec(plainDigits(nucleus));
  return m && !/^\d+D$/.test(m[1]) ? m[1] : '';
}
/** Whether a report is of a nucleus run in a protiated solvent: by the leading isotope of its nucleus field
 *  ("2H", "2H{1H}", "²H"), else, when that is none ("", "Other NMR"), by the report's own "2H NMR" (or "²H NMR") label. */
export function isProtiatedReport(nucleus: string, text: string): boolean {
  const own = reportIsotope(nucleus, text);
  return !!own && PROTIATED_NUCLEI.has(own);
}

/** Digits of a solvent's formula as real subscripts: after a letter or a closing bracket ("CDCl3" → "CDCl₃", "(CD3)2SO" →
 *  "(CD₃)₂SO", "DMSO-d6" → "DMSO-d₆", "[D6]DMSO" → "[D₆]DMSO"; S27 in docs/ui-style.md). Only inside a name that is a known
 *  solvent's, of one word or more ("dimethyl sulfoxide-d6"), or a word that is a formula ("CHCl3", "CH2Cl2", "Et2O",
 *  formulaShaped): the rest of what the report wrote ("AB123", "run 12") keeps its digits. */
function subscripted(t: string): string {
  const sub = (w: string) => w.replace(/([A-Za-z)\]])(\d+)/g, (_w, pre: string, d: string) => pre + [...d].map((c) => String.fromCharCode(0x2080 + Number(c))).join(''));
  const words = (part: string) => part.split(/([\s,;+/:]+)/).map((w) => (formulaShaped(w) ? sub(w) : w)).join('');
  let out = '', from = 0;
  for (let n = 0; n < 12 && from < t.length; n++) {
    const f = findSolvent(t.slice(from));
    if (!f) break;
    out += words(t.slice(from, from + f.start)) + sub(t.slice(from + f.start, from + f.end));
    from += Math.max(f.end, 1);
  }
  return out + words(t.slice(from));
}

/** The solvent read from a header whose name left the deuteration out: the deuterated solvent's name, or for CHCl3 in a
 *  mixture, "CHCl3 + D2O", the mixture with CDCl3 for it, so the co-solvent stays in the caption. */
function readMixture(head: { name: string; written: string }): string {
  if (head.name !== 'CDCl3' || !/[+/:&]|\band\b/i.test(head.written) || !/(?:^|[^A-Za-z0-9])CHCl3(?:-d)?(?![A-Za-z0-9])/i.test(head.written)) return head.name;
  return head.written.replace(/(^|[^A-Za-z0-9])CHCl3(?:-d)?(?![A-Za-z0-9])/gi, '$1CDCl3');
}

/** [frequency "400 MHz", solvent as the report writes it, with real subscripts, "CDCl₃"] from the compound's NMR report
 *  for this nucleus: one whose nucleus field is the nucleus, else one whose leading isotope is ("2H{1H}", or "" with a
 *  "2H NMR" label). */
export function nmrConditions(c: SiCompound, nucleus: string): [string, string] {
  // (not from reports of an NMR field taken off the page: they aren't printed)
  const reports = (fieldKeys(c).includes('nmr') ? listValue(c, 'nmr') : []).filter((r): r is Json => !!r && typeof r === 'object');
  // (its paragraphs joined by line breaks, so a solvent on the line after the frequency is read; a name broken over two is
  // written on one line in the caption)
  // (each report's text read from its markup only when its nucleus may be the one asked for, and once for both passes)
  const texts = new Map<Json, string>();
  const textOf = (r: Json) => {
    let t = texts.get(r);
    if (t === undefined) { t = parseMarkup(String(r.text ?? '')).map((p) => p.runs.map((x) => x.text).join('')).join('\n'); texts.set(r, t); }
    return t;
  };
  const want = reportIsotope(nucleus, '');
  for (const exact of [true, false]) {
    for (const r of reports) {
      if (exact ? r.nucleus !== nucleus : r.nucleus === nucleus || !want) continue;
      // (a nucleus field with an isotope of its own is compared without the text)
      const own = reportIsotope(String(r.nucleus ?? ''), '');
      // (and never a 2D report of it, "29Si-1H HMBC", which nmrNucleus does not read as the 1D nucleus either: oneDIsotope;
      // outside review of PR #1315)
      if (!exact && own !== null && oneDIsotope(String(r.nucleus ?? '')) !== want) continue;
      const text = textOf(r);
      if (!exact && reportIsotope(String(r.nucleus ?? ''), text) !== want) continue;
      const freq = reportFrequency(text);
      // (the header's solvent first, plain names too: "(400 MHz, acetone)" is acetone-d6. As the author wrote it
      // when written deuterated, "(CD3)2SO" and methanol-d4 as they are; the deuterated solvent only for a plain
      // name, whose deuteration the maintainer decided to assume. A nucleus that is normally run in a protiated
      // solvent, 2H, never has one assumed: it keeps the header's first solvent as written, "chloroform", "CHCl3",
      // never a deuterated reference after it)
      const protiated = isProtiatedReport(nucleus, text);
      const head = headerSolvent(text);
      const solvent = protiated && headerWritten(text) ? { written: headerWritten(text) }
        : head ? { written: head.plain && !protiated ? readMixture(head) : head.written } : namedSolvent(text);
      // (a report that says neither, an empty one say, gives way to the next one of the nucleus)
      if (!freq && !solvent) continue;
      return [freq ? `${freq} MHz` : '', solvent ? subscripted(solvent.written.replace(/\n/g, ' ').replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080))) : ''];
    }
  }
  return ['', ''];
}

/** The line above a spectrum, in pieces: "2 — 1H NMR", " (400 MHz, CDCl3)", or the header typed for it; later pages add " (continued)". */
export function headerParts(c: SiCompound, item: Json, displayId: string, pageNo: number): string[] {
  const custom = String(item.title ?? '').trim();
  let parts: string[];
  if (custom) parts = [custom];
  else {
    const kind = String(item.type || item.caption || item.file || '');
    const nucleus = nmrNucleus(item, c) ?? (isNucleus(kind) ? kind : null);
    if (nucleus) {
      parts = [`${displayId} — ${nucleus} NMR`];
      const [freq, solvent] = nmrConditions(c, nucleus);
      const cond = [freq, solvent].filter(Boolean).join(', ');
      if (cond) parts.push(` (${cond})`);
    } else parts = [`${displayId} — ${kind}`];
  }
  if (pageNo > 1) parts.push(' (continued)');
  return parts;
}

/** The caption under the structure: the one typed for this spectrum, else "1H NMR (CDCl3, 500 MHz)" for NMR spectra. */
export function captionText(c: SiCompound, item: Json): string {
  const typed = String(item.struct_caption ?? '').trim();
  if (typed) return typed;
  const nucleus = nmrNucleus(item, c);
  if (!nucleus) return '';
  const [freq, solvent] = nmrConditions(c, nucleus);
  const inside = [solvent, freq].filter(Boolean).join(', ');
  return `${nucleus} NMR${inside ? ` (${inside})` : ''}`;
}

// ---------------------------------------------------------------- printed sizes (points)

export const IN = 72;
/** Between slots: across, down (0.6 cm, 0.8 cm). */
export const GUTTERS = [(0.6 / 2.54) * IN, (0.8 / 2.54) * IN] as const;
/** The box's distance from the spectrum's corner (0.4 cm). */
export const CORNER_INSET = (0.4 / 2.54) * IN;
/** The structure's largest size at 100 % (1.5 × 1.1 in). */
export const STRUCTURE_BOX = { w: 1.5 * IN, h: 1.1 * IN };
export const BOX_PAD = 3;
export const HEADER_PT = 11;

/** [columns, rows] of the slots on a spectra page. */
export function grid(perPage: number, landscape: boolean): [number, number] {
  if (perPage === 4) return [2, 2];
  if (perPage === 2) return landscape ? [2, 1] : [1, 2];
  return [1, 1];
}

/** One slot's size in a body of `bw` × `bh` points. */
export function slotSize(bw: number, bh: number, perPage: number, landscape: boolean): { w: number; h: number } {
  const [cols, rows] = grid(perPage, landscape);
  return { w: (bw - GUTTERS[0] * (cols - 1)) / cols, h: (bh - GUTTERS[1] * (rows - 1)) / rows };
}

/** The size the part of a spectrum shown prints at: as large as fits its room, keeping its shape (`aspect` = the page's height / width). */
export function shownSize(room: { w: number; h: number }, aspect: number, crop: Crop | null): { w: number; h: number } {
  if (!(aspect > 0)) return room;
  const [l, t, r, b] = crop ?? [0, 0, 1, 1];
  const shape = (aspect * (b - t)) / (r - l);
  const w = Math.min(room.w, room.h / shape);
  return { w, h: w * shape };
}

/** The structure's printed size on a spectrum: its own size, no larger than STRUCTURE_BOX, times `scale`. */
export function structureSize(own: { w: number; h: number } | null, scale: number): { w: number; h: number } {
  if (!own || !(own.w > 0) || !(own.h > 0)) return { w: STRUCTURE_BOX.w * scale, h: STRUCTURE_BOX.h * scale };
  const fit = Math.min(1, STRUCTURE_BOX.w / own.w, STRUCTURE_BOX.h / own.h) * scale;
  return { w: own.w * fit, h: own.h * fit };
}

/** The structure box's size: the structure, and the ID (and caption) under it, with room round them. */
export function structureBoxSize(structure: { w: number; h: number }, id: string, idSize: number, caption: string, captionSize: number): { w: number; h: number } {
  const textW = Math.max(id.length * idSize * 0.6, caption.length * captionSize * 0.5);
  return {
    w: Math.max(structure.w, textW) + 2 * BOX_PAD + 2 * 7.2,
    h: structure.h + idSize * 1.2 + (caption ? captionSize * 1.2 : 0) + 2 * BOX_PAD + 2 * 3.6,
  };
}

/** Where the box's top left goes on a spectrum shown at `spec`: where it was dragged (its centre), or in its corner. */
export function structureBoxAt(eff: SpectrumLayout, spec: { x: number; y: number; w: number; h: number }, box: { w: number; h: number }): { x: number; y: number } {
  if (eff.x !== undefined && eff.y !== undefined) return { x: spec.x + eff.x * spec.w - box.w / 2, y: spec.y + eff.y * spec.h - box.h / 2 };
  return {
    x: eff.corner.endsWith('right') ? spec.x + spec.w - CORNER_INSET - box.w : spec.x + CORNER_INSET,
    y: eff.corner.startsWith('bottom') ? spec.y + spec.h - CORNER_INSET - box.h : spec.y + CORNER_INSET,
  };
}

/** Between the header line, the structure box and the spectrum when the box is above or beside it (0.3 em of 11 pt). */
export const PLACE_GAP = 0.3 * 11;

/**
 * Where a spectrum's structure box prints: "on" the spectrum (its corner, or where it was dragged
 * or auto put it), or "above" or "beside" it. A dragged box is always on the spectrum.
 */
export function boxSpot(eff: SpectrumLayout): 'on' | 'above' | 'beside' {
  if (!eff.struct_box || (eff.x !== undefined && eff.y !== undefined)) return 'on';
  return eff.struct_place === 'above' || eff.struct_place === 'beside' ? eff.struct_place : 'on';
}

/** The room a spectrum has in its slot once a box above or beside it has its own (points). */
export function roomBeside(room: { w: number; h: number }, spot: 'on' | 'above' | 'beside', box: { w: number; h: number }): { w: number; h: number } {
  if (spot === 'above') return { w: room.w, h: Math.max(10, room.h - box.h - PLACE_GAP) };
  if (spot === 'beside') return { w: Math.max(10, room.w - box.w - PLACE_GAP), h: room.h };
  return room;
}

// ---------------------------------------------------------------- auto placement (SI Assistant's issue #1)
// "auto" puts the box over the spectrum where it covers only blank paper. The page is looked at
// small (INK_CELLS on its long side) and every cell with anything darker than near-white is ink;
// the box (with a little clearance) must cover no ink cell. The place nearest the chosen corner
// wins; with auto_shrink the structure is made smaller step by step (down to auto_min_scale)
// until it fits. If nothing fits, the box goes above the spectrum instead (never over it).

/** Which parts of a picture hold something: `rows` × `cols` cells, 1 where a cell has ink. */
export interface InkMap { rows: number; cols: number; ink: Uint8Array }
export const INK_CELLS = 240;
/** Grey (0 black, 255 white) at or above this is blank paper. */
export const INK_WHITE = 235;
/** Blank space kept round the box (points). */
const AUTO_CLEARANCE = 0.06 * IN;
/** Each try makes the structure this much smaller. */
const AUTO_SHRINK_STEP = 0.9;

/** The ink map of a picture (`rgba`: 4 bytes a pixel; see-through pixels show the white page). A cell is ink if any pixel in it is darker than INK_WHITE, so thin lines are never lost. */
export function inkMapOf(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, white = INK_WHITE, cells = INK_CELLS): InkMap {
  if (!w || !h) return { rows: 0, cols: 0, ink: new Uint8Array(0) };
  const k = Math.max(1, Math.ceil(Math.max(w, h) / cells));
  const rows = Math.ceil(h / k), cols = Math.ceil(w / k);
  const ink = new Uint8Array(rows * cols);
  for (let y = 0; y < h; y++) {
    const r = Math.floor(y / k);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = rgba[i + 3] / 255;
      const g = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) * a + 255 * (1 - a);
      if (g < white) ink[r * cols + Math.floor(x / k)] = 1;
    }
  }
  return { rows, cols, ink };
}

/** The part of a page's ink map that is shown (auto-crop). */
export function cropInk(m: InkMap, crop: Crop | null): InkMap {
  if (!crop) return m;
  const [l, t, r, b] = crop;
  const r0 = Math.floor(t * m.rows), r1 = Math.max(r0 + 1, Math.round(b * m.rows));
  const c0 = Math.floor(l * m.cols), c1 = Math.max(c0 + 1, Math.round(r * m.cols));
  const rows = Math.min(m.rows, r1) - r0, cols = Math.min(m.cols, c1) - c0;
  if (rows <= 0 || cols <= 0) return { rows: 0, cols: 0, ink: new Uint8Array(0) };
  const ink = new Uint8Array(rows * cols);
  for (let y = 0; y < rows; y++) ink.set(m.ink.subarray((r0 + y) * m.cols + c0, (r0 + y) * m.cols + c0 + cols), y * cols);
  return { rows, cols, ink };
}

/**
 * Where a box (`box`: width and height as fractions of the map) covers no ink, with `clearance`
 * of blank space round it, as the fractions of its centre: the place nearest to where `corner`
 * would put it (`inset` in from the corner). Null if there is no such place.
 */
export function blankSpot(m: InkMap, box: [number, number], corner: Corner, clearance: [number, number] = [0, 0], inset: [number, number] = [0, 0]): [number, number] | null {
  const { rows, cols } = m;
  if (!rows || !cols) return null;
  const needW = box[0] + 2 * clearance[0], needH = box[1] + 2 * clearance[1];
  const bw = Math.ceil(needW * cols), bh = Math.ceil(needH * rows);
  if (bw < 1 || bh < 1 || bw > cols || bh > rows) return null;
  // ink counted over every box at once (sums of the cells above and left of each)
  const W = cols + 1;
  const total = new Int32Array((rows + 1) * W);
  for (let y = 0; y < rows; y++) {
    let line = 0;
    for (let x = 0; x < cols; x++) { line += m.ink[y * cols + x]; total[(y + 1) * W + x + 1] = total[y * W + x + 1] + line; }
  }
  const tx = corner.endsWith('right') ? 1 - inset[0] - needW / 2 : inset[0] + needW / 2;
  const ty = corner.startsWith('bottom') ? 1 - inset[1] - needH / 2 : inset[1] + needH / 2;
  let best: [number, number] | null = null, bestD = Infinity;
  for (let y = 0; y + bh <= rows; y++) {
    for (let x = 0; x + bw <= cols; x++) {
      const inked = total[(y + bh) * W + x + bw] - total[y * W + x + bw] - total[(y + bh) * W + x] + total[y * W + x];
      if (inked) continue;
      const cx = (x + bw / 2) / cols, cy = (y + bh / 2) / rows;
      const d = (cx - tx) ** 2 + (cy - ty) ** 2;
      if (d < bestD) { bestD = d; best = [cx, cy]; }
    }
  }
  return best ? [Math.round(best[0] * 10000) / 10000, Math.round(best[1] * 10000) / 10000] : null;
}

/**
 * Where the structure box covers only blank paper on a shown spectrum: its centre as fractions of
 * the shown spectrum (as a dragged box's) and the structure size it fits at. `ink`: the shown
 * part's ink map; `shown`: its printed size; `boxAt(scale)`: the box's printed size with the
 * structure at that size. With `shrink`, smaller sizes are tried down to `minScale`. Null if it
 * fits nowhere.
 */
export function autoPlace(ink: InkMap | null, shown: { w: number; h: number }, boxAt: (scale: number) => { w: number; h: number }, scale: number, corner: Corner, shrink = false, minScale = 0.5): { x: number; y: number; scale: number } | null {
  if (!ink || !(shown.w > 0) || !(shown.h > 0)) return null;
  const clearance: [number, number] = [AUTO_CLEARANCE / shown.w, AUTO_CLEARANCE / shown.h];
  const inset: [number, number] = [Math.max(0, CORNER_INSET - AUTO_CLEARANCE) / shown.w, Math.max(0, CORNER_INSET - AUTO_CLEARANCE) / shown.h];
  const sizes = [scale];
  if (shrink) {
    const floor = Math.min(scale, Math.max(SCALE_RANGE[0], minScale));
    let s = scale;
    while (s * AUTO_SHRINK_STEP > floor + 1e-9) { s *= AUTO_SHRINK_STEP; sizes.push(Math.round(s * 1000) / 1000); }
    if (sizes[sizes.length - 1] > floor) sizes.push(Math.round(floor * 1000) / 1000);
  }
  for (const size of sizes) {
    const b = boxAt(size);
    if (!(b.w > 0) || !(b.h > 0)) return null;
    const spot = blankSpot(ink, [b.w / shown.w, b.h / shown.h], corner, clearance, inset);
    if (spot) return { x: spot[0], y: spot[1], scale: size };
  }
  return null;
}

/** The ID's size in points (0 in the settings: the text's, 11 pt). */
export const idSizeOf = (eff: SpectrumLayout): number => (eff.id_size > 0 ? eff.id_size : 11);

// ---------------------------------------------------------------- auto-crop

/** The part of a page shown: left, top, right, bottom as fractions. */
export type Crop = [number, number, number, number];

/**
 * Where the content of a picture is (12.8): everything darker than near-white (245 of 255), with
 * a small margin (1 % of the picture, at least 4 pixels), as fractions. Null when the picture is
 * blank or nothing would be cut. `rgba` is the picture's pixels, 4 bytes each.
 */
export function contentBox(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, white = 245): Crop | null {
  if (!w || !h) return null;
  let top = -1, bottom = -1, left = w, right = -1;
  for (let y = 0; y < h; y++) {
    let rowInk = false;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = rgba[i + 3] / 255;
      // (a see-through pixel shows the white page behind it)
      const g = Math.round((0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) * a + 255 * (1 - a));
      if (g < white) {
        rowInk = true;
        if (x < left) left = x;
        if (x > right) right = x;
      }
    }
    if (rowInk) { if (top < 0) top = y; bottom = y; }
  }
  if (top < 0) return null;
  const mx = Math.max(4, Math.round(w * 0.01)), my = Math.max(4, Math.round(h * 0.01));
  const box: Crop = [Math.max(0, left - mx) / w, Math.max(0, top - my) / h, Math.min(w, right + 1 + mx) / w, Math.min(h, bottom + 1 + my) / h];
  if (box[0] === 0 && box[1] === 0 && box[2] === 1 && box[3] === 1) return null;
  return box.map((v) => Math.round(v * 10000) / 10000) as Crop;
}

// ---------------------------------------------------------------- HRMS reports (§13n.3)

const PICTURES = ['.png', '.jpg', '.jpeg', '.tif', '.tiff', '.bmp', '.gif', '.svg'];
const TEXTS = ['.csv', '.tsv', '.txt', '.tab', '.asc', '.xy', '.dat', '.prn', '.text', '.jdx', '.dx', '.jcamp', '.jcm', '.mgf', '.xlsx', '.xlsm'];
const PEAKS = ['.mzml', '.mzxml', '.mzdata', '.cdf', '.nc'];

/** The compound's HRMS report entries (hrms.reports), with plain file names only. */
export function reportItems(c: SiCompound): Json[] {
  const v = valuesOf(c).hrms;
  const items = v && typeof v === 'object' && !Array.isArray(v) ? (v as Json).reports : null;
  if (!Array.isArray(items)) return [];
  return items.filter((i): i is Json => !!i && typeof i === 'object' && !Array.isArray(i) && typeof (i as Json).file === 'string' && /^[^/\\]+$/.test((i as Json).file as string) && !/^\.\.?$/.test((i as Json).file as string));
}

/** Whether a compound's HRMS reports are printed: its own choice (hrms.print_reports), else the section's "Print HRMS reports". */
export function printsReports(c: SiCompound, defaults: SpectrumLayout): boolean {
  if (!fieldKeys(c).includes('hrms') || !reportItems(c).length) return false;
  const v = valuesOf(c).hrms as Json | undefined;
  const own = v && typeof v === 'object' ? v.print_reports : undefined;
  return typeof own === 'boolean' ? own : defaults.hrms_reports;
}

/** How a report is printed: a PDF page by page, a picture, a text listing, a table of the peaks near the ion, or not at all. */
export function printKind(name: string): 'pdf' | 'picture' | 'listing' | 'peaks' | 'none' {
  const lower = name.toLowerCase();
  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.')) : '';
  if (ext === '.pdf') return 'pdf';
  if (PICTURES.includes(ext)) return 'picture';
  if (PEAKS.includes(ext) || lower.endsWith('.mzdata.xml')) return 'peaks';
  if (TEXTS.includes(ext)) return 'listing';
  return 'none';
}

/** A text report as lines to print (tabs to spaces, long lines cut), at most `most`: [lines, how many were left out]. */
export function listingLines(text: string, most = 200, width = 110): [string[], number] {
  const all = trimEndNewlines(text.replace(/\r\n?/g, '\n')).split('\n').map((l) => {
    let out = '';
    for (const ch of l) out += ch === '\t' ? ' '.repeat(8 - (out.length % 8)) : ch;
    return out.length > width ? out.slice(0, width - 1) + '…' : out;
  });
  return [all.slice(0, most), Math.max(0, all.length - most)];
}
