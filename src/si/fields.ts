// The fields a compound page can have (Chem SI Assistant's field library, core/fields.py),
// and how each is stored in compound.json, so pages edited here open there unchanged.
//
//   parts        {"value": "0.20", "unit": "mmol"}: short boxes
//   richtext     <key>.txt in the compound's folder (markup.ts)
//   nmr          [{"id", "nucleus": "1H", "label": "", "text": "…"}]
//   attachments  [{"file": "3a_1H.pdf", "type": "1H", …}]: files in spectra/ or files/
//   structure    structure.mol (and a picture, when one was pasted)
//   notes        notes.txt, never printed
//   citations    {"text": "…", "refs": [reference ids]}
//   private      files kept with the compound, never printed
//
// Numbers are kept as the text typed ("0.20", not 0.2), so they print as entered.

import { isUndecided } from './suggestions';
import { plainDigits } from '../chem/nmr/peak-details';

export type FieldKind = 'parts' | 'richtext' | 'nmr' | 'attachments' | 'structure' | 'notes' | 'private' | 'citations';
export type PartKind = 'text' | 'number' | 'choice' | 'combo';

export interface Part {
  key: string;
  label?: string;
  /** Optional rich HTML label (only `<i>`, `<sub>`, `<sup>`) for DOM display; `label` stays plain for tooltips/options. */
  htmlLabel?: string;
  kind: PartKind;
  choices?: readonly string[];
  choiceLabels?: Record<string, string>;
  default?: string;
  /**
   * The default is not stored when the field is added: the part is left empty and worked out when
   * read (the HRMS adduct, by the ionization: hrmsAdduct). A stored default still reads as not typed,
   * unless it is marked typed (typedPart).
   */
  defaultNotStored?: boolean;
  placeholder?: string;
  /** Shown after the box, such as "°C". */
  suffix?: string;
  /** The drop-down also offers every value of this part used elsewhere in the project. */
  learn?: boolean;
  /** Other fields' parts whose values this one offers too, as "field.part". */
  learnAlso?: readonly string[];
  /** Help shown behind an "i" after the part's label. */
  info?: string;
}

export interface FieldDef {
  key: string;
  label: string;
  /** Optional rich HTML label (only `<i>`, `<sub>`, `<sup>`) for DOM display; `label` stays plain for tooltips/options. */
  htmlLabel?: string;
  kind: FieldKind;
  parts?: readonly Part[];
  /** Which parts must be filled for the field to count as filled (default: every text, number and combo part). */
  filledParts?: readonly string[];
  /** attachments: the folder the files are kept in. */
  subdir?: string;
  /** attachments: the boxes each file has. */
  itemParts?: readonly Part[];
  description?: string;
  removable?: boolean;
  /** A field the person made: {label, type}. */
  custom?: { label: string; type: CustomType };
}

export type CustomType = 'short_text' | 'long_text' | 'number_unit' | 'file';

export const AMOUNT_UNITS = ['mmol', 'µmol', 'mol'] as const;
export const MASS_UNITS = ['mg', 'g', 'µg'] as const;
export const IONIZATION_METHODS = ['ESI', 'APCI', 'EI', 'CI', 'APPI', 'DART', 'FAB', 'MALDI'] as const;
// ([M−H]+: a hydride lost; [M−Br]+ and the like: a salt drawn with its counter-ion that has lost it,
// M being the whole salt as drawn)
export const ADDUCTS = ['[M+H]+', '[M+Na]+', '[M+K]+', '[M+NH4]+', '[M]+', '[M]+•', '[M−H]+',
  '[M−Boc+2H]+', '[M−tBu+2H]+', '[M−Cl]+', '[M−Br]+', '[M−I]+', '[M−BF4]+', '[M−PF6]+', '[M−OTf]+', '[M−OTs]+', '[M−NTf2]+',
  '[M−H]−', '[M+Cl]−', '[M+HCOO]−'] as const;
/** How the HRMS "calcd for" formula prints (Project Settings ▸ Output ▸ HRMS formula): key → what the choice shows. */
export const HRMS_FORMULA_KEY = 'hrms_formula_style';
export const HRMS_FORMULA_STYLES = { plain: 'C₁₂H₁₂N', charge: 'C₁₂H₁₂N⁺', brackets: '[C₁₂H₁₂N]⁺' } as const;
export type HrmsFormulaStyle = keyof typeof HRMS_FORMULA_STYLES;
/** The project's HRMS formula style ("plain" unless it says otherwise). */
export const hrmsFormulaStyle = (settings: Record<string, unknown> | null | undefined): HrmsFormulaStyle => {
  const v = settings?.[HRMS_FORMULA_KEY];
  return v === 'charge' || v === 'brackets' ? v : 'plain';
};
/** How the whole HRMS line is laid out (Project Settings ▸ Output ▸ HRMS line): key → what the choice shows. */
export const HRMS_LINE_KEY = 'hrms_line_format';
export const HRMS_LINE_FORMATS = {
  'ion-first': 'm/z: [M+Na]⁺ calcd for C₈H₁₀NaO 145.0624; found 145.0625.',
  'formula-first': 'm/z: calcd for C₈H₁₀NaO [M+Na]⁺ 145.0624; found 145.0625.',
  'ion-last': 'm/z: calcd for C₈H₁₀NaO 145.0624 [M+Na]⁺; found 145.0625.',
  'with-error': 'm/z: [M+Na]⁺ calcd for C₈H₁₀NaO 145.0624; found 145.0625 (+0.7 ppm).',
} as const;
export type HrmsLineFormat = keyof typeof HRMS_LINE_FORMATS;
/** The project's HRMS line ("ion-first" unless it says otherwise). */
export const hrmsLineFormat = (settings: Record<string, unknown> | null | undefined): HrmsLineFormat => {
  const v = settings?.[HRMS_LINE_KEY];
  return v === 'formula-first' || v === 'ion-last' || v === 'with-error' ? v : 'ion-first';
};
/** The 1D nucleus a report's nucleus field names: "13C" for "13C", "13C{1H}" and "¹³C" (an isotope, with a decoupling in
 *  braces or none, and only "NMR" after it: "13C NMR"); else the field as written ("1H-13C HSQC", "13C DEPT-135", "Other NMR"). */
export function reportNucleus(nucleus: string): string {
  const m = /^\s*(\d{1,3}[A-Z][a-z]?)(?:[\s-]{0,3}\{[^{}]{0,20}\}){0,4}(?:[\s-]{0,3}NMR)?\s*$/.exec(plainDigits(nucleus));
  return m && !/^\d+D$/.test(m[1]) ? m[1] : nucleus;
}
export const NUCLEI = ['1H', '13C', '19F', '31P', '11B', '15N', '29Si', '2H', '77Se', '119Sn', '195Pt'] as const;
/** The elements by name, as a report may start with them ("proton NMR", "carbon-13 NMR") or a spectrum's file be named. */
const ELEMENT_NUCLEI = new Map<string, string>([['proton', '1H'], ['hydrogen', '1H'], ['deuterium', '2H'], ['boron', '11B'], ['carbon', '13C'], ['nitrogen', '15N'],
  ['fluorine', '19F'], ['silicon', '29Si'], ['phosphorus', '31P'], ['selenium', '77Se'], ['tin', '119Sn'], ['platinum', '195Pt'], ['d', '2H']]);
/** The listed nucleus of an element, by its name or symbol in any case, and of this mass number where there is one; '' for none. */
export function elementNucleus(element: string, mass = ''): string {
  const el = element.toLowerCase();
  const known = [ELEMENT_NUCLEI.get(el), ...NUCLEI.filter((n) => n.replace(/^\d+/, '').toLowerCase() === el)];
  return known.find((n) => n && (!mass || /^\d+/.exec(n)![0] === mass)) ?? '';
}
export const SPECTRUM_TYPES = ['1H', '13C', '19F', '31P', '11B', 'Other NMR', '2D NMR', 'HPLC/SFC', 'IR', 'Other'] as const;
export const SPECTRUM_TYPE_LABELS: Record<string, string> = { '1H': '¹H NMR', '13C': '¹³C NMR', '19F': '¹⁹F NMR', '31P': '³¹P NMR', '11B': '¹¹B NMR' };
/** Where an additional file goes ("appendix" is kept for older projects: it is the Spectra section). */
export const PLACEMENTS: Record<string, string> = { inline: 'Inline with compound', appendix: 'Spectra section', exclude: "Don't include in SI" };
export const PHYSICAL_STATES = ['colorless oil', 'pale yellow oil', 'yellow oil', 'white solid', 'off-white solid', 'pale yellow solid', 'yellow solid', 'orange solid', 'red solid', 'brown solid', 'colorless crystals'] as const;
export const IR_METHODS = ['ATR', 'neat', 'film', 'KBr'] as const;
export const EE_METHODS = ['HPLC', 'UPLC', 'SFC', 'GC'] as const;
export const TLC_VISUALIZATION = ['UV (254 nm)', 'KMnO₄', 'CAM', 'p-anisaldehyde', 'vanillin', 'phosphomolybdic acid (PMA)', 'ninhydrin', 'I₂', 'UV + KMnO₄', 'UV + CAM', 'UV + p-anisaldehyde'] as const;
export const PURIFICATION_METHODS = ['flash column chromatography', 'column chromatography', 'preparative TLC', 'preparative HPLC', 'recrystallization', 'trituration', 'distillation', 'Kugelrohr distillation'] as const;
export const STATIONARY_PHASES = ['SiO₂', 'Et₃N-deactivated SiO₂', 'Al₂O₃', 'basic Al₂O₃', 'C18 (reversed phase)', 'Florisil'] as const;

const SUP: Record<string, string> = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

/** "13C" → "¹³C" for showing; anything not starting with a mass number and an element ("2D NMR") is unchanged. */
export function nucleusLabel(nucleus: string): string {
  // (an element symbol after the number, ending the text or followed by "{…}": not the "D" of "2D NMR" or "2D-NOESY")
  const m = /^(\d+)(?!D(?:$|[-‐‑–—−_]))[A-Z][a-z]?(?=$|[^A-Za-z\s])/.exec(nucleus)?.[1] ?? '';
  return [...m].map((d) => SUP[d]).join('') + nucleus.slice(m.length);
}

/** "99%" → "99% ee", "97:3" → "97:3 er"; anything else is left as it is. */
export function eeWithUnit(value: string): string {
  const text = String(value ?? '').trim();
  if (/^[<>≥≤~≈]?\s*\d+(?:[.,]\d+)?\s*%$/.test(text)) return `${text} ee`;
  if (/^[<>≥≤~≈]?\s*\d+(?:[.,]\d+)?\s*:\s*\d+(?:[.,]\d+)?$/.test(text)) return `${text} er`;
  return text;
}

/** A yield's percent as it prints: "94" → "94%"; words ("quant.", as Import SI keeps it) and a value with its own % sign as they are. */
export const percentText = (value: string): string => (/\d/.test(value) && !value.includes('%') ? `${value}%` : value);

/** The units a value may have been typed or pasted with, by the unit that the program writes after it. */
const UNITS_SAID: Record<string, RegExp> = {
  '°C': /(?:[°º˚o]\s?C|℃|\d\s?C|deg\.?\s?C)(?![A-Za-z])/,
  'cm−1': /cm\s?(?:\^?\{?\s?[-‐‑−–⁻]\s?[1¹])/,
  'mL/min': /(?:^|[^A-Za-z])(?:m|[µμu])[Ll]\s?(?:\/|[\s·]?min)/,
  nm: /(?:\d|\s)nm\b/,
  min: /\d\s?min(?:s|utes?)?\b/,
  mg: /\d\s?(?:mg|g|[µμ]g|kg)\b/,
};
/** Where a note starts in a value: "(dec.)", " dec.", ", lit. 188 °C". */
const NOTE_START = /\s?\(|[,;]?\s(?:lit|dec|subl)/i;
/**
 * A typed value with its unit once: [the value, the unit to write after it, the rest]. A value pasted with its unit, "102–104 °C", gets none;
 * a melting point's goes before its note, ">300 °C (dec.)". A unit in a note, "187–189 (lit. 188 °C)", is the note's, not the value's.
 */
export function withUnit(value: string, unit: string): [string, string, string] {
  const said = UNITS_SAID[unit], at = value.search(NOTE_START), head = at > 0 ? value.slice(0, at) : value, tail = value.slice(head.length);
  // (what is in brackets or after "lit." or "dec." is a note: "2925 (w), 1715 cm⁻¹ (C=O)" and "250 (dec.) °C" have their unit)
  const bare = value.replace(/\([^()]*\)/g, ' ').replace(/\s+/g, ' ').replace(/[,;]?\s(?:lit|dec|subl).*$/i, '');
  if (!said || said.test(bare)) return [value, said ? '' : unit, ''];
  return tail && unit === '°C' ? [head, unit, /^[\s,;]/.test(tail) ? tail : ` ${tail}`] : [value, unit, ''];
}

const num = (key: string, label = '', more: Partial<Part> = {}): Part => ({ key, label, kind: 'number', ...more });
const text = (key: string, label = '', more: Partial<Part> = {}): Part => ({ key, label, kind: 'text', ...more });

const FIGURE_LABEL_PART: Part = text('label', 'Label (empty = automatic)', { placeholder: 'automatic' });
const FILE_ITEM_PARTS: readonly Part[] = [
  text('caption', 'Caption'),
  { key: 'placement', label: 'Placement', kind: 'choice', choices: Object.keys(PLACEMENTS), default: 'inline', choiceLabels: PLACEMENTS },
  FIGURE_LABEL_PART,
];

export const CORE_FIELDS: readonly FieldDef[] = [
  { key: 'structure', label: 'Structure', kind: 'structure', description: 'SMILES, MOL file or drawing' },
  { key: 'name', label: 'Name', kind: 'parts', parts: [text('text', '', { placeholder: 'e.g. Ethyl 2-methylfuran-3-carboxylate' })], description: 'Optional' },
  { key: 'procedure', label: 'Experimental procedure', kind: 'richtext' },
  { key: 'scale', label: 'Reaction scale', kind: 'parts', parts: [num('value', '', { placeholder: '0.20' }), { key: 'unit', kind: 'choice', choices: AMOUNT_UNITS }] },
  { key: 'yield', label: 'Yield', kind: 'parts', parts: [
    num('percent', '', { placeholder: '92', suffix: '%' }), num('mass', '', { placeholder: '28.4' }),
    { key: 'mass_unit', kind: 'choice', choices: MASS_UNITS },
    text('note', 'Note', { placeholder: 'optional, e.g. over two steps' }),
  ], filledParts: ['percent', 'mass', 'mass_unit'] },
  { key: 'physical_state', label: 'Physical state', kind: 'parts', parts: [{ key: 'text', kind: 'combo', choices: PHYSICAL_STATES, learn: true }] },
  { key: 'nmr', label: 'NMR peak reports', kind: 'nmr' },
  { key: 'hrms', label: 'HRMS', kind: 'parts', parts: [
    { key: 'ionization', label: 'Ionization', kind: 'combo', choices: IONIZATION_METHODS, default: 'ESI' },
    // (left empty on a new item, so it follows the ionization: EI is read as [M]+•, negative ESI as [M−H]−; earlier versions stored [M+H]+)
    { key: 'adduct', label: 'Adduct', kind: 'combo', choices: ADDUCTS, default: '[M+H]+', defaultNotStored: true },
    num('found', 'Found m/z', { htmlLabel: 'Found <i>m</i>/<i>z</i>', placeholder: '188.1073' }),
  ], filledParts: ['found'] },
  { key: 'spectra', label: 'Spectra', kind: 'attachments', subdir: 'spectra', itemParts: [
    { key: 'type', label: 'Type', kind: 'choice', choices: SPECTRUM_TYPES, choiceLabels: SPECTRUM_TYPE_LABELS },
    text('title', 'Header in the SI (empty = automatic)', { placeholder: 'automatic, e.g. 3a — ¹H NMR (400 MHz, CDCl₃)' }),
    text('struct_caption', 'Caption under the structure (empty = automatic)', { placeholder: 'automatic, e.g. ¹H NMR (CDCl₃, 400 MHz)' }),
  ], description: 'PDFs or images; placed in the spectra section' },
  { key: 'files', label: 'Additional files', kind: 'attachments', subdir: 'files', itemParts: FILE_ITEM_PARTS },
  { key: 'notes', label: 'Notes (private, never printed)', kind: 'notes', removable: false },
];

export const LIBRARY_FIELDS: readonly FieldDef[] = [
  { key: 'mp', label: 'Melting point', kind: 'parts', parts: [text('value', '', { placeholder: '102–104', suffix: '°C' }), text('solvent', 'Recryst. solvent', { placeholder: 'optional' })], filledParts: ['value'] },
  { key: 'rf', label: 'Rf', htmlLabel: '<i>R</i><sub>f</sub>', kind: 'parts', parts: [
    num('value', '', { placeholder: '0.35' }), text('eluent', 'Eluent', { placeholder: '30% EtOAc/hexanes' }),
    { key: 'visualization', label: 'Visualization', kind: 'combo', choices: TLC_VISUALIZATION, placeholder: 'e.g. UV, KMnO₄', learn: true },
  ], filledParts: ['value', 'eluent'] },
  { key: 'purification', label: 'Purification', kind: 'parts', parts: [
    { key: 'method', label: 'Method', kind: 'combo', choices: PURIFICATION_METHODS, placeholder: 'flash column chromatography', learn: true },
    { key: 'phase', label: 'Stationary phase', kind: 'combo', choices: STATIONARY_PHASES, placeholder: 'SiO₂', learn: true },
    { key: 'eluent', label: 'Eluent', kind: 'combo', placeholder: '10% EtOAc/hexanes', learn: true, learnAlso: ['rf.eluent'] },
    text('sentence', 'Printed as', { placeholder: 'automatic' }),
  ], filledParts: ['method'], description: 'Printed as a sentence at the end of the experimental procedure, e.g. “The crude product was purified by flash column chromatography (SiO₂, 10% EtOAc/hexanes).” Type in “Printed as” to print a custom sentence instead.' },
  { key: 'ir', label: 'IR', kind: 'parts', parts: [{ key: 'method', label: 'Method', kind: 'combo', choices: IR_METHODS, default: 'ATR' }, text('bands', 'Bands (cm⁻¹)', { placeholder: '2925, 1715, 1250' })], filledParts: ['bands'] },
  { key: 'rotation', label: 'Optical rotation [α]', kind: 'parts', parts: [
    num('value', '[α]', { placeholder: '+23.5' }),
    // (empty: the sodium D line, 589 nm, printed [α]D, as every project saved before had it)
    num('wavelength', 'λ', { placeholder: 'D line', suffix: 'nm', info: 'The wavelength the rotation was measured at, such as 546: it prints as [α]₅₄₆. Leave it empty for the sodium D line (589 nm), which prints as [α]D. Versions of Chemweave from before this box print every value as [α]D.' }),
    num('temperature', 'T', { placeholder: '20', suffix: '°C' }),
    num('c', 'c', { placeholder: '1.0', info: 'The concentration in g per 100 mL, as optical rotations are given: 10 mg/mL is 1.0. Import SI converts other units to it.' }), text('solvent', 'Solvent', { placeholder: 'CHCl₃' }),
  ], filledParts: ['value', 'c', 'solvent'] },
  { key: 'ee', label: 'Enantiomeric excess / ratio', kind: 'parts', parts: [
    text('value', 'ee or er', { placeholder: '94% ee  or  97:3 er' }),
    { key: 'method', label: 'Method', kind: 'combo', choices: EE_METHODS, default: 'HPLC' },
    { key: 'column', label: 'Column', kind: 'combo', placeholder: 'Chiralpak AD-H', learn: true },
    { key: 'eluent', label: 'Eluent', kind: 'combo', placeholder: '10% iPrOH/hexanes', learn: true },
    num('flow', 'Flow', { placeholder: '1.0', suffix: 'mL/min' }), num('wavelength', 'λ', { placeholder: '254', suffix: 'nm' }),
    num('t_major', 'tR major', { htmlLabel: '<i>t</i><sub>R</sub> major', placeholder: '12.3', suffix: 'min' }), num('t_minor', 'tR minor', { htmlLabel: '<i>t</i><sub>R</sub> minor', placeholder: '14.8', suffix: 'min' }),
  ], filledParts: ['value'] },
  { key: 'dr', label: 'Diastereomeric ratio', kind: 'parts', parts: [text('value', 'dr', { placeholder: '10:1' }), text('method', 'Determined by', { placeholder: '¹H NMR of the crude mixture' })], filledParts: ['value'] },
  { key: 'ea', label: 'Elemental analysis', kind: 'parts', parts: [
    text('calcd', 'Calcd', { placeholder: 'C, 65.21; H, 5.47; N, 6.08' }), text('found', 'Found', { placeholder: 'C, 65.03; H, 5.52; N, 6.01' }),
    text('formula', 'Formula', { placeholder: 'auto: from the structure' }),
  ], filledParts: ['calcd', 'found'] },
  { key: 'xray', label: 'X-ray (CCDC number)', kind: 'parts', parts: [text('ccdc', '', { placeholder: '2345678' })] },
  { key: 'references', label: 'References (known compound)', kind: 'citations', description: 'For known compounds: a sentence such as “Spectral data matched those reported in the literature.” followed by the citations.' },
  { key: 'si_text', label: 'SI text (replaces the generated text)', kind: 'richtext', description: 'When filled in, this text is printed in the SI instead of the text made from the fields, exactly as typed.' },
  { key: 'private_files', label: 'Store additional files and folders (never printed)', kind: 'private', description: 'Raw NMR data, .mnova files, HRMS spectra, photos… kept with the compound in its private folder.' },
];

export const ALL_FIELDS: ReadonlyMap<string, FieldDef> = new Map([...CORE_FIELDS, ...LIBRARY_FIELDS].map((f) => [f.key, f]));

export interface FieldEntry { key: string; required?: boolean; custom?: { label?: string; type?: string }; [more: string]: unknown }

/** The fields a new Data section gives its compounds, and which are required. */
export const DEFAULT_SECTION_FIELDS: readonly FieldEntry[] = [
  { key: 'structure', required: true },
  { key: 'name', required: false },
  { key: 'procedure', required: true },
  { key: 'scale', required: true },
  { key: 'yield', required: true },
  { key: 'physical_state', required: true },
  { key: 'rf', required: false },
  { key: 'nmr', required: true },
  { key: 'hrms', required: true },
  { key: 'spectra', required: true },
  { key: 'files', required: false },
];

export const DEFAULT_NMR_NUCLEI = ['1H', '13C'] as const;

export const CUSTOM_TYPES: Record<CustomType, string> = { short_text: 'Short text', long_text: 'Long text', number_unit: 'Number with unit', file: 'File(s)' };

export function customFieldDef(key: string, label: string, type: string): FieldDef {
  const t = (type in CUSTOM_TYPES ? type : 'short_text') as CustomType;
  const custom = { label, type: t };
  if (t === 'long_text') return { key, label, kind: 'richtext', custom };
  if (t === 'number_unit') return { key, label, kind: 'parts', parts: [num('value'), text('unit', 'Unit', { placeholder: 'unit' })], filledParts: ['value'], custom };
  if (t === 'file') return { key, label, kind: 'attachments', subdir: 'files', itemParts: FILE_ITEM_PARTS, custom };
  return { key, label, kind: 'parts', parts: [text('text')], custom };
}

/** The definition for a field entry of compound.json or section.json (null: an unknown field, kept as it is). */
export function fieldDef(entry: { key?: unknown; custom?: unknown }): FieldDef | null {
  const key = typeof entry.key === 'string' ? entry.key : '';
  const known = ALL_FIELDS.get(key);
  if (known) return known;
  const c = entry.custom;
  if (c && typeof c === 'object' && !Array.isArray(c)) {
    const cc = c as { label?: unknown; type?: unknown };
    return customFieldDef(key, typeof cc.label === 'string' ? cc.label : key, typeof cc.type === 'string' ? cc.type : 'short_text');
  }
  return null;
}

export const KNOWN_COMPOUND_SENTENCE = 'Spectral data matched those reported in the literature.';

/** What a newly added field holds (null: nothing is stored for it). */
export function emptyValue(def: FieldDef): unknown {
  if (def.kind === 'parts') return Object.fromEntries((def.parts ?? []).map((p) => [p.key, (!p.defaultNotStored && p.default) || '']));
  if (def.kind === 'citations') return { text: KNOWN_COMPOUND_SENTENCE, refs: [] };
  if (def.kind === 'nmr' || def.kind === 'attachments' || def.kind === 'private') return [];
  return null;
}

/** The parts that must be filled for the field to count as filled. */
export function requiredParts(def: FieldDef): readonly string[] {
  return def.filledParts ?? (def.parts ?? []).filter((p) => p.kind === 'text' || p.kind === 'number' || p.kind === 'combo').map((p) => p.key);
}

/** A stored part as the text in its box: null and anything not text show empty, numbers as written. */
export function partText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

// (EI as a word anywhere: "EI", "EI+", "EI-TOF", "GC-EI", "EIMS", "HREIMS", "70 eV, EI", in small letters
// too ("ei", "gc-ei"), or spelled out, "electron ionization" or "electron impact"; not ESI or HRESIMS.
// Import SI reads its ionization so too)
const EI_WORD = /(?:^|[^A-Za-z]|HR)EI(?![a-z])/;
const EI_SMALL = /(?:^|[^a-z])(?:hr)?ei(?:ms)?(?![a-z])/i;
const EI_SPELLED = /\belectron[\s-]+(?:ioni[sz]ation|impact)\b/i;
/** Whether an HRMS ionization is electron ionization (EI). */
export const eiIonization = (ion: string): boolean => EI_WORD.test(ion) || EI_SMALL.test(ion) || EI_SPELLED.test(ion);
// (a minus that is the ion's in an electron ionization: one with nothing after it, or a comma or the end of its bracket,
// wherever it stands, "EI−", "EI-, 70 eV", "EI (−)", "EI (70 eV, −)", "(EI)−", "EI-TOF (−)"; "−ve"; "EI− mode"; a raised one,
// "EI⁻". A dash between words is no sign: "EI-70 eV", "EI - 70 eV", "EI- TOF", "EI – TOF"; read with each run of spaces as one)
const EI_MINUS = /[-‐‑‒−–—﹣－] ?(?:ve(?![a-z])|$|[),;/\]])|(?:−|(?:ei|ms|[\s(,])[-‐‑–](?= )|[\s(,][-‐‑]) ?(?:ion )?mode(?![a-z])|⁻(?![a-z\d])/i;
/** Whether an electron ionization says its ion is negative: "EI−", "HREIMS-", "EI (−)", "EI (70 eV, −)", "EI −ve", "negative", "NI" (for ESI: negativeEsi). */
export const negativeIonization = (ion: string): boolean => {
  const t = ion.slice(0, 200).replace(/\s+/g, ' ').trim();
  return (eiIonization(t) && EI_MINUS.test(t) && !EI_PLUS.test(t)) || /\b(?:negative|neg\.?)(?![A-Za-z])/i.test(t.replace(/\bnon[-‐‑\s]?negative\b/gi, '')) || /(?:^|[^A-Za-z])NI(?![A-Za-z])/.test(t);
};
// (positive mode said too: "EI- positive", "EI (+)")
const EI_PLUS = /[+⁺±]|(?:^|[^a-z])pos(?:itive)?(?![a-z])/i;

/** The wavelengths a rotation is measured at, in nm. */
export const ROTATION_NM: readonly [number, number] = [200, 1100];
/** Whether a text is a wavelength a rotation can be measured at, typed as a plain number: "546", "589.3"; not "0", "-5", "1e3" or "5460". */
export const rotationWavelength = (text: string): boolean => /^[1-9]\d{2,3}(?:\.\d{1,3})?$/.test(text) && Number(text) >= ROTATION_NM[0] && Number(text) <= ROTATION_NM[1];

// (electrospray by its names: "ESI", "HRESIMS", "ESI-MS", "nano-ESI", "ES-", "electrospray")
// (and its two gentler forms: nanospray, "NSI", and cold spray, "CSI")
const ESI = /(?:^|[^a-z])(?:hr|nano|n|h)?-?(?:esi?|[nc]si)(?:-?ms)?(?![a-z])|electro-?\s?spray/i;
// (another method named: negativeEsi isn't for it)
const OTHER_METHOD = /APCI|APPI|MALDI|DART|FAB|(?:^|[^a-z])(?:hr|p|n)?(?:LDI|DESI|CI|FD|FI|ASAP)(?:ms)?(?![a-z])/i;
// (a minus that is the ion's: in brackets, "ESI (−)", "(-)-ESI"; "-ve"; right after ESI or its MS and ending the words,
// "ESI−", "ESI-MS-, 3 kV", "ESI- mode"; or right before ESI and starting them, "-ESI". One between words is a dash: "ESI-TOF")
const MINUS_IN_BRACKETS = /[([]\s?[-‐‑−–⁻]\s?(?:ion|mode)?\s?[)\]]/i;
const MINUS_VE = /(?:^|[\s([]|si|es|ms|spray)[-‐‑−–]\s?ve(?![a-z])/i;
// (right after the name and with a space after it, "ESI- TOF", is a sign; "ESI-mode" and "ESI-ion trap" have a hyphen)
const MINUS_AFTER = /(?:^|[^a-z])(?:hr|nano|n|h)?-?(?:esi?|[nc]si|electro-?\s?spray)(?:[\s-]?ms)?(?:[\s/]?(?:⁻|[-‐‑−–](?=\s?(?:$|[),;/\]])))|[-‐‑−–](?=\s))/i;
const MINUS_BEFORE = /(?:^|[([])\s?[-‐‑−–⁻]\s?(?:hr|nano|n)?-?(?:esi?|[nc]si)(?![a-z])/i;
// (after a comma, "ESI, −", "ESI, 3 kV, −")
const MINUS_AFTER_COMMA = /[,;]\s?[-‐‑−–⁻]\s?(?:$|[,;)\]])/;
const POSITIVE = /[+⁺±]|(?:^|[^a-z])pos(?:itive)?(?![a-z])/i;
/** Whether an ionization says positive mode, and not both: "ESI+", "positive". */
export const saysPositive = (ion: string): boolean => { const t = ion.slice(0, 200); return POSITIVE.test(t) && !/[-−–⁻±]\s?(?:$|[)\],;])|neg/i.test(t); };
/**
 * Whether an ionization says negative-mode electrospray: "ESI−", "ESI (−)", "(−)-ESI", "ESI, negative", "HRESIMS neg.",
 * "ESI NI"; or "negative" with no method named. Not one that names another method, or positive mode too ("ESI+/−").
 */
export function negativeEsi(ionization: string): boolean {
  // (runs of spaces read as one, and no more than any ionization is long: the patterns have no long run to try)
  const ion = ionization.slice(0, 200).replace(/\s+/g, ' ').trim();
  if (OTHER_METHOD.test(ion) || eiIonization(ion) || POSITIVE.test(ion)) return false;
  return negativeIonization(ion) || (ESI.test(ion) && [MINUS_IN_BRACKETS, MINUS_VE, MINUS_AFTER, MINUS_BEFORE, MINUS_AFTER_COMMA].some((x) => x.test(ion)));
}

/**
 * The adduct an HRMS item with none typed is read as, by its ionization: electron ionization (EI)
 * gives the radical ion, [M]+• (or [M]−• for a negative ion said so); negative-mode ESI the
 * deprotonated one, [M−H]− (maintainer, 2026-12-21); anything else [M+H]+.
 */
export function defaultAdduct(ionization: string): string {
  if (!eiIonization(ionization)) return negativeEsi(ionization) ? '[M−H]−' : '[M+H]+';
  return negativeIonization(ionization) ? '[M]−•' : '[M]+•';
}

/**
 * Kept beside an HRMS item's adduct (true) when it was typed or chosen, not filled in by an earlier version, which
 * stored [M+H]+ in every new item: a typed one is never taken for that default, so nothing fills over it.
 */
export const ADDUCT_TYPED_KEY = 'adduct_typed';
/** Whether two adducts are one, however their charges and minus signs are typed: "[M-H]-", "[M−H]⁻". */
export const sameAdduct = (a: string, b: string): boolean => { const [x, y] = [a, b].map((t) => t.normalize('NFKC').replace(/[−–‐‑]/g, '-').replace(/[\s•·]/g, '')); return x === y; };
/** Mark (or, emptied, unmark) the adduct just set in an HRMS value as typed. */
export function markAdductTyped(value: Record<string, unknown>): void {
  if (partText(value.adduct).trim()) value[ADDUCT_TYPED_KEY] = true; else delete value[ADDUCT_TYPED_KEY];
}
/** A part's stored text that counts as typed ('' when none): not its default, unless marked typed (the HRMS adduct). */
export function typedPart(def: FieldDef, part: Part | undefined, value: Record<string, unknown>, key: string = part?.key ?? ''): string {
  const t = partText(value[key]).trim();
  if (def.key === 'hrms' && key === 'adduct' && value[ADDUCT_TYPED_KEY] === true) return t;
  return t !== partText(part?.default).trim() ? t : '';
}

/** An HRMS item's adduct: the one typed, else the default for its ionization (defaultAdduct); '' while it isn't decided (suggestions.ts): nothing is calculated or printed for it then. */
export function hrmsAdduct(value: Record<string, unknown>): string {
  if (isUndecided(value, 'adduct')) return '';
  return partText(value.adduct).trim() || defaultAdduct(partText(value.ionization).trim());
}

/**
 * Whether a field counts as filled in (for "9 / 9 required"). `text` is a rich-text field's
 * stored text; for a structure, `value` is true when there is one. A value of the wrong
 * form (a hand-edited file) counts as empty.
 */
export function isFilled(def: FieldDef, value: unknown, textValue = ''): boolean {
  if (def.kind === 'richtext' || def.kind === 'notes') return !!textValue.trim();
  if (def.kind === 'structure') return !!value;
  if (def.kind === 'parts') {
    const v = value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    return requiredParts(def).every((k) => partText(v[k]).trim() !== '');
  }
  if (def.kind === 'nmr') return Array.isArray(value) && value.some((r) => r && typeof r === 'object' && partText((r as Record<string, unknown>).text).trim() !== '');
  if (def.kind === 'attachments' || def.kind === 'private') return Array.isArray(value) && value.length > 0;
  if (def.kind === 'citations') return !!value && typeof value === 'object' && Array.isArray((value as { refs?: unknown }).refs) && ((value as { refs: unknown[] }).refs.length > 0);
  return false;
}

/** Non-empty values, trimmed, each once (the first spelling kept, capitals ignored). */
export function distinct(values: Iterable<unknown>): string[] {
  const out = new Map<string, string>();
  for (const v of values) {
    const t = partText(v).trim();
    if (t && !out.has(t.toLowerCase())) out.set(t.toLowerCase(), t);
  }
  return [...out.values()];
}

/** A learning drop-down's list: its own choices in order, then the others the project uses, A to Z. */
export function learnedChoices(part: Part, used: Iterable<unknown>): string[] {
  const builtin = distinct(part.choices ?? []);
  const known = new Set(builtin.map((c) => c.toLowerCase()));
  const extra = distinct(used).filter((v) => !known.has(v.toLowerCase()));
  return [...builtin, ...extra.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))];
}
