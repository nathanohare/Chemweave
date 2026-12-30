// Whether a spectrum's file name or title names a 2-D NMR experiment: one list for the SI screens'
// file-name guess (src/ui/si-mode.ts guessSpectrum) and Import SI's titles (si-import-spectra.ts typeFromText);
// and whether an NMR report's label is the name of one (checks.ts, dashboard.ts).
import { plainDigits } from '../chem/nmr/peak-details';

/**
 * Whether a file name names a 2-D NMR experiment: COSY, HSQC, HMBC, HMQC, NOESY, ROESY, TOCSY,
 * HOESY, DOSY, EXSY, INADEQUATE or HETCOR (with g, ed, me or dqf before it, or AD after HSQC: gCOSY,
 * edHSQC, HSQCAD, dqfCOSY), or "2D NMR" with a capital D (2d alone is a compound's number).
 * COSY, HSQC, HMBC, HMQC and HETCOR are 2-D whatever is next to them ("1d_HSQC" is compound 1d's);
 * the others are 1-D with a capital "1D" just before or after them ("1D NOESY", "NOESY_1D"); a lowercase
 * 1d is a compound's number, so "1d_NOESY" and "1d tocsy" are 2-D (the maintainer: 1-D is assumed, so
 * a file name seldom says it, and a 1d there is far likelier a compound).
 */
export function twoD(name: string): boolean {
  if (/(?:^|[^A-Za-z0-9])2D[\s_-]*(?:NMR|nmr|Nmr)/.test(name)) return true;
  // (also run on from a nucleus: "15NHMBC")
  const kinds = /(^|[^a-z0-9]|\d(?:h|c|n|f|p|b|si|se|sn|pt))((?:g|ed|me|dqf)?(cosy|hsqc(?:ad)?|hmbc|hmqc|noesy|roesy|tocsy|hoesy|dosy|exsy|inadequate|hetcor))(?=[^a-z0-9]|$)/gi;
  // (a name that says 2D is 2-D whatever else it says: "2D NOESY of 1d")
  if (/(?:^|[^A-Za-z0-9])2D(?:[^A-Za-z]|$)/.test(name)) return true;
  for (let m = kinds.exec(name); m; m = kinds.exec(name)) {
    // (COSY, HSQC, HMBC, HMQC and HETCOR have no 1-D form)
    if (/^(?:cosy|hsqc(?:ad)?|hmbc|hmqc|hetcor)$/i.test(m[3])) return true;
    // (a capital 1D right before or after it, "1D NOESY", "3a_1D_1H_NOESY", "1D 19F NOESY", "1D 19F{1H} NOESY", "1D selective NOESY", "1D 1H-19F HOESY", "NOESY_1D": a 1-D experiment;
    // never the end of a number, "11d_NOESY")
    const start = m.index + m[1].length, end = start + m[2].length;
    // (only a capital "1D" marks a 1-D experiment: a lowercase 1d is a compound's number, as with 2d)
    const oneD = /(?:^|[^A-Za-z0-9])1D[\s_-]*(?:(?:(?:\{[^{}]{1,40}\}[\s_-]?)?(?:1h|[\d⁰¹²³⁴⁵⁶⁷⁸⁹]{1,3}[A-Z][a-z]?)(?:[\s_-]?(?:\{[^{}]{1,40}\}|\[[^[\]]{1,40}\]|\([^()]{1,40}\))){0,2}|(?:[Bb]and[\s_-]?|BAND[\s_-]?)?(?:[Ss]el(?:ective|\.)?|SEL(?:ECTIVE)?)|[Gg]radient|GRADIENT|D?PFG(?:SE)?)[\s_,/–-]*){0,4}$/.test(name.slice(0, start)) || /^[\s_-]*1D(?:[^A-Za-z0-9]|$)/.test(name.slice(end));
    if (!oneD) return true;
  }
  return false;
}

/** The name of an experiment that lists some of a nucleus's signals, or other ones (DEPT-Q lists them all, so it is none), at the start of a label, after a 1D or 2D, NMR, nuclei, and the usual prefixes, in any order: "gHMBC", "DQF-COSY", "selective 1D NOE", "¹H–¹³C HSQC", "2D NMR (HSQC)". */
const EXPERIMENT_LABEL = /^\W{0,3}((?:(?:[12]D|NMR|\{?\d{1,3}[A-Z][a-z]?\}?|[HCNFP]|selective|sel|(?:multiplicity\W?)?(?:edited|ed)|gradient|phase\W?sensitive|gs|g|ps|me|(?:dq|tq)f?)\W{0,3}){0,7})(DEPT|TOCSY|COSY|HSQC(?:AD)?|HMQC|HMBC|HSQMBC|NOESY|ROESY|HOESY|NOE|ROE|HOE|DOSY|INADEQUATE|HETCOR|EXSY)(?![A-Za-z])/i;
/** What may come after it, in a label that is the experiment's name and no longer phrase ("HSQC-assisted assignments"): numbers, a solvent, brackets, another experiment. */
const AFTER_NAME = /^(?:\W{0,3}$|\s{0,2}[,;:([]|\W{0,3}(?:\d|[A-Za-z]{1,6}\d|(?:(?:and|or)\s)?(?:[12]D\W{1,3})?(?:g|ed|dqf)?(?:DEPT|TOCSY|COSY|HSQC(?:AD)?|HMQC|HMBC|HSQMBC|NOESY|ROESY|HOESY|NOE|ROE|HOE|DOSY|INADEQUATE|HETCOR|EXSY|NMR|spectr(?:um|a)|experiments?|data|correlations?|cross\W?peaks?|peaks|signals|difference|diff|enhancements?|edited|ed|DQF|LR|in|at|DMSO|acetone|methanol|MeOD|THF|benzene|toluene|pyridine)(?![A-Za-z])))/i;

/** Whether an NMR report's label is the name of a 2-D, NOE or DEPT experiment, so its list isn't the nucleus's own ("assigned by HSQC" says no such thing, and "inadequate" is a word). */
export function labelTwoD(label: unknown): boolean {
  const t = plainDigits(typeof label === 'string' ? label.trim() : ''), m = EXPERIMENT_LABEL.exec(t);
  if (m) return AFTER_NAME.test(t.slice(m[0].length)) && (m[2] !== m[2].toLowerCase() || !/^inadequate$/i.test(m[2]) || /[12]D/i.test(m[1]));
  // (2d alone is a compound's number)
  const two = /^2(?:D(?:\W{0,3}NMR(?![A-Za-z]))?|d\W{0,3}[Nn][Mm][Rr](?![A-Za-z]))/.exec(t);
  return !!two && AFTER_NAME.test(t.slice(two[0].length));
}
