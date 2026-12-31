// Every acidic and basic site of a molecule with what a reader needs to put them in order and to
// explain them: the estimate, how far off it may be, its solvent, the known compound it starts
// from, and which sites could not be estimated at all. The numbers come from the rules in pka.ts;
// this module adds no chemistry of its own beyond the error ranges below.

import { estimatePka, CH_PARENTS, type PkaExtras, type PkaParent, type PkaSite } from './pka';

export type { PkaParent } from './pka';

/** The kind of effect a feature has on acidity, as the explanation names it. */
export type FactorClass = 'atom' | 'resonance' | 'induction' | 'orbital' | 'aromaticity' | 'charge' | 'hydrogen bond' | 'solvation';

/** A structural feature that moves a site's pKa, with the kind of effect it has. */
export interface PkaPrimitive { name: string; cls: FactorClass }

export interface PkaEstimate {
  /** The atom (RDKit index) that loses the proton, or for a base the atom that takes one. */
  atom: number;
  kind: 'acid' | 'base';
  /** The estimate, or null where the rules give only a class (a weak C–H): show no number then. */
  value: number | null;
  /** A number to sort by, always present: the value, or the class parent's measured value. Never
   *  shown as this molecule's pKa. */
  orderValue: number;
  /** Where the true value probably lies (about four in five sites fall inside). */
  range: [number, number];
  /** True when the number is only rough (a weak C–H above about 25): show it as "~35". */
  approx: boolean;
  /** The solvent the value is for. Never converted: DMSO sites are not ranked against water ones. */
  solvent: 'water' | 'DMSO';
  source: 'rule' | 'C-H class';
  /** The rule or class, in plain words (carboxylic acid, ketone α-C–H, ...). */
  rule: string;
  /** A strong acid (below about 1 in water): fully ionized in water, so ordering among such
   *  sites says little. */
  strong: boolean;
  /** The known compound the class starts from, in this site's own solvent. Left out when none. */
  parent?: PkaParent;
  primitives: PkaPrimitive[];
}

export interface PkaResult {
  /** Acids most acidic first, then bases most basic first; within each, water sites before DMSO. */
  sites: PkaEstimate[];
  /** Atoms that could give up or take a proton but got no estimate: a ranking that leaves them out
   *  must say so. */
  leftOut: number[];
}

// How far off each rule's estimate usually is: the 80th percentile of |measured − estimate| for
// that group, measured on a hand-compiled set of literature values in water (first dissociations
// only, 1,321 sites). Groups with fewer than eight sites in that set use DEFAULT_BAND.
const BANDS: Record<string, number> = {
  'carboxylic acid': 0.8, 'aniline N': 1.0, 'aza-arene N': 2.3, 'primary amine': 1.3, 'pyridine N': 0.8,
  'phenol OH': 1.1, 'tertiary amine': 0.7, 'secondary amine': 2.3, 'phosphonic acid': 1.0, 'hydroxamic acid': 1.1,
  'azole N': 2.1, 'thiol SH': 1.1, 'phosphoric acid': 2.0, '1,3-dicarbonyl CH': 2.8, 'alcohol OH': 1.1,
  'oxime OH': 4.0, 'pyridone NH': 4.6, 'uracil-type NH': 2.7,
};
const DEFAULT_BAND = 2.0;
/** Weak C–H classes: the same percentile of |member − class parent| over measured members of
 *  each class (the parents themselves left out), in water (34 sites) and in DMSO (only 8 sites
 *  once everything a class doesn't cover is left out, so this one is rough). */
const CH_BAND_WATER = 4.1;
const CH_BAND_DMSO = 6.0;

// Strong acids: below this, a site is fully ionized in water.
const STRONG = 1;

const FEATURE_CLASS: Record<string, FactorClass> = {
  carbonyl: 'resonance', nitrile: 'resonance', sulfonyl: 'induction', sulfinyl: 'induction', aryl: 'resonance',
  vinyl: 'resonance', 'aromatic conjugate base': 'aromaticity', 'fused benzene ring': 'resonance',
  'sp carbon': 'orbital', 'positive charge next to the carbon': 'charge', 'two sulfurs': 'orbital',
  'aromatic ring': 'aromaticity',
};

const r1 = (x: number) => Math.round(x * 10) / 10;

/** All of a molecule's sites, from RDKit's JSON for it (as `estimatePka` takes). */
export function estimatePkaDetailed(json: string): PkaResult {
  const extras: PkaExtras = { weakCH: [], candidates: [] };
  return detailedFrom(estimatePka(json, extras), extras);
}

/** The same from `estimatePka`'s own result, called with `extras`, for a caller that needs both. */
export function detailedFrom(rules: PkaSite[], extras: PkaExtras): PkaResult {
  const sites: PkaEstimate[] = rules.map((s) => {
    const band = BANDS[s.group] ?? DEFAULT_BAND;
    return {
      atom: s.atom, kind: s.kind, value: s.pka, orderValue: s.pka, range: [r1(s.pka - band), r1(s.pka + band)],
      approx: false, solvent: 'water', source: 'rule', rule: s.group, strong: s.kind === 'acid' && s.pka < STRONG, primitives: [],
    };
  });
  for (const w of extras.weakCH) {
    const band = w.solvent === 'water' ? CH_BAND_WATER : CH_BAND_DMSO;
    const parent = CH_PARENTS[w.cls];
    sites.push({
      atom: w.atom, kind: 'acid', value: null, orderValue: w.value, range: [r1(w.value - band), r1(w.value + band)],
      approx: w.value >= 25, solvent: w.solvent, source: 'C-H class', rule: w.bond === 'N–H' ? w.cls : `${w.cls} C–H`, strong: false, parent,
      primitives: w.features.map((name) => ({ name, cls: FEATURE_CLASS[name] ?? 'induction' })),
    });
  }
  const covered = new Set(sites.map((s) => s.atom));
  const leftOut = [...new Set(extras.candidates)].filter((a) => !covered.has(a)).sort((p, q) => p - q);
  const solv = (s: PkaEstimate) => (s.solvent === 'water' ? 0 : 1);
  const acids = sites.filter((s) => s.kind === 'acid').sort((p, q) => solv(p) - solv(q) || p.orderValue - q.orderValue);
  const bases = sites.filter((s) => s.kind === 'base').sort((p, q) => q.orderValue - p.orderValue);
  return { sites: [...acids, ...bases], leftOut };
}
