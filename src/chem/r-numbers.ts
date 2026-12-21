// Numbered R groups (R1, R12, CO2R1, N(R1)R2) written with the number raised: R¹, R¹², CO₂R¹.
// Settings ▸ Drawing turns it on for chemically interpreted text (atom labels and text in formula
// style) and, as a second choice, for ordinary text as it is typed.

import { elementNumber } from './elements';

/** How many groups an atom written before R groups carries besides its bond to the structure (N and P may carry three: an amine or phosphine on a metal, or an onium ion). */
const R_ROOM: Record<string, number> = { C: 3, Si: 3, Ge: 3, Sn: 3, N: 3, P: 3, As: 3, B: 2, Al: 2, Ga: 2, O: 1, S: 1, Se: 1 };

/** Text ending in a carbonyl, thiocarbonyl or sulfonyl written as a formula: CO, CS, C(O), C(=O), SO2, SO₂, S(O)2. */
const AFTER_ACYL = /(?:C[OS]|C\(=?[OS]\)|S(?:O[2₂]|\(=?O\)[2₂]))$/;

/** Groups written as letters before an atom that carries R groups (ArNHR2, PhPR2): each is one group on it. */
// (and the protecting and other groups written as names (labels.ts NICKNAMES): BocNHR2 is Boc, H and R² on N)
const NAMED = ['Piv', 'Pv', 'Boc', 'Cbz', 'Fmoc', 'Troc', 'Alloc', 'Allyl', 'Tos', 'MTPA', 'Ns', 'TMS', 'TES', 'TBS', 'TBDMS', 'TIPS', 'TBDPS', 'PMB', 'MPM', 'MOM', 'MEM', 'SEM', 'THP', 'Tr', 'Trt', 'Mes', 'Tol', 'Np', 'Ad', 'PMP'];
export const FORMULA_GROUP_NAMES = ['Ar', 'Het', 'Ph', 'Me', 'Et', 'Pr', 'iPr', 'nPr', 'Bu', 'nBu', 'iBu', 'sBu', 'tBu', 'Bn', 'Bz', 'Ac', 'Ts', 'Ms', 'Tf', 'Cy', 'Cp', ...NAMED];
const GROUPS = new Set(FORMULA_GROUP_NAMES);
const names = [...GROUPS].sort((a, b) => b.length - a.length);

/** The named groups a formula matcher needs besides its elements and marked alkyl prefixes.
 * A second spelling of a run of units would make repeated runs expensive to match. */
export function formulaGroupNames(elements: readonly string[]): string[] {
  const units = new Set(elements);
  const out: string[] = [];
  for (const name of [...names].reverse()) {
    if (/^[nist](?:Pr|Bu)$/.test(name)) continue;
    const ends = new Set([0]);
    for (let i = 0; i < name.length; i++) if (ends.has(i)) {
      for (let j = i + 1; j <= name.length; j++) if (units.has(name.slice(i, j))) ends.add(j);
    }
    if (!ends.has(name.length)) { units.add(name); out.push(name); }
  }
  return out;
}

/** The groups and element symbols written in a formula, longest group first. */
export function formulaSymbols(text: string): string[] | null {
  const out: string[] = [];
  for (let i = 0; i < text.length;) {
    if (/[0-9()[\]]/.test(text[i])) { i++; continue; }
    const s = names.find((n) => text.startsWith(n, i)) ?? /^[A-Z][a-z]?/.exec(text.slice(i))?.[0];
    if (!s) return null;
    out.push(s); i += s.length;
  }
  return out;
}

export const rNumberPrefs = {
  /** Raise R numbers in atom labels and in text in formula style. */
  superscriptR: true,
  /** Raise them in ordinary text too, as each word is finished. */
  plainText: false,
};

/**
 * The places in `text` of the digits that number an R group: the 1 of R1, OR1, CO2R1, N(R1)R2.
 * Digits after an R that follows an atom able to carry that many R groups count them instead
 * (NR2, PR3, SiR3, CHR2: the number stays a subscript); OR2 is R² (oxygen has room for one).
 * An R at the end of a word that isn't atoms is left alone.
 */
export function rNumberDigits(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/R(\d+)(?![\d.])/g)) {
    const at = m.index!;
    // the letters just before the R: none (R1, CO2R1, N(R1)2), or the atoms it hangs on (OR1, NR2, CHR2)
    const letters = /[A-Za-z]*$/.exec(text.slice(0, at))![0];
    if (letters) {
      // (a group written before the atom, ArNHR2, PhNHR2, HetNHR2, is a group, not argon: Ar, Het,
      // Ph, Me and the like take one of that atom's places)
      const toks = formulaSymbols(letters);
      if (!toks || toks.join('') !== letters) continue;
      let lead = 0;
      while (lead < toks.length && GROUPS.has(toks[lead])) lead++;
      const atoms = toks.slice(lead);
      // (a word, not atoms: left alone; a group alone before R, AcR1 or PhR1, is R¹: the group has
      // no room for R groups to count)
      if (atoms.some((a) => elementNumber(a) === undefined && !GROUPS.has(a))) continue;
      // (groups written after the atom, NMeR2, NHMeR2, HNMeR2, CONMeR2, PPhR3+: each takes one of its
      // places, as an H does; a group anywhere else leaves the word alone; outside review of PR #1205)
      let groupsAfter = 0;
      if (atoms.some((a) => GROUPS.has(a))) {
        let h = atoms.length - 1;
        while (h >= 0 && (atoms[h] === 'H' || GROUPS.has(atoms[h]))) h--;
        if (h < 0 || atoms.slice(0, h).some((a) => GROUPS.has(a))) continue;
        groupsAfter = atoms.slice(h + 1).filter((a) => GROUPS.has(a)).length;
        atoms.splice(h + 1, atoms.length, ...atoms.slice(h + 1).filter((a) => a === 'H'));
      }
      // the atom the R groups hang on, and the hydrogens written on it: those after it (CHR2), or
      // before it when nothing else is (HNR2), not every H in the word (NHCHR2 is CH with R2)
      let k = atoms.length - 1;
      while (k >= 0 && atoms[k] === 'H') k--;
      const heavy = k >= 0 ? atoms[k] : undefined;
      const before = atoms.slice(0, Math.max(0, k));
      const hs = atoms.length - 1 - k + (before.every((a) => a === 'H') ? before.length : 0);
      // (the N of an amide or sulfonamide, written right after its C=O, C=S or SO2 (CONHR2, CSNHR2,
      // C(O)NHR2, SO2NHR2), is bonded to it: room for two groups, not the three of an amine on a
      // metal or an onium; an N or P after a metal or an O (AuPR3, CuNR3, OPR3) keeps its three)
      const amide = heavy === 'N' && AFTER_ACYL.test(text.slice(0, at - letters.length) + atoms.slice(0, k).join(''));
      const room = heavy === undefined ? 0 : amide ? 2 : R_ROOM[heavy] ?? 0;
      // (groups written just before an N, P or As, with nothing else between: ArNHR2 is Ar, H and
      // R² on N. Their room of three counts an onium's or a metal's fourth bond, which the group
      // takes; the room of C, Si, B and the others leaves one bond out, which the group is: ArSiR3)
      const full = heavy === 'N' || heavy === 'P' || heavy === 'As';
      // (an onium, PhNHR2+ or PhPR3+, has the fourth bond the group took: R2 and R3 count again;
      // not a + joining another formula, PhNHR2+HCl; a salt's anion after it, PhPR3+Br-, is still one)
      const positive = /^[+⁺](?:$|[^A-Za-z(]|[A-Z][a-z]?[-−⁻])/.test(text.slice(at + 1 + m[1].length));
      const three = positive && (heavy === 'O' || heavy === 'S' || heavy === 'Se' || heavy === 'Al');
      const capacity = three ? 3 : room + (positive && full ? 1 : 0);
      const free = capacity - hs - groupsAfter - ((full || three) && before.every((a) => a === 'H') ? lead : 0);
      // a count of R groups on that atom (NR2, PR3, SiR3, CHR2), not R²
      const n = Number(m[1]);
      if (n >= 2 && n <= free) continue;
    }
    for (let i = 0; i < m[1].length; i++) out.push(at + 1 + i);
  }
  return out;
}
