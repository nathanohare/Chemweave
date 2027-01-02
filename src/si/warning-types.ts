// Which type of the shared list (src/warnings/types.ts) each warning of an SI project is of, the types turned
// off for the project, and the project's own warnings that are ignored. A compound's ignored warnings stay
// where they always were, in its compound.json ("dismissed": checks.ts isDismissed).

import { currentId, warningType, type WarningId } from '../warnings/types';
import { typeShown, withTypeOff, type WarningPlace } from '../warnings/control';
import type { Json } from './project';

/** By the whole key of a warning, where one check gives several types. */
const BY_KEY: Record<string, WarningId> = {
  'structure:generic': 'si.generic-atom', 'structure:charge': 'si.structure-charge',
  'hrms:ppm': 'si.hrms-mass', 'hrms:identical': 'si.hrms-identical', 'hrms:formula-differs': 'si.hrms-formula-differs', 'hrms:report-differs': 'si.hrms-report-differs', 'hrms:formula-unreadable': 'si.hrms-unread',
  'hrms:typed-cation': 'si.hrms-adduct', 'hrms:counter-ion': 'si.hrms-adduct', 'hrms:charged': 'si.hrms-adduct', 'hrms:radical': 'si.hrms-adduct', 'hrms:chosen-piece': 'si.hrms-adduct',
  'gp:scale-differs': 'si.procedure-scale', 'gp:purification-sentence': 'si.purification-unprinted',
};
/** By the check it comes from (dashboard.ts CHECK_LABELS). */
const BY_CHECK: Record<string, WarningId> = {
  id: 'si.compound-id', structure: 'si.generic-atom', hrms: 'si.hrms-mass', c13: 'si.c-count', h1: 'si.h-count', impurity: 'si.solvent-peak', coupling: 'si.large-j', nmr_heading: 'si.nmr-heading', nmr_digits: 'si.shift-digits',
  rotation: 'si.rotation-wavelength', yield: 'si.yield', spectra: 'si.spectra-reports', frequency: 'si.nmr-frequency', heteroatom: 'si.no-heteroatom-nmr', gp: 'si.procedure-values', mention: 'si.deleted-mention',
  citation: 'si.missing-citation', reference: 'si.reference-authors', label: 'si.duplicate-label', object: 'si.missing-file', gp_name: 'si.procedure-name', xray: 'si.xray', pdf_pages: 'si.pdf-pages',
};

/** The type of a compound's or the project's warning. */
export const siWarningType = (w: { check: string; key: string }): WarningId | undefined =>
  (Object.hasOwn(BY_KEY, w.key) ? BY_KEY[w.key] : Object.hasOwn(BY_CHECK, w.check) ? BY_CHECK[w.check] : undefined);

const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/** Where project.json keeps the types that are off: an object, so that two people's changes are put together type by type. */
export const TYPES_OFF = 'warnings_off';
/** Where it keeps the project's own warnings that are ignored, as compound.json keeps a compound's. */
export const IGNORED = 'dismissed_warnings';

/** The types turned off for the project. */
export function siTypesOff(settings: Json): string[] | undefined {
  const v = settings[TYPES_OFF];
  let off: string[] | undefined;
  if (isObj(v)) for (const [id, on] of Object.entries(v)) if (on === true) off = withTypeOff(off, id, true);
  return off;
}

/** Put the types that are off in the project's settings (none: nothing is kept). What else is there, from a newer version, stays. */
export function storeSiTypesOff(settings: Json, off: readonly string[] | undefined): void {
  const was = settings[TYPES_OFF], out: Json = {};
  const known = new Set((siTypesOff(settings) ?? []).map(currentId));
  if (isObj(was)) for (const [id, on] of Object.entries(was)) if (on !== true || !known.has(currentId(id))) out[id] = on;
  for (const id of off ?? []) out[id] = true;
  if (Object.keys(out).length) settings[TYPES_OFF] = out; else delete settings[TYPES_OFF];
}

/** Whether a warning shows in this place: its type is on, everywhere and for the project. One of no known type always does. */
export function siShown(w: { check: string; key: string }, place: WarningPlace, off: readonly string[] | undefined): boolean {
  const type = siWarningType(w);
  return !type || typeShown(type, place, off);
}

/** Whether one of the project's own warnings is ignored (and what it was about hasn't changed since). */
export function projectIgnores(settings: Json, w: { key: string; fingerprint: string }): boolean {
  const all = settings[IGNORED], d = isObj(all) && Object.hasOwn(all, w.key) ? all[w.key] : undefined;
  return isObj(d) && d.fingerprint === w.fingerprint;
}

/** What it is called where no list has room for its words. */
export const siTypeName = (w: { check: string; key: string }): string => warningType(siWarningType(w) ?? '')?.name ?? '';
