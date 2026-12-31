// Every acidic or basic site of a structure in order, with why each comes where it does: against the
// next site of the same molecule, and against the closest simple compound whose pKa was measured.
// The values and sites are given (src/chem/pka.ts works them out today; any other source with the same
// atoms, values and group names will do); the reasons come from src/chem/pka-why.ts.

import type { PkaSite } from './pka';
import { explainPka, explainSites, type Explanation, type RankedSite } from './pka-why';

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

export interface PkaWhy {
  /** Against the next site of the same kind in this molecule. */
  next?: Explanation;
  /** Against the closest simple compound measured. */
  known?: Explanation & { name: string; pka: number; paper: string };
}
export type ExplainedSite = PkaSite & PkaWhy;

/** More sites than this (a peptide, a polymer) are listed without reasons, and past this size none has one: nobody reads them, and the panel must keep up. */
const MOST_SITES = 12, MOST_ATOMS = 120;

/** What the closest compound is for a site, by its group and what the group is on. */
function knownFor(site: PkaSite, json: string): readonly Known[] {
  let group = site.group;
  if (group === 'carboxylic acid' || group === 'secondary amine') {
    const j = JSON.parse(json), m = j.molecules[0];
    const ext = (m.extensions ?? []).find((e: { name: string }) => e.name === 'rdkitRepresentation');
    const next = (a: number): number[] => m.bonds.flatMap((b: { atoms: [number, number] }) => (b.atoms[0] === a ? [b.atoms[1]] : b.atoms[1] === a ? [b.atoms[0]] : []));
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

/** The sites with their reasons; as given, without any, for a structure too big or that can't be read. `smiles` is the structure's own canonical SMILES. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function explainAllSites(RDKit: any, json: string, smiles: string, sites: readonly PkaSite[]): ExplainedSite[] {
  if (!sites.length || JSON.parse(json).molecules[0].atoms.length > MOST_ATOMS) return [...sites];
  const kinds = { acid: sites.filter((s) => s.kind === 'acid'), base: sites.filter((s) => s.kind === 'base') };
  return sites.map((s): ExplainedSite => {
    const mates = kinds[s.kind], at = mates.indexOf(s);
    if (at >= MOST_SITES) return s;
    const out: ExplainedSite = { ...s };
    try {
      const after: RankedSite | undefined = mates[at + 1];
      if (after) out.next = explainSites(json, after, s, s.kind);
      for (const c of knownFor(s, json)) {
        const ref = read(RDKit, c.smiles);
        if (!ref || ref.key === smiles) continue;
        out.known = { ...explainPka({ name: c.name, json: ref.json, atom: 0, pka: c.pka }, { name: 'this compound', json, atom: s.atom, pka: s.pka }, s.kind), name: c.name, pka: c.pka, paper: c.paper };
        break;
      }
    } catch { return s; }
    return out;
  });
}
