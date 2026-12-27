/**
 * Ammonium and phosphonium cations written as a formula, HPCy3, MePPh3, BnNEt3 or H2NEt2: one N, P or As with four groups or
 * hydrogens before or after it, and the salts they make, MePPh3Br. Text only: species.ts and labels.ts use what it finds.
 */
const GROUPS: Readonly<Record<string, string>> = {
  H: '', Me: 'C', CH3: 'C', Et: 'CC', Pr: 'CCC', nPr: 'CCC', 'n-Pr': 'CCC', iPr: 'C(C)C', 'i-Pr': 'C(C)C', Bu: 'CCCC', nBu: 'CCCC', 'n-Bu': 'CCCC',
  iBu: 'CC(C)C', 'i-Bu': 'CC(C)C', tBu: 'C(C)(C)C', 't-Bu': 'C(C)(C)C', Ph: 'c1ccccc1', Bn: 'Cc1ccccc1', Cy: 'C1CCCCC1',
};
const GROUP = /(?:CH3|(?:[ni]-?)Pr|(?:[nit]-?)Bu|Me|Et|Pr|Bu|Ph|Bn|Cy|H)(?![a-z])/y;
const COUNT = /[2-4]?/y;

export interface Onium { smiles: string; /** Hydrogens on its N, P or As. */ hydrogens: number; element: 'N' | 'P' | 'As'; /** What is written after it, the anion of a salt. */ rest: string }

/** The cation a formula starts with, without its charge, and the text after it; null for an amine, a phosphine or anything else. */
export function leadingOnium(text: string): Onium | null {
  const outer = /^(?:\[([^[\]()]{3,24})\]|\(([^[\]()]{3,24})\))/.exec(text);
  if (outer) {
    const inner = leadingOnium(outer[1] ?? outer[2]);
    return inner && !inner.rest ? { ...inner, rest: text.slice(outer[0].length) } : null;
  }
  let at = 0, on = 0, hydrogens = 0, element: Onium['element'] | undefined, branches = '';
  while (at < text.length && (on < 4 || !element)) { // bounded: each turn adds a group or the one centre
    GROUP.lastIndex = at;
    // (the P of PtBu3 and the N of NiPr2 are the centre, whatever PtBu or Ni also name)
    const centre: Onium['element'] | undefined = element ? undefined : text.startsWith('As', at) ? 'As' : text[at] === 'N' ? 'N' : text[at] === 'P' && !/^P(?:h|r)/.test(text.slice(at, at + 2)) ? 'P' : undefined;
    if (centre) { element = centre; at += centre.length; continue; }
    const name = GROUP.exec(text)?.[0];
    if (!name) return null;
    COUNT.lastIndex = at + name.length;
    const digits = COUNT.exec(text)![0], n = Number(digits || 1);
    at += name.length + digits.length;
    on += n;
    if (name === 'H') hydrogens += n;
    else branches += `(${GROUPS[name]})`.repeat(n);
  }
  // (nor the lead of Et4Pb or the nickel of Me4Ni, read so far as P or N)
  if (!element || on !== 4 || /^[\da-z]/.test(text.slice(at))) return null;
  return { smiles: `[${element}${hydrogens ? 'H' : ''}${hydrogens > 1 ? hydrogens : ''}+]${branches}`, hydrogens, element, rest: text.slice(at) };
}

/** An anion of 1− as salts of these are written with it, in brackets or not. */
const ANION = /^(?:F|Cl|Br|I|OH|BH4|BF4|PF6|SbF6|ClO4|NO3|N3|CN|HSO4|OAc|OTf|OTs|OMs|NTf2|TfO|TsO|BPh4)$/;

/** An anion without the brackets round it, [BF4] or (BF4). */
export function unboxed(text: string): string {
  const m = /^(?:\[(.*)\]|\((.*)\))$/.exec(text);
  return m?.[1] ?? m?.[2] ?? text;
}

/** Whether a label is such a salt written as one formula, MePPh3Br or [HPCy3]BF4. */
export function isOniumSalt(text: string): boolean {
  const rest = leadingOnium(text)?.rest;
  return !!rest && ANION.test(unboxed(rest));
}
