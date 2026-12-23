// Chemistry functions that need no structure: SIGMA, the Hammett substituent constant of a
// group, for Hammett plots (Fit Line > Hammett). Every value is the Knowledge Base's own
// (src/kb/hammett.ts), from Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165: σm and σp from its
// Table I, σp⁻ from its Table V. (The pKa estimates' own table, src/chem/pka.ts, puts groups in
// classes, NEt2 with NMe2, so it is not one to read a group's constant from.)

import { HAMMETT, type Hammett } from '../kb/hammett';
import { FnDef, omitted, textArg } from './args';
import { ERR, isError } from './values';

/**
 * Common ways of writing a group, to its name in the Knowledge Base's table (which every other group is looked up by,
 * TABLE_GROUPS). A name for a whole class (R, OR, NR2, COR) stands for its usual member: ethyl for an alkyl group,
 * the methyl one of the others. A group the survey didn't measure has no entry, rather than a like one's values.
 */
const ALIASES: Record<string, string> = {
  ME: 'CH3', ET: 'C2H5', ALKYL: 'C2H5', R: 'C2H5', IPR: 'i-C3H7', TBU: 't-C4H9',
  PH: 'C6H5', AR: 'C6H5', ARYL: 'C6H5', VINYL: 'CH=CH2', ETHENYL: 'CH=CH2', CHCH2: 'CH=CH2', C2H3: 'CH=CH2',
  ALKYNYL: 'C≡CH', ETHYNYL: 'C≡CH', CCH: 'C≡CH', 'C#CH': 'C≡CH',
  OME: 'OCH3', OR: 'OCH3', OET: 'OC2H5', OPH: 'OC6H5', OAR: 'OC6H5', OAC: 'OCOCH3', OCOR: 'OCOCH3', OCOME: 'OCOCH3',
  NHME: 'NHCH3', NHR: 'NHCH3', NME2: 'N(CH3)2', NR2: 'N(CH3)2', NET2: 'N(C2H5)2', NHAC: 'NHCOCH3', NHCOR: 'NHCOCH3', NHCOME: 'NHCOCH3',
  NCO: 'N=C=O', NCS: 'N=C=S', NME3: 'N(CH3)3⁺', 'NME3+': 'N(CH3)3⁺', 'N(CH3)3': 'N(CH3)3⁺', 'N(CH3)3+': 'N(CH3)3⁺',
  NHSO2ME: 'NHSO2CH3', NHSO2R: 'NHSO2CH3',
  COME: 'COCH3', AC: 'COCH3', COR: 'COCH3', CO2ME: 'COOCH3', COOME: 'COOCH3', CO2R: 'COOCH3', CO2ET: 'COOC2H5', COOET: 'COOC2H5',
  CO2H: 'COOH', CONR2: 'CONH2', CONME2: 'CON(CH3)2',
  SO2ME: 'SO2CH3', SO2R: 'SO2CH3', SO2NR2: 'SO2NH2', SOME: 'SOCH3', SOR: 'SOCH3', SME: 'SCH3', SR: 'SCH3',
  // (the sulfonic acid is ionized wherever its constants were measured)
  SO3H: 'SO3⁻',
  B: 'B(OH)2', SIME3: 'Si(CH3)3', TMS: 'Si(CH3)3', SI: 'Si(CH3)3', 'PO(OET)2': 'PO(OC2H5)2', P: 'PO(OC2H5)2',
};

/** A group's name without its spaces, hyphens and capitals: t-Bu is TBU (t-butyl has its own values, -0.10 and -0.20). */
const plainGroup = (group: string) => group.trim().replace(/[\s−–-]/g, '').toUpperCase();

/**
 * A group written with a hyphen or a space between S and O, which says that the O is in the chain: S-OMe, S-O-CH3 and
 * S OMe (S–O–CH3) are not SOMe, the sulfoxide S(=O)CH3. (S-O2Me, with a number after the O, is a sulfone all the same.)
 */
const S_THEN_O = /^S[\s-]+O(?![\d₂₃])([^]*)$/i;
const S_OME = HAMMETT.find((h) => h.group === 'S-OMe');

/** Every group of the Knowledge Base's Hammett table, by its name there: what HAMMETT(…,"group") gives. */
const TABLE_GROUPS = new Map<string, Hammett>(HAMMETT.map((h) => [plainGroup(h.group), h]));

/** σ of a group: position "para" (or "p", the default), "meta" ("m") or "para-" ("p-", σp⁻). Null when unknown, or not measured. */
export function hammettSigma(group: string, position = 'para'): number | null {
  const chain = S_THEN_O.exec(group.trim().replace(/[−–]/g, '-'));
  const hyphened = chain && /^[\s-]*(?:ME|CH3|CH₃)$/i.test(chain[1]) ? S_OME : undefined;
  // (the table has no other group of this kind: S-OPh is not SOPh, so it has no value rather than the sulfoxide's)
  if (chain && !hyphened) return null;
  const name = plainGroup(group);
  // (own names only: toString or constructor isn't a group)
  const listed = hyphened ?? TABLE_GROUPS.get(Object.hasOwn(ALIASES, name) ? plainGroup(ALIASES[name]) : name);
  if (!listed) return null;
  const p = position.trim().toLowerCase().replace(/[−–]/g, '-');
  if (p === 'm' || p === 'meta') return listed.sm;
  if (p === 'p' || p === 'para') return listed.sp;
  // (no σp⁻ measured is no value, as in HAMMETT, never σp in its place: they are far apart for a group that gives its
  // lone pair, −0.12 and −0.83 for N(CH3)2)
  if (p === 'p-' || p === 'para-' || p === 'p minus' || p === 'para minus') return listed.spMinus ?? null;
  return null;
}

export const CHEM_FUNCTIONS: Record<string, FnDef> = {
  // SIGMA(group, [position]): the Hammett σ of a substituent ("NO2", "OMe", "Cl"…)
  SIGMA: {
    min: 1, max: 2,
    fn: (args) => {
      const g = textArg(args, 0);
      if (isError(g)) return g;
      const pos = omitted(args, 1) ? 'para' : textArg(args, 1);
      if (isError(pos)) return pos;
      const v = hammettSigma(g, pos);
      if (v !== null) return v;
      const sp = /^\s*p(?:ara)?\s*(?:[-−–]|minus)\s*$/i.test(pos) ? hammettSigma(g) : null;
      if (sp !== null) return ERR.na(`No σp⁻ was measured for ${g} (Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165). Its σp is ${sp.toFixed(2).replace('-', '−')}: SIGMA("${g.replace(/"/g, '""')}","para")`);
      return ERR.na(`No Hammett σ for ${g} (${pos}): try a group such as "NO2", "CN", "Cl", "OMe", "NMe2" or "CO2Me", and "para", "meta" or "para-"`);
    },
  },
};
