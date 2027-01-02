// Sheet chemistry worked out by RDKit: the properties of a molecule, and substructure search.
// Runs in the chemistry worker (and in tests, with RDKit loaded in Node).

/* eslint-disable @typescript-eslint/no-explicit-any */
import { girolamiDensity, ringKinds, DENSITY_SMARTS, type DensityGroups } from './density';
import { formulaFromJson, countsFromJson, hillFormula, hasUnknownAtoms } from './formula';
import { SYMBOLS } from './elements';
import { leftOutStereo } from './left-out-stereo';
import { cxForEngine } from './reaction-io';
import { joback, esolLogS, vapourPressure, fishtine, henryConstant, oneCompound, jobackTb, type JobackResult } from './analysis';
import { estimatePka, type PkaSite } from './pka';
import { answerFromRules, type PkaAnswer, type PkaCompound, type PkaSource } from './pka-answer';
import { withGroupNames } from './pka-groups';
import { withDrawnIons, explainAllSites, listedLeftOut, listedSites, neutralJson, unlessDisproved, withIonNames, withoutCounterions, type ExplainedOut, type ExplainedSite } from './pka-sites';
import type { MolProps } from '../sheet/properties';

/**
 * A sheet molecule's SMILES: a CXSMILES with only its and/or stereo groups when the structure has
 * them (a molfile's MDLV30/STERACn or STERELn, as a Rac or Rel structure cell writes, or a typed
 * CXSMILES's &n or on), so a racemate isn't shown, or found by DUPLICATE, as one enantiomer
 * (ChemAxon CXSMILES; as the chemistry engine's SMILES of a molfile, src/worker/chem-respond.ts).
 */
function sheetSmiles(RDKit: any, mol: any, input: string): string {
  const molfile = input.includes('M  END');
  const groups = molfile ? /MDLV30\/STE(?:RAC|REL)\d/.test(input) : /\|[^|]*[&o]\d+:/.test(input);
  if (!groups) return mol.get_smiles();
  // (a typed CXSMILES's atom-map numbers left off, so the same racemate mapped :1 or :2 is one
  // compound to DUPLICATE: the maps change the canonical order. The atoms keep their order, so the
  // group's atom numbers still hold)
  const bar = input.indexOf(' |');
  const mapless = !molfile && bar > 0 ? input.slice(0, bar).replace(/(\[[^\]:]*):\d+\]/g, '$1]') + input.slice(bar) : input;
  if (mapless !== input) {
    let m: any = null;
    try {
      m = RDKit.get_mol(mapless);
      if (m?.is_valid()) { const cx: string = m.get_cxsmiles(JSON.stringify({ CX_ENHANCEDSTEREO: true })); if (/\|[^|]*[&o]\d+:/.test(cx)) return cx; }
    } catch { /* as below */ } finally { m?.delete?.(); }
  }
  const cx: string = mol.get_cxsmiles(JSON.stringify({ CX_ENHANCEDSTEREO: true }));
  // (a group the engine dropped, as at a centre that isn't one: the plain SMILES)
  return /\|[^|]*[&o]\d+:/.test(cx) ? cx : mol.get_smiles();
}

/** Everything a sheet works out for one molecule (see src/sheet/properties.ts for the definitions). */
export function molProps(RDKit: any, input: string): MolProps | { error: string } {
  let mol: any = null;
  try {
    mol = RDKit.get_mol(cxForEngine(input));
  } catch {
    mol = null;
  }
  if (!mol || !mol.is_valid()) {
    mol?.delete?.();
    return { error: input.includes('M  END') ? 'Could not read this structure (check valences).' : 'Not a structure or a SMILES string.' };
  }
  try {
    const json = mol.get_json();
    const parsed = JSON.parse(json);
    const { formula, charge } = formulaFromJson(parsed);
    const unknownAtoms = hasUnknownAtoms(parsed);
    const d = JSON.parse(mol.get_descriptors());
    let inchikey = '';
    try {
      const inchi = mol.get_inchi();
      if (inchi) inchikey = RDKit.get_inchikey_for_inchi(inchi);
    } catch {
      inchikey = '';
    }
    let jb: JobackResult | null = null, pka: PkaSite[] = [];
    try { jb = joback(json); } catch { jb = null; }
    try { pka = estimatePka(json); } catch { pka = []; }
    const acid = pka.find((p) => p.kind === 'acid'), base = pka.find((p) => p.kind === 'base');
    // (logP and ESOL are for one compound, as Joback is: none for a salt, a mixture or a lone ion)
    const one = oneCompound(parsed);
    let isomer = '';
    try { isomer = input.includes('M  END') ? leftOutStereo(input) : ''; } catch { isomer = ''; }
    return {
      formula, charge, ...(unknownAtoms ? { unknownAtoms } : {}), mw: d.amw, exact: d.exactmw, smiles: sheetSmiles(RDKit, mol, input), inchikey, ...(isomer ? { isomer } : {}),
      clogp: one ? d.CrippenClogP : null, tpsa: d.tpsa, hbd: d.lipinskiHBD, hba: d.lipinskiHBA, rotb: d.NumRotatableBonds,
      logS: (one ? esolLogS(d.CrippenClogP, d.amw, d.NumRotatableBonds, aromaticProportion(json)) : null) ?? undefined,
      bp: jb ? jobackTb(jb) : null, mp: jb?.tm ?? null, pka: acid?.pka ?? null, pkaH: base?.pka ?? null,
    };
  } finally {
    mol.delete();
  }
}

/**
 * A query's SMILES read as SMARTS, with the hydrogen counts of its bracket atoms left out: in
 * SMARTS [nH], [C@H] or [NH3+] asks for those hydrogens, so indole's [nH] would not find
 * N-methylindole. An atom of hydrogen itself ([H], [2H]) and elements whose symbol starts with H
 * (Hg, Hf, Ho, He) are kept as they are.
 */
export function querySmarts(smiles: string): string {
  // (no bracket atom holds another "[": brackets never closed are each read only as far as the next)
  return smiles.replace(/\[(\d*)([A-Z][a-z]?|[a-z]{1,2}|\*)(@*)H\d*((?:[^\][\d][^\][]*)?)\]/g, (all, iso: string, sym: string, chir: string, rest: string) =>
    sym === 'H' ? all : `[${iso}${sym}${chir}${rest}]`);
}

/** Which hydrogens of a query remove_hs_in_place takes out: the plain ones on another atom, a wedged one and one that shows a C=N's
 *  geometry too; not deuterium, H2, a proton, a hydride or a hydrogen between two atoms, nor one on an atom of any element. */
const QUERY_HS = JSON.stringify({
  removeWithWedgedBond: true, removeDefiningBondStereo: true, removeNonimplicit: true, removeIsotopes: false, removeOnlyHNeighbors: false,
  removeDegreeZero: false, removeHydrides: false, removeHigherDegrees: false, removeDummyNeighbors: false,
});

/** The pattern a substructure search looks for, made from the query (the caller deletes it), or what went wrong. */
function queryPattern(RDKit: any, query: string): { q: any } | { error: string } {
  const qm = RDKit.get_mol(query);
  if (!qm || !qm.is_valid()) { qm?.delete?.(); return { error: 'Could not read the structure searched for.' }; }
  // (a hydrogen drawn on a wedge would stay an atom of the pattern, which a structure without that hydrogen drawn never has)
  try { qm.remove_hs_in_place(QUERY_HS); } catch { /* searched for as drawn */ }
  const smarts = querySmarts(qm.get_smiles());
  qm.delete();
  const q = RDKit.get_qmol(smarts);
  if (!q || !q.is_valid()) { q?.delete?.(); return { error: 'Could not search for this structure.' }; }
  return { q };
}

/**
 * Substructure search, as a drawn query is usually meant: the query's atoms, bonds, charges and
 * rings must all be there, and anything may be attached to them. The query is written as SMILES
 * and read back as SMARTS, so its implicit hydrogens, and the plain ones drawn on it, become open
 * places. `beat` is called before each structure, so a long search isn't taken for a hang.
 */
export function substructureMatches(RDKit: any, query: string, mols: string[], beat: () => void = () => {}): { results: (boolean | null)[]; error?: string } {
  const p = queryPattern(RDKit, query);
  if ('error' in p) return { results: mols.map(() => null), error: p.error };
  const q = p.q;
  try {
    return {
      results: mols.map((input) => {
        beat();
        let mol: any = null;
        try {
          mol = RDKit.get_mol(input);
          if (!mol || !mol.is_valid()) return null;
          return mol.get_substruct_match(q) !== '{}';
        } catch {
          return null;
        } finally {
          mol?.delete?.();
        }
      }),
    };
  } finally {
    q.delete();
  }
}


/**
 * A set of structures kept ready for substructure searches (the Knowledge Base's thousands): each
 * read once and screened by fingerprint, so a search takes milliseconds, not seconds. `at` gives the
 * caller's index of each structure kept (one that can't be read is left out).
 */
export interface StructureLibrary {
  lib: any;
  at: number[];
  size: number;
}

export function structureLibrary(RDKit: any, mols: string[], beat: () => void = () => {}): StructureLibrary {
  const lib = new RDKit.SubstructLibrary();
  const at: number[] = [];
  mols.forEach((s, i) => {
    beat();
    // a SMILES that can't be read is left out (-1, or an exception for some), so never found
    try { const k = lib.add_smiles(s); if (k >= 0) at[k] = i; } catch { /* left out */ }
  });
  return { lib, at, size: mols.length };
}

/** The indexes (in the caller's list) of the library's structures containing the query, as substructureMatches reads it. */
export function libraryMatches(RDKit: any, L: StructureLibrary, query: string): { results: number[]; error?: string } {
  const p = queryPattern(RDKit, query);
  if ('error' in p) return { results: [], error: p.error };
  const q = p.q;
  try {
    const hits = JSON.parse(L.lib.get_matches(q, false, 1, L.at.length + 1)) as number[];
    // (get_matches stops after the number of results asked for: more than the set holds)
    return { results: hits.map((k) => L.at[k]).sort((a, b) => a - b) };
  } catch {
    return { results: [], error: 'Could not search for this structure.' };
  } finally {
    q.delete();
  }
}

/** What the Analysis panel shows for one structure, besides formula and masses. */
export interface PanelProps {
  /** Element counts (H includes drawn and implied hydrogens). */
  counts: Record<string, number>;
  /** Standard atomic weight of each element present, as the chemistry engine uses them. */
  weights: Record<string, number>;
  /** Null for a structure of more than one molecule or ion (a salt, a mixture), as for the other
   *  estimates that add up one compound's atoms or groups (ESOL, density, Joback). */
  clogp: number | null;
  /** Null for a structure of more than one molecule or ion, as for logP (the same atom sums). */
  mr: number | null;
  tpsa: number;
  hbd: number;
  hba: number;
  rotb: number;
  heavy: number;
  fsp3: number;
  joback: JobackResult;
  /** Estimated water solubility, log10 mol/L (ESOL); null past the equation's sensible range. */
  logS: number | null;
  /** Estimated vapour pressure at 25 °C (Pa) and Henry's law constant (Pa·m³/mol); null without a boiling point. */
  vp: number | null;
  henry: number | null;
  /** Estimated acidic and basic sites, the most acidic and the most basic first, with the reasons for their order. */
  pka: ExplainedSite[];
  /** How many atoms RDKit counts in the structure: the numbering the sites and their reasons use. */
  atoms?: number;
  /** The sites that could lose or take an H⁺ but have no value, and why; absent for none. */
  pkaLeftOut?: ExplainedOut[];
  /** Values measured for the whole compound, not for one site; absent for none. */
  pkaCompound?: PkaCompound[];
  /** What the source of the pKa values says of the whole molecule. */
  pkaNote?: string;
  /** Estimated density as a liquid or solid, g/mL (Girolami); null when it can't be estimated. */
  density: number | null;
  /** The structure has a wildcard (*) or other atom of no known element: no ion, isotope pattern or elemental analysis. */
  unknownAtoms?: boolean;
  /** Only the counts and weights are the whole structure's: it has a numbered repeat group counted
   *  unit by unit, so the values worked out from the drawn graph (logP, tPSA, H-bond counts, Joback,
   *  ESOL, pKa, density) are of one unit and are not shown. */
  countsOnly?: boolean;
}

const weightCache = new Map<string, number>();

/** Standard atomic weight of an element (D: deuterium's mass). */
export function atomicWeight(RDKit: any, el: string): number | undefined {
  if (weightCache.has(el)) return weightCache.get(el);
  const m = RDKit.get_mol(el === 'D' ? '[2H]' : `[${el}]`);
  if (!m || !m.is_valid()) { m?.delete?.(); return undefined; }
  try {
    const w = JSON.parse(m.get_descriptors()).amw as number;
    weightCache.set(el, w);
    return w;
  } finally {
    m.delete();
  }
}

/** The extra properties of a molecule (a molfile or SMILES) for the Analysis panel. `pkaOf` gives its pKa values; without it, or where it has no answer, src/chem/pka.ts's rules do. */
export function panelProps(RDKit: any, mol: any, pkaOf?: PkaSource): PanelProps {
  const json = mol.get_json();
  const parsedJson = JSON.parse(json);
  const d = JSON.parse(mol.get_descriptors());
  const counts = countsFromJson(parsedJson);
  const weights: Record<string, number> = {};
  for (const el of Object.keys(counts)) {
    const w = atomicWeight(RDKit, el);
    if (w !== undefined) weights[el] = w;
  }
  let jb: JobackResult;
  try {
    jb = joback(json);
  } catch (e) {
    jb = { tb: null, tm: null, groups: {}, missing: String(e) };
  }
  // (logP, molar refractivity, ESOL and the density estimate add up one compound's atoms or
  // groups, as Joback does: none for a salt's ions or a mixture drawn as one structure, whose sum
  // is no real compound, nor for a lone ion such as Na+)
  const one = oneCompound(parsedJson);
  const logS = one ? esolLogS(d.CrippenClogP, d.amw, d.NumRotatableBonds, aromaticProportion(json)) : null;
  const tb = jobackTb(jb);
  const vp = tb === null ? null : vapourPressure(tb, fishtine(jb.groups), jb.tm);
  let pka: ExplainedSite[] = [], pkaLeftOut: ExplainedOut[] = [], pkaNote: string | undefined, pkaCompound: PkaCompound[] = [];
  try {
    let answer: PkaAnswer | null = null;
    try { answer = pkaOf?.(json) ?? null; } catch { /* the rules' values, which say that they are */ }
    answer ??= answerFromRules(estimatePka(json));
    try { answer = withIonNames(json, withGroupNames(withDrawnIons(json, withoutCounterions(json, answer)), neutralJson(json), () => estimatePka(json))); } catch { /* as the source names them */ }
    pkaNote = answer.note;
    pkaCompound = (answer.compound ?? []).filter((c) => c.values.length);
    pka = listedSites(answer);
    // (a site measured in DMSO alone has its line already)
    const valued = pka;
    answer.leftOut = answer.leftOut.filter((o) => !valued.some((s) => s.kind === o.kind && s.alike.includes(o.atom)));
    try { pkaLeftOut = listedLeftOut(RDKit, json, answer.leftOut); } catch { pkaLeftOut = answer.leftOut; }
    pka = unlessDisproved(explainAllSites(RDKit, json, () => mol.get_smiles() as string, pka), pkaCompound);
  } catch { /* none, or the sites without their reasons */ }
  let density: number | null = null;
  try {
    if (one) density = girolamiDensity(counts, d.amw, densityGroups(RDKit, mol, json));
  } catch {
    density = null;
  }
  return {
    density,
    ...(hasUnknownAtoms(parsedJson) ? { unknownAtoms: true } : {}),
    counts, weights, clogp: one ? d.CrippenClogP : null, mr: one ? d.CrippenMR : null, tpsa: d.tpsa, hbd: d.lipinskiHBD, hba: d.lipinskiHBA,
    rotb: d.NumRotatableBonds, heavy: d.NumHeavyAtoms, fsp3: d.FractionCSP3, joback: jb,
    logS, vp, henry: vp === null || logS === null ? null : henryConstant(vp, logS), pka, atoms: parsedJson.molecules[0].atoms.length,
    ...(pkaCompound.length ? { pkaCompound } : {}),
    ...(pkaNote ? { pkaNote } : {}),
    ...(pkaLeftOut.length ? { pkaLeftOut } : {}),
  };
}

/** The groups and rings Girolami's density estimate counts. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function densityGroups(RDKit: any, mol: any, json: string): DensityGroups {
  const count = (smarts: string) => {
    const q = RDKit.get_qmol(smarts);
    try {
      const m = mol.get_substruct_matches(q);
      const list = typeof m === 'string' ? JSON.parse(m) : m;
      return Array.isArray(list) ? list.length : 0;
    } finally {
      q.delete();
    }
  };
  const rings: number[][] = JSON.parse(json).molecules[0].extensions?.find((e: { name: string }) => e.name === 'rdkitRepresentation')?.atomRings ?? [];
  const k = ringKinds(rings);
  return {
    hydroxyl: count(DENSITY_SMARTS.hydroxyl), acid: count(DENSITY_SMARTS.acid), amine: count(DENSITY_SMARTS.amine), amide: count(DENSITY_SMARTS.amide),
    sulfoxide: count(DENSITY_SMARTS.sulfoxide), sulfone: count(DENSITY_SMARTS.sulfone), loneRings: k.lone, fusedRings: k.fused,
  };
}

/** The fraction of heavy atoms that are aromatic (ESOL's AP). */
function aromaticProportion(json: string): number {
  const mol = JSON.parse(json).molecules[0];
  const z = mol.atoms.map((a: { z?: number }) => a.z ?? 6);
  const heavy = z.filter((x: number) => x !== 1).length;
  const ext = mol.extensions?.find((e: { name: string }) => e.name === 'rdkitRepresentation');
  return heavy ? (ext?.aromaticAtoms?.length ?? 0) / heavy : 0;
}

export interface MassFragment {
  /** Molfile atoms (0-based) in this piece. */
  atoms: number[];
  formula: string;
  /** Element counts of the piece. */
  counts: Record<string, number>;
  exact: number;
  mw: number;
  /** The piece has R groups or other atoms that can't be weighed (left out of the numbers). */
  partial?: boolean;
  /** The piece's net charge, when it has one (the sum of its atoms' charges). */
  charge?: number;
}

/**
 * Mass fragmentation: the pieces a structure falls into when the given bonds (pairs of molfile
 * atoms) are broken, each with its formula and masses. Every atom keeps the hydrogens it has in the
 * whole molecule, so the pieces are the radicals a bond's breaking leaves, as in ChemDraw's tool.
 * Only pieces next to a broken bond are returned. `joins` are pairs held together though the
 * molfile has no bond between them (a hapto ring and its metal: molfile.ts haptoJoins). A cut that is
 * no bond of the molfile is an error, never passed over (the pieces would not be the ones asked for);
 * one of an atom with itself breaks nothing and only starts a piece there (polymer.ts fragmentCuts).
 */
export function massFragments(RDKit: any, molblock: string, cuts: [number, number][], joins: [number, number][] = []): MassFragment[] | { error: string } {
  // (each drawn hydrogen atom kept as an atom: the engine would take it into the atom it is on, and a
  // cut at its bond would find none)
  const mol = RDKit.get_mol(molblock, JSON.stringify({ removeHs: false }));
  if (!mol || !mol.is_valid()) { mol?.delete?.(); return { error: 'Could not read this structure (check valences).' }; }
  let j: any;
  try {
    j = JSON.parse(mol.get_json());
  } finally {
    mol.delete();
  }
  const defs = j.defaults ?? {};
  const atoms: any[] = j.molecules[0].atoms;
  const n = atoms.length;
  const cut = new Set(cuts.filter(([a, b]) => a !== b).map(([a, b]) => (a < b ? `${a},${b}` : `${b},${a}`)));
  const uncut = new Set(cut);
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const b of j.molecules[0].bonds) {
    const [p, q] = b.atoms as [number, number];
    const pair = p < q ? `${p},${q}` : `${q},${p}`;
    if (cut.has(pair)) { uncut.delete(pair); continue; }
    adj[p].push(q);
    adj[q].push(p);
  }
  if (uncut.size) return { error: 'Could not find the bond to break in this structure.' };
  // (what the molfile leaves out but holds the pieces together: a hapto ring and its metal)
  for (const [p, q] of joins) {
    if (p >= n || q >= n) continue;
    adj[p].push(q);
    adj[q].push(p);
  }
  const seen = new Set<number>();
  const out: MassFragment[] = [];
  for (const start of cuts.flat()) {
    if (seen.has(start) || start >= n) continue;
    const piece: number[] = [];
    const stack = [start];
    seen.add(start);
    while (stack.length) {
      const a = stack.pop()!;
      piece.push(a);
      for (const b of adj[a]) if (!seen.has(b)) { seen.add(b); stack.push(b); }
    }
    piece.sort((a, b) => a - b);
    const counts: Record<string, number> = {};
    const parts: string[] = [];
    let charge = 0;
    let partial = false;
    for (const i of piece) {
      const a = atoms[i];
      const z = a.z ?? defs.atom?.z ?? 6;
      const h = a.impHs ?? defs.atom?.impHs ?? 0;
      const c = a.chg ?? 0;
      const iso = a.isotope ?? 0;
      charge += c;
      if (z === 0) { partial = true; continue; }
      const sym = SYMBOLS[z];
      const key = z === 1 && iso === 2 ? 'D' : sym;
      counts[key] = (counts[key] ?? 0) + 1;
      if (h) counts.H = (counts.H ?? 0) + h;
      parts.push(`[${iso || ''}${sym}${h ? 'H' + h : ''}${c ? (c > 0 ? '+' : '-') + Math.abs(c) : ''}]`);
    }
    let exact = 0, mw = 0;
    if (parts.length) {
      const m = RDKit.get_mol(parts.join('.'));
      if (m && m.is_valid()) {
        const d = JSON.parse(m.get_descriptors());
        exact = d.exactmw;
        mw = d.amw;
      }
      m?.delete?.();
    }
    out.push({ atoms: piece, formula: hillFormula(counts, charge), counts, exact, mw, partial: partial || undefined, ...(charge ? { charge } : {}) });
  }
  return out;
}
