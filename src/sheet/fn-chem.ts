// Chemistry functions that need no structure: SIGMA, the Hammett substituent constant of a
// group, for Hammett plots (Fit Line > Hammett). The values are the table the pKa estimates use
// (src/chem/pka.ts), then the Knowledge Base's own (src/kb/hammett.ts) for every other group it has,
// both from Hansch, Leo and Taft, Chem. Rev. 1991, 91, 165.

import { SIGMA } from '../chem/pka';
import { HAMMETT, type Hammett } from '../kb/hammett';
import { FnDef, omitted, textArg } from './args';
import { ERR, isError } from './values';

/** Common ways of writing a group, to the table's names (vinyl and ethynyl also as HAMMETT(…,"group") writes them, CH=CH2 and C≡CH; its other groups are looked up in TABLE_GROUPS). */
const ALIASES: Record<string, string> = {
  H: 'H', ME: 'Me', CH3: 'Me', ET: 'alkyl', C2H5: 'alkyl', IPR: 'alkyl', TBU: 'tBu', ALKYL: 'alkyl', R: 'alkyl',
  PH: 'aryl', C6H5: 'aryl', AR: 'aryl', ARYL: 'aryl', VINYL: 'vinyl', ETHENYL: 'vinyl', 'CH=CH2': 'vinyl', CHCH2: 'vinyl', C2H3: 'vinyl',
  ALKYNYL: 'alkynyl', ETHYNYL: 'alkynyl', CCH: 'alkynyl', 'C≡CH': 'alkynyl', 'C#CH': 'alkynyl',
  CF3: 'CF3', CCL3: 'CCl3', F: 'F', CL: 'Cl', BR: 'Br', I: 'I',
  OH: 'OH', OME: 'OR', OCH3: 'OR', OET: 'OR', OR: 'OR', OPH: 'OAr', OAR: 'OAr', OAC: 'OCOR', OCOR: 'OCOR', OCOME: 'OCOR', OCOCH3: 'OCOR',
  NH2: 'NH2', NHME: 'NHR', NHR: 'NHR', NME2: 'NR2', NR2: 'NR2', NET2: 'NR2', NHAC: 'NHCOR', NHCOR: 'NHCOR', NHCOME: 'NHCOR',
  N3: 'N3', NO: 'NO', NCO: 'NCO', NCS: 'NCS', NC: 'NC', NME3: 'NMe3', 'NME3+': 'NMe3', 'N(CH3)3': 'NMe3', 'N(CH3)3+': 'NMe3',
  NHSO2ME: 'NHSO2R', NHSO2R: 'NHSO2R', NO2: 'NO2', CN: 'CN', CHO: 'CHO',
  COME: 'COR', AC: 'COR', COCH3: 'COR', COR: 'COR', CO2ME: 'CO2R', COOME: 'CO2R', CO2ET: 'CO2R', COOET: 'CO2R', CO2R: 'CO2R',
  CO2H: 'CO2H', COOH: 'CO2H', CONH2: 'CONR2', CONME2: 'CONR2', CONR2: 'CONR2',
  SO2ME: 'SO2R', SO2R: 'SO2R', SO2NH2: 'SO2NR2', SO2NR2: 'SO2NR2', SO3H: 'SO3H', SOME: 'SOR', SOR: 'SOR', SME: 'SR', SR: 'SR', SH: 'SH',
  BPIN: 'B', 'B(OH)2': 'B', B: 'B', SIME3: 'Si', TMS: 'Si', SI: 'Si', 'PO(OET)2': 'P', P: 'P',
};

/** The names in the Knowledge Base's Hammett table of the groups people write another way, where the short table has no σp⁻ of theirs. */
const TABLE_NAMES: Record<string, string> = {
  ET: 'C2H5', IPR: 'i-C3H7', TBU: 't-C4H9', OPH: 'OC6H5', OAR: 'OC6H5',
  NME2: 'N(CH3)2', NR2: 'N(CH3)2', NET2: 'N(C2H5)2', NHAC: 'NHCOCH3', NHCOME: 'NHCOCH3', NHCOR: 'NHCOCH3',
};

/** A group's name without its spaces, hyphens and capitals: t-Bu is TBU (t-butyl has its own values, -0.10 and -0.20). */
const plainGroup = (group: string) => group.trim().replace(/[\s−–-]/g, '').toUpperCase();

/**
 * A group written with a hyphen or a space between S and O, which says that the O is in the chain: S-OMe, S-O-CH3 and
 * S OMe (S–O–CH3) are not SOMe, the sulfoxide S(=O)CH3. (S-O2Me, with a number after the O, is a sulfone all the same.)
 */
const S_THEN_O = /^S[\s-]+O(?![\d₂₃])[\s-]*(.*)$/i;
const S_OME = HAMMETT.find((h) => h.group === 'S-OMe');

/** Every group of the Knowledge Base's Hammett table, by its name there: what HAMMETT(…,"group") gives. */
const TABLE_GROUPS = new Map<string, Hammett>(HAMMETT.map((h) => [plainGroup(h.group), h]));

/** σ of a group: position "para" (or "p", the default), "meta" ("m") or "para-" ("p-", σp⁻). Null when unknown. */
export function hammettSigma(group: string, position = 'para'): number | null {
  // (own names only: toString or constructor isn't a group)
  const own = (k: string) => (Object.hasOwn(ALIASES, k) ? ALIASES[k] : undefined);
  const chain = S_THEN_O.exec(group.trim().replace(/[−–]/g, '-'));
  const hyphened = chain && /^(?:ME|CH3|CH₃)$/i.test(chain[1]) ? S_OME : undefined;
  // (the table has no other group of this kind: S-OPh is not SOPh, so it has no value rather than the sulfoxide's)
  if (chain && !hyphened) return null;
  const key = hyphened ? undefined : own(plainGroup(group)) ?? own(group.trim());
  const listed = key ? undefined : hyphened ?? TABLE_GROUPS.get(plainGroup(group));
  if (!key && !listed) return null;
  const p = position.trim().toLowerCase().replace(/[−–]/g, '-');
  const i = p === 'm' || p === 'meta' ? 0 : p === 'p-' || p === 'para-' || p === 'p minus' || p === 'para minus' ? 2 : p === 'p' || p === 'para' ? 1 : -1;
  if (i < 0) return null;
  // (σp⁻ is σp for a group with none measured, as in SIGMA's table; a group with neither has no value)
  if (listed) return i === 0 ? listed.sm : i === 1 ? listed.sp : listed.spMinus ?? listed.sp;
  if (!key || key === 'H') return 0;
  const row = SIGMA[key];
  // (the short table repeats σp where it has no σp⁻: the Knowledge Base's table may have a measured one)
  if (row && i === 2 && row[2] === row[1]) { const g = plainGroup(group); return TABLE_GROUPS.get(plainGroup(TABLE_NAMES[g] ?? g))?.spMinus ?? row[2]; }
  return row ? row[i as 0 | 1 | 2] : null;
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
      return v ?? ERR.na(`No Hammett σ for ${g} (${pos}): try a group such as "NO2", "CN", "Cl", "OMe", "NMe2" or "CO2Me", and "para", "meta" or "para-"`);
    },
  },
};
