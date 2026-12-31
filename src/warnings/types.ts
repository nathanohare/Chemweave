// Every kind of warning Chemweave gives, in one list. Settings ▸ Warnings, the Warnings list, Review
// Warnings, the counts of what is ignored or turned off, and the menus all read it, so a new warning needs
// an entry here, its check, and tests (docs/developers.md, "Adding a warning").
//
// An id is saved in people's files and settings: never change or reuse one. To rename a type, give the new
// one `was: ['old.id']`.

export type WarningArea = 'structure' | 'si';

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
  s(STEREO, 'stereo-label', 'Stereo label disagrees with the structure', 'A stereo label from the file differs from the one worked out from the structure.'),
  s(STEREO, 'label-wedge', 'Wedge from a label shows no R or S', "A wedge or hash starts at a label that doesn't say which side each group is on, so no R or S can be shown."),
] as const satisfies readonly WarningType[];

/** A type's id, as the checks give it. */
export type WarningId = (typeof WARNING_TYPES)[number]['id'];

const BY_ID = new Map<string, WarningType>();
for (const t of WARNING_TYPES as readonly WarningType[]) for (const id of [t.id, ...(t.was ?? [])]) BY_ID.set(id, t);

/** The type with this id, or one it had before; undefined for one this version doesn't know (a newer version's). */
export const warningType = (id: string): WarningType | undefined => BY_ID.get(id);

/** The id as it is now: another only for a type that was renamed. */
export const currentId = (id: string): string => BY_ID.get(id)?.id ?? id;

/** The types of an area by category, in the list's order. */
export function warningCategories(area?: WarningArea): { name: string; area: WarningArea; types: WarningType[] }[] {
  const out: { name: string; area: WarningArea; types: WarningType[] }[] = [];
  for (const t of WARNING_TYPES as readonly WarningType[]) {
    if (area && t.area !== area) continue;
    const c = out.find((x) => x.name === t.category && x.area === t.area);
    if (c) c.types.push(t); else out.push({ name: t.category, area: t.area, types: [t] });
  }
  return out;
}
