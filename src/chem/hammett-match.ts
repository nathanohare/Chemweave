// Hammett constants of the groups on a drawn benzene ring, counted from a reference position.
// The reference is normally an attachment point of the structure (a wavy bond, a star or a
// numbered diamond: Atom.attach), written into the molfile as a "*" whose isotope says which kind
// (src/chem/attach-codes.ts). It sits right on a ring carbon of the aryl group as drawn (4-MeC6H4–),
// and every other group on that benzene ring is placed ortho, meta or para from it and looked up in the Hammett table
// (src/kb/hammett.ts, Hansch, Leo and Taft, Chem. Rev. 1991, Table I) by its SMILES.
//
// A reference can also be a "core" in SMILES, for structures drawn without attachment points:
// the part a series shares, with [*] at each ring position whose group changes and :1 on the
// reference atom, e.g. [NH2:1]c1ccc(*)cc1 for para-substituted anilines.
//
// Runs in the chemistry worker (and in tests, with RDKit loaded in Node).

/* eslint-disable @typescript-eslint/no-explicit-any */
import { HAMMETT } from '../kb/hammett';
import { attachCodesFor, attachName, pickedPoints } from './attach-codes';
import { joinV3000 } from './engine-guard';

export type RingPlace = 'ipso' | 'ortho' | 'meta' | 'para';

/** The group at one marked position of one structure. */
export interface HammettSite {
  /** Where it is on the ring, counted from the reaction centre's ring atom. */
  place: RingPlace;
  /** Its row in HAMMETT, or -1 when the table doesn't have it. */
  row: number;
  /** The group's SMILES, * where it joins the ring ('' for hydrogen). */
  smiles: string;
  /** The group closes a ring back onto the marked ring (a fused ring): no single-group σ applies. */
  fused?: boolean;
  /** Its ring locant, the reference's ring atom being 1 (counted the way that gives the lowest numbers). */
  locant?: number;
}

export type HammettResult = { sites: HammettSite[] } | { error: string };

interface Graph {
  atoms: any[];
  bonds: { atoms: [number, number]; bo?: number; [k: string]: unknown }[];
  defaults: any;
  nb: number[][];
  rings: number[][];
}

function graphOf(mol: any): Graph {
  const j = JSON.parse(mol.get_json());
  const m = j.molecules[0];
  const nb: number[][] = m.atoms.map(() => []);
  for (const b of m.bonds) { nb[b.atoms[0]].push(b.atoms[1]); nb[b.atoms[1]].push(b.atoms[0]); }
  const ext = (m.extensions ?? []).find((e: any) => e.name === 'rdkitRepresentation');
  return { atoms: m.atoms, bonds: m.bonds, defaults: j.defaults, nb, rings: ext?.atomRings ?? [] };
}

const zOf = (g: Graph, a: number): number => g.atoms[a].z ?? g.defaults.atom.z ?? 6;

/**
 * Atom map numbers of a molecule, from its molfile (BIOVIA CTfile Formats): V2000's atom-atom
 * mapping column, or past 999 atoms, where the engine writes V3000, each atom line's aamap field.
 */
function atomMaps(mol: any): number[] {
  const lines: string[] = mol.get_molblock().split(/\r?\n/);
  if (lines[3]?.includes('V3000')) {
    const body = joinV3000(lines).filter((l) => l.startsWith('M  V30 ')).map((l) => l.slice(7).trim());
    const a0 = body.indexOf('BEGIN ATOM'), a1 = body.indexOf('END ATOM');
    return a0 < 0 || a1 < a0 ? [] : body.slice(a0 + 1, a1).map((t) => parseInt(t.split(/\s+/)[5], 10) || 0);
  }
  const n = parseInt(lines[3].slice(0, 3), 10);
  return Array.from({ length: n }, (_, i) => parseInt(lines[4 + i].slice(60, 63), 10) || 0);
}

function readMol(RDKit: any, text: string, opts?: string): any {
  let mol: any = null;
  try { mol = opts ? RDKit.get_mol(text, opts) : RDKit.get_mol(text); } catch { mol = null; }
  if (!mol || !mol.is_valid()) { mol?.delete?.(); return null; }
  return mol;
}

/** A molecule built from some atoms of a graph (and their bonds), extra atoms first (`for`: the atom of the graph an extra one stands for). */
function subJson(g: Graph, keep: number[], extra: { atom: any; bondTo: number; bo?: number; for?: number }[] = [], capped = false): string {
  const idx = new Map<number, number>();
  keep.forEach((a, i) => idx.set(a, i + extra.length));
  // capped: an atom that loses a bond to an atom left out gets a hydrogen in its place
  const lost = new Map<number, number>();
  if (capped) {
    for (const b of g.bonds) {
      const [p, q] = b.atoms;
      if (idx.has(p) !== idx.has(q)) { const k = idx.has(p) ? p : q; lost.set(k, (lost.get(k) ?? 0) + (b.bo ?? g.defaults.bond?.bo ?? 1)); }
    }
  }
  const atoms = [...extra.map((e) => e.atom), ...keep.map((a) => (lost.has(a) ? { ...g.atoms[a], impHs: (g.atoms[a].impHs ?? g.defaults.atom.impHs ?? 0) + lost.get(a)! } : g.atoms[a]))];
  const bonds: any[] = extra.map((e, i) => ({ atoms: [i, idx.get(e.bondTo)!], ...(e.bo && e.bo !== 1 ? { bo: e.bo } : {}) }));
  for (const b of g.bonds) {
    const p = idx.get(b.atoms[0]), q = idx.get(b.atoms[1]);
    if (p === undefined || q === undefined) continue;
    // (a double bond's cis or trans is said by naming an atom at each end, so those are numbered again
    // too, the added * standing for the ring atom; with one of them left out it says nothing)
    const { atoms: _, stereo, stereoAtoms, ...rest } = b as Graph['bonds'][number] & { stereo?: string; stereoAtoms?: number[] };
    const ends = stereoAtoms?.map((a) => idx.get(a) ?? extra.findIndex((e) => e.for === a));
    bonds.push({ ...rest, ...(stereo !== undefined && ends?.length && ends.every((i) => i >= 0) ? { stereo, stereoAtoms: ends } : {}), atoms: [p, q] });
  }
  return JSON.stringify({ rdkitjson: { version: 11 }, defaults: g.defaults, molecules: [{ atoms, bonds }] });
}

const canonCache = new WeakMap<object, Map<string, number>>();

/** A SMILES without its E/Z marks. */
const flatOf = (smiles: string): string => smiles.replace(/[/\\]/g, '');

/**
 * The table's groups by canonical SMILES. A group with E/Z marks is also there without them, for one
 * drawn with no geometry, unless another row has the same group the other way round (CH=CHCF3 has an E and
 * a Z row, with their own constants): then -1, as which is meant can't be told.
 */
function tableBySmiles(RDKit: any): Map<string, number> {
  let got = canonCache.get(RDKit);
  if (got) return got;
  got = new Map();
  HAMMETT.forEach((h, i) => {
    if (h.group === 'H' || h.smiles.includes('.') || h.smiles.split('[*]').length !== 2) return;
    const mol = readMol(RDKit, h.smiles);
    if (!mol) return;
    const s: string = mol.get_smiles();
    mol.delete();
    if (!got!.has(s)) got!.set(s, i);
    const flat = flatOf(s);
    if (flat === s) return;
    const had = got!.get(flat);
    if (had === undefined) got!.set(flat, i);
    else if (had !== i && had >= 0 && /[/\\]/.test(HAMMETT[had].smiles)) got!.set(flat, -1);
  });
  canonCache.set(RDKit, got);
  return got;
}

/** The row of hydrogen in the table. */
export const H_ROW = HAMMETT.findIndex((h) => h.group === 'H');

/**
 * The groups on the ring of a molecule (SMILES or molfile), counted from the reference: an
 * attachment point ("wavy", "star", "bead", "2", "numbered") or a core in SMILES. A core's reference is
 * its atom mapped :1, or else the one ring atom of the marked ring carrying something other than a [*].
 */
export function hammettSites(RDKit: any, input: string, ref: string): HammettResult {
  if (attachCodesFor(ref)) return fromAttachment(RDKit, input, ref);
  return fromCore(RDKit, input, ref);
}

function fromCore(RDKit: any, input: string, core: string): HammettResult {
  const cm = readMol(RDKit, core);
  if (!cm) return { error: `The core "${core}" isn't SMILES that can be read` };
  let q: any = null, mol: any = null;
  try {
    const cg = graphOf(cm);
    const maps = atomMaps(cm);
    const stars = cg.atoms.map((_, i) => i).filter((i) => zOf(cg, i) === 0);
    if (!stars.length) return { error: 'Mark the position that changes with * in the core, e.g. [NH2:1]c1ccc(*)cc1' };
    // the ring atoms the stars sit on, and the six-membered ring they share
    const at = stars.map((s) => cg.nb[s][0]);
    if (at.some((a) => a === undefined || zOf(cg, a) === 0)) return { error: 'Each * in the core must be joined to a ring atom' };
    if (stars.some((s) => cg.nb[s].length > 1)) return { error: 'Each * in the core must be at the end of one bond: Hammett constants are counted from one ring' };
    const ring = cg.rings.find((r) => r.length === 6 && at.every((a) => r.includes(a)));
    if (!ring) return { error: 'The * positions must all be on one six-membered ring of the core' };
    // Hammett constants are for groups on an aromatic (benzene) ring, not a saturated one
    const coreExt = JSON.parse(cm.get_json()).molecules[0].extensions?.find((e: any) => e.name === 'rdkitRepresentation');
    const coreArom = new Set<number>(coreExt?.aromaticAtoms ?? []);
    if (!ring.every((a) => coreArom.has(a))) return { error: 'The * positions must be on an aromatic (benzene) ring of the core: Hammett constants are for groups on one' };
    // (a benzene ring, all six atoms carbon, as for an attachment point: a pyridine or other
    // heteroaromatic ring has constants of its own)
    if (!ring.every((a) => zOf(cg, a) === 6)) return { error: 'The * positions must be on a benzene ring of the core (six carbons): Hammett constants are for groups on one, not on a pyridine or other ring with a heteroatom' };
    let centre = maps.findIndex((m) => m === 1);
    if (centre < 0) {
      const bearing = ring.filter((a) => cg.nb[a].some((b) => !ring.includes(b) && zOf(cg, b) !== 0 && !cg.rings.some((r) => r.includes(a) && r.includes(b))));
      if (bearing.length !== 1) return { error: 'Mark the reaction center with :1 in the core, e.g. [NH2:1]c1ccc(*)cc1' };
      centre = bearing[0];
    }
    // the reaction centre's ring atom: the centre itself, or the nearest atom of the ring to it
    let rc = -1;
    {
      const seen = new Set([centre]);
      let front = [centre];
      while (front.length && rc < 0) {
        const hit = front.find((a) => ring.includes(a));
        if (hit !== undefined) { rc = hit; break; }
        const next: number[] = [];
        for (const a of front) for (const b of cg.nb[a]) if (!seen.has(b) && zOf(cg, b) !== 0) { seen.add(b); next.push(b); }
        front = next;
      }
    }
    if (rc < 0) return { error: 'The reaction center must be joined to the marked ring' };
    const ringDist = (a: number): number => {
      const i = ring.indexOf(a), j = ring.indexOf(rc);
      const d = Math.abs(i - j);
      return Math.min(d, 6 - d);
    };
    const places: RingPlace[] = at.map((a) => (['ipso', 'ortho', 'meta', 'para'] as const)[ringDist(a)]);

    // the core without its stars, to find in each molecule
    const kept = cg.atoms.map((_, i) => i).filter((i) => zOf(cg, i) !== 0);
    const qi = new Map(kept.map((a, i) => [a, i]));
    q = readMol(RDKit, subJson(cg, kept, [], true));
    if (!q) return { error: `The core "${core}" can't be read without its * atoms` };

    mol = readMol(RDKit, input);
    if (!mol) return { error: 'This structure can\'t be read' };
    const g = graphOf(mol);
    const matches: { atoms: number[] }[] = JSON.parse(mol.get_substruct_matches(q, JSON.stringify({ uniquify: false, maxMatches: 200 })) || '[]');
    if (!Array.isArray(matches) || !matches.length) return { error: 'This structure doesn\'t contain the marked core' };

    const table = tableBySmiles(RDKit);
    let best: HammettSite[] | null = null, bestScore = -Infinity;
    // other ways round with as many groups that put other groups at the marked positions
    const key = (ss: HammettSite[]) => ss.map((x) => `${x.place} ${x.smiles}${x.fused ? ' fused' : ''}`).sort().join('|');
    const ties = new Set<string>(), tied: HammettSite[][] = [];
    for (const m of matches) {
      const inCore = new Set(m.atoms);
      const sites: HammettSite[] = at.map((a, k) => {
        const t = m.atoms[qi.get(a)!];
        const subs = g.nb[t].filter((b) => !inCore.has(b) && zOf(g, b) !== 1);
        if (!subs.length) return { place: places[k], row: H_ROW, smiles: '' };
        return { place: places[k], ...groupAt(RDKit, g, t, subs[0], inCore, table) };
      });
      // prefer the way round the ring that puts groups (not hydrogens) at the marked positions, then
      // the one whose atoms are most like the core's (hydrogens and charge: the core's NH2 on an
      // aniline's NH2, not on a nitro group's N⁺)
      const hs = (gr: Graph, i: number) => `${gr.atoms[i].impHs ?? gr.defaults.atom.impHs ?? 0} ${gr.atoms[i].chg ?? gr.defaults.atom.chg ?? 0}`;
      const unlike = kept.filter((a) => !at.includes(a) && hs(cg, a) !== hs(g, m.atoms[qi.get(a)!])).length;
      const score = sites.filter((x) => x.smiles || x.fused).length * 1000 - unlike;
      if (score > bestScore) { best = sites; bestScore = score; ties.clear(); tied.length = 0; }
      if (score === bestScore && !ties.has(key(sites))) { ties.add(key(sites)); tied.push(sites); }
    }
    // (the core fits two ways that read different groups, as a meta core on a 3,5-disubstituted
    // ring: which group is meant can't be told, so none is picked)
    if (ties.size > 1) {
      const named = [...new Set(tied.flat().map((x) => (x.row >= 0 ? HAMMETT[x.row].group : x.smiles || 'H')))];
      return { error: `The core fits this structure more than one way (${named.join(' or ')} at a marked position): add the other group to the core, or mark the position with an attachment point, to say which` };
    }
    return { sites: best! };
  } catch (e) {
    return { error: `Hammett matching failed: ${String(e)}` };
  } finally {
    cm.delete();
    q?.delete?.();
    mol?.delete?.();
  }
}

/** The group starting at atom s on ring atom t (anything reached without going back through `stop`), as a table row. */
function groupAt(RDKit: any, g: Graph, t: number, s: number, stop: Set<number>, table: Map<string, number>): Omit<HammettSite, 'place'> {
  const frag = [s];
  const seen = new Set([t, s]);
  for (let i = 0; i < frag.length; i++) {
    for (const b of g.nb[frag[i]]) {
      if (seen.has(b)) continue;
      if (stop.has(b)) return { row: -1, smiles: '', fused: true };
      seen.add(b);
      frag.push(b);
    }
  }
  const bond = g.bonds.find((b) => (b.atoms[0] === t && b.atoms[1] === s) || (b.atoms[0] === s && b.atoms[1] === t));
  // (assignStereo off: the engine otherwise works a double bond's E/Z out again from coordinates or bond
  // marks, which this form has none of, and so drops the cis or trans it gives in words)
  const fm = readMol(RDKit, subJson(g, frag, [{ atom: { z: 0, impHs: 0 }, bondTo: s, bo: bond?.bo ?? 1, for: t }]), '{"assignStereo":false}');
  const smiles: string = fm ? fm.get_smiles() : '';
  fm?.delete();
  // the table's groups have no atom stereo: a drawn [C@H](C)O is CH(OH)Me, written again without it
  return { row: rowOf(table, smiles.includes('@') ? withoutAtomStereo(RDKit, smiles) : smiles), smiles };
}

/**
 * A group's row: the one with the same E/Z marks, or one that doesn't say its geometry (CH=CHCN). A
 * group drawn Z whose only row is the E one (styryl) has none: its constant is another group's.
 */
function rowOf(table: Map<string, number>, smiles: string): number {
  const exact = table.get(smiles);
  if (exact !== undefined) return exact;
  const flat = table.get(flatOf(smiles)) ?? -1;
  return flat >= 0 && !/[/\\]/.test(HAMMETT[flat].smiles) ? flat : -1;
}

/** A SMILES written again without its @/@@ marks, canonical; '' when it can't be read. */
function withoutAtomStereo(RDKit: any, smiles: string): string {
  const m = readMol(RDKit, smiles.replace(/@+/g, ''));
  if (!m) return '';
  try { return m.get_smiles(); } finally { m.delete(); }
}

/** Isotope numbers of a molecule's atoms (from its molfile, or SMILES [2*]). */
function isotopes(g: Graph): number[] {
  return g.atoms.map((a) => a.isotope ?? g.defaults.atom.isotope ?? 0);
}

/** The groups on the benzene ring nearest to the molecule's attachment point of the kind named. */
function fromAttachment(RDKit: any, input: string, ref: string): HammettResult {
  const mol = readMol(RDKit, input);
  if (!mol) return { error: 'This structure can\'t be read' };
  try {
    const g = graphOf(mol);
    const iso = isotopes(g);
    const dummies = g.atoms.map((_, i) => i).filter((i) => zOf(g, i) === 0);
    // SMILES typed in a cell: a plain * (or [2*] for diamond 2) is the attachment point
    const typed = !input.includes('M  END');
    let refs = pickedPoints(dummies.map((i) => iso[i]), ref).map((k) => dummies[k]);
    if (!refs.length && typed) refs = dummies.filter((i) => iso[i] === 0);
    const name = attachName(ref);
    if (!refs.length) return { error: `There's no ${name} attachment point in this structure to count from` };
    if (refs.length > 1) return { error: `There are ${refs.length} ${name} attachment points: Hammett constants are counted from one` };
    const start = g.nb[refs[0]][0];
    if (start === undefined) return { error: `The ${name} attachment point isn't joined to the structure` };
    if (g.nb[refs[0]].length > 1) return { error: `The ${name} attachment point is joined to ${g.nb[refs[0]].length} atoms: Hammett constants are counted from a point at the end of one bond` };
    const ext = JSON.parse(mol.get_json()).molecules[0].extensions?.find((e: any) => e.name === 'rdkitRepresentation');
    const arom = new Set<number>(ext?.aromaticAtoms ?? []);
    const benzenes = g.rings.filter((r) => r.length === 6 && r.every((a) => arom.has(a) && zOf(g, a) === 6));
    // the reference sits right on a benzene ring carbon (the aryl group as drawn, nothing between)
    const ring = benzenes.find((r) => r.includes(start));
    if (!ring) return { error: `The ${name} attachment point must be on a benzene ring carbon, with nothing between it and the ring` };
    const rc = start;
    const inRing = new Set(ring);
    const i0 = ring.indexOf(rc);
    const dist = (a: number) => { const d = Math.abs(ring.indexOf(a) - i0); return Math.min(d, 6 - d); };
    const table = tableBySmiles(RDKit);
    const found: { at: number; site: Omit<HammettSite, 'place'> }[] = [];
    for (const c of ring) {
      if (c === rc) continue;
      for (const s of g.nb[c]) {
        if (inRing.has(s) || zOf(g, s) === 1) continue;
        if (zOf(g, s) === 0) return { error: 'Another attachment point sits on the ring: no Hammett constant applies' };
        found.push({ at: c, site: groupAt(RDKit, g, c, s, inRing, table) });
      }
    }
    if (!found.length) return { sites: [{ place: 'para', row: H_ROW, smiles: '' }] };
    // number the ring from the reference's atom (1) the way round that gives the lowest locants
    const up = (a: number) => ((ring.indexOf(a) - i0 + 6) % 6) + 1;
    const down = (a: number) => ((i0 - ring.indexOf(a) + 6) % 6) + 1;
    const lo = (f: (a: number) => number) => found.map((x) => f(x.at)).sort((p, q) => p - q);
    const [u, d] = [lo(up), lo(down)];
    const k = u.findIndex((x, i) => x !== d[i]);
    const num = k < 0 || u[k] < d[k] ? up : down;
    const sites: HammettSite[] = found
      .map((x) => ({ place: (['ipso', 'ortho', 'meta', 'para'] as const)[dist(x.at)], ...x.site, locant: num(x.at) }))
      .sort((p, q) => p.locant - q.locant);
    return { sites };
  } catch (e) {
    return { error: `Hammett matching failed: ${String(e)}` };
  } finally {
    mol.delete();
  }
}
