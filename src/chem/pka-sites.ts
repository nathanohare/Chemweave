// Every acidic or basic site of a structure in order, with why each comes where it does: against the
// next site of the same molecule, and against the closest simple compound whose pKa was measured.
// The values and sites are given (src/chem/pka.ts works them out today; any other source with the same
// atoms, values and group names will do); the reasons come from src/chem/pka-why.ts.

import { CH_PARENTS, neutralParent, type PkaParent, type PkaSite } from './pka';
import type { PkaResult } from './pka-estimate';
import { chargeSpread, explainPka, explainSites, type Explanation, type RankedSite } from './pka-why';

/** A simple compound with a measured value in water, its site the SMILES's first atom. */
interface Known { name: string; smiles: string; pka: number; paper: string }

const BROWN = 'Brown, McDaniel and Häfliger, in Braude and Nachod, Determination of Organic Structures by Physical Methods, Academic Press, 1955';
const HALL = 'Hall, J. Am. Chem. Soc. 1957, 79, 5441';
const k = (name: string, smiles: string, pka: number, paper: string): Known => ({ name, smiles, pka, paper });
const ETHANOL = k('ethanol', 'OCC', 15.9, 'Ballinger and Long, J. Am. Chem. Soc. 1960, 82, 795');
const PHENOL = k('phenol', 'Oc1ccccc1', 9.94, BROWN);
const ACETIC = k('acetic acid', 'OC(C)=O', 4.76, 'Dippy, Hughes and Rozanski, J. Chem. Soc. 1959, 2492');
const BENZOIC = k('benzoic acid', 'OC(=O)c1ccccc1', 4.21, BROWN);
const AMMONIA = k('ammonia', 'N', 9.21, HALL);
const DIMETHYLAMINE = k('dimethylamine', 'N(C)C', 10.64, HALL);
const PIPERIDINE = k('piperidine', 'N1CCCCC1', 11.22, HALL);
const PYRIDINE = k('pyridine', 'n1ccccc1', 5.14, BROWN);
const CYCLOHEXYLAMINE = k('cyclohexylamine', 'NC1CCCCC1', 10.64, HALL);
const GUANIDINE = k('guanidine', 'N=C(N)N', 13.71, 'Albert, Goldacre and Phillips, J. Chem. Soc. 1948, 2240');

/**
 * The compounds to compare a group with, the closest first. Each after the first is for when the
 * structure is itself the one before: phenol is compared with ethanol. A group not listed has none.
 */
const KNOWN: Record<string, readonly Known[]> = {
  'carboxylic acid': [ACETIC, ETHANOL],
  'aromatic carboxylic acid': [BENZOIC, ACETIC],
  'phenol OH': [PHENOL, ETHANOL],
  'alcohol OH': [ETHANOL],
  'thiol SH': [k('ethanethiol', 'SCC', 10.5, 'Danehy and Noel, J. Am. Chem. Soc. 1960, 82, 2511'), ETHANOL],
  'thiophenol SH': [k('thiophenol', 'Sc1ccccc1', 6.52, 'Kreevoy et al., J. Am. Chem. Soc. 1960, 82, 4899'), PHENOL],
  'nitroalkane CH': [k('nitromethane', 'C[N+](=O)[O-]', 10.29, 'Bell, The Proton in Chemistry, Cornell University Press, 1959')],
  '1,3-dicarbonyl CH': [k('acetylacetone', 'C(C(C)=O)C(C)=O', 8.95, 'Pearson and Dillon, J. Am. Chem. Soc. 1953, 75, 2439'), k('acetone', 'CC(C)=O', 19.16, 'Chiang, Kresge, Tang and Wirz, J. Am. Chem. Soc. 1984, 106, 460')],
  'primary amine': [k('ethylamine', 'NCC', 10.63, HALL), AMMONIA],
  'secondary amine': [DIMETHYLAMINE, AMMONIA],
  'secondary amine in a ring': [PIPERIDINE, DIMETHYLAMINE],
  'tertiary amine': [k('trimethylamine', 'N(C)(C)C', 9.76, HALL), DIMETHYLAMINE],
  'aniline N': [k('aniline', 'Nc1ccccc1', 4.58, BROWN), CYCLOHEXYLAMINE],
  'pyridine N': [PYRIDINE, PIPERIDINE],
  'aza-arene N': [PYRIDINE],
  'azole N': [k('imidazole', 'n1c[nH]cc1', 6.95, 'Bruice and Schmir, J. Am. Chem. Soc. 1958, 80, 148'), PYRIDINE],
  'guanidine N': [GUANIDINE, CYCLOHEXYLAMINE],
  'amidine N': [GUANIDINE],
};

/**
 * What a weak acid (a ketone's C–H, an amide's N–H) is compared with: the C–H or N–H with nothing to
 * stabilize its conjugate base. Methane's value is approximate, and in water it is too weak an acid
 * to have one, so it has no number there. Its place in the order holds in either solvent.
 */
const METHANE = { ...k('methane', 'C', 56, 'Bordwell, Acc. Chem. Res. 1988, 21, 456'), approx: true };
const AMMONIA_NH = { ...k('ammonia', 'N', CH_PARENTS['amine N–H'].value, CH_PARENTS['amine N–H'].reference), approx: true };

/** What is known of a site that only its class has a value for; its `pka` is then the class's, to sort by. */
export interface WeakSite {
  /** Values in one solvent are never compared with those in the other. */
  solvent: 'water' | 'DMSO';
  range: [number, number];
  /** Too rough for a range: shown as "~35". */
  approx: boolean;
  /** The structure is itself the compound the class starts from, so its value is a measured one. */
  measured?: boolean;
  /** Every atom of the class in the molecule, the site's own among them: they have one value, so one line. */
  alike: number[];
  parent?: PkaParent;
}

export interface PkaWhy {
  weak?: WeakSite;
  /** Where the value probably lies, for a site with a value of its own. */
  likely?: [number, number];
  /** Against the next site of the same kind in this molecule. */
  next?: Explanation;
  /** Against the closest simple compound measured. */
  known?: Explanation & { name: string; /** None where it is too weak an acid to have one in the solvent. */ pka: number | null; approx?: boolean; solvent: 'water' | 'DMSO'; paper: string };
  /** What the value leaves out. */
  note?: string;
}
export type ExplainedSite = PkaSite & PkaWhy;

/** What a class is called in the list, where that isn't its own name: which hydrogen it is, as a textbook says it. */
const LISTED_AS: Record<string, string> = {
  ...Object.fromEntries(['aldehyde', 'ketone', 'ester', 'amide', 'nitrile', 'sulfone', 'aryl sulfone', 'sulfoxide'].map((c) => [`${c} C–H`, `${c} α C–H`])),
  'one aryl C–H': 'benzylic C–H', 'two aryls C–H': 'diarylmethane C–H', 'three aryls C–H': 'triarylmethane C–H',
  'phosphonium ylide C–H': 'phosphonium α C–H', 'benzylic phosphonium ylide C–H': 'benzylic phosphonium C–H',
  'acyl phosphonium ylide C–H': 'acyl phosphonium C–H', 'ester phosphonium ylide C–H': 'ester phosphonium C–H',
};

/** Every site in the order it is listed: acids in water, then acids in DMSO, then bases. */
export function listedSites(rules: readonly PkaSite[], detail: PkaResult, json: string): ExplainedSite[] {
  const out: ExplainedSite[] = [];
  // (one class can hold sites whose charge spreads differently, as phenylacetone's CH₃ and CH₂ do: a line
  // each, the wider spread first, so that what is said of a line holds for all of its atoms)
  const weak = detail.sites.some((s) => s.source !== 'rule'), spread = weak ? chargeSpread(json) : null;
  const wide = new Map(detail.sites.map((s) => [s, s.source === 'rule' || !spread ? { words: '', count: 0 } : spread(s.atom)]));
  const spreadOf = new Map<ExplainedSite, string>();
  for (const s of [...detail.sites].sort((p, q) => (p.rule === q.rule && p.solvent === q.solvent && p.source === q.source && p.source !== 'rule' ? wide.get(q)!.count - wide.get(p)!.count : 0))) {
    if (s.source === 'rule') {
      const own = rules.find((r) => r.atom === s.atom && r.kind === s.kind);
      if (own) out.push({ ...own, likely: s.range });
      continue;
    }
    const group = LISTED_AS[s.rule] ?? s.rule;
    const same = out.find((o) => o.weak && o.group === group && o.weak.solvent === s.solvent && spreadOf.get(o) === wide.get(s)!.words);
    if (same) same.weak!.alike.push(s.atom);
    else {
      const line: ExplainedSite = { atom: s.atom, kind: s.kind, pka: s.orderValue, group, weak: { solvent: s.solvent, range: s.range, approx: s.approx, alike: [s.atom], ...(s.parent ? { parent: s.parent } : {}) } };
      spreadOf.set(line, wide.get(s)!.words);
      out.push(line);
    }
  }
  return out;
}

const solventOf = (s: ExplainedSite) => s.weak?.solvent ?? 'water';

/** A compound's name inside a sentence, without what the table adds to it: "aniline" for "Aniline (N–H)". */
const inSentence = (name: string) => name.replace(/ \(.*\)$/, '').replace(/^((?:[\dN,'-]|\()*)([A-Z])(?=[a-z])/, (_, before: string, c: string) => before + c.toLowerCase());

/** Acids that take a hydroxide ion rather than losing a proton: nothing about an O–H's conjugate base is said of them. */
const LEWIS = new Set(['boronic acid', 'boric acid']);

/** The atoms bonded to one, in RDKit's JSON. */
const bondedTo = (m: { bonds: { atoms: [number, number] }[] }, a: number): number[] => m.bonds.flatMap((b) => (b.atoms[0] === a ? [b.atoms[1]] : b.atoms[1] === a ? [b.atoms[0]] : []));

/** The molecule with its drawn ions made neutral, as the estimates are of it: an amino acid is explained alike however it is drawn. */
function neutralJson(json: string): string {
  const j = JSON.parse(json), m = j.molecules[0], d = j.defaults?.atom ?? {};
  if (!m.atoms.some((a: { chg?: number }) => a.chg)) return json;
  const of = (k: 'z' | 'impHs' | 'chg', none: number): number[] => m.atoms.map((a: Record<string, number | undefined>) => a[k] ?? d[k] ?? none);
  const z = of('z', 6), hs = of('impHs', 0), chg = of('chg', 0);
  neutralParent(z, hs, chg, (a) => bondedTo(m, a));
  m.atoms.forEach((a: Record<string, number>, i: number) => { a.impHs = hs[i]; a.chg = chg[i]; });
  return JSON.stringify(j);
}

/** More sites than this (a peptide, a polymer) are listed without reasons, and past this size none has one: nobody reads them, and the panel must keep up. */
const MOST_SITES = 12, MOST_ATOMS = 120;

/** What the closest compound is for a site, by its group and what the group is on. */
function knownFor(site: PkaSite, json: string): readonly Known[] {
  let group = site.group;
  if (group === 'carboxylic acid' || group === 'secondary amine') {
    const j = JSON.parse(json), m = j.molecules[0];
    const ext = (m.extensions ?? []).find((e: { name: string }) => e.name === 'rdkitRepresentation');
    const next = (a: number): number[] => bondedTo(m, a);
    if (group === 'secondary amine') { if ((ext?.atomRings ?? []).some((r: number[]) => r.includes(site.atom))) group = 'secondary amine in a ring'; }
    else if (next(site.atom).flatMap(next).some((x) => (ext?.aromaticAtoms ?? []).includes(x))) group = 'aromatic carboxylic acid';
  }
  return KNOWN[group] ?? [];
}

const parsed = new Map<string, { json: string; key: string }>();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function read(RDKit: any, smiles: string): { json: string; key: string } | null {
  const had = parsed.get(smiles);
  if (had) return had;
  const m = RDKit.get_mol(smiles);
  try {
    if (!m?.is_valid()) return null;
    const got = { json: m.get_json() as string, key: m.get_smiles() as string };
    parsed.set(smiles, got);
    return got;
  } finally { m?.delete?.(); }
}

/** Where a weak acid's value comes from. `own`: the compound is itself the one its class starts from. */
function sourceNote(p: PkaParent, own: boolean): string {
  const value = `${p.approx ? 'about ' : ''}${p.value} in ${p.solvent}`;
  // (past about 35, DMSO's own pKa, a value there is worked out from others rather than measured)
  const kind = p.approx && p.solvent === 'DMSO' ? 'Extrapolated' : 'Measured';
  return own ? `${kind}: ${value}.` : `Estimated from ${inSentence(p.name)} (${kind.toLowerCase()}: ${value}), without counting what else is on this molecule.`;
}

/** Whether the compound a site is in, apart from any counterion beside it, has this canonical SMILES. */
function isCompound(json: string, w: WeakSite, smiles: string, key: string): boolean {
  const parts = smiles.split('.');
  if (parts.length === 1 || key.includes('.')) return smiles === key;
  const m = JSON.parse(json).molecules[0], seen = new Set([w.alike[0]]), todo = [w.alike[0]];
  while (todo.length) for (const b of bondedTo(m, todo.pop()!)) if (!seen.has(b)) { seen.add(b); todo.push(b); }
  // (two compounds of one class share a line, whose value is neither's own)
  return w.alike.every((a) => seen.has(a)) && parts.includes(key);
}

/** The sites with their reasons; as given, without any, for a structure too big or that can't be read. `smiles` is the structure's own canonical SMILES. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function explainAllSites(RDKit: any, drawn: string, smilesOf: () => string, sites: readonly ExplainedSite[]): ExplainedSite[] {
  const plain = (s: ExplainedSite): ExplainedSite => (s.weak?.parent ? { ...s, note: sourceNote(s.weak.parent, false) } : s);
  if (!sites.length || JSON.parse(drawn).molecules[0].atoms.length > MOST_ATOMS) return sites.map(plain);
  // (its SMILES only now: writing one for a very long chain stops the engine, engine-guard.ts)
  const json = neutralJson(drawn);
  let smiles = '';
  if (json === drawn) smiles = smilesOf();
  else { const m = RDKit.get_mol(json); if (m) { smiles = m.get_smiles(); m.delete(); } }
  const matesOf = (s: ExplainedSite) => sites.filter((x) => x.kind === s.kind && solventOf(x) === solventOf(s));
  return sites.map((s): ExplainedSite => {
    const mates = matesOf(s), at = mates.indexOf(s);
    if (at >= MOST_SITES) return plain(s);
    const out: ExplainedSite = { ...s };
    if (LEWIS.has(s.group)) return { ...out, note: 'This acid takes OH⁻ from water at its boron instead of losing an H⁺, so its conjugate base is a borate with four bonds to boron.' };
    // (in the order they are listed: the first is the strongest)
    const first = mates[0];
    // (one weaker than about 14 is not ionized in water at all, and a value in DMSO says nothing of water)
    if (s.kind === 'acid' && solventOf(s) === 'water' && first.pka < 14 && s.pka - first.pka > 0.5 && !LEWIS.has(first.group)) out.note = 'Assumes site 1 still has its H⁺. In water it has lost it by this pH, and a second negative charge is harder to make, so the real value is higher (less acidic).';
    const w = s.weak, range = (x: ExplainedSite) => (x.weak ? { range: { low: x.weak.range[0], high: x.weak.range[1] } } : {});
    try {
      if (w?.parent) {
        const key = read(RDKit, w.parent.smiles)?.key, own = !!key && isCompound(json, w, smiles, key), said = sourceNote(w.parent, own);
        out.weak = { ...w, ...(own ? { measured: true } : {}) };
        out.note = out.note ? `${said} ${out.note}` : said;
      }
      const after = mates[at + 1];
      const ranked = (x: ExplainedSite): RankedSite => ({ atom: x.atom, pka: x.pka, group: x.group, ...range(x) });
      if (after && !LEWIS.has(after.group)) out.next = explainSites(json, ranked(after), ranked(s), s.kind);
      if (w) {
        // (an amine's N–H is ammonia's own class: nothing to tell)
        const c = s.group === 'amine N–H' ? null : s.group.endsWith('N–H') ? AMMONIA_NH : METHANE;
        const ref = c && read(RDKit, c.smiles);
        if (ref) out.known = { ...explainPka({ name: c.name, json: ref.json, atom: 0, pka: c.pka }, { name: 'this compound', json, atom: s.atom, pka: s.pka }, 'acid'), name: c.name, pka: w.solvent === 'DMSO' ? c.pka : null, approx: true, solvent: w.solvent, paper: c.paper };
        return out;
      }
      for (const c of knownFor(s, json)) {
        const ref = read(RDKit, c.smiles);
        if (!ref || ref.key === smiles) continue;
        out.known = { ...explainPka({ name: c.name, json: ref.json, atom: 0, pka: c.pka }, { name: 'this compound', json, atom: s.atom, pka: s.pka }, s.kind), name: c.name, pka: c.pka, solvent: 'water', paper: c.paper };
        break;
      }
    } catch { return plain(s); }
    return out;
  });
}
