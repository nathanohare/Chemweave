// The Kekulé form of the odd ligands bonded to a metal through their middle (η⁵-cyclopentadienyl,
// η³-allyl, an η³ carboxylate), however they were drawn: the double bonds, and the atom that is the
// anion. One solver for every place that counts such a ligand's hydrogens: the drawing itself
// (Doc.valenceSum) and the molfile writer (toMolfile), so the two never give different formulas.

import { isMetalAtom, outsideValence, type Atom, type Bond, type Doc } from '../model';
import { aromaticBondInRing } from './aromatic';
import { ETA_LIGAND_VALENCE, SYMBOLS } from './elements';
import { labelHydrogens } from './hydrogen-count';
import { atomLabelGraph } from './labels';

/** The anion's atom: its valence without the bond to the metal (3 for a carbon, 1 for an O), and the metal its ligand is on. */
export interface HaptoAnion { valence: number; metal: number }

export interface HaptoKekule {
  /** Each bond written out, 1 or 2, whatever its drawn order. */
  kekule: Map<number, number>;
  /** The atom of each ligand that is its anion. */
  anions: Map<number, HaptoAnion>;
  /** The bare N and P ends of the chains written out: their valence is their bonds alone, so no hydrogen is added. */
  bareEnds: Set<number>;
}

/**
 * Work out the odd η-bonded ligands whose middles are `centres`, among the atoms of `inSet`.
 * `taken`: atoms with a charge already given to them, never the anion. `metalsOnly`: leave out a
 * ligand whose middle is bonded to no metal (the drawing's own hydrogens there stay as drawn).
 * `drawnToo`: work out the bonds of a ligand drawn with its charge too (left as drawn otherwise).
 */
export function haptoKekule(doc: Doc, centres: Iterable<number>, inSet: { has(id: number): boolean }, taken: { has(id: number): boolean }, metalsOnly = false, drawnToo = false): HaptoKekule {
  const kekule = new Map<number, number>();
  const anions = new Map<number, HaptoAnion>();
  /**
   * The π-system of an η-bonded ring or chain, to write out Kekulé: its bonds (those among the listed
   * atoms, and the 1½ ring bonds joined to them), and `solve`, the double bonds with `anion` taking
   * none and every other carbon, and every listed Si, Ge, N, P, As or Sb with room, one (null when
   * there is no such pattern). Null when it is too big to work out here (left as before).
   */
  /** The usual valence of a ring atom in an η-bonded ligand (B, C, N, O, Si, P, S, Ge, As, Se, Sb, Te). */
  const VALENCE = ETA_LIGAND_VALENCE;
  /** The ring atoms of an η-bonded ligand other than carbon that take a double bond where they have room (Si, Ge, N, P, As, Sb). */
  const NEEDS_DOUBLE = new Set([14, 32, 7, 15, 33, 51]);
  /** Chalcogens: at an η-bonded chain's end (a carboxylate's O–C–O, a dithiocarboxylate's S), one takes a double bond or is the anion. */
  const CHALCOGEN = new Set([8, 16, 34, 52]);
  /**
   * How much of an atom's valence its label uses: its hydrogens (CH2), or its own groups with their
   * hydrogens (CMe, CPh: one bond to the Me or Ph); 0 with no label or the bare symbol; null for a
   * label that isn't that element with what it carries.
   */
  const labelUses = (x: { z: number; label?: string | null; group?: string }): number | null => {
    if (!x.label || x.label === SYMBOLS[x.z]) return 0;
    // (a charge written in the label, CH−, is one the drawing has already: not read here)
    if (/[+\-−]/.test(x.label)) return null;
    const h = labelHydrogens(x.label, x.z);
    if (h !== null) return h;
    // (a group read only where the label starts with the atom's element and the group hangs from it by
    // single bonds, CMe or CPh: CHO's C=O or Ph's ring bonds are not counted here, nor Me on a carbon)
    if (!x.label.startsWith(SYMBOLS[x.z])) return null;
    const g = atomLabelGraph(x, 0);
    if (!g?.atoms.length || g.atoms[0].z !== x.z || g.atoms[0].charge) return null;
    const head = g.bonds.filter((b) => b.a === 0 || b.b === 0);
    if (head.some((b) => b.order !== 1)) return null;
    return head.length + (g.atoms[0].hCount ?? 0);
  };
  /** An atom of a ligand with the element its label starts with: a label read from a file (the NMe of an amidinate) is on a carbon there. */
  const ligandAtoms = new Map<number, Atom>();
  const ligandAtom = (m: number): Atom => {
    let x = ligandAtoms.get(m);
    if (!x) {
      x = doc.atoms.get(m)!;
      const z = x.z === 6 && x.label ? atomLabelGraph(x, 1)?.atoms[0]?.z : undefined;
      if (z && z !== 6) x = { ...x, z };
      ligandAtoms.set(m, x);
    }
    return x;
  };
  const hapticSystem = (listed: number[], inner: (m: number) => Bond[], wide: boolean) => {
    const bonds = new Set<number>();
    for (const m of listed) for (const b of inner(m)) if (!kekule.has(b.id) && (b.order === 1 || b.order === 1.5 || b.order === 2)) bonds.add(b.id);
    const atomsOf = new Set(listed);
    // (narrow: the listed atoms' own bonds only, their 1½ bonds out left to the ring systems after)
    const stack = wide ? [...listed] : [];
    while (stack.length) {
      const m = stack.pop()!;
      for (const bid of doc.adj.get(m) ?? []) {
        const b = doc.bonds.get(bid)!;
        const o = b.a1 === m ? b.a2 : b.a1;
        if (bonds.has(bid) || kekule.has(bid) || b.order !== 1.5 || !inSet.has(o) || isMetalAtom(doc.atoms.get(o)) || !aromaticBondInRing(doc, bid)) continue;
        bonds.add(bid);
        if (!atomsOf.has(o)) { atomsOf.add(o); stack.push(o); }
      }
    }
    if (atomsOf.size > 60) return null;
    const order = [...atomsOf];
    const own = (m: number) => (doc.adj.get(m) ?? []).filter((bid) => bonds.has(bid));
    // what each atom has out of the system: a double bond already (it takes none inside), and room
    const fixedDouble = new Set<number>();
    const room = new Map<number, boolean>();
    for (const m of order) {
      const x = ligandAtom(m);
      let used = 0, dbl = false;
      for (const bid of doc.adj.get(m) ?? []) {
        const b = doc.bonds.get(bid)!;
        if (outsideValence(b) || isMetalAtom(doc.atoms.get(b.a1 === m ? b.a2 : b.a1))) continue;
        if (bonds.has(bid)) { used += 1; continue; }
        const o = kekule.get(bid) ?? (b.order === 1.5 ? 1 : b.order);
        // (a double or triple bond out of the system: the C≡CH of an η³-propargyl takes none inside)
        if (o >= 2) dbl = true;
        used += o;
      }
      if (dbl) fixedDouble.add(m);
      // (a label that is the bare symbol, "N" as an imported file may have, brings no group)
      // (a label is read for its hydrogens: a ring carbon labelled CH has room for a double bond;
      // the bare symbol, "N" as an imported file may have, brings no group)
      const h = labelUses(x);
      const most = h === null || x.charge ? 0 : (VALENCE[x.z] ?? 0) - h;
      room.set(m, !dbl && used + 1 <= most);
    }
    // (a carbon takes a double bond where it has room; so does a listed Si, Ge, N, P, As or Sb,
    // which left without one would gain a hydrogen, as the N of a triazolyl or tetrazolyl would. One
    // in a ring fused to it, a pyrrole's NH drawn with 1½ bonds, may go without, as before)
    const listedSet = new Set(listed);
    const needs = (m: number) => {
      const x = ligandAtom(m);
      // (and a listed O or S, an end of an η³ carboxylate: left without one, it would gain a hydrogen)
      return (x.z === 6 || (listedSet.has(m) && (NEEDS_DOUBLE.has(x.z) || CHALCOGEN.has(x.z)))) && !x.charge && !fixedDouble.has(m) && !!room.get(m);
    };
    const solve = (anion: number): Set<number> | null => {
      // (an atom with a double bond out of the system already, a fulvene's ring C=CH2, is no anion)
      if (fixedDouble.has(anion)) return null;
      const paired = new Set<number>([anion]);
      const chosen = new Set<number>();
      let steps = 0;
      const go = (i: number): boolean => {
        if (++steps > 20000) return false;
        while (i < order.length && paired.has(order[i])) i++;
        if (i === order.length) return true;
        const a = order[i];
        if (room.get(a)) for (const bid of own(a)) {
          const b = doc.bonds.get(bid)!;
          const o = b.a1 === a ? b.a2 : b.a1;
          if (paired.has(o) || !room.get(o)) continue;
          paired.add(a); paired.add(o); chosen.add(bid);
          if (go(i + 1)) return true;
          paired.delete(a); paired.delete(o); chosen.delete(bid);
        }
        if (needs(a)) return false;
        paired.add(a);
        if (go(i + 1)) return true;
        paired.delete(a);
        return false;
      };
      return go(0) ? chosen : null;
    };
    return { bonds, solve };
  };
  // (the bare N and P ends of the chains written out: their valence is written as their bonds alone, so no reader adds a hydrogen)
  const bareEnds = new Set<number>();
  for (const id of centres) {
    const c = doc.atoms.get(id);
    // (a variable attachment says where a group may be, not a π-system bonded through its middle)
    if (!c?.multi || c.variable || c.multi.length % 2 === 0 || !c.multi.every((m) => inSet.has(m))) continue;
    const metals = (doc.adj.get(id) ?? []).map((bid) => { const b = doc.bonds.get(bid)!; return b.a1 === id ? b.a2 : b.a1; }).filter((m) => inSet.has(m) && (!metalsOnly || isMetalAtom(doc.atoms.get(m))));
    if (!metals.length) continue;
    const members = new Set(c.multi);
    const inner = (m: number) => (doc.adj.get(m) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => members.has(b.a1 === m ? b.a2 : b.a1));
    // (every bond of the atom, not only those in the ring: a fusion carbon with a double or 1½ bond
    // out to a fused ring can't take the charge, as indenyl's C3a and C7a can't)
    const all = (m: number) => (doc.adj.get(m) ?? []).map((bid) => doc.bonds.get(bid)!).filter((b) => !outsideValence(b));
    const ends = c.multi.filter((m) => inner(m).length === 1);
    // (an open chain, an allyl or a benzyl's η³ end in a ring, is read by its own bonds only, as
    // before. A 1½ bond out to no ring, a Cp* methyl in some files, is written single, so it
    // doesn't stop a ring carbon taking the charge)
    const plain = (m: number) => ends.length
      ? inner(m).every((b) => b.order !== 2)
      : all(m).every((b) => b.order !== 2 && (b.order !== 1.5 || members.has(b.a1 === m ? b.a2 : b.a1) || !aromaticBondInRing(doc, b.id)));
    // A ring with an atom that brings its own lone pair (the O of furan, the S of thiophene, an N
    // with three bonds or a label, as in N-methylpyrrole or NH) is a neutral six-electron ring on the metal,
    // not an anion: it is left as drawn. (A two-bonded N or P with no H, the pyrrolyl of
    // azaferrocene, is part of an anion.)
    const lonePair = (m: number) => {
      const x = ligandAtom(m);
      if ([8, 16, 34, 52].includes(x.z)) return true;
      // (a label is a group on it, NH or NMe; the bare symbol "N", as an imported file may have,
      // brings no group and is the anion's N)
      return (x.z === 7 || x.z === 15) && ((!!x.label && x.label !== SYMBOLS[x.z]) || all(m).length >= 3);
    };
    if (!ends.length && c.multi.some(lonePair)) continue;
    // (a cumulated C=C=C drawn on the metal, an η³-allene, is a neutral ligand: left as drawn, not
    // rewritten as an allyl anion with a hydrogen more)
    if (ends.length && c.multi.some((m) => inner(m).filter((b) => b.order === 2).length >= 2)) continue;
    // (a ring or chain drawn with a charge already, a pyrrolide's N⁻, is left as drawn: it is the
    // anion already, and a second charge on one of its carbons would make it a dianion)
    // (a warning or tooltip asks for that ligand's bonds too: they are worked out round that atom)
    const drawnAnion = c.multi.filter((m) => doc.atoms.get(m)!.charge);
    if (drawnAnion.length && (!drawnToo || drawnAnion.length > 1 || doc.atoms.get(drawnAnion[0])!.charge !== -1)) continue;
    // The π-system written out: the bonds among the listed atoms (rewritten whatever their drawn
    // order, as the electrons are shared over them all) and the 1½ ring bonds joined to them (a
    // fused benzo ring, the phenyl of an η³-benzyl), with one listed atom as the anion and the rest
    // Kekulé round it. A double bond the drawing has out of it (a Kekulé benzo ring's, at a fusion
    // carbon) is kept, and the atom it is on takes no other.
    // (the whole π-system first; failing that, as for one too big to work out or two η-bonded
    // ligands on one fused system, the listed atoms alone, the rest left to the ring systems after)
    const systems = [hapticSystem(c.multi, inner, true), hapticSystem(c.multi, inner, false)];
    // the anion: the carbon that can go without a double bond (an end of an allyl, the CH of a Cp),
    // as before where one has no double or 1½ bond out of the ring; else any carbon (a fusion
    // carbon, a C1 beside one); else a ring N or P with two bonds (a Kekulé pyrrolyl's N)
    // (a carbon with a label read as carbon and what it carries: CH2, CMe, CPh)
    // (and room for the charge: CH3 on a ring carbon, already more than four bonds, is not one)
    const carbon = (m: number) => { const x = ligandAtom(m); const u = labelUses(x); return x.z === 6 && u !== null && u + all(m).length <= 3; };
    // (an O or S at a chain's end, bonded to nothing else: one O of an η³ carboxylate)
    const chalcogenEnd = (m: number) => { const x = ligandAtom(m); return CHALCOGEN.has(x.z) && labelUses(x) === 0 && ends.includes(m) && all(m).length === 1; };
    // (or the end of an open chain labelled with one hydrogen or one group, the NH or NMe of an η³-amidinate)
    const nOrP = (m: number) => {
      const x = ligandAtom(m);
      if (![7, 15, 33, 51].includes(x.z)) return false;
      if (ends.includes(m) && x.label && !x.charge && labelUses(x) === 1 && all(m).length === 1) return true;
      // (or such an end drawn plain on a 1½ bond, its one hydrogen the rule's: an NH typed there is
      // kept as the plain N, as the label box does for an N whose hydrogens the rule gives)
      // (not a file's N stated to have no hydrogen, which is kept as the label N: only one whose
      // file gave no count has the rule's)
      if (ends.includes(m) && (!x.label || (x.label === SYMBOLS[x.z] && x.fileLabel && x.hByRule)) && !x.charge && all(m).length === 1 && all(m)[0].order === 1.5) return true;
      return (!x.label || x.label === SYMBOLS[x.z]) && all(m).length === 2;
    };
    const listed = ends.length ? [...ends, ...c.multi.filter((m) => !ends.includes(m))] : c.multi;
    // (an end drawn as the bare N or P, stated to have no hydrogen: the anion only where nothing else can be)
    const bare = (m: number) => {
      const x = ligandAtom(m);
      return [7, 15, 33, 51].includes(x.z) && ends.includes(m) && x.label === SYMBOLS[x.z] && !(x.fileLabel && x.hByRule) && !x.charge && all(m).length === 1 && all(m)[0].order === 1.5;
    };
    const tries = drawnAnion.length ? drawnAnion : [...listed.filter((m) => plain(m) && carbon(m)), ...listed.filter(nOrP), ...listed.filter(chalcogenEnd), ...listed.filter((m) => !plain(m) && carbon(m)), ...listed.filter(bare)];
    /** Note an atom of the ligand as an anion: its valence without the metal, and the metal it is on. */
    const takeCharge = (m: number) => { anions.set(m, { valence: (VALENCE[ligandAtom(m).z] ?? 4) - 1, metal: metals[0] }); };
    let anion: number | undefined, doubles: Set<number> | null = null;
    let sys: NonNullable<(typeof systems)[number]> | null = null;
    for (const s of systems) {
      if (!s) continue;
      for (const m of tries) {
        if (taken.has(m) || anions.has(m)) continue;
        doubles = s.solve(m);
        if (doubles) { anion = m; break; }
      }
      if (doubles) { sys = s; break; }
    }
    if (anion === undefined || !doubles || !sys) {
      if (drawnAnion.length) continue;
      // (a chain of three whose middle carbon has a double bond out of it, the C=O of an η³ carbonate
      // O–C(=O)–O or oxyallyl, the C=CH2 of trimethylenemethane: neither end has a double bond to
      // take, so both are anions, CO3²⁻ on M²⁺, not each with a hydrogen more. An end with a double
      // or 1½ bond of its own out of the chain, a quinone's or divinyl ketone's C–C(=O)–C, is whole
      // as drawn, and so is an end labelled with all its hydrogens, OH)
      const mid = c.multi.find((m) => !ends.includes(m));
      if (c.multi.length === 3 && ends.length === 2 && mid !== undefined && labelUses(ligandAtom(mid)) === 0 && ligandAtom(mid).z === 6
        && inner(mid).every((b) => !kekule.has(b.id) && (b.order === 1 || b.order === 1.5))
        && all(mid).filter((b) => !inner(mid).includes(b)).map((b) => b.order).join() === '2'
        && ends.every((m) => tries.includes(m) && all(m).every((b) => inner(m).includes(b) || b.order === 1) && !ligandAtom(m).radical && !taken.has(m) && !anions.has(m))) {
        for (const b of inner(mid)) kekule.set(b.id, 1);
        for (const m of ends) takeCharge(m);
        continue;
      }
      // (no atom can be the anion, as in a ring with a C=CH2 out of it, the fulvene skeleton: its
      // bonds are written Kekulé as a neutral ring where they can be, so no 1½ bond is left)
      for (const s of systems) {
        const neutral = s?.solve(-1);
        if (s && neutral) { for (const bid of s.bonds) kekule.set(bid, neutral.has(bid) ? 2 : 1); break; }
      }
      continue;
    }
    if (!drawnAnion.length) takeCharge(anion); // (else its charge is drawn already)
    for (const bid of sys.bonds) kekule.set(bid, doubles.has(bid) ? 2 : 1);
    for (const m of ends) if (bare(m)) bareEnds.add(m);
  }
  return { kekule, anions, bareEnds };
}

/** The odd η-bonded ligands of a drawing (Doc.valenceSum); null when no atom is bonded through a middle. */
export function drawnHaptoKekule(doc: Doc): HaptoKekule | null {
  if (!doc.centresOf.size) return null;
  const centres = new Set([...doc.centresOf.keys()].sort((a, b) => a - b).flatMap((id) => doc.centresOf.get(id)!));
  const got = haptoKekule(doc, centres, { has: (id) => { const a = doc.atoms.get(id); return !!a && !a.multi; } }, new Set(), true);
  return got.kekule.size ? got : null;
}
