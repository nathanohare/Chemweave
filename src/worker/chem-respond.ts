// The chemistry worker's answers (chem-worker.ts loads RDKit and passes requests here; tests call
// this with RDKit loaded in Node). Structures with a run of atoms too long for the engine's SMILES
// calls are kept away from them (engine-guard.ts).

/* eslint-disable @typescript-eslint/no-explicit-any */
import { formulaFromJson } from '../chem/formula';
import { placeless, smilesMolblock } from '../chem/smiles-molfile';
import { cxForEngine, groupsAsInMolblock } from '../chem/reaction-io';
import { readCtab, stereoTags } from '../chem/stereo';
import { withAxes } from '../chem/axis-3d';
import { molProps, substructureMatches, structureLibrary, libraryMatches, panelProps, massFragments, type PanelProps, type StructureLibrary } from '../chem/props';
import { namerGraph } from '../chem/namer-graph';
import { hammettSites } from '../chem/hammett-match';
import { molFacts, unreadableFacts } from '../si/chem';
import type { PkaSource } from '../chem/pka-answer';
import { noPka } from './pka-source';
import { graphOf, hasMacrocycle, joinV3000, tooDeep, TOO_DEEP } from '../chem/engine-guard';
import type { ChemRequest, ChemResponse, FragmentResult, SmilesResult } from './chem-worker';

/** Sets of structures kept for substructure searches, by name (see substructureIn). */
const libraries = new Map<string, StructureLibrary>();

const UNREADABLE = 'Could not read this structure (check valences).';

/**
 * A molecule's SMILES. A molfile with and/or stereo groups (V3000 MDLV30/STERACn, STERELn; the SMILES
 * molfile writes the drawn ones) gives a CXSMILES with only its enhanced stereo, C[C@H](N)C(=O)O |&1:1|
 * (ChemAxon's CXSMILES), so the group isn't lost to one enantiomer.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function smilesOf(mol: any, molblock: string): string {
  return /MDLV30\/STE(?:RAC|REL)\d/.test(molblock) ? mol.get_cxsmiles(JSON.stringify({ CX_ENHANCEDSTEREO: true })) : mol.get_smiles();
}

/**
 * The CXSMILES smilesOf gives, with its and/or groups named as the molfile names them (&3 for
 * MDLV30/STERAC3) rather than numbered from 1 in the order the SMILES meets them; undefined when it
 * has none, null when its atoms can't be matched to the molfile's. Copy Reaction as SMILES writes
 * species one at a time, so this is how a group spanning two of them stays one group
 * (groupsAsInMolblock; outside review of #1078).
 */
function smilesAsDrawn(mol: any, molblock: string, smiles: string): string | null | undefined {
  if (!/\|.*[&o]\d+:/.test(smiles)) return undefined;
  return groupsAsInMolblock(smiles, mol.get_cxsmiles(JSON.stringify({ CX_ENHANCEDSTEREO: true, CX_COORDS: true })), molblock);
}

function analyzeOne(RDKit: any, molblock: string, pkaOf: PkaSource): FragmentResult {
  const mol = RDKit.get_mol(molblock);
  if (!mol || !mol.is_valid()) {
    mol?.delete?.();
    return { formula: '', exact: 0, mw: 0, charge: 0, smiles: '', error: UNREADABLE };
  }
  try {
    const { formula, charge, labeled } = formulaFromJson(mol.get_json());
    const d = JSON.parse(mol.get_descriptors());
    let props: PanelProps | undefined;
    try {
      props = panelProps(RDKit, mol, pkaOf);
    } catch (e) {
      if (e instanceof WebAssembly.RuntimeError) throw e;
      props = undefined;
    }
    // (a run of atoms too long for SMILES: formula, masses and properties without it)
    const deep = tooDeep(molblock);
    const smiles = deep ? '' : smilesOf(mol, molblock);
    const asDrawn = smiles ? smilesAsDrawn(mol, molblock, smiles) : undefined;
    return { formula, exact: d.exactmw, mw: d.amw, charge, smiles, ...(asDrawn ? { smilesAsDrawn: asDrawn } : asDrawn === null ? { asDrawnFailed: true } : {}), ...(labeled ? { labeled } : {}), props, ...(deep ? { tooDeep: true } : {}) };
  } finally {
    mol.delete();
  }
}

/** `analyzeOne`'s SMILES and its error for a structure that can't be read, without the formula, masses and properties. */
function smilesOne(RDKit: any, molblock: string): SmilesResult {
  const mol = RDKit.get_mol(molblock);
  if (!mol || !mol.is_valid()) {
    mol?.delete?.();
    return { smiles: '', error: UNREADABLE };
  }
  try {
    // (a run of atoms too long for SMILES: none, as in analyzeOne)
    return { smiles: tooDeep(molblock) ? '' : smilesOf(mol, molblock) };
  } finally {
    mol.delete();
  }
}

/**
 * The atoms two molecules share, by maximum common substructure (whole rings only, ring bonds
 * matching ring bonds, elements and bond orders alike), as pairs [ref atom, mol atom].
 */
function commonPart(RDKit: any, ref: string, other: string): [number, number][] | null {
  const a = RDKit.get_mol(ref), b = RDKit.get_mol(other);
  const list = new RDKit.MolList();
  let q: any = null;
  try {
    if (!a?.is_valid() || !b?.is_valid()) return null;
    list.append(a);
    list.append(b);
    const smarts: string = RDKit.get_mcs_as_smarts(list, JSON.stringify({ AtomCompare: 'Elements', BondCompare: 'Order', RingMatchesRingOnly: true, CompleteRingsOnly: true, Timeout: 2 }));
    if (!smarts) return null;
    q = RDKit.get_qmol(smarts);
    if (!q?.is_valid()) return null;
    const ma = JSON.parse(a.get_substruct_match(q)).atoms as number[] | undefined;
    const mb = JSON.parse(b.get_substruct_match(q)).atoms as number[] | undefined;
    if (!ma?.length || !mb || ma.length !== mb.length) return null;
    return ma.map((x, i) => [x, mb[i]]);
  } finally {
    q?.delete?.();
    list.delete?.();
    a?.delete?.();
    b?.delete?.();
  }
}

/** Whether the engine still answers: a trap inside RDKit (out of stack, out of memory) leaves the module broken, even where the error was caught. */
export function engineWorks(RDKit: any): boolean {
  try {
    const m = RDKit.get_mol('CC');
    const ok = !!m && m.is_valid() && m.get_smiles() === 'CC';
    m?.delete?.();
    return ok;
  } catch {
    return false;
  }
}

/** The answer to one request (the engine is loaded). `pkaOf` gives the pKa values of an `analyze`. */
export function respond(RDKit: any, m: Exclude<ChemRequest, { type: 'init' }>, beat: () => void = () => {}, pkaOf: PkaSource = noPka): ChemResponse {
  /** `list.map(f)`, telling the client now and then that work goes on. */
  const mapBeating = <T, U>(list: T[], f: (x: T) => U): U[] => list.map((x) => { beat(); return f(x); });
  const deep = (x: string): boolean => tooDeep(x);
  if (m.type === 'analyze') {
    const t0 = performance.now();
    const results = mapBeating(m.mols, (x) => analyzeOne(RDKit, x.molblock, pkaOf));
    return { type: 'analyze', id: m.id, results, ms: performance.now() - t0 };
  } else if (m.type === 'smiles') {
    const t0 = performance.now();
    const results = mapBeating(m.mols, (x) => smilesOne(RDKit, x.molblock));
    return { type: 'smiles', id: m.id, results, ms: performance.now() - t0 };
  } else if (m.type === 'stereo') {
    const t0 = performance.now();
    const results = mapBeating(m.mols, (x) => stereoTags(RDKit, x.molblock, x.skip, undefined, x.generic, beat));
    return { type: 'stereo', id: m.id, results, ms: performance.now() - t0 };
  } else if (m.type === 'smilesToMol') {
    if (deep(m.smiles)) return { type: 'error', id: m.id, message: TOO_DEEP };
    return { type: 'smilesToMol', id: m.id, molblock: smilesMolblock(RDKit, m.smiles) };
  } else if (m.type === 'flatten3D') {
    // a 3-D molfile laid out flat by the engine, its stereochemistry read from the geometry
    if (deep(m.molblock)) return { type: 'error', id: m.id, message: TOO_DEEP };
    return { type: 'flatten3D', id: m.id, molblock: flatMolblock(RDKit, m.molblock, m.keepHs) };
  } else if (m.type === 'layouts') {
    // the engine's own 2-D layouts (its classic one and CoordGen's), for Clean Up to start from
    const coords: [number, number][][] = [];
    // (none for a long run of atoms, which breaks the engine; no CoordGen with a big ring, which it
    // can take minutes over: Clean Up manages without either)
    if (deep(m.molblock)) return { type: 'layouts', id: m.id, coords };
    const g = graphOf(m.molblock);
    const ways = g && hasMacrocycle(g) ? [false] : [false, true];
    const mol = RDKit.get_mol(m.molblock, JSON.stringify({ sanitize: false, removeHs: false }));
    try {
      if (mol && mol.is_valid()) for (const coordGen of ways) {
        try {
          // (a layout the engine says failed left the file's own coordinates: not a layout)
          if (mol.set_new_coords(coordGen) === false) continue;
          // (V2000 or, past 999 atoms, the V3000 the engine writes then)
          const written = mol.get_molblock() as string;
          const table = placeless(written) ? null : readCtab(written);
          if (table) coords.push(table.atoms.map((a) => [a.x, -a.y] as [number, number]));
        } catch (e) { if (e instanceof WebAssembly.RuntimeError) throw e; /* that layout failed: use the other */ }
      }
    } finally {
      mol?.delete();
    }
    return { type: 'layouts', id: m.id, coords };
  } else if (m.type === 'molToSmiles') {
    if (deep(m.molblock)) return { type: 'error', id: m.id, message: TOO_DEEP };
    const mol = m.loose ? RDKit.get_mol(m.molblock, JSON.stringify({ sanitize: false })) : RDKit.get_mol(m.molblock);
    let smiles = mol && mol.is_valid() ? smilesOf(mol, m.molblock) : null;
    // (`asDrawn`: the and/or groups named as the molfile names them, for a reaction written a species
    // at a time; none when they can't be, and the caller asks again without)
    if (smiles && m.asDrawn) { const named = smilesAsDrawn(mol, m.molblock, smiles); smiles = named === null ? null : named ?? smiles; }
    mol?.delete();
    return { type: 'molToSmiles', id: m.id, smiles };
  } else if (m.type === 'namerGraph') {
    if (deep(m.molblock)) return { type: 'error', id: m.id, message: TOO_DEEP };
    const mol = RDKit.get_mol(m.molblock);
    const ok = mol && mol.is_valid();
    const answer: ChemResponse = { type: 'namerGraph', id: m.id, graph: ok ? namerGraph(mol) : null, smiles: ok ? mol.get_smiles() : null };
    mol?.delete();
    return answer;
  } else if (m.type === 'canonical') {
    if (deep(m.smiles)) return { type: 'canonical', id: m.id, smiles: null };
    const mol = RDKit.get_mol(cxForEngine(m.smiles));
    const answer: ChemResponse = { type: 'canonical', id: m.id, smiles: mol && mol.is_valid() ? mol.get_smiles() : null };
    mol?.delete();
    return answer;
  } else if (m.type === 'props') {
    return { type: 'props', id: m.id, results: mapBeating(m.mols, (x) => (deep(x) ? { error: TOO_DEEP } : molProps(RDKit, x))) };
  } else if (m.type === 'substructure') {
    if (deep(m.query)) return { type: 'substructure', id: m.id, results: m.mols.map(() => null), error: TOO_DEEP };
    // (the query is written as SMILES; the molecules searched are only read)
    return { type: 'substructure', id: m.id, ...substructureMatches(RDKit, m.query, m.mols, beat) };
  } else if (m.type === 'substructureIn') {
    if (m.mols) {
      // (the old set is taken off the list, then let go: should letting it go or making the new one
      // fail, a later search finds no set and asks for it again, rather than using one already deleted)
      const old = libraries.get(m.name);
      libraries.delete(m.name);
      old?.lib.delete?.();
      libraries.set(m.name, structureLibrary(RDKit, m.mols.map((x) => (deep(x) ? '' : x)), beat));
    }
    const L = libraries.get(m.name);
    if (L && deep(m.query)) return { type: 'substructureIn', id: m.id, results: [], error: TOO_DEEP };
    return L ? { type: 'substructureIn', id: m.id, ...libraryMatches(RDKit, L, m.query) } : { type: 'substructureIn', id: m.id, results: [], missing: true };
  } else if (m.type === 'hammett') {
    if (deep(m.core)) return { type: 'hammett', id: m.id, results: m.mols.map(() => ({ error: TOO_DEEP })) };
    return { type: 'hammett', id: m.id, results: mapBeating(m.mols, (x) => (deep(x) ? { error: TOO_DEEP } : hammettSites(RDKit, x, m.core))) };
  } else if (m.type === 'fragments') {
    return { type: 'fragments', id: m.id, results: deep(m.molblock) ? { error: TOO_DEEP } : massFragments(RDKit, m.molblock, m.cuts, m.joins ?? []) };
  } else if (m.type === 'siFacts') {
    // (no structure: null; one RDKit can't read: facts that say so, shown where its formula would be;
    // molFacts keeps a run of atoms too long for SMILES away from the SMILES calls itself)
    return {
      type: 'siFacts', id: m.id, results: mapBeating(m.mols, (x) => {
        if (!x.trim()) return null;
        try { return molFacts(RDKit, x) ?? unreadableFacts(); } catch (e) { if (e instanceof WebAssembly.RuntimeError) throw e; return unreadableFacts(); }
      }),
    };
  } else {
    const ref = m.ref;
    return { type: 'common', id: m.id, results: mapBeating(m.mols, (x) => (deep(ref) || deep(x) ? null : commonPart(RDKit, ref, x))) };
  }
}

/**
 * A 3-D molfile laid out in 2-D with its stereochemistry kept, or null when the engine can't read
 * it or can't draw it flat with the same stereochemistry. The engine reads the configuration of
 * each centre and double bond from the 3-D geometry, takes away the hydrogens a drawing doesn't
 * need (an isotope-labeled one stays), lays the molecule out flat (its other atoms in their order,
 * labels, charges and isotopes kept) and writes wedges for it. The layout is checked: the flat
 * molfile must read back as the same stereoisomer (a trans double bond in a small ring can come out
 * cis); the other layout is tried before giving up. A chiral axis (a hindered biaryl's, an allene's) is
 * wedged from the geometry too (axis-3d.ts). The title line is the original's; the chiral
 * flag is set when the molecule has a stereocentre and no enhanced-stereo groups, since a geometry
 * gives one enantiomer, not a racemate.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function flatMolblock(RDKit: any, molblock: string, keepHs = false): string | null {
  // (with keepHs the hydrogen atoms stay, so the atoms keep their numbers)
  const keep = JSON.stringify({ removeHs: false });
  const mol = keepHs ? RDKit.get_mol(molblock, keep) : RDKit.get_mol(molblock);
  if (!mol || !mol.is_valid()) { mol?.delete(); return null; }
  try {
    // (a hydrogen with an atom-map number, a reaction's mapped atom, stays like an isotope-labeled one)
    if (!keepHs) try { mol.remove_hs_in_place(JSON.stringify({ removeMapped: false })); } catch { /* keep them */ }
    const want = mol.get_smiles() as string;
    // (the same atoms where they stand in space, numbered as the flat molfile numbers them)
    const solid = mol.get_molblock() as string;
    const g = graphOf(molblock);
    const ways = g && hasMacrocycle(g) ? [false] : [true, false];
    for (const coordGen of ways) {
      // (a layout that fails, or throws, leaves the 3-D coordinates: the other layout is tried)
      let laid = false;
      try { laid = mol.set_new_coords(coordGen) !== false; } catch (e) { if (e instanceof WebAssembly.RuntimeError) throw e; }
      if (!laid) continue;
      const out = mol.get_molblock() as string;
      if (placeless(out)) continue;
      const back = keepHs ? RDKit.get_mol(out, keep) : RDKit.get_mol(out);
      let same = false;
      try { same = !!back && back.is_valid() && back.get_smiles() === want; } finally { back?.delete(); }
      if (!same) continue;
      // (the engine knows no chiral axis, so it writes no wedge for a biaryl's or an allene's: written
      // here, and read back as the same molecule once more)
      const axes = withAxes(solid, out);
      if (!axes) continue;
      if (!axes.shown) return withHeader(withSinglets(out, molblock), molblock, /@/.test(want));
      const again = keepHs ? RDKit.get_mol(axes.molblock, keep) : RDKit.get_mol(axes.molblock);
      try { if (!again || !again.is_valid() || again.get_smiles() !== want) continue; } finally { again?.delete(); }
      return withHeader(withSinglets(axes.molblock, molblock), molblock, true);
    }
    return null;
  } finally {
    mol.delete();
  }
}

const H_ISOTOPES = new Set(['H', 'D', 'T']);
/** Which lines of a V2000 molfile are its M  RAD ones: among its properties, after the atoms and bonds (not in its title), where an atom's alias or a group's text (A and G, CTfile Formats) is on the line after and may say anything. */
function radicalLines(lines: readonly string[]): number[] {
  const count = (from: number) => Number(lines[3]?.slice(from, from + 3)) || 0, out: number[] = [];
  for (let i = 4 + count(0) + count(3); i < lines.length && !lines[i].startsWith('M  END'); i++) {
    if (/^[AG] {2}/.test(lines[i])) i++;
    else if (lines[i].startsWith('M  RAD')) out.push(i);
  }
  return out;
}
/** A molfile's atoms in order: whether each is a hydrogen, and its radical (CTfile Formats, M  RAD and RAD=: 1 singlet, 2 doublet, 3 triplet), V2000 or V3000. */
function radicalsOf(molblock: string): { h: boolean; rad: number }[] {
  const lines = molblock.split(/\r\n?|\n/);
  if (/V3000/.test(lines[3] ?? '')) {
    const all = joinV3000(lines.slice(4));
    const from = all.findIndex((l) => /^M {2}V30 BEGIN ATOM/.test(l)), to = all.findIndex((l) => /^M {2}V30 END ATOM/.test(l));
    return all.slice(from + 1, Math.max(from + 1, to)).map((l) => ({ h: H_ISOTOPES.has(l.trim().split(/\s+/)[3]), rad: Number(/ RAD=(\d)/.exec(l)?.[1] ?? 0) }));
  }
  const n = Number(lines[3]?.slice(0, 3)) || 0;
  const atoms = lines.slice(4, 4 + n).map((l) => ({ h: H_ISOTOPES.has(l.slice(31, 34).trim()), rad: 0 }));
  for (const i of radicalLines(lines)) {
    const l = lines[i], f = l.slice(9).trim().split(/\s+/).map(Number);
    for (let i = 0; i + 1 < f.length; i += 2) if (atoms[f[i] - 1]) atoms[f[i] - 1].rad = f[i + 1];
  }
  return atoms;
}

/**
 * The flat molfile with the singlets of the original (a carbene, :CH2) singlets still: the engine
 * keeps only that an atom has two unpaired electrons, and writes a triplet. The atoms other than
 * hydrogen are in the original's order.
 */
function withSinglets(out: string, original: string): string {
  const was = radicalsOf(original).filter((a) => !a.h);
  if (!was.some((a) => a.rad === 1)) return out;
  const now = radicalsOf(out);
  const heavy = now.flatMap((a, i) => (a.h ? [] : [i]));
  if (heavy.length !== was.length) return out;
  const singlet = new Set(heavy.filter((_, k) => was[k].rad === 1).map((i) => i + 1));
  let inAtoms = false;
  const rows = out.split('\n'), rad = new Set(/V3000/.test(rows[3] ?? '') ? [] : radicalLines(rows));
  return rows.map((l, k) => {
    if (/^M {2}V30 (BEGIN|END) /.test(l)) { inAtoms = l.startsWith('M  V30 BEGIN ATOM'); return l; }
    if (inAtoms) return singlet.has(Number(l.split(/\s+/)[2])) ? l.replace(' RAD=3', ' RAD=1') : l;
    if (!rad.has(k)) return l;
    const f = l.slice(9).trim().split(/\s+/).map(Number);
    return l.slice(0, 9) + f.map((v, i) => String(i % 2 && v === 3 && singlet.has(f[i - 1]) ? 1 : v).padStart(4)).join('');
  }).join('\n');
}

/** A flattened molfile with the original's title, and the chiral flag set for a molecule with stereocentres (V2000 counts line, or V3000 COUNTS). */
function withHeader(out: string, original: string, chiral: boolean): string {
  const lines = out.split('\n');
  lines[0] = original.replace(/\r/g, '').split('\n')[0] ?? '';
  if (chiral && !/STERAC|STEREL/.test(out)) {
    if (/V3000/.test(lines[3] ?? '')) {
      const k = lines.findIndex((l) => /^M {2}V30 COUNTS /.test(l));
      if (k >= 0) { const f = lines[k].split(/\s+/); if (f.length >= 8) { f[7] = '1'; lines[k] = f.join(' ').replace(/^M V30/, 'M  V30'); } }
    } else if (lines[3] && lines[3].length >= 15) lines[3] = lines[3].slice(0, 12) + '  1' + lines[3].slice(15);
  }
  return lines.join('\n');
}
