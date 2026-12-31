// Every kind of warning Chemweave gives, in one list. Settings ▸ Warnings, the Warnings list, Review
// Warnings, the counts of what is ignored or turned off, and the menus all read it, so a new warning needs
// an entry here, its check, and tests (docs/developers.md, "Adding a warning").
//
// An id is saved in people's files and settings: never change or reuse one. To rename a type, give the new
// one `was: ['old.id']`.

export type WarningArea = 'structure' | 'text' | 'si';

/** The few major groups the categories are put in, in their order: as Settings ▸ Warnings, the Warnings list and Review Warnings name them. */
export const WARNING_GROUPS = ['Structures', 'Text', 'SI Data', 'SI Document'] as const;
export type WarningGroupName = (typeof WARNING_GROUPS)[number];

export interface WarningType {
  /** Saved in files and settings: never changed. */
  id: string;
  area: WarningArea;
  category: string;
  /** As Settings lists it. */
  name: string;
  /** Why it appears, for the "i" beside it and About This Warning. */
  why: string;
  /** Not in the Warnings list (nor marked on the drawing) unless the person turns it on: Review Warnings alone stops on it. */
  reviewOnly?: true;
  /** Ids it had before, which files and settings may still have. */
  was?: string[];
}

const s = (category: string, id: string, name: string, why: string, more: Partial<WarningType> = {}): WarningType => ({ id: `structure.${id}`, area: 'structure', category, name, why, ...more });

const BONDS = 'Bonds and Charges', RINGS = 'Rings', LABELS = 'Labels', PLACE = 'Placement', STEREO = 'Stereochemistry';

const si = (category: string, id: string, name: string, why: string, more: Partial<WarningType> = {}): WarningType => ({ id: `si.${id}`, area: 'si', category, name, why, ...more });
const text = (category: string, id: string, name: string, why: string): WarningType => ({ id: `text.${id}`, area: 'text', category, name, why });
const WORDS = 'Spelling and Grammar', FORMAT = 'Chemical Formatting';
const NMR = 'NMR', YIELD = 'Yield and Procedure', LINKS = 'IDs and Links', FILES = 'Files';

export const WARNING_TYPES = [
  s(BONDS, 'too-many-bonds', 'Too many bonds', 'An atom has more bonds than its element and charge allow. Metals are not checked.'),
  s(BONDS, 'too-few-bonds', 'Too few bonds on a label', 'A label with its hydrogens written out, such as NH, has fewer bonds than the element needs, so the formula would not match the drawing.'),
  s(BONDS, 'lone-pairs', 'Too many lone pairs', 'An atom has more lone pairs drawn on it than its electrons allow.'),
  s(BONDS, 'shared-lone-pair', 'One lone pair given to two metals', 'A nitrogen with one lone pair is drawn giving it to two metals, or to a metal and another atom.'),
  s(BONDS, 'isotope', "Isotope that doesn't exist", 'The mass number is not one the element is known to have.'),
  s(BONDS, 'ion-charge', 'Wrong or missing charge on a text ion', "An ion typed as text has no charge written, or one that doesn't fit it."),
  s(BONDS, 'salt-charge', 'Salt left with a charge', "The ions of a salt typed as text don't add up to zero."),
  s(BONDS, 'd-count', "d-electron count doesn't fit", "The electrons drawn in a d-orbital splitting diagram don't match its metal ion."),
  s(RINGS, 'partly-aromatic', 'Partly aromatic ring', 'Some bonds of a ring are drawn aromatic and others are not, so the aromatic ones count as single bonds.'),
  s(RINGS, 'not-aromatic', "Ring can't be aromatic as drawn", "A ring is drawn aromatic, but its atoms can't each have a double bond, so it counts as single bonds."),
  s(LABELS, 'label-unread', "Label can't be read", "A label isn't understood as chemistry, so it is left out of the formula and mass."),
  s(LABELS, 'label-unsure', 'Label may be read another way', 'Chemweave can read the label in more than one way, or had to guess which atom a bond is on.'),
  s(LABELS, 'label-brackets', "Brackets don't pair in a label", 'A label has an opening bracket with no closing one, or the reverse.'),
  s(LABELS, 'text-unread', "Text set as chemistry can't be read", "Text set to Chemical isn't understood, so it is left out of the formula and mass."),
  s(LABELS, 'label-reused', 'Same label on different structures', 'The same compound label is under different structures.'),
  s(LABELS, 'repeat-bracket', 'Repeat bracket without a partner', "A bracket with a repeat label has no bracket facing it, so it isn't counted."),
  s(PLACE, 'atom-on-atom', 'Atom on another atom', "Two atoms that aren't joined are almost in the same place."),
  s(PLACE, 'atom-on-bond', 'Atom on a bond', "An atom sits on a bond that isn't its own."),
  s(PLACE, 'near-structure', 'Very close to another structure', 'The end of one structure is so close to another that the two may have been meant to be joined.'),
  s(PLACE, 'inside-ring', 'Loose atom inside a ring', 'A single atom is inside a small ring and not joined to it.'),
  s(PLACE, 'lone-bond', 'Single bond on its own', 'A bond with nothing else on it reads as ethane. It may have been meant as a line.'),
  s(STEREO, 'stereo-label', 'Stereo label disagrees with the structure', 'A stereo label from the file differs from the one the structure as drawn gives.'),
  s(STEREO, 'label-wedge', 'Wedge from a label shows no R or S', "A wedge or hash starts at a label that doesn't say which side each group is on, so no R or S can be shown."),

  // (which check gives which: warnings/text.ts. The List boxes of spelling and of chemical formatting are the choices of Settings ▸ Typing and Proofing)
  text(WORDS, 'misspelled', 'Misspelled word', "A word isn't in the English, chemistry, lab or name-reaction dictionaries, or in your own."),
  text(WORDS, 'repeated-word', 'Word written twice', 'The same word is written twice in a row, such as “the the”.'),
  text(WORDS, 'article', '“a” or “an” before the wrong sound', '“An” goes before a vowel sound and “a” before a consonant sound: an hour, a unit, an NMR tube.'),
  text(WORDS, 'small-letter', 'Sentence starting with a small letter', 'The word after a period, question mark or exclamation mark has no capital.'),
  text(WORDS, 'extra-space', 'More than one space between words', 'Two words have two or more spaces between them.'),
  text(WORDS, 'space-before', 'Space before punctuation', 'There is a space before a period, comma, semicolon or colon.'),
  text(FORMAT, 'formula', 'Formula without subscripts', 'The digits of a formula are on the line (PdCl2), or the charge of an ion is not raised (SO42−).'),
  text(FORMAT, 'solvent', 'Deuterated solvent not formatted', 'An NMR solvent is written without its italic d or its subscripts: DMSO-d6, CDCl3.'),
  text(FORMAT, 'nucleus', 'Nucleus before “NMR” not superscripted', 'The mass number of a nucleus is on the line: 13C NMR.'),
  text(FORMAT, 'unit-space', 'No space between a number and its unit', 'A number is written against its unit: 5mL, 25°C.'),
  text(FORMAT, 'number-range', 'Hyphen in a number range', 'A range of numbers has a hyphen and not an en dash: 7.36-7.29.'),

  // (which warning of an SI project is of which type: si/warning-types.ts)
  si('HRMS', 'hrms-mass', 'Found mass outside the limit', "The found m/z is further from the calculated one than the project's limit, or the error can't be calculated."),
  si('HRMS', 'hrms-identical', 'Found mass equal to the calculated one', 'The found m/z is the calculated one to every decimal place given. It may have been copied from the wrong column.'),
  si('HRMS', 'hrms-adduct', "Adduct and counter-ion don't agree", "The adduct takes away a counter-ion that isn't drawn, or adds a charge to an ion that has one already, or a typed M is the cation alone."),
  si('HRMS', 'hrms-formula-differs', "Formula differs from the structure's", "The M formula typed in the HRMS field isn't the structure's."),
  si('HRMS', 'hrms-report-differs', 'Report differs from the value entered', "The found m/z typed in isn't the one in the attached report."),
  si('HRMS', 'hrms-unread', "HRMS formula can't be read", 'The M formula typed in the HRMS field is not a formula, so no mass can be calculated from it.'),
  si(NMR, 'h-count', "¹H integration doesn't match the structure", 'The integrals of a ¹H report add up to another number of hydrogens than the structure has, or a peak has none. NH and OH hydrogens are often not seen.'),
  si(NMR, 'c-count', "¹³C signal count doesn't match the structure", 'A ¹³C report lists more or fewer signals than the structure has distinct carbons. C–F coupling, rotamers and overlapping signals can make these differ.'),
  si(NMR, 'solvent-peak', 'Peak where a solvent or impurity appears', 'A listed shift is where a common solvent or impurity appears in the same solvent, or the report names no solvent.', { reviewOnly: true }),
  si(NMR, 'nmr-frequency', "Frequency doesn't match the ¹H one", "The spectrometer frequencies of two reports can't both be from one magnet. Two spectrometers may have been used.", { reviewOnly: true }),
  si(NMR, 'large-j', 'Large J value', 'A ¹H coupling constant is over 20 Hz, which is rare between hydrogens. Couplings to F and P can be this large.'),
  si(NMR, 'shift-digits', 'Shift left out or rounded', 'A shift has more digits than a shift can have, so it was rounded or left out.'),
  si(NMR, 'nmr-heading', "Heading isn't recognized", "The report starts with a heading that isn't read as one, so it prints under a second heading."),
  si(NMR, 'no-heteroatom-nmr', 'Element present but no NMR for it', 'The structure has fluorine and there is no ¹⁹F report. The project settings add ³¹P and ¹¹B.'),
  si(NMR, 'spectra-reports', 'Spectrum without a report, or a report without a spectrum', 'A nucleus has an NMR report but no attached spectrum, or the reverse.'),
  si(YIELD, 'yield', "Yield doesn't match the amounts", 'The % yield is over 1 away from the one calculated from the mass, scale and molecular weight. That is right when the yield is based on another reagent or stoichiometry.'),
  si(YIELD, 'procedure-values', 'General procedure missing, or needs a value', 'The general procedure chosen was deleted, or one of its {placeholders} has no value for this compound.'),
  si(YIELD, 'procedure-scale', 'Scale differs from the procedure', "The scale typed for the general procedure isn't the one in the Scale field."),
  si(YIELD, 'purification-unprinted', "Purification wording isn't printed", 'The general procedure has a {purification} placeholder of its own, so the sentence typed under Purification is not printed.'),
  si(YIELD, 'procedure-name', 'Two general procedures with one name', 'Two general procedures have the same name, so a reader could not tell them apart.'),
  si('Other Data', 'rotation-wavelength', 'Not a wavelength for optical rotation', "The wavelength of an optical rotation is not one that polarimeters measure at."),
  si('Structure', 'generic-atom', 'Generic atom in a structure', 'The structure has an R, X or other generic atom, so no formula or mass can be calculated.'),
  si('Structure', 'structure-charge', "Charges of the structure don't add up to zero", 'It is usually a salt drawn without its counter-ion.'),
  si(LINKS, 'compound-id', 'Duplicate or missing compound ID', 'Two compounds have the same ID, or a compound has none.'),
  si(LINKS, 'duplicate-label', 'Duplicate figure, table or scheme label', 'Two figures, tables or schemes have the same label.'),
  si(LINKS, 'deleted-mention', 'Mention of something deleted', 'A text mentions a compound, figure, table or scheme that is gone, so it prints as “??”.'),
  si(LINKS, 'missing-citation', 'Citation of a deleted reference', 'A text cites a reference that is no longer in the References list.'),
  si(LINKS, 'reference-authors', 'Several authors on one line of a reference', 'An author line of a reference looks like several authors, so it would not print as it should.'),
  si(FILES, 'missing-file', 'Missing figure or table file', "The picture or table file of a figure or table is gone or can't be printed, or its line prints as text."),
  si(FILES, 'pdf-pages', "PDF page can't be drawn", "A page of an attached PDF couldn't be drawn, so a gray box prints in its place."),
  si(FILES, 'xray', "X-ray structure can't be drawn", "An X-ray structure's CIF is missing or can't be drawn in full."),
] as const satisfies readonly WarningType[];

/** A type's id, as the checks give it. */
export type WarningId = (typeof WARNING_TYPES)[number]['id'];

const BY_ID = new Map<string, WarningType>();
for (const t of WARNING_TYPES as readonly WarningType[]) for (const id of [t.id, ...(t.was ?? [])]) BY_ID.set(id, t);

/** The type with this id, or one it had before; undefined for one this version doesn't know (a newer version's). */
export const warningType = (id: string): WarningType | undefined => BY_ID.get(id);

/** The id as it is now: another only for a type that was renamed. */
export const currentId = (id: string): string => BY_ID.get(id)?.id ?? id;

/** The major group a type is in. */
export const warningGroup = (t: WarningType): WarningGroupName =>
  (t.area === 'structure' ? 'Structures' : t.area === 'text' ? 'Text' : t.category === LINKS || t.category === FILES ? 'SI Document' : 'SI Data');

/** Where a type is in the list: "Structures: Rings". */
export const warningPath = (t: WarningType): string => `${warningGroup(t)}: ${t.category}`;

/** Every type by category, in the list's order, the categories by major group. */
export function warningGroups(): { name: WarningGroupName; categories: { name: string; types: WarningType[] }[] }[] {
  return WARNING_GROUPS.map((name) => {
    const categories: { name: string; types: WarningType[] }[] = [];
    for (const t of WARNING_TYPES as readonly WarningType[]) {
      if (warningGroup(t) !== name) continue;
      const c = categories.find((x) => x.name === t.category);
      if (c) c.types.push(t); else categories.push({ name: t.category, types: [t] });
    }
    return { name, categories };
  });
}
