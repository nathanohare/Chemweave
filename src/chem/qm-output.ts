// Reading the results of quantum chemistry jobs (Gaussian .log/.out, ORCA .out) for energy
// diagrams: the energy (free energy when a frequency job ran, else the electronic energy), how
// many imaginary frequencies there are (one: a transition state), the level of theory from the
// route line or input, and the last geometry. Read from the plain text the programs write.

import { maxOf } from '../io/min-max';
import { SYMBOLS } from './elements';
import { COVALENT } from './crystal';
import { baseName } from '../io/path-name';

export interface QmAtom { el: string; x: number; y: number; z: number }

export interface QmResult {
  program: 'Gaussian' | 'ORCA';
  /** The name the job goes by (the file's name without its extension). */
  name: string;
  /**
   * Energies in hartree, where the output gives them. `scf` is the electronic energy at the job's
   * own level: the SCF energy for HF and DFT, the method's own final energy for post-HF methods
   * (MP2, CCSD(T)…), double hybrids and ONIOM, and the 0 K energy of a composite method (CBS-QB3,
   * G4…), whose free energy and enthalpy are its own too, not the lower-level frequency job's, and
   * the excited state's total energy for a TD-DFT, TD-HF or CIS job.
   */
  scf: number | null;
  enthalpy: number | null;
  free: number | null;
  /** Imaginary frequencies (null: no frequency job). */
  imaginary: number | null;
  /** The job's route or input asks to move the atoms (an optimization, a scan or a path), so a frequency job before it was at another geometry. */
  movesGeometry?: boolean;
  /** The level of theory, written the way papers do (B3LYP-D3(BJ)/def2-TZVP, SMD(THF)). */
  theory: string;
  atoms: QmAtom[];
  /** What a job that printed no coordinates says of its molecule: its formula (as formulaKey), or only how many atoms it has. */
  made?: string;
  atomCount?: number;
  /** The job did not finish normally. */
  unfinished: boolean;
  /** Where `scf` came from when it isn't the SCF energy (MP2, CCSD(T), CBS-QB3 (0 K), ONIOM extrapolated, TD-DFT excited-state). */
  energyFrom?: string;
  /** An excited-state job's state of interest (Gaussian Root=, ORCA IRoot, 1 when not given). */
  excitedRoot?: number;
  /** Which excited states it asked for: Gaussian's Singlets (the default), Triplets or 50-50, ORCA's IRootMult. Root=1 of the triplets is not Root=1 of the singlets. */
  excitedSpin?: 'singlets' | 'triplets' | '50-50';
  /** The route asks for a post-HF, double-hybrid, composite, ONIOM or excited-state energy that the output doesn't give, so `scf` is the SCF energy only. */
  missing?: string;
  /** The molecule's charge and spin multiplicity, where the output gives them (Gaussian's "Charge = 0 Multiplicity = 1", ORCA's "* xyz 0 1"). */
  charge?: number;
  multiplicity?: number;
  /**
   * Something the reader wants the user to know about where the numbers came from: a log of several
   * jobs whose energy and thermal values come from different jobs, or an energy line the route
   * doesn't name, not used (review F1c-R06).
   */
  note?: string;
}

/**
 * Hartree in each unit the diagram offers. CODATA 2018 (the NIST Reference on Constants, Units, and
 * Uncertainty, physics.nist.gov/cuu/Constants): 1 Eh = 27.211386245988 eV and 4.3597447222071e-18 J,
 * which with the Avogadro constant 6.02214076e23 /mol is 2625.4996394799 kJ/mol, and over the
 * thermochemical calorie (4.184 J) 627.5094740631 kcal/mol; here each to the figures shown.
 */
export const HARTREE: Record<string, number> = { 'kcal/mol': 627.509474, 'kJ/mol': 2625.499639, eV: 27.211386 };

// every element (Gaussian numbers atoms past bismuth too: Po, U…); 0 and unknown numbers read as X
const ELEMENTS = SYMBOLS.map((el, z) => (z ? el : 'X'));

/** Which program wrote this text, if either. */
export function qmProgram(text: string): QmResult['program'] | null {
  if (/Gaussian, Inc\.|Entering Gaussian System|^[ \t]*#[pPnNtT]?\s/m.test(text.slice(0, 20000)) && /SCF Done:|Standard orientation:|Input orientation:/.test(text)) return 'Gaussian';
  if (/\* O   R   C   A \*|O   R   C   A|FINAL SINGLE POINT ENERGY/.test(text)) return 'ORCA';
  return null;
}

/** Read one output file. Null when it is neither program's output. */
export function readQmOutput(text: string, fileName = ''): QmResult | null {
  const program = qmProgram(text);
  if (!program) return null;
  const name = baseName(fileName).replace(/\.(log|out|txt)$/i, '');
  return program === 'Gaussian' ? readGaussian(text, name) : readOrca(text, name);
}

const last = (text: string, re: RegExp): RegExpExecArray | null => {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  let m: RegExpExecArray | null, out: RegExpExecArray | null = null;
  while ((m = g.exec(text))) out = m;
  return out;
};
/** The last match of `re` on a line that has `key` (found from the end, so a long log isn't searched through). */
const lastAt = (text: string, key: string, re: RegExp): RegExpExecArray | null => {
  const at = text.lastIndexOf(key);
  return at < 0 ? null : re.exec(text.slice(at, at + 400));
};

// ---------------------------------------------------------------- Gaussian

/**
 * The final energies Gaussian prints for methods beyond SCF, as its output writes them (Gaussian 16
 * User's Reference, and Foresman and Frisch, "Exploring Chemistry with Electronic Structure
 * Methods", 3rd ed., 2015): the route keyword that asks for it, its name, and the line holding it.
 * Fortran D exponents (-0.11531345437D+03) are read as E, in either case, and a number Fortran
 * writes with no digit before its point (-.95E-01) is read too. Checked in this order, so a CCSD(T)
 * job's MP2 step is not taken for its answer.
 */
// (the same number is written out in the literal regular expressions below, SCF Done, excited
// states and ORCA's lines: keep them in step)
const NUM = '-?(?:\\d+\\.\\d+|\\.\\d+)(?:[DdEe][+-]?\\d+)?';
const E = `(${NUM})`;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
const line = (key: string) => new RegExp(`${escapeRe(key)}\\s*${E}`);
// (a method with options: ccsd(t,full), CCSD(T,FC), ccsd=(t,maxcyc=100), ccsd=t, qcisd(t,full),
// mp4(sdq), mp4=sdq; the (T) is the option t among the others; with the open-shell forms UCCSD and
// ROCCSD; review F1-R03, F1b-R09)
const SHELL = '(?:r|u|ro)?';
const withT = (m: string) => new RegExp(`\\b${SHELL}${m}(?:-t\\b|\\s*=\\s*t\\b|\\s*=?\\s*\\([^)]*\\bt\\b)`, 'i');
const plain = (m: string) => new RegExp(`\\b${SHELL}${m}\\b`, 'i');
const mp4 = (opt: string) => new RegExp(`\\b${SHELL}mp4\\s*(?:=\\s*\\(?|\\()\\s*${opt}\\b`, 'i');
const POST_SCF: { route: RegExp; name: string; key: string; re: RegExp }[] = [
  { route: /\boniom\b/i, name: 'ONIOM extrapolated', key: 'ONIOM: extrapolated energy', re: new RegExp(`ONIOM: extrapolated energy\\s*=\\s*${E}`) },
  { route: withT('ccsd'), name: 'CCSD(T)', key: 'CCSD(T)=', re: line('CCSD(T)=') },
  { route: withT('qcisd'), name: 'QCISD(T)', key: 'QCISD(T)=', re: line('QCISD(T)=') },
  { route: plain('ccsd'), name: 'CCSD', key: 'E(CORR)=', re: new RegExp(`E\\(CORR\\)=\\s*${E}`, 'i') },
  { route: plain('qcisd'), name: 'QCISD', key: 'E(CORR)=', re: new RegExp(`E\\(CORR\\)=\\s*${E}`, 'i') },
  { route: mp4('sdq'), name: 'MP4(SDQ)', key: 'UMP4(SDQ)=', re: line('UMP4(SDQ)=') },
  { route: mp4('dq'), name: 'MP4(DQ)', key: 'UMP4(DQ)=', re: line('UMP4(DQ)=') },
  { route: new RegExp(`\\b${SHELL}mp4`, 'i'), name: 'MP4', key: 'UMP4(SDTQ)=', re: line('UMP4(SDTQ)=') },
  { route: plain('mp3'), name: 'MP3', key: 'EUMP3=', re: line('EUMP3=') },
  { route: /\b[ru]?o?mp2\b/i, name: 'MP2', key: 'EUMP2 =', re: line('EUMP2 =') },
  // a double hybrid's SCF energy leaves out its MP2-like part: "E2(B2PLYP) = … E(B2PLYP) = …"
  // (also with R, U or RO in front: RB2PLYP, UB2PLYP, ROB2PLYP)
  { route: /\b(?:r|u|ro)?(b2plyp|mpw2plyp|b2gpplyp|dsdpbep86|pbe0dh|pbeqidh)/i, name: 'double hybrid', key: 'E2(', re: new RegExp(`E2\\([^)\\n]*\\)\\s*=\\s*${NUM}\\s+E\\([^)\\n]*\\)\\s*=\\s*${E}`) },
];
/**
 * Methods whose energy is not the SCF energy and which are not read here (CISD, Brueckner doubles,
 * EOM, SAC-CI, MP5, CCD, CEPA…), and lines a correlated method prints: with either and no method
 * read above, the result says the method's energy was not read, rather than passing the SCF
 * (HF reference) energy off as the answer.
 */
const OTHER_CORR = /\b(cisd|cid|bd|eom-?\w*|sac-ci|mp5|ccd|lccd|cepa\w*|dlpno\w*|lpno\w*|cbs-\w+|g[1-4]\w*|w1\w*|casmp2|caspt2|mrci)\b/i;
// (a method's name in E2(…) is short: looking no further than 40 characters for its ")" keeps a line of
// thousands of "E2(" with none from taking time that grows with the square of its length. Not "ScalE2(SS,OS)=", the
// settings Gaussian 16 prints in every frequency job, DFT ones too)
const CORR_LINE = /E\(CORR\)=|\bE2\([^)\n]{0,40}\)[ \t]*=|EUMP2 =|EUMP3=|UMP4\(|CCSD\(T\)=|QCISD\(T\)=|ONIOM: extrapolated/i;
/** A double hybrid's energy record from its start: "E2(B2PLYP) = -0.33D+00 E(B2PLYP) = -0.23D+03" (the E2 name, the E name, the energy; its numbers as NUM). */
const E2_RECORD = /^E2\(([^)\n]{1,40})\)[ \t]*=[ \t]*-?(?:\d+\.\d+|\.\d+)(?:[DdEe][+-]?\d+)?[ \t]+E\(([^)\n]{1,40})\)[ \t]*=[ \t]*(-?(?:\d+\.\d+|\.\d+)(?:[DdEe][+-]?\d+)?)/;

/**
 * The last double hybrid energy record of a log, "E2(NAME) = … E(NAME) = …" at the start of a line
 * (after spaces), with E2 of `want` (upper case, no R, U or RO in front) when given: the method's
 * name in its E(…) and the energy as written, or null. The name in a title or the archive block,
 * "compare E2(B2PLYP) with MP2", is no record. Each "E2(" is looked at once, from the end, so the
 * time grows with the log's length, a line of thousands of them included.
 */
function lastE2Record(text: string, want?: string): { name: string; energy: string; at: number } | null {
  for (let i = text.lastIndexOf('E2('); i >= 0; i = i > 0 ? text.lastIndexOf('E2(', i - 1) : -1) {
    // (only spaces between it and the line's start: the spaces before one "E2(" are none of another's)
    let j = i - 1;
    while (j >= 0 && (text[j] === ' ' || text[j] === '\t')) j--;
    if (j >= 0 && text[j] !== '\n' && text[j] !== '\r') continue;
    const m = E2_RECORD.exec(text.slice(i, i + 200));
    if (m && (!want || m[1].toUpperCase().replace(/^(?:RO|R|U)(?=[A-Z])/, '') === want)) return { name: m[2], energy: m[3], at: i };
  }
  return null;
}
/**
 * Composite methods: "CBS-QB3 (0 K)=", "G4(0 K)=", and their own "Enthalpy=" and "Free Energy="
 * (the CBS-4M, CBS-Q, CBS-QB3 and CBS-APNO keywords: Gaussian 16 User's Reference, CBS Methods).
 */
const COMPOSITE = /^((?:ro)?cbs-qb3|cbs-q|cbs-4m|cbs-4o|cbs-lq|cbs-apno|g4mp2|g4|g3mp2b3|g3mp2|g3b3|g3|g2mp2|g2|g1|w1u|w1bd|w1ro)(?=$|[=(/])/i;
/**
 * Whether a log has the "E2(METHOD) =" line of a double hybrid named `method` (any R, U or RO in
 * front left off); the name alone, in a title or a comment, is not that line. Looks at each "E2(" in turn rather than copying the whole log to compare
 * without case: logs run to tens of megabytes.
 */
function hasE2Line(text: string, method: string): boolean {
  return lastE2Record(text, method.replace(/^(?:ro|r|u)(?=[a-z])/i, '').toUpperCase()) !== null;
}
// (a number too big for a double, -1.0E+309, would be read as -Infinity: no energy then)
const fortran = (m: RegExpExecArray | null): number | null => {
  const v = m ? Number(m[1].replace(/D/i, 'E')) : NaN;
  return Number.isFinite(v) ? v : null;
};

/**
 * An excited-state job (TD, TDA or CIS, as a route word): its energy is the total energy of the
 * state of interest (Root=, the first excited state by default), which Gaussian prints as
 * "Total Energy, E(TD-HF/TD-DFT) =" (or E(CIS…)) after the excited states, and which it optimizes
 * and takes for its frequencies (Gaussian 16 User's Reference, the TD and CIS keywords). The SCF
 * Done line of such a job is the ground state's. CIS(D) (CIS=(D), CIS(NStates=3,D)) adds a
 * perturbative correction that isn't read here: it is named, so its energy is said to be missing.
 * The name it goes by (TD-DFT, TD-HF, CIS, CIS(D)), or null for a ground-state job.
 */
function excitedState(route: string): string | null {
  const words = excitedWords(route);
  const cis = words.find((w) => /^[ru]?cis(?:$|[=(/])/i.test(w));
  if (cis) return /^[ru]?cis\s*(?:=\s*d(?:$|\/)|(?:=\s*)?\((?:[^)]*,)?\s*d\s*(?:,[^)]*)?\))/i.test(cis) ? 'CIS(D)' : 'CIS';
  if (!words.some((w) => /^tda?(?:$|[=(])/i.test(w))) return null;
  return words.some((w) => /^(?:r|u|ro)?hf(?:$|\/)/i.test(w)) ? 'TD-HF' : 'TD-DFT';
}

/**
 * An excited-state route's state of interest: Root=N in its TD, TDA or CIS keyword (td=(nstates=6,root=2),
 * td(root=2)), the first excited state when not given, and which states it asks for: Singlets (the
 * default), Triplets or 50-50 (Gaussian 16 User's Reference, the TD and CIS keywords). The root is
 * counted among those states, so Root=1 of the triplets is another state from Root=1 of the singlets
 * (outside review of #1078).
 */
function excitedRootOf(route: string): { root: number; spin: 'singlets' | 'triplets' | '50-50' } {
  const w = excitedWords(route).find((x) => /^(?:tda?|[ru]?cis)(?:$|[=(])/i.test(x));
  const m = w ? /root\s*=\s*(\d+)/i.exec(w) : null;
  // (an option may be shortened, as Gaussian reads options: Triplet, Trip)
  const spin = w && /(?:^|[=(,\s])50-50(?:$|[),\s])/i.test(w) ? '50-50' : w && /(?:^|[=(,\s])trip[a-z]*(?:$|[),\s])/i.test(w) ? 'triplets' : 'singlets';
  return { root: m ? +m[1] : 1, spin };
}

/** The same excited state of two jobs: the same root among the same kind of states. */
const sameRoot = (p: QmResult, e: QmResult) => p.excitedRoot === e.excitedRoot && p.excitedSpin === e.excitedSpin;
/** Two jobs on the same charge and spin state (where either doesn't say, taken as the same). */
const sameState = (p: QmResult, e: QmResult) => (p.charge === undefined || e.charge === undefined || p.charge === e.charge)
  && (p.multiplicity === undefined || e.multiplicity === undefined || p.multiplicity === e.multiplicity);
const stateText = (p: QmResult) => `charge ${p.charge ?? '?'}, multiplicity ${p.multiplicity ?? '?'}`;
/** A composite method's (0 K) energy, which holds its own zero-point energy. */
const isComposite = (p: QmResult) => /\(0 K\)$/.test(p.energyFrom ?? '');

/** An excited state as a note names it: 2, or 1 (triplets). */
const stateName = (p: QmResult) => `${p.excitedRoot}${p.excitedSpin && p.excitedSpin !== 'singlets' ? ` (${p.excitedSpin})` : ''}`;

/**
 * A route's words as excitedState looks at them: split at spaces and commas outside brackets
 * (b3lyp/6-31g(d),td), and at a TD keyword that a wrapped route glued to the word before it
 * (6-31g(d)td(nstates=3), solvent=thf)td=(nstates=6)).
 */
function excitedWords(route: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const ch of route) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if ((/\s/.test(ch) || ch === ',') && depth === 0) { if (cur) out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out.flatMap((w) => {
    const i = w.search(/\)tda?(?:$|[=(])/i);
    return i < 0 ? [w] : [w.slice(0, i + 1), w.slice(i + 1)];
  });
}

/** A level of theory as an excited state's: TD-B3LYP/…; a CIS job written cis hf/basis reads CIS/basis. */
function excitedTheory(theory: string, excited: string): string {
  if (!theory) return theory;
  if (excited.startsWith('TD-')) return `TD-${theory}`;
  return /^HF(?:\/|$)/.test(theory) ? theory.replace(/^HF/, 'CIS') : theory;
}
const EXCITED_KEY = 'Total Energy, E(';
const EXCITED_RE = /Total Energy, E\([^)]*\)\s*=\s*(-?(?:\d+\.\d+|\.\d+)(?:[DdEe][+-]?\d+)?)/;

/**
 * A route's words, split at spaces and optionally commas outside brackets.
 */
function routeWords(route: string, separateCommas = false): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const ch of route) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if ((/\s/.test(ch) || (separateCommas && ch === ',')) && depth === 0) { if (cur) out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** Find the composite method among the top-level route keywords. */
function compositeMethod(route: string): string | undefined {
  const words = routeWords(route, true);
  const withBasis = words.find((w) => w.includes('/') && !/^iop\b/i.test(w) && !/^[^(/]*=/.test(w));
  for (const word of withBasis ? [withBasis] : words) {
    const name = COMPOSITE.exec(word)?.[1].toUpperCase();
    if (name) return name === 'CBS-4M' ? 'CBS-4' : name;
  }
  return undefined;
}

/**
 * The method of a route: the word before the basis set's "/" (IOp(…/…) aside), or the whole route
 * when there is none, as for G4 or CBS-QB3 (review F1b-R15, F1c-R10).
 */
function routeMethod(route: string): string {
  const w = routeWords(route).find((x) => x.includes('/') && !/^iop\b/i.test(x));
  return w ? w.slice(0, w.indexOf('/')) : route;
}

/**
 * Words of a route that are no method: job types, settings and basis sets (Gaussian 16 keywords, gaussian.com/keywords,
 * their usual short forms too), with or without options, or a setting's bracket on its own.
 */
const NOT_METHOD = /^(?:p?opt|freq|sp|scf|scrf|guess|geom|pop|density|(?:no)?denfit|fmm|int|integral|iop|chk\w*|gen|genecp|pseudo|units|(?:no)?symm\w*|temp\w*|press\w*|scale|em|empiricaldispersion|test|output|punch|prop|nmr|polar|force|irc|ircmax|scan|stable|volume|counterpoise|field|charge|sparse|maxdisk|cphf|transformation|window|admp|bomd|td|tda|cis|zindo|gfinput|gfprint|gfoldprint|extra\w*|name|archive|restart|[56]d|7f|10f|sto-\w+|\d-\d[^(=]*|(?:\w+-)?cc-p\w+|(?:ma-)?def2\w*|lanl\w*|sdd\w*|d95\w*|cep-\w+)?(?=$|[=(])/i;

/**
 * The method's name as a message gives it, without its options: XDH-DBL of "xdh-dbl(maxcyc=100)/def2tzvp", and of a
 * route with no "/", "opt(tight) xdh-dbl chkbasis", the first word that is no other keyword. '' when none names it.
 */
function methodNamed(route: string): string {
  const w = routeWords(route).some((x) => x.includes('/') && !/^iop\b/i.test(x)) ? routeMethod(route) : routeWords(route, true).find((x) => !NOT_METHOD.test(x)) ?? '';
  // (brackets that are part of a name, ccsdt(q), sapt(dft), are kept: its excitations, or DFT)
  const named = /^([^=(]*)\((?=[^),])(s?d?t?q?|dft)[,)]/i.exec(w);
  return named ? `${named[1]}(${named[2]})` : w.replace(/=?\(.*$/, '');
}

/** HF and density functionals (the usual Gaussian keywords): an SCF method, whose energy is the SCF energy. */
const SCF_METHOD = /^(?:r|u|ro)?(?:hf|b3lyp|b3pw91|b3p86|blyp|bp86|pbe\w*|pw91\w*|m0\w*|m1\w*|mn1\w*|sogga\w*|wb97\w*|cam-b3lyp|lc-\w+|b97\w*|tpss\w*|revtpss|apfd|x3lyp|bmk|o3lyp|hse\w*|hcth\w*|svwn\w*|lsda|b1lyp|mpw\w*|scan|r2scan\w*|am1|pm[367]|dftb\w*|n12\w*)$/i;

/**
 * The jobs of a Gaussian log (--Link1-- jobs, each with its own route), at each route section;
 * the steps Gaussian runs itself inside one job (opt then freq, a composite's steps) have GenChk
 * in their route and stay with their job. A composite method's log is one job.
 */
function gaussianJobs(text: string): string[] {
  const starts: number[] = [];
  // each line that starts with "#" right under a line of dashes. Found from the "#" (rare in a log)
  // with indexOf and checked back, because a pattern that starts at the dashes or at each line walks
  // every line of a long optimization's geometry tables (43 MB: about 35 ms against a few)
  let routeEnd = -1;
  for (let hash = text.indexOf('#'); hash >= 0; hash = text.indexOf('#', hash + 1)) {
    const lineAt = text.lastIndexOf('\n', hash - 1) + 1;
    if (lineAt === 0 || !/^[ \t]*$/.test(text.slice(lineAt, hash))) continue;
    const prev = text.lastIndexOf('\n', lineAt - 2) + 1;
    if (!/^ ?-{5,}\r?$/.test(text.slice(prev, lineAt - 1))) continue;
    const end = text.indexOf('\n', hash);
    const route = text.slice(lineAt, end < 0 ? text.length : end);
    const at = lineAt;
    // a title that starts with "#" (it sits between dashes too): only the route's closing dashes and
    // Gaussian's link list ("1/18=20,19=15/1,3;") come between the route and it (review F1d-R07)
    if (routeEnd >= 0) {
      const close = /\n ?-{5,}[^\n]*/g;
      close.lastIndex = routeEnd;
      const c = close.exec(text);
      if (c && c.index < prev && text.slice(c.index + c[0].length, prev).split(/\r?\n/).every((l) => /^\s*$|^ ?-{5,}\s*$|^ ?\d+\/\S*;\s*$/.test(l))) continue;
    }
    routeEnd = at + route.length;
    if (/\bGenChk\b/i.test(route)) continue;
    starts.push(at);
  }
  if (starts.length < 2) return [text];
  let use = starts;
  if (compositeMethod(gaussianRoute(text).replace(ROUTE_HASH, ''))) {
    // a composite method's own steps stay one job however their routes read; a --Link1-- job after
    // it is a job of its own, so its geometry is never taken for the composite's. The log marks such
    // a job: the job before it ends ("Normal termination"), Gaussian announces the next ("Link1:
    // Proceeding to internal job step number 2."), and its route is the input's, not one Gaussian
    // wrote for a step of its own (those read "Geom=AllCheck Guess=TCheck"). One forward pass: each
    // search starts where the last one ended, so a long log is read once.
    use = [starts[0]];
    const nextMark = (from: number): number => {
      const end = text.indexOf('Normal termination of Gaussian', from);
      return end < 0 ? -1 : text.indexOf('Proceeding to internal job step', end);
    };
    let mark = nextMark(starts[0]);
    for (const at of starts.slice(1)) {
      if (mark < 0) break;
      if (mark > at) continue;
      const eol = text.indexOf('\n', at);
      // (a step's route uses up the mark before it: the next job needs one of its own)
      if (!/Guess=TCheck/i.test(text.slice(at, eol < 0 ? text.length : eol))) use.push(at);
      mark = nextMark(at);
    }
    if (use.length < 2) return [text];
  }
  return use.map((at, i) => text.slice(i ? at : 0, use[i + 1] ?? text.length));
}

/** A Gaussian log: each job read on its own (readGaussianJob), then made into one result (combineJobs). */
function readGaussian(text: string, name: string): QmResult {
  const jobs = gaussianJobs(text);
  if (jobs.length < 2) return readGaussianJob(text, name);
  // (the last job stopped early when it has no Normal termination of its own; only its end is
  // searched, as in gaussianFinished)
  const last = jobs[jobs.length - 1];
  return combineJobs(jobs.map((t, i) => readGaussianJob(t, name, i < jobs.length - 1 && endedWell(t))), !gaussianFinished(text), !last.slice(-4000).includes('Normal termination of Gaussian'));
}

/** Whether a job with another after it in its log ended normally: its text goes on to the next one's route ("Link1:  Proceeding to internal job step number 2"). */
function endedWell(job: string): boolean {
  const normal = job.lastIndexOf('Normal termination of Gaussian');
  return normal >= 0 && !job.includes('Error termination', normal);
}

/**
 * Whether a Gaussian log ran to its end: its last "Normal termination" is near the end and after
 * the last "Error termination" and the last internal job step's start ("Link1:  Proceeding to
 * internal job step number 2", as an opt freq job prints between its two steps) and the start of
 * any later job's route section: an earlier job's or step's Normal termination can sit in the last
 * 4000 characters when the job after it stopped early.
 */
function gaussianFinished(text: string): boolean {
  // (only the last 4000 characters are searched: a log can be tens of megabytes, and nothing before
  // its last Normal termination matters)
  const tail = text.slice(-4000);
  const normal = tail.lastIndexOf('Normal termination of Gaussian');
  if (normal < 0 || tail.includes('Error termination', normal) || tail.includes('Proceeding to internal job step', normal)) return false;
  // (nor a later job that started and stopped before its route was printed: each --Link1-- job's
  // output starts with "Entering Link 1" and its "Initial command:" lines)
  if (tail.includes('Entering Link 1', normal) || tail.includes('Initial command:', normal)) return false;
  // (nor a job whose route section starts after it: a --Link1-- job that stopped early with no
  // termination line, after an earlier job's Normal termination near the log's end. A route is a
  // line starting with "#" right under a line of dashes, as gaussianJobs finds them)
  return !/\n ?-{5,}\r?\n[ \t]*#/.test(tail.slice(normal));
}

/** A geometry's formula as a key (element counts, in symbol order), '' for no geometry. */
const formulaKey = (atoms: QmAtom[]): string => {
  const n = new Map<string, number>();
  for (const a of atoms) n.set(a.el, (n.get(a.el) ?? 0) + 1);
  return countsKey(n);
};

/** Deuterium and tritium as the hydrogen they are in a formula, D3N as H3N; any other symbol as it is. */
const plainHydrogen = (el: string): string => (el === 'D' || el === 'T' ? 'H' : el);

/** Element counts as a key, in symbol order (formulaKey's form). */
const countsKey = (n: Map<string, number>): string => [...n].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([el, c]) => `${el}${c}`).join(' ');
/** The molecule of a job as a key: its geometry's formula (ghost atoms aside), else what it says of it without one (`made`); '' when it says nothing. */
const moleculeKey = (p: QmResult): string => (p.atoms.length ? formulaKey(realAtoms(p.atoms)) : p.made ?? '');
/** A geometry without its ghost and dummy atoms, which are no part of the molecule. */
const realAtoms = (atoms: QmAtom[]): QmAtom[] => (atoms.some((a) => a.el === 'X') ? atoms.filter((a) => a.el !== 'X') : atoms);

/**
 * The atoms an input lists as a formula key: lines up to `ends`, each starting with a symbol in any case, perhaps with a label ("H1",
 * "C(Iso=13)", "C-CA-0.1"). Dummy and ghost atoms (X, Bq, DA, "H-Bq", "H1-Bq", "H(Iso=2)-Bq", ORCA's "H:") are none. '' when any line is something else, as
 * part of a list would be another molecule's formula.
 */
function listedKey(lines: Iterable<string>, ends: RegExp): string {
  const n = new Map<string, number>();
  for (const l of lines) {
    if (ends.test(l)) return countsKey(n);
    const m = /^\s*([A-Za-z]{1,2})(?![A-Za-z])(\d{0,6}(?:\s{0,8}:|(?:\([^()]{0,60}\))?-Bq(?![A-Za-z])))?/i.exec(l);
    if (!m) return '';
    const el = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
    if (m[2] || /^(?:X|Xx|Bq|Da)$/.test(el)) continue;
    const of = plainHydrogen(el);
    if (!SYMBOLS.includes(of)) return '';
    n.set(of, (n.get(of) ?? 0) + 1);
  }
  return '';
}

/** A formula as Gaussian writes it, "C2H6O" or "CH3(1+,2)", as a key (ghost atoms, Bq, aside); '' for a word that is none. */
function stoichiometryKey(text: string): string {
  const formula = text.split('(')[0], n = new Map<string, number>();
  let read = 0;
  for (const [whole, symbol, count] of formula.matchAll(/([A-Z][a-z]?)(\d*)/g)) {
    const el = plainHydrogen(symbol);
    read += whole.length;
    if (el === 'Bq') continue;
    if (!SYMBOLS.includes(el)) return '';
    n.set(el, (n.get(el) ?? 0) + Number(count || 1));
  }
  return read === formula.length ? countsKey(n) : '';
}

/**
 * What a Gaussian job that printed no orientation says of its molecule: its "Stoichiometry" line, "C2H6O" or "CH3(1+,2)" with the
 * charge and the multiplicity in brackets, else the atoms of its input under "Charge = 0 Multiplicity = 1", else the number of atoms,
 * "NAtoms= 4".
 */
function gaussianMade(text: string): Pick<QmResult, 'made' | 'atomCount'> {
  // (the program's own record has the framework group on the line below it, which a title that begins with the word hasn't)
  let formula = '';
  for (const m of text.matchAll(/^[ \t]*Stoichiometry[ \t]+(\S+)[ \t]*\r?(?:\n[ \t]*(Framework group))?/gm)) {
    const key = stoichiometryKey(m[1]);
    if (key) formula = key;
    if (key && m[2]) break;
  }
  if (formula) return { made: formula };
  const said = text.search(/Charge\s*=\s*-?\d+\s+Multiplicity\s*=\s*\d/), from = said < 0 ? -1 : text.indexOf('\n', said);
  const made = from < 0 ? '' : listedKey(text.slice(from + 1, from + 200000).split('\n'), /^\s*(?:$|Variables:|Constants:)/);
  if (made) return { made };
  const count = /NAtoms=\s*(\d+)/.exec(text)?.[1];
  return count ? { atomCount: Number(count) } : {};
}

/** What an ORCA job that printed no coordinates says of its molecule: the atoms of its input's "* xyz 0 1 … *", else "Number of atoms ... 4". */
function orcaMade(input: string[], text: string): Pick<QmResult, 'made' | 'atomCount'> {
  const from = input.findIndex((l) => /^\s*\*\s*(?:xyz|int|internal|gzmt)\s+-?\d+\s+\d+/i.test(l));
  const made = from < 0 ? '' : listedKey(input.slice(from + 1).filter((l) => orcaComments(l).trim()), /^\s*\*/);
  if (made) return { made };
  const count = /Number of atoms\s+\.\.\.\s+(\d+)/.exec(text)?.[1];
  return count ? { atomCount: Number(count) } : {};
}

/** How far (Å) past the two covalent radii a bond may be, as for a CIF's bonds (crystal.ts). */
const BOND_SLACK = 0.45;
/** How near (Å) the bond cutoff a pair is when it may be bonded or not: a partial bond (an SN2
 *  transition state's C···Cl) a little either side of it in two jobs is no difference. */
const EITHER = 0.15;

/**
 * The pairs of atoms of a geometry near enough to be bonded: [i, j, how far past the bond cutoff
 * (Å, negative inside it)], for those within EITHER past it. The cutoff is the two covalent radii
 * ("Covalent radii revisited", Dalton Trans. 2008, 2832-2838, doi:10.1039/b801115j) plus BOND_SLACK.
 * Atoms are binned in cells as wide as the longest pair, so a big molecule's pairs aren't all compared.
 */
function closePairs(atoms: QmAtom[]): [number, number, number][] {
  const r = (el: string) => (Object.hasOwn(COVALENT, el) ? COVALENT[el] : 1.5);
  let cell = 0;
  for (const a of atoms) cell = Math.max(cell, 2 * r(a.el) + BOND_SLACK + EITHER);
  const bins = new Map<string, number[]>();
  const at = (x: number) => Math.floor(x / cell);
  atoms.forEach((a, i) => {
    const k = `${at(a.x)},${at(a.y)},${at(a.z)}`;
    const b = bins.get(k);
    if (b) b.push(i); else bins.set(k, [i]);
  });
  const out: [number, number, number][] = [];
  atoms.forEach((a, i) => {
    const [cx, cy, cz] = [at(a.x), at(a.y), at(a.z)];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const j of bins.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) {
        if (j <= i) continue;
        const b = atoms[j];
        const past = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) - (r(a.el) + r(b.el) + BOND_SLACK);
        if (past <= EITHER && past > 0.1 - (r(a.el) + r(b.el) + BOND_SLACK)) out.push([i, j, past]);
      }
    }
  });
  return out;
}

/**
 * Whether two geometries of one formula are the same molecule: the same bonds, compared as graphs
 * (atom order aside) by three rounds of Weisfeiler-Lehman refinement, so isomers whose atoms have
 * the same kinds of neighbors (o-, m- and p-xylene; 2- and 3-methylpentane) still differ. A pair
 * within EITHER of the cutoff may be bonded or not, so they are the same when the bonds agree with
 * the cutoff taken at its least, its value or its most: only a clear difference in bonding counts.
 */
function sameBonding(a: QmAtom[], pa: [number, number, number][], b: QmAtom[], pb: [number, number, number][]): boolean {
  if (a.length !== b.length) return false;
  for (const cut of [-EITHER, 0, EITHER]) {
    // (one dictionary for both, so a label means the same in each)
    const ids = new Map<string, number>();
    const id = (t: string) => { let k = ids.get(t); if (k === undefined) ids.set(t, k = ids.size); return k; };
    const graph = (atoms: QmAtom[], pairs: [number, number, number][]) => {
      const nb: number[][] = atoms.map(() => []);
      for (const [i, j, past] of pairs) if (past <= cut) { nb[i].push(j); nb[j].push(i); }
      return { nb, lab: atoms.map((x) => id(x.el)) };
    };
    const ga = graph(a, pa), gb = graph(b, pb);
    let differ = false;
    for (let round = 0; round < 3 && !differ; round++) {
      for (const g of [ga, gb]) g.lab = g.nb.map((n, i) => id(`${g.lab[i]}(${n.map((j) => g.lab[j]).sort((x, y) => x - y).join(',')})`));
      const key = (g: { lab: number[] }) => [...g.lab].sort((x, y) => x - y).join(' ');
      differ = key(ga) !== key(gb);
    }
    if (!differ) return true;
  }
  return false;
}

/** How much a distance between the same two atoms may differ in two prints of one geometry, Å: over the rounding of coordinates
 *  copied with two or three decimals. Above OTHER_GEOMETRY it is another geometry; between the two, one close to it. */
const SAME_GEOMETRY = 0.02, OTHER_GEOMETRY = 0.1;
/** The most atoms compared when two jobs list them in another order (the work grows with the cube of their number). */
const MAX_REORDERED = 1000;
/** The most a distance between two atoms differs between two jobs, Å (turning or moving the whole molecule changes none). With the
 *  atoms listed in another order, also when only like atoms are swapped, the least it can be however they are matched
 *  (reorderedChange). 0 when a job printed no atoms, as
 *  nothing can be said, and null when the order differs in a molecule too large to match. `bound.least` is set when the number is only
 *  the least the change can be. */
function geometryChange(a: QmAtom[], b: QmAtom[], bound?: { least: boolean }): number | null {
  // (ghost atoms, which one of the jobs may have, are no part of the molecule: only its own atoms are compared)
  a = realAtoms(a); b = realAtoms(b);
  if (!a.length || !b.length) return 0;
  if (a.length !== b.length) return null;
  if (a.some((x, i) => x.el !== b[i].el)) {
    if (bound) bound.least = true;
    return a.length > MAX_REORDERED ? null : reorderedChange(a, b);
  }
  let most = 0;
  for (let i = 0; i < a.length; i++) for (let j = 0; j < i; j++) most = Math.max(most, Math.abs(far(a, i, j) - far(b, i, j)));
  // (two hydrogens swapped, at one geometry otherwise or one close to it)
  if (most > SAME_GEOMETRY && a.length <= MAX_REORDERED) {
    const swapped = reorderedChange(a, b);
    if (swapped <= SAME_GEOMETRY) return 0;
    if (swapped <= OTHER_GEOMETRY && swapped < most) { if (bound) bound.least = true; return swapped; }
  }
  return most;
}

const far = (atoms: QmAtom[], i: number, j: number): number => Math.hypot(atoms[i].x - atoms[j].x, atoms[i].y - atoms[j].y, atoms[i].z - atoms[j].z);

/**
 * The change between two geometries whose atoms are in another order, Å: each atom's distances to the atoms of each element, sorted,
 * against those of the atom of its element most like it, and the largest difference left. Whichever atom is really the same one, its
 * sorted distances differ by no more than the distances themselves do, so this never says more than the true change.
 */
function reorderedChange(a: QmAtom[], b: QmAtom[]): number {
  const around = (atoms: QmAtom[]) => {
    // (each element's places together, sorted in place: lists made anew for each atom took seconds for 1,000)
    const of = new Map<string, number[]>();
    atoms.forEach((x, i) => { const l = of.get(x.el); if (l) l.push(i); else of.set(x.el, [i]); });
    const els = [...of.keys()].sort().map((el) => of.get(el)!);
    return atoms.map((_, i) => {
      const out = new Float64Array(atoms.length);
      let n = 0;
      for (const l of els) {
        const start = n;
        for (const j of l) out[n++] = far(atoms, i, j);
        out.subarray(start, n).sort();
      }
      return out;
    });
  };
  const one = around(a), other = around(b);
  // (both ways: each atom of an equilateral triangle is like one of an isosceles one, but not each of that like one of it)
  return Math.max(leastChange(a, b, one, other), leastChange(b, a, other, one));
}

/** The largest difference left when each atom of `a` goes with the atom of `b` most like it, by their sorted distances (reorderedChange). */
function leastChange(a: QmAtom[], b: QmAtom[], from: Float64Array[], to: Float64Array[]): number {
  let most = 0;
  a.forEach((x, i) => {
    let least = Infinity;
    for (let j = 0; j < b.length && least > most; j++) {
      if (b[j].el !== x.el) continue;
      let d = 0;
      for (let k = 0; k < from[i].length && d < least; k++) d = Math.max(d, Math.abs(from[i][k] - to[j][k]));
      least = Math.min(least, d);
    }
    if (Number.isFinite(least)) most = Math.max(most, least);
  });
  return most;
}

/**
 * The jobs of one output (Gaussian --Link1--, ORCA $new_job) made into one result. With several
 * jobs (an optimization and frequencies, then a single point at a higher level), the energy is the
 * last job's that has one, the enthalpy, free energy and imaginary frequencies the last frequency
 * job's. An excited-state energy uses only its own job's thermal values and frequencies.
 * When the numbers come from two levels, the level reads "energy level//frequency level"
 * and a note names the source jobs. Jobs on another molecule are left out and named in the note, those
 * that printed no coordinates too, by what else they say of theirs (moleculeKey).
 */
function combineJobs(all: QmResult[], unfinished: boolean, lastStopped = unfinished): QmResult {
  // (the last job's that gives an energy: one that stopped before it says nothing worth having)
  const latest = [...all].reverse(), sized = (key: string): number => key.split(' ').reduce((n, x) => n + Number(x.replace(/^\D+/, '')), 0);
  const ref = latest.filter((p) => p.scf !== null).map(moleculeKey).find(Boolean) ?? latest.map(moleculeKey).find(Boolean) ?? '';
  const refSize = ref ? sized(ref) : (latest.find((p) => p.scf !== null && p.atomCount !== undefined) ?? latest.find((p) => p.atomCount !== undefined))?.atomCount;
  /** Whether a job with no coordinates is on the molecule, as far as it says. */
  const maybe = (p: QmResult): boolean => (p.made ? p.made === ref : p.atomCount === undefined || refSize === undefined || p.atomCount === refSize);
  // The molecule: the last job's formula, and among the jobs of that formula, the bonds most of them
  // have (on a tie, the latest's): an isomer with the same formula is another molecule. The last job
  // of a log that stopped early may hold a broken geometry, so it doesn't choose the bonds, and is
  // kept when its formula is the molecule's, as before bonds were compared.
  const loose = lastStopped && all.length > 1 && all[all.length - 1].atoms.length ? all.length - 1 : -1;
  const ofFormula = all.map((p, i) => ({ p, i })).filter(({ p }) => p.atoms.length && moleculeKey(p) === ref);
  const voters = ofFormula.length > 1 ? ofFormula.filter(({ i }) => i !== loose) : ofFormula;
  const groups: { atoms: QmAtom[]; pairs: [number, number, number][]; members: number[] }[] = [];
  for (const { p, i } of voters) {
    const atoms = realAtoms(p.atoms), pairs = closePairs(atoms);
    const g = groups.find((x) => sameBonding(x.atoms, x.pairs, atoms, pairs));
    if (g) g.members.push(i); else groups.push({ atoms, pairs, members: [i] });
  }
  const best = groups.reduce<(typeof groups)[number] | undefined>((x, g) => (!x || g.members.length > x.members.length || (g.members.length === x.members.length && g.members.at(-1)! > x.members.at(-1)!) ? g : x), undefined);
  const chosen = new Set([...(best?.members ?? []), ...ofFormula.filter(({ i }) => i === loose).map(({ i }) => i)]);
  const kept = all.map((p, i) => ({ p, i })).filter(({ p, i }) => (p.atoms.length ? chosen.has(i) : maybe(p)));
  const keptAt = new Set(kept.map((k) => k.i)), other = all.flatMap((_, i) => (keptAt.has(i) ? [] : [i + 1]));
  const parts = kept.map((k) => k.p);
  const no = (k: number) => kept[k].i + 1;
  // the energy: the last job's at a correlated level (MP2, CCSD(T), a composite…) if there is one,
  // else the last job's; never a higher level's dropped without a word (review F1d-R05). An
  // excited state's energy (TD-DFT, CIS) ranks with these in a Gaussian log. An ORCA job isn't marked
  // with its correlated method (its FINAL SINGLE POINT ENERGY is at it already), so there the last job's is
  // taken: a TD-DFT job never goes before a coupled-cluster one after it.
  const rank = (p: QmResult) => (p.scf === null ? -1 : p.energyFrom && p.program !== 'ORCA' ? 1 : 0);
  const top = maxOf(parts.map(rank));
  const eAt = parts.map((p) => rank(p) === top && top >= 0).lastIndexOf(true);
  const eIdx = eAt >= 0 ? eAt : parts.length - 1;
  const e = parts[eIdx];
  // the thermal values: the last frequency job's on the same kind of state as the energy (a ground
  // state's enthalpy and free energy never go with an excited state's energy, nor the other way)
  const thermal = (p: QmResult) => p.free !== null || p.enthalpy !== null;
  // (and on the same excited state: Root=1's free energy never goes with Root=2's energy)
  // (and on the same charge and spin state: a neutral molecule's never go with its radical cation's
  // energy; and, when the energy is not a composite job's own, the last one that isn't a composite
  // job, whose own (0 K) based values give no thermal correction, if there is one)
  // (and at the energy's geometry: not frequencies run before a job that moves the atoms, up to the energy's own,
  // nor at coordinates that differ from the energy's, in a job before it or after it)
  const nextMove: number[] = [];
  for (let k = parts.length - 1, next = -1; k >= 0; k--) { nextMove[k] = next; if (k <= eIdx && parts[k].movesGeometry) next = k; }
  const moveBetween = (i: number): number => nextMove[i];
  const onState = parts.map((p) => thermal(p) && isExcitedEnergy(p) === isExcitedEnergy(e) && sameRoot(p, e) && sameState(p, e));
  const change = parts.map((p) => geometryChange(p.atoms, e.atoms));
  const fits = onState.map((f, i) => f && moveBetween(i) < 0 && (change[i] ?? Infinity) <= OTHER_GEOMETRY);
  const lastFit = fits.lastIndexOf(true);
  const plainFit = fits.map((f, i) => f && !isComposite(parts[i])).lastIndexOf(true);
  const tAt = lastFit >= 0 && lastFit !== eAt && isComposite(parts[lastFit]) && plainFit >= 0 ? plainFit : lastFit;
  // (frequencies at another geometry only: left out, and said so)
  const movedLeft = tAt < 0 ? onState.lastIndexOf(true) : -1;
  // (frequencies on another charge or spin state only: left out, and said so)
  const stateLeft = tAt < 0 ? parts.map((p, i) => i !== eAt && thermal(p) && isExcitedEnergy(p) === isExcitedEnergy(e) && sameRoot(p, e) && !sameState(p, e)).lastIndexOf(true) : -1;
  // (an excited-state energy with only a ground state's frequencies: those are left out, and said so)
  const groundLeft = isExcitedEnergy(e) && tAt < 0 && stateLeft < 0 ? parts.map((p) => thermal(p) && !isExcitedEnergy(p)).lastIndexOf(true) : -1;
  // (one on another excited state: left out too, and said so)
  const rootLeft = isExcitedEnergy(e) && tAt < 0 && groundLeft < 0 ? parts.map((p) => thermal(p) && isExcitedEnergy(p) && !sameRoot(p, e)).lastIndexOf(true) : -1;
  const out: QmResult = { ...e, unfinished };
  // (the jobs whose numbers or atoms the result has)
  const used = new Set([eIdx]);
  // (a frequency job with no thermochemistry (a stopped or cut-off log) still tells whether the molecule is a
  // transition state: its imaginary count is kept when no job's thermal values are used, from the last such job on the
  // energy's state, unless a later job moves the atoms (an optimization after it) or its coordinates differ from the energy's: its count is
  // then of another geometry)
  if (tAt < 0 && e.imaginary === null) {
    const f = parts.map((p) => p.imaginary !== null && isExcitedEnergy(p) === isExcitedEnergy(e) && sameRoot(p, e) && sameState(p, e)).lastIndexOf(true);
    if (f >= 0 && !parts.slice(f + 1).some((p) => p.movesGeometry) && (change[f] ?? Infinity) <= OTHER_GEOMETRY) {
      out.imaginary = parts[f].imaginary;
      used.add(f);
      out.note = [out.note, `The imaginary frequency count (${parts[f].imaginary}) is from job ${no(f)} of the log, which has no thermochemistry (the log stopped before it).`].filter(Boolean).join(' ');
    }
  }
  if (!out.atoms.length) {
    const from = parts.map((p) => p.atoms.length > 0).lastIndexOf(true);
    if (from >= 0) { out.atoms = parts[from].atoms; used.add(from); }
  }
  if (tAt >= 0 && tAt !== eAt) {
    const t = parts[tAt];
    // The frequency job's enthalpy and free energy hold its own electronic energy (Gaussian's "Sum
    // of electronic and thermal …", ORCA's "Final Gibbs free energy"), so they are paired with the
    // energy taken by their thermal corrections: H = E_high + (H_low − E_low), G = E_high + (G_low −
    // E_low), the usual pairing of a single point with another level's frequencies (the thermal
    // corrections as J. W. Ochterski, "Thermochemistry in Gaussian", Gaussian, Inc., 2000, defines
    // them: G_corr = G − E, added to an electronic energy). A composite method's own (0 K) energy
    // already holds its zero-point energy, so its free energy gives no such correction: none is used.
    // The same holds the other way: a composite energy (it holds its own zero-point energy) with
    // another job's thermal corrections (which hold that job's) would count the zero-point energy
    // twice, so the composite job's own enthalpy and free energy are kept, if it has any.
    const corr = (x: number | null) => (x !== null && t.scf !== null && e.scf !== null ? e.scf + (x - t.scf) : null);
    const composite = isComposite(t), eComposite = !composite && isComposite(e);
    // (the frequency job's own electronic energy not found: its corrections can't be taken)
    const raw = !composite && !eComposite && (t.scf === null || e.scf === null);
    // (the energy job's own method's energy not found: its scf is the SCF reference energy only, so
    // no corrections are added to it; the diagram then uses electronic energies, as for that job alone)
    const noEnergy = !!e.missing;
    out.imaginary = t.imaginary;
    if (composite || noEnergy) {
      out.enthalpy = null; out.free = null;
    } else if (eComposite) {
      out.enthalpy = e.enthalpy; out.free = e.free;
    } else if (raw) {
      out.enthalpy = t.enthalpy; out.free = t.free;
    } else {
      out.enthalpy = corr(t.enthalpy); out.free = corr(t.free);
    }
    const what = e.energyFrom ?? 'electronic';
    // (uncorrected values are always said so, at the same level too; it is always the frequency job's
    // energy that is missing, as the energy job is one with an energy when any job has one, and a log
    // with none is not read)
    if (t.theory !== e.theory || composite || eComposite || raw || noEnergy) {
      if (t.theory !== e.theory || composite || eComposite) out.theory = e.theory && t.theory ? `${e.theory}//${t.theory}` : e.theory;
      const from = `The ${what} energy is from job ${no(eIdx)} of the log (${e.theory || 'its route'})`;
      out.note = noEnergy
        ? `Job ${no(eIdx)}'s ${e.missing} energy was not found, so job ${no(tAt)}'s thermal corrections (${t.theory || 'its route'}) are not added to its SCF energy: no enthalpy or free energy is given.`
        : composite
        ? `${from}; job ${no(tAt)}'s enthalpy and free energy are its own composite method's, so they are not used.`
        : eComposite
          ? `${from}; it already holds its zero-point energy, so job ${no(tAt)}'s thermal corrections (${t.theory || 'its route'}) are not added to it${e.free !== null || e.enthalpy !== null ? ': the enthalpy and free energy are its own' : ''}.`
          : raw
            ? `${from}; the enthalpy and free energy are job ${no(tAt)}'s own (${t.theory || 'its route'}), not corrected to this energy: job ${no(tAt)}'s electronic energy was not found, so its thermal corrections could not be taken.`
            : `${from}; the enthalpy and free energy add job ${no(tAt)}'s thermal corrections (${t.theory || 'its route'}) to it.`;
    }
  }
  // (another job's correlated energy, at another level, that isn't the one taken)
  const level = (p: QmResult) => `${p.energyFrom ?? ''} ${p.theory}`;
  const unused = parts.flatMap((p, i) => (i !== eAt && p.scf !== null && p.energyFrom && level(p) !== level(e) ? [`The log also has ${article(p.energyFrom)} ${p.energyFrom} energy (${p.theory || 'its route'}) in job ${no(i)}: not used; the energy is job ${no(eIdx)}'s.`] : []));
  const lastE = parts.map((p) => p.scf !== null).lastIndexOf(true);
  const later = top === 1 && lastE > eAt && !(tAt >= 0 && tAt !== eAt && parts[tAt].theory !== e.theory)
    ? [`The ${e.energyFrom} energy is from job ${no(eIdx)} of the log (${e.theory || 'its route'}), not from the last job (${parts[lastE].theory || 'its route'}).`] : [];
  const stateNote = stateLeft >= 0 ? [`The enthalpy and free energy of job ${no(stateLeft)} are on another charge or spin state (${stateText(parts[stateLeft])}) than the energy of job ${no(eIdx)} (${stateText(e)}), so they are not used.`] : [];
  const ground = groundLeft >= 0 ? [`The enthalpy and free energy of job ${no(groundLeft)} (${parts[groundLeft].theory || 'its route'}) are the ground state's, so they are not used with the ${e.energyFrom} energy of job ${no(eIdx)}: the free energy needs a frequency job on the excited state.`] : [];
  const rootNote = rootLeft >= 0 ? [`The enthalpy and free energy of job ${no(rootLeft)} are on excited state ${stateName(parts[rootLeft])}, so they are not used with the energy of excited state ${stateName(e)} in job ${no(eIdx)}: the free energy needs a frequency job on that state.`] : [];
  const movedNote = movedLeft >= 0 ? [`The enthalpy and free energy of job ${no(movedLeft)} are at another geometry than the energy of job ${no(eIdx)} (${moveBetween(movedLeft) >= 0 ? `job ${no(moveBetween(movedLeft))} moved the atoms` : change[movedLeft] === null ? 'or may be: they list the atoms in another order, and are too large to compare' : 'their coordinates differ'}), so they are not used with it: the free energy needs a frequency job at the energy's geometry.`] : [];
  const near = tAt >= 0 ? change[tAt] ?? 0 : 0;
  // (with the atoms in another order the change is the least it can be, so the note says so)
  const nearBound = { least: false };
  if (near > SAME_GEOMETRY) geometryChange(parts[tAt].atoms, e.atoms, nearBound);
  const nearLeast = nearBound.least;
  const nearNote = out.free === null && out.enthalpy === null ? []
    : near > SAME_GEOMETRY ? [`The coordinates of job ${no(tAt)} (frequencies) and job ${no(eIdx)} (energy) differ by ${nearLeast ? 'at least' : 'up to'} ${near.toFixed(2)} Å, so the enthalpy and free energy are approximate.`] : [];
  // (nothing said of its molecule by a job whose numbers go with those of a job that does say)
  if (tAt >= 0 && (out.free !== null || out.enthalpy !== null || out.imaginary !== null)) used.add(tAt);
  const silent = [...used].filter((k) => !moleculeKey(parts[k])).sort((x, y) => x - y);
  const silentNote = silent.length < used.size ? silent.map((k) => `Job ${no(k)} of the log gives neither coordinates nor a formula: check that it is on the same molecule.`) : [];
  const others = other.length ? [`${other.length > 1 ? 'Jobs' : 'Job'} ${other.join(', ')} of the log ${other.length > 1 ? 'are' : 'is'} on another molecule: not used.`] : [];
  const notes = [out.note, ...later, ...unused, ...movedNote, ...nearNote, ...silentNote, ...stateNote, ...ground, ...rootNote, ...others, ...parts.filter((p) => p !== e).map((p) => p.note)].filter(Boolean);
  if (notes.length) out.note = [...new Set(notes)].join(' ');
  return out;
}

/**
 * The QCISD(T) line if the text has one, else the CCSD(T) line if it has one (at the start of a line
 * or after anything but a capital letter, so "CCSD(T)=" is not taken from inside "QCISD(T)="). One
 * indexOf pass for the "SD(T)=" both end in: a regular expression that starts with an alternation
 * searches a 43 MB log character by character, and twice.
 */
function tLine(text: string): (typeof POST_SCF)[number] | undefined {
  let cc = false;
  for (let i = text.indexOf('SD(T)='); i >= 0; i = text.indexOf('SD(T)=', i + 1)) {
    if (text.startsWith('QCI', i - 3) && (i === 3 || !/[A-Z]/.test(text[i - 4]))) return POST_SCF[2];
    if (text.startsWith('CC', i - 2) && (i === 2 || !/[A-Z]/.test(text[i - 3]))) cc = true;
  }
  return cc ? POST_SCF[1] : undefined;
}

/** "a" or "an" before a method's name read letter by letter (an MP2, an ONIOM, a CCSD(T), a G4). */
const article = (name: string) => (/^[AEFHILMNORSX]/.test(name) ? 'an' : 'a');

/** One Gaussian job (a whole log, or one --Link1-- job of it); `ended`: known to have ended normally. */
function readGaussianJob(text: string, name: string, ended = false): QmResult {
  // (with the exponent a semiempirical job prints its small energies with: "E(RPM6) = -0.95E-01")
  let scf = fortran(lastAt(text, 'SCF Done:', /SCF Done:\s+E\([^)]*\)\s*=\s*(-?(?:\d+\.\d+|\.\d+)(?:[DdEe][+-]?\d+)?)/));
  let free = fortran(lastAt(text, 'Sum of electronic and thermal Free Energies=', line('Sum of electronic and thermal Free Energies=')));
  let enthalpy = fortran(lastAt(text, 'Sum of electronic and thermal Enthalpies=', line('Sum of electronic and thermal Enthalpies=')));
  // Keep the boundary before a wrapped excited-state keyword. Other wraps can split a
  // method or basis name in the middle, so join those continuations without a space.
  const routeLine = gaussianRoute(text, '\n')
    .replace(/\n(?=[ \t]*(?:tda?|[ru]?cis)(?=$|[\s=(\/,]))/gi, ' ').replace(/\n/g, '');
  // (the route's wrapped lines joined with a space too: a line can end at a word's end, td, with
  // the next keyword on the next line, and the plain join would glue them, tdscrf=…)
  const spaced = gaussianRoute(text, ' ').replace(ROUTE_HASH, '');
  let energyFrom: string | undefined, missing: string | undefined, note: string | undefined;
  let excited: string | null = null;
  /** Where in the log the energy taken stands. */
  let energyAt = text.lastIndexOf('SCF Done:');
  let root: ReturnType<typeof excitedRootOf> = { root: 1, spin: 'singlets' };
  // only the route's method is looked at, so a word elsewhere in the route (a G1, a W1, a BD) sets nothing off
  const route = routeLine.replace(ROUTE_HASH, '');
  const whole = unwrappedRoute(text);
  const apart = methodApart(whole);
  const method = apart?.method ?? routeMethod(route);
  const comp = compositeMethod(route);
  if (comp) {
    // the composite's own energies; its frequency job's free energy is at the lower level
    // Accept the short CBS-4 and CBS-QB3 summary labels for their variants.
    const esc = /CBS-QB3$/.test(comp) ? '(?:RO)?CBS-QB3' : comp === 'CBS-4O' ? 'CBS-4O?' : escapeRe(comp);
    const at = (key: string, re: RegExp) => { const i = text.lastIndexOf(key); return i < 0 ? null : fortran(re.exec(text.slice(Math.max(0, i - 40), i + 200))); };
    const e0 = at('(0 K)=', new RegExp(`${esc}\\s*\\(0 K\\)=\\s*${E}`, 'i'));
    if (e0 !== null) {
      scf = e0; energyFrom = `${comp} (0 K)`; energyAt = -1;
      enthalpy = at(' Enthalpy=', new RegExp(`${esc}\\s+Enthalpy=\\s*${E}`, 'i'));
      free = at(' Free Energy=', new RegExp(`${esc}\\s+Free Energy=\\s*${E}`, 'i'));
    } else {
      missing = comp;
      enthalpy = free = null;
    }
  } else {
    // (the same reading as the caption's: joined lines hide the MP2 of "mp2" + "cc-pvtz")
    const p = POST_SCF.find((x) => x.route.test(apart?.method ?? routeLine));
    excited = p ? null : excitedState(route) ?? excitedState(spaced);
    if (excited) root = excitedRootOf(excitedState(route) ? route : spaced);
    if (p) {
      // (a double hybrid's: its last energy record, not the last "E2(" anywhere, as in a title echoed in the archive block)
      const e2 = p.name === 'double hybrid' ? lastE2Record(text) : null;
      const e = p.name === 'double hybrid' ? (e2 ? Number(e2.energy.replace(/D/i, 'E')) : null) : fortran(lastAt(text, p.key, p.re));
      if (e !== null) { scf = e; energyFrom = e2 ? e2.name : p.name; energyAt = e2 ? e2.at : text.lastIndexOf(p.key); }
      else missing = p.name;
    } else if (excited === 'CIS(D)') {
      missing = excited;
    } else if (excited) {
      // the excited state's total energy, not the ground state's SCF energy
      const e = fortran(lastAt(text, EXCITED_KEY, EXCITED_RE));
      if (e !== null) { scf = e; energyFrom = `${excited} excited-state`; energyAt = text.lastIndexOf(EXCITED_KEY); }
      else missing = `${excited} excited-state`;
    } else {
      // a method not read here: say so (never the SCF energy as if it were the method's)
      const other = OTHER_CORR.exec(method);
      // a method this reader doesn't know, but a log that names its answer: the CCSD(T) or QCISD(T)
      // line. Never for an HF or DFT job (its energy is the SCF energy): that line is another job's,
      // and is noted, not used (review F1c-R06).
      // (its name without options or a dispersion suffix: upbe2dhx(maxcyc=100), b3lyp-d3)
      const bare = method.replace(/\(.*$/, '').replace(/-d\w*$/i, '');
      const scfJob = SCF_METHOD.test(bare);
      const found = other ? undefined : tLine(text);
      const e = found ? fortran(lastAt(text, found.key, found.re)) : null;
      if (found && e !== null && !scfJob) { scf = e; energyFrom = found.name; energyAt = text.lastIndexOf(found.key); }
      else if (found && e !== null) note = `The log also has a ${found.name} energy that its route (${method}) doesn't ask for: not used.`;
      else if (other) missing = other[1].toUpperCase();
      // (named without its options, as below: XDH-DBL, not XDH-DBL(MAXCYC=100); its whole name
      // otherwise, as a hyphen in it need not be a dispersion suffix)
      else if (!scfJob && CORR_LINE.test(text)) missing = (methodNamed(route) || 'post-SCF').toUpperCase();
      // (a double hybrid this reader doesn't know, named like a DFT method, PBE… or mPW…: its own
      // E2(…) line says so)
      else if (scfJob && bare && hasE2Line(text, bare)) missing = bare.toUpperCase();
    }
  }
  // a method whose energy couldn't be read: no enthalpy or free energy either, since a frequency
  // job's are at a lower level than the method asked for (the diagram then uses SCF energies and
  // says so)
  if (missing) enthalpy = free = null;
  // the last frequency job: the negative frequencies it lists
  let imaginary: number | null = null;
  const freqAt = text.lastIndexOf('Harmonic frequencies');
  if (freqAt >= 0) imaginary = [...text.slice(freqAt).matchAll(/Frequencies --\s+(\S[^\n]*)/g)].flatMap((m) => m[1].trim().split(/\s+/).map(Number)).filter((f) => f < 0).length;
  // (a job that stopped early may have moved the atoms on after the energy taken: the geometry is the one that energy is of)
  // (one that moves the atoms and prints none before that energy says nothing of its geometry: a later one is another step's)
  const finished = ended || gaussianFinished(text), moves = routeWords(route, true).some((w) => /^(?:[fp]?opt|irc|ircmax|scan)(?:$|[=(])/i.test(w));
  const own = finished || energyAt < 0 ? [] : gaussianGeometry(text, energyAt);
  const atoms = own.length || (moves && !finished && energyAt >= 0) ? own : gaussianGeometry(text);
  // (the first such line: ONIOM prints one for each layer after the whole system's)
  const cm = /Charge\s*=\s*(-?\d+)\s+Multiplicity\s*=\s*(\d+)/.exec(text);
  // (nor of two words when their method's energy isn't the one taken)
  let theory = routeLine && !((comp || apart) && missing) ? gaussianTheory(routeLine, whole) : '';
  // the level names the excited state only when its energy is the one taken (a TD double hybrid's
  // or ONIOM's energy, or a log without the excited state's, is a ground state's)
  if (excited && energyFrom?.endsWith('excited-state')) theory = excitedTheory(theory, excited);
  return {
    program: 'Gaussian', name, scf, enthalpy, free, imaginary,
    theory, atoms, ...(atoms.length ? {} : gaussianMade(text)), unfinished: !finished,
    ...(moves ? { movesGeometry: true } : {}),
    ...(energyFrom ? { energyFrom } : {}), ...(missing ? { missing } : {}), ...(note ? { note } : {}),
    ...(cm ? { charge: Number(cm[1]), multiplicity: Number(cm[2]) } : {}),
    ...(excited && energyFrom?.endsWith('excited-state') ? { excitedRoot: root.root, excitedSpin: root.spin } : {}),
  };
}

/**
 * The first route section (# line and its continuations), as one line. Gaussian wraps a long route
 * at a column, mid-word as often as not, so its lines are joined with nothing between (sep), or
 * with a space for a reader that needs a keyword at a line's start kept apart from the one before.
 */
export function gaussianRoute(text: string, sep = ''): string {
  // found without splitting the whole file into lines (a long optimization's log runs to tens of MB)
  const at = /^[ \t]*#/m.exec(text)?.index;
  if (at === undefined) return '';
  const lines = text.slice(at, at + 8000).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*#/.test(lines[i])) continue;
    let r = lines[i].trim();
    for (let j = i + 1; j < lines.length && !/^\s*-{5,}/.test(lines[j]); j++) r += sep + lines[j].replace(/^\s/, '');
    return r;
  }
  return '';
}

const pretty: Record<string, string> = {
  b3lyp: 'B3LYP', m062x: 'M06-2X', m06: 'M06', m06l: 'M06-L', wb97xd: 'ωB97X-D', wb97x: 'ωB97X', 'wb97x-d3': 'ωB97X-D3', 'wb97x-v': 'ωB97X-V', 'wb97m-v': 'ωB97M-V',
  pbe0: 'PBE0', pbe1pbe: 'PBE0', pbe: 'PBE', bp86: 'BP86', tpss: 'TPSS', tpssh: 'TPSSh', b97d: 'B97-D', b97d3: 'B97-D3', mn15: 'MN15', camb3lyp: 'CAM-B3LYP', 'cam-b3lyp': 'CAM-B3LYP',
  hf: 'HF', mp2: 'MP2', ccsd: 'CCSD', 'ccsd(t)': 'CCSD(T)', 'dlpno-ccsd(t)': 'DLPNO-CCSD(T)', r2scan: 'r²SCAN', 'r2scan-3c': 'r²SCAN-3c', b3lyp3c: 'B3LYP-3c', 'pbeh-3c': 'PBEh-3c', b2plyp: 'B2PLYP', revpbe: 'revPBE',
  'b3lyp-d3': 'B3LYP-D3', 'b3lyp-d3bj': 'B3LYP-D3(BJ)', 'b3lyp-d4': 'B3LYP-D4', 'pbe0-d3bj': 'PBE0-D3(BJ)', 'b97-3c': 'B97-3c', 'hf-3c': 'HF-3c', 'gfn2-xtb': 'GFN2-xTB', xtb2: 'GFN2-xTB',
};

/** A functional or method as papers write it. */
function methodName(m: string): string {
  const k = m.toLowerCase().replace(/^[ru]o?(?=[a-z])/, (p) => (pretty[m.toLowerCase().slice(p.length)] ? '' : p));
  return pretty[k] ?? pretty[m.toLowerCase()] ?? m.toUpperCase();
}

/** A basis set as papers write it. */
function basisName(b: string): string {
  const l = b.toLowerCase();
  if (l === 'gen' || l === 'genecp') return 'mixed basis';
  if (/^def2/.test(l)) return 'def2-' + l.replace(/^def2-?/, '').toUpperCase().replace(/^MA-/, 'ma-');
  if (/^ma-def2/.test(l)) return 'ma-def2-' + l.replace(/^ma-def2-?/, '').toUpperCase();
  if (/^(aug-)?cc-p/.test(l)) return l.replace(/cc-p(c?w?c?v)(\w)z/, (_, v: string, z: string) => `cc-p${v.toUpperCase()}${z.toUpperCase()}Z`);
  if (/^\d-\d+/.test(l)) return l.replace(/g/, 'G');
  return b;
}

const solventName = (s: string): string => {
  const l = s.toLowerCase().replace(/["']/g, '');
  const known: Record<string, string> = { thf: 'THF', tetrahydrofuran: 'THF', water: 'water', h2o: 'water', dichloromethane: 'CH₂Cl₂', ch2cl2: 'CH₂Cl₂', dcm: 'CH₂Cl₂', toluene: 'toluene', 'a,a,a-trifluorotoluene': 'PhCF₃', trifluorotoluene: 'PhCF₃', benzotrifluoride: 'PhCF₃', benzene: 'benzene', acetonitrile: 'MeCN', mecn: 'MeCN', ch3cn: 'MeCN', methanol: 'MeOH', ch3oh: 'MeOH', ethanol: 'EtOH', dmso: 'DMSO', dimethylsulfoxide: 'DMSO', dmf: 'DMF', 'n,n-dimethylformamide': 'DMF', chloroform: 'CHCl₃', chcl3: 'CHCl₃', diethylether: 'Et₂O', hexane: 'hexane', 'n-hexane': 'hexane', '1,4-dioxane': 'dioxane', dioxane: 'dioxane', acetone: 'acetone' };
  return known[l] ?? l;
};

/**
 * The '#' that starts a Gaussian route, with its print level (#P, #N, #T) when one follows: only
 * a P, N or T on its own, so the first letter of '#B3LYP/6-31G(d)' or '#CBS-QB3' stays.
 */
const ROUTE_HASH = /^#(?:[pnt](?=\s|$))?\s*/i;

/**
 * A basis set's word up to a comma outside brackets (6-31g(d,p),td) or a keyword a wrapped route
 * glued to it (6-31g(d)td(nstates=3)).
 */
function routeBasis(b: string): string {
  let depth = 0;
  for (let i = 0; i < b.length; i++) {
    if (b[i] === '(') depth++;
    else if (b[i] === ')') { depth = Math.max(0, depth - 1); if (!depth && /^tda?(?:$|[=(,])/i.test(b.slice(i + 1))) return b.slice(0, i + 1); }
    else if (b[i] === ',' && !depth) return b.slice(0, i);
  }
  return b;
}

/** A method's bracketed options without the settings: CCSD(T,MaxCyc=100) → CCSD(T), MP2(Full) as it is. */
function methodOptions(m: string): string {
  return m.replace(/\(([^()]*)\)$/, (_, inner: string) => {
    const keep = inner.split(',').map((x) => x.trim()).filter((x) => x && !x.includes('='));
    return keep.length ? `(${keep.join(',')})` : '';
  });
}

/** A basis set as a route's own word, "6-31g(d,p)", "def2tzvpp". */
const BASIS_WORD = /^(?:\d-\d{2,3}\+{0,2}g|sto-\dg|(?:aug-|spaug-|d?ju[nl]-)?cc-p|(?:ma-)?def2|lanl2|sdd|d95|cep-|(?:gen(?:ecp)?|[sdtq]zvpp?|[st]z?v|midix|dgdzvp2?|dgtzvp|cbsb7|ugbs|mtsmall)$)/i;
/** A correlated method or double hybrid as a route's own word: its options may hold settings, ccsd(t,maxcyc=100). */
const POST_WORD = /^(?:r|u|ro)?(?:mp[2-5]|ccsd|qcisd|b2plyp|mpw2plyp|b2gpplyp|dsdpbep86)/i;
/**
 * The method, and the basis set where one is named, of a route that writes them as two words: "m062x def2tzvpp opt"
 * (Gaussian 16 User's Reference, Route Section: spaces, commas and slashes all part its keywords). The reference of a
 * correlated method, "rohf ccsd(t) cc-pvtz", is not the method. Null where there is none or more than one, where a
 * method not read here is named (OTHER_CORR), and for a route that has "method/basis".
 */
function methodApart(route: string): { method: string; basis: string } | null {
  const words = routeWords(route, true);
  if (words.some((x) => x.includes('/') && !/^iop\b/i.test(x) && !/^[^(/]*=/.test(x))) return null;
  const found = words.filter((x) => !NOT_METHOD.test(x) && (SCF_METHOD.test(x) || POST_WORD.test(x) || OTHER_CORR.test(x.split(/[=(]/)[0])));
  const post = found.filter((x) => !/^(?:r|u|ro)?hf$/i.test(x));
  const [method, ...more] = post.length ? post : found;
  if (!method || more.length || /^[^(]*=/.test(method) || OTHER_CORR.test(method)) return null;
  return { method, basis: words.find((x) => BASIS_WORD.test(x) && !x.includes('=')) ?? '' };
}

/**
 * A log's route with its wrapped lines put together as they were typed. Gaussian breaks a route after 70 characters, in
 * the middle of a word too, and a line that is shorter than the dashes under it lost the space it ended with.
 */
function unwrappedRoute(text: string): string {
  const at = /^[ \t]*#/m.exec(text)?.index;
  if (at === undefined) return '';
  const lines = text.slice(at, at + 8000).split(/\r?\n/);
  const end = lines.findIndex((l) => /^\s*-{5,}/.test(l)), wide = end < 0 ? 0 : lines[end].trim().length;
  let out = '';
  for (const l of lines.slice(0, end < 0 ? 1 : end)) {
    const own = l.replace(/^\s/, '');
    out += own + (own.length < wide ? ' ' : '');
  }
  return out.trim().replace(ROUTE_HASH, '').replace(/\s{0,9}=\s{0,9}/g, '=').replace(/\s{1,9}\(/g, '(');
}

/** "#p opt freq b3lyp/6-31g(d) empiricaldispersion=gd3bj scrf=(smd,solvent=thf)" → "B3LYP-D3(BJ)/6-31G(d), SMD(THF)". */
export function gaussianTheory(route: string, /** The same route with no word broken or joined at a line's end (unwrappedRoute). */ whole = route.replace(ROUTE_HASH, '')): string {
  const r = route.replace(ROUTE_HASH, '');
  const comp = compositeMethod(r);
  // method/basis: the first word with a '/' (words split at spaces outside brackets, so an
  // IOp(3/76=0500 3/77=0400) is one word, and skipped: an internal option, not a method and
  // basis). A method may carry options in brackets, ccsd(t,maxcyc=100)/cc-pvtz, whose settings
  // (with '=') are left out of the name; a keyword with '=' before any bracket is no method.
  const w = comp ? undefined : routeWords(r).find((x) => x.includes('/') && !/^iop\(/i.test(x) && !/^[^(/]*=/.test(x));
  const slash = w ? w.indexOf('/') : -1;
  const apart = comp || w ? null : methodApart(whole);
  let method = comp ?? (w ? methodName(methodOptions(w.slice(0, slash))) : apart ? methodName(methodOptions(apart.method)) : '');
  const basis = w ? basisName(routeBasis(w.slice(slash + 1).split('=')[0])) : apart?.basis ? basisName(apart.basis) : '';
  // (Gaussian takes the keyword shortened, em=gd3bj, and its option with or without '='. A route
  // wrapped over lines is joined with nothing between, so a keyword may follow the one before it
  // with no space: no word boundary is asked for, only that em isn't the end of a longer word)
  const disp = /(?:empiricaldispersion|(?:^|[^a-z])em)\s*(?:=\s*)?\(?\s*(gd3bj|gd3|gd2|pfd)/i.exec(r)?.[1].toLowerCase();
  if (disp && method) method += disp === 'gd3bj' ? '-D3(BJ)' : disp === 'gd3' ? '-D3' : disp === 'gd2' ? '-D2' : '';
  // the solvent options: scrf=(smd,solvent=thf), scrf(smd, solvent=thf) or scrf=smd
  // (no word boundary before scrf: a wrapped route can glue it to the keyword before, gd3bjscrf=…)
  const scrfOpts = /scrf\s*(?:=\s*)?(\([^)]*\)|[^\s(]+)/i.exec(r)?.[1];
  const scrf = scrfOpts !== undefined ? scrfOpts.replace(/^\(|\)$/g, '') : /scrf/i.test(r) ? '' : null;
  let solv = '';
  if (scrf !== null) {
    const model = /\bsmd\b/i.test(scrf) ? 'SMD' : /\bcpcm\b/i.test(scrf) ? 'CPCM' : 'PCM';
    // (a name with a comma of its own, n,n-DiMethylFormamide or 1,4-Dioxane)
    const s = /solvent\s*=\s*["']?((?:n,n|a,a,a|(?:(?:cis|trans|[ez])-)?\d(?:,\d){1,5})-[^,)\s]+|[a-z]{1,40}-s,s-[^,)\s]+|[^,)\s]+)/i.exec(scrf)?.[1];
    // scrf=check (checkpoint, chk) takes the solvent from the checkpoint file and scrf=read from the
    // input after the molecule, so neither is water unless it says so: the model alone (PCM when
    // none is named), so the job doesn't read as gas phase
    if (s === undefined && /\b(?:check|checkpoint|chk|read)\b/i.test(scrf)) solv = model;
    else solv = `${model}(${solventName(s ?? 'water')})`;
  }
  return [method && basis ? `${method}/${basis}` : method, solv].filter(Boolean).join(', ');
}

/** The last Standard orientation (or Input orientation) in Å; `before`: the last one that starts before this place in the text. */
function gaussianGeometry(text: string, before = text.length): QmAtom[] {
  const at = Math.max(text.lastIndexOf('Standard orientation:', before), text.lastIndexOf('Input orientation:', before));
  if (at < 0) return [];
  const lines = text.slice(at).split(/\r?\n/);
  const out: QmAtom[] = [];
  let dashes = 0;
  for (const l of lines.slice(1)) {
    if (/^\s*-{10,}/.test(l)) { if (++dashes === 3) break; continue; }
    if (dashes < 2) continue;
    const p = l.trim().split(/\s+/).map(Number);
    if (p.length >= 6 && p.every(Number.isFinite)) out.push({ el: ELEMENTS[p[1]] ?? 'X', x: p[3], y: p[4], z: p[5] });
  }
  return out;
}

// ---------------------------------------------------------------- ORCA

/** The words of an ORCA keyword line that name no method or basis set: the run types, SCF kinds, accuracy and output words of the ORCA 6.0
 *  manual, "General Structure of the Input File" (https://www.faccts.de/docs/orca/6.0/manual/contents/structure.html), and the kinds of
 *  nudged elastic band (https://orca-manual.mpi-muelheim.mpg.de/contents/structurereactivity/neb.html). */
const ORCA_JOB = /^(opt|optts|freq|numfreq|anfreq|tightscf|verytightscf|extremescf|loosescf|normalscf|tightopt|verytightopt|looseopt|rijcosx|ri|rijk|ri-jk|nori|defgrid\d|grid\d|finalgrid\d|nofinalgrid|def2\/j|def2\/jk|autoaux|slowconv|veryslowconv|kdiis|soscf|nososcf|nopop|miniprint|smallprint|normalprint|largeprint|printbasis|pal\d+|uks|rks|uhf|rhf|sp|engrad|irc|scants|xyzfile|keepdens|moread|noautostart|frozencore|nofrozencore|tightpno|normalpno|loosepno|zora|iora|x2c|dkh|dkh1|dkh2|[\w-]+\/c|rohf|roks|usesym|nousesym|usesymmetry|energy|numgrad|numnacme|numhess|cim|paf|mass2016|split-?ri-?j|nosplit-ri-j|ri-j-xc|rijonx|nocosx|direct|conv|noiter|patom|pmodel|hueckel|hcore|autostart|(?:no)?decontract(?:bas|auxj|auxjk|auxc)?|dlu-x2c|nofinalgridx|sloppyscf|strongscf|scfconv\d+|normalopt|(?:no)?(?:diis|trah|damp|lshift|smear|keepints|readints|cheapints|mulliken|loewdin|mayer|npa|nbo|reducedpop)|easyconv|normalconv|angs|bohrs|fracocc|nopropfile|nokeepdens|keeptransdensity|u?c?(?:float|double)|(?:no)?printmos|printgap|allpop|uno|aim|pdbfile|nmr|hirshfeld)$/i;
/** The ORCA run types that move the atoms: every kind of optimization (Opt, OptTS, OptH, L-Opt, COpt, CI-Opt, SurfCrossOpt …), nudged elastic
 *  band, GOAT conformer search, molecular dynamics and reaction path (ORCA 6.0 manual, as at ORCA_JOB, and its "Geometry Optimizations" chapter). */
const ORCA_MOVE = /^(?:(?:l-|ci-|mecp-|gdiis-|surfcross|loose|tight|verytight|[cz])?opt(?:ts|h)?|l-?bfgs|(?:(?:fast|flat|tight|loose|zoom)-)?neb(?:-(?:ts|ci|idpp|mmfts|irc)){0,2}|goat(?:-[a-z]+)?|md|irc|scants)$/i;

/** An auxiliary basis set (def2/J, def2/JK, cc-pVTZ/JK, jun-cc-pVTZ/C, SARC/J, cc-pVDZ-F12-CABS, cc-pVTZ-F12-MP2Fit, cc-pVDZ-F12-OptRI): never the
 *  orbital basis (ORCA 6.1 manual, "Basis Sets", https://www.faccts.de/docs/orca/6.1/manual/contents/essentialelements/basisset.html;
 *  the relativistic keywords ZORA, IORA, X2C, DKH1 and DKH2 are in https://www.faccts.de/docs/orca/6.1/manual/contents/essentialelements/relativistic.html). */
const ORCA_AUX_WORD = /(?:\/(?:j|jk|c|cabs)|-(?:cabs|optri|mp2fit))$/i;

/** A "#" comment of an ORCA input line: from a "#" to the next "#" or the end of the line ("TolE=1e-5; #Energy conv.# TolMaxP=1e-6";
 *  ORCA 6.1 manual, "Input Description", https://www.faccts.de/docs/orca/6.1/manual/contents/essentialelements/input.html). */
const orcaComments = (line: string): string => line.replace(/#[^#]*(?:#|$)/g, ' ');

/**
 * An ORCA keyword line's words: split at spaces, and at commas outside brackets ("!Opt,Freq"), so a basis set
 * "6-31G(d,p)" or a solvent "CPCM(1,4-dioxane)" stays one word. A bracket never spans a space (ORCA's keywords
 * have none inside brackets), so one left open ("CPCM(1,4-dioxane Opt,Freq") ends at the next space.
 */
function orcaWords(line: string): string[] {
  const out: string[] = [];
  let depth = 0, cur = '';
  for (const ch of line) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (/\s/.test(ch)) depth = 0;
    if (/\s/.test(ch) || (ch === ',' && depth === 0)) { if (cur) out.push(cur); cur = ''; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * An ORCA output: each $new_job job read on its own (ORCA prints a "JOB NUMBER n" banner before
 * each job after the first, and perhaps before the first too), then made into one result as for Gaussian (combineJobs). A later job
 * keeps the earlier job's settings it doesn't change (ORCA manual, "General Structure of the Input
 * File": the flags of the previous job are transferred), so a job whose keyword line names no
 * method (! TightSCF) is at the level of the job before it.
 */
function readOrca(text: string, name: string): QmResult {
  // (spaces only, not \s: an empty echoed line "| 5>" must not reach over its line break and take the
  // next line, "| 6> $new_job", as its text, which would hide that job's start)
  const input = [...text.matchAll(/^\|[ \t]*\d+>[ \t]*(.*)/gm)].map((m) => m[1]);
  const inputs: string[][] = [[]];
  for (const l of input) if (/^\s*\$new_job\b/i.test(l)) inputs.push([]); else inputs[inputs.length - 1].push(l);
  const banners = [...text.matchAll(/^[ \t$]*JOB NUMBER\s+(\d+)[ \t$]*\r?$/gm)].map((m) => ({ at: m.index, n: Number(m[1]) }));
  const unfinished = !/ORCA TERMINATED NORMALLY/.test(text.slice(-4000));
  const theories: string[] = [];
  // (a job that names only a new basis set, dispersion correction or solvent keeps the method before
  // it: its level is that method with the new part, not the previous job's whole level. One that
  // names a new method but no basis set, dispersion correction or solvent keeps the earlier job's,
  // as ORCA carries every flag over; but a composite (-3c) or semiempirical method brings its own
  // basis set and correction, and a method with a correction in its name or no DFT one (HF, MP2,
  // coupled cluster) takes no D3 or D4 from the job before)
  // (a method set in a block, "%method Functional BP86 end", isn't read, so neither it nor the jobs after it are named the method before:
  // their level is left blank until a job names its own)
  const levels: OrcaLevel[] = [];
  let unread = false;
  for (const job of inputs) {
    const own = orcaLevel(job), prev = levels[levels.length - 1];
    if (!unread && !levels.some((x) => x.method) && plainHartreeFock(job, own)) own.method = 'HF';
    const block = blockMethod(job);
    // (%method Method DFT after a functional, or a CASSCF job's own block after one, changes nothing)
    if (block === 'functional' || otherMethod(block, own.method)) unread = true;
    else if (own.method) unread = false;
    else if (block && !(block === 'dft' && prev && prev.method !== 'HF') && !prev?.method.toLowerCase().includes(block)) unread = true;
    if (unread) {
      levels.push({ method: '', disp: '', basis: own.basis || (prev?.basis ?? ''), solv: own.solv || (prev?.solv ?? '') });
      theories.push('');
      continue;
    }
    const whole = ownBasisMethod(own.method);
    const newMethod = (p: OrcaLevel): OrcaLevel => ({ ...own, basis: own.basis || (whole ? '' : p.basis), disp: own.disp || (whole || !takesDispersion(own.method) ? '' : p.disp), solv: own.solv || p.solv });
    const now = own.method ? (prev ? newMethod(prev) : own) : own.basis || own.disp || own.solv
      ? (prev ? { ...prev, basis: own.basis || prev.basis, disp: own.disp || prev.disp, solv: own.solv || prev.solv } : own) : null;
    if (now) levels.push(now);
    theories.push(now ? levelText(now) : theories[theories.length - 1] || '');
  }
  // one job (or jobs whose banners weren't found: the last job's level, as its energy is the last)
  // (each job's charge and multiplicity from its coordinates line, * xyz 0 1 or * xyzfile 1 2 …)
  // (one that says none, a $new_job on the coordinates before it, has those of the job before)
  const states: ReturnType<typeof orcaState>[] = [];
  for (const l of inputs) states.push({ ...states.at(-1), ...orcaState(l) });
  const moves = inputs.map(orcaMoves);
  const blocks = inputs.map(orcaExcitedBlock);
  // (with no banners the excited states printed may be an earlier job's, so only the last job's own block tells)
  // (an output that stopped before the banner of a second job is the first job's: only that one ran)
  if (inputs.length < 2 || !banners.length) {
    const ran = unfinished ? 0 : inputs.length - 1;
    return { ...orcaExcited(readOrcaJob(text, name, theories[ran], unfinished, moves[ran]), inputs.length < 2 || unfinished ? text : '', blocks[ran]), ...states[ran], ...(moves[ran] ? { movesGeometry: true } : {}), unfinished };
  }
  // Each job at the level its banner's number names. Whether job 1 has a banner of its own isn't
  // relied on: text before the first banner is job 1 when that banner is a later job's, and only
  // the header (the input echoed) when it is job 1's own.
  const jobs: { n: number; text: string }[] = [];
  if (banners[0].n > 1) jobs.push({ n: 1, text: text.slice(0, banners[0].at) });
  banners.forEach((b, i) => jobs.push({ n: b.n, text: text.slice(b.at, banners[i + 1]?.at ?? text.length) }));
  // (each input's formula worked out once, however many banners name it)
  const made: ReturnType<typeof orcaMade>[] = [];
  const madeOf = (k: number, own: string) => { const m = made[k] ??= orcaMade(inputs[k] ?? [], ''); return m.made ? m : orcaMade([], own); };
  // (each input's block, or the last one before it)
  const lastBlock: typeof blocks = [];
  for (const b of blocks) lastBlock.push(b ?? lastBlock.at(-1) ?? null);
  return combineJobs(jobs.map((j, at) => {
    const k = Math.max(0, Math.min(j.n - 1, theories.length - 1));
    // (a job without a block of its own that prints excited states has the block of a job before it)
    const from = lastBlock[k] ?? null;
    const one = readOrcaJob(j.text, name, theories[k], unfinished && at === jobs.length - 1, moves[k]);
    return { ...orcaExcited(one, j.text, blocks[k], from), ...(one.atoms.length ? {} : madeOf(k, j.text)), ...states[k], ...(moves[k] ? { movesGeometry: true } : {}) };
  }), unfinished);
}

/** A job's %tddft or %cis block: the state of interest, and whether it is full TD-DFT (TDA false) or spin-flip. */
interface OrcaExcitedBlock { root: number; spin: 'singlets' | 'triplets'; tda: boolean; flip: boolean }

/**
 * The %tddft (or %cis, the same block) of an ORCA job's input, null when it has none: IRoot, the root
 * of interest (1 when not given), IRootMult (singlet when not given), TDA (true when not given) and SF
 * (ORCA 6.1 manual, "Excited States via RPA, CIS, TD-DFT and SF-TDA", its Keyword List,
 * https://www.faccts.de/docs/orca/6.1/manual/contents/spectroscopyproperties/tddft.html).
 */
function orcaExcitedBlock(input: string[]): OrcaExcitedBlock | null {
  const text = input.map(orcaComments).join('\n');
  const at = /%(?:tddft|cis|rpa)\b/i.exec(text);
  if (!at) return null;
  const rest = text.slice(at.index + at[0].length), end = /\bend\b/i.exec(rest);
  const block = end ? rest.slice(0, end.index) : rest;
  const root = /\biroot[\s=]+(\d+)/i.exec(block);
  return { root: root ? Number(root[1]) : 1, spin: /\birootmult[\s=]+triplet/i.test(block) ? 'triplets' : 'singlets', tda: !/\btda[\s=]+false/i.test(block), flip: /\bsf[\s=]+true/i.test(block) };
}

/** The heading ORCA prints over the excited states: "TD-DFT/TDA EXCITED STATES (SINGLETS)", "SF-TDA EXCITED STATES". */
const ORCA_EXCITED = /^[ \t]*(?:TD-|SF-|CIS|RPA)[^\n]{0,40}EXCITED STATES/m;

/**
 * An ORCA job's result, named an excited state's when the job works out excited states (`own`, its
 * block, or the excited states it prints; `block`, the settings it runs with): its FINAL SINGLE POINT
 * ENERGY is the SCF energy plus the excitation energy of the root of interest, not the ground state's,
 * in a single point too (seen in the ORCA 5.0 and 6.0 outputs of cclib's test data,
 * https://github.com/cclib/cclib/blob/master/data/ORCA/basicORCA6.0/dvb_td.out: under "CIS/TD-DFT TOTAL
 * ENERGY" come E(SCF), "DE(CIS) = … Eh (Root  1)" and their sum E(tot), which is the FINAL SINGLE POINT ENERGY). Where the output has those lines they decide: an energy without the excitation
 * energy in it stays the ground state's. The level reads TD-B3LYP/… as for Gaussian.
 */
function orcaExcited(r: QmResult, text: string, own: OrcaExcitedBlock | null, block: OrcaExcitedBlock | null = own): QmResult {
  if (!own && !ORCA_EXCITED.test(text)) return r;
  const b = block ?? { root: 1, spin: 'singlets' as const, tda: true, flip: false };
  const hf = /^(?:HF|ZINDO|INDO|CNDO)/i.test(r.theory);
  const kind = b.flip ? (hf ? 'SF-CIS' : 'SF-TD-DFT') : hf ? (b.tda ? 'CIS' : 'TD-HF') : 'TD-DFT';
  const theory = b.flip ? r.theory && `SF-TD-${r.theory}` : excitedTheory(r.theory, kind);
  if (r.scf === null) return { ...r, theory };
  // (the lines before the energy taken: a stopped optimization may have printed those of its next step)
  const taken = text.lastIndexOf('FINAL SINGLE POINT ENERGY'), upTo = r.unfinished && taken >= 0 ? text.slice(0, taken) : text;
  const at = upTo.lastIndexOf('CIS/TD-DFT TOTAL ENERGY'), sum = at < 0 ? '' : text.slice(at, at + 600);
  const ground = fortran(/E\(SCF\)\s*=\s*(-?\d+\.\d+)/.exec(sum)), gap = /\bDE\([^)\n]*\)\s*=\s*(-?\d+\.\d+)\s*Eh(?:\s*\(Root\s+(\d+)\))?/.exec(sum);
  if (ground !== null && gap) {
    // (a dispersion correction is added to the energy after these lines)
    const over = r.scf - ground - (fortran(last(text, /^Dispersion correction\s+(-?\d+\.\d+)/m)) ?? 0);
    if (Math.abs(over) < Math.abs(over - Number(gap[1]))) return r;
  }
  // (FollowIRoot: the root changes when states cross in an optimization, and the last one printed is the energy's)
  const now = last(upTo, /The IROOT now is:[ .]*(\d+)/);
  const out: QmResult = { ...r, theory, energyFrom: `${kind} excited-state`, excitedRoot: now ? Number(now[1]) : Number(gap?.[2] ?? b.root), excitedSpin: b.spin };
  if (r.free === null && r.enthalpy === null) return out;
  // the thermochemistry says which electronic energy it is built on: with the ground state's, its enthalpy,
  // free energy and imaginary frequencies are the ground state's and don't go with this energy
  const on = fortran(last(text, /^[ \t]*Electronic energy\s+\.\.\.\s+(-?\d+\.\d+)/m));
  if (on !== null && Math.abs(on - r.scf) < 1e-3) return out;
  return { ...out, free: null, enthalpy: null, imaginary: null, note: `The enthalpy and free energy in the output are not shown to be the excited state's (${on === null ? 'it doesn\'t say which electronic energy they are built on' : `they are built on an electronic energy of ${on} Eh`}), so they are not used with the ${out.energyFrom} energy: the free energy needs frequencies on the excited state.` };
}

/** Whether an ORCA job's input asks to move the atoms: a simple-input word for an optimization, a transition-state search, a
 *  nudged elastic band or a reaction path (Opt, OptTS, NEB, IRC …; ORCA 6.1 manual, "Geometry Optimizations, Surface Scans, Transition
 *  States, MECPs, Conical Intersections", https://www.faccts.de/docs/orca/6.1/manual/), or a Scan in a %geom block. */
function orcaMoves(input: string[]): boolean {
  // (the keyword line without its "!" and any "#" comment, split at spaces and commas: "!Opt", "! SP # on the opt geometry")
  return input.some((l) => (/^\s*!/.test(l) && orcaWords(orcaComments(l.replace(/^\s*!/, ''))).some((w) => ORCA_MOVE.test(w))) || /^\s*(?:%geom\s(?:.*\s)?)?scan\b/i.test(l));
}

/** An ORCA job's charge and multiplicity, from its input's coordinates line (* xyz 0 1) or its %coords block, if it has one. */
function orcaState(input: string[]): Pick<QmResult, 'charge' | 'multiplicity'> {
  for (const l of input) {
    const m = /^\s*\*\s*(?:xyz|xyzfile|int|internal|gzmt|gzmtfile|pdbfile)\s+(-?\d+)\s+(\d+)/i.exec(l);
    if (m) return { charge: Number(m[1]), multiplicity: Number(m[2]) };
  }
  const from = input.findIndex((l) => /^\s*%coords\b/i.test(l));
  if (from >= 0) {
    // (they stand before its list of atoms)
    const rest = input.slice(from, from + 12).map(orcaComments), stop = rest.findIndex((l, i) => i > 0 && /^\s*(?:end|coords)\b/i.test(l));
    const block = rest.slice(0, stop < 0 ? undefined : stop).join('\n'), charge = /\bcharge[\s=]+(-?\d+)/i.exec(block), mult = /\bmult[\s=]+(\d+)/i.exec(block);
    return { ...(charge ? { charge: Number(charge[1]) } : {}), ...(mult ? { multiplicity: Number(mult[1]) } : {}) };
  }
  return {};
}

/** One ORCA job, at the level of theory given; `stopped`: it did not run to its end; `moves`: it moves the atoms. */
function readOrcaJob(text: string, name: string, theory: string, stopped = false, moves = false): QmResult {
  // (an exponent read too, as in the Gaussian lines)
  const final = last(text, /FINAL SINGLE POINT ENERGY\s+(-?(?:\d+\.\d+|\.\d+)(?:[DdEe][+-]?\d+)?)/), scf = fortran(final);
  const free = fortran(last(text, /Final Gibbs free energy\s+\.\.\.\s+(-?(?:\d+\.\d+|\.\d+)(?:[DdEe][+-]?\d+)?)/));
  const enthalpy = fortran(last(text, /Total Enthalpy\s+\.\.\.\s+(-?(?:\d+\.\d+|\.\d+)(?:[DdEe][+-]?\d+)?)/));
  const fAt = text.lastIndexOf('VIBRATIONAL FREQUENCIES');
  const imaginary = fAt < 0 ? null : (text.slice(fAt, text.indexOf('NORMAL MODES', fAt) > 0 ? text.indexOf('NORMAL MODES', fAt) : undefined).match(/\*\*\*imaginary mode\*\*\*/g) ?? []).length;
  // (as in readGaussianJob: the geometry the energy is of)
  const own = stopped && final ? orcaGeometry(text, final.index) : [];
  return { program: 'ORCA', name, scf, enthalpy, free, imaginary, theory, atoms: own.length || (stopped && moves && final) ? own : orcaGeometry(text), unfinished: !/ORCA TERMINATED NORMALLY/.test(text.slice(-4000)) };
}

/** The input file's lines (as echoed in the output) → the level of theory. */
export function orcaTheory(input: string[]): string {
  const own = orcaLevel(input);
  const block = blockMethod(input);
  if (block === 'functional' || otherMethod(block, own.method)) return '';
  return levelText(plainHartreeFock(input, own) ? { ...own, method: 'HF' } : own);
}

/** An ORCA level of theory in parts: the method, its dispersion correction, the basis set and the solvent. */
interface OrcaLevel { method: string; disp: string; basis: string; solv: string }

/**
 * Whether an ORCA input is a Hartree-Fock job that names no method: "! RHF def2-TZVP", a kind of SCF (closed-shell, UHF, ROHF) and a basis
 * set, with no functional or other method in a block. Only for a job with no method before it: a $new_job keeps every setting it doesn't
 * change, so "! RHF cc-pVTZ" after a B3LYP job is still B3LYP (ORCA 6.0 manual, "General Structure of the Input File", as at ORCA_JOB).
 */
function plainHartreeFock(input: string[], own: OrcaLevel): boolean {
  if (own.method || !own.basis) return false;
  return input.map(orcaComments).some((l) => /^\s*!/.test(l) && orcaWords(l.replace(/^\s*!/, '')).some((w) => /^(?:r|u|ro)hf$/i.test(w))) && !blockMethod(input) && !input.map(orcaComments).some((l) => /^\s*%(?:ci|mdci|mp2)\b/i.test(l));
}

/**
 * What an ORCA input's blocks say about the method: "functional" when %method names one (or an exchange or correlation part), which goes
 * over the keyword line, as the blocks are read after it (ORCA 6.0 manual, "Input priority and processing order",
 * https://www.faccts.de/docs/orca/6.0/manual/contents/structure.html); else the method %method names (hf, dft …) or the block of a
 * method that runs by its block (casscf …), in lower case; '' when they say nothing.
 */
function blockMethod(input: string[]): string {
  const text = input.map(orcaComments).join('\n');
  // (every %method block, up to its end)
  const block = text.split(/%method\b/i).slice(1).map((rest) => { const end = /\bend\b/i.exec(rest); return end ? rest.slice(0, end.index) : rest; }).join('\n');
  if (/(?:^|\s)(?:functional|exchange|correlation)[\s=]+[A-Za-z]/i.test(block)) return 'functional';
  return (/(?:^|\s)method[\s=]+([A-Za-z]\w{0,20})/i.exec(block)?.[1] ?? /^\s*%(casscf|mrci|xtb|autoci|mrcc|ice|cipsi|dmrg)\b/im.exec(text)?.[1] ?? '').toLowerCase();
}

/** Whether a block, %method Method HF or %casscf, runs another method than the functional the keyword line names. */
function otherMethod(block: string, method: string): boolean {
  return (block === 'hf' || block === 'casscf') && !!method && takesDispersion(method) && !ownBasisMethod(method);
}

/**
 * Whether a method brings its own basis set: a composite one (r²SCAN-3c, B97-3c, HF-3c) or a
 * semiempirical or tight-binding one (GFN2-xTB, XTB, AM1, PM3, MNDO, ZINDO/S), as the ORCA manual's
 * keyword tables list them.
 */
function ownBasisMethod(method: string): boolean {
  return /-3c$/i.test(method) || /^(?:(?:native-)?(?:gfn\d?-?)?xtb\d?|gfn\d?-?ff|am1|pm3|pm6|pm7|rm1|mndo|[zc]?indo|nddo)\b/i.test(method);
}

/**
 * Whether a D3 or D4 correction of the job before goes on to a job naming this method: a density
 * functional without a correction in its name (not ωB97X-D3, ωB97X-V, B97-D), not HF, MP2, coupled
 * cluster or another wavefunction method.
 */
function takesDispersion(method: string): boolean {
  // (a correction written in the name with its damping, B3LYP-D3(BJ), B3LYP-D3BJ, B3LYP-D3ZERO or B3LYP-D3(0), is one too)
  return !/-(?:d\d?|v|nl)$|d3$|-d3(?:\(?bj\)?|zero|\(0\))$/i.test(method) && !/^(?:hf|mp[234]|.*-mp2|ccsd.*|dlpno-.*|lpno-.*|qcisd.*|cisd?|casscf|nevpt2|caspt2|mrci|cepa.*)$/i.test(method);
}

/** The level written the way papers do. */
function levelText({ method, disp, basis, solv }: OrcaLevel): string {
  // composite and semiempirical methods (r²SCAN-3c, B97-3c, HF-3c, GFN2-xTB) bring their own basis
  const head = method + disp;
  return [head && basis && !ownBasisMethod(method) ? `${head}/${basis}` : head, solv].filter(Boolean).join(', ');
}

/** ORCA's solvation keywords (lower case) → the model's name. */
const SOLVATION_MODELS: Record<string, string> = { pcm: 'CPCM', cpcm: 'CPCM', cpcmc: 'CPCMC', smd: 'SMD', alpb: 'ALPB', gbsa: 'GBSA', ddcosmo: 'ddCOSMO', cosmo: 'COSMO' };

/** The input file's lines → the parts of the level of theory they name ('' for a part not named). */
/** An ORCA basis set's name, lower case (see orcaLevel). */
const ORCA_BASIS = /^(?:(?:ma-)?(?:zora-|dkh-)?(?:ma-)?def2|(?:[a-z]+-){0,2}cc-p|3-21|4-31|6-21|6-31|6-311|sto-|(?:aug-)?pcseg|x2c-|sarc|lanl(?:2|08)|(?:aug-)?pc[js]?-\d|(?:s?aug-)?ano-|cep-|epr-|iglo-|sdd$|crenb[ls]$|d95|(?:def-)?(?:sv|svp|sv\(p\)|tzv|tzvp|tzvpp|tzv\(p\)|qzvp|qzvpp|dzp)$)/;

/** What a %basis block sets itself, up to its own end: the sets given to one element in it, NewGTO … end, left out. */
function blockItself(rest: string): string {
  let out = '', from = 0, inner = false;
  for (const m of rest.matchAll(/\b(newgto|addgto|newecp|newauxjgto|newauxjkgto|newauxcgto|addauxjgto|addauxjkgto|addauxcgto|end)\b|%/gi)) {
    if (m[0] === '%') return out + (inner ? '' : rest.slice(from, m.index));
    if (m[1].toLowerCase() !== 'end') { if (!inner) out += rest.slice(from, m.index); inner = true; continue; }
    if (!inner) return out + rest.slice(from, m.index);
    inner = false;
    from = m.index + m[0].length;
  }
  return inner ? out : out + rest.slice(from);
}

function orcaLevel(input: string[]): OrcaLevel {
  const words = input.filter((l) => /^\s*!/.test(l)).flatMap((l) => orcaWords(orcaComments(l.replace(/^\s*!/, '')))).filter(Boolean);
  let method = '', basis = '', disp = '', solv = '';
  for (const w of words) {
    const l = w.toLowerCase();
    if (ORCA_JOB.test(l) || ORCA_MOVE.test(l) || ORCA_AUX_WORD.test(l)) continue;
    if (/^d3bj$/.test(l)) { disp = '-D3(BJ)'; continue; }
    if (/^d3(zero)?$/.test(l)) { disp = '-D3'; continue; }
    if (/^d4$/.test(l)) { disp = '-D4'; continue; }
    // a solvation keyword, CPCM(water), CPCMC(water), SMD(water), ALPB(water) …, wherever it comes
    // on the line, is no method: a bare one (! CPCM, ! COSMO, ! ddCOSMO, ! GBSA) names the model only
    // (its solvent is not read from the line; only an SMD solvent in a %cpcm block is, below)
    const s = /^(c?pcm|cpcmc|smd|alpb|gbsa|ddcosmo|cosmo)(?:\((.+)\))?$/.exec(l);
    if (s) {
      const model = SOLVATION_MODELS[s[1]];
      if (s[2]) solv = `${model}(${solventName(s[2])})`;
      else if (!solv) solv = model;
      continue;
    }
    // (a basis set the list didn't know was taken for no basis, and the job before's kept. The families in the ORCA 6.1 manual's
    // "Basis Sets" section (https://www.faccts.de/docs/orca/6.1/manual/): the def2 sets with their ma-, ZORA- and DKH- forms, the Dunning
    // sets with their jun-, jul-, may-, apr-, aug- and d-aug- prefixes, the Pople sets (3-21G, 4-31G, 6-21G, 6-31G, 6-311G), the older
    // Karlsruhe SV, SVP and TZVP, the Jensen pc-n, pcJ-n, pcS-n and pcseg sets with aug-, the EPR and IGLO sets, ANO-RCC, the LANL2 and
    // LANL08, CEP, SDD and CRENBL effective-core-potential sets, D95, SARC and x2c)
    if (ORCA_BASIS.test(l)) { if (!basis) basis = basisName(w); continue; }
    if (!method) method = methodName(w);
  }
  // (or in its block, %basis Basis "def2-TZVP" end, which goes over the keyword line, as at blockMethod; its AuxJ, AuxJK and AuxC are
  // fitting sets: ORCA 6.1 manual, as at ORCA_AUX_WORD)
  const basisBlock = input.map(orcaComments).join('\n').split(/%basis\b/i)[1] ?? '';
  const inBlock = /\bbasis[\s=]+"([\w+().,* -]{1,60})"/i.exec(blockItself(basisBlock))?.[1];
  if (inBlock) basis = basisName(inBlock);
  const block = input.map(orcaComments).join('\n');
  const smd = /smd\s+true/i.test(block) ? /smdsolvent\s+"([^"]+)"/i.exec(block)?.[1] : undefined;
  if (smd) solv = `SMD(${solventName(smd)})`;
  return { method, disp, basis, solv };
}

/** The last coordinates in Å; `before`: the last ones that start before this place in the text. */
function orcaGeometry(text: string, before = text.length): QmAtom[] {
  const at = text.lastIndexOf('CARTESIAN COORDINATES (ANGSTROEM)', before);
  if (at < 0) return [];
  const out: QmAtom[] = [];
  for (const l of text.slice(at).split(/\r?\n/).slice(2)) {
    const p = l.trim().split(/\s+/);
    // (a dummy atom, DA, and a ghost atom, C: or "C :", are places with no nucleus: passed over, and the atoms after them read)
    const ghost = p[0] === 'DA' || /^[A-Z][a-z]?:$/.test(p[0]) || (p.length === 5 && p[1] === ':' && /^[A-Z][a-z]?$/.test(p[0]));
    if (p.length !== (p[1] === ':' ? 5 : 4) || (!ghost && !/^[A-Z][a-z]?$/.test(p[0]))) break;
    const [x, y, z] = p.slice(-3).map(Number);
    if (![x, y, z].every(Number.isFinite)) break;
    if (ghost) continue;
    out.push({ el: p[0], x, y, z });
  }
  return out;
}

// ---------------------------------------------------------------- for the diagram

/** Whether a result's energy is an excited state's (TD-DFT, TDA, CIS). */
export const isExcitedEnergy = (r: QmResult): boolean => r.energyFrom?.endsWith('excited-state') ?? false;

/**
 * The energy a diagram uses from a result: free energy when every file has one, else the SCF
 * energy. (An excited state's free energy is only ever its own job's, from frequencies on that
 * state, so a TD job after a ground-state one has none and the diagram uses electronic energies.)
 */
export function pickEnergy(results: QmResult[]): { kind: 'free' | 'scf'; quantity: string } {
  return results.length && results.every((r) => r.free !== null) ? { kind: 'free', quantity: 'ΔG' } : { kind: 'scf', quantity: 'ΔE' };
}

/** Words a species file name starts with after its ordering number (2-TS1, 3-int2, 1-reactant). */
const SPECIES_WORD = /^(?:ts|int|inter|intermediate|im|rc|pc|sm|reactants?|react|products?|prod|complex|cplx)(?![a-z])/i;

/** A species' name from its file: a transition state (one imaginary frequency) gets its ‡. */
export function speciesName(r: QmResult): string {
  let n = r.name;
  // An ordering number in front goes (01_, 3 , 2-TS1, 01-int1), but not a locant (2-naphthol,
  // 1-hexene): with a dash after it, it goes only when it is zero-padded or what follows is a
  // species word (TS, Int, IM, RC, PC, SM, reactant, product, complex).
  const lead = /^(\d+)([-_ .]+)(?=\D)/.exec(n);
  if (lead) {
    const rest = n.slice(lead[0].length);
    const dashOnly = /^-+$/.test(lead[2]);
    if (!dashOnly || (lead[1].length > 1 && lead[1][0] === '0') || SPECIES_WORD.test(rest)) n = rest;
  }
  // job words go after a separator, as many as there are (INT2_opt_freq), or glued straight onto
  // a number (int1opt, 7opt); not from inside a name (Ser-Asp, adopt)
  n = n.replace(/(?:[_-](?:opt|freq|optfreq|sp|ts-?opt|final))+$/i, '').replace(/(\d)(?:opt|freq|final)+$/i, '$1').replace(/^ts(\d*)$/i, (_, d: string) => `TS${d}`);
  if (!n) n = r.name;
  return r.imaginary === 1 && !n.endsWith('‡') ? n + '‡' : n;
}
